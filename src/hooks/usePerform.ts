import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import { BEAT_FX, HOLD_FX, MOVES, type HoldFx } from '../audio/roomFx';
import type { Rolls } from '../lib/roll';
import { SCOPES, type Scope } from '../lib/zones';

/** Everything one page's effects panel can be set to. The room has one too. */
interface Rack {
  fx: Record<HoldFx, boolean>;
  filter: number;
  amount: number;
  rollSize: number | null;
  /** One press turns an effect on and the next turns it off. Otherwise it lasts while held. */
  latch: boolean;
}

const NONE = Object.fromEntries(HOLD_FX.map(({ id }) => [id, false])) as Record<HoldFx, boolean>;
const isActive = ({ fx, filter, rollSize }: Rack) => rollSize !== null || filter !== 0 || Object.values(fx).some(Boolean);

/** On a page an effect is part of the sound, so it stays. On the whole room it is a move you make, so it lasts while held. */
const START = Object.fromEntries(
  SCOPES.map((scope) => [scope, { fx: NONE, filter: 0, amount: 60, rollSize: null, latch: scope !== 'master' }]),
) as unknown as Record<Scope, Rack>;

/** Things you do to the playing loop, on one page or on everything. Nothing here is saved into it. */
export function usePerform(isPlaying: boolean, bpm: number, scope: Scope) {
  const engine = getAudioEngine();
  const rollsRef = useRef<Rolls>({});
  const [racks, setRacks] = useState(START);
  const racksRef = useRef(racks);

  const patch = useCallback((which: Scope, change: Partial<Rack>) => {
    racksRef.current = { ...racksRef.current, [which]: { ...racksRef.current[which], ...change } };
    setRacks(racksRef.current);
  }, []);

  const setRoll = useCallback(
    (which: Scope, size: number | null) => {
      if ((rollsRef.current[which]?.size ?? null) === size) return;
      rollsRef.current[which] = size === null ? null : { size, start: null };
      patch(which, { rollSize: size });
    },
    [patch],
  );

  const setFx = useCallback(
    (which: Scope, name: HoldFx, on: boolean) => {
      const { fx } = racksRef.current[which];
      if (fx[name] === on) return;
      engine.setHoldFx(which, name, on);
      patch(which, { fx: { ...fx, [name]: on } });
    },
    [engine, patch],
  );

  const setFilterOf = useCallback(
    (which: Scope, value: number) => {
      if (racksRef.current[which].filter === value) return;
      engine.setFilter(which, value / 100);
      patch(which, { filter: value });
    },
    [engine, patch],
  );

  const letGo = useCallback(
    (which: Scope) => {
      setRoll(which, null);
      HOLD_FX.forEach(({ id }) => setFx(which, id, false));
    },
    [setFx, setRoll],
  );

  /** Let go of whatever only lasts while held. What was switched on stays on. */
  const release = useCallback(() => SCOPES.forEach((which) => racksRef.current[which].latch || letGo(which)), [letGo]);

  /** Everything off, everywhere. */
  const clearAll = useCallback(
    () =>
      SCOPES.forEach((which) => {
        letGo(which);
        setFilterOf(which, 0);
      }),
    [letGo, setFilterOf],
  );

  // A key held while the panel changes page would never see its release.
  useEffect(() => release, [release, scope]);

  useEffect(() => engine.setFxTempo(bpm), [bpm, engine]);
  useEffect(() => {
    if (isPlaying) return;
    SCOPES.forEach((which) => {
      setRoll(which, null);
      MOVES.forEach((id) => setFx(which, id, false));
      if (!racksRef.current[which].latch) BEAT_FX.forEach((id) => setFx(which, id, false));
    });
    engine.restFx();
  }, [engine, isPlaying, setFx, setRoll]);

  /** What the panel and the shortcuts act on: the page you're on, or the room. */
  const current = useMemo(
    () => ({
      ...racks[scope],
      isActive: isActive(racks[scope]),
      /** Release one size. Ignored if another key has taken over since. */
      holdRoll: (size: number, on: boolean) => {
        if (on) setRoll(scope, size);
        else if (rollsRef.current[scope]?.size === size) setRoll(scope, null);
      },
      holdFx: (name: HoldFx, on: boolean) => setFx(scope, name, on),
      setFilter: (value: number) => setFilterOf(scope, value),
      setAmount: (value: number) => {
        engine.setFxAmount(scope, value / 100);
        patch(scope, { amount: value });
      },
      toggleLatch: () => {
        letGo(scope);
        patch(scope, { latch: !racksRef.current[scope].latch });
      },
      clear: () => {
        letGo(scope);
        setFilterOf(scope, 0);
      },
    }),
    [engine, letGo, patch, racks, scope, setFilterOf, setFx, setRoll],
  );

  /** What is on, in words, for the tabs and Master. */
  const active = useMemo(
    () =>
      Object.fromEntries(
        SCOPES.map((which) => {
          const { fx, filter, rollSize } = racks[which];
          return [which, [...(rollSize ? ['Loop'] : []), ...(filter ? ['Filter'] : []), ...HOLD_FX.filter(({ id }) => fx[id]).map(({ label }) => label)]];
        }),
      ) as Record<Scope, string[]>,
    [racks],
  );

  return useMemo(() => ({ current, active, rollsRef, release, clearAll }), [active, clearAll, current, release]);
}

export type PerformApi = ReturnType<typeof usePerform>['current'];
