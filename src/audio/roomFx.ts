import { clamp } from './theory';

export const HOLD_FX = [
  { id: 'echo', label: 'Echo' },
  { id: 'space', label: 'Space' },
  { id: 'thin', label: 'No bass' },
  { id: 'grit', label: 'Grit' },
  { id: 'swirl', label: 'Swirl' },
  { id: 'chop', label: 'Chop' },
  { id: 'wobble', label: 'Wobble' },
  { id: 'pump', label: 'Pump' },
  { id: 'build', label: 'Build' },
  { id: 'brake', label: 'Brake' },
] as const;

export type HoldFx = (typeof HOLD_FX)[number]['id'];

/** These move in time with the beat, so they need one. */
export const BEAT_FX: readonly HoldFx[] = ['chop', 'wobble', 'pump'];
/** These go somewhere and have to be let go of, so stopping the beat ends them. */
export const MOVES: readonly HoldFx[] = ['build', 'brake'];

/** Whether an effect can be pressed. With the beat stopped you can still switch on what will move with it. */
export const canUseFx = (fx: HoldFx, isPlaying: boolean, latch: boolean): boolean =>
  isPlaying || !(MOVES.includes(fx) || (!latch && BEAT_FX.includes(fx)));

const OPEN_LOW = 20;
const OPEN_HIGH = 20000;
/** Seconds for Build to reach the top. */
const BUILD_TIME = 6;

function stepCurve(levels: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2048);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.round(Math.tanh(x * 2.2) * levels) / levels;
  }
  return curve;
}

/**
 * One set of live effects. The room has one, and so does every page that uses any. Echo and Space ring out after you let go.
 * Path: filter, no-bass, grit, chop, pump, wobble, build, brake, out.
 */
export class RoomFx {
  readonly input: GainNode;
  readonly output: GainNode;
  private lowpass: BiquadFilterNode;
  private highpass: BiquadFilterNode;
  private bassCut: BiquadFilterNode;
  private clean: GainNode;
  private dirty: GainNode;
  private chop: GainNode;
  private pump: GainNode;
  private wobble: BiquadFilterNode;
  private rise: BiquadFilterNode;
  private tape: DelayNode;
  private tapeGain: GainNode;
  private echoSend: GainNode;
  private echo: DelayNode;
  private spaceSend: GainNode;
  /** Built when first used: Space, then Swirl. */
  private hall: AudioNode | null = null;
  private swirl: DelayNode | null = null;
  private swirlSend: GainNode;
  private riser: { noise: AudioBufferSourceNode; level: GainNode } | null = null;
  private held = new Set<HoldFx>();
  private amount = 0.6;
  private filter = 0;

  constructor(
    private ctx: AudioContext,
    private noise: AudioBuffer,
    /** Makes the room Space plays in. Null for sound on its way to the reverb, which gets no echoes or tails of its own. */
    private makeHall: (() => AudioNode) | null,
  ) {
    const filter = (type: BiquadFilterType, frequency: number) => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = 0.8;
      return node;
    };
    const gain = (value: number) => {
      const node = ctx.createGain();
      node.gain.value = value;
      return node;
    };
    this.input = gain(1);
    this.output = gain(1);
    this.lowpass = filter('lowpass', OPEN_HIGH);
    this.highpass = filter('highpass', OPEN_LOW);
    this.bassCut = filter('highpass', OPEN_LOW);
    this.clean = gain(1);
    this.dirty = gain(0);
    const shaper = ctx.createWaveShaper();
    shaper.curve = stepCurve(7);
    this.chop = gain(1);
    this.pump = gain(1);
    this.wobble = filter('lowpass', OPEN_HIGH);
    this.rise = filter('highpass', OPEN_LOW);
    this.tape = ctx.createDelay(1.5);
    this.tapeGain = gain(1);

    this.input.connect(this.lowpass).connect(this.highpass).connect(this.bassCut);
    this.bassCut.connect(this.clean).connect(this.chop);
    this.bassCut.connect(shaper).connect(this.dirty).connect(this.chop);
    this.chop.connect(this.pump).connect(this.wobble).connect(this.rise).connect(this.tape).connect(this.tapeGain).connect(this.output);

    this.echoSend = gain(0);
    this.echo = ctx.createDelay(2);
    const feedback = gain(0.55);
    const tone = filter('highpass', 260);
    this.bassCut.connect(this.echoSend).connect(this.echo).connect(tone).connect(feedback).connect(this.echo);
    tone.connect(this.output);

    this.spaceSend = gain(0);
    this.bassCut.connect(this.spaceSend);

    this.swirlSend = gain(0);
    this.bassCut.connect(this.swirlSend);
  }

  private buildSwirl(): DelayNode {
    const { ctx } = this;
    const swirl = ctx.createDelay(0.05);
    swirl.delayTime.value = 0.006;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.45;
    const depth = ctx.createGain();
    depth.gain.value = 0.0045;
    const back = ctx.createGain();
    back.gain.value = 0.62;
    lfo.connect(depth).connect(swirl.delayTime);
    lfo.start();
    this.swirlSend.connect(swirl).connect(this.output);
    swirl.connect(back).connect(swirl);
    return swirl;
  }

  private glide(param: AudioParam, value: number, time = 0.015): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, time);
  }

  /** -1 closes down to the lows, 1 thins out to the highs, 0 is flat. */
  setFilter(amount: number): void {
    const x = clamp(amount, -1, 1);
    this.filter = x;
    this.glide(this.lowpass.frequency, x < 0 ? OPEN_HIGH * (180 / OPEN_HIGH) ** -x : OPEN_HIGH, 0.03);
    this.glide(this.highpass.frequency, x > 0 ? OPEN_LOW * (5000 / OPEN_LOW) ** x : OPEN_LOW, 0.03);
  }

  setTempo(bpm: number): void {
    this.glide(this.echo.delayTime, (60 / bpm) * 0.75, 0.05);
  }

  /** How strong every held effect is, 0 to 1. */
  setAmount(amount: number): void {
    this.amount = clamp(amount, 0, 1);
    (['echo', 'space', 'thin', 'grit', 'swirl'] as const).forEach((fx) => {
      if (this.held.has(fx)) this.setHold(fx, true);
    });
  }

  setHold(fx: HoldFx, on: boolean): void {
    const a = this.amount;
    if (on) this.held.add(fx);
    else this.held.delete(fx);
    switch (fx) {
      case 'echo':
        if (!this.makeHall) break;
        this.glide(this.echoSend.gain, on ? 0.4 + a * 0.5 : 0);
        break;
      case 'space':
        if (!this.makeHall) break;
        if (on && !this.hall) this.spaceSend.connect((this.hall = this.makeHall()));
        this.glide(this.spaceSend.gain, on ? 0.6 + a * 1.5 : 0);
        break;
      case 'thin':
        this.glide(this.bassCut.frequency, on ? 140 + a * 300 : OPEN_LOW);
        break;
      case 'grit':
        this.glide(this.clean.gain, on ? Math.max(0, 1 - a * 1.7) : 1);
        this.glide(this.dirty.gain, on ? 0.25 + a * 0.5 : 0);
        break;
      case 'swirl':
        if (!this.makeHall) break;
        if (on) this.swirl ??= this.buildSwirl();
        this.glide(this.swirlSend.gain, on ? 0.4 + a * 0.7 : 0);
        break;
      case 'chop':
        if (!on) this.glide(this.chop.gain, 1, 0.005);
        break;
      case 'pump':
        if (!on) this.glide(this.pump.gain, 1, 0.02);
        break;
      case 'wobble':
        this.glide(this.wobble.Q, on ? 6 : 0.8);
        if (!on) this.glide(this.wobble.frequency, OPEN_HIGH, 0.02);
        break;
      case 'build':
        this.setBuild(on);
        break;
      case 'brake':
        this.setBrake(on);
        break;
    }
  }

  /** Nothing is held and the filter is flat. */
  get isFlat(): boolean {
    return this.held.size === 0 && this.filter === 0;
  }

  /** The beat stopped. Effects that move with it open up, or they would hold everything shut. */
  rest(): void {
    this.glide(this.chop.gain, 1, 0.005);
    this.glide(this.pump.gain, 1, 0.02);
    this.glide(this.wobble.frequency, OPEN_HIGH, 0.02);
  }

  /** Called for every scheduled step, slightly ahead of time. */
  tick(step: number, time: number, stepDur: number): void {
    const a = this.amount;
    if (this.held.has('chop')) {
      const { gain } = this.chop;
      gain.setTargetAtTime(1, time, 0.002);
      gain.setTargetAtTime(Math.max(0, 0.7 - a), time + stepDur * (0.75 - a * 0.35), 0.004);
    }
    if (this.held.has('pump') && step % 4 === 0) {
      const { gain } = this.pump;
      gain.setTargetAtTime(Math.max(0.02, 0.75 - a * 0.75), time, 0.008);
      gain.setTargetAtTime(1, time + stepDur * 0.6, stepDur * 0.8);
    }
    if (this.held.has('wobble')) {
      const { frequency } = this.wobble;
      frequency.setTargetAtTime(step % 2 === 0 ? 3200 : 1100 * (110 / 1100) ** a, time, stepDur * 0.35);
    }
  }

  /** Rising noise over a thinning mix. Letting go is the drop. */
  private setBuild(on: boolean): void {
    const now = this.ctx.currentTime;
    const { frequency } = this.rise;
    if (on && !this.riser) {
      frequency.cancelScheduledValues(now);
      frequency.setValueAtTime(OPEN_LOW * 2, now);
      frequency.exponentialRampToValueAtTime(500 + this.amount * 1200, now + BUILD_TIME);
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noise;
      noise.loop = true;
      const band = this.ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.4;
      band.frequency.setValueAtTime(400, now);
      band.frequency.exponentialRampToValueAtTime(9000, now + BUILD_TIME);
      const level = this.ctx.createGain();
      level.gain.setValueAtTime(0.004, now);
      level.gain.exponentialRampToValueAtTime(0.06 + this.amount * 0.22, now + BUILD_TIME);
      if (this.makeHall) noise.connect(band).connect(level).connect(this.output);
      noise.start();
      this.riser = { noise, level };
    } else if (!on && this.riser) {
      this.glide(frequency, OPEN_LOW, 0.004);
      this.glide(this.riser.level.gain, 0, 0.02);
      this.riser.noise.stop(now + 0.2);
      this.riser = null;
    }
  }

  /** A turntable stopping. The delay falls further and further behind, which slows the sound to nothing. */
  private setBrake(on: boolean): void {
    const now = this.ctx.currentTime;
    const { delayTime } = this.tape;
    const { gain } = this.tapeGain;
    delayTime.cancelScheduledValues(now);
    gain.cancelScheduledValues(now);
    if (on) {
      const seconds = 1.7 - this.amount * 1.1;
      delayTime.setValueAtTime(0, now);
      for (let i = 1; i <= 24; i++) {
        const t = (i / 24) * seconds;
        delayTime.linearRampToValueAtTime((t * t) / (2 * seconds), now + t);
      }
      gain.setValueAtTime(1, now + seconds * 0.75);
      gain.linearRampToValueAtTime(0, now + seconds);
    } else {
      // Duck, jump back to the running beat, return. Short enough to hear as a cut.
      gain.setTargetAtTime(0, now, 0.003);
      delayTime.setValueAtTime(0, now + 0.015);
      gain.setTargetAtTime(1, now + 0.018, 0.004);
    }
  }
}
