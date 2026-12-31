import { ROWS, STEPS, getInstrument } from '../data/instruments';
import { styleLoop } from '../data/styles';
import { spanOf } from './lanes';
import { barsIn, stepsIn, type PatternSnapshot } from './state';

/** One bar as colours, row by row. Null is a dark tile. */
export type Lights = (string | null)[][];

export interface Show {
  lights: Lights;
  bpm: number;
}

/** Fewer lit tiles than this looks like a broken page, not a loop. */
const ENOUGH = 8;

function barOf(pattern: PatternSnapshot, bar: number): Lights {
  const loop = stepsIn(pattern);
  const from = bar * STEPS;
  const rows: Lights = pattern.tiles.map((cells, row) => {
    const heard = !pattern.beatMuted && !pattern.rowMuted[row];
    const { color } = getInstrument(pattern.rowInstruments[row]);
    return cells.slice(from, from + STEPS).map((on) => (on && heard ? color : null));
  });
  // Held notes light up the steps they last for, on rows the beat leaves free.
  const held = [
    ...(pattern.lanesMuted ? [] : pattern.lanes.filter((lane) => !lane.muted)),
    ...(pattern.piano.muted ? [] : [...new Set(pattern.piano.notes.map(({ offset }) => offset))].sort((a, b) => b - a).map((offset) => ({
      ...pattern.piano,
      notes: pattern.piano.notes.filter((note) => note.offset === offset),
    }))),
  ];
  const free = rows.flatMap((cells, row) => (cells.some(Boolean) ? [] : [row]));
  held.slice(0, free.length).forEach((line, index) => {
    const { color } = getInstrument(line.kind);
    const span = spanOf(line, loop);
    rows[free[index]] = Array.from({ length: STEPS }, (_, step) => {
      const at = (from + step) % span;
      return line.notes.some(({ start, length }) => start < at + 1 && start + length > at) ? color : null;
    });
  });
  return rows;
}

const count = (lights: Lights) => lights.flat().filter(Boolean).length;

/** What runs across the home page: the busiest bar of your loop, or a house beat when there is too little to show. */
export function homeShow(pattern: PatternSnapshot): Show {
  const busiest = (from: PatternSnapshot) =>
    Array.from({ length: barsIn(from) }, (_, bar) => barOf(from, bar)).reduce((best, next) => (count(next) > count(best) ? next : best));
  const own = busiest(pattern);
  if (count(own) >= ENOUGH) return { lights: own, bpm: pattern.bpm };
  const house = styleLoop('house');
  return { lights: busiest(house).slice(0, ROWS), bpm: house.bpm };
}
