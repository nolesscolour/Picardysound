/**
 * Smallest move a note can make, in steps: about 4 ms, which nobody can hear as a jump. A power of
 * two keeps every position exact, and notes are found by their start, so that matters.
 */
export const FINE = 1 / 32;
export const toFine = (steps: number) => Math.round(steps / FINE) * FINE;
