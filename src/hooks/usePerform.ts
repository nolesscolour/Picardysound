import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import { HOLD_FX, type HoldFx } from '../audio/roomFx';
import { canKeep, withFx, withFxOn, type LoopFx } from '../lib/loopFx';
import type { Rolls } from '../lib/roll';
import { SCOPES, type Scope } from '../lib/zones';

/** What is held right now, on one page or on everything. It ends when you let go and is never saved. */
interface Hands {
  fx: readonly HoldFx[];
  rollSize: number | null;
  /** One press turns an effect on and the next turns it off. Otherwise it lasts while held. */
  latch: boolean;
}

/** On a page an effect is part of the sound, so it stays. On the whole room it is a move you make, so it lasts while held. */
const START = Object.fromEntries(SCOPES.map((scope) => [scope, { fx: [], rollSize: null, latch: scope !== 'master' }])) as unknown as Record<Scope, Hands>;

interface PerformOptions {
  isPlaying: boolean;
  bpm: number;
  scope: Scope;
  /** The loop's own effects. */
  saved: LoopFx;
  /** Change them. `coalesce` makes one undo of a run of changes with the same name. */
  save: (update: (fx: LoopFx) => LoopFx, coalesce?: string) => void;
}

/**
 * Effects on one page or on everything. What stays on belongs to the loop: it is saved, shared and undone
 * with it. What only lasts while you hold it, and Loop, Build and Brake, are moves you make over the top.
 */
export function usePerform({ isPlaying, bpm, scope, saved, save }: PerformOptions) {
  const engine = getAudioEngine();
  const rollsRef = useRef<Rolls>({});
  const [hands, setHands] = useState(START);
  const handsRef = useRef(hands);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const saveRef = useRef(save);
  saveRef.current = save;

  /** Make the sound match. The engine only acts on what is different. */
  const sound = useCallback(() => {
    SCOPES.forEach((which) => {
      const { on, filter, amount } = savedRef.current[which];
      engine.setFx(which, [...on, ...handsRef.current[which].fx], filter / 100, amount / 100);
    });
  }, [engine]);
  // Undo, a new beat and a link all arrive here.
  useEffect(sound, [saved, sound]);

  const hold = useCallback(
    (which: Scope, change: Partial<Hands>) => {
      handsRef.current = { ...handsRef.current, [which]: { ...handsRef.current[which], ...change } };
      setHands(handsRef.current);
      sound();
    },
    [sound],
  );

  const keep = useCallback(
    (update: (fx: LoopFx) => LoopFx, coalesce?: string) => {
      saveRef.current((fx) => (savedRef.current = update(fx)), coalesce);
      sound();
    },
    [sound],
  );

  /** A loop that arrives with something on for everything has to be able to turn it off with one press. */
  const latched = useCallback((which: Scope) => handsRef.current[which].latch || savedRef.current[which].on.length > 0, []);

  const setRoll = useCallback(
    (which: Scope, size: number | null) => {
      if ((rollsRef.current[which]?.size ?? null) === size) return;
      rollsRef.current[which] = size === null ? null : { size, start: null };
      hold(which, { rollSize: size });
    },
    [hold],
  );

  const setFx = useCallback(
    (which: Scope, name: HoldFx, on: boolean) => {
      if (canKeep(name) && latched(which)) {
        if (savedRef.current[which].on.includes(name) !== on) keep((fx) => withFxOn(fx, which, name, on));
        return;
      }
      const { fx } = handsRef.current[which];
      if (fx.includes(name) !== on) hold(which, { fx: on ? [...fx, name] : fx.filter((id) => id !== name) });
    },
    [hold, keep, latched],
  );

  const letGo = useCallback(
    (which: Scope) => {
      setRoll(which, null);
      if (handsRef.current[which].fx.length > 0) hold(which, { fx: [] });
    },
    [hold, setRoll],
  );

  /** Let go of everything held, everywhere. What is part of the loop stays on. */
  const release = useCallback(() => SCOPES.forEach(letGo), [letGo]);

  // A key held while the panel changes page would never see its release.
  useEffect(() => () => SCOPES.forEach((which) => handsRef.current[which].latch || letGo(which)), [letGo, scope]);

  useEffect(() => engine.setFxTempo(bpm), [bpm, engine]);
  useEffect(() => {
    if (isPlaying) return;
    // Echo and the like can still be held over sounds you play by hand. The rest needs the beat.
    SCOPES.forEach((which) => {
      setRoll(which, null);
      const still = handsRef.current[which].fx.filter((id) => ['echo', 'space', 'thin', 'grit', 'swirl'].includes(id));
      if (still.length < handsRef.current[which].fx.length) hold(which, { fx: still });
    });
    engine.restFx();
  }, [engine, hold, isPlaying, setRoll]);

  /** What the panel and the shortcuts act on: the page you're on, or the room. */
  const current = useMemo(() => {
    const { fx, rollSize, latch } = hands[scope];
    const { on, filter, amount } = saved[scope];
    return {
      fx: Object.fromEntries(HOLD_FX.map(({ id }) => [id, on.includes(id) || fx.includes(id)])) as Record<HoldFx, boolean>,
      filter,
      amount,
      rollSize,
      latch: latch || on.length > 0,
      isActive: on.length > 0 || fx.length > 0 || rollSize !== null || filter !== 0,
      /** Release one size. Ignored if another key has taken over since. */
      holdRoll: (size: number, down: boolean) => {
        if (down) setRoll(scope, size);
        else if (rollsRef.current[scope]?.size === size) setRoll(scope, null);
      },
      holdFx: (name: HoldFx, down: boolean) => setFx(scope, name, down),
      setFilter: (value: number) => keep((all) => withFx(all, scope, { filter: value }), `filter-${scope}`),
      setAmount: (value: number) => keep((all) => withFx(all, scope, { amount: value }), `amount-${scope}`),
      toggleLatch: () => {
        const next = !latched(scope);
        letGo(scope);
        keep((all) => withFx(all, scope, { on: [] }));
        hold(scope, { latch: next });
      },
      clear: () => {
        letGo(scope);
        keep((all) => withFx(all, scope, { on: [], filter: 0 }));
      },
    };
  }, [hands, hold, keep, latched, letGo, saved, scope, setFx, setRoll]);

  /** What is on, in words, for the tabs and Master. */
  const active = useMemo(
    () =>
      Object.fromEntries(
        SCOPES.map((which) => {
          const { fx, rollSize } = hands[which];
          const { on, filter } = saved[which];
          const names = HOLD_FX.filter(({ id }) => on.includes(id) || fx.includes(id)).map(({ label }) => label);
          return [which, [...(rollSize ? ['Loop'] : []), ...(filter ? ['Filter'] : []), ...names]];
        }),
      ) as Record<Scope, string[]>,
    [hands, saved],
  );

  return useMemo(() => ({ current, active, rollsRef, release }), [active, current, release]);
}

export type PerformApi = ReturnType<typeof usePerform>['current'];
