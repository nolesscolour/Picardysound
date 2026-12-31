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
  private voices = new Map<number, { key: string; gain: number; voice: HeldVoice }>();

  constructor(
    private engine: AudioEngine,
    private bus: Bus,
  ) {}

  /** `lines` are the ones that may sound now; anything else still ringing is stopped. `timeAt` turns a place in the step, 0 to 1, into audio time. */
  sync(changesFor: (line: number) => LaneChange[], timeAt: (at: number) => number, lines: number[] = ALL_LAYERS): void {
    for (const line of this.voices.keys()) if (!lines.includes(line)) this.hold(line, null, timeAt(0));
    for (const line of lines) {
      for (const { at, note } of changesFor(line)) this.hold(line, note, timeAt(at));
    }
  }

  private hold(lane: number, note: SoundingLane | null, time: number): void {
    const current = this.voices.get(lane);
    const key = note ? `${note.kind}:${note.offset}:${note.chord?.join() ?? ''}` : null;
    const gain = note?.gain ?? 1;
    if (current && key === current.key && !note!.attack) {
      if (gain !== current.gain) current.voice.level(gain, time);
      current.gain = gain;
      return;
    }
    if (current) {
      current.voice.stop(time);
      this.voices.delete(lane);
    }
    if (!note) return;
    const voice = this.engine.startHeld(note.kind, note.offset, time, 0.85, this.bus, note.chord, gain);
    if (voice) this.voices.set(lane, { key: key!, gain, voice });
  }

  stopAll(): void {
    this.voices.forEach(({ voice }) => voice.stop());
    this.voices.clear();
  }
}
