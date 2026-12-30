import { stepInScale, type ScaleId } from '../audio/harmony';
import { PITCH_RANGE, STEPS, getInstrument, isInstrumentKind, type InstrumentKind } from '../data/instruments';
import { clamp } from '../audio/theory';

/** Held notes that play under the tiles. The interface calls these Layers. */
export const LANES = 16;

export interface HeldNote {
  start: number;
  /** In steps. A note never runs past the end of the loop. */
  length: number;
  /** Added to the lane's own pitch. */
  offset: number;
}

export interface Lane {
  kind: InstrumentKind;
  pitch: number;
  muted: boolean;
  /** Sorted by start, never overlapping. A note is identified by where it starts. */
  notes: HeldNote[];
}

/** Voices and tunings chosen so neighbouring lanes stack into chords. */
const DEFAULT_LANES: [InstrumentKind, number][] = [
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

export function createLanes(): Lane[] {
  return DEFAULT_LANES.map(([kind, pitch]) => ({ kind, pitch, muted: false, notes: [] }));
}

export function isDefaultLane(lane: Lane, index: number): boolean {
  const [kind, pitch] = DEFAULT_LANES[index];
  return lane.kind === kind && lane.pitch === pitch && !lane.muted && lane.notes.length === 0;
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
  if (to <= start) return lane;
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
  const length = clamp(end, start + 1, to) - start;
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
  const at = clamp(next, from, end - 1);
  return at === start ? [lane, start] : [replaceNote(lane, start, { ...note, start: at, length: end - at }), at];
}

/** Slide a note. It stops at its neighbours instead of jumping over them. */
export function moveNote(lane: Lane, start: number, next: number, loop: number): Moved {
  const note = lane.notes.find((item) => item.start === start);
  if (!note) return [lane, start];
  const { from, to } = freeSpan(lane, start, loop, start);
  const at = clamp(next, from, to - note.length);
  return at === start ? [lane, start] : [replaceNote(lane, start, { ...note, start: at }), at];
}

export function tuneNote(lane: Lane, start: number, offset: number): Lane {
  const note = lane.notes.find((item) => item.start === start);
  return !note || note.offset === offset ? lane : replaceNote(lane, start, { ...note, offset });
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
    .map((note) => ({ ...note, length: Math.min(note.length, to - note.start) }));
  return { ...lane, notes };
}

/** Length in words a beginner would use. */
export function lengthLabel(steps: number): string {
  if (steps % STEPS === 0) return steps === STEPS ? '1 bar' : `${steps / STEPS} bars`;
  if (steps < 4) return `${steps === 2 ? '1/2' : `${steps}/4`} beat`;
  return `${steps / 4} ${steps === 4 ? 'beat' : 'beats'}`;
}

export function lanesKey(lanes: Lane[]): string {
  return lanes
    .map((lane) => `${lane.kind}${lane.pitch}${lane.muted ? 'm' : ''}:${lane.notes.map((n) => `${n.start}+${n.length}@${n.offset}`).join()}`)
    .join('|');
}

export function coerceLanes(raw: unknown, loop: number): Lane[] {
  const defaults = createLanes();
  if (!Array.isArray(raw)) return defaults;
  const whole = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), min, max) + 0 : null;
  return defaults.map((fallback, index) => {
    const lane = raw[index] as Partial<Lane> | null | undefined;
    if (!lane || typeof lane !== 'object') return fallback;
    let result: Lane = {
      kind: isInstrumentKind(lane.kind) ? lane.kind : fallback.kind,
      pitch: whole(lane.pitch, -PITCH_RANGE, PITCH_RANGE) ?? fallback.pitch,
      muted: lane.muted === true,
      notes: [],
    };
    for (const note of Array.isArray(lane.notes) ? (lane.notes as (Partial<HeldNote> | null)[]) : []) {
      const start = whole(note?.start, 0, loop - 1);
      const length = whole(note?.length, 1, loop);
      if (start === null || length === null) continue;
      const added = addNote(result, start, length, loop);
      if (added !== result) result = tuneNote(added, start, whole(note?.offset, -PITCH_RANGE, PITCH_RANGE) ?? 0);
    }
    return result;
  });
}

/** Chord roots as scale notes above or below home, one per bar. */
const PROGRESSIONS = [
  [0, -2, 2, -1],
  [0, 3, -2, -3],
  [0, 0, -2, 3],
  [0, -1, -2, -1],
];

/** Held chords and a bass line that fit the key. Keeps the voices already on each lane. */
export function shuffleLanes(lanes: Lane[], bars: number, feel: { key: number; scale: ScaleId }): Lane[] {
  const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
  const roots = pick(PROGRESSIONS);
  const loop = bars * STEPS;
  const size = bars === 1 ? 8 : STEPS;
  const chordLanes = pick([
    [0, 1, 2],
    [4, 5, 6],
  ]);
  const used = new Set([...chordLanes, 8]);
  if (Math.random() < 0.5) used.add(pick([3, 7]));
  return lanes.map((lane, index) => {
    const notes: HeldNote[] = [];
    if (used.has(index)) {
      const base = (getInstrument(lane.kind).baseMidi ?? 60) + lane.pitch;
      for (let start = 0, i = 0; start < loop; start += size, i++) {
        notes.push({ start, length: index === 8 ? pick([size - 4, size - 2, size]) : size, offset: clamp(stepInScale(base, feel.key, feel.scale, roots[i % 4]) - base, -PITCH_RANGE, PITCH_RANGE) });
      }
    }
    return { ...lane, muted: false, notes };
  });
}
