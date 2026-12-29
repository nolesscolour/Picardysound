import { useCallback, useEffect, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import { ROWS, STEPS, getInstrument, type Instrument } from '../data/instruments';
import { countActiveTiles, type PatternSnapshot } from '../lib/state';
import { createTicker } from '../lib/ticker';

type Mode = 'stopped' | 'playing' | 'paused';

interface VisualEvent {
  step: number;
  time: number;
}

interface SequencerOptions {
  getPattern: () => PatternSnapshot;
  onEmpty: () => void;
  onBlocked?: () => void;
}

export interface SequencerApi {
  isPlaying: boolean;
  playhead: number;
  /** Start from step 0 (restarts if already playing). Returns true if playback started. */
  startFromTop: () => Promise<boolean>;
  /** Resume from the paused step, or start from the top when stopped. */
  resumeOrStart: () => Promise<boolean>;
  toggle: () => Promise<void>;
  pause: () => void;
  stop: () => void;
}

function velocityFor(inst: Instrument, step: number): number {
  const offbeat = step % 4 === 2;
  switch (inst.kind) {
    case 'kick':
      return 1;
    case 'clap':
      return 0.96;
    case 'hat':
      return offbeat ? 0.92 : step % 2 === 0 ? 0.68 : 0.58;
    case 'ohat':
      return offbeat ? 0.9 : 0.76;
    case 'shaker':
      return offbeat ? 1 : 0.72;
    case 'rain':
      return offbeat ? 0.95 : 0.8;
    case 'rim':
      return step % 4 === 1 || step % 4 === 3 ? 0.88 : 0.7;
    case 'acid':
      return offbeat ? 0.98 : 0.84;
    case 'organ':
    case 'stab':
      return 0.86;
    default:
      return 0.92;
  }
}

export function useSequencer({ getPattern, onEmpty, onBlocked }: SequencerOptions): SequencerApi {
  const engine = getAudioEngine();
  const [isPlaying, setIsPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(-1);

  const getPatternRef = useRef(getPattern);
  const onEmptyRef = useRef(onEmpty);
  const onBlockedRef = useRef(onBlocked);
  useEffect(() => {
    getPatternRef.current = getPattern;
    onEmptyRef.current = onEmpty;
    onBlockedRef.current = onBlocked;
  });

  const modeRef = useRef<Mode>('stopped');
  const nextStepRef = useRef(0);
  const nextTimeRef = useRef(0);
  const queueRef = useRef<VisualEvent[]>([]);
  const cancelTickerRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);

  const scheduleAhead = useCallback(() => {
    if (modeRef.current !== 'playing') return;
    const ctx = engine.getContext();
    if (!ctx) return;
    const pattern = getPatternRef.current();
    const horizon = ctx.currentTime + 0.12;

    while (nextTimeRef.current < horizon) {
      const step = nextStepRef.current % STEPS;
      const stepDur = 60 / pattern.bpm / 4;
      const scheduledTime = nextTimeRef.current;

      for (let row = 0; row < ROWS; row++) {
        if (pattern.rowMuted[row]) continue;
        if (!pattern.tiles[row][step]) continue;
        const override = pattern.cellPitch[row][step];
        const offset = pattern.rowPitch[row] + (override ?? 0);
        const inst = getInstrument(pattern.rowInstruments[row]);
        engine.trigger(inst.kind, offset, scheduledTime, stepDur, velocityFor(inst, step));
      }

      queueRef.current.push({ step, time: scheduledTime });
      if (queueRef.current.length > 8) queueRef.current.splice(0, queueRef.current.length - 8);
      nextStepRef.current += 1;
      nextTimeRef.current += stepDur;
    }
  }, [engine]);

  const stopTicker = useCallback(() => {
    cancelTickerRef.current?.();
    cancelTickerRef.current = null;
  }, []);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const animate = useCallback(() => {
    if (modeRef.current !== 'playing') return;
    const ctx = engine.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    let latest = -1;
    while (queueRef.current.length > 0 && queueRef.current[0].time <= now + 0.022) {
      latest = queueRef.current.shift()!.step;
    }
    if (latest !== -1) setPlayhead(latest);
    rafRef.current = requestAnimationFrame(animate);
  }, [engine]);

  const beginPlaying = useCallback(() => {
    const ctx = engine.getContext();
    if (!ctx) return;
    modeRef.current = 'playing';
    queueRef.current = [];
    setIsPlaying(true);
    // Schedule immediately, then ask the worker to keep feeding the audio clock.
    scheduleAhead();
    stopTicker();
    cancelTickerRef.current = createTicker(scheduleAhead, 25);
    stopAnimation();
    rafRef.current = requestAnimationFrame(animate);
  }, [animate, engine, scheduleAhead, stopAnimation, stopTicker]);

  const pause = useCallback(() => {
    if (modeRef.current !== 'playing') return;
    modeRef.current = 'paused';
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    setPlayhead(-1);
    setIsPlaying(false);
  }, [stopAnimation, stopTicker]);

  const stop = useCallback(() => {
    modeRef.current = 'stopped';
    nextStepRef.current = 0;
    nextTimeRef.current = 0;
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    setPlayhead(-1);
    setIsPlaying(false);
  }, [stopAnimation, stopTicker]);

  const hasCells = useCallback(() => countActiveTiles(getPatternRef.current().tiles) > 0, []);

  const startFromTop = useCallback(async (): Promise<boolean> => {
    if (!hasCells()) {
      onEmptyRef.current();
      return false;
    }
    const ok = await engine.unlock();
    if (!ok) {
      onBlockedRef.current?.();
      return false;
    }
    const ctx = engine.getContext();
    if (!ctx) return false;
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    nextStepRef.current = 0;
    nextTimeRef.current = ctx.currentTime + 0.075;
    beginPlaying();
    return true;
  }, [beginPlaying, engine, hasCells, stopAnimation, stopTicker]);

  const resumeOrStart = useCallback(async (): Promise<boolean> => {
    if (modeRef.current === 'playing') return true;
    if (!hasCells()) {
      onEmptyRef.current();
      stop();
      return false;
    }
    const ok = await engine.unlock();
    if (!ok) {
      onBlockedRef.current?.();
      return false;
    }
    const ctx = engine.getContext();
    if (!ctx) return false;

    if (modeRef.current === 'paused') {
      nextTimeRef.current = ctx.currentTime + 0.07;
      beginPlaying();
    } else {
      nextStepRef.current = 0;
      nextTimeRef.current = ctx.currentTime + 0.075;
      beginPlaying();
    }
    return true;
  }, [beginPlaying, engine, hasCells, stop]);

  const toggle = useCallback(async () => {
    if (modeRef.current === 'playing') pause();
    else await resumeOrStart();
  }, [pause, resumeOrStart]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && modeRef.current === 'playing') {
        // rAF stops in hidden tabs; restart it when the tab wakes up.
        stopAnimation();
        rafRef.current = requestAnimationFrame(animate);
        scheduleAhead();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [animate, scheduleAhead, stopAnimation]);

  useEffect(() => {
    return () => {
      modeRef.current = 'stopped';
      stopTicker();
      stopAnimation();
    };
  }, [stopAnimation, stopTicker]);

  return { isPlaying, playhead, startFromTop, resumeOrStart, toggle, pause, stop };
}
