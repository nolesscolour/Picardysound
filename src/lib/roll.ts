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

/**
 * Step to play while a zone repeats. The real clock keeps counting underneath,
 * so letting go lands on the beat the loop would have reached anyway.
 */
export function rollStep(step: number, roll: Roll | null): number {
  if (!roll) return step;
  roll.start ??= Math.floor(step / roll.size) * roll.size;
  return roll.start + ((step - roll.start) % roll.size);
}
