import { describe, expect, it } from 'vitest';
import { generateShuffleSteps, pickShuffleBpm, SHUFFLE_TEMPOS } from './shuffle';
import { DEFAULT_ROW_INSTRUMENTS, INSTRUMENTS, ROWS, STEPS } from './instruments';

describe('shuffle generator', () => {
  it('returns a structured 10-row pattern every time', () => {
    for (let trial = 0; trial < 60; trial++) {
      const steps = generateShuffleSteps(DEFAULT_ROW_INSTRUMENTS);
      expect(steps).toHaveLength(ROWS);
      for (const row of steps) {
        expect(row).toEqual([...row].sort((a, b) => a - b));
        expect(new Set(row).size).toBe(row.length);
        for (const step of row) {
          expect(step).toBeGreaterThanOrEqual(0);
          expect(step).toBeLessThan(STEPS);
        }
      }
      // Kick anchors all four beats, acid anchors the downbeat.
      expect(steps[0]).toEqual(expect.arrayContaining([0, 4, 8, 12]));
      expect(steps[3]).toContain(0);
      expect(steps.reduce((total, row) => total + row.length, 0)).toBeGreaterThanOrEqual(12);
    }
  });

  it('adapts to any set of row voices', () => {
    const kinds = INSTRUMENTS.slice(0, ROWS).map((instrument) => instrument.kind);
    const steps = generateShuffleSteps(kinds);
    expect(steps).toHaveLength(ROWS);
    expect(steps[0]).toContain(0);
    expect(steps.every((row) => row.every((step) => step >= 0 && step < STEPS))).toBe(true);
    expect(steps.reduce((total, row) => total + row.length, 0)).toBeGreaterThanOrEqual(12);
  });

  it('actually varies between rolls', () => {
    const signatures = new Set<string>();
    for (let trial = 0; trial < 16; trial++) signatures.add(JSON.stringify(generateShuffleSteps(DEFAULT_ROW_INSTRUMENTS)));
    expect(signatures.size).toBeGreaterThan(6);
  });

  it('picks shuffle tempos from its published list', () => {
    for (let trial = 0; trial < 20; trial++) {
      expect(SHUFFLE_TEMPOS).toContain(pickShuffleBpm());
    }
  });
});
