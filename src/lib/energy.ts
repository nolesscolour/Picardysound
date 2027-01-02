import { ROWS, STEPS, type InstrumentKind } from '../data/instruments';
import { partOf } from '../data/shuffle';
import { clamp } from '../audio/theory';
import type { PatternSnapshot } from './state';

/** -100 leaves the bones of the beat, 0 is what you wrote, 100 is as busy as it gets. */
export const ENERGY_MAX = 100;
/** Even at its calmest this much of the beat stays. */
const BONES = 0.16;

export const coerceEnergy = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, -ENERGY_MAX, ENERGY_MAX)) + 0 : 0;

/** How much the beat would miss a sound if it went. */
function weightOf(kind: InstrumentKind): number {
  switch (partOf(kind)) {
    case 'kick':
    case 'kickBoom':
      return 1;
    case 'clap':
    case 'snareTrap':
      return 0.8;
    case 'bass':
    case 'logdrum':
    case 'acid':
      return 0.68;
    case 'hat':
      return 0.46;
    case 'ohat':
      return 0.42;
    case 'stab':
    case 'organ':
    case 'pad':
    case 'drone':
      return 0.5;
    case 'shaker':
    case 'rain':
    case 'rim':
    case 'riser':
      return 0.26;
    default:
      return 0.38;
  }
}

/** How firmly a step sits on the beat. */
function strengthOf(step: number): number {
  const at = step % STEPS;
  if (at === 0) return 1;
  if (at % 4 === 0) return 0.86;
  if (at % 2 === 0) return 0.5;
  return 0.16;
}

/** Places a part likes to be filled in: how soon it happens as energy climbs (1 is straight away), and how loud, in percent. */
function fillsOf(kind: InstrumentKind): { steps: Partial<Record<number, number>>; level: number } | null {
  const every = (even: number, odd: number) => Object.fromEntries(Array.from({ length: STEPS }, (_, step) => [step, step % 2 ? odd - (step % 4 === 3 ? 0 : 0.08) : even - (step % 4 ? 0 : 0.06)]));
  switch (partOf(kind)) {
    case 'hat':
      return { steps: { ...every(0.86, 0.5), 2: 0.98, 6: 0.98, 10: 0.98, 14: 0.98 }, level: 72 };
    case 'shaker':
      return { steps: every(0.9, 0.62), level: 78 };
    case 'ohat':
      return { steps: { 2: 0.34, 6: 0.55, 10: 0.34, 14: 0.72 }, level: 70 };
    case 'clap':
    case 'snareTrap':
      return { steps: { 15: 0.66, 7: 0.42, 9: 0.24, 11: 0.12 }, level: 48 };
    case 'kick':
    case 'kickBoom':
      return { steps: { 14: 0.36, 10: 0.2 }, level: 78 };
    case 'rim':
    case 'conga':
    case 'clave':
      return { steps: { 3: 0.64, 11: 0.58, 14: 0.5, 6: 0.44, 7: 0.3, 13: 0.22, 9: 0.14 }, level: 66 };
    default:
      return null;
  }
}

/** Parts that answer themselves: two steps after a note, quieter, on the same pitch. Long and heavy sounds would only blur. */
const ANSWERS: readonly InstrumentKind[] = ['kalimba', 'bells', 'guitar', 'piano', 'acid', 'stab', 'organ'];

interface Place {
  row: number;
  step: number;
  score: number;
}

/** The tiles that play are not always the tiles you placed. Your own are never changed, so 0 brings them all back. */
function shaped(pattern: PatternSnapshot): PatternSnapshot {
  const { energy, tiles } = pattern;
  const heard = (row: number) => !pattern.rowMuted[row];
  const next = tiles.map((cells) => [...cells]);
  const length = tiles[0].length;

  if (energy < 0) {
    const places: Place[] = [];
    tiles.forEach((cells, row) => {
      if (!heard(row)) return;
      const weight = weightOf(pattern.rowInstruments[row]);
      cells.forEach((on, step) => {
        if (!on) return;
        // A backbeat is as firm as a downbeat to the sound that plays it.
        const strength = strengthOf(step);
        places.push({ row, step, score: weight * 0.72 + strength * 0.28 + (cells.indexOf(true) === step ? 0.04 : 0) });
      });
    });
    const keep = Math.max(1, Math.round(places.length * (1 + (energy / ENERGY_MAX) * (1 - BONES))));
    places.sort((a, b) => b.score - a.score || a.step - b.step || a.row - b.row);
    for (const { row, step } of places.slice(keep)) next[row][step] = false;
    return { ...pattern, tiles: next };
  }

  const enough = 1 - energy / ENERGY_MAX;
  const cellPitch = pattern.cellPitch.map((cells) => [...cells]);
  const cellLevel = pattern.cellLevel.map((cells) => [...cells]);
  for (let row = 0; row < ROWS; row++) {
    const cells = tiles[row];
    // Only sounds that already play: it fills your beat in, it doesn't write another.
    if (!cells.some(Boolean)) continue;
    const kind = pattern.rowInstruments[row];
    const fills = fillsOf(kind);
    const answers = ANSWERS.includes(partOf(kind));
    for (let step = 0; step < length; step++) {
      if (cells[step]) continue;
      const before = (step - 2 + length) % length;
      const last = step >= length - STEPS;
      // Kicks are only added at the end of the loop, as a way back to the top.
      const wanted = fills ? (fills.steps[step % STEPS] ?? 0) - (weightOf(kind) === 1 && !last ? 0.3 : 0) : answers && cells[before] && !cells[(step + 1) % length] ? 0.34 : 0;
      if (wanted <= 0 || wanted < enough) continue;
      next[row][step] = true;
      cellLevel[row][step] = fills ? fills.level : 52;
      if (answers) cellPitch[row][step] = pattern.cellPitch[row][before];
    }
  }
  return { ...pattern, tiles: next, cellPitch, cellLevel };
}

const made = new WeakMap<PatternSnapshot, PatternSnapshot>();

/** What the beat really plays at its energy. The same loop gives the same answer, and it is only worked out once. */
export function withEnergy(pattern: PatternSnapshot): PatternSnapshot {
  if (pattern.energy === 0) return pattern;
  let played = made.get(pattern);
  if (!played) made.set(pattern, (played = shaped(pattern)));
  return played;
}

export const energyLabel = (energy: number): string => (energy === 0 ? 'As written' : energy < 0 ? `Calm ${-energy}` : `Busy ${energy}`);
