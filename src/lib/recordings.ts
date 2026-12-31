import { detectNote, findSound, PLAIN, type Shape } from '../audio/sampleMaths';
import { clamp } from '../audio/theory';
import { PITCH_RANGE, REC_KINDS, getInstrument, isRecKind, nameRecording, type InstrumentKind, type RecKind } from '../data/instruments';
import { shiftPiano } from './piano';
import type { Pad } from './pads';
import type { PatternSnapshot } from './state';

export interface Recording extends Shape {
  kind: RecKind;
  name: string;
  rate: number;
  data: Float32Array;
  /** The note it was sung or played at. Null plays it like a drum, outside the scale. */
  note: number | null;
  /** How far off that note it was, so it can be played in tune. */
  cents: number;
}

const DB = 'picardysound';
const STORE = 'recordings';

/** Your own sounds. Eight slots, kept in this browser only. */
const slots = new Map<RecKind, Recording>();
const listeners = new Set<() => void>();
/** Moves when a name, a note or the list changes: anything the boards show. */
let version = 0;

export const getRecording = (kind: RecKind) => slots.get(kind) ?? null;
export const listRecordings = () => REC_KINDS.filter((kind) => slots.has(kind));
export const freeSlot = () => REC_KINDS.find((kind) => !slots.has(kind)) ?? null;
export const recordingsVersion = () => version;

export function subscribeRecordings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function changed(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'kind' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function isRecording(value: unknown): value is Recording {
  const item = value as Partial<Recording> | null;
  return Boolean(item && isRecKind(item.kind) && item.data instanceof Float32Array && item.data.length > 0 && Number.isFinite(item.rate));
}

export async function loadRecordings(): Promise<void> {
  try {
    const saved = await withStore<unknown[]>('readonly', (store) => store.getAll());
    const usable = saved.filter(isRecording);
    if (usable.length === 0) return;
    usable.forEach((item) => {
      // A take made while the saved ones were loading wins.
      if (slots.has(item.kind)) return;
      slots.set(item.kind, item);
      nameRecording(item.kind, item);
    });
    changed();
  } catch {
    // No storage, as in some private windows. Recordings then last for the visit.
  }
}

/** Write a slot to disk. False when the browser won't keep it. */
export async function saveRecording(kind: RecKind): Promise<boolean> {
  const item = slots.get(kind);
  if (!item) return false;
  try {
    await withStore('readwrite', (store) => store.put(item));
    void navigator.storage?.persist?.().catch(() => false);
    return true;
  } catch {
    return false;
  }
}

/** Put a take in a slot, trimmed to the sound, with its note worked out. */
export function addRecording(kind: RecKind, data: Float32Array, rate: number): Recording {
  const { start, end } = findSound(data, rate);
  const found = detectNote(data.subarray(Math.floor(start * data.length), Math.ceil(end * data.length)), rate);
  const previous = slots.get(kind);
  const item: Recording = {
    ...PLAIN,
    kind,
    name: previous?.name ?? `My sound ${REC_KINDS.indexOf(kind) + 1}`,
    rate,
    data,
    start,
    end,
    note: found?.note ?? null,
    cents: found?.cents ?? 0,
  };
  slots.set(kind, item);
  nameRecording(kind, item);
  changed();
  return item;
}

export function editRecording(kind: RecKind, patch: Partial<Omit<Recording, 'kind' | 'data' | 'rate'>>): void {
  const item = slots.get(kind);
  if (!item) return;
  // A new object each time: the engine uses it to know the sound needs rendering again.
  const next = { ...item, ...patch };
  slots.set(kind, next);
  nameRecording(kind, next);
  if ('name' in patch || 'note' in patch) changed();
  else listeners.forEach((listener) => listener());
}

const sameSound = (a: Recording, b: Recording): boolean => {
  if (a.rate !== b.rate || a.data.length !== b.data.length) return false;
  if ((['start', 'end', 'tone', 'fade', 'grit', 'reverse', 'note', 'cents'] as const).some((key) => a[key] !== b[key])) return false;
  // One side has been through a file, which rounds to 16 bits.
  return a.data.every((value, index) => Math.abs(value - b.data[index]) < 1 / 16384);
};

/** A place for each imported sound, never on top of one of yours. Tells you how many are free if they don't all fit. */
export function findSlots(items: Recording[]): { slots: Map<InstrumentKind, RecKind>; fresh: Recording[]; free: number } {
  const places = new Map<InstrumentKind, RecKind>();
  const open = REC_KINDS.filter((kind) => !getRecording(kind));
  const free = open.length;
  const fresh: Recording[] = [];
  for (const item of items) {
    // Opening the same file twice shouldn't fill the slots with copies.
    const known = listRecordings().find((kind) => sameSound(getRecording(kind)!, item));
    const kind = known ?? open.shift();
    if (kind) places.set(item.kind, kind);
    if (!known) fresh.push(kind ? { ...item, kind } : item);
  }
  return { slots: places, fresh, free };
}

/** Put imported sounds in the slots `findSlots` gave them. False if the browser won't keep them. */
export async function addImported(items: Recording[]): Promise<boolean> {
  if (items.length === 0) return true;
  items.forEach((item) => {
    slots.set(item.kind, item);
    nameRecording(item.kind, item);
  });
  changed();
  const kept = await Promise.all(items.map((item) => saveRecording(item.kind)));
  return kept.every(Boolean);
}

export async function deleteRecording(kind: RecKind): Promise<void> {
  slots.delete(kind);
  nameRecording(kind, null);
  changed();
  try {
    await withStore('readwrite', (store) => store.delete(kind));
  } catch {
    // Nothing was stored.
  }
}

/** The built-in sound that takes over where a recording can't go, and how to retune it to match. */
function standIn(kind: InstrumentKind): { kind: InstrumentKind; shift: number } {
  const from = getInstrument(kind);
  if (!from.pitched || from.baseMidi === undefined) return { kind: 'clap', shift: 0 };
  const to = getInstrument('breath');
  const gap = (((from.baseMidi - to.baseMidi!) % 12) + 12) % 12;
  return { kind: to.kind, shift: gap > 6 ? gap - 12 : gap };
}

const usesRecording = (only?: RecKind) => (kind: InstrumentKind) => (only ? kind === only : isRecKind(kind));

/** Swap recordings for built-in sounds: all of them for a share link, or one that is being deleted. */
export function withStandIns(pattern: PatternSnapshot, only?: RecKind): PatternSnapshot {
  const matches = usesRecording(only);
  if (!pattern.rowInstruments.some(matches) && !pattern.lanes.some((lane) => matches(lane.kind)) && !matches(pattern.piano.kind)) return pattern;
  const tune = (pitch: number, shift: number) => clamp(pitch + shift, -PITCH_RANGE, PITCH_RANGE);
  return {
    ...pattern,
    rowInstruments: pattern.rowInstruments.map((kind) => (matches(kind) ? standIn(kind).kind : kind)),
    rowPitch: pattern.rowPitch.map((pitch, row) =>
      matches(pattern.rowInstruments[row]) ? tune(pitch, standIn(pattern.rowInstruments[row]).shift) : pitch,
    ),
    lanes: pattern.lanes.map((lane) => {
      if (!matches(lane.kind)) return lane;
      const { kind, shift } = standIn(lane.kind);
      return { ...lane, kind, pitch: tune(lane.pitch, shift) };
    }),
    piano: matches(pattern.piano.kind) ? shiftPiano(pattern.piano, standIn(pattern.piano.kind).kind, standIn(pattern.piano.kind).shift) : pattern.piano,
  };
}

export function padsWithStandIns(pads: Pad[], only: RecKind): Pad[] {
  return pads.map((pad) => {
    if (pad.kind !== only) return pad;
    const { kind, shift } = standIn(pad.kind);
    return { kind, offset: clamp(pad.offset + shift, -PITCH_RANGE, PITCH_RANGE) };
  });
}
