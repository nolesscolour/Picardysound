import { useCallback, useEffect, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import type { HoldFx } from '../audio/roomFx';
import type { Roll } from '../lib/roll';

/** Things you do to the playing loop. Nothing here is saved into it. */
export function usePerform(isPlaying: boolean, bpm: number) {
  const engine = getAudioEngine();
  const rollRef = useRef<Roll | null>(null);
  const [rollSize, setRollSize] = useState<number | null>(null);
  const [fx, setFx] = useState<Record<HoldFx, boolean>>({ echo: false, space: false, thin: false, grit: false });
  const [filter, setFilterState] = useState(0);
  const [latch, setLatch] = useState(false);

  const setRoll = useCallback((size: number | null) => {
    rollRef.current = size === null ? null : { size, start: null };
    setRollSize(size);
  }, []);

  const holdFx = useCallback(
    (name: HoldFx, on: boolean) => {
      engine.setHoldFx(name, on);
      setFx((current) => ({ ...current, [name]: on }));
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

  const clear = useCallback(() => {
    setRoll(null);
    (['echo', 'space', 'thin', 'grit'] as const).forEach((name) => holdFx(name, false));
    setFilter(0);
  }, [holdFx, setFilter, setRoll]);

  const toggleLatch = useCallback(() => {
    setLatch((current) => !current);
    clear();
  }, [clear]);

  useEffect(() => engine.setFxTempo(bpm), [bpm, engine]);
  useEffect(() => {
    if (!isPlaying) setRoll(null);
  }, [isPlaying, setRoll]);

  const isActive = rollSize !== null || filter !== 0 || Object.values(fx).some(Boolean);
  return { rollRef, rollSize, setRoll, fx, holdFx, filter, setFilter, latch, toggleLatch, clear, isActive };
}

export type PerformApi = ReturnType<typeof usePerform>;
