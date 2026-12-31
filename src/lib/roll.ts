import type { Scope } from './zones';

/** Loop lengths for the hold keys, in steps. */
export const ROLL_SIZES = [
  { size: 16, label: '1 bar' },
  { size: 8, label: '2 beats' },
  { size: 4, label: '1 beat' },
  { size: 2, label: '1/2 beat' },
  { size: 1, label: '1/4 beat' },
] as const;

export interface Roll {
  size: number;
  /** First step of the repeated zone. Filled in by the first step played after the press. */
  start: number | null;
}

/** The moment being looped, per page and for the whole room. */
export type Rolls = Partial<Record<Scope, Roll | null>>;

/** Which step each page plays. */
export interface PageSteps {
  /** The room as a whole. */
  all: number;
  beat: number;
  layers: number;
  piano: number;
}

/**
 * Step to play while a zone repeats. The real clock keeps counting underneath,
 * so letting go lands on the beat the loop would have reached anyway.
 */
export function rollStep(step: number, roll: Roll | null | undefined): number {
  if (!roll) return step;
  roll.start ??= Math.floor(step / roll.size) * roll.size;
  const into = (step - roll.start) % roll.size;
  // A loop on the whole room can jump back to before this one began.
  return roll.start + (into < 0 ? into + roll.size : into);
}

/** A loop on one page runs inside a loop on the whole room. */
export function pageSteps(step: number, rolls: Rolls): PageSteps {
  const all = rollStep(step, rolls.master);
  return { all, beat: rollStep(all, rolls.beat), layers: rollStep(all, rolls.layers), piano: rollStep(all, rolls.piano) };
}
