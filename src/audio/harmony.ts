export type ScaleId = 'free' | 'minor' | 'major' | 'dorian' | 'minorPent' | 'majorPent';
export type ChordMode = 'match' | 'minor' | 'major' | 'picardy';

interface Scale {
  id: ScaleId;
  label: string;
  /** Notes tuning may land on, in semitones above the key. */
  notes: number[];
  /** Seven-note scale that chords are built from. */
  parent: number[];
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

/** Order is part of the share format. Only ever append. */
export const SCALES: Scale[] = [
  { id: 'free', label: 'Off (any note)', notes: [], parent: [] },
  { id: 'minor', label: 'Minor', notes: MINOR, parent: MINOR },
  { id: 'major', label: 'Major', notes: MAJOR, parent: MAJOR },
  { id: 'dorian', label: 'Dorian', notes: DORIAN, parent: DORIAN },
  { id: 'minorPent', label: 'Minor pentatonic', notes: [0, 3, 5, 7, 10], parent: MINOR },
  { id: 'majorPent', label: 'Major pentatonic', notes: [0, 2, 4, 7, 9], parent: MAJOR },
];

/** Order is part of the share format. Only ever append. */
export const CHORD_MODES: { id: ChordMode; label: string }[] = [
  { id: 'match', label: 'Match the scale' },
  { id: 'minor', label: 'Minor' },
  { id: 'major', label: 'Major' },
  { id: 'picardy', label: 'Picardy ending' },
];

export const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const MINOR_SEVENTH = [0, 3, 7, 10];
const MAJOR_TRIAD = [0, 4, 7, 12];

const mod7 = (value: number) => ((value % 7) + 7) % 7;
const mod12 = (value: number) => ((value % 12) + 12) % 12;

function scaleOf(id: ScaleId): Scale {
  return SCALES.find((scale) => scale.id === id) ?? SCALES[0];
}

export function isScaleId(value: unknown): value is ScaleId {
  return SCALES.some((scale) => scale.id === value);
}

export function isChordMode(value: unknown): value is ChordMode {
  return CHORD_MODES.some((mode) => mode.id === value);
}

function nearest(midi: number, allowed: number[]): number {
  for (let distance = 0; distance <= 6; distance++) {
    if (allowed.includes(mod12(midi - distance))) return midi - distance;
    if (allowed.includes(mod12(midi + distance))) return midi + distance;
  }
  return midi;
}

/** Closest note in the scale. A tie goes down. */
export function snapToScale(midi: number, key: number, scale: ScaleId): number {
  const { notes } = scaleOf(scale);
  if (notes.length === 0) return midi;
  return nearest(midi, notes.map((note) => mod12(note + key)));
}

/** Climb or descend by whole scale notes from the scale note nearest `midi`. With no scale set, minor is assumed. */
export function stepInScale(midi: number, key: number, scale: ScaleId, degrees: number): number {
  const parent = scale === 'free' ? MINOR : scaleOf(scale).parent;
  const from = nearest(midi, parent.map((note) => mod12(note + key)));
  const index = parent.indexOf(mod12(from - key)) + degrees;
  return from - mod12(from - key) + 12 * Math.floor(index / 7) + parent[mod7(index)];
}

/** Seventh chord on `root` using only notes from the scale, as semitones above the root. */
export function scaleChord(root: number, key: number, scale: ScaleId): number[] {
  const { parent } = scaleOf(scale);
  const degree = parent.indexOf(mod12(root - key));
  if (degree === -1) return MINOR_SEVENTH;
  return [0, 2, 4, 6].map((skip) => {
    const index = degree + skip;
    return parent[index % 7] + 12 * Math.floor(index / 7) - parent[degree];
  });
}

export interface StabVoicing {
  root: number;
  chord: number[];
}

/**
 * The Picardy ending keeps the loop in its own key, then resolves the last stab
 * to a major chord on the home note. With no scale set, it brightens that stab in place.
 */
export function voiceStabChord(
  root: number,
  key: number,
  scale: ScaleId,
  mode: ChordMode,
  isLast: boolean,
): StabVoicing {
  if (mode === 'picardy' && isLast) {
    return { root: scale === 'free' ? root : nearest(root, [mod12(key)]), chord: MAJOR_TRIAD };
  }
  if (mode === 'major') return { root, chord: MAJOR_TRIAD };
  if (mode === 'minor') return { root, chord: MINOR_SEVENTH };
  return { root, chord: scale === 'free' ? MINOR_SEVENTH : scaleChord(root, key, scale) };
}
