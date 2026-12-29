import { STEPS } from '../data/instruments';

/** Steps older than this are dropped; replaying them would fire a burst of stacked notes. */
export const LATE_STEP_TOLERANCE = 0.03;

export interface StepClock {
  /** Absolute step counter since the loop started. */
  step: number;
  /** Audio-clock time of that step, in seconds. */
  time: number;
}

/**
 * Advance the clock up to `horizon`. `emit` handles one step and returns its duration.
 * After a stall the clock still counts missed steps (so bar lines stay in phase),
 * but flags them `late` so nothing is played for them.
 */
export function runSteps(
  clock: StepClock,
  now: number,
  horizon: number,
  emit: (step: number, time: number, late: boolean) => number,
): void {
  while (clock.time < horizon) {
    const late = clock.time < now - LATE_STEP_TOLERANCE;
    const duration = emit(clock.step % STEPS, clock.time, late);
    if (!(duration > 0)) return;
    clock.step += 1;
    clock.time += duration;
  }
}
