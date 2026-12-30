import { LANES } from '../lib/lanes';
import type { SoundingLane } from '../lib/layers';
import type { AudioEngine, Bus, HeldVoice } from './engine';

/**
 * Keeps held voices in line with the layers, one step at a time. It compares what should
 * be sounding with what is, so stretching, retuning or muting works mid-note.
 */
export class LanePlayer {
  private voices = new Map<number, { key: string; voice: HeldVoice }>();

  constructor(
    private engine: AudioEngine,
    private bus: Bus,
  ) {}

  /** `noteFor` says what each lane holds on this step. */
  sync(noteFor: (lane: number) => SoundingLane | null, time: number): void {
    for (let lane = 0; lane < LANES; lane++) {
      const note = noteFor(lane);
      const current = this.voices.get(lane);
      const key = note ? `${note.kind}:${note.offset}:${note.chord?.join() ?? ''}` : null;
      if (current && key === current.key && !note!.attack) continue;
      if (current) {
        current.voice.stop(time);
        this.voices.delete(lane);
      }
      if (note) {
        const voice = this.engine.startHeld(note.kind, note.offset, time, 0.85, this.bus, note.chord);
        if (voice) this.voices.set(lane, { key: key!, voice });
      }
    }
  }

  stopAll(): void {
    this.voices.forEach(({ voice }) => voice.stop());
    this.voices.clear();
  }
}
