import { clamp } from '../audio/theory';
import { PITCH_RANGE, getInstrument, noteFor, type InstrumentKind } from '../data/instruments';
import { LANES, SHORTEST, addNote, freeSpan, homePitch, toFine, tuneNote, type Lane } from './lanes';
import { resolveKind, type Feel } from './layers';
import { stepsIn, type PatternSnapshot } from './state';

export interface NoteKey {
  /** Tuning of the sound itself, the same scale a layer's pitch uses. */
  offset: number;
  label: string;
  /** The key's home note, in any octave. */
  isHome: boolean;
}

/** Computer keys for the on-screen ones, left to right. */
export const NOTE_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', "'"] as const;

/**
 * Keys for a sound, home note to home note. With a scale set there are only right notes.
 * `octave` picks the half below home (-1) or above (0). `wide` shows both.
 */
export function noteKeys(feel: Feel, kind: InstrumentKind, wide: boolean, octave: -1 | 0): NoteKey[] {
  const inst = getInstrument(kind);
  const home = homePitch(kind, feel.key);
  const from = wide || octave < 0 ? home - PITCH_RANGE : home;
  const to = wide || octave === 0 ? home + PITCH_RANGE : home;
  const keys: NoteKey[] = [];
  for (let offset = from; offset <= to; offset++) {
    if (resolveKind(feel, kind, offset).offset !== offset) continue;
    keys.push({ offset, label: noteFor(inst, offset), isHome: (offset - home) % 12 === 0 });
  }
  return keys;
}

/** Fold a note from a plugged-in keyboard into the range a sound can reach. */
export function offsetForMidi(kind: InstrumentKind, key: number, midi: number, reach = PITCH_RANGE): number {
  const inst = getInstrument(kind);
  // The piano roll's rows are centred on the sound itself, not on the key.
  const home = reach === PITCH_RANGE ? homePitch(kind, key) : 0;
  let offset = midi - (inst.pitched ? (inst.baseMidi ?? 60) : 60);
  while (offset > home + reach) offset -= 12;
  while (offset < home - reach) offset += 12;
  return offset;
}

const overlaps = (lane: Lane, start: number, length: number) =>
  lane.notes.some((note) => note.start < start + length && note.start + note.length > start);

/** Playing smoothly from one key to the next overlaps them a little, in steps. That is a melody, not a chord. */
const SMOOTH = 0.75;

function place(lanes: Lane[], index: number, start: number, length: number, offset: number, loop: number): Lane[] {
  const { kind } = lanes[index];
  const last = lanes[index].notes.find((note) => note.start < start && note.start + note.length > start);
  if (last && last.start + last.length - start < SMOOTH && start - last.start >= SHORTEST && lanes[index].pitch + last.offset !== offset) {
    const trimmed = lanes[index].notes.map((note) => (note === last ? { ...note, length: start - note.start } : note));
    lanes = lanes.map((lane, i) => (i === index ? { ...lane, notes: trimmed } : lane));
  }
  const order = [index, ...lanes.map((_, i) => i).filter((i) => i !== index && lanes[i].kind === kind && !lanes[i].muted)];
  const reaches = order.filter((i) => Math.abs(offset - lanes[i].pitch) <= PITCH_RANGE);
  // Playing over the same note again lengthens it instead of stacking a copy.
  for (const i of reaches) {
    const lane = lanes[i];
    const same = lane.notes.find(
      (note) => lane.pitch + note.offset === offset && note.start < start + length && note.start + note.length > start,
    );
    if (!same) continue;
    const { from, to } = freeSpan(lane, same.start, loop, same.start);
    const next = {
      ...same,
      start: Math.max(from, Math.min(same.start, start)),
      length: 0,
    };
    next.length = Math.min(to, Math.max(same.start + same.length, start + length)) - next.start;
    return lanes.map((item, k) => (k === i ? { ...lane, notes: lane.notes.map((note) => (note === same ? next : note)) } : item));
  }
  const free = reaches.find((i) => !overlaps(lanes[i], start, length));
  const write = (lane: Lane) => tuneNote(addNote(lane, start, length, loop), start, clamp(offset - lane.pitch, -PITCH_RANGE, PITCH_RANGE));
  if (free !== undefined) return lanes.map((lane, i) => (i === free ? write(lane) : lane));
  // Two notes at once need two lines, which is how a chord gets written.
  const { pitch } = lanes[index];
  const near = Math.abs(offset - pitch) <= PITCH_RANGE ? pitch : clamp(offset, -PITCH_RANGE, PITCH_RANGE);
  if (lanes.length < LANES) return [...lanes, write({ kind, pitch: near, muted: false, notes: [] })];
  const lane = lanes[index];
  const kept = lane.notes.filter((note) => note.start >= start + length || note.start + note.length <= start);
  return lanes.map((item, i) => (i === index ? write({ ...lane, notes: kept }) : item));
}

/** Write a note that was held on the keys. `start` counts on from the start of playback and wraps with the loop. */
export function recordHeld(pattern: PatternSnapshot, index: number, start: number, length: number, offset: number): PatternSnapshot {
  if (!pattern.lanes[index]) return pattern;
  const loop = stepsIn(pattern);
  const from = Math.min(toFine(start % loop), loop - SHORTEST);
  const total = Math.max(SHORTEST, Math.min(toFine(length), loop));
  const first = Math.min(total, loop - from);
  let lanes = place(pattern.lanes, index, from, first, offset, loop);
  // Held across the end of the loop: the rest belongs at the top.
  if (total - first >= SHORTEST) lanes = place(lanes, index, 0, total - first, offset, loop);
  return { ...pattern, lanes };
}
