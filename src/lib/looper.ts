import { STEPS } from '../data/instruments';
import { recordHeld } from './keys';
import { SPANS, canPace, paceLane, spanOf, withSpan } from './lanes';
import { splitBend, type BendPoint } from './bend';
import { lineOf, recordPiano } from './piano';
import { periodOf } from './speed';
import { stepsIn, withBars, type PatternSnapshot } from './state';

/** A note as it was played, counted in steps from wherever the take began. */
export interface TakeNote {
  start: number;
  length: number;
  offset: number;
  glide?: true;
  bend?: BendPoint[];
}

/** Layer number, or the piano. */
export type LoopTarget = number | 'piano';

/** The longest take there is, in steps: four bars. */
export const LONGEST = SPANS[SPANS.length - 1];

/** Letting go a little late doesn't make a loop longer. */
const LATE_RELEASE = 1;
/** How far from the end a note can be and still be the next time round. */
const EARLY_NEXT = 0.6;

/** Whether `note` is the opening key again, pressed as you came back to beat 1. It is in the loop already. */
function isNextRound(note: TakeNote, notes: TakeNote[], from: number, span: number): boolean {
  const start = note.start - from;
  if (start < span - EARLY_NEXT || start > span + EARLY_NEXT) return false;
  return notes.some((other) => other.offset === note.offset && other.start - from < EARLY_NEXT);
}

/** Shortest clean length that holds the whole take, measured from its first note. No blank space at either end. */
export function spanFor(notes: TakeNote[]): number {
  const from = Math.min(...notes.map((note) => note.start));
  return (
    SPANS.find((span) =>
      notes.every((note) => {
        const start = note.start - from;
        if (isNextRound(note, notes, from, span)) return true;
        // Long notes may be let go a bit later than short ones.
        return start < span - EARLY_NEXT / 2 && start + note.length <= span + Math.max(LATE_RELEASE, Math.min(2, note.length * 0.15));
      }),
    ) ?? LONGEST
  );
}

export interface FinishedTake {
  pattern: PatternSnapshot;
  span: number;
  /** Add this to the running step count so the loop carries on from where you are. */
  shift: number;
}

/**
 * Turn a take into a loop. On its own (`free`), the first note becomes beat 1. Over a beat that is
 * already playing, notes stay exactly where you heard them, or they'd fall out of time.
 */
export function finishTake(pattern: PatternSnapshot, target: LoopTarget, notes: TakeNote[], free: boolean): FinishedTake {
  const span = spanFor(notes);
  const first = Math.min(...notes.map((note) => note.start));
  const loop = stepsIn(pattern);
  // Everything already in the loop repeats every `round` steps, so only a whole number of those may be skipped.
  const round = periodOf(pattern);
  const shift = free ? -first : span > loop ? -Math.floor(first / round) * round : 0;

  let next = span > loop ? withBars(pattern, span / STEPS) : pattern;
  const whole = stepsIn(next);
  next =
    target === 'piano'
      ? { ...next, piano: withSpan({ ...next.piano, notes: [] }, span, whole) }
      : { ...next, lanes: next.lanes.map((lane, i) => (i === target ? withSpan({ ...lane, notes: [] }, span, whole) : lane)) };

  for (const note of [...notes].sort((a, b) => a.start - b.start)) {
    const local = note.start - first;
    if (local >= span || isNextRound(note, notes, first, span)) continue;
    // Cut a late release off at the end, or it would spill into beat 1.
    next = playInto(next, target, { ...note, start: Math.max(0, note.start + shift), length: Math.min(note.length, span - local) });
  }
  return { pattern: next, span, shift };
}

/** Add one played note to a loop that is already going round. */
export function playInto(pattern: PatternSnapshot, target: LoopTarget, { start, length, offset, glide, bend }: TakeNote): PatternSnapshot {
  // A note that was cut short keeps only the part of its bend you can hear.
  const [bent] = splitBend(bend, length);
  if (target === 'piano') return { ...pattern, piano: recordPiano(pattern.piano, start, length, offset, stepsIn(pattern), glide, bent) };
  return recordHeld(pattern, target, start, length, offset, glide, bent);
}

/** Change how soon a layer or the piano repeats. Asking for more than the loop makes the loop longer. */
export function repeatEvery(pattern: PatternSnapshot, target: LoopTarget, span: number): PatternSnapshot {
  const next = span > stepsIn(pattern) ? withBars(pattern, span / STEPS) : pattern;
  const whole = stepsIn(next);
  if (target === 'piano') return { ...next, piano: withSpan(next.piano, span, whole) };
  return { ...next, lanes: next.lanes.map((lane, i) => (i === target ? withSpan(lane, span, whole) : lane)) };
}

/** Run a layer or the piano twice as fast (0.5) or half as fast (2). The same pattern comes back when it can't go further. */
export function changePace(pattern: PatternSnapshot, target: LoopTarget, factor: 0.5 | 2): PatternSnapshot {
  const item = target === 'piano' ? pattern.piano : pattern.lanes[target];
  if (!item) return pattern;
  const from = spanOf(item, stepsIn(pattern));
  if (!canPace(from, factor)) return pattern;
  const next = from * factor > stepsIn(pattern) ? withBars(pattern, (from * factor) / STEPS) : pattern;
  const whole = stepsIn(next);
  if (target !== 'piano') return { ...next, lanes: next.lanes.map((lane, i) => (i === target ? paceLane(pattern.lanes[i], factor, from, whole) : lane)) };
  // Every pitch of the piano is a line of its own.
  const { piano } = pattern;
  const pitches = [...new Set(piano.notes.map((note) => note.offset))];
  const notes = pitches
    .flatMap((offset) => paceLane(lineOf(piano, offset), factor, from, whole).notes.map((note) => ({ ...note, offset })))
    .sort((a, b) => a.start - b.start || a.offset - b.offset);
  const { span: _span, ...sound } = piano;
  return { ...next, piano: { ...sound, ...(from * factor < whole ? { span: from * factor } : {}), notes } };
}

export function spanLabel(span: number): string {
  if (span >= STEPS) return span === STEPS ? '1 bar' : `${span / STEPS} bars`;
  return span === 4 ? '1 beat' : `${span / 4} beats`;
}
