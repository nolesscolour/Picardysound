import type { ScaleId } from '../audio/harmony';
import { addNote, homePitch, levelNote, markNote, tuneNote, type Lane } from '../lib/lanes';
import { LEVEL_REST, withLevel } from '../lib/level';
import { emptyPiano, withLine, type Piano } from '../lib/piano';
import { patternFromSteps, type PatternSnapshot } from '../lib/state';
import { GENRES, STEPS, getInstrument, type GenreId, type InstrumentKind } from './instruments';

/** `x` is a hit. One bar that repeats, or two bars. */
type Row = [kind: InstrumentKind, hits: string, level?: number];
/** Step, length, then the note names. More than one name is a chord. A `~` in front slides into it. */
type Note = [start: number, length: number, names: string];
type Part = { kind: InstrumentKind; level?: number; notes: Note[] };

interface Style {
  bpm: number;
  swing: number;
  /** 0 is C. */
  key: number;
  scale: ScaleId;
  beat: Row[];
  layers: Part[];
  /** A tune for the piano page. */
  tune: Part;
}

const NAMES: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midiOf = (name: string) => NAMES[name.slice(0, -1)] + 12 * (Number(name.slice(-1)) + 1);
/** The same rhythm on another chord, a bar later or wherever it starts. */
const strum = (from: number, names: string, hits: [number, number][]): Note[] => hits.map(([start, length]) => [from + start, length, names]);
const line = (from: number, notes: Note[]): Note[] => notes.map(([start, length, names]) => [from + start, length, names]);

const STABS: [number, number][] = [[0, 2], [3, 2], [6, 3], [11, 2], [14, 1.5]];
const TRESILLO: [number, number][] = [[0, 2], [3, 2], [6, 1.5]];

/** Whole loops to start from. Every note is in the loop's own scale. */
export const STYLES: Record<GenreId, Style> = {
  house: {
    bpm: 124, swing: 54, key: 9, scale: 'minor',
    beat: [
      ['kick', 'x...x...x...x...'], ['clapBig', '....x.......x...'], ['ohat', '..x...x...x...x.'], ['hatTight', 'x.xxx.xxx.xxx.xx', 70],
      ['conga', '...x..x....x..x.', 75], ['rim', '.......x..x.....', 80], ['vox', '......x.......................x.', 70], ['tamb', '', 80], ['organ', ''], ['crash', 'x...............................', 50],
    ],
    layers: [
      { kind: 'housepiano', level: 95, notes: [...strum(0, 'A3 C4 E4 G4', STABS), ...strum(16, 'F3 A3 C4 E4', STABS)] },
      { kind: 'pluckbass', notes: [...strum(0, 'A1', [[2, 1.5], [6, 1.5], [10, 1.5], [14, 1.5]]), ...strum(16, 'F1', [[2, 1.5], [6, 1.5], [10, 1.5]]), [30, 1.5, 'G1']] },
    ],
    tune: { kind: 'organ', level: 60, notes: [[8, 2, 'E5'], [11, 1.5, 'D5'], [14, 2, 'C5'], [24, 2, 'C5'], [27, 1.5, 'D5'], [30, 2, 'E5']] },
  },
  deep: {
    bpm: 121, swing: 57, key: 2, scale: 'dorian',
    beat: [
      ['kickDeep', 'x...x...x...x...'], ['snap', '....x.......x...'], ['hatTight', '..x...x...x...x.'], ['shaker', 'xxxxxxxxxxxxxxxx', 60],
      ['ride', '..x...x...x...x.', 60], ['conga', '......x..x....x.', 70], ['clave', '...x............', 55], ['vinyl', 'x.......', 60], ['stab', '', 80], ['vox', '..............x.................', 60],
    ],
    layers: [
      { kind: 'epiano', notes: [...strum(0, 'F3 A3 C4 E4', [[0, 3], [6, 2], [10, 5]]), ...strum(16, 'F3 A3 B3 E4', [[0, 3], [6, 2], [10, 5]])] },
      { kind: 'organbass', notes: [...line(0, [[0, 1.5, 'D2'], [3, 1, 'D2'], [6, 1.5, 'A1'], [10, 1.5, 'C2'], [14, 1.5, 'D2']]), ...line(16, [[0, 1.5, 'G1'], [3, 1, 'G1'], [6, 1.5, 'D2'], [10, 1.5, 'F1'], [14, 1.5, 'G1']])] },
      { kind: 'dreampad', level: 60, notes: [[0, 16, 'D3 A3'], [16, 16, 'G3 D4']] },
    ],
    tune: { kind: 'pluck', level: 65, notes: [[3, 1.5, 'A4'], [6, 1.5, 'C5'], [11, 2, 'E5'], [19, 1.5, 'D5'], [22, 1.5, 'B4'], [27, 2, 'A4']] },
  },
  afro: {
    bpm: 120, swing: 52, key: 4, scale: 'minor',
    beat: [
      ['kickDeep', 'x...x...x...x...'], ['clave', 'x..x..x...x.x...', 65], ['conga', '..x..x.x..x..x.x', 85], ['djembe', 'x.....x..x......', 80],
      ['shaker', 'xxxxxxxxxxxxxxxx', 70], ['rim', '....x.......x..x', 80], ['bongo', '.x....x....x..x.', 65], ['ohat', '..x...x...x...x.', 55], ['cowbell', '', 60], ['flute', '', 70],
    ],
    layers: [
      { kind: 'logdrum', notes: [...line(0, [[3, 1.5, 'E2'], [6, 1.5, 'E2'], [10, 1, 'G2'], [12, 2.5, 'D2'], [15, 1, 'E2']]), ...line(16, [[2, 1.5, 'B1'], [6, 1.5, 'D2'], [10, 1.5, 'E2'], [14, 2, 'E2']])] },
      { kind: 'warmpad', level: 85, notes: [[0, 16, 'E3 G3 B3'], [16, 16, 'C3 E3 G3 B3']] },
    ],
    tune: { kind: 'marimba', level: 80, notes: [...line(0, [[0, 1, 'B4'], [3, 1, 'G4'], [6, 1, 'E4'], [10, 1, 'D4'], [12, 1, 'E4']]), ...line(16, [[0, 1, 'B4'], [3, 1, 'G4'], [6, 1, 'E4'], [9, 1, 'G4'], [12, 2, 'A4']])] },
  },
  techno: {
    bpm: 136, swing: 50, key: 2, scale: 'minor',
    beat: [
      ['kickTechno', 'x...x...x...x...'], ['clapBig', '....x.......x...', 70], ['ohat', '..x...x...x...x.', 85], ['hatTight', 'xxxxxxxxxxxxxxxx', 55],
      ['ride', '..x...x...x...x.', 60], ['tom', '...x..x....x....', 70], ['rim', '.......x......x.', 80], ['acid', '', 80], ['riser', '................x...............', 40], ['crash', 'x...............................', 45],
    ],
    layers: [
      { kind: 'reese', level: 85, notes: [0, 4, 8, 12, 16, 20, 24, 28].flatMap((beat): Note[] => strum(beat, beat === 28 ? 'F1' : 'D1', [[1, 0.75], [2, 0.75], [3, 0.75]])) },
      { kind: 'drone', level: 70, notes: [[0, 32, 'D2 A2']] },
    ],
    tune: { kind: 'pluck', level: 75, notes: [0, 16].flatMap((bar) => line(bar, [[0, 1, 'D4'], [3, 1, 'F4'], [6, 1, 'A4'], [9, 1, 'D4'], [12, 1, bar ? 'A#4' : 'C5'], [14, 1, 'A4']])) },
  },
  hiphop: {
    bpm: 140, swing: 50, key: 0, scale: 'minor',
    beat: [
      ['kickBoom', 'x.....x...x.....x.....x.........'], ['snareTrap', '........x.......'], ['hatTight', 'x.x.x.x.x.xxx.x.x.x.xxx.x.x.x.xx', 80], ['ohat', '..............x.................', 70],
      ['snap', '........x.......', 60], ['rim', '...........................x..x.', 70], ['cowbell', '', 60], ['clapBig', '........................x.......', 60], ['vinyl', 'x.......', 60], ['crash', 'x...............................', 45],
    ],
    layers: [
      { kind: 'bass808', notes: [[0, 5.5, 'C1'], [6, 4, 'C1'], [10, 6, '~D#1'], [16, 6, 'G#1'], [22, 4, 'G#1'], [26, 3, '~A#1'], [29, 3, '~C2']] },
      { kind: 'dreampad', level: 75, notes: [[0, 16, 'C4 D#4 G4'], [16, 16, 'G#3 C4 D#4']] },
    ],
    tune: { kind: 'bells', level: 85, notes: [[0, 3, 'G5'], [3, 3, 'D#5'], [6, 4, 'C5'], [10, 2, 'D5'], [12, 4, 'D#5'], [16, 3, 'G#5'], [19, 3, 'G5'], [22, 6, 'D#5'], [28, 4, 'D5']] },
  },
  rnb: {
    bpm: 86, swing: 60, key: 5, scale: 'major',
    beat: [
      ['kickPunch', 'x......x..x.....'], ['snare', '....x.......x...'], ['snap', '....x.......x...', 80], ['hatTight', 'x.x.x.xxx.x.x.xx', 75],
      ['rim', '..........x....x', 60], ['shaker', '..x...x...x...x.', 60], ['tamb', '', 60], ['vinyl', 'x.......', 70], ['vox', '..............x.................', 60], ['harp', '', 80],
    ],
    layers: [
      { kind: 'epiano', notes: [[0, 7, 'A#3 D4 F4 A4'], [8, 7, 'A3 C4 E4 G4'], [16, 7, 'G3 A#3 D4 F4'], [24, 7, 'A#3 C4 E4 G4']] },
      { kind: 'sub', notes: [[0, 6, 'A#1'], [7, 1, 'A#1'], [8, 6, 'A1'], [16, 6, 'G1'], [23, 1, 'G1'], [24, 6, 'C2'], [30, 2, '~A#1']] },
    ],
    tune: { kind: 'whistle', level: 75, notes: [[2, 2, 'F5'], [4, 3, 'A5'], [10, 2, 'G5'], [12, 4, '~E5'], [18, 2, 'D5'], [20, 3, 'F5'], [26, 2, 'E5'], [28, 4, '~C5']] },
  },
  pop: {
    bpm: 112, swing: 50, key: 7, scale: 'major',
    beat: [
      ['kickPunch', 'x.....x.x.......'], ['snare', '....x.......x...'], ['clapBig', '....x.......x...', 80], ['hat', 'x.x.x.x.x.x.x.x.'],
      ['tamb', '..x...x...x...x.', 80], ['shaker', '', 70], ['tom', '............................x.xx', 70], ['crash', 'x...............................', 55], ['snap', ''], ['musicbox', '', 80],
    ],
    layers: [
      { kind: 'housepiano', level: 95, notes: [[0, 7, 'G3 B3 D4'], [8, 7, 'F#3 A3 D4'], [16, 7, 'E3 G3 B3'], [24, 7, 'E3 G3 C4']] },
      { kind: 'strings', level: 70, notes: [[0, 8, 'D4 G4'], [8, 8, 'D4 F#4'], [16, 8, 'B3 G4'], [24, 8, 'C4 G4']] },
      { kind: 'pluckbass', notes: ['G1', 'D2', 'E1', 'C2'].flatMap((name, part) => strum(part * 8, name, [[0, 1.5], [2, 1.5], [4, 1.5], [6, 1.5]])) },
    ],
    tune: { kind: 'supersaw', level: 60, notes: [[0, 3, 'D5'], [3, 3, 'B4'], [6, 2, 'A4'], [8, 3, 'A4'], [11, 3, 'F#4'], [14, 2, 'A4'], [16, 3, 'B4'], [19, 3, 'G4'], [22, 2, 'B4'], [24, 6, 'C5'], [30, 2, 'B4']] },
  },
  dream: {
    bpm: 92, swing: 50, key: 2, scale: 'major',
    beat: [
      ['kickPunch', 'x.......x.x.....', 90], ['snare', '....x.......x...', 90], ['hat', 'x.x.x.x.x.x.x.x.', 80], ['tamb', '....x.......x...', 60],
      ['crash', 'x...............................', 50], ['shaker', '', 60], ['tom', '............................x.x.', 60], ['rain', 'x.......', 60], ['musicbox', '', 80], ['kalimba', ''],
    ],
    layers: [
      { kind: 'shimmer', level: 95, notes: [[0, 16, 'D4 A4 C#5 F#5'], [16, 16, 'G3 B3 D4 F#4']] },
      { kind: 'guitar', notes: [...['D4', 'F#4', 'A4', 'C#5', 'A4', 'F#4', 'A4', 'F#4'], ...['G3', 'B3', 'D4', 'F#4', 'D4', 'B3', 'D4', 'B3']].map((name, i): Note => [i * 2, 2, name]) },
      { kind: 'bass', notes: [[0, 7, 'D2'], [8, 7, 'D2'], [16, 7, 'G1'], [24, 7, 'G1']] },
    ],
    tune: { kind: 'musicbox', level: 75, notes: [[4, 4, 'F#5'], [12, 4, 'E5'], [20, 4, 'D5'], [28, 4, 'E5']] },
  },
  tropical: {
    bpm: 104, swing: 52, key: 0, scale: 'major',
    beat: [
      ['kickDeep', 'x...x...x...x...'], ['snap', '....x.......x...'], ['shaker', 'x.xxx.xxx.xxx.xx', 70], ['conga', '...x..x....x..xx', 80],
      ['bongo', '......x.......x.', 60], ['tamb', '..x...x...x...x.', 60], ['clave', '', 60], ['vox', '......x.......x.', 60], ['steel', ''], ['crash', 'x...............................', 40],
    ],
    layers: [
      { kind: 'marimba', level: 110, notes: [...strum(0, 'F3 A3 C4', TRESILLO), ...strum(8, 'G3 B3 D4', TRESILLO), ...strum(16, 'A3 C4 E4', TRESILLO), ...strum(24, 'G3 C4 E4', TRESILLO)] },
      { kind: 'pluckbass', notes: ['F1', 'G1', 'A1', 'C2'].flatMap((name, part) => strum(part * 8, name, TRESILLO)) },
      { kind: 'nylon', level: 70, notes: [[0, 8, 'C4 F4 A4'], [8, 8, 'D4 G4 B4'], [16, 8, 'E4 A4 C5'], [24, 8, 'E4 G4 C5']] },
    ],
    tune: { kind: 'steel', level: 85, notes: [[0, 2, 'A4'], [3, 2, 'C5'], [6, 2, 'A4'], [8, 3, 'B4'], [11, 3, 'G4'], [16, 2, 'C5'], [19, 2, 'E5'], [22, 2, 'D5'], [24, 5, 'C5'], [30, 2, 'G4']] },
  },
};

/** Bars a starter lasts. Two is enough to go somewhere. */
const BARS = 2;

const names = (text: string) => text.replace('~', '').split(' ').map(midiOf);

function layerFrom({ kind, level = LEVEL_REST, notes }: Part, key: number): Lane {
  const pitch = homePitch(kind, key);
  const base = (getInstrument(kind).baseMidi ?? 60) + pitch;
  const lane = notes.reduce<Lane>((current, [start, length, text]) => {
    const [root, ...rest] = names(text);
    const added = tuneNote(addNote(current, start, length, BARS * STEPS), start, root - base);
    return markNote(added, start, { ...(rest.length > 0 ? { chord: rest.map((midi) => midi - root) } : {}), ...(text.startsWith('~') ? { glide: true } : {}) });
  }, { kind, pitch, muted: false, notes: [] });
  return withLevel(lane, level);
}

function tuneFrom({ kind, level = LEVEL_REST, notes }: Part): Piano {
  const base = getInstrument(kind).baseMidi ?? 60;
  const piano = notes.reduce<Piano>(
    (current, [start, length, text]) =>
      names(text).reduce((all, midi) => withLine(all, midi - base, (one) => markNote(levelNote(addNote(one, start, length, BARS * STEPS), start, LEVEL_REST), start, text.startsWith('~') ? { glide: true } : {})), current),
    emptyPiano(kind),
  );
  return withLevel(piano, level);
}

/** A whole loop in one press: beat, layers, tune, tempo and scale. */
export function styleLoop(id: GenreId): PatternSnapshot {
  const { bpm, swing, key, scale, beat, layers, tune } = STYLES[id];
  const hits = beat.map(([, text]) =>
    text === '' ? [] : Array.from({ length: BARS * STEPS }, (_, step) => step).filter((step) => text[step % text.length] === 'x'),
  );
  return patternFromSteps(hits, bpm, {
    bars: BARS,
    instruments: beat.map(([kind]) => kind),
    rowLevel: beat.map(([, , level]) => level ?? LEVEL_REST),
    feel: { swing, key, scale, chord: 'match' },
    lanes: layers.map((part) => layerFrom(part, key)),
    piano: tuneFrom(tune),
  });
}

export const styleName = (id: GenreId): string => GENRES.find((genre) => genre.id === id)!.label;
