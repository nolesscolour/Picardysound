import { clamp } from './theory';

export type HoldFx = 'echo' | 'space' | 'thin' | 'grit';

const OPEN_LOW = 20;
const OPEN_HIGH = 20000;

function stepCurve(levels: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2048);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.round(Math.tanh(x * 2.2) * levels) / levels;
  }
  return curve;
}

/** Live effects on the room mix. Echo and Space ring out after you let go. */
export class RoomFx {
  readonly input: GainNode;
  readonly output: GainNode;
  private lowpass: BiquadFilterNode;
  private highpass: BiquadFilterNode;
  private bassCut: BiquadFilterNode;
  private clean: GainNode;
  private dirty: GainNode;
  private echoSend: GainNode;
  private echo: DelayNode;
  private spaceSend: GainNode;

  constructor(
    private ctx: AudioContext,
    impulse: AudioBuffer,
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

    this.input.connect(this.lowpass).connect(this.highpass).connect(this.bassCut);
    this.bassCut.connect(this.clean).connect(this.output);
    this.bassCut.connect(shaper).connect(this.dirty).connect(this.output);

    this.echoSend = gain(0);
    this.echo = ctx.createDelay(2);
    const feedback = gain(0.55);
    const tone = filter('highpass', 260);
    this.bassCut.connect(this.echoSend).connect(this.echo).connect(tone).connect(feedback).connect(this.echo);
    tone.connect(this.output);

    this.spaceSend = gain(0);
    const hall = ctx.createConvolver();
    hall.buffer = impulse;
    this.bassCut.connect(this.spaceSend).connect(hall).connect(this.output);
  }

  private glide(param: AudioParam, value: number, time = 0.015): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, time);
  }

  /** -1 closes down to the lows, 1 thins out to the highs, 0 is flat. */
  setFilter(amount: number): void {
    const x = clamp(amount, -1, 1);
    this.glide(this.lowpass.frequency, x < 0 ? OPEN_HIGH * (180 / OPEN_HIGH) ** -x : OPEN_HIGH, 0.03);
    this.glide(this.highpass.frequency, x > 0 ? OPEN_LOW * (5000 / OPEN_LOW) ** x : OPEN_LOW, 0.03);
  }

  setTempo(bpm: number): void {
    this.glide(this.echo.delayTime, (60 / bpm) * 0.75, 0.05);
  }

  setHold(fx: HoldFx, on: boolean): void {
    switch (fx) {
      case 'echo':
        this.glide(this.echoSend.gain, on ? 0.7 : 0);
        break;
      case 'space':
        this.glide(this.spaceSend.gain, on ? 1.5 : 0);
        break;
      case 'thin':
        this.glide(this.bassCut.frequency, on ? 320 : OPEN_LOW);
        break;
      case 'grit':
        this.glide(this.clean.gain, on ? 0 : 1);
        this.glide(this.dirty.gain, on ? 0.55 : 0);
        break;
    }
  }
}
