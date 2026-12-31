import { describe, expect, it } from 'vitest';
import { GENRES, INSTRUMENTS, ROWS } from '../data/instruments';
import { styleLoop } from '../data/styles';
import { FINE, addNote, moveNote, newLane, removeNote, stretchEnd, stretchStart, tuneNote, type Lane } from './lanes';
import { heldLines, lineChanges } from './layers';
import { homeShow } from './homeLights';
import { FX_REST, coerceFx } from './loopFx';
import { LoopFileError, decodeLoopFile } from './loopFile';
import { decodeShare, encodeShare, stepsIn, withBars, type PatternSnapshot } from './state';

/** The same "random" numbers on every run, so a failure can be found again. */
function dice(seed: number) {
  let state = seed;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  return { next, int: (below: number) => Math.floor(next() * below) };
}

const tidy = (lane: Lane, loop: number) => {
  let end = 0;
  for (const { start, length } of lane.notes) {
    expect(start).toBeGreaterThanOrEqual(end);
    expect(length).toBeGreaterThan(0);
    end = start + length;
  }
  expect(end).toBeLessThanOrEqual(loop);
};

describe('under stress', () => {
  it('no order of edits ever makes notes overlap or leave the loop', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { int } = dice(seed);
      const loop = [16, 32, 64][int(3)];
      let lane = newLane('organ', 0);
      const place = () => int(loop / FINE) * FINE;
      for (let turn = 0; turn < 150; turn++) {
        const chosen = lane.notes[int(Math.max(1, lane.notes.length))]?.start ?? 0;
        const has = lane.notes.length > 0;
        const move = int(6);
        if (move === 0 || !has) lane = addNote(lane, place(), FINE * (8 + int(300)), loop);
        else if (move === 1) lane = stretchEnd(lane, chosen, place(), loop);
        else if (move === 2) [lane] = stretchStart(lane, chosen, place(), loop);
        else if (move === 3) [lane] = moveNote(lane, chosen, place(), loop);
        else if (move === 4) lane = tuneNote(lane, chosen, int(24) - 12);
        else if (int(3) === 0) lane = removeNote(lane, chosen);
        tidy(lane, loop);
      }
    }
  });

  it('every sound, style and length survives a share link', () => {
    for (const { id } of GENRES) {
      for (const bars of [1, 2, 4]) {
        const base = withBars(styleLoop(id), bars);
        INSTRUMENTS.forEach((_, index) => {
          if (index % ROWS !== 0) return;
          const fx = index % 20 === 0 ? FX_REST : coerceFx({ beat: { on: ['echo', 'chop'], filter: index - 50 }, piano: { on: ['grit'], amount: index }, master: { filter: 1 } });
          const loop = { ...base, fx, rowInstruments: base.rowInstruments.map((_kind, row) => INSTRUMENTS[(index + row) % INSTRUMENTS.length].kind) };
          expect(decodeShare(encodeShare(loop))).toEqual(loop);
        });
      }
    }
  });

  it('damaged links are refused or still a whole loop, never a crash', () => {
    const { int } = dice(7);
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_%=& ';
    for (let turn = 0; turn < 1200; turn++) {
      const token = [...encodeShare({ ...styleLoop(GENRES[int(GENRES.length)].id), fx: coerceFx({ layers: { on: ['pump'], amount: int(100) } }) })];
      for (let hits = 1 + int(4); hits > 0; hits--) token[int(token.length)] = letters[int(letters.length)];
      if (int(4) === 0) token.splice(int(token.length), int(40));
      const loop: PatternSnapshot | null = decodeShare(token.join(''));
      if (!loop) continue;
      expect(loop.tiles).toHaveLength(ROWS);
      loop.lanes.forEach((lane) => tidy(lane, stepsIn(loop)));
      for (const line of heldLines(loop)) {
        for (let step = 0; step < stepsIn(loop); step += 7) for (const { note } of lineChanges(loop, line, step)) if (note) expect(Number.isFinite(note.offset)).toBe(true);
      }
      expect(homeShow(loop).lights).toHaveLength(ROWS);
    }
  });

  it('junk files are refused politely', async () => {
    const { int } = dice(3);
    for (let turn = 0; turn < 200; turn++) {
      const bytes = Uint8Array.from({ length: int(600) }, () => int(256));
      if (turn % 2) bytes.set([...'PICARDY'].map((letter) => letter.charCodeAt(0)).slice(0, bytes.length));
      await expect(decodeLoopFile(bytes)).rejects.toBeInstanceOf(LoopFileError);
    }
  });
});
