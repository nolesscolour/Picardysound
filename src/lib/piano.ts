import { snapToScale, stepInScale, type ScaleId } from '../audio/harmony';
import { clamp } from '../audio/theory';
import { STEPS, getInstrument, isInstrumentKind, type InstrumentKind } from '../data/instruments';
import { splitBend, type BendPoint } from './bend';
import { SHORTEST, addNote, bendNote, coerceMarks, coerceSpan, homePitch, levelNote, markNote, marksOf, moveNote, resizeLane, spanOf, toFine, type HeldNote, type Lane } from './lanes';
import { coerceLevel, levelOf, withLevel } from './level';

/** Three octaves either side of a sound's own note. */
export const PIANO_RANGE = 36;

/**
 * The piano roll: one sound, any number of notes at once. A note's `offset` is the tuning of the
 * sound itself. Notes on the same pitch never overlap, so each pitch behaves like a one-line layer
 * and shares every rule layers have. A note is identified by where it starts and its pitch.
 */
export interface Piano {
  kind: InstrumentKind;
  muted: boolean;
  /** Percent. Missing means 100. */
  level?: number;
  /** Steps after which it starts again. Missing means it is as long as the loop. */
  span?: number;
  notes: HeldNote[];
}

export interface PianoNoteId {
  start: number;
  offset: number;
}

export type Feel = { key: number; scale: ScaleId };

export const emptyPiano = (kind: InstrumentKind = 'piano'): Piano => ({ kind, muted: false, notes: [] });

const isNote = (id: PianoNoteId) => (note: HeldNote) => note.start === id.start && note.offset === id.offset;
export const findNote = (piano: Piano, id: PianoNoteId | null): HeldNote | null => (id && piano.notes.find(isNote(id))) ?? null;

const sorted = (notes: HeldNote[]) => [...notes].sort((a, b) => a.start - b.start || a.offset - b.offset);

/** The notes on one pitch, as a layer. Its notes have no tuning of their own. */
export function lineOf(piano: Piano, offset: number): Lane {
  const { notes, ...sound } = piano;
  return { ...sound, pitch: offset, notes: notes.filter((note) => note.offset === offset).map((note) => ({ ...note, offset: 0 })) };
}

/** Change one pitch with any of the layer rules. Returns the same piano when nothing changed. */
export function withLine(piano: Piano, offset: number, change: (line: Lane) => Lane): Piano {
  const line = lineOf(piano, offset);
  const next = change(line);
  if (next === line) return piano;
  const others = piano.notes.filter((note) => note.offset !== offset);
  return { ...piano, notes: sorted([...others, ...next.notes.map((note) => ({ ...note, offset }))]) };
}

export function removePianoNote(piano: Piano, id: PianoNoteId): Piano {
  return { ...piano, notes: piano.notes.filter((note) => !isNote(id)(note)) };
}

/** Move a note anywhere. If another note is in the way it stays on its own pitch, and stops beside its neighbours there. */
export function movePianoNote(piano: Piano, id: PianoNoteId, start: number, offset: number, loop: number): [Piano, PianoNoteId] {
  const note = findNote(piano, id);
  if (!note) return [piano, id];
  const at = clamp(toFine(start), 0, loop - note.length);
  const pitch = clamp(offset, -PIANO_RANGE, PIANO_RANGE);
  const rest = removePianoNote(piano, id);
  const blocked = rest.notes.some((item) => item.offset === pitch && item.start < at + note.length && item.start + item.length > at);
  if (!blocked) {
    if (at === note.start && pitch === note.offset) return [piano, id];
    const next = { ...note, start: at, offset: pitch };
    return [{ ...rest, notes: sorted([...rest.notes, next]) }, { start: at, offset: pitch }];
  }
  let landed = id.start;
  const slid = withLine(piano, id.offset, (line) => {
    const [next, where] = moveNote(line, id.start, at, loop);
    landed = where;
    return next;
  });
  return [slid, { start: landed, offset: id.offset }];
}

/** Nearest note in the key. Drums and noises keep every step. */
export function inKey(feel: Feel, kind: InstrumentKind, offset: number): number {
  const inst = getInstrument(kind);
  if (!inst.pitched || inst.baseMidi === undefined || kind === 'kick') return offset;
  return snapToScale(inst.baseMidi + offset, feel.key, feel.scale) - inst.baseMidi;
}

/** Rows from the top down. With a scale set there are only right notes, so there are fewer and they are bigger. */
export function pianoRows(feel: Feel, kind: InstrumentKind): number[] {
  const rows: number[] = [];
  for (let offset = PIANO_RANGE; offset >= -PIANO_RANGE; offset--) if (inKey(feel, kind, offset) === offset) rows.push(offset);
  return rows;
}

/** The row a note is heard on. After a change of scale that may not be the one it was drawn on. */
export function rowOf(rows: number[], feel: Feel, kind: InstrumentKind, offset: number): number {
  const heard = inKey(feel, kind, offset);
  let best = 0;
  rows.forEach((row, index) => {
    if (Math.abs(row - heard) < Math.abs(rows[best] - heard)) best = index;
  });
  return best;
}

/** Retune every note by `shift`, an octave over if it would run off the end. */
export function shiftPiano(piano: Piano, kind: InstrumentKind, shift: number): Piano {
  let next: Piano = { ...piano, kind, notes: [] };
  for (const note of piano.notes) {
    let offset = note.offset + shift;
    if (offset > PIANO_RANGE) offset -= 12;
    if (offset < -PIANO_RANGE) offset += 12;
    next = place(next, note, offset);
  }
  return next;
}

const place = (piano: Piano, note: HeldNote, offset: number, loop = Infinity): Piano =>
  withLine(piano, offset, (line) => {
    const added = addNote(line, note.start, note.length, loop);
    if (added === line) return line;
    const { glide, tied, bend } = note;
    return levelNote(bendNote(markNote(added, note.start, { ...(glide ? { glide } : {}), ...(tied ? { tied } : {}) }), note.start, bend), note.start, levelOf(note));
  });

/** Sounds sit on different notes. The tune stays in the same key, in the new sound's own register. */
export function changePianoSound(piano: Piano, kind: InstrumentKind): Piano {
  if (piano.kind === kind) return piano;
  const [from, to] = [getInstrument(piano.kind), getInstrument(kind)];
  if (!from.pitched || !to.pitched || from.baseMidi === undefined || to.baseMidi === undefined) return { ...piano, kind };
  const gap = (((from.baseMidi - to.baseMidi) % 12) + 12) % 12;
  return shiftPiano(piano, kind, gap > 6 ? gap - 12 : gap);
}

export function resizePiano(piano: Piano, from: number, to: number): Piano {
  if (from === to) return piano;
  const { pitch: _pitch, ...next } = resizeLane({ ...piano, pitch: 0 }, from, to);
  return { ...next, notes: sorted(next.notes) };
}

export function pianoKey(piano: Piano): string {
  return `${piano.kind}${piano.muted ? 'm' : ''}s${piano.span ?? ''}v${levelOf(piano)}:${piano.notes.map((n) => `${n.start}+${n.length}@${n.offset}v${levelOf(n)}${marksOf(n)}`).join()}`;
}

export function coercePiano(raw: unknown, loop: number): Piano {
  const item = (raw && typeof raw === 'object' ? raw : {}) as Partial<Piano>;
  const span = coerceSpan(item.span, loop);
  const end = span ?? loop;
  let piano = withLevel<Piano>({ ...(span ? { span } : {}), ...emptyPiano(isInstrumentKind(item.kind) ? item.kind : undefined), muted: item.muted === true }, coerceLevel(item.level));
  const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  for (const note of Array.isArray(item.notes) ? (item.notes as (Partial<HeldNote> | null)[]) : []) {
    if (!note || !number(note.start) || !number(note.length) || !number(note.offset)) continue;
    const start = clamp(toFine(note.start), 0, end - SHORTEST) + 0;
    const length = clamp(toFine(note.length), SHORTEST, end);
    piano = place(piano, { start, length, offset: 0, level: coerceLevel(note.level), ...coerceMarks(note) }, clamp(Math.round(note.offset), -PIANO_RANGE, PIANO_RANGE) + 0, end);
  }
  return piano;
}

/** Write a note that was held on the keys. `start` counts on from the start of playback and wraps with the loop. */
export function recordPiano(piano: Piano, start: number, length: number, offset: number, whole: number, glide = false, bend?: BendPoint[]): Piano {
  const loop = spanOf(piano, whole);
  const from = Math.min(toFine(start % loop), loop - SHORTEST);
  const total = Math.max(SHORTEST, Math.min(toFine(length), loop));
  const first = Math.min(total, loop - from);
  // Playing over the same note again replaces what it covers.
  const [here, over] = splitBend(bend, first);
  const write = (current: Piano, at: number, span: number, tied = false) =>
    withLine(current, offset, (line) => {
      const clear = line.notes.filter((note) => note.start >= at + span || note.start + note.length <= at);
      const cut = line.notes
        .filter((note) => note.start < at && note.start + note.length > at && at - note.start >= SHORTEST)
        .map((note) => ({ ...note, length: at - note.start }));
      const added = addNote({ ...line, notes: sorted([...clear, ...cut]) }, at, span, loop);
      return bendNote(markNote(added, at, tied ? { tied: true } : glide ? { glide: true } : {}), at, tied ? over : total > first ? here : bend);
    });
  const written = write(piano, from, first);
  return total - first >= SHORTEST ? write(written, 0, total - first, true) : written;
}

/** Chord roots as scale notes above or below home. */
const PROGRESSIONS = [
  [0, -2, 2, -1],
  [0, 3, -2, -3],
  [0, -1, -2, -1],
];
/** Tunes for one bar: start, length and scale notes above the chord. */
const TUNES: [number, number, number][][] = [
  [[0, 3, 4], [3, 3, 2], [6, 4, 7], [10, 2, 4], [12, 4, 2]],
  [[0, 2, 7], [4, 2, 4], [6, 2, 2], [8, 5, 4], [14, 2, 2]],
  [[2, 2, 4], [4, 4, 7], [8, 2, 9], [10, 6, 7]],
];

/** Chords under a tune, all in your key. The sound stays. */
export function shufflePiano(current: Piano, bars: number, feel: Feel): Piano {
  const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
  const inst = getInstrument(current.kind);
  const base = inst.pitched ? (inst.baseMidi ?? 60) : 60;
  const home = base + homePitch(current.kind, feel.key);
  const roots = pick(PROGRESSIONS);
  const [tune, answer] = [pick(TUNES), pick(TUNES)];
  const { span: _span, ...sound } = current;
  let piano: Piano = { ...sound, notes: [] };
  const write = (degree: number, lower: number, start: number, length: number, level: number) => {
    let offset = inKey(feel, current.kind, stepInScale(home, feel.key, feel.scale, degree) - base - lower);
    while (offset > PIANO_RANGE) offset -= 12;
    while (offset < -PIANO_RANGE) offset += 12;
    piano = place(piano, { start, length, offset: 0, level }, offset, bars * STEPS);
  };
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * STEPS;
    // One bar gets two chords, so it still goes somewhere.
    const size = bars === 1 ? 8 : STEPS;
    for (let part = 0; part < STEPS / size; part++) {
      const root = roots[(bar + part) % 4];
      for (const up of [0, 2, 4]) write(root + up, 12, at + part * size, size, 70);
    }
    for (const [start, length, up] of bar % 2 === 0 ? tune : answer) write(roots[(bar + (bars === 1 ? Math.floor(start / 8) : 0)) % 4] + up, 0, at + start, length, 100);
  }
  return piano;
}
