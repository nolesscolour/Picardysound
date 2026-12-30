import { stepInScale, type ScaleId } from '../audio/harmony';
import { PITCH_RANGE, STEPS, getInstrument, isInstrumentKind, type InstrumentKind } from '../data/instruments';
import { clamp } from '../audio/theory';
import { coerceLevel, levelOf, withLevel } from './level';

/** Held notes that play under the tiles. The interface calls these Layers. */
export const LANES = 16;

/**
 * Smallest move a note can make, in steps: about 4 ms, which nobody can hear as a jump. A power of
 * two keeps every position exact, and notes are found by their start, so that matters.
 */
export const FINE = 1 / 32;
/** Shortest note, in steps. Any shorter and there is nothing to see or grab. */
export const SHORTEST = 1 / 4;
export const toFine = (steps: number) => Math.round(steps / FINE) * FINE;

export interface HeldNote {
  /** In steps, in multiples of `FINE`. It doesn't have to sit on the grid. */
  start: number;
  /** In steps. A note never runs past the end of the loop. */
  length: number;
  /** Added to the lane's own pitch. */
  offset: number;
  /** Percent, on top of the lane's. Missing means 100. */
  level?: number;
}

export interface Lane {
  kind: InstrumentKind;
  pitch: number;
  muted: boolean;
  /** Percent. Missing means 100. */
  level?: number;
  /** Sorted by start, never overlapping. A note is identified by where it starts. */
  notes: HeldNote[];
}

/** Sounds offered to new layers, in an order that fills a track out well. */
const SUGGESTED: InstrumentKind[] = ['pad', 'bass', 'organ', 'breath', 'piano', 'bells', 'drone', 'acid', 'kalimba', 'guitar', 'rain'];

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

export function levelNote(lane: Lane, start: number, level: number): Lane {
  const note = lane.notes.find((item) => item.start === start);
  const next = note && withLevel(note, level);
  return !note || next === note ? lane : replaceNote(lane, start, next!);
}

/** Matches how tiles grow: new bars repeat what is there, fewer bars trim the end. */
export function resizeLane(lane: Lane, from: number, to: number): Lane {
  if (lane.notes.length === 0 || from === to) return lane;
  const copies = Math.ceil(to / from);
  const notes = Array.from({ length: copies }, (_, copy) =>
    lane.notes.map((note) => ({ ...note, start: note.start + copy * from })),
  )
    .flat()
    .filter((note) => note.start < to)
    .map((note) => ({ ...note, length: Math.min(note.length, to - note.start) }))
    .filter((note) => note.length >= SHORTEST);
  return { ...lane, notes };
}

/** Length in words a beginner would use. */
export function lengthLabel(steps: number): string {
  if (steps % STEPS === 0) return steps === STEPS ? '1 bar' : `${steps / STEPS} bars`;
  if (steps < 4 && Number.isInteger(steps)) return `${steps === 2 ? '1/2' : `${steps}/4`} beat`;
  return `${Number((steps / 4).toFixed(2))} ${steps === 4 ? 'beat' : 'beats'}`;
}

export function lanesKey(lanes: Lane[]): string {
  return lanes
    .map((lane) => `${lane.kind}${lane.pitch}${lane.muted ? 'm' : ''}v${levelOf(lane)}:${lane.notes.map((n) => `${n.start}+${n.length}@${n.offset}v${levelOf(n)}`).join()}`)
    .join('|');
}

export function coerceLanes(raw: unknown, loop: number): Lane[] {
  if (!Array.isArray(raw)) return [];
  const whole = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), min, max) + 0 : null;
  const fine = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(toFine(value), min, max) + 0 : null;
  const lanes = raw.slice(0, LANES).flatMap((item: Partial<Lane> | null): Lane[] => {
    if (!item || !isInstrumentKind(item.kind)) return [];
    let lane: Lane = withLevel<Lane>(
      { kind: item.kind, pitch: whole(item.pitch, -PITCH_RANGE, PITCH_RANGE) ?? 0, muted: item.muted === true, notes: [] },
      coerceLevel(item.level),
    );
    for (const note of Array.isArray(item.notes) ? (item.notes as (Partial<HeldNote> | null)[]) : []) {
      const start = fine(note?.start, 0, loop - SHORTEST);
      const length = fine(note?.length, SHORTEST, loop);
      if (start === null || length === null) continue;
      const added = addNote(lane, start, length, loop);
      if (added === lane) continue;
      lane = levelNote(tuneNote(added, start, whole(note?.offset, -PITCH_RANGE, PITCH_RANGE) ?? 0), start, coerceLevel(note?.level));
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
  const loop = bars * STEPS;
  const size = bars === 1 ? 8 : STEPS;
  return lanes.map((lane) => {
    const base = (getInstrument(lane.kind).baseMidi ?? 60) + lane.pitch;
    const isBass = lane.kind === 'bass' || lane.kind === 'acid';
    const notes = Array.from({ length: loop / size }, (_, i) => ({
      start: i * size,
      length: isBass ? pick([size - 4, size - 2, size]) : size,
      offset: clamp(stepInScale(base, feel.key, feel.scale, roots[i % 4]) - base, -PITCH_RANGE, PITCH_RANGE),
    }));
    return { ...lane, notes };
  });
}
