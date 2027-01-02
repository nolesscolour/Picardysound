import { clamp } from '../audio/theory';
import { REC_KINDS, isRecKind, type InstrumentKind, type RecKind } from '../data/instruments';
import { coercePads, type Pad } from './pads';
import type { Recording } from './recordings';
import { coerceAppState, type PatternSnapshot } from './state';

/** First bytes of every file. The last one is the format version. */
const MARK = [0x50, 0x49, 0x43, 0x41, 0x52, 0x44, 0x59];
/** 2 added volumes and notes off the grid, 3 the piano roll. Older files still open. */
export const FILE_VERSION = 4;
export const FILE_EXTENSION = '.picardy';
/** Eight full recordings come to about 6 MB. Anything much bigger was never ours, so it isn't even read. */
export const MAX_FILE_BYTES = 24 * 1024 * 1024;

/**
 * Turns away files that were edited, damaged or made elsewhere. It isn't a secret: the app is public,
 * so everything inside is still checked as if a stranger wrote it.
 */
const SEAL = 'picardysound loop file';
const SEAL_BYTES = 32;
const HEAD_BYTES = MARK.length + 1 + 4;

/** Loop, layers, pads and the person's own sounds. */
export interface LoopFile {
  pattern: PatternSnapshot;
  pads: Pad[];
  recordings: Recording[];
}

export type LoopFileProblem = 'foreign' | 'damaged' | 'newer';

export class LoopFileError extends Error {
  problem: LoopFileProblem;
  constructor(problem: LoopFileProblem) {
    super(problem);
    this.problem = problem;
  }
}

export function describeFileProblem(error: unknown): string {
  const problem = error instanceof LoopFileError ? error.problem : null;
  if (problem === 'foreign') return 'That isn’t a Picardysound file. Only loops downloaded from here will open.';
  if (problem === 'newer') return 'That file comes from a newer Picardysound. Refresh the page and try again.';
  if (problem === 'damaged') return 'That Picardysound file has been changed or cut short, so it can’t be opened.';
  return 'That file couldn’t be read. Try again.';
}

async function sealOf(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SEAL), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes));
}

/** 16-bit is what a phone microphone gives anyway, and halves the file. */
export function toPcm(data: Float32Array): Int16Array<ArrayBuffer> {
  const pcm = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) pcm[i] = Math.round(clamp(data[i], -1, 1) * 32767);
  return pcm;
}

/** Recordings that a loop or its pads actually play. */
export function recordingsIn(pattern: PatternSnapshot, pads: Pad[]): RecKind[] {
  const used = new Set<InstrumentKind>([...pattern.rowInstruments, ...pattern.lanes.map((lane) => lane.kind), pattern.piano.kind, ...pads.map((pad) => pad.kind)]);
  return REC_KINDS.filter((kind) => used.has(kind));
}

export async function encodeLoopFile({ pattern, pads, recordings }: LoopFile): Promise<Uint8Array<ArrayBuffer>> {
  const sounds = recordings.map((item) => toPcm(item.data));
  const header = new TextEncoder().encode(
    JSON.stringify({
      pattern,
      pads,
      recordings: recordings.map(({ data: _data, ...about }, index) => ({ ...about, samples: sounds[index].length })),
    }),
  );
  const size = HEAD_BYTES + header.length + sounds.reduce((sum, pcm) => sum + pcm.length * 2, 0);
  const file = new Uint8Array(size + SEAL_BYTES);
  const view = new DataView(file.buffer);
  file.set([...MARK, FILE_VERSION]);
  view.setUint32(MARK.length + 1, header.length, true);
  file.set(header, HEAD_BYTES);
  let at = HEAD_BYTES + header.length;
  for (const pcm of sounds) {
    for (let i = 0; i < pcm.length; i++, at += 2) view.setInt16(at, pcm[i], true);
  }
  file.set(await sealOf(file.slice(0, size)), size);
  return file;
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const between = (value: unknown, low: number, high: number, otherwise: number) => (isNumber(value) ? clamp(value, low, high) : otherwise);

/** Everything about a recording except its sound, or null if it can't be trusted. */
function readAbout(raw: unknown): (Omit<Recording, 'data'> & { samples: number }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const { kind, rate, samples } = item;
  if (!isRecKind(kind) || !isNumber(rate) || rate < 8000 || rate > 192000) return null;
  if (!isNumber(samples) || !Number.isInteger(samples) || samples < 1 || samples > rate * 10) return null;
  const start = between(item.start, 0, 0.98, 0);
  return {
    kind,
    rate,
    samples,
    name: (typeof item.name === 'string' ? item.name.trim().slice(0, 18) : '') || 'Imported sound',
    start,
    end: between(item.end, start + 0.02, 1, 1),
    tone: between(item.tone, 0, 100, 100),
    fade: between(item.fade, 0, 100, 0),
    grit: between(item.grit, 0, 100, 0),
    reverse: item.reverse === true,
    note: isNumber(item.note) ? Math.round(clamp(item.note, 24, 96)) : null,
    cents: between(item.cents, -50, 50, 0),
  };
}

export async function decodeLoopFile(file: Uint8Array<ArrayBuffer>): Promise<LoopFile> {
  if (file.length < MARK.length + 1 || MARK.some((byte, index) => file[index] !== byte)) throw new LoopFileError('foreign');
  if (file[MARK.length] > FILE_VERSION) throw new LoopFileError('newer');
  const size = file.length - SEAL_BYTES;
  if (size < HEAD_BYTES) throw new LoopFileError('damaged');
  const seal = await sealOf(file.slice(0, size));
  if (seal.some((byte, index) => file[size + index] !== byte)) throw new LoopFileError('damaged');

  const view = new DataView(file.buffer, file.byteOffset, size);
  const start = HEAD_BYTES + view.getUint32(MARK.length + 1, true);
  if (start > size) throw new LoopFileError('damaged');
  let header: Record<string, unknown> | null;
  try {
    header = JSON.parse(new TextDecoder().decode(file.subarray(HEAD_BYTES, start)));
  } catch {
    throw new LoopFileError('damaged');
  }
  const state = coerceAppState(header?.pattern);
  const pads = coercePads(header?.pads);
  if (!state || !pads || !Array.isArray(header?.recordings) || header.recordings.length > REC_KINDS.length) throw new LoopFileError('damaged');

  const recordings: Recording[] = [];
  let at = start;
  for (const raw of header.recordings) {
    const about = readAbout(raw);
    if (!about || at + about.samples * 2 > size || recordings.some((item) => item.kind === about.kind)) throw new LoopFileError('damaged');
    const { samples, ...rest } = about;
    const data = new Float32Array(samples);
    for (let i = 0; i < samples; i++, at += 2) data[i] = view.getInt16(at, true) / 32767;
    recordings.push({ ...rest, data });
  }
  if (at !== size) throw new LoopFileError('damaged');
  const { volume: _volume, hoverSound: _hoverSound, ...pattern } = state;
  // A sound the file doesn't bring would end up playing whatever the reader has in that slot.
  if (recordingsIn(pattern, pads).some((kind) => !recordings.some((item) => item.kind === kind))) throw new LoopFileError('damaged');
  return { pattern, pads, recordings };
}

/** Point a loop and its pads at the slots its sounds ended up in. */
export function moveSounds(pattern: PatternSnapshot, pads: Pad[], slots: Map<InstrumentKind, RecKind>): { pattern: PatternSnapshot; pads: Pad[] } {
  const move = (kind: InstrumentKind) => slots.get(kind) ?? kind;
  return {
    pattern: {
      ...pattern,
      rowInstruments: pattern.rowInstruments.map(move),
      lanes: pattern.lanes.map((lane) => ({ ...lane, kind: move(lane.kind) })),
      piano: { ...pattern.piano, kind: move(pattern.piano.kind) },
    },
    pads: pads.map((pad) => ({ ...pad, kind: move(pad.kind) })),
  };
}

export function loopFileName(bpm: number, date = new Date(), extension = FILE_EXTENSION): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `picardysound-${day}-${two(date.getHours())}${two(date.getMinutes())}-${bpm}bpm${extension}`;
}
