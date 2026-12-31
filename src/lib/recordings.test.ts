import { afterEach, describe, expect, it } from 'vitest';
import { detectNote, findSound, peakOf, PLAIN, renderShape, toneFrequency } from '../audio/sampleMaths';
import { REC_KINDS, getInstrument } from '../data/instruments';
import { noteKeys, offsetForMidi, recordHeld } from './keys';
import { addRecording, deleteRecording, editRecording, freeSlot, getRecording, padsWithStandIns, withStandIns } from './recordings';
import { createDefaultPattern, decodeShare, encodeShare, type PatternSnapshot } from './state';

const RATE = 44100;

/** Silence, then a voice-like tone, then silence. */
function take(midi: number, before = 0.4, length = 1, after = 0.4): Float32Array {
  const hz = 440 * 2 ** ((midi - 69) / 12);
  const data = new Float32Array(Math.round((before + length + after) * RATE));
  for (let i = 0; i < length * RATE; i++) {
    const t = i / RATE;
    data[Math.round(before * RATE) + i] =
      0.3 * (Math.sin(2 * Math.PI * hz * t) + 0.6 * Math.sin(4 * Math.PI * hz * t) + 0.4 * Math.sin(6 * Math.PI * hz * t));
  }
  return data;
}

function noise(seconds: number): Float32Array {
  let seed = 7;
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  });
}

const withLane = (kind: PatternSnapshot['rowInstruments'][number]): PatternSnapshot => ({
  ...createDefaultPattern(),
  lanes: [{ kind, pitch: 0, muted: false, notes: [] }],
});

afterEach(async () => {
  for (const kind of REC_KINDS) await deleteRecording(kind);
});

describe('reading a take', () => {
  it('cuts the silence off both ends', () => {
    const { start, end } = findSound(take(60, 0.5, 1, 0.5), RATE);
    expect(start * 2).toBeGreaterThan(0.45);
    expect(start * 2).toBeLessThanOrEqual(0.5);
    expect(end * 2).toBeGreaterThanOrEqual(1.5);
    expect(end * 2).toBeLessThan(1.65);
  });

  it('keeps all of a take that never goes quiet', () => {
    const { start, end } = findSound(take(60, 0, 1, 0), RATE);
    expect(start).toBe(0);
    expect(end).toBe(1);
  });

  it.each([40, 48, 57, 64, 72])('finds note %i, not its octave', (midi) => {
    expect(detectNote(take(midi, 0, 0.8, 0), RATE)?.note).toBe(midi);
  });

  it('measures how far out of tune it is', () => {
    const found = detectNote(take(60.3, 0, 0.8, 0), RATE);
    expect(found?.note).toBe(60);
    expect(Math.abs(found!.cents - 30)).toBeLessThanOrEqual(3);
  });

  it('calls noise a hit, not a note', () => {
    expect(detectNote(noise(0.5), RATE)).toBeNull();
    expect(detectNote(new Float32Array(RATE), RATE)).toBeNull();
  });
});

describe('shaping a take', () => {
  const whole = { ...PLAIN, start: 0, end: 1 };

  it('never clips and never touches the recording', () => {
    const source = take(57, 0, 1, 0);
    const copy = source.slice();
    for (const grit of [0, 50, 100]) {
      const { hit, held } = renderShape(source, RATE, { ...whole, grit, reverse: true });
      expect(peakOf(hit)).toBeLessThanOrEqual(1);
      expect(peakOf(held!.data)).toBeLessThanOrEqual(1.35);
    }
    expect(source).toEqual(copy);
  });

  it('loops the middle without a jump', () => {
    const { held } = renderShape(take(57, 0, 1, 0), RATE, whole);
    const { data, loopStart, loopEnd } = held!;
    const before = data[Math.round(loopEnd * RATE) - 1];
    const after = data[Math.round(loopStart * RATE)];
    expect(Math.abs(after - before)).toBeLessThan(0.12);
  });

  it('plays a very short hit without looping it', () => {
    expect(renderShape(take(57, 0, 0.08, 0), RATE, whole).held).toBeNull();
  });

  it('survives an empty or silent take', () => {
    expect(renderShape(new Float32Array(0), RATE, whole).hit.length).toBe(0);
    expect(renderShape(new Float32Array(RATE), RATE, whole).hit.every(Number.isFinite)).toBe(true);
  });

  it('leaves the tone alone at the top', () => {
    expect(toneFrequency(100)).toBeNull();
    expect(toneFrequency(0)).toBeCloseTo(220);
  });
});

describe('recordings as sounds', () => {
  it('takes the next free slot and learns its note', () => {
    expect(freeSlot()).toBe('rec1');
    addRecording('rec1', take(57), RATE);
    expect(freeSlot()).toBe('rec2');
    expect(getInstrument('rec1')).toMatchObject({ pitched: true, baseMidi: 57 });
    editRecording('rec1', { note: null, name: 'Door' });
    expect(getInstrument('rec1')).toMatchObject({ pitched: false, name: 'Door' });
  });

  it('keeps the name when recorded again', () => {
    addRecording('rec1', take(57), RATE);
    editRecording('rec1', { name: 'Hum' });
    addRecording('rec1', take(60), RATE);
    expect(getRecording('rec1')).toMatchObject({ name: 'Hum', note: 60 });
  });

  it('never leaves a recording in a share link', () => {
    addRecording('rec1', take(57), RATE);
    const base = withLane('rec1');
    const pattern = { ...base, rowInstruments: base.rowInstruments.map((kind, row) => (row === 2 ? ('rec1' as const) : kind)) };
    const shared = withStandIns(pattern);
    expect([...shared.rowInstruments, ...shared.lanes.map((lane) => lane.kind)].some((kind) => kind.startsWith('rec'))).toBe(false);
    expect(decodeShare(encodeShare(shared))).not.toBeNull();
    // Same note name as before, so the tune still fits.
    const stand = getInstrument(shared.lanes[0].kind);
    expect((stand.baseMidi! + shared.lanes[0].pitch - 57) % 12).toBe(0);
  });

  it('swaps only the deleted one on pads', () => {
    const pads = padsWithStandIns([{ kind: 'rec1', offset: 0 }, { kind: 'rec2', offset: 3 }], 'rec1');
    expect(pads[0].kind.startsWith('rec')).toBe(false);
    expect(pads[1]).toEqual({ kind: 'rec2', offset: 3 });
  });
});

describe('keys', () => {
  it('offers only notes in the scale', () => {
    const feel = { ...createDefaultPattern(), key: 0, scale: 'minor' as const };
    const keys = noteKeys(feel, 'piano', false, 0);
    expect(keys).toHaveLength(8);
    expect(keys[0].isHome && keys[7].isHome).toBe(true);
    expect(noteKeys(feel, 'piano', true, 0)).toHaveLength(15);
  });

  it('folds any MIDI note into reach on the same note name', () => {
    const base = getInstrument('piano').baseMidi!;
    for (const midi of [0, 21, 60, 108, 127]) {
      const offset = offsetForMidi('piano', 0, midi);
      expect((((base + offset - midi) % 12) + 12) % 12).toBe(0);
    }
  });

  it('writes a chord as one block and wraps at the end of the loop', () => {
    let pattern = withLane('piano');
    pattern = recordHeld(pattern, 0, 4, 4, 0);
    pattern = recordHeld(pattern, 0, 4, 4, 4);
    expect(pattern.lanes.map((lane) => lane.notes)).toEqual([[{ start: 4, length: 4, offset: 0, chord: [4] }]]);
    const wrapped = recordHeld(withLane('piano'), 0, 30, 4, 0);
    expect(wrapped.lanes[0].notes.map(({ start, length }) => [start, length])).toEqual(expect.arrayContaining([[14, 2], [0, 2]]));
  });

  it('keeps your timing, and hears a smooth melody as one line', () => {
    let pattern = recordHeld(withLane('piano'), 0, 1.3, 2.9, 0);
    pattern = recordHeld(pattern, 0, 4.1, 2, 4);
    expect(pattern.lanes).toHaveLength(1);
    const [first, second] = pattern.lanes[0].notes;
    expect(first.start).toBeCloseTo(1.3, 1);
    expect(first.start + first.length).toBe(second.start);
    expect(second.start).toBeCloseTo(4.1, 1);
  });

  it('lengthens a note played twice instead of stacking it', () => {
    const pattern = recordHeld(recordHeld(withLane('piano'), 0, 2, 3, 0), 0, 4, 4, 0);
    expect(pattern.lanes).toHaveLength(1);
    expect(pattern.lanes[0].notes).toEqual([{ start: 2, length: 6, offset: 0 }]);
  });
});
