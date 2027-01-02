import { stepInScale, type ScaleId } from '../audio/harmony';
import { PITCH_RANGE, STEPS, getInstrument, isInstrumentKind, type InstrumentKind } from '../data/instruments';
import { clamp } from '../audio/theory';
import { coerceLevel, levelOf, withLevel } from './level';
import { bendKey, coerceBend, scaleBend, type BendPoint } from './bend';
import { toFine } from './fine';

export { FINE, toFine } from './fine';

/** Held notes that play under the tiles. The interface calls these Layers. */
export const LANES = 16;

/** Shortest note, in steps. Any shorter and there is nothing to see or grab. */
export const SHORTEST = 1 / 4;

/** Furthest a note may sit from its layer's own pitch. Four octaves, enough for a full keyboard either side. */
export const NOTE_RANGE = 48;
/** Notes one block can hold besides its own. */
export const CHORD_MAX = 6;
/** Lengths a layer can repeat at. Each fits evenly into the longer ones, so layers never drift apart. */
export const SPANS = [4, 8, 16, 32, 64] as const;

export interface HeldNote {
  /** In steps, in multiples of `FINE`. It doesn't have to sit on the grid. */
  start: number;
  /** In steps. A note never runs past the end of the loop. */
  length: number;
  /** Added to the lane's own pitch. */
  offset: number;
  /** Percent, on top of the lane's. Missing means 100. */
  level?: number;
  /** More notes held with this one, in semitones from it. They move, stretch and retune together. */
  chord?: number[];
  /** Slides up or down into its pitch from the note before. */
  glide?: true;
  /** Carries on a note that ran over the end of the loop, so it isn't struck again. */
  tied?: true;
  /** How the bend strip moved while it was played. */
  bend?: BendPoint[];
}

/** Anything with notes that can repeat sooner than the whole loop. */
interface Repeating {
  /** Steps after which it starts again. Missing means it is as long as the loop. */
  span?: number;
  notes: HeldNote[];
}

export const spanOf = (item: Pick<Repeating, 'span'>, loop: number): number => Math.min(item.span ?? loop, loop);

function withoutSpan<T extends Repeating>(item: T, notes: HeldNote[], span: number | undefined): T {
  const { span: _span, ...rest } = item;
  return { ...rest, ...(span ? { span } : {}), notes } as T;
}

/** Longer repeats what is there, shorter cuts the end off. */
function fitNotes(notes: HeldNote[], from: number, to: number): HeldNote[] {
  // A note that never stops stays one note.
  const whole = notes.filter((note) => note.length === from && to > from).map((note) => ({ ...note, length: to }));
  const others = notes.filter((note) => note.length !== from || to <= from);
  return Array.from({ length: Math.ceil(to / from) }, (_, copy) => others.map((note) => ({ ...note, start: note.start + copy * from })))
    .flat()
    .filter((note) => note.start < to)
    .map((note) => ({ ...note, length: Math.min(note.length, to - note.start) }))
    .filter((note) => note.length >= SHORTEST)
    .concat(whole);
}

/** Choose how soon it repeats. What you hear only changes where notes are cut off. */
export function withSpan<T extends Repeating>(item: T, span: number, loop: number): T {
  const from = spanOf(item, loop);
  const to = Math.min(span, loop);
  if (from === to) return item;
  const notes = fitNotes(item.notes, from, to).sort((a, b) => a.start - b.start || a.offset - b.offset);
  return withoutSpan(item, notes, to < loop ? to : undefined);
}

export interface Lane {
  kind: InstrumentKind;
  pitch: number;
  muted: boolean;
  /** Percent. Missing means 100. */
  level?: number;
  /** Steps after which the layer starts again. Missing means it is as long as the loop. */
  span?: number;
  /** Sorted by start, never overlapping. A note is identified by where it starts. */
  notes: HeldNote[];
}

/** Sounds offered to new layers, in an order that fills a track out well. */
const SUGGESTED: InstrumentKind[] = ['pad', 'bass', 'epiano', 'strings', 'pluck', 'flute', 'bells', 'organ', 'sub', 'choir', 'acid', 'marimba', 'nylon'];

/** Tuning that puts a sound on the home note, so a new layer always fits. */
export function homePitch(kind: InstrumentKind, key: number): number {
  const inst = getInstrument(kind);
  if (!inst.pitched || inst.baseMidi === undefined || kind === 'kick') return 0;
  const up = (((key - inst.baseMidi) % 12) + 12) % 12;
  return up > 6 ? up - 12 : up;
}

export function newLane(kind: InstrumentKind, key: number): Lane {
  return { kind, pitch: homePitch(kind, key), muted: false, notes: [] };
}

/** The first suggestion that isn't in use yet. */
export function suggestKind(lanes: Lane[]): InstrumentKind {
  return SUGGESTED.find((kind) => lanes.every((lane) => lane.kind !== kind)) ?? SUGGESTED[lanes.length % SUGGESTED.length];
}

/** Layers once came as a fixed set of sixteen. The ones nobody touched are dropped when an old loop is opened. */
const OLD_SET: [InstrumentKind, number][] = [
  ['pad', -3],
  ['pad', 0],
  ['pad', 4],
  ['breath', 2],
  ['organ', -3],
  ['organ', 0],
  ['organ', 4],
  ['drone', 2],
  ['bass', -3],
  ['acid', 0],
  ['piano', -5],
  ['piano', 2],
  ['kalimba', 0],
  ['bells', 5],
  ['guitar', 5],
  ['rain', 0],
];

function isUntouchedOldLane(lane: Lane, index: number): boolean {
  const [kind, pitch] = OLD_SET[index];
  return lane.kind === kind && lane.pitch === pitch && !lane.muted && lane.level === undefined && lane.notes.length === 0;
}

export function noteAt(lane: Lane, step: number): HeldNote | null {
  return lane.notes.find((note) => step >= note.start && step < note.start + note.length) ?? null;
}

/** Empty steps around `step`, ignoring the note that starts at `ignore`. */
export function freeSpan(lane: Lane, step: number, loop: number, ignore?: number): { from: number; to: number } {
  let from = 0;
  let to = loop;
  for (const note of lane.notes) {
    if (note.start === ignore) continue;
    if (note.start + note.length <= step) from = Math.max(from, note.start + note.length);
    else if (note.start >= step) to = Math.min(to, note.start);
    else return { from: step, to: step };
  }
  return { from, to };
}

function withNotes(lane: Lane, notes: HeldNote[]): Lane {
  return { ...lane, notes: [...notes].sort((a, b) => a.start - b.start) };
}

/** Returns the same lane when there is no room. */
export function addNote(lane: Lane, start: number, length: number, loop: number): Lane {
  const { to } = freeSpan(lane, start, loop);
  if (to - start < SHORTEST) return lane;
  return withNotes(lane, [...lane.notes, { start, length: Math.min(length, to - start), offset: 0 }]);
}

export function removeNote(lane: Lane, start: number): Lane {
  return { ...lane, notes: lane.notes.filter((note) => note.start !== start) };
}

function replaceNote(lane: Lane, start: number, next: HeldNote): Lane {
  return withNotes(lane, lane.notes.map((note) => (note.start === start ? next : note)));
}

/** Drag the right edge. Stops at the next note and the end of the loop. */
export function stretchEnd(lane: Lane, start: number, end: number, loop: number): Lane {
  const note = lane.notes.find((item) => item.start === start);
  if (!note) return lane;
  const { to } = freeSpan(lane, start, loop, start);
  const length = clamp(toFine(end), start + SHORTEST, to) - start;
  return length === note.length ? lane : replaceNote(lane, start, { ...note, length });
}

/** A changed lane, and where the note that was changed now starts. */
export type Moved = [lane: Lane, start: number];

/** Drag the left edge. The end stays put. */
export function stretchStart(lane: Lane, start: number, next: number, loop: number): Moved {
  const note = lane.notes.find((item) => item.start === start);
  if (!note) return [lane, start];
  const end = start + note.length;
  const { from } = freeSpan(lane, start, loop, start);
  const at = clamp(toFine(next), from, end - SHORTEST);
  return at === start ? [lane, start] : [replaceNote(lane, start, { ...note, start: at, length: end - at }), at];
}

/** Slide a note. It stops at its neighbours instead of jumping over them. */
export function moveNote(lane: Lane, start: number, next: number, loop: number): Moved {
  const note = lane.notes.find((item) => item.start === start);
  if (!note) return [lane, start];
  const { from, to } = freeSpan(lane, start, loop, start);
  const at = clamp(toFine(next), from, to - note.length);
  return at === start ? [lane, start] : [replaceNote(lane, start, { ...note, start: at }), at];
}

export function tuneNote(lane: Lane, start: number, offset: number): Lane {
  const note = lane.notes.find((item) => item.start === start);
  return !note || note.offset === offset ? lane : replaceNote(lane, start, { ...note, offset });
}

/** Replace a note's chord, glide and tie. */
export function markNote(lane: Lane, start: number, marks: Pick<HeldNote, 'chord' | 'glide' | 'tied'>): Lane {
  const note = lane.notes.find((item) => item.start === start);
  if (!note) return lane;
  const { chord: _chord, glide: _glide, tied: _tied, ...rest } = note;
  const next: HeldNote = { ...rest, ...marks };
  return marksOf(next) === marksOf(note) ? lane : replaceNote(lane, start, next);
}

export function bendNote(lane: Lane, start: number, bend: BendPoint[] | undefined): Lane {
  const note = lane.notes.find((item) => item.start === start);
  if (!note || bendKey(note.bend) === bendKey(bend)) return lane;
  const { bend: _bend, ...rest } = note;
  return replaceNote(lane, start, { ...rest, ...(bend ? { bend } : {}) });
}

/** Whether something repeating every `span` steps can run twice as fast (0.5) or half as fast (2). */
export const canPace = (span: number, factor: 0.5 | 2): boolean => (SPANS as readonly number[]).includes(span * factor);

/** Squeeze or stretch every note, and how soon they repeat with them. `loop` must have room for the result. */
export function paceLane(lane: Lane, factor: 0.5 | 2, from: number, loop: number): Lane {
  const span = from * factor;
  const notes: HeldNote[] = [];
  lane.notes.forEach((note, index) => {
    const start = toFine(note.start * factor);
    const after = lane.notes[index + 1];
    const room = (after ? toFine(after.start * factor) : span) - start;
    // Notes too short to squeeze keep their length, unless the next one is in the way.
    const length = Math.min(Math.max(SHORTEST, toFine(note.length * factor)), room);
    if (length < SHORTEST) return;
    const { bend, ...rest } = note;
    const bent = scaleBend(bend, factor);
    notes.push({ ...rest, start, length, ...(bent ? { bend: bent } : {}) });
  });
  return withoutSpan(lane, notes, span < loop ? span : undefined);
}

export function levelNote(lane: Lane, start: number, level: number): Lane {
  const note = lane.notes.find((item) => item.start === start);
  const next = note && withLevel(note, level);
  return !note || next === note ? lane : replaceNote(lane, start, next!);
}

/** Matches how tiles grow: new bars repeat what is there, fewer bars trim the end. */
export function resizeLane(lane: Lane, from: number, to: number): Lane {
  if (from === to) return lane;
  const span = spanOf(lane, from);
  // It already repeats sooner than the loop, so there is nothing to copy.
  if (lane.span && span < to) return lane;
  if (span === to) return withoutSpan(lane, lane.notes, undefined);
  return lane.notes.length === 0 ? withoutSpan(lane, lane.notes, undefined) : withoutSpan(lane, fitNotes(lane.notes, span, to), undefined);
}

/** Extra marks on a note, as text, for telling two loops apart. */
export const marksOf = (note: HeldNote) => `${note.chord ? `c${note.chord.join('.')}` : ''}${note.glide ? 'g' : ''}${note.tied ? 't' : ''}${bendKey(note.bend)}`;

/** Length in words a beginner would use. */
export function lengthLabel(steps: number): string {
  if (steps % STEPS === 0) return steps === STEPS ? '1 bar' : `${steps / STEPS} bars`;
  if (steps < 4 && Number.isInteger(steps)) return `${steps === 2 ? '1/2' : `${steps}/4`} beat`;
  return `${Number((steps / 4).toFixed(2))} ${steps === 4 ? 'beat' : 'beats'}`;
}

export function lanesKey(lanes: Lane[]): string {
  return lanes
    .map((lane) => `${lane.kind}${lane.pitch}${lane.muted ? 'm' : ''}s${lane.span ?? ''}v${levelOf(lane)}:${lane.notes.map((n) => `${n.start}+${n.length}@${n.offset}v${levelOf(n)}${marksOf(n)}`).join()}`)
    .join('|');
}

export function coerceSpan(value: unknown, loop: number): number | undefined {
  return (SPANS as readonly unknown[]).includes(value) && (value as number) < loop ? (value as number) : undefined;
}

/** Chord, glide, tie and bend, checked. */
export function coerceMarks(note: Partial<HeldNote> | null): Pick<HeldNote, 'chord' | 'glide' | 'tied' | 'bend'> {
  const bend = coerceBend(note?.bend);
  const chord = Array.isArray(note?.chord)
    ? [...new Set(note.chord.filter((up): up is number => typeof up === 'number' && Number.isInteger(up) && up !== 0 && Math.abs(up) <= NOTE_RANGE))].slice(0, CHORD_MAX)
    : [];
  return { ...(chord.length > 0 ? { chord } : {}), ...(note?.glide === true ? { glide: true } : {}), ...(note?.tied === true ? { tied: true } : {}), ...(bend ? { bend } : {}) };
}

export function coerceLanes(raw: unknown, loop: number): Lane[] {
  if (!Array.isArray(raw)) return [];
  const whole = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), min, max) + 0 : null;
  const fine = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(toFine(value), min, max) + 0 : null;
  const lanes = raw.slice(0, LANES).flatMap((item: Partial<Lane> | null): Lane[] => {
    if (!item || !isInstrumentKind(item.kind)) return [];
    const own = coerceSpan(item.span, loop);
    const end = own ?? loop;
    let lane: Lane = withLevel<Lane>(
      { ...(own ? { span: own } : {}), kind: item.kind, pitch: whole(item.pitch, -PITCH_RANGE, PITCH_RANGE) ?? 0, muted: item.muted === true, notes: [] },
      coerceLevel(item.level),
    );
    for (const note of Array.isArray(item.notes) ? (item.notes as (Partial<HeldNote> | null)[]) : []) {
      const start = fine(note?.start, 0, end - SHORTEST);
      const length = fine(note?.length, SHORTEST, end);
      if (start === null || length === null) continue;
      const added = addNote(lane, start, length, end);
      if (added === lane) continue;
      const { bend, ...marks } = coerceMarks(note);
      lane = levelNote(bendNote(markNote(tuneNote(added, start, whole(note?.offset, -NOTE_RANGE, NOTE_RANGE) ?? 0), start, marks), start, bend), start, coerceLevel(note?.level));
    }
    return [lane];
  });
  return lanes.length === LANES ? lanes.filter((lane, index) => !isUntouchedOldLane(lane, index)) : lanes;
}

/** Chord roots as scale notes above or below home, one per bar. */
const PROGRESSIONS = [
  [0, -2, 2, -1],
  [0, 3, -2, -3],
  [0, 0, -2, 3],
  [0, -1, -2, -1],
];

/** A three-note chord and a bass, for when there are no layers to work with. */
function chordSet(key: number, scale: ScaleId): Lane[] {
  const chord = Math.random() < 0.5 ? 'pad' : 'organ';
  const base = getInstrument(chord).baseMidi ?? 60;
  const home = newLane(chord, key);
  const stacked = [0, 2, 4].map((up) => ({ ...home, pitch: stepInScale(base + home.pitch, key, scale, up) - base }));
  return [...stacked, newLane('bass', key)];
}

/** New held notes that follow one set of chords in your key. Your layers keep their sounds. */
export function shuffleLanes(current: Lane[], bars: number, feel: { key: number; scale: ScaleId }): Lane[] {
  const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
  const lanes = current.length > 0 ? current : chordSet(feel.key, feel.scale);
  // One bar only has room for two chords, so make sure they differ.
  const roots = pick(PROGRESSIONS.filter((chords) => bars > 1 || chords[0] !== chords[1]));
  const whole = bars * STEPS;
  const size = bars === 1 ? 8 : STEPS;
  return lanes.map((lane) => {
    const base = (getInstrument(lane.kind).baseMidi ?? 60) + lane.pitch;
    const isBass = getInstrument(lane.kind).category === 'bass';
    // Chords need the whole loop to go anywhere.
    const notes = Array.from({ length: whole / size }, (_, i) => ({
      start: i * size,
      length: isBass ? pick([size - 4, size - 2, size]) : size,
      offset: clamp(stepInScale(base, feel.key, feel.scale, roots[i % 4]) - base, -PITCH_RANGE, PITCH_RANGE),
    }));
    return withoutSpan(lane, notes, undefined);
  });
}
