import { midiToName } from '../audio/theory';
import { getInstrument, noteFor, type InstrumentKind } from '../data/instruments';
import { homePitch } from './lanes';
import { resolveKind, type Feel } from './layers';
import { PIANO_RANGE } from './piano';

/** One key. `offset` is the tuning of the sound itself, the same scale layers and the piano use. */
export interface PlayKey {
  offset: number;
  /** What you hear: the nearest note in the scale. */
  heard: number;
  label: string;
  isBlack: boolean;
  /** False when the scale moves it to its neighbour. */
  fits: boolean;
  /** The key's home note, in any octave. */
  isHome: boolean;
}

/** Every key a sound has, lowest first. Drums have no note names, so theirs count up and down from the original. */
export function allKeys(feel: Feel, kind: InstrumentKind): PlayKey[] {
  const inst = getInstrument(kind);
  const home = homePitch(kind, feel.key);
  const named = inst.pitched && inst.baseMidi !== undefined;
  const reach = named ? PIANO_RANGE : 12;
  return Array.from({ length: reach * 2 + 1 }, (_, i) => {
    const offset = home - reach + i;
    const heard = resolveKind(feel, kind, offset).offset;
    return {
      offset,
      heard,
      label: noteFor(inst, offset),
      isBlack: named && midiToName(inst.baseMidi! + offset).includes('#'),
      fits: heard === offset,
      isHome: (offset - home) % 12 === 0,
    };
  });
}

/**
 * Keys that take up width: the white ones, or only right notes when `easy`. Drums and noises have no
 * black keys, so all of theirs count.
 */
export const wideKeys = (keys: PlayKey[], easy: boolean): PlayKey[] => keys.filter((key) => (easy ? key.fits : !key.isBlack));

/** Index of the home note nearest the sound's own. The computer's first letter plays it. */
export const homeIndex = (wide: PlayKey[]): number => Math.max(0, wide.findIndex((key) => key.isHome && Math.abs(key.offset) <= 6));

/** Where the keyboard opens: the home note a third of the way in, so there is room below for a bass. */
export function openAt(wide: PlayKey[], count: number): number {
  return Math.max(0, Math.min(wide.length - count, homeIndex(wide) - Math.floor(count / 4)));
}
