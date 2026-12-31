import { snapToScale, voiceStabChord } from '../audio/harmony';
import { getInstrument, type InstrumentKind } from '../data/instruments';
import { LANES, noteAt, type HeldNote, type Lane } from './lanes';
import { LEVEL_REST, gainOf, levelOf } from './level';
import { lineOf } from './piano';
import { stepsIn, type PatternSnapshot } from './state';

/** `live` is what the room hears. `cue` is the draft in the headphones, or null when cue is off. */
export interface PlaybackLayers {
  live: PatternSnapshot;
  cue: PatternSnapshot | null;
  /** When set, the headphones hear only this row. */
  soloRow: number | null;
  /** When set, the headphones hear only this layer. */
  soloLane?: number | null;
  /** The headphones hear only the piano roll. */
  soloPiano?: boolean;
}

export interface PlayedNote {
  offset: number;
  chord?: number[];
  /** Loudness multiplier from the volumes that apply. Missing means 1. */
  gain?: number;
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
  const cell = step === null ? LEVEL_REST : (pattern.cellLevel[row][step] ?? LEVEL_REST);
  return { ...resolveKind(pattern, pattern.rowInstruments[row], offset, isLast), gain: gainOf(pattern.rowLevel[row], cell) };
}

export interface SoundingLane extends PlayedNote {
  kind: InstrumentKind;
  /** True where the note begins, unless it fills the loop and simply never stops. */
  attack: boolean;
}

/** From `at` (0 to 1 through the step) a layer holds `note`, or nothing. */
export interface LaneChange {
  at: number;
  note: SoundingLane | null;
}

/** What a layer does during one step: what it holds as the step begins, then every start and stop inside it. */
export function laneChanges(pattern: PatternSnapshot, index: number, step: number, ignoreMute = false): LaneChange[] {
  return changesOf(pattern, pattern.lanes[index], step, ignoreMute);
}

function changesOf(pattern: PatternSnapshot, lane: Lane | undefined, step: number, ignoreMute: boolean): LaneChange[] {
  if (!lane || (lane.muted && !ignoreMute)) return [{ at: 0, note: null }];
  const loop = stepsIn(pattern);
  const local = step % loop;
  const sound = (note: HeldNote, attack: boolean): SoundingLane => ({
    ...resolveKind(pattern, lane.kind, lane.pitch + note.offset),
    gain: gainOf(levelOf(lane), levelOf(note)),
    kind: lane.kind,
    attack: attack && note.length < loop,
  });
  const first = noteAt(lane, local);
  const changes: LaneChange[] = [{ at: 0, note: first && sound(first, first.start === local) }];
  for (const note of lane.notes) {
    const end = note.start + note.length;
    if (note.start > local && note.start < local + 1) changes.push({ at: note.start - local, note: sound(note, true) });
    if (end > local && end < local + 1) changes.push({ at: end - local, note: null });
  }
  return changes;
}

/** Held lines are numbered: layers first, then one for every pitch of the piano roll. */
const PIANO_LINE = 100;

/** Every held line a loop has. */
export function heldLines(pattern: PatternSnapshot): number[] {
  const pitches = new Set(pattern.piano.notes.map((note) => note.offset));
  return [...pattern.lanes.keys(), ...[...pitches].map((offset) => PIANO_LINE + offset)];
}

export function lineChanges(pattern: PatternSnapshot, line: number, step: number, ignoreMute = false): LaneChange[] {
  if (line < LANES) return laneChanges(pattern, line, step, ignoreMute);
  return changesOf(pattern, lineOf(pattern.piano, line - PIANO_LINE), step, ignoreMute);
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
  if (typeof layers.soloLane === 'number' || layers.soloPiano) return null;
  if (layers.soloRow !== null && layers.soloRow !== row) return null;
  return cellNote(layers.cue, row, step, layers.soloRow === row);
}

export function cueLineChanges(layers: PlaybackLayers, line: number, step: number): LaneChange[] {
  const solo = typeof layers.soloLane === 'number' || Boolean(layers.soloPiano);
  const chosen = layers.soloPiano ? line >= LANES : layers.soloLane === line;
  if (!layers.cue || layers.soloRow !== null || (solo && !chosen)) return [{ at: 0, note: null }];
  return lineChanges(layers.cue, line, step, solo);
}

/** Seconds to push back every second 16th. 50 is straight, 66 is close to triplets. */
export function swingDelay(step: number, stepDur: number, swing: number): number {
  return step % 2 === 1 ? ((swing - 50) / 50) * stepDur : 0;
}

export function hasSound(pattern: PatternSnapshot): boolean {
  return (
    pattern.tiles.some((cells, row) => !pattern.rowMuted[row] && cells.some(Boolean)) ||
    pattern.lanes.some((lane) => !lane.muted && lane.notes.length > 0) ||
    (!pattern.piano.muted && pattern.piano.notes.length > 0)
  );
}

export function layersHaveSound(layers: PlaybackLayers): boolean {
  if (hasSound(layers.live)) return true;
  if (!layers.cue) return false;
  if (layers.soloPiano) return layers.cue.piano.notes.length > 0;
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
