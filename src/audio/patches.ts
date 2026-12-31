import type { PatchKind } from '../data/instruments';

/** One layer of tone. Frequencies are multiples of the note played. */
export interface PatchTone {
  wave: OscillatorType;
  gain: number;
  ratio?: number;
  /** Cents away from the note. */
  detune?: number;
  /** Copies spread `spread` cents apart, for a wide, thick sound. */
  copies?: number;
  spread?: number;
  /** Dies away on its own, in seconds, whatever the rest does. */
  decay?: number;
  /** Bends this tone with another, for glassy and metallic sounds. */
  fm?: { ratio: number; depth: number; decay: number; rest?: number };
}

export interface PatchNoise {
  gain: number;
  type: BiquadFilterType;
  /** Hertz. Drums that are tuned move it too. */
  freq: number;
  q?: number;
  attack?: number;
  /** Seconds. Missing means it lasts as long as the note. */
  decay?: number;
  /** Seconds after the note begins. */
  at?: number;
  /** Hertz it sweeps to over the note. */
  to?: number;
}

/** A recipe for a sound. The engine plays all of them with the same voice. */
export interface Patch {
  tones?: PatchTone[];
  noises?: PatchNoise[];
  /** Starts this many times higher and falls to the note. */
  drop?: { from: number; time: number };
  /** Multiples of the note, sweeping from one to the other. `low` and `high` keep it sensible, in hertz. */
  filter?: { type?: BiquadFilterType; from: number; to: number; time: number; q?: number; low?: number; high?: number };
  /** Fixed bumps that make a vowel: hertz, sharpness, loudness. */
  vowel?: [number, number, number][];
  attack: number;
  decay: number;
  /** Loudness it settles on. 0 is a hit that dies away by itself. */
  rest: number;
  release?: number;
  drive?: number;
  vibrato?: { rate: number; cents: number; after?: number };
  /** Loudness wobble. */
  tremolo?: { rate: number; depth: number };
}

export const PATCHES: Record<PatchKind, Patch> = {
  /* ---------------------------------- drums --------------------------------- */
  kickBoom: { tones: [{ wave: 'sine', gain: 1 }], noises: [{ gain: 0.05, type: 'highpass', freq: 2200, decay: 0.01 }], drop: { from: 3.2, time: 0.045 }, attack: 0.002, decay: 0.72, rest: 0, drive: 1.6 },
  kickTechno: {
    tones: [{ wave: 'sine', gain: 1 }, { wave: 'triangle', gain: 0.22, decay: 0.07 }],
    noises: [{ gain: 0.16, type: 'highpass', freq: 3000, decay: 0.012 }],
    drop: { from: 5.2, time: 0.05 }, attack: 0.001, decay: 0.3, rest: 0, drive: 5,
  },
  kickDeep: { tones: [{ wave: 'sine', gain: 1 }], drop: { from: 2.4, time: 0.05 }, filter: { from: 8, to: 5, time: 0.1 }, attack: 0.005, decay: 0.34, rest: 0, drive: 1.2 },
  kickPunch: {
    tones: [{ wave: 'sine', gain: 1 }, { wave: 'triangle', gain: 0.3, ratio: 2, decay: 0.05 }],
    noises: [{ gain: 0.22, type: 'bandpass', freq: 3600, q: 0.8, decay: 0.016 }],
    drop: { from: 3.6, time: 0.028 }, attack: 0.001, decay: 0.2, rest: 0, drive: 3,
  },
  snare: {
    tones: [{ wave: 'triangle', gain: 0.55, decay: 0.12 }, { wave: 'sine', gain: 0.32, ratio: 1.78, decay: 0.07 }],
    noises: [{ gain: 0.62, type: 'highpass', freq: 1500, decay: 0.17 }],
    drop: { from: 1.5, time: 0.02 }, attack: 0.001, decay: 0.2, rest: 0,
  },
  snareTrap: {
    tones: [{ wave: 'triangle', gain: 0.5, decay: 0.09 }],
    noises: [{ gain: 0.55, type: 'bandpass', freq: 2600, q: 0.7, decay: 0.24 }, { gain: 0.4, type: 'highpass', freq: 6000, decay: 0.12 }],
    drop: { from: 1.9, time: 0.025 }, attack: 0.001, decay: 0.26, rest: 0, drive: 2,
  },
  clapBig: {
    noises: [
      { gain: 0.5, type: 'bandpass', freq: 1250, q: 1.4, decay: 0.012 },
      { gain: 0.5, type: 'bandpass', freq: 1250, q: 1.4, decay: 0.012, at: 0.011 },
      { gain: 0.5, type: 'bandpass', freq: 1250, q: 1.4, decay: 0.012, at: 0.023 },
      { gain: 0.95, type: 'bandpass', freq: 1450, q: 0.9, decay: 0.3, at: 0.034 },
      { gain: 0.22, type: 'highpass', freq: 5200, decay: 0.16, at: 0.034 },
    ],
    attack: 0.001, decay: 0.34, rest: 0,
  },
  snap: {
    tones: [{ wave: 'sine', gain: 0.26, decay: 0.02 }],
    noises: [{ gain: 0.85, type: 'bandpass', freq: 2350, q: 3.4, decay: 0.045 }, { gain: 0.25, type: 'bandpass', freq: 3900, q: 2, decay: 0.09, at: 0.006 }],
    attack: 0.001, decay: 0.1, rest: 0,
  },
  hatTight: { noises: [{ gain: 0.7, type: 'highpass', freq: 8800, decay: 0.028 }, { gain: 0.24, type: 'bandpass', freq: 10500, q: 3, decay: 0.02 }], attack: 0.001, decay: 0.04, rest: 0 },
  ride: {
    tones: [{ wave: 'square', gain: 0.055 }, { wave: 'square', gain: 0.05, ratio: 1.483 }, { wave: 'square', gain: 0.045, ratio: 1.932 }, { wave: 'square', gain: 0.04, ratio: 2.546 }],
    noises: [{ gain: 0.16, type: 'highpass', freq: 7600, decay: 0.42 }],
    filter: { type: 'highpass', from: 7, to: 7, time: 0.1, low: 4200, high: 8000 }, attack: 0.001, decay: 0.6, rest: 0,
  },
  crash: {
    tones: [{ wave: 'square', gain: 0.03 }, { wave: 'square', gain: 0.03, ratio: 1.34 }, { wave: 'square', gain: 0.03, ratio: 1.79 }],
    noises: [{ gain: 0.5, type: 'highpass', freq: 4200, decay: 1.5 }, { gain: 0.24, type: 'bandpass', freq: 7600, q: 0.7, decay: 0.8 }],
    filter: { type: 'highpass', from: 8, to: 8, time: 0.1, low: 3400, high: 7000 }, attack: 0.002, decay: 1.6, rest: 0,
  },
  tamb: {
    noises: [{ gain: 0.5, type: 'highpass', freq: 7200, decay: 0.05 }, { gain: 0.42, type: 'bandpass', freq: 9400, q: 4, decay: 0.13 }, { gain: 0.24, type: 'highpass', freq: 8200, decay: 0.05, at: 0.028 }],
    attack: 0.002, decay: 0.15, rest: 0,
  },
  tom: { tones: [{ wave: 'sine', gain: 0.9 }, { wave: 'triangle', gain: 0.18, ratio: 1.5, decay: 0.08 }], noises: [{ gain: 0.08, type: 'bandpass', freq: 900, decay: 0.03 }], drop: { from: 1.7, time: 0.05 }, attack: 0.002, decay: 0.36, rest: 0 },

  /* ------------------------------- percussion ------------------------------- */
  conga: { tones: [{ wave: 'sine', gain: 0.8 }, { wave: 'sine', gain: 0.22, ratio: 1.6, decay: 0.05 }], noises: [{ gain: 0.2, type: 'bandpass', freq: 1700, q: 1.2, decay: 0.014 }], drop: { from: 1.28, time: 0.02 }, attack: 0.001, decay: 0.24, rest: 0 },
  bongo: { tones: [{ wave: 'sine', gain: 0.75 }, { wave: 'triangle', gain: 0.2, ratio: 2.1, decay: 0.03 }], noises: [{ gain: 0.24, type: 'bandpass', freq: 2600, q: 1.4, decay: 0.01 }], drop: { from: 1.2, time: 0.012 }, attack: 0.001, decay: 0.13, rest: 0 },
  djembe: { tones: [{ wave: 'sine', gain: 0.9 }, { wave: 'sine', gain: 0.3, ratio: 2.3, decay: 0.07 }], noises: [{ gain: 0.34, type: 'bandpass', freq: 1300, q: 0.8, decay: 0.03 }], drop: { from: 1.5, time: 0.03 }, attack: 0.001, decay: 0.28, rest: 0 },
  cowbell: { tones: [{ wave: 'square', gain: 0.24 }, { wave: 'square', gain: 0.24, ratio: 1.481 }], filter: { type: 'bandpass', from: 1.7, to: 1.6, time: 0.1, q: 2.4 }, attack: 0.001, decay: 0.26, rest: 0 },
  clave: { tones: [{ wave: 'sine', gain: 0.8 }, { wave: 'sine', gain: 0.14, ratio: 2.7, decay: 0.02 }], attack: 0.001, decay: 0.07, rest: 0 },
  vinyl: { noises: [{ gain: 0.16, type: 'highpass', freq: 3200 }, { gain: 0.3, type: 'bandpass', freq: 900, q: 0.4 }], attack: 0.03, decay: 0.2, rest: 0.8, release: 0.3 },
  riser: { noises: [{ gain: 0.6, type: 'bandpass', freq: 420, to: 7800, q: 1.6 }], attack: 0.9, decay: 0.1, rest: 1, release: 0.08 },

  /* ---------------------------------- bass ---------------------------------- */
  bass808: { tones: [{ wave: 'sine', gain: 1 }, { wave: 'triangle', gain: 0.14, ratio: 2, decay: 0.2 }], drop: { from: 2.2, time: 0.035 }, attack: 0.003, decay: 1.1, rest: 0.62, release: 0.2, drive: 2.6 },
  sub: { tones: [{ wave: 'sine', gain: 1 }, { wave: 'sine', gain: 0.1, ratio: 2 }], attack: 0.012, decay: 0.2, rest: 0.85, release: 0.09 },
  logdrum: { tones: [{ wave: 'sine', gain: 1, fm: { ratio: 1, depth: 2.4, decay: 0.09, rest: 0.25 } }, { wave: 'sine', gain: 0.24, ratio: 3, decay: 0.05 }], noises: [{ gain: 0.1, type: 'bandpass', freq: 1300, q: 1.2, decay: 0.012 }], drop: { from: 1.6, time: 0.03 }, attack: 0.002, decay: 0.55, rest: 0, drive: 2.2 },
  organbass: { tones: [{ wave: 'sine', gain: 0.8 }, { wave: 'sine', gain: 0.46, ratio: 2 }, { wave: 'sine', gain: 0.2, ratio: 3, decay: 0.16 }, { wave: 'sine', gain: 0.1, ratio: 6, decay: 0.03 }], attack: 0.004, decay: 0.22, rest: 0.55, release: 0.07, drive: 1.4 },
  reese: { tones: [{ wave: 'sawtooth', gain: 0.4, copies: 3, spread: 22 }, { wave: 'sine', gain: 0.5 }], filter: { from: 7, to: 5, time: 0.4, q: 1.2, low: 240, high: 1300 }, attack: 0.012, decay: 0.3, rest: 0.8, release: 0.12 },
  pluckbass: { tones: [{ wave: 'sawtooth', gain: 0.5 }, { wave: 'square', gain: 0.25 }, { wave: 'sine', gain: 0.4 }], filter: { from: 22, to: 3, time: 0.13, q: 3, low: 160, high: 4200 }, attack: 0.002, decay: 0.24, rest: 0.3, release: 0.08 },
  growl: { tones: [{ wave: 'sawtooth', gain: 0.5, fm: { ratio: 0.5, depth: 1.8, decay: 0.5, rest: 0.7 } }, { wave: 'sine', gain: 0.4 }], filter: { type: 'lowpass', from: 4, to: 14, time: 0.22, q: 5, low: 200, high: 2600 }, attack: 0.005, decay: 0.2, rest: 0.8, release: 0.08, drive: 3 },
  funkbass: { tones: [{ wave: 'sawtooth', gain: 0.4 }, { wave: 'triangle', gain: 0.55 }], noises: [{ gain: 0.1, type: 'bandpass', freq: 2400, decay: 0.012 }], filter: { from: 14, to: 5, time: 0.09, q: 2.2, low: 260, high: 3000 }, attack: 0.002, decay: 0.3, rest: 0.42, release: 0.06, drive: 1.6 },

  /* ------------------------------ keys & plucks ----------------------------- */
  epiano: { tones: [{ wave: 'sine', gain: 0.75, fm: { ratio: 1, depth: 0.7, decay: 0.7, rest: 0.18 } }, { wave: 'sine', gain: 0.16, ratio: 14, decay: 0.05 }, { wave: 'sine', gain: 0.12, ratio: 2, decay: 0.5 }], attack: 0.003, decay: 1.5, rest: 0.26, release: 0.22, tremolo: { rate: 4.6, depth: 0.12 } },
  housepiano: { tones: [{ wave: 'triangle', gain: 0.5 }, { wave: 'sawtooth', gain: 0.17, copies: 2, spread: 9 }, { wave: 'sine', gain: 0.2, ratio: 2, decay: 0.4 }, { wave: 'sine', gain: 0.12, ratio: 4, decay: 0.16 }], noises: [{ gain: 0.07, type: 'bandpass', freq: 3200, decay: 0.014 }], filter: { from: 12, to: 4.5, time: 0.35, low: 900, high: 7000 }, attack: 0.002, decay: 0.7, rest: 0.2, release: 0.14 },
  dustykeys: { tones: [{ wave: 'triangle', gain: 0.6, fm: { ratio: 2, depth: 0.35, decay: 0.3, rest: 0.1 } }, { wave: 'sine', gain: 0.24, ratio: 0.5 }], noises: [{ gain: 0.03, type: 'lowpass', freq: 1400 }], filter: { from: 6, to: 3.4, time: 0.5, low: 500, high: 2400 }, attack: 0.005, decay: 0.9, rest: 0.3, release: 0.2, vibrato: { rate: 1.1, cents: 13 } },
  pluck: { tones: [{ wave: 'sawtooth', gain: 0.32, copies: 3, spread: 12 }, { wave: 'square', gain: 0.12, ratio: 0.5 }], filter: { from: 16, to: 2.4, time: 0.17, q: 2, low: 320, high: 9000 }, attack: 0.002, decay: 0.28, rest: 0.22, release: 0.12 },
  marimba: { tones: [{ wave: 'sine', gain: 0.8, decay: 0.42 }, { wave: 'sine', gain: 0.2, ratio: 3.93, decay: 0.09 }, { wave: 'sine', gain: 0.07, ratio: 9.2, decay: 0.03 }], attack: 0.002, decay: 0.45, rest: 0 },
  steel: { tones: [{ wave: 'sine', gain: 0.6, fm: { ratio: 1.41, depth: 0.55, decay: 0.1 } }, { wave: 'sine', gain: 0.34, ratio: 2, decay: 0.55 }, { wave: 'sine', gain: 0.16, ratio: 3.01, decay: 0.26 }], attack: 0.004, decay: 0.75, rest: 0, vibrato: { rate: 5.6, cents: 7 } },
  musicbox: { tones: [{ wave: 'sine', gain: 0.6, decay: 1 }, { wave: 'sine', gain: 0.24, ratio: 3, decay: 0.32 }, { wave: 'sine', gain: 0.1, ratio: 6.7, decay: 0.09 }], attack: 0.001, decay: 1.1, rest: 0 },
  harp: { tones: [{ wave: 'triangle', gain: 0.62, decay: 1.2 }, { wave: 'sine', gain: 0.24, ratio: 2, decay: 0.6 }, { wave: 'sine', gain: 0.1, ratio: 3, decay: 0.28 }], filter: { from: 11, to: 3, time: 0.5, low: 700, high: 6000 }, attack: 0.002, decay: 1.3, rest: 0 },
  nylon: { tones: [{ wave: 'triangle', gain: 0.6, decay: 0.9 }, { wave: 'sawtooth', gain: 0.12, decay: 0.3 }, { wave: 'sine', gain: 0.18, ratio: 2, decay: 0.4 }], noises: [{ gain: 0.09, type: 'bandpass', freq: 1900, decay: 0.012 }], filter: { from: 9, to: 2.6, time: 0.3, low: 500, high: 4600 }, attack: 0.002, decay: 0.95, rest: 0 },

  /* ----------------------------- leads & voices ----------------------------- */
  supersaw: { tones: [{ wave: 'sawtooth', gain: 0.62, copies: 5, spread: 15 }, { wave: 'sawtooth', gain: 0.12, ratio: 0.5 }], filter: { from: 13, to: 9, time: 0.3, low: 1500, high: 9500 }, attack: 0.008, decay: 0.25, rest: 0.75, release: 0.2 },
  whistle: { tones: [{ wave: 'sine', gain: 0.7 }, { wave: 'triangle', gain: 0.16 }], attack: 0.02, decay: 0.12, rest: 0.85, release: 0.1, vibrato: { rate: 5.3, cents: 16, after: 0.18 } },
  retrolead: { tones: [{ wave: 'square', gain: 0.32 }, { wave: 'square', gain: 0.18, detune: 8 }], filter: { from: 9, to: 6, time: 0.2, q: 1.4, low: 900, high: 6500 }, attack: 0.004, decay: 0.14, rest: 0.7, release: 0.08, vibrato: { rate: 5.8, cents: 11, after: 0.25 } },
  brass: { tones: [{ wave: 'sawtooth', gain: 0.45, copies: 3, spread: 10 }], filter: { from: 2.2, to: 7, time: 0.07, q: 1, low: 400, high: 4600 }, attack: 0.022, decay: 0.2, rest: 0.72, release: 0.1 },
  flute: { tones: [{ wave: 'sine', gain: 0.62 }, { wave: 'triangle', gain: 0.18 }, { wave: 'sine', gain: 0.1, ratio: 2 }], noises: [{ gain: 0.05, type: 'bandpass', freq: 2600, q: 0.7 }], attack: 0.05, decay: 0.14, rest: 0.8, release: 0.14, vibrato: { rate: 4.9, cents: 9, after: 0.3 } },
  vox: { tones: [{ wave: 'sawtooth', gain: 0.6, copies: 2, spread: 11 }], noises: [{ gain: 0.05, type: 'bandpass', freq: 3000, decay: 0.03 }], vowel: [[760, 7, 1], [1220, 9, 0.62], [2650, 9, 0.26]], drop: { from: 0.94, time: 0.05 }, attack: 0.014, decay: 0.2, rest: 0.62, release: 0.09, vibrato: { rate: 5.4, cents: 12, after: 0.2 } },
  choir: { tones: [{ wave: 'sawtooth', gain: 0.5, copies: 4, spread: 19 }], noises: [{ gain: 0.02, type: 'bandpass', freq: 2400 }], vowel: [[430, 5, 1], [860, 6, 0.6], [2500, 7, 0.18]], attack: 0.24, decay: 0.4, rest: 0.85, release: 0.7, vibrato: { rate: 4.7, cents: 8 } },

  /* ------------------------------ pads & texture ----------------------------- */
  strings: { tones: [{ wave: 'sawtooth', gain: 0.5, copies: 4, spread: 13 }], filter: { from: 4, to: 6.5, time: 0.6, low: 700, high: 4200 }, attack: 0.16, decay: 0.4, rest: 0.85, release: 0.5, vibrato: { rate: 5.2, cents: 6 } },
  dreampad: { tones: [{ wave: 'triangle', gain: 0.42, copies: 3, spread: 16 }, { wave: 'sine', gain: 0.18, ratio: 2, detune: 7 }, { wave: 'sawtooth', gain: 0.08, copies: 2, spread: 24 }], filter: { from: 2.4, to: 6, time: 1.6, low: 420, high: 3000 }, attack: 0.36, decay: 0.7, rest: 0.8, release: 1.4, vibrato: { rate: 0.55, cents: 14 } },
  warmpad: { tones: [{ wave: 'sawtooth', gain: 0.36, copies: 3, spread: 11 }, { wave: 'sine', gain: 0.3, ratio: 0.5 }], filter: { from: 2.6, to: 3.6, time: 1.2, low: 300, high: 1500 }, attack: 0.28, decay: 0.6, rest: 0.8, release: 1.1 },
  shimmer: { tones: [{ wave: 'sine', gain: 0.4, copies: 2, spread: 10 }, { wave: 'triangle', gain: 0.2, ratio: 2, copies: 2, spread: 14 }, { wave: 'sine', gain: 0.12, ratio: 4, detune: 5 }], noises: [{ gain: 0.02, type: 'highpass', freq: 6000 }], attack: 0.3, decay: 0.7, rest: 0.8, release: 1.6, tremolo: { rate: 3.1, depth: 0.22 } },
};

/** Evens out long notes, as `HELD_LEVEL` does for the other voices. Measured. */
export const PATCH_HELD: Partial<Record<PatchKind, number>> = {
  kickBoom: 0.54,
  kickTechno: 0.41,
  kickDeep: 0.41,
  kickPunch: 0.3,
  snare: 1.03,
  snareTrap: 1.13,
  clapBig: 0.96,
  snap: 2.09,
  hatTight: 1.88,
  ride: 4.65,
  crash: 1.96,
  tamb: 2.95,
  tom: 0.27,
  conga: 0.49,
  bongo: 0.48,
  djembe: 0.37,
  cowbell: 1.29,
  clave: 3.22,
  vinyl: 1.26,
  riser: 3.24,
  bass808: 0.74,
  sub: 0.97,
  logdrum: 0.55,
  organbass: 1.0,
  reese: 1.23,
  pluckbass: 1.06,
  growl: 0.94,
  funkbass: 1.28,
  epiano: 1.73,
  housepiano: 2.98,
  dustykeys: 2.14,
  pluck: 1.42,
  marimba: 1.45,
  steel: 1.41,
  musicbox: 2.24,
  harp: 2.02,
  nylon: 2.03,
  supersaw: 1.51,
  whistle: 1.01,
  retrolead: 1.82,
  brass: 1.43,
  flute: 1.04,
  vox: 1.34,
  choir: 1.9,
  strings: 2.12,
  dreampad: 1.88,
  warmpad: 1.51,
  shimmer: 1.97,
};
