import { snapToScale, voiceStabChord } from '../audio/harmony';
import { getInstrument } from '../data/instruments';
import { stepsIn, type PatternSnapshot } from './state';

/** `live` is what the room hears. `cue` is the draft in the headphones, or null when cue is off. */
export interface PlaybackLayers {
  live: PatternSnapshot;
  cue: PatternSnapshot | null;
  /** When set, the headphones hear only this row. */
  soloRow: number | null;
}

export interface PlayedNote {
  offset: number;
  chord?: number[];
}

/**
 * What a row really sounds like once key, scale and chord settings apply. Stored tuning
 * is never rewritten, so turning the scale off brings the original notes back.
 * `step` null means the row's base sound.
 */
export function resolveNote(pattern: PatternSnapshot, row: number, step: number | null): PlayedNote {
  const inst = getInstrument(pattern.rowInstruments[row]);
  const offset = pattern.rowPitch[row] + (step === null ? 0 : (pattern.cellPitch[row][step] ?? 0));
  // Drums keep their own tuning: a kick has no business following the melody's scale.
  if (!inst.pitched || inst.baseMidi === undefined || inst.kind === 'kick') return { offset };
  const midi = snapToScale(inst.baseMidi + offset, pattern.key, pattern.scale);
  if (inst.kind !== 'stab') return { offset: midi - inst.baseMidi };
  const isLast = step !== null && pattern.tiles[row][step] && pattern.tiles[row].lastIndexOf(true) === step;
  const { root, chord } = voiceStabChord(midi, pattern.key, pattern.scale, pattern.chord, isLast);
  return { offset: root - inst.baseMidi, chord };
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
  if (layers.soloRow !== null && layers.soloRow !== row) return null;
  return cellNote(layers.cue, row, step, layers.soloRow === row);
}

/** Seconds to push back every second 16th. 50 is straight, 66 is close to triplets. */
export function swingDelay(step: number, stepDur: number, swing: number): number {
  return step % 2 === 1 ? ((swing - 50) / 50) * stepDur : 0;
}

export function hasSound(pattern: PatternSnapshot): boolean {
  return pattern.tiles.some((cells, row) => !pattern.rowMuted[row] && cells.some(Boolean));
}

export function layersHaveSound(layers: PlaybackLayers): boolean {
  if (hasSound(layers.live)) return true;
  if (!layers.cue) return false;
  if (layers.soloRow !== null) return layers.cue.tiles[layers.soloRow].some(Boolean);
  return hasSound(layers.cue);
}

/** Next tuning value in `direction` that changes the note you hear, or null at the end of the range. */
export function nextOffset(
  pattern: PatternSnapshot,
  row: number,
  step: number | null,
  direction: 1 | -1,
  limit: number,
): number | null {
  const current = step === null ? pattern.rowPitch[row] : (pattern.cellPitch[row][step] ?? 0);
  const heard = resolveNote(pattern, row, step).offset;
  for (let value = current + direction; Math.abs(value) <= limit; value += direction) {
    const trial: PatternSnapshot =
      step === null
        ? { ...pattern, rowPitch: pattern.rowPitch.map((v, r) => (r === row ? value : v)) }
        : {
            ...pattern,
            cellPitch: pattern.cellPitch.map((cells, r) =>
              r === row ? cells.map((v, s) => (s === step ? value : v)) : cells,
            ),
          };
    if (resolveNote(trial, row, step).offset !== heard) return value;
  }
  return null;
}
