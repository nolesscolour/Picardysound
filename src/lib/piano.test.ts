import { describe, expect, it } from 'vitest';
import { LanePlayer } from '../audio/lanePlayer';
import type { AudioEngine } from '../audio/engine';
import { getInstrument } from '../data/instruments';
import { stretchEnd } from './lanes';
import { cueLineChanges, hasSound, heldLines, lineChanges } from './layers';
import { PIANO_RANGE, changePianoSound, coercePiano, emptyPiano, inKey, movePianoNote, pianoRows, recordPiano, rowOf, shufflePiano, withLine, type Piano } from './piano';
import { addRecording, deleteRecording, withStandIns } from './recordings';
import { patternFromSteps } from './state';

const note = (start: number, length: number, offset: number) => ({ start, length, offset });
const roll = (...notes: Piano['notes']): Piano => ({ ...emptyPiano(), notes });
const withPiano = (piano: Piano) => patternFromSteps([], 100, { piano });

function play(piano: Piano, steps = 16): string[] {
  const log: string[] = [];
  const engine = {
    startHeld: (_kind: string, offset: number, when: number) => {
      log.push(`${offset} on ${when}`);
      return { stop: (at?: number) => log.push(`${offset} off ${at}`), level: () => {} };
    },
  } as unknown as AudioEngine;
  const player = new LanePlayer(engine, 'live');
  const pattern = withPiano(piano);
  for (let step = 0; step < steps; step++) player.sync((line) => lineChanges(pattern, line, step), (at) => step + at, heldLines(pattern));
  return log;
}

describe('the piano roll', () => {
  it('plays a chord, each note for its own length', () => {
    expect(play(roll(note(0, 4, 0), note(0, 6.5, 3), note(0.5, 2, 7))).sort()).toEqual(['0 off 4', '0 on 0', '3 off 6.5', '3 on 0', '7 off 2.5', '7 on 0.5']);
  });

  it('stops a note that is deleted or moved while it sounds', () => {
    const log: string[] = [];
    const engine = { startHeld: (_k: string, offset: number) => ({ stop: () => log.push(`stop ${offset}`), level: () => {} }) } as unknown as AudioEngine;
    const player = new LanePlayer(engine, 'live');
    const before = withPiano(roll(note(0, 8, 0), note(0, 8, 5)));
    const after = withPiano(roll(note(0, 8, 5)));
    for (const [pattern, step] of [[before, 0], [after, 1]] as const) player.sync((line) => lineChanges(pattern, line, step), (at) => step + at, heldLines(pattern));
    expect(log).toEqual(['stop 0']);
  });

  it('counts as sound, and can be soloed', () => {
    const cue = { ...withPiano(roll(note(0, 4, 0))), lanes: [{ kind: 'pad' as const, pitch: 0, muted: false, notes: [note(0, 4, 0)] }] };
    expect(hasSound(withPiano(roll(note(0, 4, 0))))).toBe(true);
    expect(hasSound(withPiano({ ...roll(note(0, 4, 0)), muted: true }))).toBe(false);
    const layers = { live: cue, cue, soloRow: null, soloPiano: true };
    expect(heldLines(cue).filter((line) => cueLineChanges(layers, line, 1)[0].note)).toEqual([100]);
  });

  it('stretches one note of a chord and leaves the rest', () => {
    const next = withLine(roll(note(0, 4, 0), note(0, 4, 4)), 4, (line) => stretchEnd(line, 0, 9.25, 16));
    expect(next.notes).toEqual([note(0, 4, 0), note(0, 9.25, 4)]);
  });

  it('moves a note anywhere, but never onto another', () => {
    const piano = roll(note(0, 4, 0), note(2, 4, 3));
    expect(movePianoNote(piano, { start: 0, offset: 0 }, 5.5, 7, 16)[1]).toEqual({ start: 5.5, offset: 7 });
    // The other note is in the way there, so it keeps its pitch.
    const [kept, id] = movePianoNote(piano, { start: 0, offset: 0 }, 1, 3, 16);
    expect(id).toEqual({ start: 1, offset: 0 });
    expect(kept.notes).toHaveLength(2);
    expect(movePianoNote(piano, { start: 0, offset: 0 }, 99, 99, 16)[1]).toEqual({ start: 12, offset: PIANO_RANGE });
  });

  it('shows only notes in the key', () => {
    const feel = { key: 9, scale: 'minor' as const };
    const rows = pianoRows(feel, 'piano');
    expect(rows.length).toBeLessThan(45);
    expect(rows.every((offset) => inKey(feel, 'piano', offset) === offset)).toBe(true);
    expect(pianoRows({ key: 9, scale: 'free' }, 'piano')).toHaveLength(73);
    // A note drawn before the scale was set sits on the row it is heard on.
    const off = Array.from({ length: 12 }, (_, i) => i).find((offset) => inKey(feel, 'piano', offset) !== offset)!;
    expect(rows[rowOf(rows, feel, 'piano', off)]).toBe(inKey(feel, 'piano', off));
  });

  it('keeps the tune when the sound changes', () => {
    const piano = roll(note(0, 2, 0), note(0, 2, 24), note(4, 2, -24));
    const next = changePianoSound(piano, 'bass');
    const names = (p: Piano) => p.notes.map((n) => (((getInstrument(p.kind).baseMidi! + n.offset) % 12) + 12) % 12).sort();
    expect(names(next)).toEqual(names(piano));
    expect(next.notes.every((n) => Math.abs(n.offset) <= PIANO_RANGE)).toBe(true);
  });

  it('writes what you play, chords and across the end of the loop', () => {
    let piano = recordPiano(emptyPiano(), 1.3, 2, 0, 16);
    piano = recordPiano(piano, 1.35, 2, 4, 16);
    expect(piano.notes.map((n) => n.offset)).toEqual([0, 4]);
    piano = recordPiano(piano, 30, 4, 7, 16);
    expect(piano.notes.filter((n) => n.offset === 7)).toEqual([{ ...note(0, 2, 7), tied: true }, note(14, 2, 7)]);
    // Playing over a note replaces the part you covered.
    piano = recordPiano(roll(note(0, 8, 0)), 4, 2, 0, 16);
    expect(piano.notes).toEqual([note(0, 4, 0), note(4, 2, 0)]);
  });

  it('repairs damaged saves', () => {
    expect(coercePiano(undefined, 16)).toEqual(emptyPiano());
    const piano = coercePiano({ kind: 'nope', notes: [null, { start: 2, length: 99, offset: 99 }, { start: 3, length: 1, offset: 24 }, { start: 'x' }] }, 16);
    expect(piano).toEqual({ ...emptyPiano(), notes: [note(3, 1, 24), note(2, 14, 36)].sort((a, b) => a.start - b.start) });
  });

  it('shuffles into chords and a tune in the key', () => {
    for (const scale of ['minor', 'majorPent', 'free'] as const) {
      for (let i = 0; i < 20; i++) {
        const feel = { key: 4, scale };
        const piano = shufflePiano({ ...emptyPiano('bells'), level: 60 }, 1 + (i % 2), feel);
        expect(piano.level).toBe(60);
        expect(piano.notes.length).toBeGreaterThan(6);
        expect(piano.notes.every((n) => inKey(feel, 'bells', n.offset) === n.offset && Math.abs(n.offset) <= PIANO_RANGE)).toBe(true);
        expect(piano.notes.filter((n) => n.start === 0).length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('never sends a recording in a link', async () => {
    addRecording('rec1', Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((i * 2 * Math.PI * 220) / 48000)), 48000);
    const shared = withStandIns(withPiano({ ...roll(note(0, 4, 24)), kind: 'rec1' }));
    expect(shared.piano.kind).toBe('breath');
    expect(shared.piano.notes).toHaveLength(1);
    await deleteRecording('rec1');
  });
});
