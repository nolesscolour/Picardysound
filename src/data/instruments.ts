import { formatHz, formatSigned, midiToFreq, midiToName } from '../audio/theory';

/** Slots for sounds you record. */
export const REC_KINDS = ['rec1', 'rec2', 'rec3', 'rec4', 'rec5', 'rec6', 'rec7', 'rec8'] as const;
export type RecKind = (typeof REC_KINDS)[number];

/** Sounds with a voice of their own in the engine. */
export type ClassicKind =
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

/** Sounds made from a recipe in `audio/patches.ts`. */
export type PatchKind =
  | 'kickBoom'
  | 'kickTechno'
  | 'kickDeep'
  | 'kickPunch'
  | 'snare'
  | 'snareTrap'
  | 'clapBig'
  | 'snap'
  | 'hatTight'
  | 'ride'
  | 'crash'
  | 'tamb'
  | 'tom'
  | 'conga'
  | 'bongo'
  | 'djembe'
  | 'cowbell'
  | 'clave'
  | 'vinyl'
  | 'riser'
  | 'bass808'
  | 'sub'
  | 'logdrum'
  | 'organbass'
  | 'reese'
  | 'pluckbass'
  | 'growl'
  | 'funkbass'
  | 'epiano'
  | 'housepiano'
  | 'dustykeys'
  | 'pluck'
  | 'marimba'
  | 'steel'
  | 'musicbox'
  | 'harp'
  | 'nylon'
  | 'supersaw'
  | 'whistle'
  | 'retrolead'
  | 'brass'
  | 'flute'
  | 'vox'
  | 'choir'
  | 'strings'
  | 'dreampad'
  | 'warmpad'
  | 'shimmer';

export type BuiltInKind = ClassicKind | PatchKind;
export type InstrumentKind = BuiltInKind | RecKind;

export type InstrumentCategory = 'yours' | 'drums' | 'perc' | 'bass' | 'keys' | 'lead' | 'pads';

/** Styles of music, for finding sounds and for one-press starters. */
export const GENRES = [
  { id: 'house', label: 'House' },
  { id: 'deep', label: 'Deep house' },
  { id: 'afro', label: 'Afro house' },
  { id: 'techno', label: 'Techno' },
  { id: 'hiphop', label: 'Hip-hop' },
  { id: 'rnb', label: 'R&B' },
  { id: 'pop', label: 'Pop' },
  { id: 'dream', label: 'Dream pop' },
  { id: 'tropical', label: 'Tropical' },
] as const;
export type GenreId = (typeof GENRES)[number]['id'];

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
  /** Where you would expect to hear it. */
  genres: GenreId[];
}

export const STEPS = 16;
export const PITCH_RANGE = 12;

export const CATEGORY_LABELS: Record<InstrumentCategory, string> = {
  yours: 'Your sounds',
  drums: 'Drums',
  perc: 'Hand percussion',
  bass: 'Bass',
  keys: 'Keys & plucks',
  lead: 'Leads & voices',
  pads: 'Pads & texture',
};

/** Colour means the kind of sound, and nothing else in the interface uses these. */
export const FAMILY_COLORS = {
  drums: '#efb26c',
  bass: '#ec7059',
  keys: '#a3abf5',
  texture: '#7dcdb9',
  yours: '#e79dc4',
} as const;

export const INSTRUMENTS: Instrument[] = [
  /* ------------------------------- house kit ------------------------------- */
  {
    id: 'kick',
    name: 'House Kick',
    short: 'KIK',
    role: 'Kick drum',
    kind: 'kick',
    category: 'drums',
    pitched: true,
    baseMidi: 36,
    level: 0.62,
    reverbSend: 0.03,
    sustainSteps: 1,
    color: FAMILY_COLORS.drums,
    genres: ['house', 'deep', 'tropical'],
  },
  {
    id: 'clap',
    name: 'Hand Clap',
    short: 'CLP',
    role: 'Clap',
    kind: 'clap',
    category: 'drums',
    pitched: false,
    baseCutoff: 1400,
    level: 0.44,
    reverbSend: 0.16,
    sustainSteps: 1,
    color: FAMILY_COLORS.drums,
    genres: ['house', 'deep', 'afro', 'rnb'],
  },
  {
    id: 'hat',
    name: 'Closed Hat',
    short: 'CHT',
    role: 'Closed hat',
    kind: 'hat',
    category: 'drums',
    pitched: false,
    baseCutoff: 9000,
    level: 0.25,
    reverbSend: 0.05,
    sustainSteps: 0.5,
    color: FAMILY_COLORS.drums,
    genres: ['house', 'pop', 'tropical'],
  },
  {
    id: 'ohat',
    name: 'Open Hat',
    short: 'OHT',
    role: 'Open hat',
    kind: 'ohat',
    category: 'drums',
    pitched: false,
    baseCutoff: 7600,
    level: 0.24,
    reverbSend: 0.12,
    sustainSteps: 1.5,
    color: FAMILY_COLORS.drums,
    genres: ['house', 'techno', 'deep'],
  },
  {
    id: 'acid',
    name: 'Acid Bass',
    short: 'ACD',
    role: 'Acid line',
    kind: 'acid',
    category: 'bass',
    pitched: true,
    baseMidi: 33,
    level: 0.42,
    reverbSend: 0.05,
    sustainSteps: 2,
    color: FAMILY_COLORS.bass,
    genres: ['techno', 'house'],
  },
  {
    id: 'organ',
    name: 'House Organ',
    short: 'ORG',
    role: 'Organ stabs',
    kind: 'organ',
    category: 'keys',
    pitched: true,
    baseMidi: 60,
    level: 0.32,
    reverbSend: 0.34,
    sustainSteps: 3,
    color: FAMILY_COLORS.keys,
    genres: ['house', 'deep'],
  },
  {
    id: 'stab',
    name: 'Rave Stab',
    short: 'STB',
    role: 'Chord stab',
    kind: 'stab',
    category: 'keys',
    pitched: true,
    baseMidi: 60,
    level: 0.27,
    reverbSend: 0.45,
    sustainSteps: 2,
    color: FAMILY_COLORS.keys,
    genres: ['techno', 'house', 'deep'],
  },
  /* ----------------------------- keys & synth ----------------------------- */
  {
    id: 'kalimba',
    name: 'Soft Kalimba',
    short: 'KAL',
    role: 'Mallet',
    kind: 'kalimba',
    category: 'keys',
    pitched: true,
    baseMidi: 69,
    level: 0.32,
    reverbSend: 0.55,
    sustainSteps: 3,
    color: FAMILY_COLORS.keys,
    genres: ['afro', 'tropical', 'dream'],
  },
  {
    id: 'bells',
    name: 'Soft Bells',
    short: 'BEL',
    role: 'Bells',
    kind: 'bells',
    category: 'keys',
    pitched: true,
    baseMidi: 67,
    level: 0.25,
    reverbSend: 0.72,
    sustainSteps: 6,
    color: FAMILY_COLORS.keys,
    genres: ['hiphop', 'dream', 'pop'],
  },
  {
    id: 'piano',
    name: 'Felt Piano',
    short: 'PNO',
    role: 'Keys',
    kind: 'piano',
    category: 'keys',
    pitched: true,
    baseMidi: 62,
    level: 0.33,
    reverbSend: 0.42,
    sustainSteps: 4,
    color: FAMILY_COLORS.keys,
    genres: ['pop', 'rnb', 'hiphop', 'dream'],
  },
  {
    id: 'guitar',
    name: 'Muted Guitar',
    short: 'GTR',
    role: 'Pluck',
    kind: 'guitar',
    category: 'keys',
    pitched: true,
    baseMidi: 52,
    level: 0.32,
    reverbSend: 0.32,
    sustainSteps: 2.5,
    color: FAMILY_COLORS.keys,
    genres: ['rnb', 'tropical', 'afro', 'dream'],
  },
  {
    id: 'pad',
    name: 'Soft Pad',
    short: 'PAD',
    role: 'Pad',
    kind: 'pad',
    category: 'pads',
    pitched: true,
    baseMidi: 48,
    level: 0.2,
    reverbSend: 0.6,
    sustainSteps: 10,
    color: FAMILY_COLORS.texture,
    genres: ['deep', 'dream', 'pop'],
  },
  {
    id: 'breath',
    name: 'Breath Pad',
    short: 'BRT',
    role: 'Air',
    kind: 'breath',
    category: 'pads',
    pitched: true,
    baseMidi: 55,
    level: 0.28,
    reverbSend: 0.68,
    sustainSteps: 8,
    color: FAMILY_COLORS.texture,
    genres: ['dream', 'afro'],
  },
  {
    id: 'drone',
    name: 'Ambient Drone',
    short: 'DRN',
    role: 'Drone',
    kind: 'drone',
    category: 'pads',
    pitched: true,
    baseMidi: 43,
    level: 0.26,
    reverbSend: 0.5,
    sustainSteps: 12,
    color: FAMILY_COLORS.texture,
    genres: ['techno', 'dream'],
  },
  {
    id: 'bass',
    name: 'Lo-fi Bass',
    short: 'BAS',
    role: 'Bass',
    kind: 'bass',
    category: 'bass',
    pitched: true,
    baseMidi: 36,
    level: 0.42,
    reverbSend: 0.06,
    sustainSteps: 3,
    color: FAMILY_COLORS.bass,
    genres: ['hiphop', 'rnb', 'deep', 'dream'],
  },
  /* ---------------------------- perc & texture ---------------------------- */
  {
    id: 'rain',
    name: 'Rain Texture',
    short: 'RAN',
    role: 'Texture',
    kind: 'rain',
    category: 'pads',
    pitched: false,
    baseCutoff: 1500,
    level: 0.28,
    reverbSend: 0.6,
    sustainSteps: 2.5,
    color: FAMILY_COLORS.texture,
    genres: ['dream', 'hiphop'],
  },
  {
    id: 'shaker',
    name: 'Subtle Shaker',
    short: 'SHK',
    role: 'Shaker',
    kind: 'shaker',
    category: 'perc',
    pitched: false,
    baseCutoff: 5800,
    level: 0.25,
    reverbSend: 0.22,
    sustainSteps: 1.5,
    color: FAMILY_COLORS.drums,
    genres: ['afro', 'house', 'tropical', 'deep'],
  },
  {
    id: 'rim',
    name: 'Rim Click',
    short: 'RIM',
    role: 'Rim',
    kind: 'rim',
    category: 'perc',
    pitched: false,
    baseCutoff: 1700,
    level: 0.3,
    reverbSend: 0.2,
    sustainSteps: 0.75,
    color: FAMILY_COLORS.drums,
    genres: ['afro', 'techno', 'rnb'],
  },
  /* ---------------- made from recipes: see audio/patches.ts --------------- */
  // Order is part of the share format. Only ever append.
  { id: 'kickBoom', kind: 'kickBoom', name: 'Boom Kick', short: 'BOM', role: 'Long, deep kick', category: 'drums', pitched: false, baseCutoff: 50, level: 0.663, reverbSend: 0.03, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['hiphop', 'rnb', 'pop'] },
  { id: 'kickTechno', kind: 'kickTechno', name: 'Techno Kick', short: 'TKK', role: 'Hard kick', category: 'drums', pitched: false, baseCutoff: 49, level: 0.51, reverbSend: 0.05, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['techno'] },
  { id: 'kickDeep', kind: 'kickDeep', name: 'Deep Kick', short: 'DPK', role: 'Round kick', category: 'drums', pitched: false, baseCutoff: 52, level: 0.868, reverbSend: 0.04, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['deep', 'afro', 'tropical'] },
  { id: 'kickPunch', kind: 'kickPunch', name: 'Punch Kick', short: 'PUN', role: 'Tight kick', category: 'drums', pitched: false, baseCutoff: 58, level: 0.645, reverbSend: 0.03, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['hiphop', 'pop', 'dream'] },
  { id: 'snare', kind: 'snare', name: 'Studio Snare', short: 'SNR', role: 'Snare', category: 'drums', pitched: false, baseCutoff: 185, level: 0.259, reverbSend: 0.14, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['pop', 'rnb', 'dream', 'hiphop'] },
  { id: 'snareTrap', kind: 'snareTrap', name: 'Trap Snare', short: 'TSN', role: 'Snappy snare', category: 'drums', pitched: false, baseCutoff: 210, level: 0.182, reverbSend: 0.12, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['hiphop'] },
  { id: 'clapBig', kind: 'clapBig', name: 'Big Clap', short: 'BCL', role: 'Wide clap', category: 'drums', pitched: false, baseCutoff: 1300, level: 0.671, reverbSend: 0.22, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['house', 'techno', 'pop'] },
  { id: 'snap', kind: 'snap', name: 'Finger Snap', short: 'SNP', role: 'Snap', category: 'drums', pitched: false, baseCutoff: 1600, level: 0.563, reverbSend: 0.2, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['rnb', 'pop', 'tropical'] },
  { id: 'hatTight', kind: 'hatTight', name: 'Tight Hat', short: 'THT', role: 'Crisp hat', category: 'drums', pitched: false, baseCutoff: 9000, level: 0.201, reverbSend: 0.03, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['hiphop', 'techno', 'deep', 'rnb'] },
  { id: 'ride', kind: 'ride', name: 'Ride Cymbal', short: 'RID', role: 'Ride', category: 'drums', pitched: false, baseCutoff: 410, level: 0.234, reverbSend: 0.12, sustainSteps: 2, color: FAMILY_COLORS.drums, genres: ['techno', 'house', 'deep'] },
  { id: 'crash', kind: 'crash', name: 'Crash', short: 'CRS', role: 'Cymbal', category: 'drums', pitched: false, baseCutoff: 370, level: 0.116, reverbSend: 0.3, sustainSteps: 4, color: FAMILY_COLORS.drums, genres: ['pop', 'dream', 'house'] },
  { id: 'tamb', kind: 'tamb', name: 'Tambourine', short: 'TMB', role: 'Shake', category: 'drums', pitched: false, baseCutoff: 8000, level: 0.239, reverbSend: 0.14, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['pop', 'house', 'tropical'] },
  { id: 'tom', kind: 'tom', name: 'Low Tom', short: 'TOM', role: 'Tom', category: 'drums', pitched: false, baseCutoff: 98, level: 0.392, reverbSend: 0.14, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['techno', 'afro', 'pop'] },
  { id: 'conga', kind: 'conga', name: 'Conga', short: 'CNG', role: 'Hand drum', category: 'perc', pitched: false, baseCutoff: 232, level: 0.267, reverbSend: 0.14, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['afro', 'tropical', 'deep', 'house'] },
  { id: 'bongo', kind: 'bongo', name: 'Bongo', short: 'BNG', role: 'Small hand drum', category: 'perc', pitched: false, baseCutoff: 390, level: 0.299, reverbSend: 0.13, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['afro', 'tropical'] },
  { id: 'djembe', kind: 'djembe', name: 'Djembe', short: 'DJM', role: 'Big hand drum', category: 'perc', pitched: false, baseCutoff: 118, level: 0.274, reverbSend: 0.16, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['afro'] },
  { id: 'cowbell', kind: 'cowbell', name: 'Cowbell', short: 'COW', role: 'Bell', category: 'perc', pitched: false, baseCutoff: 548, level: 0.311, reverbSend: 0.12, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['house', 'afro', 'hiphop'] },
  { id: 'clave', kind: 'clave', name: 'Clave', short: 'CLV', role: 'Wood click', category: 'perc', pitched: false, baseCutoff: 2450, level: 0.136, reverbSend: 0.2, sustainSteps: 1, color: FAMILY_COLORS.drums, genres: ['afro', 'tropical', 'deep'] },
  { id: 'vinyl', kind: 'vinyl', name: 'Vinyl Crackle', short: 'VNL', role: 'Dust', category: 'pads', pitched: false, baseCutoff: 900, level: 0.083, reverbSend: 0.05, sustainSteps: 6, color: FAMILY_COLORS.texture, genres: ['hiphop', 'rnb', 'deep'] },
  { id: 'riser', kind: 'riser', name: 'Riser', short: 'RSR', role: 'Noise that climbs', category: 'pads', pitched: false, baseCutoff: 420, level: 0.208, reverbSend: 0.35, sustainSteps: 16, color: FAMILY_COLORS.texture, genres: ['house', 'techno', 'pop'] },
  { id: 'bass808', kind: 'bass808', name: '808 Bass', short: '808', role: 'Long, sliding bass', category: 'bass', pitched: true, baseMidi: 33, level: 0.377, reverbSend: 0.02, sustainSteps: 4, color: FAMILY_COLORS.bass, genres: ['hiphop', 'rnb', 'pop'] },
  { id: 'sub', kind: 'sub', name: 'Sub Bass', short: 'SUB', role: 'Clean, low bass', category: 'bass', pitched: true, baseMidi: 33, level: 0.431, reverbSend: 0.02, sustainSteps: 3, color: FAMILY_COLORS.bass, genres: ['deep', 'rnb', 'techno', 'dream'] },
  { id: 'logdrum', kind: 'logdrum', name: 'Log Drum', short: 'LOG', role: 'Afro bass drum', category: 'bass', pitched: true, baseMidi: 38, level: 0.393, reverbSend: 0.06, sustainSteps: 2, color: FAMILY_COLORS.bass, genres: ['afro'] },
  { id: 'organbass', kind: 'organbass', name: 'Organ Bass', short: 'OBS', role: 'Deep house bass', category: 'bass', pitched: true, baseMidi: 36, level: 0.293, reverbSend: 0.05, sustainSteps: 2, color: FAMILY_COLORS.bass, genres: ['deep', 'house'] },
  { id: 'reese', kind: 'reese', name: 'Reese Bass', short: 'RSE', role: 'Thick, moving bass', category: 'bass', pitched: true, baseMidi: 33, level: 0.305, reverbSend: 0.05, sustainSteps: 4, color: FAMILY_COLORS.bass, genres: ['techno'] },
  { id: 'pluckbass', kind: 'pluckbass', name: 'Pluck Bass', short: 'PLB', role: 'Short, bouncy bass', category: 'bass', pitched: true, baseMidi: 36, level: 0.26, reverbSend: 0.05, sustainSteps: 1.5, color: FAMILY_COLORS.bass, genres: ['house', 'tropical', 'pop'] },
  { id: 'growl', kind: 'growl', name: 'Growl Bass', short: 'GRW', role: 'Rough bass', category: 'bass', pitched: true, baseMidi: 33, level: 0.208, reverbSend: 0.04, sustainSteps: 2, color: FAMILY_COLORS.bass, genres: ['techno', 'hiphop'] },
  { id: 'funkbass', kind: 'funkbass', name: 'Funk Bass', short: 'FNK', role: 'Finger bass', category: 'bass', pitched: true, baseMidi: 36, level: 0.258, reverbSend: 0.05, sustainSteps: 2, color: FAMILY_COLORS.bass, genres: ['rnb', 'pop', 'house'] },
  { id: 'epiano', kind: 'epiano', name: 'Electric Piano', short: 'EPN', role: 'Soft keys', category: 'keys', pitched: true, baseMidi: 60, level: 0.188, reverbSend: 0.3, sustainSteps: 5, color: FAMILY_COLORS.keys, genres: ['rnb', 'deep', 'hiphop'] },
  { id: 'housepiano', kind: 'housepiano', name: 'House Piano', short: 'HPN', role: 'Bright keys', category: 'keys', pitched: true, baseMidi: 60, level: 0.25, reverbSend: 0.28, sustainSteps: 3, color: FAMILY_COLORS.keys, genres: ['house', 'pop'] },
  { id: 'dustykeys', kind: 'dustykeys', name: 'Dusty Keys', short: 'DST', role: 'Worn tape keys', category: 'keys', pitched: true, baseMidi: 60, level: 0.239, reverbSend: 0.24, sustainSteps: 4, color: FAMILY_COLORS.keys, genres: ['hiphop', 'rnb'] },
  { id: 'pluck', kind: 'pluck', name: 'Bright Pluck', short: 'PLK', role: 'Pluck', category: 'keys', pitched: true, baseMidi: 64, level: 0.356, reverbSend: 0.4, sustainSteps: 2, color: FAMILY_COLORS.keys, genres: ['deep', 'techno', 'pop', 'tropical'] },
  { id: 'marimba', kind: 'marimba', name: 'Marimba', short: 'MAR', role: 'Wood mallet', category: 'keys', pitched: true, baseMidi: 62, level: 0.371, reverbSend: 0.3, sustainSteps: 2, color: FAMILY_COLORS.keys, genres: ['tropical', 'afro'] },
  { id: 'steel', kind: 'steel', name: 'Steel Drum', short: 'STL', role: 'Island mallet', category: 'keys', pitched: true, baseMidi: 67, level: 0.258, reverbSend: 0.34, sustainSteps: 3, color: FAMILY_COLORS.keys, genres: ['tropical'] },
  { id: 'musicbox', kind: 'musicbox', name: 'Music Box', short: 'MBX', role: 'Tiny bells', category: 'keys', pitched: true, baseMidi: 76, level: 0.25, reverbSend: 0.5, sustainSteps: 4, color: FAMILY_COLORS.keys, genres: ['dream', 'pop'] },
  { id: 'harp', kind: 'harp', name: 'Harp', short: 'HRP', role: 'Plucked strings', category: 'keys', pitched: true, baseMidi: 64, level: 0.32, reverbSend: 0.5, sustainSteps: 4, color: FAMILY_COLORS.keys, genres: ['dream', 'tropical', 'rnb'] },
  { id: 'nylon', kind: 'nylon', name: 'Nylon Guitar', short: 'NYL', role: 'Soft guitar', category: 'keys', pitched: true, baseMidi: 57, level: 0.35, reverbSend: 0.3, sustainSteps: 3, color: FAMILY_COLORS.keys, genres: ['tropical', 'afro', 'rnb', 'hiphop'] },
  { id: 'supersaw', kind: 'supersaw', name: 'Supersaw', short: 'SSW', role: 'Huge lead', category: 'lead', pitched: true, baseMidi: 64, level: 0.173, reverbSend: 0.35, sustainSteps: 3, color: FAMILY_COLORS.keys, genres: ['pop', 'techno', 'house'] },
  { id: 'whistle', kind: 'whistle', name: 'Whistle Lead', short: 'WHI', role: 'Smooth lead', category: 'lead', pitched: true, baseMidi: 74, level: 0.136, reverbSend: 0.32, sustainSteps: 3, color: FAMILY_COLORS.keys, genres: ['hiphop', 'rnb'] },
  { id: 'retrolead', kind: 'retrolead', name: 'Retro Lead', short: 'RTR', role: 'Square lead', category: 'lead', pitched: true, baseMidi: 67, level: 0.167, reverbSend: 0.25, sustainSteps: 2, color: FAMILY_COLORS.keys, genres: ['dream', 'pop', 'techno'] },
  { id: 'brass', kind: 'brass', name: 'Brass', short: 'BRS', role: 'Horn stab', category: 'lead', pitched: true, baseMidi: 58, level: 0.261, reverbSend: 0.25, sustainSteps: 2, color: FAMILY_COLORS.keys, genres: ['hiphop', 'pop', 'afro'] },
  { id: 'flute', kind: 'flute', name: 'Flute', short: 'FLT', role: 'Wind', category: 'lead', pitched: true, baseMidi: 72, level: 0.16, reverbSend: 0.38, sustainSteps: 4, color: FAMILY_COLORS.keys, genres: ['afro', 'tropical', 'deep', 'hiphop'] },
  { id: 'vox', kind: 'vox', name: 'Vocal Chop', short: 'VOX', role: 'Sung “ah”', category: 'lead', pitched: true, baseMidi: 62, level: 0.555, reverbSend: 0.4, sustainSteps: 2, color: FAMILY_COLORS.keys, genres: ['house', 'deep', 'pop', 'tropical'] },
  { id: 'choir', kind: 'choir', name: 'Choir', short: 'CHR', role: 'Voices', category: 'pads', pitched: true, baseMidi: 55, level: 0.191, reverbSend: 0.6, sustainSteps: 8, color: FAMILY_COLORS.texture, genres: ['dream', 'afro', 'hiphop'] },
  { id: 'strings', kind: 'strings', name: 'Strings', short: 'STR', role: 'String section', category: 'pads', pitched: true, baseMidi: 57, level: 0.144, reverbSend: 0.5, sustainSteps: 8, color: FAMILY_COLORS.texture, genres: ['pop', 'rnb', 'house'] },
  { id: 'dreampad', kind: 'dreampad', name: 'Dream Pad', short: 'DRP', role: 'Drifting pad', category: 'pads', pitched: true, baseMidi: 55, level: 0.144, reverbSend: 0.7, sustainSteps: 10, color: FAMILY_COLORS.texture, genres: ['dream', 'deep'] },
  { id: 'warmpad', kind: 'warmpad', name: 'Warm Pad', short: 'WRM', role: 'Low, warm pad', category: 'pads', pitched: true, baseMidi: 52, level: 0.173, reverbSend: 0.5, sustainSteps: 10, color: FAMILY_COLORS.texture, genres: ['deep', 'afro', 'rnb', 'techno'] },
  { id: 'shimmer', kind: 'shimmer', name: 'Shimmer Pad', short: 'SHM', role: 'Glassy pad', category: 'pads', pitched: true, baseMidi: 60, level: 0.142, reverbSend: 0.75, sustainSteps: 10, color: FAMILY_COLORS.texture, genres: ['dream', 'pop'] },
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

/** One entry per slot, always there. `nameRecording` fills in the name and note of what was recorded. */
const RECORDINGS: Instrument[] = REC_KINDS.map((kind, index) => ({
  id: kind,
  name: 'Missing sound',
  short: `ME${index + 1}`,
  role: 'Recorded',
  kind,
  category: 'yours',
  pitched: false,
  level: 0.5,
  reverbSend: 0.14,
  sustainSteps: 3,
  color: FAMILY_COLORS.yours,
  genres: [],
}));

/** Everything that can sit on a row, layer or pad. Share links only know `INSTRUMENTS`. */
export const ALL_INSTRUMENTS: Instrument[] = [...INSTRUMENTS, ...RECORDINGS];

const BY_KIND = new Map<InstrumentKind, Instrument>(ALL_INSTRUMENTS.map((instrument) => [instrument.kind, instrument]));

export function isRecKind(value: unknown): value is RecKind {
  return (REC_KINDS as readonly unknown[]).includes(value);
}

export function nameRecording(kind: RecKind, recording: { name: string; note: number | null } | null): void {
  const inst = BY_KIND.get(kind)!;
  inst.name = recording?.name || 'Missing sound';
  inst.pitched = recording !== null && recording.note !== null;
  inst.baseMidi = recording?.note ?? undefined;
}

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

/** A note name, or how far a drum is tuned from its original. */
export function noteFor(inst: Instrument, offset: number): string {
  if (inst.pitched && inst.baseMidi !== undefined) return midiToName(inst.baseMidi + offset);
  return formatSigned(offset);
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
