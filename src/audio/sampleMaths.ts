import { clamp } from './theory';

/** How a recording is cut and coloured. The recording itself is never changed. */
export interface Shape {
  /** 0 to 1 along the recording. */
  start: number;
  end: number;
  /** 0 to 100. 100 leaves the sound as bright as it was recorded. */
  tone: number;
  fade: number;
  grit: number;
  reverse: boolean;
}

export const PLAIN: Omit<Shape, 'start' | 'end'> = { tone: 100, fade: 0, grit: 0, reverse: false };

export function peakOf(data: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  return peak;
}

/** Highest level in each of `count` slices, for drawing. */
export function peaks(data: Float32Array, count: number): number[] {
  return Array.from({ length: count }, (_, i) =>
    peakOf(data.subarray(Math.floor((i / count) * data.length), Math.max(Math.floor(((i + 1) / count) * data.length), 1))),
  );
}

/** Where the sound begins and ends, as fractions, ignoring silence and room noise. */
export function findSound(data: Float32Array, rate: number): { start: number; end: number } {
  const size = Math.max(1, Math.round(rate * 0.01));
  const levels: number[] = [];
  for (let at = 0; at + size <= data.length; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += data[i] * data[i];
    levels.push(Math.sqrt(sum / size));
  }
  if (levels.length === 0) return { start: 0, end: 1 };
  const loudest = Math.max(...levels);
  const floor = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.1)];
  // A steady note has no quiet part, so the floor may never push the threshold near the sound itself.
  const threshold = Math.min(Math.max(loudest * 0.06, floor * 2.5), loudest * 0.3);
  const first = levels.findIndex((level) => level > threshold);
  if (first < 0) return { start: 0, end: 1 };
  let last = levels.length - 1;
  while (levels[last] <= threshold) last--;
  return {
    start: clamp((first - 1) / levels.length, 0, 1),
    end: clamp((last + 9) / levels.length, 0, 1),
  };
}

/** Pitch of one slice as a fractional MIDI note, or null if it isn't a clear note. */
function pitchOf(data: Float32Array, rate: number): number | null {
  const longest = Math.min(Math.floor(rate / 60), Math.floor(data.length / 2));
  const shortest = Math.max(2, Math.floor(rate / 1100));
  const window = data.length - longest;
  const match = new Float32Array(longest + 1);
  for (let lag = 1; lag <= longest; lag++) {
    let product = 0;
    let energy = 0;
    for (let i = 0; i < window; i++) {
      product += data[i] * data[i + lag];
      energy += data[i] * data[i] + data[i + lag] * data[i + lag];
    }
    match[lag] = energy > 0 ? (2 * product) / energy : 0;
  }
  // The first strong peak is the note. Later ones are the same note counted twice.
  let lag = 1;
  while (lag <= longest && match[lag] > 0) lag++;
  let best = 0;
  for (let i = Math.max(lag, shortest); i <= longest; i++) best = Math.max(best, match[i]);
  if (best < 0.82) return null;
  for (let i = Math.max(lag, shortest); i < longest; i++) {
    if (match[i] < best * 0.9 || match[i] < match[i - 1] || match[i] < match[i + 1]) continue;
    const bend = match[i - 1] - 2 * match[i] + match[i + 1];
    const exact = i + (bend === 0 ? 0 : (0.5 * (match[i - 1] - match[i + 1])) / bend);
    return 69 + 12 * Math.log2(rate / exact / 440);
  }
  return null;
}

/** The note being sung or played, and how far out of tune it is. Null for hits, noise and mumbles. */
export function detectNote(data: Float32Array, rate: number): { note: number; cents: number } | null {
  // Half the rate is plenty for finding a note, and four times quicker.
  const half = new Float32Array(Math.floor(data.length / 2));
  for (let i = 0; i < half.length; i++) half[i] = (data[i * 2] + data[i * 2 + 1]) / 2;
  const size = Math.floor((rate / 2) * 0.07);
  if (half.length < size) return null;
  const steps = Math.min(30, Math.max(1, Math.floor(half.length / size)));
  const loud = peakOf(half);
  const found: number[] = [];
  let tried = 0;
  for (let i = 0; i < steps; i++) {
    const at = Math.floor(((half.length - size) * i) / Math.max(1, steps - 1));
    const slice = half.subarray(at, at + size);
    if (peakOf(slice) < loud * 0.2) continue;
    tried++;
    const midi = pitchOf(slice, rate / 2);
    if (midi !== null) found.push(midi);
  }
  if (found.length === 0 || found.length < tried * 0.4) return null;
  const middle = found.sort((a, b) => a - b)[Math.floor(found.length / 2)];
  const note = Math.round(middle);
  return note < 24 || note > 96 ? null : { note, cents: Math.round((middle - note) * 100) };
}

export interface Rendered {
  hit: Float32Array<ArrayBuffer>;
  /** A version whose middle loops without a click, for held notes. Null when it's too short to loop. */
  held: { data: Float32Array<ArrayBuffer>; loopStart: number; loopEnd: number } | null;
}

/** Cut, colour and level a recording. Everything a voice needs except tone, which is a live filter. */
export function renderShape(source: Float32Array, rate: number, shape: Shape): Rendered {
  const from = clamp(Math.floor(shape.start * source.length), 0, Math.max(0, source.length - 1));
  const to = clamp(Math.ceil(shape.end * source.length), Math.min(source.length, from + Math.ceil(rate * 0.02)), source.length);
  const data = new Float32Array(source.subarray(from, to));
  if (shape.reverse) data.reverse();

  const level = peakOf(data);
  if (level > 0) for (let i = 0; i < data.length; i++) data[i] /= level;
  if (shape.grit > 0) {
    const amount = shape.grit / 100;
    const drive = 1 + amount * 9;
    const steps = 2 ** (9 - amount * 6);
    const norm = Math.tanh(drive);
    for (let i = 0; i < data.length; i++) {
      const driven = Math.tanh(data[i] * drive) / norm;
      data[i] = driven * (1 - amount) + (Math.round(driven * steps) / steps) * amount;
    }
  }
  // Even out quiet and loud takes, without letting any peak clip.
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const loudness = Math.sqrt(sum / Math.max(1, data.length));
  const gain = Math.min(0.95 / Math.max(peakOf(data), 1e-6), 0.24 / Math.max(loudness, 1e-6));
  for (let i = 0; i < data.length; i++) data[i] *= gain;

  const lead = Math.min(Math.floor(rate * 0.003), data.length >> 2);
  for (let i = 0; i < lead; i++) data[i] *= i / lead;

  let held: Rendered['held'] = null;
  if (data.length > rate * 0.12) {
    const looped = new Float32Array(data);
    const loopStart = Math.floor(data.length * 0.35);
    const loopEnd = Math.floor(data.length * 0.85);
    const blend = Math.min(Math.floor((loopEnd - loopStart) * 0.4), Math.floor(rate * 0.12), loopStart);
    // Mix the lead-in to the loop over its last moments, so the jump back lands on itself.
    for (let i = 0; i < blend; i++) {
      const t = (i / blend) * (Math.PI / 2);
      const at = loopEnd - blend + i;
      looped[at] = data[at] * Math.cos(t) + data[loopStart - blend + i] * Math.sin(t);
    }
    held = { data: looped, loopStart: loopStart / rate, loopEnd: loopEnd / rate };
  }

  const tail = Math.max(Math.floor(rate * 0.006), Math.floor(data.length * (shape.fade / 100) * 0.95));
  for (let i = 0; i < Math.min(tail, data.length); i++) data[data.length - 1 - i] *= (i / tail) ** (shape.fade > 0 ? 1.6 : 1);
  return { hit: data, held };
}

/** Tone slider to a filter frequency, or null when it should be left alone. */
export function toneFrequency(tone: number): number | null {
  return tone >= 100 ? null : 220 * (16000 / 220) ** (clamp(tone, 0, 100) / 100);
}
