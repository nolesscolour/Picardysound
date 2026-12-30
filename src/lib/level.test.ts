import { describe, expect, it } from 'vitest';
import { coerceLevel, dragLevel, gainOf, levelOf, withLevel } from './level';

describe('volume', () => {
  it('is untouched at 100, off at 0 and 12 dB up at 200', () => {
    expect(gainOf(100)).toBe(1);
    expect(gainOf(0, 200)).toBe(0);
    expect(20 * Math.log10(gainOf(200))).toBeCloseTo(12, 0);
    expect(gainOf(200, 200, 200)).toBe(8);
  });

  it('is only stored when it differs from normal', () => {
    const note = { start: 0 } as { start: number; level?: number };
    expect(withLevel(note, 100)).toBe(note);
    expect(withLevel(note, 140)).toEqual({ start: 0, level: 140 });
    expect('level' in withLevel(withLevel(note, 140), 100)).toBe(false);
    expect(levelOf(note)).toBe(100);
    expect([coerceLevel(999), coerceLevel(-5), coerceLevel('loud')]).toEqual([200, 0, 100]);
  });

  it('settles on normal when a drag passes close by', () => {
    expect(dragLevel(60, 48)).toBe(100);
    expect(dragLevel(100, 1000)).toBe(200);
    expect(dragLevel(100, -1000)).toBe(0);
  });
});
