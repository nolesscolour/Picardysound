import { LANES } from '../lib/lanes';

import type { LaneChange, SoundingLane } from '../lib/layers';
import type { AudioEngine, Bus, HeldVoice } from './engine';

const ALL_LAYERS = Array.from({ length: LANES }, (_, index) => index);

/**
 * Keeps held voices in line with the layers, one step at a time. It compares what should
 * be sounding with what is, so stretching, retuning or muting works mid-note. Notes can start and
 * stop anywhere inside a step.
 */
export class LanePlayer {
  private voices = new Map<number, { key: string; gain: number; voices: HeldVoice[] }>();

  constructor(
    private engine: AudioEngine,
    private bus: Bus,
  ) {}

  /** `lines` are the ones that may sound now; anything else still ringing is stopped. `timeAt` turns a place in the step, 0 to 1, into audio time. */
  sync(changesFor: (line: number) => LaneChange[], timeAt: (at: number) => number, lines: number[] = ALL_LAYERS, stepDur = 0.125): void {
    for (const line of this.voices.keys()) if (!lines.includes(line)) this.hold(line, null, timeAt(0), stepDur);
    for (const line of lines) {
      for (const { at, note } of changesFor(line)) this.hold(line, note, timeAt(at), stepDur);
    }
  }

  private hold(lane: number, note: SoundingLane | null, time: number, stepDur: number): void {
    const current = this.voices.get(lane);
    const key = note ? `${note.kind}:${note.offset}:${note.chord?.join() ?? ''}:${note.extra?.map(({ offset }) => offset).join() ?? ''}` : null;
    const gain = note?.gain ?? 1;
    const bend = (voices: HeldVoice[]) => voices.forEach((voice) => voice.bend(note!.bend?.points ?? [], note!.bend?.into ?? 0, time, stepDur));
    if (current && key === current.key && !note!.attack) {
      if (note!.tied) bend(current.voices);
      if (gain !== current.gain) current.voices.forEach((voice) => voice.level(gain, time));
      current.gain = gain;
      return;
    }
    if (current) {
      current.voices.forEach((voice) => voice.stop(time));
      this.voices.delete(lane);
    }
    if (!note) return;
    const start = ({ offset, chord }: Pick<SoundingLane, 'offset' | 'chord'>, from?: number) =>
      this.engine.startHeld(note.kind, offset, time, 0.85, this.bus, chord, gain, { from, zone: lane < LANES ? 'layers' : 'piano' });
    const voices = [start(note, note.from), ...(note.extra ?? []).map((part) => start(part))].filter((voice) => voice !== null);
    if (note.bend) bend(voices);
    if (voices.length > 0) this.voices.set(lane, { key: key!, gain, voices });
  }

  stopAll(): void {
    this.voices.forEach(({ voices }) => voices.forEach((voice) => voice.stop()));
    this.voices.clear();
  }
}
