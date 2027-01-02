import { useCallback, useRef, useState } from 'react';
import { lanesKey } from '../lib/lanes';
import { pianoKey } from '../lib/piano';
import { fxKey } from '../lib/loopFx';
import type { PatternSnapshot } from '../lib/state';

const MAX_HISTORY = 80;
const COALESCE_MS = 900;

type Updater = (current: PatternSnapshot) => PatternSnapshot;

export function patternKey(pattern: PatternSnapshot): string {
  return [
    pattern.bpm,
    pattern.swing,
    pattern.key,
    pattern.scale,
    pattern.chord,
    pattern.rowInstruments.join(','),
    pattern.rowMuted.map((muted) => (muted ? '1' : '0')).join(''),
    `${pattern.beatMuted ? 'b' : ''}${pattern.lanesMuted ? 'l' : ''}`,
    pattern.rowPitch.join(','),
    pattern.tiles.map((row) => row.map((cell) => (cell ? '1' : '0')).join('')).join('|'),
    pattern.cellPitch.map((row) => row.map((value) => (value === null ? 'x' : value)).join(',')).join('|'),
    pattern.rowLevel.join(','),
    pattern.cellLevel.map((row) => row.map((value) => value ?? '').join(',')).join('|'),
    lanesKey(pattern.lanes),
    pianoKey(pattern.piano),
  ].join('~') + fxKey(pattern.fx) + (pattern.energy ? `e${pattern.energy}` : '') + (pattern.rowSpeed.some((speed) => speed !== 1) ? `x${pattern.rowSpeed.join()}` : '');
}

export interface HistoryApi {
  pattern: PatternSnapshot;
  canUndo: boolean;
  canRedo: boolean;
  apply: (updater: Updater | PatternSnapshot, options?: { history?: boolean; coalesce?: string }) => void;
  beginGesture: () => void;
  /** Lift one finger. The edit is saved when the last one is up. */
  releaseGesture: () => void;
  /** Save what has changed so far. Call before any single edit, undo or redo. */
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
}

export function usePatternHistory(initial: PatternSnapshot): HistoryApi {
  const [pattern, setPattern] = useState<PatternSnapshot>(initial);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const patternRef = useRef<PatternSnapshot>(initial);
  const pastRef = useRef<PatternSnapshot[]>([]);
  const futureRef = useRef<PatternSnapshot[]>([]);
  const gestureRef = useRef<{ start: PatternSnapshot; startKey: string; fingers: number } | null>(null);
  const coalesceRef = useRef<{ key: string; at: number } | null>(null);

  const syncFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, []);

  const commit = useCallback((next: PatternSnapshot) => {
    patternRef.current = next;
    setPattern(next);
  }, []);

  const pushPast = useCallback(
    (snapshot: PatternSnapshot) => {
      pastRef.current.push(snapshot);
      if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
      futureRef.current = [];
    },
    [],
  );

  const finishGesture = useCallback(() => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    // Fingers still down carry on into a new edit from here.
    gestureRef.current =
      gesture.fingers > 0 ? { start: patternRef.current, startKey: patternKey(patternRef.current), fingers: gesture.fingers } : null;
    if (patternKey(patternRef.current) !== gesture.startKey) {
      pushPast(gesture.start);
      coalesceRef.current = null;
      syncFlags();
    }
  }, [pushPast, syncFlags]);

  const apply = useCallback(
    (updater: Updater | PatternSnapshot, options?: { history?: boolean; coalesce?: string }) => {
      const current = patternRef.current;
      const next = typeof updater === 'function' ? (updater as Updater)(current) : updater;
      if (next === current || patternKey(next) === patternKey(current)) return;
      const withHistory = options?.history !== false;

      if (withHistory && !gestureRef.current) {
        const now = performance.now();
        const key = options?.coalesce;
        const canCoalesce =
          key !== undefined && coalesceRef.current?.key === key && now - coalesceRef.current.at < COALESCE_MS;
        if (!canCoalesce) pushPast(current);
        futureRef.current = [];
        coalesceRef.current = key !== undefined ? { key, at: now } : null;
        syncFlags();
      }
      commit(next);
    },
    [commit, pushPast, syncFlags],
  );

  const beginGesture = useCallback(() => {
    coalesceRef.current = null;
    // Everything done while any finger is down is one undo.
    if (gestureRef.current) gestureRef.current.fingers += 1;
    else gestureRef.current = { start: patternRef.current, startKey: patternKey(patternRef.current), fingers: 1 };
  }, []);

  const releaseGesture = useCallback(() => {
    if (!gestureRef.current) return;
    gestureRef.current.fingers -= 1;
    if (gestureRef.current.fingers <= 0) finishGesture();
  }, [finishGesture]);

  /** After an undo, fingers still down measure their change from the restored loop. */
  const rebase = useCallback(() => {
    if (!gestureRef.current) return;
    gestureRef.current.start = patternRef.current;
    gestureRef.current.startKey = patternKey(patternRef.current);
  }, []);

  const undo = useCallback(() => {
    finishGesture();
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(patternRef.current);
    coalesceRef.current = null;
    commit(previous);
    rebase();
    syncFlags();
  }, [commit, finishGesture, rebase, syncFlags]);

  const redo = useCallback(() => {
    finishGesture();
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(patternRef.current);
    coalesceRef.current = null;
    commit(next);
    rebase();
    syncFlags();
  }, [commit, finishGesture, rebase, syncFlags]);

  return {
    pattern,
    canUndo,
    canRedo,
    apply,
    beginGesture,
    releaseGesture,
    endGesture: finishGesture,
    undo,
    redo,
  };
}
