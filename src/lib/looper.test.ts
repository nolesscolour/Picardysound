import { describe, expect, it } from 'vitest';
import { recordHeld } from './keys';
import { newLane, withSpan, type Lane } from './lanes';
import { cellNote, hasSound, laneChanges, withSolo } from './layers';
import { finishTake, playInto, repeatEvery, spanFor, type TakeNote } from './looper';
import { patternFromSteps, stepsIn, withBars } from './state';

const note = (start: number, length: number, offset = 0): TakeNote => ({ start, length, offset });
const withLane = (lane: Partial<Lane> = {}, steps: number[][] = []) =>
  patternFromSteps(steps, 100, { lanes: [{ kind: 'pad', pitch: 0, muted: false, notes: [], ...lane }] });

describe('how long a take loops', () => {
  it('is the shortest clean length that holds it', () => {
    expect(spanFor([note(0, 3)])).toBe(4);
    expect(spanFor([note(0, 3), note(4, 3, 2)])).toBe(8);
    expect(spanFor([note(0, 3), note(4, 3, 2), note(8, 3, 5)])).toBe(16);
    expect(spanFor([note(0, 15), note(16, 14, 1)])).toBe(32);
    expect(spanFor([note(0, 90)])).toBe(64);
  });

  it('forgives a late release and a first note of the next round', () => {
    expect(spanFor([note(0, 7), note(8, 9.3, 1)])).toBe(16);
    expect(spanFor([note(0, 3), note(4, 3, 2), note(8.2, 0.5)])).toBe(8);
    expect(spanFor([note(0, 3), note(4, 3, 2), note(7.6, 2)])).toBe(8);
  });

  it('does not count the wait before the first note', () => {
    expect(spanFor([note(21.4, 3), note(25.4, 3, 1)])).toBe(8);
  });
});

describe('finishing a take', () => {
  it('starts on your first note when nothing else plays', () => {
    const { pattern, span, shift } = finishTake(withLane(), 0, [note(2.5, 3), note(6.5, 3, 4)], true);
    expect(span).toBe(8);
    expect(shift).toBe(-2.5);
    expect(pattern.lanes[0].span).toBe(8);
    expect(pattern.lanes[0].notes).toEqual([note(0, 3), note(4, 3, 4)]);
  });

  it('keeps notes where you heard them when a beat is running', () => {
    const { pattern, span, shift } = finishTake(withLane({}, [[0, 4, 8, 12]]), 0, [note(22, 2), note(24, 2, 3)], false);
    expect([span, shift]).toEqual([4, 0]);
    // Step 22 is two steps into its beat, and the phrase wraps round it.
    expect(pattern.lanes[0].notes).toEqual([note(0, 2, 3), note(2, 2)]);
  });

  it('grows the loop for a longer take, and the beat repeats under it', () => {
    const before = withLane({}, [[0, 4]]);
    const { pattern, span, shift } = finishTake(before, 0, [note(16, 16), note(32, 15, 5)], false);
    expect([span, stepsIn(pattern), shift]).toEqual([32, 32, -16]);
    expect(pattern.lanes[0].notes).toEqual([note(0, 16), note(16, 15, 5)]);
    expect(pattern.lanes[0].span).toBeUndefined();
    expect(pattern.tiles[0][20]).toBe(true);
  });

  it('works for the piano, chords and all', () => {
    const { pattern } = finishTake(withLane(), 'piano', [note(1, 4), note(1.1, 4, 4), note(1.2, 4, 7)], true);
    expect(pattern.piano.span).toBe(4);
    expect(pattern.piano.notes.map((n) => n.offset)).toEqual([0, 4, 7]);
  });

  it('never leaves a note outside the loop, however it was played', () => {
    for (let round = 0; round < 400; round++) {
      let at = Math.random() * 30;
      const notes = Array.from({ length: 1 + Math.floor(Math.random() * 9) }, () => {
        const played = note(at, 0.05 + Math.random() * 9, Math.floor(Math.random() * 40) - 20);
        at += Math.random() * 7;
        return played;
      });
      const target = round % 2 ? 0 : 'piano';
      const { pattern, span } = finishTake(withLane({}, [[0]]), target, notes, round % 3 === 0);
      for (const item of target === 'piano' ? [pattern.piano] : pattern.lanes) {
        const end = item.span ?? stepsIn(pattern);
        expect(end).toBe(span < stepsIn(pattern) ? span : stepsIn(pattern));
        expect(item.notes.length).toBeGreaterThan(0);
        for (const n of item.notes) expect(n.start >= 0 && n.length >= 0.25 && n.start + n.length <= end).toBe(true);
      }
    }
  });
});

describe('adding to a loop', () => {
  it('folds what you play into the length it already has', () => {
    const base = withLane({ span: 8, notes: [note(0, 2)] });
    expect(playInto(base, 0, note(20, 2, 3)).lanes[0].notes).toEqual([note(0, 2), note(4, 2, 3)]);
  });

  it('ties a note held over the join', () => {
    const { notes } = playInto(withLane({ span: 8 }), 0, note(6, 4)).lanes[0];
    expect(notes).toEqual([{ ...note(0, 2), tied: true }, note(6, 2)]);
  });

  it('turns keys pressed together into one block, and keeps a melody a melody', () => {
    let base = withLane();
    for (const [start, offset] of [[0, 0], [0.2, 4], [0.3, 7]]) base = recordHeld(base, 0, start, 4, offset);
    expect(base.lanes).toHaveLength(1);
    expect(base.lanes[0].notes).toHaveLength(1);
    expect(base.lanes[0].notes[0]).toMatchObject({ start: 0, offset: 0, chord: [4, 7] });
    base = recordHeld(recordHeld(base, 0, 8, 2.3, 0), 0, 10, 2, 2);
    expect(base.lanes).toHaveLength(1);
    expect(base.lanes[0].notes.slice(1)).toEqual([note(8, 2), note(10, 2, 2)]);
  });

  it('gives a note held under others a layer of its own, repeating alike', () => {
    let base = recordHeld(withLane({ span: 8 }), 0, 0, 8, -12);
    base = recordHeld(base, 0, 4, 2, 5);
    expect(base.lanes.map((lane) => lane.span)).toEqual([8, 8]);
  });
});

describe('layers with their own length', () => {
  const lane: Lane = { ...newLane('pad', 0), pitch: 0, span: 4, notes: [note(1, 2)] };

  it('start again on their own', () => {
    const pattern = patternFromSteps([], 100, { lanes: [lane] });
    const starts = Array.from({ length: 16 }, (_, step) => step).filter((step) => laneChanges(pattern, 0, step)[0].note?.attack);
    expect(starts).toEqual([1, 5, 9, 13]);
  });

  it('sound the same when made longer, and stay put when the loop changes', () => {
    const longer = withSpan(lane, 16, 16);
    expect(longer.span).toBeUndefined();
    expect(longer.notes.map((n) => n.start)).toEqual([1, 5, 9, 13]);
    expect(withSpan(longer, 4, 16).notes).toEqual(lane.notes);
    const pattern = patternFromSteps([], 100, { lanes: [lane] });
    expect(withBars(pattern, 4).lanes[0]).toEqual(lane);
    expect(repeatEvery(pattern, 0, 32).lanes[0].notes).toHaveLength(8);
  });

  it('slides from the note before, round the loop too, and plays whole chords', () => {
    const pattern = patternFromSteps([], 100, {
      lanes: [{ ...lane, notes: [{ ...note(0, 1, 2), glide: true }, { ...note(2, 1, 9), glide: true, chord: [3, 7] }] }],
    });
    expect(laneChanges(pattern, 0, 0)[0].note).toMatchObject({ offset: 2, from: 9 });
    expect(laneChanges(pattern, 0, 2)[0].note).toMatchObject({ offset: 9, from: 2, extra: [{ offset: 12 }, { offset: 16 }] });
  });
});

describe('muting pages and soloing', () => {
  const base = patternFromSteps([[0], [0]], 100, { lanes: [{ ...newLane('pad', 0), notes: [note(0, 4)] }] });

  it('mutes a page without touching its rows', () => {
    const quiet = { ...base, beatMuted: true, lanesMuted: true };
    expect(cellNote(quiet, 0, 0)).toBeNull();
    expect(laneChanges(quiet, 0, 0)[0].note).toBeNull();
    expect(hasSound(quiet)).toBe(false);
  });

  it('solos one row, one layer or a whole page', () => {
    const row = withSolo({ ...base, beatMuted: true }, { page: 'beat', index: 1 });
    expect([cellNote(row, 0, 0), cellNote(row, 1, 0) !== null, laneChanges(row, 0, 0)[0].note]).toEqual([null, true, null]);
    const layer = withSolo(base, { page: 'layers', index: 0 });
    expect([cellNote(layer, 0, 0), laneChanges(layer, 0, 0)[0].note !== null]).toEqual([null, true]);
    expect(withSolo(base, null)).toBe(base);
  });
});
