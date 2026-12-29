import { clamp } from '../audio/theory';
import {
  DEFAULT_BPM,
  DEFAULT_ROW_INSTRUMENTS,
  INSTRUMENTS,
  PITCH_RANGE,
  ROWS,
  STEPS,
  getInstrument,
  isInstrumentKind,
  type InstrumentKind,
} from '../data/instruments';

export const STORAGE_KEY = 'grooveby-state-v2';
export const BPM_MIN = 50;
export const BPM_MAX = 128;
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
  bpm: number;
}

export interface AppState extends PatternSnapshot {
  volume: number;
  hoverSound: boolean;
}

function emptyTable<T>(fill: () => T): T[][] {
  return Array.from({ length: ROWS }, () => Array.from({ length: STEPS }, fill));
}

function clampBpm(value: number): number {
  return Math.round(clamp(value, BPM_MIN, BPM_MAX));
}

export interface PatternOptions {
  instruments?: InstrumentKind[];
  muted?: boolean[];
  rowPitch?: number[];
  cellPitch?: (number | null)[][];
}

export function patternFromSteps(stepsByRow: number[][], bpm: number, options: PatternOptions = {}): PatternSnapshot {
  const tiles = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: STEPS }, (_, step) => (stepsByRow[row] ?? []).includes(step)),
  );
  const rowInstruments = Array.from({ length: ROWS }, (_, row) => {
    const candidate = options.instruments?.[row];
    return isInstrumentKind(candidate) ? candidate : DEFAULT_ROW_INSTRUMENTS[row];
  });
  const rowMuted = Array.from({ length: ROWS }, (_, row) => options.muted?.[row] === true);
  const rowPitch = Array.from({ length: ROWS }, (_, row) => options.rowPitch?.[row] ?? 0);
  const cellPitch = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: STEPS }, (_, step) => options.cellPitch?.[row]?.[step] ?? null),
  );
  return { tiles, rowPitch, cellPitch, rowInstruments, rowMuted, bpm: clampBpm(bpm) };
}

export function createDefaultPattern(): PatternSnapshot {
  return patternFromSteps(DEFAULT_STEPS, DEFAULT_BPM);
}

export function createDefaultState(): AppState {
  return {
    ...createDefaultPattern(),
    volume: DEFAULT_VOLUME,
    hoverSound: true,
  };
}

/** Fresh tiles + tempo for a shuffle, keeping the row voices the player picked. */
export function patternFromShuffle(base: PatternSnapshot, stepsByRow: number[][], bpm: number): PatternSnapshot {
  return patternFromSteps(stepsByRow, bpm, {
    instruments: base.rowInstruments,
    muted: base.rowMuted.map(() => false),
  });
}

export function clonePattern(snapshot: PatternSnapshot): PatternSnapshot {
  return {
    tiles: snapshot.tiles.map((row) => [...row]),
    rowPitch: [...snapshot.rowPitch],
    cellPitch: snapshot.cellPitch.map((row) => [...row]),
    rowInstruments: [...snapshot.rowInstruments],
    rowMuted: [...snapshot.rowMuted],
    bpm: snapshot.bpm,
  };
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

  const tiles: boolean[][] = [];
  for (const rawRow of candidate.tiles) {
    if (!Array.isArray(rawRow) || rawRow.length !== STEPS) return null;
    tiles.push(rawRow.map((cell) => Boolean(cell)));
  }

  const rawRowPitch = Array.isArray(candidate.rowPitch) ? candidate.rowPitch : [];
  const rowPitch = Array.from({ length: ROWS }, (_, row) => coerceOffset(rawRowPitch[row]) ?? 0);

  const rawCellPitch = Array.isArray(candidate.cellPitch) ? candidate.cellPitch : [];
  const cellPitch = Array.from({ length: ROWS }, (_, row) => {
    const rawRow = Array.isArray(rawCellPitch[row]) ? rawCellPitch[row] : [];
    return Array.from({ length: STEPS }, (_, step) => {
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

  const bpm = isFiniteNumber(candidate.bpm) ? clampBpm(candidate.bpm) : DEFAULT_BPM;

  return { tiles, rowPitch, cellPitch, rowInstruments, rowMuted, bpm };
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
    const raw = window.localStorage.getItem(STORAGE_KEY);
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

export const SHARE_VERSION = 2;
export const MIN_SHARE_BYTES = 2 + ROWS + ROWS * 2 + ROWS + 2 + 1; // version, bpm, tuning, tiles, voices, mutes, override count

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

function instrumentIndex(kind: InstrumentKind): number {
  const index = INSTRUMENTS.findIndex((instrument) => instrument.kind === kind);
  return index >= 0 ? index : 0;
}

export function encodeShare(snapshot: PatternSnapshot): string {
  const bytes: number[] = [SHARE_VERSION, clampBpm(snapshot.bpm)];
  snapshot.rowPitch.forEach((value) => bytes.push(clamp(Math.round(value), -PITCH_RANGE, PITCH_RANGE) + 12));

  for (let row = 0; row < ROWS; row++) {
    let low = 0;
    let high = 0;
    for (let step = 0; step < STEPS; step++) {
      if (!snapshot.tiles[row][step]) continue;
      if (step < 8) low |= 1 << step;
      else high |= 1 << (step - 8);
    }
    bytes.push(low, high);
  }

  for (let row = 0; row < ROWS; row++) bytes.push(instrumentIndex(snapshot.rowInstruments[row]));

  let mutedBits = 0;
  for (let row = 0; row < ROWS; row++) {
    if (snapshot.rowMuted[row]) mutedBits |= 1 << row;
  }
  bytes.push(mutedBits & 0xff, (mutedBits >> 8) & 0xff);

  const overrides: Array<[number, number, number]> = [];
  for (let row = 0; row < ROWS; row++) {
    for (let step = 0; step < STEPS; step++) {
      const value = snapshot.cellPitch[row][step];
      if (value !== null && value !== 0) {
        overrides.push([row, step, clamp(Math.round(value), -PITCH_RANGE, PITCH_RANGE) + 12]);
      }
    }
  }
  bytes.push(overrides.length);
  overrides.forEach(([row, step, encoded]) => bytes.push(row, step, encoded));
  return toBase64Url(new Uint8Array(bytes));
}

export function decodeShare(token: string): PatternSnapshot | null {
  const bytes = fromBase64Url(token);
  if (!bytes || bytes.length < MIN_SHARE_BYTES) return null;
  if (bytes[0] !== SHARE_VERSION) return null;

  const bpm = clamp(bytes[1], BPM_MIN, BPM_MAX);
  let cursor = 2;
  const rowPitch = Array.from({ length: ROWS }, () => {
    const offset = clamp(bytes[cursor++] - 12, -PITCH_RANGE, PITCH_RANGE);
    return Object.is(offset, -0) ? 0 : offset;
  });

  const tiles: boolean[][] = [];
  for (let row = 0; row < ROWS; row++) {
    const low = bytes[cursor++];
    const high = bytes[cursor++];
    tiles.push(
      Array.from({ length: STEPS }, (_, step) =>
        step < 8 ? Boolean(low & (1 << step)) : Boolean(high & (1 << (step - 8))),
      ),
    );
  }

  const rowInstruments: InstrumentKind[] = [];
  for (let row = 0; row < ROWS; row++) {
    const index = bytes[cursor++];
    if (index >= INSTRUMENTS.length) return null;
    rowInstruments.push(getInstrument(INSTRUMENTS[index].kind).kind);
  }

  const lowMute = bytes[cursor++];
  const highMute = bytes[cursor++];
  const muteBits = lowMute | (highMute << 8);
  if (muteBits >> ROWS !== 0) return null;
  const rowMuted = Array.from({ length: ROWS }, (_, row) => Boolean(muteBits & (1 << row)));

  const overrideCount = bytes[cursor++];
  if (overrideCount > ROWS * STEPS) return null;
  if (bytes.length !== MIN_SHARE_BYTES + overrideCount * 3) return null;

  const cellPitch: (number | null)[][] = emptyTable<number | null>(() => null);
  for (let i = 0; i < overrideCount; i++) {
    const row = bytes[cursor++];
    const step = bytes[cursor++];
    const offset = clamp(bytes[cursor++] - 12, -PITCH_RANGE, PITCH_RANGE);
    if (row >= ROWS || step >= STEPS) return null;
    // A zero offset means "no override"; keep the invariant that overrides are non-zero.
    cellPitch[row][step] = offset === 0 ? null : offset;
  }

  return { tiles, rowPitch, cellPitch, rowInstruments, rowMuted, bpm };
}

export function shareTokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('p');
}
