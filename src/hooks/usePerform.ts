import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import { BEAT_FX, HOLD_FX, type HoldFx } from '../audio/roomFx';
import type { Roll } from '../lib/roll';

const NONE = Object.fromEntries(HOLD_FX.map(({ id }) => [id, false])) as Record<HoldFx, boolean>;

/** Things you do to the playing loop. Nothing here is saved into it. */
export function usePerform(isPlaying: boolean, bpm: number) {
  const engine = getAudioEngine();
  const rollRef = useRef<Roll | null>(null);
  const [rollSize, setRollSize] = useState<number | null>(null);
  const [fx, setFx] = useState(NONE);
  const [filter, setFilterState] = useState(0);
  const [amount, setAmountState] = useState(60);
  const [latch, setLatch] = useState(false);

  const setRoll = useCallback((size: number | null) => {
    rollRef.current = size === null ? null : { size, start: null };
    setRollSize(size);
  }, []);

  /** Release one size. Ignored if another key has taken over since. */
  const holdRoll = useCallback(
    (size: number, on: boolean) => {
      if (on) setRoll(size);
      else if (rollRef.current?.size === size) setRoll(null);
    },
    [setRoll],
  );

  const holdFx = useCallback(
    (name: HoldFx, on: boolean) => {
      engine.setHoldFx(name, on);
      setFx((current) => (current[name] === on ? current : { ...current, [name]: on }));
    },
    [engine],
  );

  const setFilter = useCallback(
    (value: number) => {
      engine.setFilter(value / 100);
      setFilterState(value);
    },
    [engine],
  );

  const setAmount = useCallback(
    (value: number) => {
      engine.setFxAmount(value / 100);
      setAmountState(value);
    },
    [engine],
  );

  /** Let go of everything that is held. */
  const release = useCallback(() => {
    setRoll(null);
    HOLD_FX.forEach(({ id }) => holdFx(id, false));
  }, [holdFx, setRoll]);

  const clear = useCallback(() => {
    release();
    setFilter(0);
  }, [release, setFilter]);

  const toggleLatch = useCallback(() => {
    setLatch((current) => !current);
    release();
  }, [release]);

  useEffect(() => engine.setFxTempo(bpm), [bpm, engine]);
  useEffect(() => {
    if (isPlaying) return;
    setRoll(null);
    BEAT_FX.forEach((id) => holdFx(id, false));
  }, [holdFx, isPlaying, setRoll]);

  const isActive = rollSize !== null || filter !== 0 || Object.values(fx).some(Boolean);
  return useMemo(
    () => ({ rollRef, rollSize, holdRoll, fx, holdFx, filter, setFilter, amount, setAmount, latch, toggleLatch, release, clear, isActive }),
    [amount, clear, filter, fx, holdFx, holdRoll, isActive, latch, release, rollSize, setAmount, setFilter, toggleLatch],
  );
}

export type PerformApi = ReturnType<typeof usePerform>;
