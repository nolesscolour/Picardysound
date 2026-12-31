import { describe, expect, it } from 'vitest';
import { GENRES, ROWS, STEPS } from '../data/instruments';
import { styleLoop } from '../data/styles';
import { homeShow } from './homeLights';
import { createDefaultPattern, withBars, type PatternSnapshot } from './state';

const lit = (pattern: PatternSnapshot) => homeShow(pattern).lights.flat().filter(Boolean).length;
const empty = () => {
  const pattern = createDefaultPattern();
  return { ...pattern, tiles: pattern.tiles.map((row) => row.map(() => false)) };
};

describe('home page lights', () => {
  it('always has a full board', () => {
    for (const pattern of [empty(), createDefaultPattern(), { ...createDefaultPattern(), beatMuted: true }, ...GENRES.map(({ id }) => styleLoop(id))]) {
      const { lights, bpm } = homeShow(pattern);
      expect(lights).toHaveLength(ROWS);
      expect(lights.every((row) => row.length === STEPS)).toBe(true);
      expect(lit(pattern)).toBeGreaterThan(7);
      expect(bpm).toBeGreaterThan(0);
    }
  });

  it('shows your own loop, from its busiest bar', () => {
    const long = withBars(empty(), 4);
    for (let step = 32; step < 48; step++) long.tiles[2][step] = true;
    const { lights, bpm } = homeShow(long);
    expect(bpm).toBe(long.bpm);
    expect(lights[2].every(Boolean)).toBe(true);
    expect(lights[0].some(Boolean)).toBe(false);
  });

  it('lights held notes for as long as they last', () => {
    const loop: PatternSnapshot = { ...empty(), lanes: [{ kind: 'organ', pitch: 0, muted: false, notes: [{ start: 2, length: 9.5, offset: 0 }] }] };
    expect(homeShow(loop).lights[0].map(Boolean).indexOf(true)).toBe(2);
    expect(lit(loop)).toBe(10);
  });
});
