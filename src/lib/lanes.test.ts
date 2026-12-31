import { describe, expect, it } from 'vitest';
import { LanePlayer } from '../audio/lanePlayer';
import type { AudioEngine } from '../audio/engine';
import { addNote, coerceLanes, homePitch, lengthLabel, levelNote, moveNote, newLane, resizeLane, shuffleLanes, stretchEnd, stretchStart, suggestKind, toFine, tuneNote, type Lane } from './lanes';
import { getInstrument } from '../data/instruments';
import { cueLineChanges, laneChanges, layersHaveSound, resolveKind } from './layers';
import { PADS, recordPad, rowForPad, spreadPads } from './pads';
import { createDefaultPattern, patternFromSteps, withBars } from './state';

const empty = (): Lane => ({ kind: 'pad', pitch: -3, muted: false, notes: [] });
const spans = (lane: Lane) => lane.notes.map((note) => [note.start, note.length]);

describe('held notes', () => {
  it('never overlap, however they are drawn, stretched or moved', () => {
    let lane = addNote(empty(), 8, 4, 16);
    lane = addNote(lane, 2, 20, 16);
    expect(spans(lane)).toEqual([[2, 6], [8, 4]]);
    expect(addNote(lane, 9, 1, 16)).toBe(lane);
    expect(spans(stretchEnd(lane, 8, 99, 16))).toEqual([[2, 6], [8, 8]]);
    expect(spans(stretchEnd(lane, 2, 99, 16))).toEqual([[2, 6], [8, 4]]);
    expect(spans(stretchEnd(lane, 2, 0, 16))).toEqual([[2, 0.25], [8, 4]]);
    expect(stretchStart(lane, 8, 0, 16)[1]).toBe(8);
    expect(spans(stretchStart(lane, 2, -5, 16)[0])).toEqual([[0, 8], [8, 4]]);
    expect(moveNote(lane, 2, 14, 16)[1]).toBe(2);
    expect(spans(moveNote(lane, 8, 99, 16)[0])).toEqual([[2, 6], [12, 4]]);
  });

  it('repeat when the loop grows and trim when it shrinks', () => {
    const pattern = patternFromSteps([], 100, { lanes: [addNote(empty(), 12, 4, 16)] });
    const grown = withBars(pattern, 2);
    expect(spans(grown.lanes[0])).toEqual([[12, 4], [28, 4]]);
    expect(spans(withBars(grown, 1).lanes[0])).toEqual([[12, 4]]);
    expect(spans(resizeLane(addNote(empty(), 10, 20, 32), 32, 16))).toEqual([[10, 6]]);
  });

  it('go wherever they are put, to a few thousandths of a second', () => {
    let lane = addNote(empty(), toFine(2.3), 3, 16);
    const [start] = spans(lane)[0];
    expect(start).toBeCloseTo(2.3, 1);
    lane = stretchEnd(lane, start, 7.777, 16);
    expect(start + spans(lane)[0][1]).toBeCloseTo(7.777, 1);
    const [moved, at] = moveNote(lane, start, 5.111, 16);
    expect(at).toBeCloseTo(5.111, 1);
    // Positions stay exact, because notes are found by them.
    expect(moved.notes[0].start * 32 % 1).toBe(0);
    expect(tuneNote(moved, at, 4).notes[0].offset).toBe(4);
    expect(lengthLabel(5.5)).toBe('1.38 beats');
  });

  it('repair damaged saves', () => {
    const lanes = coerceLanes([{ kind: 'nope' }, { kind: 'pad', pitch: 99, notes: [{ start: 0, length: 90 }, { start: 3, length: 2 }, null, { start: 'x' }] }], 16);
    expect(lanes).toHaveLength(1);
    expect(lanes[0].pitch).toBe(12);
    expect(spans(lanes[0])).toEqual([[0, 16]]);
    expect(coerceLanes(undefined, 16)).toEqual([]);
  });

  it('drop the unused ones from loops saved when all sixteen were always there', () => {
    const kinds = ['pad', 'pad', 'pad', 'breath', 'organ', 'organ', 'organ', 'drone', 'bass', 'acid', 'piano', 'piano', 'kalimba', 'bells', 'guitar', 'rain'];
    const pitches = [-3, 0, 4, 2, -3, 0, 4, 2, -3, 0, -5, 2, 0, 5, 5, 0];
    const saved = kinds.map((kind, i) => ({ kind, pitch: pitches[i], muted: false, notes: i === 8 ? [{ start: 0, length: 4, offset: 0 }] : [] }));
    expect(coerceLanes(saved, 16).map((lane) => lane.kind)).toEqual(['bass']);
  });

  it('start on the home note, with a sound that is not in use yet', () => {
    for (const kind of ['pad', 'bass', 'piano', 'bells'] as const) {
      for (let key = 0; key < 12; key++) expect((getInstrument(kind).baseMidi! + homePitch(kind, key)) % 12).toBe(key);
    }
    expect(homePitch('rain', 4)).toBe(0);
    expect(suggestKind([newLane('pad', 9), newLane('bass', 9)])).toBe('epiano');
  });

  it('read in beats and bars', () => {
    expect([1, 2, 4, 6, 16, 32].map(lengthLabel)).toEqual(['1/4 beat', '1/2 beat', '1 beat', '1.5 beats', '1 bar', '2 bars']);
  });

  it('shuffle into chords that are already in key', () => {
    const base = { ...createDefaultPattern(), key: 2, scale: 'major' as const };
    for (let i = 0; i < 20; i++) {
      const lanes = shuffleLanes([], 4, base);
      expect(lanes).toHaveLength(4);
      const heard = lanes.flatMap((lane) => lane.notes.map((note) => resolveKind(base, lane.kind, lane.pitch + note.offset).offset));
      expect(heard.length).toBeGreaterThanOrEqual(16);
      expect(shuffleLanes([newLane('bells', 2)], 1, base).map((lane) => [lane.kind, lane.notes.length])).toEqual([['bells', 2]]);
      expect(lanes.every((lane) => lane.notes.every((note) => note.start + note.length <= 64))).toBe(true);
    }
  });
});

describe('playing layers', () => {
  const withLane = (lane: Lane) => patternFromSteps([], 100, { lanes: [lane] });

  /** Records what the player starts and stops. */
  const listen = () => {
    const log: string[] = [];
    const engine = {
      startHeld: (kind: string, offset: number, when: number) => {
        log.push(`start ${kind} ${offset} @${when}`);
        return { stop: (at?: number) => log.push(`stop @${at ?? 'now'}`), level: (gain: number, at?: number) => log.push(`level ${gain} @${at}`) };
      },
    } as unknown as AudioEngine;
    return { log, player: new LanePlayer(engine, 'live') };
  };

  it('starts a note once and stops it where it ends', () => {
    const pattern = withLane(addNote({ ...empty(), pitch: 0 }, 2, 3, 16));
    const { log, player } = listen();
    for (let step = 0; step < 16; step++) player.sync((lane) => laneChanges(pattern, lane, step), (at) => step + at);
    expect(log).toEqual(['start pad 0 @2', 'stop @5']);
  });

  it('keeps a note that fills the loop going without a gap', () => {
    const pattern = withLane(addNote({ ...empty(), pitch: 0 }, 0, 16, 16));
    const { log, player } = listen();
    for (let step = 0; step < 48; step++) player.sync((lane) => laneChanges(pattern, lane, step), (at) => step + at);
    expect(log).toEqual(['start pad 0 @0']);
  });

  it('joins a note halfway, follows retuning, and stops on mute', () => {
    const lane = addNote({ ...empty(), pitch: 0 }, 0, 8, 16);
    const { log, player } = listen();
    player.sync((index) => laneChanges(withLane(lane), index, 5), (at) => 5 + at);
    player.sync((index) => laneChanges(withLane({ ...lane, pitch: 2 }), index, 6), (at) => 6 + at);
    player.sync((index) => laneChanges(withLane({ ...lane, pitch: 2, muted: true }), index, 7), (at) => 7 + at);
    expect(log).toEqual(['start pad 0 @5', 'stop @6', 'start pad 2 @6', 'stop @7']);
  });

  it('starts and stops between steps, as often as it needs to', () => {
    let lane = addNote({ ...empty(), pitch: 0 }, 1.25, 2.5, 16);
    lane = addNote(lane, 4.125, 0.25, 16);
    lane = addNote(lane, 4.375, 0.5, 16);
    const { log, player } = listen();
    for (let step = 0; step < 16; step++) player.sync((index) => laneChanges(withLane(lane), index, step), (at) => step + at);
    expect(log).toEqual(['start pad 0 @1.25', 'stop @3.75', 'start pad 0 @4.125', 'stop @4.375', 'start pad 0 @4.375', 'stop @4.875']);
  });

  it('changes volume without starting the note again', () => {
    const lane = addNote({ ...empty(), pitch: 0 }, 0, 8, 16);
    const { log, player } = listen();
    player.sync((index) => laneChanges(withLane(lane), index, 1), (at) => 1 + at);
    player.sync((index) => laneChanges(withLane(levelNote(lane, 0, 200)), index, 2), (at) => 2 + at);
    player.sync((index) => laneChanges(withLane({ ...levelNote(lane, 0, 200), level: 50 }), index, 3), (at) => 3 + at);
    expect(log).toEqual(['start pad 0 @1', 'level 4 @2', 'level 1 @3']);
  });

  it('count as sound, and solo in the headphones even when muted', () => {
    const cue = withLane({ ...addNote(empty(), 0, 4, 16), muted: true });
    const live = patternFromSteps([], 100);
    expect(layersHaveSound({ live: withLane(addNote(empty(), 0, 4, 16)), cue: null, soloRow: null })).toBe(true);
    expect(layersHaveSound({ live, cue, soloRow: null })).toBe(false);
    expect(cueLineChanges({ live, cue, soloRow: null, soloLane: 0 }, 0, 1)[0].note?.kind).toBe('pad');
    expect(cueLineChanges({ live, cue, soloRow: 2 }, 0, 1)).toEqual([{ at: 0, note: null }]);
  });
});

describe('pads', () => {
  it('record onto the matching row, then an empty one, and give up when all ten are used', () => {
    const pattern = patternFromSteps([[0], [4], [2], [1], [3], [5], [6], [7], [8], [9]], 100);
    const hit = recordPad(pattern, { kind: 'kick', offset: 5 }, 6);
    expect([hit.tiles[0][6], hit.cellPitch[0][6]]).toEqual([true, 5]);
    expect(rowForPad(pattern, { kind: 'bells', offset: 0 }, 0)).toBeNull();
    const roomy = { ...pattern, tiles: pattern.tiles.map((cells, row) => (row === 4 ? cells.map(() => false) : cells)) };
    const taken = recordPad(roomy, { kind: 'bells', offset: -3, level: 150 }, 9);
    expect(taken.cellLevel[4][9]).toBe(150);
    expect([taken.rowInstruments[4], taken.tiles[4][9], taken.cellPitch[4][9]]).toEqual(['bells', true, -3]);
  });

  it('spread one sound across the scale', () => {
    const pads = spreadPads('piano', { key: 9, scale: 'minor', chord: 'match' });
    expect(pads).toHaveLength(PADS);
    const notes = pads.map((pad) => pad.offset);
    expect(new Set(notes.slice(0, 14)).size).toBe(14);
    expect(notes.slice(0, 14)).toEqual([...notes.slice(0, 14)].sort((a, b) => a - b));
  });
});
