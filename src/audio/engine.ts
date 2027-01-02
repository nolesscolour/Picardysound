import { cutoffFor, frequencyFor, getInstrument, isRecKind, type ClassicKind, type Instrument, type InstrumentKind, type PatchKind, type RecKind } from '../data/instruments';
import { Budget } from './budget';
import { PATCHES, PATCH_HELD, type Patch } from './patches';
import { SYSTEM_OUTPUT, listOutputs } from './outputs';
import { getRecording, type Recording } from '../lib/recordings';
import { renderShape, toneFrequency } from './sampleMaths';
import { RoomFx, type HoldFx } from './roomFx';
import { SCOPES, ZONES, type Scope, type Zone } from '../lib/zones';
import { bendAt, type BendPoint } from '../lib/bend';
import { clamp } from './theory';

export interface AudioStatus {
  unlocked: boolean;
  muted: boolean;
}

interface Track {
  input: GainNode;
  send: GainNode;
}

/** `live` is the room. `cue` is the headphones. */
export type Bus = 'live' | 'cue';

export type CueRouting =
  | { mode: 'devices'; roomId: string; headphonesId: string }
  /** DJ splitter cable: cue on the left channel, room on the right, both mono. */
  | { mode: 'split' };

export type OutputLoss = 'headphones' | 'room';

/** One complete mix with its own reverb and limiter, so the two never bleed. */
interface Mix {
  /** Sounds that belong to no page: clicks, and everything in the headphones. */
  main: Strip;
  limiter: AudioNode;
  gain: GainNode;
  delay: DelayNode;
}

/** Somewhere sounds go in: what is heard directly, and what feeds the reverb. */
interface Strip {
  dry: GainNode;
  wet: AudioNode;
  /** One per sound, made the first time it plays. */
  tracks: Map<InstrumentKind, Track>;
}

/** Where a page, or the whole room, can be sent through effects. It costs nothing until one is used. */
interface FxStrip {
  /** What goes through: the sound, and for a page what feeds the reverb. Each has effects of its own that move together. */
  ins: GainNode[];
  outs: AudioNode[];
  straight: GainNode[];
  through: GainNode[];
  fx: RoomFx[];
  /** Sound is going through the effects. */
  engaged: boolean;
  /** Takes the effects out again once they have rung out. */
  timers: number[];
}

interface FxNow {
  on: readonly HoldFx[];
  filter: number;
  amount: number;
}
const NO_FX: FxNow = { on: [], filter: 0, amount: 0.6 };

/** Echoes and tails get this long to finish before unused effects are switched off. */
const FX_RINGS_FOR = 9000;

/** Where a mix leaves the graph: the context's own output, or a media element pinned to a device. */
interface Sink {
  node: AudioNode;
  element: HTMLAudioElement | null;
}

/** A note that sounds until it is told to stop. */
export interface HeldVoice {
  /** Change its volume while it sounds. */
  level: (gain: number, at?: number) => void;
  /** Follow a written bend from `into` steps through it. No points puts it straight. */
  bend: (points: readonly BendPoint[], into: number, at: number, stepDur: number) => void;
  stop: (at?: number) => void;
}

/** Voices are mixed for short hits. These even them out once they settle, measured so three held notes sit just under the beat. */
const HELD_LEVEL: Record<ClassicKind, number> = {
  kick: 0.5,
  clap: 2.5,
  hat: 2.5,
  ohat: 3,
  acid: 1.1,
  organ: 1.4,
  stab: 6,
  kalimba: 1,
  bells: 1.7,
  piano: 1,
  guitar: 1.4,
  pad: 3,
  breath: 2.2,
  drone: 1.5,
  bass: 0.7,
  rain: 3,
  shaker: 2.2,
  rim: 1.2,
};

const isPatch = (kind: InstrumentKind): kind is PatchKind => kind in PATCHES;
const heldLevel = (kind: InstrumentKind) => (isRecKind(kind) ? 0.75 : isPatch(kind) ? (PATCH_HELD[kind] ?? 1) : HELD_LEVEL[kind]);

/** A recording ready to play. Rebuilt whenever `from` is no longer the current version of it. */
interface Sample {
  from: Recording;
  hit: AudioBuffer;
  held: { buffer: AudioBuffer; loopStart: number; loopEnd: number } | null;
}

/** One recorded hit that is still ringing. */
interface Ringing {
  track: Track;
  offset: number;
  out: GainNode;
  source: AudioBufferSourceNode;
}

/** Recorded hits a single sound may have ringing at once. */
const MAX_RINGING = 6;

/** Filters that take this long to move are followed every 3 ms, which nobody hears and which costs far less. */
const SLOW_SWEEP = 0.2;
const REVERB_RETURN = 0.85;
export const MAX_SYNC_MS = 400;
/** How long a slide between two notes takes. */
const GLIDE_SECONDS = 0.11;

type AudioContextCtor = typeof AudioContext;

const LOOKAHEAD_SAFETY = 0.006;

/** The last part of the tail is 45 dB down, so it is faded out early: reverb is the heaviest thing here. */
function makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const full = Math.floor(ctx.sampleRate * seconds);
  const length = Math.floor(full * 0.8);
  const fade = ctx.sampleRate * 0.2;
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const t = i / full;
      // Slight early gap, then a smooth exponential tail.
      const fadeIn = Math.min(1, i / (ctx.sampleRate * 0.018));
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * fadeIn * Math.min(1, (length - i) / fade);
    }
  }
  return impulse;
}

const METAL_BASE = 500;

/** Six square waves that don't agree, which is what cymbal metal sounds like. Drawn once instead of running six oscillators for every hat. */
function makeMetal(ctx: AudioContext): AudioBuffer {
  const { sampleRate } = ctx;
  const length = sampleRate; // One second holds whole cycles of every partial, so it loops cleanly.
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  [2, 3.01, 4.17, 5.43, 6.79, 8.21].forEach((ratio, index) => {
    const frequency = Math.round(METAL_BASE * ratio * 2 ** ((index % 2 === 0 ? -4 : 4) / 1200));
    // Room is left at the top for the highest tuning, so nothing folds back down.
    for (let partial = 1; partial * frequency < sampleRate / 3.2; partial += 2) {
      const turn = (2 * Math.PI * frequency * partial) / sampleRate;
      const level = (0.048 * 4) / Math.PI / partial;
      // Each sample of a sine follows from the last two, which is far quicker than asking for every one.
      const twice = 2 * Math.cos(turn);
      let before = -Math.sin(turn) * level;
      let now = 0;
      for (let i = 0; i < length; i++) {
        data[i] += now;
        const next = twice * now - before;
        before = now;
        now = next;
      }
    }
  });
  return buffer;
}

function makeWhiteNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function makePinkNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return buffer;
}

function makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const norm = Math.tanh(amount);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
}

let sharedEngine: AudioEngine | null = null;

export function getAudioEngine(): AudioEngine {
  if (!sharedEngine) sharedEngine = new AudioEngine();
  return sharedEngine;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private live: Mix | null = null;
  private cue: Mix | null = null;
  private impulse!: AudioBuffer;
  private pages = new Map<Zone, Strip>();
  private fxStrips = new Map<Scope, FxStrip>();
  private fxTempo = 106;
  private fxNow = Object.fromEntries(SCOPES.map((scope) => [scope, NO_FX])) as Record<Scope, FxNow>;
  private routing: CueRouting | null = null;
  private sinks: Sink[] = [];
  private routeNodes: AudioNode[] = [];
  private cueAudible = false;
  private cueVolume = 0.68;
  private syncMs = 0;
  private stopWatching: (() => void) | null = null;
  private lossListeners = new Set<(loss: OutputLoss) => void>();
  private whiteNoise!: AudioBuffer;
  private metal: AudioBuffer | null = null;
  private pinkNoise!: AudioBuffer;
  /** While set, the voice being built sustains, and its sources are collected here instead of being timed out. */
  private holding: AudioScheduledSourceNode[] | null = null;
  /** While set, collects the tuning of everything the voice being built plays, so it can slide and bend. */
  private bendable: AudioParam[] | null = null;
  /** What the bend strip adds to notes you are playing by hand, in cents. */
  private bend: ConstantSourceNode | null = null;
  private samples = new Map<RecKind, Sample>();
  private ringing: Ringing[] = [];
  private driveCurve: Float32Array<ArrayBuffer> = makeDriveCurve(1.8);
  private curves = new Map<number, Float32Array<ArrayBuffer>>();
  private analyser: AnalyserNode | null = null;
  private meterData: Float32Array<ArrayBuffer> | null = null;
  private volume = 0.68;
  private muted = false;
  private unlocked = false;
  private listeners = new Set<() => void>();
  private strainListeners = new Set<() => void>();
  private budget = new Budget();

  /** Give it somewhere else to play, such as a file being made. Otherwise it opens the speakers on the first press. */
  constructor(private elsewhere: OfflineAudioContext | null = null) {}

  /** For a file: everything ready, at full volume. The speakers need `unlock` instead. */
  openFile(): void {
    this.volume = 1;
    this.ensureGraph();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Called when a loop turns out to be too heavy for this device and notes start being skipped. */
  onStrain(listener: () => void): () => void {
    this.strainListeners.add(listener);
    return () => {
      this.strainListeners.delete(listener);
    };
  }

  /** Called all the time the beat runs. */
  keepUp(): void {
    if (this.ctx?.state !== 'running') this.budget.reset();
    else if (this.budget.check(this.ctx.currentTime, performance.now())) this.strainListeners.forEach((listener) => listener());
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  getStatus(): AudioStatus {
    return { unlocked: this.unlocked, muted: this.muted };
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  private levelFor(volume: number): number {
    return Math.pow(clamp(volume, 0, 1), 1.45) * 1.05;
  }

  private applyGains(smooth = true): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const apply = (mix: Mix | null, target: number) => {
      if (!mix) return;
      mix.gain.gain.cancelScheduledValues(now);
      if (smooth) mix.gain.gain.setTargetAtTime(target, now, 0.025);
      else mix.gain.gain.setValueAtTime(target, now);
    };
    // Master mute is for the room only; you can keep working in the headphones.
    apply(this.live, this.muted ? 0 : this.levelFor(this.volume));
    apply(this.cue, this.cueAudible ? this.levelFor(this.cueVolume) : 0);
  }

  private applySync(): void {
    if (!this.ctx) return;
    const seconds = this.routing?.mode === 'devices' ? this.syncMs / 1000 : 0;
    const now = this.ctx.currentTime;
    this.live?.delay.delayTime.setTargetAtTime(Math.max(0, seconds), now, 0.03);
    this.cue?.delay.delayTime.setTargetAtTime(Math.max(0, -seconds), now, 0.03);
  }

  private createMix(ctx: AudioContext): Mix {
    const input = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 14;
    limiter.ratio.value = 7;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.22;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const delay = ctx.createDelay(MAX_SYNC_MS / 1000 + 0.1);
    delay.delayTime.value = 0;

    const reverbIn = ctx.createConvolver();
    reverbIn.buffer = this.impulse;
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = REVERB_RETURN;

    reverbIn.connect(reverbReturn).connect(input);
    limiter.connect(gain).connect(delay);

    return { main: { dry: input, wet: reverbIn, tracks: new Map() }, limiter, gain, delay };
  }

  /** `outs` is where each input goes, with effects or without. */
  private fxStrip(ins: GainNode[], outs: AudioNode[]): FxStrip {
    const straight = ins.map((node, index) => {
      const gain = this.ctx!.createGain();
      node.connect(gain).connect(outs[index]);
      return gain;
    });
    return { ins, outs, straight, through: [], fx: [], engaged: false, timers: [] };
  }

  /** The room Space plays in. Pages borrow the shared reverb; the room itself needs one that comes after it. */
  private hallFor(strip: FxStrip): AudioNode {
    const back = this.ctx!.createGain();
    if (strip.outs.length > 1) {
      back.gain.value = 1 / REVERB_RETURN;
      back.connect(strip.outs[1]);
      return back;
    }
    const hall = this.ctx!.createConvolver();
    hall.buffer = this.impulse;
    hall.connect(strip.fx[0].output);
    return hall;
  }

  /** Send a page, or the room, through its effects. The way in and out is silent. */
  private engage(scope: Scope): FxStrip | null {
    const strip = this.fxStrips.get(scope);
    const { ctx } = this;
    if (!strip || !ctx) return null;
    strip.timers.forEach((timer) => window.clearTimeout(timer));
    strip.timers = [];
    if (strip.fx.length === 0) {
      strip.fx = strip.ins.map((_, index) => new RoomFx(ctx, this.whiteNoise, index === 0 ? () => this.hallFor(strip) : null));
      strip.through = strip.fx.map((fx) => {
        fx.setTempo(this.fxTempo);
        fx.setAmount(this.fxNow[scope].amount);
        const node = ctx.createGain();
        node.gain.value = 0;
        node.connect(fx.input);
        return node;
      });
    }
    if (!strip.engaged) {
      strip.engaged = true;
      strip.ins.forEach((node, index) => node.connect(strip.through[index]));
      strip.fx.forEach((fx, index) => fx.output.connect(strip.outs[index]));
      this.crossfade(strip.straight, strip.through);
    }
    return strip;
  }

  private crossfade(from: GainNode[], to: GainNode[]): void {
    const now = this.ctx!.currentTime;
    const ramp = (nodes: GainNode[], start: number, end: number) =>
      nodes.forEach(({ gain }) => {
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(start, now);
        gain.linearRampToValueAtTime(end, now + 0.012);
      });
    ramp(from, 1, 0);
    ramp(to, 0, 1);
  }

  /** With nothing left on, go back to the straight path once the tails are over. */
  private settle(scope: Scope): void {
    const strip = this.fxStrips.get(scope);
    if (!strip?.engaged || !strip.fx.every((fx) => fx.isFlat) || strip.timers.length > 0) return;
    const later = (task: () => void, ms: number) => strip.timers.push(window.setTimeout(task, ms));
    later(() => {
      this.crossfade(strip.through, strip.straight);
      strip.engaged = false;
      later(() => {
        strip.ins.forEach((node, index) => node.disconnect(strip.through[index]));
        strip.fx.forEach((fx) => fx.output.disconnect());
        strip.timers = [];
      }, 3200);
    }, FX_RINGS_FOR);
  }

  /** The way in for one sound, on one page or straight to the mix. */
  private trackFor(kind: InstrumentKind, bus: Bus, zone: Zone | null): Track | null {
    const mix = bus === 'live' ? this.live : this.cue;
    if (!mix || !this.ctx) return null;
    // The headphones stay clean while you perform, so pages only matter in the room.
    const strip = (bus === 'live' && zone && this.pages.get(zone)) || mix.main;
    const made = strip.tracks.get(kind);
    if (made) return made;
    const inst = getInstrument(kind);
    const input = this.ctx.createGain();
    input.gain.value = inst.level;
    const send = this.ctx.createGain();
    send.gain.value = inst.reverbSend;
    input.connect(strip.dry);
    input.connect(send).connect(strip.wet);
    const track = { input, send };
    strip.tracks.set(kind, track);
    return track;
  }

  private openContext(): AudioContext {
    // Everything here is built from what the two kinds share. Outputs and unlocking are for speakers only.
    if (this.elsewhere) return this.elsewhere as unknown as AudioContext;
    const Ctor: AudioContextCtor | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
    if (!Ctor) throw new Error('Web Audio is not supported in this browser.');
    return new Ctor({ latencyHint: 'interactive' });
  }

  private ensureGraph(): AudioContext {
    if (this.ctx) return this.ctx;
    const ctx = this.openContext();
    this.ctx = ctx;

    this.impulse = makeImpulse(ctx, 2.7, 2.8);
    this.whiteNoise = makeWhiteNoise(ctx, 2.2);
    this.pinkNoise = makePinkNoise(ctx, 2.2);
    this.live = this.createMix(ctx);
    // Effects sit on the room only, so the headphones stay clean while you perform.
    const { main, limiter } = this.live;
    this.fxStrips.set('master', this.fxStrip([main.dry], [limiter]));
    ZONES.forEach((zone) => {
      const [dry, wet] = [ctx.createGain(), ctx.createGain()];
      this.pages.set(zone, { dry, wet, tracks: new Map() });
      this.fxStrips.set(zone, this.fxStrip([dry, wet], [main.dry, main.wet]));
    });

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.72;
    this.meterData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.live.gain.connect(this.analyser);
    this.live.delay.connect(ctx.destination);

    SCOPES.forEach((scope) => this.applyFx(scope, NO_FX));

    this.applyGains(false);
    ctx.onstatechange = () => {
      const running = ctx.state === 'running';
      if (running !== this.unlocked) {
        this.unlocked = running;
        this.emit();
      }
    };
    return ctx;
  }

  /** Must be called from a user gesture the first time. Safe to call repeatedly. */
  async unlock(): Promise<boolean> {
    let ctx: AudioContext;
    try {
      ctx = this.ensureGraph();
    } catch (error) {
      console.warn(error);
      return false;
    }
    if (ctx.state !== 'running') {
      try {
        // Safari can leave this promise hanging for good, so nothing may wait on it forever.
        await Promise.race([ctx.resume(), new Promise((resolve) => window.setTimeout(resolve, 1000))]);
      } catch {
        // Browser refused to resume; the UI keeps the "enable sound" prompt visible.
      }
    }
    const running = ctx.state === 'running';
    if (running !== this.unlocked) {
      this.unlocked = running;
      this.emit();
    }
    return running;
  }

  /**
   * Everything one page, or the whole room, should have on. Filter runs from -1 to 1, amount from 0 to 1.
   * A loop can arrive with effects before sound is allowed to start, so they wait here until it is.
   */
  setFx(scope: Scope, on: readonly HoldFx[], filter: number, amount: number): void {
    const before = this.fxNow[scope];
    this.fxNow[scope] = { on, filter, amount };
    if (this.ctx) this.applyFx(scope, before);
  }

  private applyFx(scope: Scope, before: FxNow): void {
    const now = this.fxNow[scope];
    const started = now.on.filter((name) => !before.on.includes(name));
    const ended = before.on.filter((name) => !now.on.includes(name));
    const filtered = now.filter !== before.filter;
    if (started.length === 0 && ended.length === 0 && !filtered && now.amount === before.amount) return;
    const needed = now.on.length > 0 || now.filter !== 0;
    const fx = (needed ? this.engage(scope) : this.fxStrips.get(scope))?.fx ?? [];
    fx.forEach((item) => {
      item.setAmount(now.amount);
      ended.forEach((name) => item.setHold(name, false));
      started.forEach((name) => item.setHold(name, true));
      if (filtered) item.setFilter(now.filter);
    });
    if (!needed) this.settle(scope);
  }

  private allFx(): RoomFx[] {
    return [...this.fxStrips.values()].flatMap(({ fx }) => fx);
  }

  tickFx(step: number, time: number, stepDur: number): void {
    this.allFx().forEach((fx) => fx.tick(step, time, stepDur));
  }

  /** The beat stopped, so nothing is moving the effects that follow it. */
  restFx(): void {
    this.allFx().forEach((fx) => fx.rest());
  }

  setFxTempo(bpm: number): void {
    this.fxTempo = bpm;
    this.allFx().forEach((fx) => fx.setTempo(bpm));
  }

  setVolume(value: number): void {
    this.volume = clamp(value, 0, 1);
    this.applyGains();
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.applyGains();
    this.emit();
  }

  /** Smoothed RMS level (0..1-ish) for tiny visualisers. */
  readLevel(): number {
    if (!this.analyser || !this.meterData) return 0;
    this.analyser.getFloatTimeDomainData(this.meterData);
    let sum = 0;
    for (let i = 0; i < this.meterData.length; i++) sum += this.meterData[i] * this.meterData[i];
    const rms = Math.sqrt(sum / this.meterData.length);
    return clamp(rms * 5.5, 0, 1);
  }

  /* ----------------------------- outputs ----------------------------- */

  /** Called when a connected output disappears. */
  onOutputLost(listener: (loss: OutputLoss) => void): () => void {
    this.lossListeners.add(listener);
    return () => {
      this.lossListeners.delete(listener);
    };
  }

  setCueVolume(value: number): void {
    this.cueVolume = clamp(value, 0, 1);
    this.applyGains();
  }

  /** Positive delays the room (late headphones); negative delays the headphones. */
  setSync(ms: number): void {
    this.syncMs = clamp(ms, -MAX_SYNC_MS, MAX_SYNC_MS);
    this.applySync();
  }

  /** How far what you hear trails the audio clock, so the playhead can match. */
  getSyncDelay(): number {
    return this.routing?.mode === 'devices' ? Math.abs(this.syncMs) / 1000 : 0;
  }

  /**
   * Must run directly inside a click: Safari refuses setSinkId after an await,
   * so every setSinkId call is made before anything here is awaited.
   */
  async connectCue(routing: CueRouting): Promise<void> {
    if (routing.mode === 'devices' && routing.roomId === routing.headphonesId) {
      throw new Error('Pick two different outputs, or the room will hear your cue.');
    }
    const ctx = this.ensureGraph();
    const opened: Sink[] = [];
    try {
      const pending: Promise<unknown>[] = [ctx.resume()];
      if (routing.mode === 'devices') {
        for (const id of [routing.roomId, routing.headphonesId]) {
          const { sink, ready } = this.openSink(ctx, id);
          opened.push(sink);
          pending.push(ready);
        }
      }
      await Promise.all(pending);
    } catch (error) {
      opened.forEach((sink) => this.closeSink(sink));
      throw error;
    }

    this.clearRoute();
    if (!this.cue) {
      this.cue = this.createMix(ctx);
      this.cue.main.dry.connect(this.cue.limiter);
    }
    const live = this.live!;
    if (routing.mode === 'devices') {
      live.delay.connect(opened[0].node);
      this.cue.delay.connect(opened[1].node);
      this.sinks = opened;
    } else {
      const merger = ctx.createChannelMerger(2);
      const mono = (from: AudioNode, channel: number) => {
        const node = ctx.createGain();
        node.channelCount = 1;
        node.channelCountMode = 'explicit';
        from.connect(node);
        node.connect(merger, 0, channel);
        this.routeNodes.push(node);
      };
      mono(this.cue.delay, 0);
      mono(live.delay, 1);
      merger.connect(ctx.destination);
      this.routeNodes.push(merger);
    }
    this.routing = routing;
    this.cueAudible = true;
    this.applyGains();
    this.applySync();
    if (routing.mode === 'devices') await this.watchDevices(routing);
  }

  disconnectCue(): void {
    if (!this.ctx || !this.live) return;
    this.clearRoute();
    this.live.delay.connect(this.ctx.destination);
    this.applyGains();
    this.applySync();
  }

  private openSink(ctx: AudioContext, deviceId: string): { sink: Sink; ready: Promise<unknown> } {
    if (deviceId === SYSTEM_OUTPUT) return { sink: { node: ctx.destination, element: null }, ready: Promise.resolve() };
    const node = ctx.createMediaStreamDestination();
    const element = new Audio();
    element.setAttribute('playsinline', '');
    element.srcObject = node.stream;
    const switched = element.setSinkId(deviceId);
    return { sink: { node, element }, ready: switched.then(() => element.play()) };
  }

  private closeSink(sink: Sink): void {
    if (!sink.element) return;
    sink.element.pause();
    sink.element.srcObject = null;
  }

  private clearRoute(): void {
    this.stopWatching?.();
    this.stopWatching = null;
    this.live?.delay.disconnect();
    this.cue?.delay.disconnect();
    this.routeNodes.forEach((node) => node.disconnect());
    this.routeNodes = [];
    this.sinks.forEach((sink) => this.closeSink(sink));
    this.sinks = [];
    this.routing = null;
    this.cueAudible = false;
  }

  private async watchDevices(routing: { roomId: string; headphonesId: string }): Promise<void> {
    const media = navigator.mediaDevices;
    if (!media?.addEventListener) return;
    let baseline: Set<string>;
    try {
      baseline = new Set((await listOutputs()).map((d) => d.id));
    } catch {
      return;
    }
    if (this.routing !== routing) return;
    const check = async () => {
      const present = new Set((await listOutputs().catch(() => [])).map((d) => d.id));
      if (this.routing !== routing) return;
      // Some browsers hide devices once the grant ends. Only trust ids we could see at connect time.
      const gone = (id: string) => baseline.has(id) && !present.has(id);
      if (gone(routing.headphonesId)) {
        baseline.delete(routing.headphonesId);
        this.silenceCue();
        this.lossListeners.forEach((listener) => listener('headphones'));
      }
      if (gone(routing.roomId)) {
        baseline.delete(routing.roomId);
        this.live!.delay.disconnect();
        this.live!.delay.connect(this.ctx!.destination);
        this.lossListeners.forEach((listener) => listener('room'));
      }
    };
    const handler = () => void check();
    media.addEventListener('devicechange', handler);
    this.stopWatching = () => media.removeEventListener('devicechange', handler);
  }

  /** Headphones vanished: the cue goes silent. It must never fall through to the room. */
  private silenceCue(): void {
    this.cue?.delay.disconnect();
    this.cueAudible = false;
    this.applyGains(false);
  }

  /** Audition a voice immediately. Returns true if a note was actually scheduled. */
  triggerPreview(kind: InstrumentKind, offset: number, stepDur: number, velocity = 0.9, bus: Bus = 'live', chord?: number[], gain = 1, zone: Zone | null = null): boolean {
    if (!this.ctx || this.ctx.state !== 'running' || !this.isAudible(bus)) return false;
    this.trigger(kind, offset, this.ctx.currentTime + 0.012, stepDur, velocity, bus, chord, gain, zone);
    return true;
  }

  private isAudible(bus: Bus): boolean {
    return bus === 'live' ? !this.muted : this.cueAudible;
  }

  /**
   * Same voices as the tiles, but they sustain. Works while the room is muted,
   * so unmuting halfway through a long note brings it in.
   */
  startHeld(
    kind: InstrumentKind,
    offset: number,
    when: number,
    velocity = 0.85,
    bus: Bus = 'live',
    chord?: number[],
    gain = 1,
    { from, byHand = false, zone = null }: { from?: number; byHand?: boolean; zone?: Zone | null } = {},
  ): HeldVoice | null {
    const track = this.trackFor(kind, bus, zone);
    if (!this.ctx || !track || (bus === 'cue' && !this.cueAudible)) return null;
    // Fingers always sound. Written notes wait for room.
    if (this.budget.isFull && !byHand) return null;
    const ctx = this.ctx;
    const start = Math.max(when, ctx.currentTime + LOOKAHEAD_SAFETY);
    const out = ctx.createGain();
    let level = heldLevel(kind) * gain;
    out.gain.value = level;
    out.connect(track.input);
    const sources: AudioScheduledSourceNode[] = [];
    const tunings: AudioParam[] = [];
    this.holding = sources;
    this.bendable = tunings;
    try {
      this.build(getInstrument(kind), out, offset, start, 0.3, velocity, chord);
    } finally {
      this.holding = null;
      this.bendable = null;
    }
    if (from !== undefined && from !== offset) {
      const slide = ctx.createConstantSource();
      slide.offset.setValueAtTime((from - offset) * 100, start);
      slide.offset.linearRampToValueAtTime(0, start + GLIDE_SECONDS);
      tunings.forEach((param) => slide.connect(param));
      slide.start(start);
      slide.stop(start + GLIDE_SECONDS + 0.05);
    }
    const strip = byHand ? this.bendSource(ctx) : null;
    tunings.forEach((param) => strip?.connect(param));
    const release = getInstrument(kind).sustainSteps >= 3 ? 0.12 : 0.04;
    let stopped = false;
    let curve: ConstantSourceNode | null = null;
    let following: { points: readonly BendPoint[]; into: number; at: number; stepDur: number } | null = null;
    return {
      bend: (points, into, at, stepDur) => {
        if (stopped || (!curve && points.length === 0)) return;
        const from = Math.max(at, ctx.currentTime, start);
        if (!curve) {
          curve = ctx.createConstantSource();
          curve.offset.value = 0;
          for (const param of tunings) curve.connect(param);
          curve.start(from);
          sources.push(curve);
        }
        const { offset: by } = curve;
        by.cancelScheduledValues(from);
        // Cancelling also takes away the slide on its way to this moment, so finish that first.
        if (following) by.linearRampToValueAtTime(bendAt(following.points, following.into + (from - following.at) / following.stepDur) * 100, from);
        following = { points, into, at: from, stepDur };
        by.setValueAtTime(bendAt(points, into) * 100, from);
        for (const [when, semitones] of points) if (when > into) by.linearRampToValueAtTime(semitones * 100, from + (when - into) * stepDur);
      },
      level: (next, at = 0) => {
        if (stopped) return;
        level = heldLevel(kind) * next;
        out.gain.setTargetAtTime(level, Math.max(at, ctx.currentTime), 0.015);
      },
      stop: (at = 0) => {
        if (stopped) return;
        stopped = true;
        const end = Math.max(at, ctx.currentTime, start);
        out.gain.setValueAtTime(level, end);
        out.gain.setTargetAtTime(0, end, release);
        sources.forEach((source) => source.stop(end + release * 7));
        if (!strip) return;
        window.setTimeout(() => {
          tunings.forEach((param) => {
            try {
              strip.disconnect(param);
            } catch {
              // Already gone.
            }
          });
        }, (end - ctx.currentTime + release * 8) * 1000);
      },
    };
  }

  private bendSource(ctx: AudioContext): ConstantSourceNode {
    if (!this.bend) {
      this.bend = ctx.createConstantSource();
      this.bend.offset.value = 0;
      this.bend.start();
    }
    return this.bend;
  }

  /** Bend the notes you are holding, in semitones. */
  setBend(semitones: number): void {
    if (this.ctx) this.bendSource(this.ctx).offset.setTargetAtTime(semitones * 100, this.ctx.currentTime, 0.012);
  }

  trigger(
    kind: InstrumentKind,
    offset: number,
    when: number,
    stepDur: number,
    velocity = 1,
    bus: Bus = 'live',
    chord?: number[],
    gain = 1,
    zone: Zone | null = null,
  ): void {
    if (!this.ctx || gain <= 0 || !this.isAudible(bus) || this.budget.isFull) return;
    const inst = getInstrument(kind);
    const track = this.trackFor(inst.kind, bus, zone);
    if (!track) return;
    const ctx = this.ctx;
    const t = Math.max(when, ctx.currentTime + LOOKAHEAD_SAFETY);
    const out = ctx.createGain();
    out.gain.value = gain;
    out.connect(track.input);

    if (isRecKind(kind)) {
      this.hitRecording(kind, track, out, offset, t, velocity);
      return;
    }

    try {
      this.build(inst, out, offset, t, stepDur, velocity, chord);
    } catch (error) {
      console.warn('Could not schedule voice', inst.kind, error);
      try {
        out.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  private build(inst: Instrument, out: GainNode, offset: number, t: number, stepDur: number, velocity: number, chord?: number[]): void {
      if (isPatch(inst.kind)) {
        this.voicePatch(out, inst, PATCHES[inst.kind], offset, t, velocity, stepDur);
        return;
      }
      switch (inst.kind) {
        case 'kick':
          this.voiceKick(out, inst, offset, t, velocity);
          break;
        case 'clap':
          this.voiceClap(out, inst, offset, t, velocity);
          break;
        case 'hat':
        case 'ohat':
          this.voiceHat(out, inst, offset, t, velocity);
          break;
        case 'acid':
          this.voiceAcid(out, inst, offset, t, velocity, stepDur);
          break;
        case 'organ':
          this.voiceOrgan(out, inst, offset, t, velocity, stepDur);
          break;
        case 'stab':
          this.voiceStab(out, inst, offset, t, velocity, stepDur, chord);
          break;
        case 'rim':
          this.voiceRim(out, inst, offset, t, velocity);
          break;
        case 'kalimba':
          this.voiceKalimba(out, inst, offset, t, velocity);
          break;
        case 'bells':
          this.voiceBells(out, inst, offset, t, velocity);
          break;
        case 'piano':
          this.voicePiano(out, inst, offset, t, velocity);
          break;
        case 'breath':
          this.voiceBreath(out, inst, offset, t, velocity, stepDur);
          break;
        case 'guitar':
          this.voiceGuitar(out, inst, offset, t, velocity);
          break;
        case 'pad':
          this.voicePad(out, inst, offset, t, velocity, stepDur);
          break;
        case 'drone':
          this.voiceDrone(out, inst, offset, t, velocity, stepDur);
          break;
        case 'bass':
          this.voiceBass(out, inst, offset, t, velocity, stepDur);
          break;
        case 'rain':
          this.voiceRain(out, inst, offset, t, velocity, stepDur);
          break;
        case 'shaker':
          this.voiceShaker(out, inst, offset, t, velocity);
          break;
        default:
          if (isRecKind(inst.kind)) this.voiceRecording(out, inst.kind, offset, t, velocity);
          else out.disconnect();
      }
  }

  /* ----------------------------- recorded sounds ----------------------------- */

  private sampleFor(kind: RecKind): Sample | null {
    const recording = getRecording(kind);
    if (!recording || !this.ctx) return null;
    const cached = this.samples.get(kind);
    if (cached?.from === recording) return cached;
    const { hit, held } = renderShape(recording.data, recording.rate, recording);
    const toBuffer = (data: Float32Array<ArrayBuffer>) => {
      const buffer = this.ctx!.createBuffer(1, data.length, recording.rate);
      buffer.copyToChannel(data, 0);
      return buffer;
    };
    const sample: Sample = {
      from: recording,
      hit: toBuffer(hit),
      held: held && { buffer: toBuffer(held.data), loopStart: held.loopStart, loopEnd: held.loopEnd },
    };
    this.samples.set(kind, sample);
    return sample;
  }

  /** Get a recording ready, so its first note doesn't hold up the next finger. */
  prepare(kind: InstrumentKind): void {
    if (isRecKind(kind)) this.sampleFor(kind);
  }

  /** Plays once, or loops its middle while held. Higher notes run faster, like speeding up tape. */
  private voiceRecording(out: GainNode, kind: RecKind, offset: number, t: number, velocity: number): AudioBufferSourceNode | null {
    const ctx = this.ctx!;
    const sample = this.sampleFor(kind);
    if (!sample) {
      out.disconnect();
      return null;
    }
    const { from, hit, held } = sample;
    const source = ctx.createBufferSource();
    const loop = this.holding && held;
    source.buffer = loop ? loop.buffer : hit;
    if (loop) {
      source.loop = true;
      source.loopStart = loop.loopStart;
      source.loopEnd = loop.loopEnd;
    }
    const semitones = offset - (from.note === null ? 0 : from.cents / 100);
    source.playbackRate.value = 2 ** (semitones / 12);
    // Not every Safari can bend a recording. It then simply doesn't slide.
    if (source.detune) this.bendable?.push(source.detune);
    const amp = ctx.createGain();
    amp.gain.value = velocity;
    const frequency = toneFrequency(from.tone);
    if (frequency === null) source.connect(amp);
    else {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = Math.min(frequency, ctx.sampleRate / 2.2);
      filter.Q.value = 0.9;
      source.connect(filter).connect(amp);
    }
    amp.connect(out);
    source.start(t);
    this.finish(out, [source], t + hit.duration / source.playbackRate.value);
    return source;
  }

  /** A repeat of the same note cuts the last one off, so long takes don't pile up. */
  private hitRecording(kind: RecKind, track: Track, out: GainNode, offset: number, t: number, velocity: number): void {
    const source = this.voiceRecording(out, kind, offset, t, velocity);
    if (!source) return;
    const same = this.ringing.filter((item) => item.track === track);
    const cut = same.filter((item) => item.offset === offset);
    const rest = same.filter((item) => item.offset !== offset);
    [...cut, ...rest.slice(0, Math.max(0, rest.length - MAX_RINGING + 1))].forEach((item) => this.cutRinging(item, t));
    const entry: Ringing = { track, offset, out, source };
    this.ringing.push(entry);
    source.addEventListener('ended', () => {
      this.ringing = this.ringing.filter((item) => item !== entry);
    });
  }

  private cutRinging(item: Ringing, at: number): void {
    this.ringing = this.ringing.filter((other) => other !== item);
    item.out.gain.setTargetAtTime(0, at, 0.006);
    item.source.stop(at + 0.05);
  }

  /** Recordings can run for seconds, so stopping the beat has to stop them too. */
  stopRinging(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.ringing.forEach((item) => this.cutRinging(item, now));
  }

  /* ----------------------------- helpers ----------------------------- */

  private tone(ctx: AudioContext, type: OscillatorType, frequency: number, detune = 0): OscillatorNode {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.detune.value = detune;
    // Vibrato, slides and bends are slow. Following them every 3 ms instead of every sample costs a fifth as much.
    osc.detune.automationRate = 'k-rate';
    this.bendable?.push(osc.detune);
    return osc;
  }

  private percGain(ctx: AudioContext, t: number, peak: number, attack: number, decay: number): GainNode {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    // Held plucks settle and ring on. Clicks under a tenth of a second stay clicks.
    const rests = this.holding && decay >= 0.1;
    gain.gain.exponentialRampToValueAtTime(rests ? Math.max(0.0002, peak * 0.45) : 0.0001, t + attack + decay);
    return gain;
  }

  private sustainGain(
    ctx: AudioContext,
    t: number,
    peak: number,
    attack: number,
    decay: number,
    sustainRatio: number,
    holdEnd: number,
    release: number,
  ): { node: GainNode; endTime: number } {
    const gain = ctx.createGain();
    // Slow swells are lovely over ten steps and silent over two, so held notes come in faster.
    if (this.holding) attack = Math.min(attack, 0.14);
    const sustain = Math.max(0.0002, peak * sustainRatio);
    const decayEnd = t + attack + decay;
    const releaseStart = Math.max(holdEnd, decayEnd);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    gain.gain.exponentialRampToValueAtTime(sustain, decayEnd);
    if (this.holding) return { node: gain, endTime: decayEnd };
    if (releaseStart > decayEnd) gain.gain.setValueAtTime(sustain, releaseStart);
    gain.gain.exponentialRampToValueAtTime(0.0001, releaseStart + release);
    return { node: gain, endTime: releaseStart + release };
  }

  private noiseSource(ctx: AudioContext, buffer: AudioBuffer, loop = true): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    return source;
  }

  private finish(out: GainNode, sources: AudioScheduledSourceNode[], endTime: number): void {
    const stopAt = endTime + 0.08;
    if (this.holding) this.holding.push(...sources);
    else sources.forEach((source) => {
      try {
        source.stop(stopAt);
      } catch {
        // Already stopped.
      }
    });
    const last = sources[sources.length - 1];
    if (last) {
      this.budget.running += sources.length;
      last.onended = () => {
        this.budget.running -= sources.length;
        try {
          out.disconnect();
        } catch {
          // Already disconnected.
        }
      };
    }
  }

  /* ----------------------------- voices ----------------------------- */

  private curveFor(amount: number): Float32Array<ArrayBuffer> {
    let curve = this.curves.get(amount);
    if (!curve) {
      curve = makeDriveCurve(amount);
      this.curves.set(amount, curve);
    }
    return curve;
  }

  /** Plays any recipe: tones and noise, through a filter or a vowel, then drive and one loudness shape. */
  private voicePatch(out: GainNode, inst: Instrument, patch: Patch, offset: number, t: number, velocity: number, stepDur: number): void {
    const ctx = this.ctx!;
    const f = inst.pitched ? frequencyFor(inst, offset) : cutoffFor(inst, offset);
    const nyquist = ctx.sampleRate / 2.1;
    const sources: AudioScheduledSourceNode[] = [];
    const oscillators: OscillatorNode[] = [];
    const run = (source: AudioScheduledSourceNode, at = t) => {
      source.start(at);
      sources.push(source);
    };
    const hit = patch.rest === 0;
    const gate = Math.max(patch.attack + 0.08, stepDur * inst.sustainSteps);
    const length = hit ? patch.attack + patch.decay : gate;
    /** Parts that die away early are switched off then, instead of running silently to the end. */
    const runFor = (source: AudioScheduledSourceNode, decay: number | undefined) => {
      if (this.holding || !decay || decay + 0.12 > length) {
        run(source);
        return;
      }
      source.start(t);
      source.stop(t + decay + 0.08);
    };

    const mix = ctx.createGain();
    for (const part of patch.tones ?? []) {
      const copies = this.budget.isTight ? 1 : (part.copies ?? 1);
      const level = part.decay ? this.percGain(ctx, t, part.gain, 0.002, part.decay) : ctx.createGain();
      if (!part.decay) level.gain.value = part.gain / Math.sqrt(copies);
      level.connect(mix);
      for (let copy = 0; copy < copies; copy++) {
        const spread = copies > 1 ? ((copy / (copies - 1)) * 2 - 1) * (part.spread ?? 0) : 0;
        const pitch = f * (part.ratio ?? 1);
        if (pitch >= nyquist) continue;
        const osc = this.tone(ctx, part.wave, pitch, (part.detune ?? 0) + spread);
        if (patch.drop) {
          osc.frequency.setValueAtTime(Math.min(nyquist, pitch * patch.drop.from), t);
          osc.frequency.exponentialRampToValueAtTime(pitch, t + patch.drop.time);
        }
        if (part.fm) {
          const { ratio, depth, decay, rest = 0.001 } = part.fm;
          const bender = this.tone(ctx, 'sine', pitch * ratio);
          const amount = ctx.createGain();
          amount.gain.setValueAtTime(pitch * depth, t);
          amount.gain.exponentialRampToValueAtTime(Math.max(0.01, pitch * depth * rest), t + decay);
          bender.connect(amount).connect(osc.frequency);
          runFor(bender, part.decay);
        }
        osc.connect(level);
        oscillators.push(osc);
        runFor(osc, part.decay);
      }
    }

    // A held hit rings on quietly, like the other percussion.
    const amp = hit
      ? { node: this.percGain(ctx, t, velocity, patch.attack, patch.decay), endTime: t + patch.attack + patch.decay }
      : this.sustainGain(ctx, t, velocity, patch.attack, patch.decay, patch.rest, t + gate, patch.release ?? 0.1);

    let chain: AudioNode = mix;
    if (patch.filter) {
      const { type = 'lowpass', from, to, time, q = 0.7, low = 40, high = 16000 } = patch.filter;
      const filter = ctx.createBiquadFilter();
      if (time >= SLOW_SWEEP) filter.frequency.automationRate = 'k-rate';
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(clamp(f * from, low, high), t);
      filter.frequency.exponentialRampToValueAtTime(clamp(f * to, low, high), t + time);
      chain = chain.connect(filter);
    }

    const shift = inst.pitched ? 1 : 2 ** (offset / 12);
    for (const part of patch.noises ?? []) {
      const at = t + (part.at ?? 0);
      const noise = this.noiseSource(ctx, this.whiteNoise);
      const filter = ctx.createBiquadFilter();
      filter.type = part.type;
      filter.frequency.setValueAtTime(clamp(part.freq * shift, 60, nyquist), at);
      if (part.to) filter.frequency.automationRate = 'k-rate';
      if (part.to) filter.frequency.exponentialRampToValueAtTime(clamp(part.to * shift, 60, nyquist), t + Math.max(gate, 0.2));
      filter.Q.value = part.q ?? 0.7;
      const level = part.decay ? this.percGain(ctx, at, part.gain, part.attack ?? 0.001, part.decay) : ctx.createGain();
      if (!part.decay) level.gain.value = part.gain;
      noise.connect(filter).connect(level).connect(amp.node);
      noise.start(at, Math.random() * 1.5);
      sources.push(noise);
    }

    if (patch.vowel) {
      const mouth = ctx.createGain();
      for (const [hertz, q, gain] of patch.vowel) {
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = hertz;
        band.Q.value = q;
        const level = ctx.createGain();
        level.gain.value = gain * 2.4;
        chain.connect(band).connect(level).connect(mouth);
      }
      chain = mouth;
    }
    chain.connect(amp.node);

    let end: AudioNode = amp.node;
    if (patch.tremolo) {
      const wobble = ctx.createGain();
      wobble.gain.value = 1 - patch.tremolo.depth / 2;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = patch.tremolo.rate;
      const depth = ctx.createGain();
      depth.gain.value = patch.tremolo.depth / 2;
      lfo.connect(depth).connect(wobble.gain);
      run(lfo);
      end = end.connect(wobble);
    }
    if (patch.drive) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.curveFor(patch.drive);
      end = end.connect(shaper);
    }
    end.connect(out);

    if (patch.vibrato) {
      const { rate, cents, after = 0 } = patch.vibrato;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.setValueAtTime(after > 0 ? 0 : cents, t + 0.001);
      if (after > 0) {
        depth.gain.setValueAtTime(0, t + after);
        depth.gain.linearRampToValueAtTime(cents, t + after + 0.3);
      }
      lfo.connect(depth);
      oscillators.forEach((osc) => depth.connect(osc.detune));
      run(lfo);
    }
    this.finish(out, sources, amp.endTime);
  }

  private voiceKick(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const body = this.tone(ctx, 'sine', f);
    body.frequency.setValueAtTime(f * 3.4, t);
    body.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    body.frequency.exponentialRampToValueAtTime(f * 0.84, t + 0.32);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.98 * velocity, t + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.34 * velocity, t + 0.15);
    amp.gain.exponentialRampToValueAtTime(this.holding ? 0.3 * velocity : 0.0001, t + 0.42);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.driveCurve;
    body.connect(amp).connect(shaper).connect(out);

    const click = this.noiseSource(ctx, this.whiteNoise);
    const clickFilter = ctx.createBiquadFilter();
    clickFilter.type = 'highpass';
    clickFilter.frequency.value = 1400;
    const clickGain = this.percGain(ctx, t, 0.12 * velocity, 0.001, 0.014);
    click.connect(clickFilter).connect(clickGain).connect(out);
    click.start(t, Math.random() * 1.5);

    body.start(t);
    this.finish(out, [body, click], t + 0.44);
  }

  private voiceClap(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const cutoff = clamp(cutoffFor(inst, offset), 700, 4200);
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 460;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = cutoff;
    band.Q.value = 1.15;
    highpass.connect(band).connect(out);

    const bursts: Array<[number, number, number]> = [
      [0, 0.075, 0.022],
      [0.012, 0.1, 0.02],
      [0.025, 0.16, 0.022],
      [0.048, 0.46, 0.16],
    ];
    const sources: AudioScheduledSourceNode[] = [];
    bursts.forEach(([at, peak, decay]) => {
      const noise = this.noiseSource(ctx, this.whiteNoise);
      const gain = this.percGain(ctx, t + at, peak * velocity, 0.002, decay);
      noise.connect(gain).connect(highpass);
      noise.start(t + at, Math.random() * 1.5);
      sources.push(noise);
    });

    const body = this.tone(ctx, 'sine', clamp(cutoff * 0.22, 150, 320));
    const bodyGain = this.percGain(ctx, t + 0.046, 0.12 * velocity, 0.003, 0.075);
    body.connect(bodyGain).connect(out);
    body.start(t + 0.046);
    sources.push(body);

    this.finish(out, sources, t + 0.27);
  }

  private voiceHat(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const open = inst.kind === 'ohat';
    const decay = open || this.holding ? 0.36 : 0.052;
    const cutoff = clamp(cutoffFor(inst, offset), 1800, 12000);

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 5600;
    highpass.Q.value = 0.7;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = clamp(cutoff, 3200, 10800);
    band.Q.value = 0.75;
    const amp = this.percGain(ctx, t, (open ? 0.34 : 0.4) * velocity, 0.002, decay);
    highpass.connect(band).connect(amp).connect(out);

    const sources: AudioScheduledSourceNode[] = [];
    const noise = this.noiseSource(ctx, this.whiteNoise);
    noise.connect(highpass);
    noise.start(t, Math.random() * 1.5);
    sources.push(noise);

    const metal = ctx.createBufferSource();
    metal.buffer = this.metal ??= makeMetal(ctx);
    metal.loop = true;
    metal.playbackRate.value = clamp(cutoff / 10.5, 280, 780) / METAL_BASE;
    this.bendable?.push(metal.detune);
    metal.connect(highpass);
    metal.start(t);
    sources.push(metal);

    this.finish(out, sources, t + decay + 0.035);
  }

  private voiceAcid(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.11, stepDur * inst.sustainSteps);
    const baseCutoff = clamp(f * 4.6, 190, 900);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 11;
    filter.frequency.setValueAtTime(clamp(baseCutoff * 0.55, 130, 1000), t);
    filter.frequency.exponentialRampToValueAtTime(clamp(baseCutoff * 8, 650, 3800), t + 0.02);
    filter.frequency.exponentialRampToValueAtTime(clamp(baseCutoff * 1.5, 220, 1300), t + gate + 0.1);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.driveCurve;
    shaper.oversample = '2x';
    const amp = this.sustainGain(ctx, t, 0.6 * velocity, 0.006, 0.12, 0.66, t + gate, 0.16);
    shaper.connect(filter).connect(amp.node).connect(out);

    const mix = ctx.createGain();
    const saw = this.tone(ctx, 'sawtooth', f);
    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.68;
    const square = this.tone(ctx, 'square', f * 0.5);
    const squareGain = ctx.createGain();
    squareGain.gain.value = 0.17;
    saw.connect(sawGain).connect(mix);
    square.connect(squareGain).connect(mix);
    mix.connect(shaper);
    saw.start(t);
    square.start(t);
    this.finish(out, [saw, square], amp.endTime);
  }

  private voiceOrgan(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.18, stepDur * inst.sustainSteps);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = clamp(f * 5.6, 1200, 3400);
    filter.Q.value = 0.4;

    const amp = this.sustainGain(ctx, t, 0.5 * velocity, 0.012, 0.16, 0.72, t + gate, 0.22);
    filter.connect(amp.node).connect(out);

    const partials: Array<{ mult: number; gain: number; type: OscillatorType; detune: number }> = [
      { mult: 1, gain: 0.55, type: 'sine', detune: -4 },
      { mult: 1.5, gain: 0.17, type: 'sine', detune: 4 },
      { mult: 2, gain: 0.34, type: 'sine', detune: -3 },
      { mult: 3, gain: 0.13, type: 'sine', detune: 3 },
      { mult: 4, gain: 0.09, type: 'triangle', detune: 0 },
    ];
    const sources: AudioScheduledSourceNode[] = [];
    const oscillators: OscillatorNode[] = [];
    partials.forEach(({ mult, gain, type, detune }) => {
      const osc = this.tone(ctx, type, f * mult, detune);
      const level = ctx.createGain();
      level.gain.value = gain;
      osc.connect(level).connect(filter);
      osc.start(t);
      oscillators.push(osc);
      sources.push(osc);
    });

    // Classic rotary-speaker shimmer.
    const lfo = this.tone(ctx, 'sine', 6.1);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 5.5;
    lfo.connect(lfoDepth);
    oscillators.forEach((osc) => lfoDepth.connect(osc.detune));
    lfo.start(t);
    sources.push(lfo);

    this.finish(out, sources, amp.endTime);
  }

  private voiceStab(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
    chord: number[] = [0, 3, 7, 10],
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.14, stepDur * inst.sustainSteps);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.15;
    filter.frequency.setValueAtTime(clamp(f * 9, 800, 5200), t);
    filter.frequency.exponentialRampToValueAtTime(clamp(f * 2.4, 280, 1500), t + 0.26);

    const amp = this.sustainGain(ctx, t, 0.33 * velocity, 0.006, 0.16, 0.46, t + gate, 0.18);
    filter.connect(amp.node).connect(out);

    const sources: AudioScheduledSourceNode[] = [];
    chord.forEach((semitones, index) => {
      const osc = this.tone(ctx, 'sawtooth', f * 2 ** (semitones / 12), index % 2 === 0 ? -6 : 6);
      const gain = ctx.createGain();
      gain.gain.value = 0.2;
      osc.connect(gain).connect(filter);
      osc.start(t);
      sources.push(osc);
    });
    this.finish(out, sources, amp.endTime);
  }

  private voiceRim(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const cutoff = clamp(cutoffFor(inst, offset), 900, 4200);
    const ping = this.tone(ctx, 'triangle', clamp(cutoff * 0.56, 420, 1500));
    const pingGain = this.percGain(ctx, t, 0.42 * velocity, 0.001, this.holding ? 0.4 : 0.045);
    ping.connect(pingGain).connect(out);
    ping.start(t);

    const noise = this.noiseSource(ctx, this.whiteNoise);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = clamp(cutoff, 1000, 5000);
    band.Q.value = 2.2;
    const noiseGain = this.percGain(ctx, t, 0.42 * velocity, 0.001, 0.034);
    noise.connect(band).connect(noiseGain).connect(out);
    noise.start(t, Math.random() * 1.5);

    this.finish(out, [ping, noise], t + 0.09);
  }

  private voiceKalimba(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const partials = [
      { mult: 1, peak: 0.56, decay: 1.25, type: 'sine' as OscillatorType },
      { mult: 2, peak: 0.17, decay: 0.36, type: 'sine' as OscillatorType },
      { mult: 3.01, peak: 0.075, decay: 0.18, type: 'sine' as OscillatorType },
      { mult: 5.42, peak: 0.03, decay: 0.065, type: 'sine' as OscillatorType },
    ];
    const sources: AudioScheduledSourceNode[] = [];
    let endTime = 0;
    partials.forEach(({ mult, peak, decay, type }) => {
      const osc = this.tone(ctx, type, f * mult);
      const gain = this.percGain(ctx, t, peak * velocity, 0.004, decay);
      osc.connect(gain).connect(out);
      osc.start(t);
      sources.push(osc);
      endTime = Math.max(endTime, t + decay + 0.02);
    });
    // Tiny breathy pluck for the mallet attack.
    const click = this.noiseSource(ctx, this.whiteNoise);
    const clickFilter = ctx.createBiquadFilter();
    clickFilter.type = 'bandpass';
    clickFilter.frequency.value = Math.min(5200, f * 5);
    clickFilter.Q.value = 1.8;
    const clickGain = this.percGain(ctx, t, 0.06 * velocity, 0.002, 0.025);
    click.connect(clickFilter).connect(clickGain).connect(out);
    click.start(t, Math.random() * 1.5);
    sources.push(click);
    this.finish(out, sources, endTime);
  }

  private voiceBells(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const decay = 2.2;
    const carrier = this.tone(ctx, 'sine', f);
    const modulator = this.tone(ctx, 'sine', f * 3.5);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(f * 2.6, t);
    modGain.gain.exponentialRampToValueAtTime(f * 0.42, t + 0.22);
    modGain.gain.exponentialRampToValueAtTime(f * 0.045, t + decay);
    modulator.connect(modGain).connect(carrier.frequency);

    const amp = this.percGain(ctx, t, 0.42 * velocity, 0.005, decay);
    carrier.connect(amp).connect(out);

    // A soft octave shimmer, slightly sharp, for a bell-like halo.
    const halo = this.tone(ctx, 'sine', f * 2.01);
    const haloGain = this.percGain(ctx, t, 0.075 * velocity, 0.006, 1.15);
    halo.connect(haloGain).connect(out);

    carrier.start(t);
    modulator.start(t);
    halo.start(t);
    this.finish(out, [carrier, halo, modulator], t + decay + 0.05);
  }

  private voicePiano(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(3400, f * 6.5);
    filter.Q.value = 0.4;
    filter.connect(out);

    const partials = [
      { mult: 1, peak: 0.48, decay: 2.05, type: 'sine' as OscillatorType },
      { mult: 2, peak: 0.16, decay: 1.0, type: 'sine' as OscillatorType },
      { mult: 3, peak: 0.065, decay: 0.55, type: 'triangle' as OscillatorType },
      { mult: 4.01, peak: 0.032, decay: 0.32, type: 'sine' as OscillatorType },
      { mult: 6.02, peak: 0.015, decay: 0.16, type: 'sine' as OscillatorType },
    ];
    const sources: AudioScheduledSourceNode[] = [];
    let endTime = 0;
    partials.forEach(({ mult, peak, decay, type }) => {
      const osc = this.tone(ctx, type, f * mult);
      const gain = this.percGain(ctx, t, peak * velocity, 0.006, decay);
      osc.connect(gain).connect(filter);
      osc.start(t);
      sources.push(osc);
      endTime = Math.max(endTime, t + decay + 0.03);
    });

    const hammer = this.noiseSource(ctx, this.whiteNoise);
    const hammerFilter = ctx.createBiquadFilter();
    hammerFilter.type = 'lowpass';
    hammerFilter.frequency.value = 1100;
    const hammerGain = this.percGain(ctx, t, 0.035 * velocity, 0.002, 0.02);
    hammer.connect(hammerFilter).connect(hammerGain).connect(filter);
    hammer.start(t, Math.random() * 1.5);
    sources.push(hammer);
    this.finish(out, sources, endTime);
  }

  private voiceBreath(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.5, stepDur * inst.sustainSteps);

    const noise = this.noiseSource(ctx, this.pinkNoise);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = clamp(f * 3.1, 420, 2600);
    band.Q.value = 1.3;
    const air = this.sustainGain(ctx, t, 0.62 * velocity, 0.42, 0.6, 0.48, t + gate, 1.35);
    noise.connect(band).connect(air.node).connect(out);
    noise.start(t, Math.random() * 1.4);

    const body = this.tone(ctx, 'sine', f);
    const bodyGain = this.sustainGain(ctx, t, 0.3 * velocity, 0.5, 0.7, 0.6, t + gate, 1.5);
    body.connect(bodyGain.node).connect(out);
    body.start(t);

    // A slow filter drift keeps the pad alive without a visible LFO.
    band.frequency.setValueAtTime(clamp(f * 2.7, 360, 2400), t);
    band.frequency.linearRampToValueAtTime(clamp(f * 3.5, 440, 3000), t + gate + 0.4);

    this.finish(out, [body, noise], Math.max(air.endTime, bodyGain.endTime));
  }

  private voiceGuitar(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(2600, Math.max(1100, f * 7));
    filter.Q.value = 0.6;
    filter.connect(out);

    const partials = [
      { mult: 1, peak: 0.5, decay: 1.25, type: 'triangle' as OscillatorType },
      { mult: 2, peak: 0.24, decay: 0.56, type: 'triangle' as OscillatorType },
      { mult: 3, peak: 0.13, decay: 0.33, type: 'sine' as OscillatorType },
      { mult: 4.01, peak: 0.07, decay: 0.2, type: 'sine' as OscillatorType },
      { mult: 5.02, peak: 0.035, decay: 0.13, type: 'sine' as OscillatorType },
    ];
    const sources: AudioScheduledSourceNode[] = [];
    let endTime = 0;
    partials.forEach(({ mult, peak, decay, type }) => {
      const osc = this.tone(ctx, type, f * mult, mult === 1 ? -2 : 0);
      const gain = this.percGain(ctx, t, peak * velocity, 0.005, decay);
      osc.connect(gain).connect(filter);
      osc.start(t);
      sources.push(osc);
      endTime = Math.max(endTime, t + decay + 0.03);
    });

    const pick = this.noiseSource(ctx, this.whiteNoise);
    const pickFilter = ctx.createBiquadFilter();
    pickFilter.type = 'bandpass';
    pickFilter.frequency.value = clamp(f * 2.6, 500, 3000);
    pickFilter.Q.value = 1.1;
    const pickGain = this.percGain(ctx, t, 0.11 * velocity, 0.002, 0.032);
    pick.connect(pickFilter).connect(pickGain).connect(filter);
    pick.start(t, Math.random() * 1.5);
    sources.push(pick);
    this.finish(out, sources, endTime);
  }

  private voicePad(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.7, stepDur * inst.sustainSteps);
    const cutoff = clamp(f * 5.4, 460, 1700);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff * 0.6, t);
    filter.frequency.linearRampToValueAtTime(cutoff, t + 1.1);
    filter.Q.value = 0.6;

    const amp = this.sustainGain(ctx, t, 0.88 * velocity, 0.34, 0.55, 0.68, t + gate, 1.75);
    filter.connect(amp.node).connect(out);

    const sawA = this.tone(ctx, 'sawtooth', f, -6);
    const sawB = this.tone(ctx, 'sawtooth', f, 6);
    const sub = this.tone(ctx, 'sine', f * 0.5);
    const gA = ctx.createGain();
    const gB = ctx.createGain();
    const gSub = ctx.createGain();
    gA.gain.value = 0.15;
    gB.gain.value = 0.15;
    gSub.gain.value = 0.2;
    sawA.connect(gA).connect(filter);
    sawB.connect(gB).connect(filter);
    sub.connect(gSub).connect(filter);
    sawA.start(t);
    sawB.start(t);
    sub.start(t);
    this.finish(out, [sawA, sawB, sub], amp.endTime);
  }

  private voiceDrone(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.9, stepDur * inst.sustainSteps);
    const cutoff = clamp(f * 4.2, 250, 900);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 0.7;

    const lfo = this.tone(ctx, 'sine', 0.16);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = cutoff * 0.18;
    lfo.connect(lfoDepth).connect(filter.frequency);

    const amp = this.sustainGain(ctx, t, 0.92 * velocity, 0.72, 0.8, 0.8, t + gate, 2.15);
    filter.connect(amp.node).connect(out);

    const sine = this.tone(ctx, 'sine', f);
    const gSine = ctx.createGain();
    gSine.gain.value = 0.42;
    const reed = this.tone(ctx, 'sawtooth', f, 5);
    const gReed = ctx.createGain();
    gReed.gain.value = 0.13;
    sine.connect(gSine).connect(filter);
    reed.connect(gReed).connect(filter);

    sine.start(t);
    reed.start(t);
    lfo.start(t);
    this.finish(out, [sine, reed, lfo], amp.endTime);
  }

  private voiceBass(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const f = frequencyFor(inst, offset);
    const gate = Math.max(0.16, stepDur * inst.sustainSteps);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.driveCurve;
    shaper.oversample = '2x';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = clamp(f * 8, 340, 980);
    filter.Q.value = 0.8;

    const amp = this.sustainGain(ctx, t, 0.9 * velocity, 0.014, 0.24, 0.64, t + gate, 0.32);
    shaper.connect(filter).connect(amp.node).connect(out);

    const sine = this.tone(ctx, 'sine', f);
    const tri = this.tone(ctx, 'triangle', f, 3);
    const gSine = ctx.createGain();
    const gTri = ctx.createGain();
    gSine.gain.value = 0.58;
    gTri.gain.value = 0.24;
    sine.connect(gSine).connect(shaper);
    tri.connect(gTri).connect(shaper);
    sine.start(t);
    tri.start(t);
    this.finish(out, [sine, tri], amp.endTime);
  }

  private voiceRain(
    out: GainNode,
    inst: Instrument,
    offset: number,
    t: number,
    velocity: number,
    stepDur: number,
  ): void {
    const ctx = this.ctx!;
    const cutoff = clamp(cutoffFor(inst, offset), 240, 8500);
    const gate = Math.max(0.28, stepDur * inst.sustainSteps);
    const sources: AudioScheduledSourceNode[] = [];
    let endTime = 0;

    // Layered wash.
    const white = this.noiseSource(ctx, this.whiteNoise);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = cutoff;
    band.Q.value = 0.65;
    const wash = this.sustainGain(ctx, t, 0.34 * velocity, 0.09, 0.26, 0.62, t + gate, 0.6);
    white.connect(band).connect(wash.node).connect(out);
    white.start(t, Math.random() * 1.4);
    sources.push(white);
    endTime = Math.max(endTime, wash.endTime);

    const pink = this.noiseSource(ctx, this.pinkNoise);
    const lowPass = ctx.createBiquadFilter();
    lowPass.type = 'bandpass';
    lowPass.frequency.value = cutoff * 0.58;
    lowPass.Q.value = 0.4;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.55;
    pink.connect(lowPass).connect(lowGain).connect(wash.node);
    pink.start(t, Math.random() * 1.4);
    sources.push(pink);

    // A few pitched droplets give the wash a "rain on glass" character.
    const drops = 4;
    for (let i = 0; i < drops; i++) {
      const dropTime = t + 0.03 + Math.random() * Math.min(0.55, gate);
      const dropFreq = clamp(cutoff * (1.5 + Math.random() * 1.9), 780, 6200);
      const drop = this.tone(ctx, 'sine', dropFreq);
      const dropGain = this.percGain(ctx, dropTime, (0.022 + Math.random() * 0.018) * velocity, 0.003, 0.055 + Math.random() * 0.04);
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 1.4 - 0.7;
      drop.connect(dropGain).connect(pan).connect(out);
      drop.start(dropTime);
      sources.push(drop);
      endTime = Math.max(endTime, dropTime + 0.12);
    }

    this.finish(out, sources, endTime);
  }

  private voiceShaker(out: GainNode, inst: Instrument, offset: number, t: number, velocity: number): void {
    const ctx = this.ctx!;
    const cutoff = clamp(cutoffFor(inst, offset), 1300, 12000);
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 1500;
    highpass.Q.value = 0.5;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = cutoff;
    band.Q.value = 0.95;

    const mix = ctx.createGain();
    mix.gain.value = 1;
    highpass.connect(band).connect(mix).connect(out);

    const burstA = this.noiseSource(ctx, this.whiteNoise);
    const envA = this.percGain(ctx, t, 0.4 * velocity, 0.003, this.holding ? 0.2 : 0.085);
    burstA.connect(envA).connect(mix);
    burstA.start(t, Math.random() * 1.5);

    const burstB = this.noiseSource(ctx, this.whiteNoise);
    const envB = this.percGain(ctx, t + 0.036, 0.13 * velocity, 0.002, 0.045);
    burstB.connect(envB).connect(mix);
    burstB.start(t + 0.036, Math.random() * 1.5);

    this.finish(out, [burstA, burstB], t + 0.22);
  }
}

export type { InstrumentKind };
