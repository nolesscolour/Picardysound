import { describe, expect, it } from 'vitest';
import { Budget } from './budget';

/** Runs the clocks for a number of half seconds, with sound at `share` of real time. */
function run(budget: Budget, windows: number, share: number, clock: { audio: number; wall: number }): number {
  let warned = 0;
  for (let i = 0; i < windows; i++) {
    clock.wall += 510;
    clock.audio += 0.51 * share;
    if (budget.check(clock.audio, clock.wall)) warned++;
  }
  return warned;
}

describe('keeping up', () => {
  it('leaves a device that copes alone', () => {
    const budget = new Budget();
    budget.running = 900;
    expect(run(budget, 100, 1, { audio: 0, wall: 0 })).toBe(0);
    expect(budget.isFull).toBe(false);
    expect(budget.isTight).toBe(false);
  });

  it('ignores one slow moment, a sleeping tab and paused audio', () => {
    const budget = new Budget();
    budget.running = 300;
    const clock = { audio: 0, wall: 0 };
    run(budget, 4, 1, clock);
    run(budget, 1, 0.3, clock);
    run(budget, 3, 1, clock);
    clock.wall += 60000;
    run(budget, 3, 1, clock);
    run(budget, 5, 0, clock);
    expect(budget.isTight).toBe(false);
  });

  it('cuts back when sound falls behind, says so once, then lets notes back in', () => {
    const budget = new Budget();
    budget.running = 400;
    const clock = { audio: 0, wall: 0 };
    expect(run(budget, 4, 0.4, clock)).toBe(1);
    expect(budget.limit).toBeLessThan(200);
    expect(budget.limit).toBeGreaterThanOrEqual(40);
    expect(budget.isFull).toBe(true);
    run(budget, 1000, 1, clock);
    expect(budget.isTight).toBe(false);
  });
});
