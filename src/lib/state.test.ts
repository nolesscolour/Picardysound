import { describe, expect, it } from 'vitest';
import {
  BPM_MAX,
  coerceAppState,
  countActiveTiles,
  countAllPitchEdits,
  createDefaultState,
  decodeShare,
  encodeShare,
  patternFromShuffle,
  patternFromSteps,
  shareTokenFromHash,
  SHARE_VERSION,
  shareHeaderBytes,
  STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  withBars,
  type PatternSnapshot,
  withCellLevel,
  withRowLevel,
  createDefaultPattern,
} from './state';
import { DEFAULT_BPM, DEFAULT_ROW_INSTRUMENTS, INSTRUMENTS, ROWS, STEPS } from '../data/instruments';
import type { Piano } from './piano';
import type { Lane } from './lanes';
import { SHUFFLE_TEMPOS } from '../data/shuffle';

function toToken(bytes: number[]): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Row volumes, no tile volumes, then an empty piano roll. */
const LEVELS = [...Array<number>(ROWS).fill(100), 0, 0, INSTRUMENTS.findIndex((inst) => inst.kind === 'piano'), 0, 100, 0, 0, 0];

function baseShareBytes(): number[] {
  return [
    SHARE_VERSION,
    80,
    0,
    50, // swing
    9, // key
    0, // scale
    0, // chord
    1, // bars
    0, // page mutes
    ...Array<number>(ROWS).fill(12),
    ...Array<number>(ROWS * 2).fill(0),
    ...Array<number>(ROWS).fill(0),
    0,
    0,
    1, // override count, two bytes
    0,
    ...Array<number>(3).fill(12),
    0, // layers
    ...LEVELS,
  ];
}

describe('default state', () => {
  it('starts with a warm house sketch and default row voices', () => {
    const state = createDefaultState();
    expect(state.tiles).toHaveLength(ROWS);
    expect(state.tiles.every((row) => row.length === STEPS)).toBe(true);
    expect(countActiveTiles(state.tiles)).toBeGreaterThan(12);
    expect(countAllPitchEdits(state)).toBe(0);
    expect(state.rowInstruments).toEqual(DEFAULT_ROW_INSTRUMENTS);
    expect(state.rowMuted).toEqual(Array<boolean>(ROWS).fill(false));
    expect(state.bpm).toBe(DEFAULT_BPM);
    expect(state.volume).toBe(0.68);
    expect(state.hoverSound).toBe(true);
  });

  it('builds shuffled patterns from the player’s row voices, clearing mutes and tuning', () => {
    const base = createDefaultState();
    base.rowInstruments[0] = 'ohat';
    base.rowMuted[0] = true;
    base.rowPitch[2] = 4;
    base.cellPitch[1][3] = -2;
    const next = patternFromShuffle(base, [[0, 4, 8, 12]], 112);
    expect(next.tiles[0][0]).toBe(true);
    expect(next.rowInstruments[0]).toBe('ohat');
    expect(next.rowMuted.every((muted) => !muted)).toBe(true);
    expect(next.rowPitch.every((value) => value === 0)).toBe(true);
    expect(next.cellPitch.flat().every((value) => value === null)).toBe(true);
    expect(next.bpm).toBe(112);
  });
});

describe('share codec', () => {
  it('round-trips tiles, tempo, row voices, mutes, tuning and tile overrides', () => {
    const base = patternFromSteps([[0, 4, 8, 12]], 92);
    base.rowInstruments = ['kick', 'clap', 'ohat', 'acid', 'organ', 'stab', 'bells', 'guitar', 'drone', 'rim'];
    base.rowMuted = [true, false, false, true, false, false, false, false, false, true];
    base.rowPitch[3] = -5;
    base.rowPitch[8] = 7;
    base.cellPitch[0][4] = 3;
    base.cellPitch[9][15] = -12;
    base.cellPitch[2][0] = 12;
    const token = encodeShare(base);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeShare(token);
    expect(decoded).not.toBeNull();
    expect(decoded).toEqual(base);
    expect(decoded!.bpm).toBe(92);
  });

  it('rejects damaged or truncated tokens and legacy v1 tokens', () => {
    const token = encodeShare(createDefaultState());
    expect(decodeShare('')).toBeNull();
    expect(decodeShare('!!!')).toBeNull();
    expect(decodeShare(token.slice(0, -4))).toBeNull();
    expect(decodeShare(`${token}AAAA`)).toBeNull();
    expect(decodeShare(btoa('not a share token'))).toBeNull();

    const legacy = baseShareBytes();
    legacy[0] = 1;
        expect(decodeShare(toToken(legacy))).toBeNull();
  });

  it('opens links made before layers existed', () => {
    const decoded = decodeShare('A2I8AgMDAg8MDAwMDAwMDAwREQAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAECBAUGBwkPEAAAAQACAgg')!;
    expect([decoded.bpm, decoded.swing, decoded.key, decoded.scale, decoded.chord]).toEqual([98, 60, 2, 'dorian', 'picardy']);
    expect(decoded.tiles[0]).toHaveLength(32);
    expect([decoded.rowPitch[0], decoded.cellPitch[2][2]]).toEqual([3, -4]);
    expect(decoded.lanes).toEqual([]);
  });

  it('carries layers, and rejects overlapping or overlong notes', () => {
    const lanes: Lane[] = [
      { kind: 'bells', pitch: -7, muted: true, notes: [{ start: 0, length: 6, offset: 2 }, { start: 6, length: 10, offset: -12 }] },
      { kind: 'pad', pitch: 0, muted: false, notes: [] },
    ];
    const base = patternFromSteps([[0]], 100, { lanes });
    expect(decodeShare(encodeShare(base))).toEqual(base);
    const withNotes = (notes: number[][]) =>
      toToken([...baseShareBytes().slice(0, shareHeaderBytes(1)), 0, 0, 13, 1, 0, 0, 12, 0, 100, 0, notes.length, 0, ...notes.flatMap(([start, length, offset]) => [(start * 32) & 255, (start * 32) >> 8, (length * 32) & 255, (length * 32) >> 8, offset, 100, 0]), ...LEVELS]);
    expect(decodeShare(withNotes([[0, 4, 64]]))).not.toBeNull();
    expect(decodeShare(withNotes([[0, 4, 64], [2, 4, 64]]))).toBeNull();
    expect(decodeShare(withNotes([[12, 5, 64]]))).toBeNull();
    expect(decodeShare(withNotes([[1, 0, 64]]))).toBeNull();
  });

  it('carries volumes and notes that sit off the grid', () => {
    const base = createDefaultPattern();
    const lanes: Lane[] = [
      { kind: 'pad', pitch: 1, muted: false, level: 140, notes: [{ start: 0.71875, length: 3.40625, offset: 2, level: 35 }, { start: 14.5, length: 1.5, offset: 0 }] },
    ];
    let loud = withRowLevel(withCellLevel(withCellLevel({ ...base, lanes }, 0, 4, 200), 3, 6, 0), 2, 60);
    expect(decodeShare(encodeShare(loud))).toEqual(loud);
    loud = withBars(loud, 4);
    expect(loud.cellLevel[0][36]).toBe(200);
    expect(decodeShare(encodeShare(loud))).toEqual(loud);
    const tooLoud = baseShareBytes();
    tooLoud[tooLoud.length - 9] = 201;
    expect(decodeShare(toToken(tooLoud))).toBeNull();
  });

  it('carries the piano roll, chords and all', () => {
    const base = createDefaultPattern();
    const piano: Piano = {
      kind: 'bells',
      muted: true,
      level: 80,
      notes: [
        { start: 0, length: 8, offset: -24 },
        { start: 0, length: 8.5, offset: 3, level: 150 },
        { start: 0, length: 8, offset: 24 },
        { start: 9.21875, length: 0.25, offset: 3 },
      ],
    };
    const loop = { ...base, piano };
    expect(decodeShare(encodeShare(loop))).toEqual(loop);
    expect(decodeShare(encodeShare(withBars(loop, 4)))!.piano.notes).toHaveLength(16);
    const cut = encodeShare(loop);
    expect(decodeShare(cut.slice(0, cut.length - 4))).toBeNull();
  });

  it('opens links made before the piano roll', () => {
    // Made by the build before this one.
    const decoded = decodeShare('BWEyAgEAAgwMDAwMDAwMDAwREREREBAQEERERERJTElMAQEBAUBAQECIiIiIBAQEBAEBAQGCgoKCAAECBAUGBwkPEAAAAAABAAsOAIwCABcA7QAKIyABgAIPZGRkPGRkZGRkZGQBAAAEoA')!;
    expect(decoded.lanes).toEqual([{kind: 'pad', pitch: 2, muted: false, level: 140, notes: [{start: 0.71875, length: 7.40625, offset: -2, level: 35}, {start: 9, length: 20, offset: 3}]}]);
    expect([decoded.cellLevel[0][4], decoded.rowLevel[2], decoded.piano]).toEqual([160, 60, { kind: 'piano', muted: false, notes: [] }]);
  });

  it('opens links made before volumes existed, exactly as they were', () => {
    // Made by the build before this one.
    const decoded = decodeShare('BGEyAgEAAgwMDAwMDAwMDAwREREREBAQEERERERJTElMAQEBAUBAQECIiIiIBAQEBAEBAQGCgoKCAAECBAUGBwkPEAIAAQADAxECAAsOAAIABwoJFA8BDgwBAQQEDA')!;
    expect([decoded.bpm, decoded.key, decoded.tiles[0].length, decoded.cellPitch[3][3], decoded.rowMuted[1]]).toEqual([97, 2, 32, 5, true]);
    expect(decoded.lanes).toEqual([{kind: 'pad', pitch: 2, muted: false, notes: [{start: 0, length: 7, offset: -2}, {start: 9, length: 20, offset: 3}]}, {kind: 'bass', pitch: 0, muted: true, notes: [{start: 4, length: 4, offset: 0}]}]);
    expect(decoded.rowLevel.every((level) => level === 100)).toBe(true);
    expect(decoded.cellLevel.flat().every((level) => level === null)).toBe(true);
  });

  it('never encodes zero-valued tile overrides', () => {
    const base = patternFromSteps([[0, 1, 2]], 76);
    const clean = encodeShare(base);
    const zeroed: PatternSnapshot = {
      ...base,
      cellPitch: base.cellPitch.map((row, r) => row.map((value, s) => (r === 1 && s === 2 ? 0 : value))),
    };
    expect(encodeShare(zeroed)).toBe(clean);
    expect(decodeShare(encodeShare(zeroed))!.cellPitch).toEqual(base.cellPitch);
  });

  it('opens links made before repeats, slides and page mutes', () => {
    // Made by version 6 itself.
    const old = decodeShare('BmEyCQEAAgwMDAwMDAwMDAwREREREBAQEERERERJTElMAQEBAUBAQECIiIiIBAQEBAEBAQGCgoKCAAECBAUGBwkPEAAAAAABAAsJAIICABAA6AAYZAACAAIHPGRkZGRkZGRkZGQAAAgBUAMAAACAAABkKADAADAyKADAAB9k');
    expect(old).toMatchObject({"bpm": 97, "lanes": [{"kind": "pad", "pitch": -3, "muted": false, "level": 130, "notes": [{"start": 0.5, "length": 7.25, "offset": 12}, {"start": 16, "length": 16, "offset": -5, "level": 60}]}], "piano": {"kind": "bells", "muted": true, "level": 80, "notes": [{"start": 0, "length": 4, "offset": -24}, {"start": 1.25, "length": 6, "offset": 7}, {"start": 1.25, "length": 6, "offset": 24, "level": 50}]}});
    expect(old).toMatchObject({ beatMuted: false, lanesMuted: false });
  });

  it('carries a fast tempo, repeats, chords, slides and page mutes', () => {
    const base = withBars(createDefaultPattern(), 2);
    const pattern: PatternSnapshot = {
      ...base,
      bpm: BPM_MAX,
      beatMuted: true,
      lanes: [
        { kind: 'pad', pitch: 2, muted: false, span: 8, notes: [{ start: 0, length: 3, offset: -40, chord: [3, 7, -12] }, { start: 3, length: 5, offset: 41, glide: true }] },
        { kind: 'bass', pitch: 0, muted: false, notes: [{ start: 0, length: 2, offset: 0, tied: true }] },
      ],
      piano: { kind: 'bells', muted: false, span: 16, notes: [{ start: 0, length: 16, offset: -36 }, { start: 2, length: 1.5, offset: 36, glide: true }] },
    };
    expect(decodeShare(encodeShare(pattern))).toEqual(pattern);
    expect(coerceAppState(JSON.parse(JSON.stringify({ ...createDefaultState(), ...pattern })))).toMatchObject(pattern);
  });

  it('rejects unknown voices, stray mute bits, bad overrides and wrong lengths', () => {
    const header = shareHeaderBytes(1);
    expect(baseShareBytes()).toHaveLength(header + 4 + LEVELS.length);
    expect(decodeShare(toToken([...baseShareBytes().slice(0, header), 0, 0, 13, 0, ...LEVELS]))).not.toBeNull();

    const badVoice = baseShareBytes();
    badVoice[39] = INSTRUMENTS.length;
    expect(decodeShare(toToken(badVoice))).toBeNull();

    const strayMute = baseShareBytes();
    strayMute[50] = 4; // bit 10 does not belong to any of the 10 rows
    expect(decodeShare(toToken(strayMute))).toBeNull();

    const badRow = baseShareBytes();
    badRow[53] = ROWS;
    expect(decodeShare(toToken(badRow))).toBeNull();

    const badStep = baseShareBytes();
    badStep[54] = STEPS;
    expect(decodeShare(toToken(badStep))).toBeNull();

    const badCount = baseShareBytes();
    badCount[51] = ROWS * STEPS + 1;
    expect(decodeShare(toToken(badCount))).toBeNull();

    const short = baseShareBytes().slice(0, header);
    expect(decodeShare(toToken(short))).toBeNull();
  });

  it('round-trips a four-bar loop with feel settings and more than 255 tile overrides', () => {
    const base = withBars(createDefaultState(), 4);
    const pattern: PatternSnapshot = {
      ...patternFromShuffle(base, [[0, 63]], 100),
      swing: 62,
      key: 3,
      scale: 'dorian',
      chord: 'picardy',
      cellPitch: base.cellPitch.map((row, r) => row.map((_, s) => (r < 5 ? (s % 12) + 1 : null))),
    };
    expect(decodeShare(encodeShare(pattern))).toEqual(pattern);
  });

  it('still opens version 2 links, sounding as they did', () => {
    const v2 = [2, 92, ...Array<number>(ROWS).fill(12), 0x11, 0x11, ...Array<number>(18).fill(0), ...Array<number>(ROWS).fill(0), 1, 0, 1, 0, 4, 15];
    const decoded = decodeShare(toToken(v2));
    expect(decoded?.tiles[0].flatMap((on, step) => (on ? [step] : []))).toEqual([0, 4, 8, 12]);
    expect(decoded?.cellPitch[0][4]).toBe(3);
    expect(decoded?.rowMuted[0]).toBe(true);
    expect(decoded).toMatchObject({ bpm: 92, swing: 50, scale: 'free', chord: 'match' });
  });

  it('rejects unknown keys, scales, chords and bar counts', () => {
    for (const [index, value] of [[3, 12], [4, 99], [5, 99], [6, 3]]) {
      const bytes = baseShareBytes();
      bytes[index] = value;
      expect(decodeShare(toToken(bytes))).toBeNull();
    }
  });

  it('reads the share token from the hash', () => {
    expect(shareTokenFromHash('#p=abc_DEF-123')).toBe('abc_DEF-123');
    expect(shareTokenFromHash('#p=')).toBe('');
    expect(shareTokenFromHash('')).toBeNull();
    expect(shareTokenFromHash('#other=1')).toBeNull();
  });
});

describe('pattern builders', () => {
  it('deduplicates steps, clamps tempo and accepts row options', () => {
    const pattern = patternFromSteps([[0, 2, 2, 16, -1]], 999, {
      instruments: ['ohat', 'bogus' as never],
      muted: [true],
      rowPitch: [3],
    });
    expect(pattern.bpm).toBe(BPM_MAX);
    expect(pattern.tiles[0].filter(Boolean)).toHaveLength(2);
    expect(pattern.tiles[0][0]).toBe(true);
    expect(pattern.tiles[0][2]).toBe(true);
    expect(pattern.tiles[1].some(Boolean)).toBe(false);
    expect(pattern.rowInstruments[0]).toBe('ohat');
    expect(pattern.rowInstruments[1]).toBe(DEFAULT_ROW_INSTRUMENTS[1]);
    expect(pattern.rowMuted[0]).toBe(true);
    expect(pattern.rowMuted[1]).toBe(false);
    expect(pattern.rowPitch[0]).toBe(3);
    expect(countAllPitchEdits(pattern)).toBe(1);
  });

  it('shuffle tempo choices stay inside the playable range', () => {
    for (const bpm of SHUFFLE_TEMPOS) {
      expect(bpm).toBeGreaterThanOrEqual(50);
      expect(bpm).toBeLessThanOrEqual(BPM_MAX);
    }
  });
});

describe('storage coercion', () => {
  it('sanitises out-of-range values', () => {
    const state = createDefaultState();
    const coerced = coerceAppState({
      ...state,
      bpm: 999,
      volume: 4,
      rowPitch: state.rowPitch.map(() => 50),
      cellPitch: state.cellPitch.map((row) => row.map(() => -99)),
    });
    expect(coerced).not.toBeNull();
    expect(coerced!.bpm).toBe(BPM_MAX);
    expect(coerced!.volume).toBe(1);
    expect(coerced!.rowPitch.every((value) => value === 12)).toBe(true);
    expect(coerced!.cellPitch[0][0]).toBe(-12);
  });

  it('normalises zero tile offsets to null while keeping zero row tuning', () => {
    const state = createDefaultState();
    state.cellPitch[0][1] = 0;
    state.cellPitch[2][4] = 5;
    state.cellLevel[2][4] = 500;
    state.cellLevel[2][5] = 100;
    state.rowLevel[1] = Number.NaN;
    state.rowPitch[3] = 0;
    const coerced = coerceAppState(state);
    expect(coerced).not.toBeNull();
    expect(coerced!.cellPitch[0][1]).toBeNull();
    expect(coerced!.cellPitch[2][4]).toBe(5);
    expect([coerced!.cellLevel[2][4], coerced!.cellLevel[2][5], coerced!.rowLevel[1]]).toEqual([200, null, 100]);
    expect(coerced!.rowPitch[3]).toBe(0);
    expect(countAllPitchEdits(coerced!)).toBe(1);
  });

  it('fills missing arrays, drops unknown voices and ignores legacy preset/timer fields', () => {
    const state = createDefaultState();
    const coerced = coerceAppState({
      tiles: state.tiles,
      presetId: 'first-light',
      durationMin: 25,
      bpm: 'fast',
      rowInstruments: ['organ', 'nope', null, 'rim'],
      rowMuted: [true, 'yes', 1, true],
    });
    expect(coerced).not.toBeNull();
    expect(coerced!.bpm).toBe(DEFAULT_BPM);
    expect(coerced!.volume).toBe(0.68);
    expect(coerced!.hoverSound).toBe(true);
    expect(coerced!.rowPitch.every((value) => value === 0)).toBe(true);
    expect(coerced!.cellPitch.every((row) => row.every((value) => value === null))).toBe(true);
    expect(coerced!.rowInstruments.slice(0, 5)).toEqual([
      'organ',
      DEFAULT_ROW_INSTRUMENTS[1],
      DEFAULT_ROW_INSTRUMENTS[2],
      'rim',
      DEFAULT_ROW_INSTRUMENTS[4],
    ]);
    expect(coerced!.rowMuted.slice(0, 4)).toEqual([true, false, false, true]);
    expect(coerced).not.toHaveProperty('presetId');
    expect(coerced).not.toHaveProperty('durationMin');
  });

  it('rejects malformed state', () => {
    expect(coerceAppState(null)).toBeNull();
    expect(coerceAppState('nope')).toBeNull();
    expect(coerceAppState({ tiles: [] })).toBeNull();
    const state = createDefaultState();
    expect(coerceAppState({ ...state, tiles: state.tiles.slice(0, 3) })).toBeNull();
    expect(coerceAppState({ ...state, tiles: state.tiles.map((row) => row.slice(0, 15)) })).toBeNull();
  });

  it('saves under the new name and still knows the old one', () => {
    expect(STORAGE_KEY).toBe('picardy-state-v3');
    expect(LEGACY_STORAGE_KEY).toBe('grooveby-state-v2');
  });
});
