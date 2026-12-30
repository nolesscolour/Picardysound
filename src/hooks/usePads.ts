import { useEffect, useMemo, useRef, useState } from 'react';
import { PITCH_RANGE } from '../data/instruments';
import { withLevel } from '../lib/level';
import { PADS, loadPads, nextPadOffset, savePads, spreadPads, type Pad } from '../lib/pads';
import type { PatternSnapshot } from '../lib/state';
import { useEvent } from './useEvent';

interface PadsOptions {
  getPattern: () => PatternSnapshot;
  isPlaying: boolean;
  /** Sound a pad now, or at an exact time on the audio clock. */
  play: (pad: Pad, when?: number, stepDur?: number) => void;
  /** Write a pad onto the board. */
  record: (pad: Pad, step: number | null) => void;
}

/** Sixteen tunable pads. The bank is saved on this device and is separate from the loop. */
export function usePads({ getPattern, isPlaying, play, record }: PadsOptions) {
  const [pads, setPads] = useState(loadPads);
  const padsRef = useRef(pads);
  padsRef.current = pads;
  const [selected, setSelected] = useState(0);
  const [tuning, setTuning] = useState(false);
  const [repeat, setRepeat] = useState(0);
  const [heldPads, setHeldPads] = useState<ReadonlySet<number>>(new Set());
  const heldRef = useRef(new Set<number>());

  useEffect(() => savePads(pads), [pads]);

  const press = useEvent((index: number) => {
    setSelected(index);
    heldRef.current.add(index);
    setHeldPads(new Set(heldRef.current));
    // With repeat on and the beat running, the grid plays the pad, so it is never early or late.
    if (repeat > 0 && isPlaying) return;
    play(padsRef.current[index]);
    record(padsRef.current[index], null);
  });

  const release = useEvent((index: number) => {
    if (!heldRef.current.delete(index)) return;
    setHeldPads(new Set(heldRef.current));
  });

  const onStep = useEvent((step: number, time: number, stepDur: number) => {
    if (repeat === 0 || step % repeat !== 0) return;
    heldRef.current.forEach((index) => {
      play(padsRef.current[index], time, stepDur);
      record(padsRef.current[index], step);
    });
  });

  // With the beat stopped, repeat keeps its own time.
  const anyHeld = heldPads.size > 0;
  useEffect(() => {
    if (repeat === 0 || isPlaying || !anyHeld) return;
    const every = (60 / getPattern().bpm / 4) * repeat * 1000;
    const timer = window.setInterval(() => heldRef.current.forEach((index) => play(padsRef.current[index])), every);
    return () => window.clearInterval(timer);
  }, [anyHeld, getPattern, isPlaying, play, repeat]);

  const setPad = useEvent((index: number, patch: Partial<Pad>) => {
    padsRef.current = padsRef.current.map((pad, i) => (i === index ? { ...pad, ...patch } : pad));
    setPads(padsRef.current);
  });

  const setTune = useEvent((index: number, offset: number) => {
    const next = Math.max(-PITCH_RANGE, Math.min(PITCH_RANGE, Math.round(offset)));
    if (padsRef.current[index].offset === next) return;
    setPad(index, { offset: next });
    play(padsRef.current[index]);
  });

  const setLevel = useEvent((index: number, level: number) => {
    const next = withLevel(padsRef.current[index], level);
    if (next === padsRef.current[index]) return;
    padsRef.current = padsRef.current.map((pad, i) => (i === index ? next : pad));
    setPads(padsRef.current);
  });

  /** Move a pad to its next note. Returns false at the end of the range. */
  const nudge = useEvent((index: number, direction: 1 | -1): boolean => {
    const next = nextPadOffset(getPattern(), padsRef.current[index], direction);
    if (next === null) return false;
    setTune(index, next);
    return true;
  });

  /** The bank before the last wholesale change, so trying a set never costs you your own. */
  const [previous, setPrevious] = useState<Pad[] | null>(null);
  const loadBank = useEvent((bank: Pad[]) => {
    if (bank === padsRef.current) return;
    setPrevious(padsRef.current);
    padsRef.current = bank;
    setPads(bank);
  });
  /** Swap the bank without touching what "put back" returns to. */
  const setAll = useEvent((bank: Pad[]) => {
    padsRef.current = bank;
    setPads(bank);
  });
  const spread = useEvent(() => loadBank(spreadPads(padsRef.current[selected].kind, getPattern(), padsRef.current[selected].level)));
  const putBack = useEvent(() => {
    if (previous) loadBank(previous);
  });

  const releaseAll = useEvent(() => {
    if (heldRef.current.size === 0) return;
    heldRef.current.clear();
    setHeldPads(new Set());
  });
  useEffect(() => {
    window.addEventListener('blur', releaseAll);
    return () => window.removeEventListener('blur', releaseAll);
  }, [releaseAll]);

  return useMemo(
    () => ({
      pads,
      selected: Math.min(selected, PADS - 1),
      setSelected,
      tuning,
      setTuning,
      repeat,
      setRepeat,
      held: heldPads,
      press,
      release,
      releaseAll,
      onStep,
      setPad,
      setTune,
      setLevel,
      nudge,
      spread,
      loadBank,
      setAll,
      putBack,
      canPutBack: previous !== null,
    }),
    [heldPads, loadBank, nudge, onStep, pads, press, previous, putBack, release, releaseAll, repeat, setAll, selected, setLevel, setPad, setTune, spread, tuning],
  );
}

export type PadsApi = ReturnType<typeof usePads>;
