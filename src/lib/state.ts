import { CHORD_MODES, SCALES, isChordMode, isScaleId, type ChordMode, type ScaleId } from '../audio/harmony';
import { clamp } from '../audio/theory';
import {
  DEFAULT_BPM,
  DEFAULT_ROW_INSTRUMENTS,
  INSTRUMENTS,
  PITCH_RANGE,
  ROWS,
  STEPS,
  isInstrumentKind,
  type InstrumentKind,
} from '../data/instruments';
import { BEND_MAX, BEND_RANGE, BEND_UNIT, coerceBend, type BendPoint } from './bend';
import { ENERGY_MAX, coerceEnergy } from './energy';
import { CHORD_MAX, FINE, LANES, NOTE_RANGE, SHORTEST, SPANS, addNote, bendNote, coerceLanes, levelNote, markNote, resizeLane, tuneNote, type HeldNote, type Lane } from './lanes';
import { FX_REST, coerceFx, isSent, readFx, writeFx, type LoopFx } from './loopFx';
import { PIANO_RANGE, coercePiano, emptyPiano, resizePiano, withLine, type Piano } from './piano';
import { SPEEDS, coerceSpeed, type Speed } from './speed';
import { LEVEL_MAX, LEVEL_REST, coerceLevel, levelOf, withLevel } from './level';

export const STORAGE_KEY = 'picardy-state-v3';
/** Loops saved before the rename. Read once, never written. */
export const LEGACY_STORAGE_KEY = 'grooveby-state-v2';
/** A loop is 1, 2 or 4 bars of 16 steps. */
export const BAR_CHOICES = [1, 2, 4] as const;
export const SWING_MIN = 50;
export const SWING_MAX = 75;
const DEFAULT_KEY = 9; // A
export const BPM_MIN = 40;
export const BPM_MAX = 300;
export const DEFAULT_VOLUME = 0.68;

/** Starter groove: a warm four-on-the-floor house skeleton with soft keys on top. */
const DEFAULT_STEPS: number[][] = [
  [0, 4, 8, 12],
  [4, 12],
  [2, 6, 10, 14],
  [0, 3, 6, 10, 11, 14],
  [0, 8],
  [6, 14],
  [3, 7, 11, 15],
  [2, 10],
  [0, 8],
  [1, 7, 9, 15],
];

export interface PatternSnapshot {
  tiles: boolean[][];
  rowPitch: number[];
  cellPitch: (number | null)[][];
  rowInstruments: InstrumentKind[];
  rowMuted: boolean[];
  /** How fast each row runs: half, normal or double. */
  rowSpeed: Speed[];
  /** How calm or busy the tiles play, -100 to 100. It never changes the tiles themselves. */
  energy: number;
  /** Mutes for a whole page. The piano's own mute does the same for its page. */
  beatMuted: boolean;
  lanesMuted: boolean;
  /** Percent, 0 to 200. */
  rowLevel: number[];
  /** Percent on top of the row's, or null for 100. */
  cellLevel: (number | null)[][];
  bpm: number;
  /** 50 is straight, 75 is the heaviest shuffle. */
  swing: number;
  /** 0 = C … 11 = B. */
  key: number;
  scale: ScaleId;
  chord: ChordMode;
  /** Held notes that play under the tiles. Up to sixteen layers, none until you add one. */
  lanes: Lane[];
  /** One sound, any number of notes at once. */
  piano: Piano;
  /** Effects that stay on, for each page and for everything. */
  fx: LoopFx;
}

/** Settings older loops never had, chosen so they sound exactly as they did. */
const LEGACY_FEEL = { swing: SWING_MIN, key: DEFAULT_KEY, scale: 'free', chord: 'match' } as const;

export function stepsIn(pattern: Pick<PatternSnapshot, 'tiles'>): number {
  return pattern.tiles[0].length;
}

export function barsIn(pattern: Pick<PatternSnapshot, 'tiles'>): number {
  return stepsIn(pattern) / STEPS;
}

/** Growing repeats what is already there, so the loop never gains silent bars. Shrinking trims the end. */
export function withBars(pattern: PatternSnapshot, bars: number): PatternSnapshot {
  const from = stepsIn(pattern);
  const resize = <T>(cells: T[]) => Array.from({ length: bars * STEPS }, (_, step) => cells[step % from]);
  return {
    ...pattern,
    tiles: pattern.tiles.map(resize),
    cellPitch: pattern.cellPitch.map(resize),
    cellLevel: pattern.cellLevel.map(resize),
    lanes: pattern.lanes.map((lane) => resizeLane(lane, from, bars * STEPS)),
    piano: resizePiano(pattern.piano, from, bars * STEPS),
  };
}

export interface AppState extends PatternSnapshot {
  volume: number;
  hoverSound: boolean;
}

function isBarCount(value: number): boolean {
  return (BAR_CHOICES as readonly number[]).includes(value);
}

function clampSwing(value: number): number {
  return Math.round(clamp(value, SWING_MIN, SWING_MAX));
}

function clampBpm(value: number): number {
  return Math.round(clamp(value, BPM_MIN, BPM_MAX));
}

export interface PatternOptions {
  instruments?: InstrumentKind[];
  muted?: boolean[];
  rowPitch?: number[];
  cellPitch?: (number | null)[][];
  rowLevel?: number[];
  rowSpeed?: Speed[];
  energy?: number;
  bars?: number;
  feel?: Pick<PatternSnapshot, 'swing' | 'key' | 'scale' | 'chord'>;
  lanes?: Lane[];
  lanesMuted?: boolean;
  piano?: Piano;
  fx?: LoopFx;
}

export function patternFromSteps(stepsByRow: number[][], bpm: number, options: PatternOptions = {}): PatternSnapshot {
  const length = (options.bars ?? 1) * STEPS;
  const tiles = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length }, (_, step) => (stepsByRow[row] ?? []).includes(step)),
  );
  const rowInstruments = Array.from({ length: ROWS }, (_, row) => {
    const candidate = options.instruments?.[row];
    return isInstrumentKind(candidate) ? candidate : DEFAULT_ROW_INSTRUMENTS[row];
  });
  const rowMuted = Array.from({ length: ROWS }, (_, row) => options.muted?.[row] === true);
  const rowPitch = Array.from({ length: ROWS }, (_, row) => options.rowPitch?.[row] ?? 0);
  const cellPitch = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length }, (_, step) => options.cellPitch?.[row]?.[step] ?? null),
  );
  const rowLevel = Array.from({ length: ROWS }, (_, row) => options.rowLevel?.[row] ?? LEVEL_REST);
  const cellLevel = Array.from({ length: ROWS }, () => Array<number | null>(length).fill(null));
  const { swing, key, scale, chord } = options.feel ?? LEGACY_FEEL;
  return { tiles, rowPitch, cellPitch, rowInstruments, rowMuted, rowSpeed: Array.from({ length: ROWS }, (_, row) => options.rowSpeed?.[row] ?? 1), energy: options.energy ?? 0, beatMuted: false, lanesMuted: options.lanesMuted ?? false, rowLevel, cellLevel, bpm: clampBpm(bpm), swing, key, scale, chord, lanes: options.lanes ?? [], piano: options.piano ?? emptyPiano(), fx: options.fx ?? FX_REST };
}

export function createDefaultPattern(): PatternSnapshot {
  return patternFromSteps(DEFAULT_STEPS, DEFAULT_BPM, { feel: { ...LEGACY_FEEL, scale: 'minor' } });
}

export function createDefaultState(): AppState {
  return {
    ...createDefaultPattern(),
    volume: DEFAULT_VOLUME,
    hoverSound: true,
  };
}

/** Fresh tiles + tempo for a shuffle, keeping row voices, their volumes and speeds, held layers and effects. */
export function patternFromShuffle(base: PatternSnapshot, stepsByRow: number[][], bpm: number): PatternSnapshot {
  return patternFromSteps(stepsByRow, bpm, {
    instruments: base.rowInstruments,
    muted: base.rowMuted.map(() => false),
    rowLevel: base.rowLevel,
    rowSpeed: base.rowSpeed,
    energy: base.energy,
    bars: barsIn(base),
    feel: base,
    lanes: base.lanes,
    lanesMuted: base.lanesMuted,
    piano: base.piano,
    fx: base.fx,
  });
}

export function withTile(pattern: PatternSnapshot, row: number, step: number, value: boolean): PatternSnapshot {
  if (pattern.tiles[row][step] === value) return pattern;
  return {
    ...pattern,
    tiles: pattern.tiles.map((cells, r) => (r === row ? cells.map((cell, s) => (s === step ? value : cell)) : cells)),
    // A tile put back later starts at normal volume, not at one you set and forgot.
    cellLevel: value ? pattern.cellLevel : withCellLevel(pattern, row, step, LEVEL_REST).cellLevel,
  };
}

export function withCellLevel(pattern: PatternSnapshot, row: number, step: number, level: number): PatternSnapshot {
  const next = coerceLevel(level);
  if ((pattern.cellLevel[row][step] ?? LEVEL_REST) === next) return pattern;
  const value = next === LEVEL_REST ? null : next;
  return { ...pattern, cellLevel: pattern.cellLevel.map((cells, r) => (r === row ? cells.map((cell, s) => (s === step ? value : cell)) : cells)) };
}

export function withRowLevel(pattern: PatternSnapshot, row: number, level: number): PatternSnapshot {
  const next = coerceLevel(level);
  return pattern.rowLevel[row] === next ? pattern : { ...pattern, rowLevel: pattern.rowLevel.map((value, r) => (r === row ? next : value)) };
}

export function withRowSpeed(pattern: PatternSnapshot, row: number, speed: Speed): PatternSnapshot {
  return pattern.rowSpeed[row] === speed ? pattern : { ...pattern, rowSpeed: pattern.rowSpeed.map((value, r) => (r === row ? speed : value)) };
}

export function countActiveTiles(tiles: boolean[][]): number {
  return tiles.reduce((total, row) => total + row.filter(Boolean).length, 0);
}

export function countTileOverrides(cellPitch: (number | null)[][]): number {
  return cellPitch.reduce((total, row) => total + row.filter((value) => value !== null).length, 0);
}

export function countAllPitchEdits(snapshot: Pick<PatternSnapshot, 'rowPitch' | 'cellPitch'>): number {
  return snapshot.rowPitch.filter((value) => value !== 0).length + countTileOverrides(snapshot.cellPitch);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function coerceOffset(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!isFiniteNumber(value)) return null;
  const rounded = Math.round(clamp(value, -PITCH_RANGE, PITCH_RANGE));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function coercePattern(raw: unknown): PatternSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<Record<keyof PatternSnapshot, unknown>>;
  if (!Array.isArray(candidate.tiles) || candidate.tiles.length !== ROWS) return null;

  const length: number = Array.isArray(candidate.tiles[0]) ? candidate.tiles[0].length : 0;
  if (!isBarCount(length / STEPS)) return null;

  const tiles: boolean[][] = [];
  for (const rawRow of candidate.tiles) {
    if (!Array.isArray(rawRow) || rawRow.length !== length) return null;
    tiles.push(rawRow.map((cell) => Boolean(cell)));
  }

  const rawRowPitch = Array.isArray(candidate.rowPitch) ? candidate.rowPitch : [];
  const rowPitch = Array.from({ length: ROWS }, (_, row) => coerceOffset(rawRowPitch[row]) ?? 0);

  const rawCellPitch = Array.isArray(candidate.cellPitch) ? candidate.cellPitch : [];
  const cellPitch = Array.from({ length: ROWS }, (_, row) => {
    const rawRow = Array.isArray(rawCellPitch[row]) ? rawCellPitch[row] : [];
    return Array.from({ length }, (_, step) => {
      const value = coerceOffset(rawRow[step]);
      return value === 0 ? null : value;
    });
  });

  const rawInstruments = Array.isArray(candidate.rowInstruments) ? candidate.rowInstruments : [];
  const rowInstruments = Array.from({ length: ROWS }, (_, row) => {
    const candidateKind = rawInstruments[row];
    return isInstrumentKind(candidateKind) ? candidateKind : DEFAULT_ROW_INSTRUMENTS[row];
  });

  const rawMuted = Array.isArray(candidate.rowMuted) ? candidate.rowMuted : [];
  const rowMuted = Array.from({ length: ROWS }, (_, row) => rawMuted[row] === true);

  const rawSpeed = Array.isArray(candidate.rowSpeed) ? candidate.rowSpeed : [];
  const rowSpeed = Array.from({ length: ROWS }, (_, row) => coerceSpeed(rawSpeed[row]));

  const rawRowLevel = Array.isArray(candidate.rowLevel) ? candidate.rowLevel : [];
  const rowLevel = Array.from({ length: ROWS }, (_, row) => coerceLevel(rawRowLevel[row]));
  const rawCellLevel = Array.isArray(candidate.cellLevel) ? candidate.cellLevel : [];
  const cellLevel = Array.from({ length: ROWS }, (_, row) => {
    const rawRow = Array.isArray(rawCellLevel[row]) ? rawCellLevel[row] : [];
    return Array.from({ length }, (_, step) => {
      const value = coerceLevel(rawRow[step]);
      return value === LEVEL_REST ? null : value;
    });
  });

  const bpm = isFiniteNumber(candidate.bpm) ? clampBpm(candidate.bpm) : DEFAULT_BPM;

  const swing = isFiniteNumber(candidate.swing) ? clampSwing(candidate.swing) : LEGACY_FEEL.swing;
  const key = isFiniteNumber(candidate.key) ? Math.round(clamp(candidate.key, 0, 11)) : LEGACY_FEEL.key;
  const scale = isScaleId(candidate.scale) ? candidate.scale : LEGACY_FEEL.scale;
  const chord = isChordMode(candidate.chord) ? candidate.chord : LEGACY_FEEL.chord;

  return { tiles, rowPitch, cellPitch, rowInstruments, rowMuted, rowSpeed, energy: coerceEnergy(candidate.energy), beatMuted: candidate.beatMuted === true, lanesMuted: candidate.lanesMuted === true, rowLevel, cellLevel, bpm, swing, key, scale, chord, lanes: coerceLanes(candidate.lanes, length), piano: coercePiano(candidate.piano, length), fx: coerceFx(candidate.fx) };
}

export function coerceAppState(raw: unknown): AppState | null {
  const pattern = coercePattern(raw);
  if (!pattern) return null;
  const candidate = raw as Partial<Record<keyof AppState, unknown>>;
  const volume = isFiniteNumber(candidate.volume) ? clamp(candidate.volume, 0, 1) : DEFAULT_VOLUME;
  const hoverSound = typeof candidate.hoverSound === 'boolean' ? candidate.hoverSound : true;
  return { ...pattern, volume, hoverSound };
}

export function loadStoredState(): AppState | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    return coerceAppState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveStoredState(state: AppState): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable in private mode; the app still works in memory.
  }
}

/* ------------------------------------------------------------------ */
/* Share links — compact binary payload encoded as base64url in #p=   */
/* ------------------------------------------------------------------ */

export const SHARE_VERSION = 9;
/** Version 8 had no speeds, energy or bends. Loops without them are still sent as one. */
export const NO_SPEED_VERSION = 8;
/** Version 7 had no effects. A loop without any is still sent as one, so apps that haven't updated can open it. */
export const NO_FX_VERSION = 7;
/**
 * Links made with any version since 2 must keep opening. Version 6 had one byte for the tempo, and no
 * page mutes, repeats, chords or slides. Its piano reached two octaves.
 */
const PLAIN_NOTES_VERSION = 6;
const OLD_PIANO_RANGE = 24;
/** Version 5 had no piano roll. */
const NO_PIANO_VERSION = 5;
/** Version 4 had no volumes, and layers sat on the grid. Version 3 had no layers. */
const GRID_LANES_VERSION = 4;
const LEGACY_SHARE_VERSION = 2;

/** Bytes before the tile overrides, for a loop of `bars` bars. */
export function shareHeaderBytes(bars: number, version = SHARE_VERSION): number {
  // version, bpm (2 since version 7), swing, key, scale, chord, bars, page mutes (since 7), tuning, tiles, voices, mutes, override count (2)
  return (version > PLAIN_NOTES_VERSION ? 9 : 7) + ROWS + ROWS * 2 * bars + ROWS + 2 + 2;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Added to a note's tuning so it fits in one byte. */
const NOTE_BIAS = 64;

/** Added to a bend so it fits in one byte. */
const BEND_BIAS = BEND_RANGE / BEND_UNIT;

const isLevel = (value: number) => value >= 0 && value <= LEVEL_MAX;

function instrumentIndex(kind: InstrumentKind): number {
  const index = INSTRUMENTS.findIndex((instrument) => instrument.kind === kind);
  return index >= 0 ? index : 0;
}

export function encodeShare(snapshot: PatternSnapshot): string {
  const length = stepsIn(snapshot);
  const isBent = ({ notes }: { notes: HeldNote[] }) => notes.some((note) => note.bend);
  const isNew = snapshot.energy !== 0 || snapshot.rowSpeed.some((speed) => speed !== 1) || isBent(snapshot.piano) || snapshot.lanes.some(isBent);
  const hasFx = isNew || isSent(snapshot.fx);
  const bytes: number[] = [
    isNew ? SHARE_VERSION : hasFx ? NO_SPEED_VERSION : NO_FX_VERSION,
    clampBpm(snapshot.bpm) & 0xff,
    clampBpm(snapshot.bpm) >> 8,
    clampSwing(snapshot.swing),
    snapshot.key,
    Math.max(0, SCALES.findIndex((scale) => scale.id === snapshot.scale)),
    Math.max(0, CHORD_MODES.findIndex((mode) => mode.id === snapshot.chord)),
    barsIn(snapshot),
    (snapshot.beatMuted ? 1 : 0) | (snapshot.lanesMuted ? 2 : 0),
  ];
  const word = (value: number) => bytes.push(value & 0xff, value >> 8);
  /** Marks in one byte: glide, tie, how many chord notes follow, and whether a bend does. */
  const writeNote = (note: HeldNote) => {
    word(note.start / FINE);
    word(note.length / FINE);
    const chord = note.chord ?? [];
    bytes.push(note.offset + NOTE_BIAS, levelOf(note), (note.glide ? 1 : 0) | (note.tied ? 2 : 0) | (chord.length << 2) | (note.bend ? 32 : 0), ...chord.map((up) => up + NOTE_BIAS));
    if (!note.bend) return;
    bytes.push(note.bend.length);
    for (const [at, by] of note.bend) {
      word(at / FINE);
      bytes.push(by / BEND_UNIT + BEND_BIAS);
    }
  };
  snapshot.rowPitch.forEach((value) => bytes.push(clamp(Math.round(value), -PITCH_RANGE, PITCH_RANGE) + 12));

  for (let row = 0; row < ROWS; row++) {
    for (let start = 0; start < length; start += 8) {
      let packed = 0;
      for (let bit = 0; bit < 8; bit++) if (snapshot.tiles[row][start + bit]) packed |= 1 << bit;
      bytes.push(packed);
    }
  }

  for (let row = 0; row < ROWS; row++) bytes.push(instrumentIndex(snapshot.rowInstruments[row]));

  let mutedBits = 0;
  for (let row = 0; row < ROWS; row++) {
    if (snapshot.rowMuted[row]) mutedBits |= 1 << row;
  }
  bytes.push(mutedBits & 0xff, (mutedBits >> 8) & 0xff);

  const overrides: Array<[number, number, number]> = [];
  for (let row = 0; row < ROWS; row++) {
    for (let step = 0; step < length; step++) {
      const value = snapshot.cellPitch[row][step];
      if (value !== null && value !== 0) {
        overrides.push([row, step, clamp(Math.round(value), -PITCH_RANGE, PITCH_RANGE) + 12]);
      }
    }
  }
  word(overrides.length);
  overrides.forEach(([row, step, encoded]) => bytes.push(row, step, encoded));

  bytes.push(snapshot.lanes.length);
  snapshot.lanes.forEach((lane, index) => {
    bytes.push(index, instrumentIndex(lane.kind), lane.pitch + 12, lane.muted ? 1 : 0, levelOf(lane), lane.span ?? 0);
    word(lane.notes.length);
    lane.notes.forEach(writeNote);
  });

  bytes.push(...snapshot.rowLevel);
  const levels = snapshot.cellLevel.flatMap((cells, row) => cells.flatMap((level, step) => (level === null ? [] : [[row, step, level]])));
  word(levels.length);
  levels.forEach((entry) => bytes.push(...entry));

  const { piano } = snapshot;
  bytes.push(instrumentIndex(piano.kind), piano.muted ? 1 : 0, levelOf(piano), piano.span ?? 0);
  word(piano.notes.length);
  piano.notes.forEach(writeNote);
  if (hasFx) bytes.push(...writeFx(snapshot.fx));
  if (isNew) bytes.push(snapshot.energy + ENERGY_MAX, ...snapshot.rowSpeed.map((speed) => SPEEDS.indexOf(speed)));
  return toBase64Url(new Uint8Array(bytes));
}

export function decodeShare(token: string): PatternSnapshot | null {
  const bytes = fromBase64Url(token);
  if (!bytes || bytes.length < 2) return null;
  const version = bytes[0];
  if (version < LEGACY_SHARE_VERSION || version > SHARE_VERSION) return null;

  // Reads past the end return -1, which every check below rejects.
  let cursor = 1;
  const next = () => (cursor < bytes.length ? bytes[cursor++] : -1);
  const word = () => next() | (next() << 8);
  const levelled = version >= NO_PIANO_VERSION;
  const marked = version > PLAIN_NOTES_VERSION;

  const bpm = clamp(marked ? word() : next(), BPM_MIN, BPM_MAX);
  let pageMutes = 0;
  let bars = 1;
  let feel: Pick<PatternSnapshot, 'swing' | 'key' | 'scale' | 'chord'> = { ...LEGACY_FEEL };
  const wideCount = version !== LEGACY_SHARE_VERSION;
  if (wideCount) {
    const swing = clampSwing(next());
    const key = next();
    const scale = SCALES[next()];
    const chord = CHORD_MODES[next()];
    bars = next();
    if (marked) pageMutes = next();
    if (pageMutes < 0 || pageMutes > 3) return null;
    if (key < 0 || key > 11 || !scale || !chord || !isBarCount(bars)) return null;
    feel = { swing, key, scale: scale.id, chord: chord.id };
  }
  const length = bars * STEPS;
  const header = wideCount ? shareHeaderBytes(bars, version) : 2 + ROWS * 4 + 3;
  if (bytes.length < header) return null;

  const rowPitch = Array.from({ length: ROWS }, () => clamp(next() - 12, -PITCH_RANGE, PITCH_RANGE));

  const tiles = Array.from({ length: ROWS }, () => {
    const packed = Array.from({ length: length / 8 }, next);
    return Array.from({ length }, (_, step) => Boolean(packed[step >> 3] & (1 << (step & 7))));
  });

  const rowInstruments: InstrumentKind[] = [];
  for (let row = 0; row < ROWS; row++) {
    const index = next();
    if (index >= INSTRUMENTS.length) return null;
    rowInstruments.push(INSTRUMENTS[index].kind);
  }

  const muteBits = next() | (next() << 8);
  if (muteBits >> ROWS !== 0) return null;
  const rowMuted = Array.from({ length: ROWS }, (_, row) => Boolean(muteBits & (1 << row)));

  const overrideCount = wideCount ? next() | (next() << 8) : next();
  if (overrideCount > ROWS * length) return null;
  if (bytes.length < header + overrideCount * 3) return null;

  const cellPitch: (number | null)[][] = Array.from({ length: ROWS }, () => Array<number | null>(length).fill(null));
  for (let i = 0; i < overrideCount; i++) {
    const row = next();
    const step = next();
    const offset = clamp(next() - 12, -PITCH_RANGE, PITCH_RANGE);
    if (row >= ROWS || step >= length) return null;
    // A zero offset means "no override"; keep the invariant that overrides are non-zero.
    cellPitch[row][step] = offset === 0 ? null : offset;
  }

  const readSpan = (): number | undefined | null => {
    const span = marked ? next() : 0;
    if (span === 0) return undefined;
    return (SPANS as readonly number[]).includes(span) && span < length ? span : null;
  };
  const bends = version > NO_SPEED_VERSION;
  /** Glide, tie, chord and bend, or null when they make no sense. */
  const readMarks = (): Pick<HeldNote, 'chord' | 'glide' | 'tied' | 'bend'> | null => {
    if (!marked) return {};
    const flags = next();
    const count = bends ? (flags >> 2) & 7 : flags >> 2;
    if (flags < 0 || flags > 63 || count > CHORD_MAX) return null;
    const chord = Array.from({ length: count }, () => next() - NOTE_BIAS);
    if (chord.some((up) => up === 0 || Math.abs(up) > NOTE_RANGE)) return null;
    let bend: BendPoint[] | undefined;
    if (bends && flags & 32) {
      const points = next();
      if (points < 1 || points > BEND_MAX) return null;
      const read = Array.from({ length: points }, (): BendPoint => [word() * FINE, (next() - BEND_BIAS) * BEND_UNIT]);
      bend = coerceBend(read);
      if (bend?.length !== points || read.some(([, by]) => Math.abs(by) > BEND_RANGE)) return null;
    }
    return { ...(bend ? { bend } : {}), ...(count > 0 ? { chord } : {}), ...(flags & 1 ? { glide: true } : {}), ...(flags & 2 ? { tied: true } : {}) };
  };

  const lanes: Lane[] = [];
  if (version >= GRID_LANES_VERSION) {
    const count = next();
    if (count < 0 || count > LANES) return null;
    for (let i = 0; i < count; i++) {
      const index = next();
      const kind = INSTRUMENTS[next()]?.kind;
      const pitch = next() - 12;
      const muted = next();
      const level = levelled ? next() : LEVEL_REST;
      const span = readSpan();
      const reach = marked ? NOTE_RANGE : PITCH_RANGE;
      const notes = levelled ? word() : next();
      if (index < 0 || index >= LANES || !kind || Math.abs(pitch) > PITCH_RANGE || muted < 0 || muted > 1 || !isLevel(level) || span === null || notes < 0) return null;
      const end = span ?? length;
      let lane: Lane = withLevel<Lane>({ ...(span ? { span } : {}), kind, pitch, muted: muted === 1, notes: [] }, level);
      for (let n = 0; n < notes; n++) {
        const start = levelled ? word() * FINE : next();
        const held = levelled ? word() * FINE : next();
        const offset = next() - (marked ? NOTE_BIAS : 12);
        const noteLevel = levelled ? next() : LEVEL_REST;
        const marks = readMarks();
        if (start < 0 || held < SHORTEST || !isLevel(noteLevel) || !marks || start + held > end || Math.abs(offset) > reach) return null;
        const added = addNote(lane, start, held, end);
        if (added === lane) return null;
        const { bend, ...rest } = marks;
        lane = levelNote(bendNote(markNote(tuneNote(added, start, offset), start, rest), start, bend), start, noteLevel);
      }
      lanes.push(lane);
    }
  }

  const rowLevel = Array<number>(ROWS).fill(LEVEL_REST);
  const cellLevel = Array.from({ length: ROWS }, () => Array<number | null>(length).fill(null));
  if (levelled) {
    for (let row = 0; row < ROWS; row++) rowLevel[row] = next();
    if (!rowLevel.every(isLevel)) return null;
    const count = word();
    if (count < 0 || count > ROWS * length) return null;
    for (let i = 0; i < count; i++) {
      const row = next();
      const step = next();
      const level = next();
      if (row < 0 || row >= ROWS || step < 0 || step >= length || !isLevel(level)) return null;
      cellLevel[row][step] = level === LEVEL_REST ? null : level;
    }
  }

  let piano = emptyPiano();
  if (version > NO_PIANO_VERSION) {
    const kind = INSTRUMENTS[next()]?.kind;
    const muted = next();
    const level = next();
    const span = readSpan();
    const count = word();
    if (!kind || muted < 0 || muted > 1 || !isLevel(level) || span === null || count < 0) return null;
    const end = span ?? length;
    piano = withLevel<Piano>({ ...(span ? { span } : {}), ...emptyPiano(kind), muted: muted === 1 }, level);
    for (let n = 0; n < count; n++) {
      const start = word() * FINE;
      const held = word() * FINE;
      const offset = next() - (marked ? NOTE_BIAS : OLD_PIANO_RANGE);
      const noteLevel = next();
      const marks = readMarks();
      if (start < 0 || held < SHORTEST || !isLevel(noteLevel) || !marks || marks.chord || start + held > end || Math.abs(offset) > PIANO_RANGE) return null;
      const { bend, ...rest } = marks;
      const added = withLine(piano, offset, (line) => levelNote(bendNote(markNote(addNote(line, start, held, end), start, rest), start, bend), start, noteLevel));
      if (added.notes.length === piano.notes.length) return null;
      piano = added;
    }
  }
  const fx = version > NO_FX_VERSION ? readFx(next) : FX_REST;
  const energy = bends ? next() - ENERGY_MAX : 0;
  const rowSpeed = Array.from({ length: ROWS }, () => (bends ? SPEEDS[next()] : 1));
  if (!fx || Math.abs(energy) > ENERGY_MAX || rowSpeed.some((speed) => speed === undefined) || cursor !== bytes.length) return null;

  return { tiles, rowPitch, cellPitch, rowInstruments, rowMuted, rowSpeed, energy, beatMuted: Boolean(pageMutes & 1), lanesMuted: Boolean(pageMutes & 2), rowLevel, cellLevel, bpm, ...feel, lanes, piano, fx };
}

export function shareTokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('p');
}
