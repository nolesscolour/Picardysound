import { snapToScale, voiceStabChord } from '../audio/harmony';
import { getInstrument, type InstrumentKind } from '../data/instruments';
import { noteAt } from './lanes';
import { stepsIn, type PatternSnapshot } from './state';

/** `live` is what the room hears. `cue` is the draft in the headphones, or null when cue is off. */
export interface PlaybackLayers {
  live: PatternSnapshot;
  cue: PatternSnapshot | null;
  /** When set, the headphones hear only this row. */
  soloRow: number | null;
  /** When set, the headphones hear only this layer. */
  soloLane?: number | null;
}

export interface PlayedNote {
  offset: number;
  chord?: number[];
}

export type Feel = Pick<PatternSnapshot, 'key' | 'scale' | 'chord'>;

/**
 * What a sound really plays once key, scale and chord settings apply. Stored tuning
 * is never rewritten, so turning the scale off brings the original notes back.
 */
export function resolveKind(feel: Feel, kind: InstrumentKind, offset: number, isLast = false): PlayedNote {
  const inst = getInstrument(kind);
  // Drums keep their own tuning: a kick has no business following the melody's scale.
  if (!inst.pitched || inst.baseMidi === undefined || kind === 'kick') return { offset };
  const midi = snapToScale(inst.baseMidi + offset, feel.key, feel.scale);
  if (kind !== 'stab') return { offset: midi - inst.baseMidi };
  const { root, chord } = voiceStabChord(midi, feel.key, feel.scale, feel.chord, isLast);
  return { offset: root - inst.baseMidi, chord };
}

/** `step` null means the row's base sound. */
export function resolveNote(pattern: PatternSnapshot, row: number, step: number | null): PlayedNote {
  const offset = pattern.rowPitch[row] + (step === null ? 0 : (pattern.cellPitch[row][step] ?? 0));
  const isLast = step !== null && pattern.tiles[row][step] && pattern.tiles[row].lastIndexOf(true) === step;
  return resolveKind(pattern, pattern.rowInstruments[row], offset, isLast);
}

export interface SoundingLane extends PlayedNote {
  kind: InstrumentKind;
  /** True on the step the note begins, unless it fills the loop and simply never stops. */
  attack: boolean;
}

/** What a layer is holding at a step, or null. */
export function laneNote(pattern: PatternSnapshot, index: number, step: number, ignoreMute = false): SoundingLane | null {
  const lane = pattern.lanes[index];
  if (!lane) return null;
  if (lane.muted && !ignoreMute) return null;
  const loop = stepsIn(pattern);
  const local = step % loop;
  const note = noteAt(lane, local);
  if (!note) return null;
  return {
    ...resolveKind(pattern, lane.kind, lane.pitch + note.offset),
    kind: lane.kind,
    attack: note.start === local && note.length < loop,
  };
}

/** Note to play for a cell, or null when silent. `step` may run past the end; it wraps. */
export function cellNote(pattern: PatternSnapshot, row: number, step: number, ignoreMute = false): PlayedNote | null {
  const local = step % stepsIn(pattern);
  if (!pattern.tiles[row][local]) return null;
  if (pattern.rowMuted[row] && !ignoreMute) return null;
  return resolveNote(pattern, row, local);
}

/** Soloing a muted row still plays it, so you can check it before bringing it in. */
export function cueCellNote(layers: PlaybackLayers, row: number, step: number): PlayedNote | null {
  if (!layers.cue) return null;
  if (typeof layers.soloLane === 'number') return null;
  if (layers.soloRow !== null && layers.soloRow !== row) return null;
  return cellNote(layers.cue, row, step, layers.soloRow === row);
}

export function cueLaneNote(layers: PlaybackLayers, lane: number, step: number): SoundingLane | null {
  if (!layers.cue || layers.soloRow !== null) return null;
  const solo = typeof layers.soloLane === 'number';
  if (solo && layers.soloLane !== lane) return null;
  return laneNote(layers.cue, lane, step, solo);
}

/** Seconds to push back every second 16th. 50 is straight, 66 is close to triplets. */
export function swingDelay(step: number, stepDur: number, swing: number): number {
  return step % 2 === 1 ? ((swing - 50) / 50) * stepDur : 0;
}

export function hasSound(pattern: PatternSnapshot): boolean {
  return (
    pattern.tiles.some((cells, row) => !pattern.rowMuted[row] && cells.some(Boolean)) ||
    pattern.lanes.some((lane) => !lane.muted && lane.notes.length > 0)
  );
}

export function layersHaveSound(layers: PlaybackLayers): boolean {
  if (hasSound(layers.live)) return true;
  if (!layers.cue) return false;
  if (typeof layers.soloLane === 'number') return (layers.cue.lanes[layers.soloLane]?.notes.length ?? 0) > 0;
  if (layers.soloRow !== null) return layers.cue.tiles[layers.soloRow].some(Boolean);
  return hasSound(layers.cue);
}

/** Next value in `direction` that changes the note you hear, or null at the end of the range. */
export function nextHeard(heardAt: (value: number) => number, current: number, direction: 1 | -1, limit: number): number | null {
  const heard = heardAt(current);
  for (let value = current + direction; Math.abs(value) <= limit; value += direction) {
    if (heardAt(value) !== heard) return value;
  }
  return null;
}

/** Same, for a row's tuning or one tile's. */
export function nextOffset(
  pattern: PatternSnapshot,
  row: number,
  step: number | null,
  direction: 1 | -1,
  limit: number,
): number | null {
  const current = step === null ? pattern.rowPitch[row] : (pattern.cellPitch[row][step] ?? 0);
  const base = step === null ? 0 : pattern.rowPitch[row];
  return nextHeard((value) => resolveKind(pattern, pattern.rowInstruments[row], base + value).offset, current, direction, limit);
}
