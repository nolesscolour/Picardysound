import { describe, expect, it } from 'vitest';
import { clamp, formatHz, formatSigned, midiToFreq, midiToName } from './theory';
import {
  CATEGORY_LABELS,
  DEFAULT_ROW_INSTRUMENTS,
  INSTRUMENTS,
  ROWS,
  cutoffFor,
  describeOffset,
  frequencyFor,
  getInstrument,
  instrumentsInCategory,
  isInstrumentKind,
  noteFor,
  offsetUnit,
} from '../data/instruments';

describe('pitch helpers', () => {
  it('names MIDI notes with sharps', () => {
    expect(midiToName(69)).toBe('A4');
    expect(midiToName(60)).toBe('C4');
    expect(midiToName(36)).toBe('C2');
    expect(midiToName(61)).toBe('C#4');
    expect(midiToName(70)).toBe('A#4');
    expect(midiToName(43)).toBe('G2');
  });

  it('converts MIDI to frequency around A4 = 440 Hz', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 5);
    expect(midiToFreq(81)).toBeCloseTo(880, 5);
    expect(midiToFreq(57)).toBeCloseTo(220, 5);
  });

  it('formats Hz compactly', () => {
    expect(formatHz(440)).toBe('440 Hz');
    expect(formatHz(293.66)).toBe('294 Hz');
    expect(formatHz(1000)).toBe('1.0 kHz');
    expect(formatHz(1500)).toBe('1.5 kHz');
    expect(formatHz(5800)).toBe('5.8 kHz');
    expect(formatHz(10000)).toBe('10 kHz');
  });

  it('formats signed offsets', () => {
    expect(formatSigned(0)).toBe('0');
    expect(formatSigned(2)).toBe('+2');
    expect(formatSigned(-5)).toBe('-5');
  });

  it('clamps out-of-range values', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-2, 0, 10)).toBe(0);
    expect(clamp(42, 0, 10)).toBe(10);
  });
});

describe('instrument library', () => {
  const kalimba = getInstrument('kalimba');
  const piano = getInstrument('piano');
  const rain = getInstrument('rain');
  const shaker = getInstrument('shaker');
  const kick = getInstrument('kick');

  it('ships unique house, synth and texture voices', () => {
    expect(INSTRUMENTS).toHaveLength(18);
    expect(new Set(INSTRUMENTS.map((inst) => inst.id)).size).toBe(18);
    expect(new Set(INSTRUMENTS.map((inst) => inst.short)).size).toBe(18);
    expect(INSTRUMENTS.filter((inst) => inst.category === 'house')).toHaveLength(7);
    expect(Object.keys(CATEGORY_LABELS)).toEqual(['yours', 'house', 'synth', 'texture']);
    expect(instrumentsInCategory('house').map((inst) => inst.id)).toEqual([
      'kick',
      'clap',
      'hat',
      'ohat',
      'acid',
      'organ',
      'stab',
    ]);
    expect(isInstrumentKind('acid')).toBe(true);
    expect(isInstrumentKind('kazoo')).toBe(false);
    expect(isInstrumentKind(null)).toBe(false);
    expect(INSTRUMENTS.every((inst) => /^#[0-9a-f]{6}$/i.test(inst.color))).toBe(true);
  });

  it('keeps ten default rows mapped to valid library voices', () => {
    expect(ROWS).toBe(10);
    expect(DEFAULT_ROW_INSTRUMENTS).toHaveLength(ROWS);
    expect(DEFAULT_ROW_INSTRUMENTS.every(isInstrumentKind)).toBe(true);
    expect(DEFAULT_ROW_INSTRUMENTS.slice(0, 3)).toEqual(['kick', 'clap', 'hat']);
  });

  it('transposes pitched notes and doubles frequency an octave up', () => {
    expect(noteFor(kalimba, 0)).toBe('A4');
    expect(noteFor(piano, 2)).toBe('E4');
    expect(noteFor(piano, -1)).toBe('C#4');
    expect(noteFor(kick, 0)).toBe('C2');
    expect(frequencyFor(piano, 12)).toBeCloseTo(frequencyFor(piano, 0) * 2, 5);
    expect(describeOffset(kalimba, 0)).toEqual({ big: 'A4', caption: '440 Hz' });
    expect(describeOffset(piano, 2)).toEqual({ big: 'E4', caption: '330 Hz' });
  });

  it('describes noise and percussion by how far they are tuned, not by note', () => {
    expect(noteFor(rain, 0)).toBe('0');
    expect(noteFor(shaker, -3)).toBe('-3');
    expect(noteFor(getInstrument('clap'), 0)).toBe('0');
    expect(noteFor(getInstrument('clap'), 5)).toBe('+5');
    expect(cutoffFor(rain, 12)).toBeCloseTo(3000, 5);
    expect(cutoffFor(rain, -12)).toBeCloseTo(750, 5);
    expect(describeOffset(rain, 0)).toEqual({ big: '1.5 kHz', caption: 'filter cutoff' });
    expect(describeOffset(shaker, 0).caption).toBe('filter cutoff');
  });

  it('labels offsets by unit type', () => {
    expect(offsetUnit(piano, 2)).toBe('+2 st');
    expect(offsetUnit(piano, -3)).toBe('-3 st');
    expect(offsetUnit(rain, 1)).toBe('+1 tone');
    expect(offsetUnit(shaker, 0)).toBe('0 tone');
  });
});
