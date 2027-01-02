import { clamp } from '../audio/theory';
import { PITCH_RANGE, getInstrument, noteFor, type InstrumentKind } from '../data/instruments';
import { splitBend, type BendPoint } from './bend';
import { CHORD_MAX, LANES, NOTE_RANGE, SHORTEST, addNote, bendNote, freeSpan, homePitch, markNote, spanOf, stretchEnd, toFine, tuneNote, type Lane } from './lanes';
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
/** Fingers never land at exactly the same moment. Notes this close together, in steps, are one chord. */
const TOGETHER = 0.75;

/** Where a played note goes, and how it was played. */
interface Played {
  start: number;
  length: number;
  /** Tuning of the sound itself. */
  offset: number;
  glide?: true;
  bend?: BendPoint[];
}

function place(lanes: Lane[], index: number, played: Played, loop: number): Lane[] {
  const { start, length, offset, bend } = played;
  const { kind, span } = lanes[index];
  const end = start + length;
  const edit = (at: number, change: (lane: Lane) => Lane) => lanes.map((lane, i) => (i === at ? change(lane) : lane));

  // Keys pressed together become one block, so a chord can be moved and stretched in one go.
  const block = lanes[index].notes.find((note) => {
    const shared = Math.min(end, note.start + note.length) - Math.max(start, note.start);
    return Math.abs(note.start - start) < TOGETHER && shared > Math.min(length, note.length) / 2;
  });
  if (block) {
    const up = offset - lanes[index].pitch - block.offset;
    const chord = block.chord ?? [];
    if (up === 0 || chord.includes(up)) {
      // The same key again: it lasts as long as the longer press.
      return edit(index, (lane) => stretchEnd(bendNote(lane, block.start, bend ?? block.bend), block.start, Math.max(end, block.start + block.length), loop));
    }
    if (chord.length < CHORD_MAX && Math.abs(up) <= NOTE_RANGE) {
      return edit(index, (lane) => {
        const { glide, tied } = block;
        const grown = markNote(lane, block.start, { chord: [...chord, up].sort((a, b) => a - b), ...(glide ? { glide } : {}), ...(tied ? { tied } : {}) });
        // The strip bends every finger alike, so one curve does for the whole chord.
        return stretchEnd(bendNote(grown, block.start, bend ?? block.bend), block.start, Math.max(end, block.start + block.length), loop);
      });
    }
  }

  const last = lanes[index].notes.find((note) => note.start < start && note.start + note.length > start);
  if (last && last.start + last.length - start < SMOOTH && start - last.start >= SHORTEST && lanes[index].pitch + last.offset !== offset) {
    lanes = edit(index, (lane) => ({ ...lane, notes: lane.notes.map((note) => (note === last ? { ...note, length: start - note.start } : note)) }));
  }
  const order = [index, ...lanes.map((_, i) => i).filter((i) => i !== index && lanes[i].kind === kind && lanes[i].span === span && !lanes[i].muted)];
  const reaches = order.filter((i) => Math.abs(offset - lanes[i].pitch) <= NOTE_RANGE);
  // Playing over the same note again lengthens it instead of stacking a copy.
  for (const i of reaches) {
    const lane = lanes[i];
    const same = lane.notes.find((note) => !note.chord && lane.pitch + note.offset === offset && note.start < end && note.start + note.length > start);
    if (!same) continue;
    const { from, to } = freeSpan(lane, same.start, loop, same.start);
    const at = Math.max(from, Math.min(same.start, start));
    const next = { ...same, ...(bend ? { bend } : {}), start: at, length: Math.min(to, Math.max(same.start + same.length, end)) - at };
    return edit(i, () => ({ ...lane, notes: lane.notes.map((note) => (note === same ? next : note)) }));
  }
  const free = reaches.find((i) => !overlaps(lanes[i], start, length));
  const write = (lane: Lane) => bendNote(markNote(tuneNote(addNote(lane, start, length, loop), start, clamp(offset - lane.pitch, -NOTE_RANGE, NOTE_RANGE)), start, played.glide ? { glide: true } : {}), start, bend);
  if (free !== undefined) return edit(free, write);
  // A note held under others needs a line of its own.
  if (lanes.length < LANES) return [...lanes, write({ ...(span ? { span } : {}), kind, pitch: lanes[index].pitch, muted: false, notes: [] })];
  const kept = lanes[index].notes.filter((note) => note.start >= end || note.start + note.length <= start);
  return edit(index, (lane) => write({ ...lane, notes: kept }));
}

/** Write a note that was held on the keys. `start` counts on from the start of playback and wraps with the layer. */
export function recordHeld(pattern: PatternSnapshot, index: number, start: number, length: number, offset: number, glide?: true, bend?: BendPoint[]): PatternSnapshot {
  const lane = pattern.lanes[index];
  if (!lane) return pattern;
  const loop = spanOf(lane, stepsIn(pattern));
  const from = Math.min(toFine(start % loop), loop - SHORTEST);
  const total = Math.max(SHORTEST, Math.min(toFine(length), loop));
  const first = Math.min(total, loop - from);
  const [here, over] = splitBend(bend, first);
  const lanes = place(pattern.lanes, index, { start: from, length: first, offset, glide, bend: total > first ? here : bend }, loop);
  const rest = total - first;
  if (rest < SHORTEST) return { ...pattern, lanes };
  // Held across the end: the rest belongs at the top of the same line, carrying on without being struck
  // again. If something is there already, the note simply ends with the loop.
  const host = lanes.findIndex(
    (item) =>
      item.kind === lane.kind &&
      (item.notes[0]?.start === 0 ? item.notes[0].tied : !overlaps(item, 0, rest)) &&
      item.notes.some((note) => note.start + note.length === loop && [0, ...(note.chord ?? [])].some((up) => item.pitch + note.offset + up === offset)),
  );
  if (host === -1) return { ...pattern, lanes };
  const carry = (item: Lane) => {
    const top = item.notes[0];
    if (top?.start !== 0) return begin(item);
    const up = offset - item.pitch - top.offset;
    const chord = top.chord ?? [];
    // The rest of the same chord came over the join before it.
    return up === 0 || chord.includes(up) || chord.length >= CHORD_MAX ? item : markNote(item, 0, { tied: true, chord: [...chord, up].sort((a, b) => a - b) });
  };
  const begin = (item: Lane) => bendNote(markNote(tuneNote(addNote(item, 0, rest, loop), 0, offset - item.pitch), 0, { tied: true }), 0, over);
  return { ...pattern, lanes: lanes.map((item, i) => (i === host ? carry(item) : item)) };
}
