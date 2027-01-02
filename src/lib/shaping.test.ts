import { describe, expect, it } from 'vitest';
import { STEPS } from '../data/instruments';
import { bendAt, bendFrom, pushBend, splitBend, type BendPoint } from './bend';
import { withEnergy } from './energy';
import { FINE, SHORTEST, addNote, bendNote, newLane } from './lanes';
import { lineChanges } from './layers';
import { changePace, finishTake, playInto } from './looper';
import { recordPad } from './pads';
import { cellsAt, periodOf } from './speed';
import { coerceAppState, createDefaultPattern, decodeShare, encodeShare, stepsIn, withBars, withRowSpeed, type PatternSnapshot } from './state';
import { GENRES } from '../data/instruments';
import { styleLoop } from '../data/styles';
import { encodeWav, joinUp, raise, trimEnd } from './wav';

const count = ({ tiles }: PatternSnapshot) => tiles.flat().filter(Boolean).length;
const versionOf = (token: string) => atob(token.replace(/-/g, '+').replace(/_/g, '/')).charCodeAt(0);

describe('speed of a row', () => {
  it('plays every tile once per round, in order, at any speed', () => {
    for (const loop of [16, 32, 64]) {
      for (const [speed, round] of [[0.5, loop * 2], [1, loop], [2, loop / 2]] as const) {
        const hits = Array.from({ length: round }, (_, step) => cellsAt(step, speed, loop)).flat().map(({ cell }) => cell);
        expect(hits).toEqual(Array.from({ length: loop }, (_, cell) => cell));
      }
    }
  });
  it('only makes the whole loop longer when a slow row plays something', () => {
    const base = createDefaultPattern();
    expect(periodOf(withRowSpeed(base, 0, 2))).toBe(16);
    expect(periodOf(withRowSpeed(base, 0, 0.5))).toBe(32);
    expect(periodOf({ ...withRowSpeed(base, 0, 0.5), tiles: base.tiles.map((cells, row) => (row ? cells : cells.map(() => false))) })).toBe(16);
  });
  it('records pads onto a row that plays them back in time', () => {
    const slow = withRowSpeed(createDefaultPattern(), 0, 0.5);
    const empty = { ...slow, tiles: slow.tiles.map((cells, row) => (row === 9 ? cells.map(() => false) : cells)) };
    const next = recordPad(empty, { kind: 'kick', offset: 0 }, 5);
    expect(next.tiles[0]).toEqual(slow.tiles[0]);
    expect(next.rowInstruments[9]).toBe('kick');
    expect(next.tiles[9][5]).toBe(true);
  });
});

describe('speed of layers and piano', () => {
  const held = () => {
    let lane = newLane('organ', 9);
    for (const [start, length] of [[0, 4], [4, 2], [8, 8]]) lane = addNote(lane, start, length, 16);
    return { ...createDefaultPattern(), lanes: [lane] };
  };
  it('there and back gives the same notes', () => {
    const base = held();
    const fast = changePace(base, 0, 0.5);
    expect(fast.lanes[0].span).toBe(8);
    expect(fast.lanes[0].notes.map(({ start, length }) => [start, length])).toEqual([[0, 2], [2, 1], [4, 4]]);
    expect(changePace(fast, 0, 2).lanes).toEqual(base.lanes);
  });
  it('makes the loop longer when a slow layer needs the room, and stops at four bars', () => {
    const slow = changePace(held(), 0, 2);
    expect(stepsIn(slow)).toBe(32);
    expect(slow.lanes[0].notes.at(-1)).toMatchObject({ start: 16, length: 16 });
    const slowest = changePace(slow, 0, 2);
    expect(stepsIn(slowest)).toBe(64);
    expect(changePace(slowest, 0, 2)).toBe(slowest);
  });
  it('never makes notes overlap, get lost in the gaps or run past the end', () => {
    for (const { id } of GENRES) {
      for (const target of [0, 'piano'] as const) {
        let loop = styleLoop(id);
        for (let turn = 0; turn < 4; turn++) {
          loop = changePace(loop, target, 0.5);
          expect(coerceAppState(JSON.parse(JSON.stringify(loop)))).toMatchObject(loop);
          expect(decodeShare(encodeShare(loop))).toEqual(loop);
        }
      }
    }
  });
});

describe('energy', () => {
  const loops = GENRES.flatMap(({ id }) => [styleLoop(id), withBars(styleLoop(id), 4)]);
  it('at 0 is exactly the loop you wrote', () => loops.forEach((loop) => expect(withEnergy(loop)).toBe(loop)));
  it('going down only takes away, a little at a time, and never everything', () => {
    for (const loop of loops) {
      let before = loop;
      for (let energy = -5; energy >= -100; energy -= 5) {
        const now = withEnergy({ ...loop, energy });
        now.tiles.forEach((cells, row) => cells.forEach((on, step) => on && expect(before.tiles[row][step]).toBe(true)));
        expect(count(now)).toBeGreaterThan(0);
        before = now;
      }
      expect(count(before)).toBeLessThan(count(loop) * 0.3);
    }
  });
  it('going up only adds, to sounds that already play, and keeps every tile of yours', () => {
    for (const loop of loops) {
      let before = loop;
      for (let energy = 10; energy <= 100; energy += 10) {
        const now = withEnergy({ ...loop, energy });
        before.tiles.forEach((cells, row) => cells.forEach((on, step) => on && expect(now.tiles[row][step]).toBe(true)));
        now.tiles.forEach((cells, row) => expect(cells.some(Boolean)).toBe(loop.tiles[row].some(Boolean)));
        before = now;
      }
      expect(count(before)).toBeGreaterThan(count(loop));
    }
  });
  it('leaves the kick until last', () => {
    for (const { id } of GENRES) {
      const calm = withEnergy({ ...styleLoop(id), energy: -100 });
      const kicks = calm.rowInstruments.flatMap((kind, row) => (/kick|808/i.test(kind) ? calm.tiles[row] : []));
      if (kicks.length > 0) expect(kicks.some(Boolean), id).toBe(true);
    }
  });
});

describe('bends', () => {
  const played: BendPoint[] = [];
  [[4, 0], [5, 0.5], [5.2, 1], [5.4, 1.5], [5.6, 2], [7, 1.9], [7.3, 0]].forEach(([at, by]) => pushBend(played, at, by, 0.5));
  it('keeps what the strip did during the note, and holds still when it did', () => {
    const bend = bendFrom(played, 4, 4)!;
    expect(bendAt(bend, 0)).toBe(0);
    expect(bendAt(bend, 1.6)).toBeCloseTo(2, 1);
    expect(bendAt(bend, 2.8)).toBeCloseTo(2, 1);
    expect(bendAt(bend, 4)).toBe(0);
    expect(bend.length).toBeLessThan(10);
  });
  it('is nothing for a note the strip never touched', () => {
    expect(bendFrom(played, 0, 3)).toBeUndefined();
    expect(bendFrom([], 0, 3)).toBeUndefined();
  });
  it('a busy hand still fits, and stays close', () => {
    const wild: BendPoint[] = [];
    for (let i = 0; i < 900; i++) pushBend(wild, i / 60, 2 * Math.sin(i / 25));
    const bend = bendFrom(wild, 0, 15)!;
    expect(bend.length).toBeLessThanOrEqual(24);
    for (let at = 0; at < 15; at += 0.1) expect(Math.abs(bendAt(bend, at) - 2 * Math.sin((at * 60) / 25))).toBeLessThan(0.75);
  });
  it('splits where the loop ends, without a jump', () => {
    const [first, rest] = splitBend([[0, 0], [4, 2], [8, 0]], 2);
    expect(bendAt(first!, 2)).toBe(1);
    expect(bendAt(rest!, 0)).toBe(1);
    expect(bendAt(rest!, 2)).toBe(2);
  });
  it('is written into layers and piano, across the end too, and plays back', () => {
    const bend: BendPoint[] = [[0, 0], [4, 2]];
    const base = { ...createDefaultPattern(), lanes: [newLane('organ', 9)] };
    for (const target of [0, 'piano'] as const) {
      const next = playInto(base, target, { start: 14, length: 4, offset: 0, bend });
      const notes = target === 0 ? next.lanes[0].notes : next.piano.notes;
      expect(notes.map(({ start, tied }) => [start, tied])).toEqual([[0, true], [14, undefined]]);
      expect(bendAt(notes[0].bend!, 0)).toBe(1);
      expect(bendAt(notes[1].bend!, 2)).toBe(1);
      expect(decodeShare(encodeShare(next))).toEqual(next);
      const line = target === 0 ? 0 : 100;
      expect(lineChanges(next, line, 0)[0].note).toMatchObject({ tied: true, bend: { into: 0 } });
      expect(lineChanges(next, line, 15)[0].note).toMatchObject({ attack: false, bend: { into: 1 } });
    }
  });
  it('a bent note as long as the loop is struck again each time', () => {
    const lane = bendNote(addNote(newLane('pad', 9), 0, 16, 16), 0, [[0, 0], [8, 2]]);
    expect(lineChanges({ ...createDefaultPattern(), lanes: [lane] }, 0, 16)[0].note!.attack).toBe(true);
  });
  it('a slide on a slow screen stays a slide', () => {
    const trace: BendPoint[] = [];
    for (let i = 0; i <= 10; i++) pushBend(trace, i * 0.4, i * 0.2, 0.9);
    expect(bendFrom(trace, 0, 4)).toEqual([[0, 0], [4, 2]]);
  });
  it('nothing is kept past the end of a note that was cut short', () => {
    const base = { ...createDefaultPattern(), lanes: [newLane('organ', 9)] };
    const [note] = playInto(base, 0, { start: 0, length: 4, offset: 0, bend: [[0, 0], [8, 2]] }).lanes[0].notes;
    expect(note.bend).toEqual([[0, 0], [4, 1]]);
  });
  it('comes through a finished take', () => {
    const base = { ...createDefaultPattern(), lanes: [newLane('organ', 9)] };
    const { pattern } = finishTake(base, 0, [{ start: 3, length: 4, offset: 0, bend: [[0, 1]] }], true);
    expect(pattern.lanes[0].notes[0]).toMatchObject({ start: 0, bend: [[0, 1]] });
  });
});

describe('sending it', () => {
  it('only uses the new kind of link when it has to', () => {
    const base = createDefaultPattern();
    expect(versionOf(encodeShare(base))).toBe(7);
    for (const loop of [{ ...base, energy: -40 }, { ...base, energy: 100 }, withRowSpeed(base, 3, 2)]) {
      expect(versionOf(encodeShare(loop))).toBe(9);
      expect(decodeShare(encodeShare(loop))).toEqual(loop);
    }
  });
  it('opens loops saved before any of this', () => {
    const { rowSpeed: _rowSpeed, energy: _energy, ...old } = createDefaultPattern();
    expect(coerceAppState(old)).toMatchObject({ energy: 0, rowSpeed: Array(10).fill(1) });
    expect(coerceAppState({ ...old, energy: 1e9, rowSpeed: ['x', 3, 2] })).toMatchObject({ energy: 100, rowSpeed: [1, 1, 2, 1, 1, 1, 1, 1, 1, 1] });
  });
  it('steps stay on the finest grid', () => {
    expect(SHORTEST % FINE).toBe(0);
    expect(STEPS).toBe(16);
  });
});

describe('audio files', () => {
  it('writes a WAV header that says what is inside', () => {
    const bytes = encodeWav([new Float32Array([0, 1, -1]), new Float32Array([0.5, 0, 2])], 44100);
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.slice(0, 4), ...bytes.slice(8, 12), ...bytes.slice(36, 40))).toBe('RIFFWAVEdata');
    expect([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(40, true)]).toEqual([48, 2, 44100, 12]);
    expect([view.getInt16(48, true), view.getInt16(52, true), view.getInt16(54, true)]).toEqual([32767, -32767, 32767]);
  });
  it('joins, trims and raises without clicks or clipping', () => {
    const loop = new Float32Array(100).fill(0.2);
    joinUp(loop, new Float32Array(10).fill(0.4));
    expect(loop[0]).toBeCloseTo(0.4);
    expect(loop[10]).toBeCloseTo(0.2);
    const side = new Float32Array(1000).fill(0.5, 0, 600);
    const [cut] = trimEnd([side], 500, 50);
    expect(cut.length).toBe(649);
    expect(cut[648]).toBe(0);
    raise([cut]);
    expect(Math.max(...cut)).toBeCloseTo(0.94);
    expect(raise([new Float32Array(5)])).toBe(0);
  });
});
