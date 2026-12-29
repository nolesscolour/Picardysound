import { formatHz, formatSigned, midiToFreq, midiToName } from '../audio/theory';

export type InstrumentKind =
  | 'kick'
  | 'clap'
  | 'hat'
  | 'ohat'
  | 'acid'
  | 'organ'
  | 'stab'
  | 'kalimba'
  | 'bells'
  | 'piano'
  | 'guitar'
  | 'pad'
  | 'breath'
  | 'drone'
  | 'bass'
  | 'rain'
  | 'shaker'
  | 'rim';

export type InstrumentCategory = 'house' | 'synth' | 'texture';

export interface Instrument {
  id: InstrumentKind;
  name: string;
  short: string;
  role: string;
  kind: InstrumentKind;
  category: InstrumentCategory;
  pitched: boolean;
  /** Base MIDI note for pitched voices. */
  baseMidi?: number;
  /** Base filter centre (Hz) for noise / texture voices. */
  baseCutoff?: number;
  /** Relative mix level (linear). */
  level: number;
  /** Reverb send (linear). */
  reverbSend: number;
  /** How many 16th-note steps the voice's held envelope spans. */
  sustainSteps: number;
  /** Tile colour for this voice. */
  color: string;
}

export const STEPS = 16;
export const PITCH_RANGE = 12;

export const CATEGORY_LABELS: Record<InstrumentCategory, string> = {
  house: 'House kit',
  synth: 'Keys & synth',
  texture: 'Perc & texture',
};

export const INSTRUMENTS: Instrument[] = [
  /* ------------------------------- house kit ------------------------------- */
  {
    id: 'kick',
    name: 'House Kick',
    short: 'KIK',
    role: 'Kick drum',
    kind: 'kick',
    category: 'house',
    pitched: true,
    baseMidi: 36,
    level: 0.62,
    reverbSend: 0.03,
    sustainSteps: 1,
    color: '#f2643f',
  },
  {
    id: 'clap',
    name: 'Hand Clap',
    short: 'CLP',
    role: 'Clap',
    kind: 'clap',
    category: 'house',
    pitched: false,
    baseCutoff: 1400,
    level: 0.44,
    reverbSend: 0.16,
    sustainSteps: 1,
    color: '#f29d38',
  },
  {
    id: 'hat',
    name: 'Closed Hat',
    short: 'CHT',
    role: 'Closed hat',
    kind: 'hat',
    category: 'house',
    pitched: false,
    baseCutoff: 9000,
    level: 0.25,
    reverbSend: 0.05,
    sustainSteps: 0.5,
    color: '#ecc84b',
  },
  {
    id: 'ohat',
    name: 'Open Hat',
    short: 'OHT',
    role: 'Open hat',
    kind: 'ohat',
    category: 'house',
    pitched: false,
    baseCutoff: 7600,
    level: 0.24,
    reverbSend: 0.12,
    sustainSteps: 1.5,
    color: '#f0b84a',
  },
  {
    id: 'acid',
    name: 'Acid Bass',
    short: 'ACD',
    role: 'Acid line',
    kind: 'acid',
    category: 'house',
    pitched: true,
    baseMidi: 33,
    level: 0.42,
    reverbSend: 0.05,
    sustainSteps: 2,
    color: '#a4c639',
  },
  {
    id: 'organ',
    name: 'House Organ',
    short: 'ORG',
    role: 'Organ stabs',
    kind: 'organ',
    category: 'house',
    pitched: true,
    baseMidi: 60,
    level: 0.32,
    reverbSend: 0.34,
    sustainSteps: 3,
    color: '#48a868',
  },
  {
    id: 'stab',
    name: 'Rave Stab',
    short: 'STB',
    role: 'Chord stab',
    kind: 'stab',
    category: 'house',
    pitched: true,
    baseMidi: 60,
    level: 0.27,
    reverbSend: 0.45,
    sustainSteps: 2,
    color: '#e56b9f',
  },
  /* ----------------------------- keys & synth ----------------------------- */
  {
    id: 'kalimba',
    name: 'Soft Kalimba',
    short: 'KAL',
    role: 'Mallet',
    kind: 'kalimba',
    category: 'synth',
    pitched: true,
    baseMidi: 69,
    level: 0.32,
    reverbSend: 0.55,
    sustainSteps: 3,
    color: '#f2b84b',
  },
  {
    id: 'bells',
    name: 'Soft Bells',
    short: 'BEL',
    role: 'Bells',
    kind: 'bells',
    category: 'synth',
    pitched: true,
    baseMidi: 67,
    level: 0.25,
    reverbSend: 0.72,
    sustainSteps: 6,
    color: '#f0d264',
  },
  {
    id: 'piano',
    name: 'Felt Piano',
    short: 'PNO',
    role: 'Keys',
    kind: 'piano',
    category: 'synth',
    pitched: true,
    baseMidi: 62,
    level: 0.33,
    reverbSend: 0.42,
    sustainSteps: 4,
    color: '#4f95b8',
  },
  {
    id: 'guitar',
    name: 'Muted Guitar',
    short: 'GTR',
    role: 'Pluck',
    kind: 'guitar',
    category: 'synth',
    pitched: true,
    baseMidi: 52,
    level: 0.32,
    reverbSend: 0.32,
    sustainSteps: 2.5,
    color: '#c88a52',
  },
  {
    id: 'pad',
    name: 'Soft Pad',
    short: 'PAD',
    role: 'Pad',
    kind: 'pad',
    category: 'synth',
    pitched: true,
    baseMidi: 48,
    level: 0.2,
    reverbSend: 0.6,
    sustainSteps: 10,
    color: '#8f7bd8',
  },
  {
    id: 'breath',
    name: 'Breath Pad',
    short: 'BRT',
    role: 'Air',
    kind: 'breath',
    category: 'synth',
    pitched: true,
    baseMidi: 55,
    level: 0.28,
    reverbSend: 0.68,
    sustainSteps: 8,
    color: '#78c2cf',
  },
  {
    id: 'drone',
    name: 'Ambient Drone',
    short: 'DRN',
    role: 'Drone',
    kind: 'drone',
    category: 'synth',
    pitched: true,
    baseMidi: 43,
    level: 0.26,
    reverbSend: 0.5,
    sustainSteps: 12,
    color: '#5d7fb5',
  },
  {
    id: 'bass',
    name: 'Lo-fi Bass',
    short: 'BAS',
    role: 'Bass',
    kind: 'bass',
    category: 'synth',
    pitched: true,
    baseMidi: 36,
    level: 0.42,
    reverbSend: 0.06,
    sustainSteps: 3,
    color: '#d0973c',
  },
  /* ---------------------------- perc & texture ---------------------------- */
  {
    id: 'rain',
    name: 'Rain Texture',
    short: 'RAN',
    role: 'Texture',
    kind: 'rain',
    category: 'texture',
    pitched: false,
    baseCutoff: 1500,
    level: 0.28,
    reverbSend: 0.6,
    sustainSteps: 2.5,
    color: '#6fb6c9',
  },
  {
    id: 'shaker',
    name: 'Subtle Shaker',
    short: 'SHK',
    role: 'Shaker',
    kind: 'shaker',
    category: 'texture',
    pitched: false,
    baseCutoff: 5800,
    level: 0.25,
    reverbSend: 0.22,
    sustainSteps: 1.5,
    color: '#c9a86a',
  },
  {
    id: 'rim',
    name: 'Rim Click',
    short: 'RIM',
    role: 'Rim',
    kind: 'rim',
    category: 'texture',
    pitched: false,
    baseCutoff: 1700,
    level: 0.3,
    reverbSend: 0.2,
    sustainSteps: 0.75,
    color: '#d77a54',
  },
];

export const DEFAULT_ROW_INSTRUMENTS: InstrumentKind[] = [
  'kick',
  'clap',
  'hat',
  'acid',
  'organ',
  'stab',
  'kalimba',
  'piano',
  'rain',
  'shaker',
];

export const ROWS = DEFAULT_ROW_INSTRUMENTS.length;
export const DEFAULT_BPM = 106;

const BY_KIND = new Map<InstrumentKind, Instrument>(INSTRUMENTS.map((instrument) => [instrument.kind, instrument]));

export function isInstrumentKind(value: unknown): value is InstrumentKind {
  return typeof value === 'string' && BY_KIND.has(value as InstrumentKind);
}

export function getInstrument(kind: InstrumentKind): Instrument {
  return BY_KIND.get(kind) ?? INSTRUMENTS[0];
}

export function instrumentsInCategory(category: InstrumentCategory): Instrument[] {
  return INSTRUMENTS.filter((instrument) => instrument.category === category);
}

export function baseNoteLabel(inst: Instrument): string {
  return inst.pitched && inst.baseMidi !== undefined ? midiToName(inst.baseMidi) : formatHz(inst.baseCutoff ?? 0);
}

export function noteFor(inst: Instrument, offset: number): string {
  if (inst.pitched && inst.baseMidi !== undefined) return midiToName(inst.baseMidi + offset);
  return formatHz(cutoffFor(inst, offset));
}

export function cutoffFor(inst: Instrument, offset: number): number {
  return (inst.baseCutoff ?? 1000) * 2 ** (offset / 12);
}

export function frequencyFor(inst: Instrument, offset: number): number {
  return midiToFreq((inst.baseMidi ?? 60) + offset);
}

export function offsetUnit(inst: Instrument, offset: number): string {
  return `${formatSigned(offset)} ${inst.pitched ? 'st' : 'tone'}`;
}

/** Human description of the resulting sound, e.g. "A4 · 440 Hz" or "1.5 kHz filter". */
export function describeOffset(inst: Instrument, offset: number): { big: string; caption: string } {
  if (inst.pitched && inst.baseMidi !== undefined) {
    return {
      big: midiToName(inst.baseMidi + offset),
      caption: formatHz(midiToFreq(inst.baseMidi + offset)),
    };
  }
  return {
    big: formatHz(cutoffFor(inst, offset)),
    caption: 'filter cutoff',
  };
}
