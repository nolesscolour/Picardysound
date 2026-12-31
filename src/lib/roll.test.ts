import { describe, expect, it } from 'vitest';
import { pageSteps, rollStep, type Rolls } from './roll';

describe('looping a moment', () => {
  it('repeats the zone it was pressed in', () => {
    const roll = { size: 4, start: null };
    expect([9, 10, 11, 12, 13].map((step) => rollStep(step, roll))).toEqual([9, 10, 11, 8, 9]);
  });

  it('on one page leaves the others running', () => {
    const rolls: Rolls = { layers: { size: 2, start: null } };
    expect([4, 5, 6, 7].map((step) => pageSteps(step, rolls))).toEqual([
      { all: 4, beat: 4, layers: 4, piano: 4 },
      { all: 5, beat: 5, layers: 5, piano: 5 },
      { all: 6, beat: 6, layers: 4, piano: 6 },
      { all: 7, beat: 7, layers: 5, piano: 7 },
    ]);
  });

  it('never leaves the loop when the room jumps back past a page’s own zone', () => {
    const rolls: Rolls = { beat: { size: 2, start: null } };
    pageSteps(14, rolls);
    rolls.master = { size: 16, start: null };
    for (let step = 15; step < 80; step++) {
      const { all, beat } = pageSteps(step, rolls);
      expect(all).toBeGreaterThanOrEqual(0);
      expect([14, 15]).toContain(beat);
    }
  });
});
