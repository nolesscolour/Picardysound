import { PITCH_RANGE, getInstrument, isInstrumentKind, type InstrumentKind } from '../data/instruments';
import { clamp } from '../audio/theory';
import type { ScaleId } from '../audio/harmony';
import { nextHeard, resolveKind } from './layers';
import { LEVEL_REST, coerceLevel, withLevel } from './level';
import type { PatternSnapshot } from './state';

export const PADS = 16;
const PADS_KEY = 'picardy-pads-v1';

export interface Pad {
  kind: InstrumentKind;
  offset: number;
  /** Percent. Missing means 100. */
  level?: number;
}

/** Physical keys for pads 1 to 16. Pad 1 is bottom left, as on hardware. */
export const PAD_KEYS = ['z', 'x', 'c', 'v', 'a', 's', 'd', 'f', 'q', 'w', 'e', 'r', '1', '2', '3', '4'] as const;

export const REPEATS = [
  { steps: 0, label: 'Off' },
  { steps: 4, label: '1/4' },
  { steps: 2, label: '1/8' },
  { steps: 1, label: '1/16' },
] as const;

const kit = (...pads: [InstrumentKind, number][]): Pad[] => pads.map(([kind, offset]) => ({ kind, offset }));

/** Bottom row first: beat, percussion, bass, then a chord to play over them. */
export const KITS: { name: string; pads: Pad[] }[] = [
  {
    name: 'Club',
    pads: kit(
      ['kick', 0], ['clap', 0], ['hat', 0], ['ohat', 0],
      ['kick', 5], ['rim', 0], ['shaker', 0], ['clap', 5],
      ['bass', -3], ['bass', 0], ['bass', 4], ['bass', 7],
      ['stab', -3], ['stab', 0], ['stab', 4], ['stab', 7],
    ),
  },
  {
    name: 'Late night',
    pads: kit(
      ['kick', -2], ['rim', 0], ['hat', -4], ['shaker', 0],
      ['kick', 3], ['clap', -5], ['rim', 7], ['rain', 0],
      ['bass', -3], ['bass', 2], ['piano', -5], ['piano', -2],
      ['piano', 2], ['piano', 5], ['piano', 7], ['piano', 10],
    ),
  },
  {
    name: 'Bells',
    pads: kit(
      ['kick', 0], ['clap', 0], ['hat', 0], ['shaker', 3],
      ['acid', 0], ['acid', 3], ['acid', 7], ['acid', 10],
      ['kalimba', -5], ['kalimba', -2], ['kalimba', 0], ['kalimba', 3],
      ['bells', 2], ['bells', 5], ['bells', 9], ['bells', 12],
    ),
  },
];

/** Next tuning that sounds different once the key and scale apply. */
export function nextPadOffset(feel: Pick<PatternSnapshot, 'key' | 'scale' | 'chord'>, pad: Pad, direction: 1 | -1): number | null {
  return nextHeard((value) => resolveKind(feel, pad.kind, value).offset, pad.offset, direction, PITCH_RANGE);
}

/** One sound across all sixteen pads, climbing through the scale, so any order you play is in tune. */
export function spreadPads(kind: InstrumentKind, feel: Pick<PatternSnapshot, 'key' | 'scale' | 'chord'>, level = LEVEL_REST): Pad[] {
  return spreadNotes(kind, feel).map((pad) => withLevel(pad, level));
}

function spreadNotes(kind: InstrumentKind, feel: Pick<PatternSnapshot, 'key' | 'scale' | 'chord'>): Pad[] {
  const inst = getInstrument(kind);
  const scale: ScaleId = feel.scale === 'free' ? 'minor' : feel.scale;
  if (!inst.pitched || kind === 'kick') {
    return Array.from({ length: PADS }, (_, index) => ({ kind, offset: Math.round(-PITCH_RANGE + (index * 24) / (PADS - 1)) }));
  }
  const notes: number[] = [];
  for (let offset = -PITCH_RANGE; offset <= PITCH_RANGE; offset++) {
    if (resolveKind({ ...feel, scale }, kind, offset).offset === offset) notes.push(offset);
  }
  // Short scales run out of notes. Repeating the lowest ones keeps every pad playable.
  return Array.from({ length: PADS }, (_, index) => ({ kind, offset: notes[index % notes.length] }));
}

/** Row to record a pad onto: its own sound if there is one, otherwise a row with nothing on it. */
export function rowForPad(pattern: PatternSnapshot, pad: Pad, step: number): number | null {
  const fits = (row: number) =>
    // Hits are written where you played them, which only a row at normal speed plays back.
    pattern.rowInstruments[row] === pad.kind && pattern.rowSpeed[row] === 1 && Math.abs(pad.offset - pattern.rowPitch[row]) <= PITCH_RANGE;
  const rows = pattern.rowInstruments.map((_, row) => row);
  const same = rows.filter(fits);
  const free = same.find((row) => !pattern.tiles[row][step] || (pattern.cellPitch[row][step] ?? 0) + pattern.rowPitch[row] === pad.offset);
  const empty = () => rows.find((row) => !pattern.tiles[row].some(Boolean));
  return free ?? empty() ?? same[0] ?? null;
}

export function recordPad(pattern: PatternSnapshot, pad: Pad, step: number): PatternSnapshot {
  const row = rowForPad(pattern, pad, step);
  if (row === null) return pattern;
  const takeover = pattern.rowInstruments[row] !== pad.kind || pattern.rowSpeed[row] !== 1;
  const set = <T,>(items: T[], value: T) => items.map((item, index) => (index === row ? value : item));
  const rowPitch = takeover ? 0 : pattern.rowPitch[row];
  const tilePitch = clamp(pad.offset - rowPitch, -PITCH_RANGE, PITCH_RANGE);
  return {
    ...pattern,
    rowInstruments: takeover ? set(pattern.rowInstruments, pad.kind) : pattern.rowInstruments,
    rowSpeed: takeover ? set(pattern.rowSpeed, 1) : pattern.rowSpeed,
    rowPitch: takeover ? set(pattern.rowPitch, 0) : pattern.rowPitch,
    rowMuted: takeover ? set(pattern.rowMuted, false) : pattern.rowMuted,
    tiles: pattern.tiles.map((cells, r) => (r === row ? cells.map((cell, s) => cell || s === step) : cells)),
    cellPitch: pattern.cellPitch.map((cells, r) =>
      r === row ? cells.map((cell, s) => (s === step ? tilePitch || null : takeover ? null : cell)) : cells,
    ),
    rowLevel: takeover ? set(pattern.rowLevel, LEVEL_REST) : pattern.rowLevel,
    cellLevel: pattern.cellLevel.map((cells, r) => (r === row ? cells.map((cell, s) => (s === step ? (pad.level ?? null) : takeover ? null : cell)) : cells)),
  };
}

/** Saved or imported pads, with anything unusable replaced. Null when it isn't a bank at all. */
export function coercePads(raw: unknown): Pad[] | null {
  if (!Array.isArray(raw) || raw.length !== PADS) return null;
  const pads = (raw as (Partial<Pad> | null)[]).map((pad, index) =>
    pad && isInstrumentKind(pad.kind) && Number.isFinite(pad.offset)
      ? withLevel<Pad>({ kind: pad.kind, offset: Math.round(clamp(pad.offset!, -PITCH_RANGE, PITCH_RANGE)) }, coerceLevel(pad.level))
      : KITS[0].pads[index],
  );
  return KITS.find((kit) => JSON.stringify(kit.pads) === JSON.stringify(pads))?.pads ?? pads;
}

export function loadPads(): Pad[] {
  try {
    return coercePads(JSON.parse(window.localStorage.getItem(PADS_KEY) ?? 'null')) ?? KITS[0].pads;
  } catch {
    return KITS[0].pads;
  }
}

export function savePads(pads: Pad[]): void {
  try {
    window.localStorage.setItem(PADS_KEY, JSON.stringify(pads));
  } catch {
    // Private mode: the pads still work for this visit.
  }
}
