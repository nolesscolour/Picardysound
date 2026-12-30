import { useCallback, useRef, useState } from 'react';
import { lanesKey } from '../lib/lanes';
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
    pattern.rowPitch.join(','),
    pattern.tiles.map((row) => row.map((cell) => (cell ? '1' : '0')).join('')).join('|'),
    pattern.cellPitch.map((row) => row.map((value) => (value === null ? 'x' : value)).join(',')).join('|'),
    lanesKey(pattern.lanes),
  ].join('~');
}

export interface HistoryApi {
  pattern: PatternSnapshot;
  canUndo: boolean;
  canRedo: boolean;
  apply: (updater: Updater | PatternSnapshot, options?: { history?: boolean; coalesce?: string }) => void;
  beginGesture: () => void;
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
  const gestureRef = useRef<{ start: PatternSnapshot; startKey: string } | null>(null);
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
    gestureRef.current = null;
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
    if (gestureRef.current) finishGesture();
    coalesceRef.current = null;
    gestureRef.current = { start: patternRef.current, startKey: patternKey(patternRef.current) };
  }, [finishGesture]);

  const undo = useCallback(() => {
    finishGesture();
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(patternRef.current);
    coalesceRef.current = null;
    commit(previous);
    syncFlags();
  }, [commit, finishGesture, syncFlags]);

  const redo = useCallback(() => {
    finishGesture();
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(patternRef.current);
    coalesceRef.current = null;
    commit(next);
    syncFlags();
  }, [commit, finishGesture, syncFlags]);

  return {
    pattern,
    canUndo,
    canRedo,
    apply,
    beginGesture,
    endGesture: finishGesture,
    undo,
    redo,
  };
}
