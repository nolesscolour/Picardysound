import { useCallback, useEffect, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import { ROWS, STEPS, getInstrument, type Instrument } from '../data/instruments';
import { cellNote, cueCellNote, layersHaveSound, swingDelay, type PlaybackLayers } from '../lib/layers';
import { runSteps, type StepClock } from '../lib/stepClock';
import { createTicker } from '../lib/ticker';

type Mode = 'stopped' | 'playing' | 'paused';

interface VisualEvent {
  step: number;
  time: number;
}

interface SequencerOptions {
  getLayers: () => PlaybackLayers;
  /** Runs just before the first step of every bar is scheduled. */
  onBar?: () => void;
  onEmpty: () => void;
  onBlocked?: () => void;
}

export interface SequencerApi {
  isPlaying: boolean;
  /** Steps since the loop started, not wrapped to the loop length. -1 when stopped. */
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

export function useSequencer({ getLayers, onBar, onEmpty, onBlocked }: SequencerOptions): SequencerApi {
  const engine = getAudioEngine();
  const [isPlaying, setIsPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(-1);

  const getLayersRef = useRef(getLayers);
  const onBarRef = useRef(onBar);
  const onEmptyRef = useRef(onEmpty);
  const onBlockedRef = useRef(onBlocked);
  useEffect(() => {
    getLayersRef.current = getLayers;
    onBarRef.current = onBar;
    onEmptyRef.current = onEmpty;
    onBlockedRef.current = onBlocked;
  });

  const modeRef = useRef<Mode>('stopped');
  const clockRef = useRef<StepClock>({ step: 0, time: 0 });
  const queueRef = useRef<VisualEvent[]>([]);
  const cancelTickerRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);

  const scheduleAhead = useCallback(() => {
    if (modeRef.current !== 'playing') return;
    const ctx = engine.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    runSteps(clockRef.current, now, now + 0.12, (step, time, late) => {
      if (step % STEPS === 0) onBarRef.current?.();
      const layers = getLayersRef.current();
      // Both mixes share the room's tempo; a draft tempo takes effect when it is dropped.
      const stepDur = 60 / layers.live.bpm / 4;
      if (late) return stepDur;

      for (let row = 0; row < ROWS; row++) {
        const live = cellNote(layers.live, row, step);
        if (live !== null) {
          const inst = getInstrument(layers.live.rowInstruments[row]);
          engine.trigger(
            inst.kind,
            live.offset,
            time + swingDelay(step, stepDur, layers.live.swing),
            stepDur,
            velocityFor(inst, step),
            'live',
            live.chord,
          );
        }
        const cue = cueCellNote(layers, row, step);
        if (cue !== null && layers.cue) {
          const inst = getInstrument(layers.cue.rowInstruments[row]);
          engine.trigger(
            inst.kind,
            cue.offset,
            time + swingDelay(step, stepDur, layers.cue.swing),
            stepDur,
            velocityFor(inst, step),
            'cue',
            cue.chord,
          );
        }
      }

      queueRef.current.push({ step, time });
      if (queueRef.current.length > 16) queueRef.current.splice(0, queueRef.current.length - 16);
      return stepDur;
    });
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
    const now = ctx.currentTime - engine.getSyncDelay();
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
    clockRef.current = { step: 0, time: 0 };
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    setPlayhead(-1);
    setIsPlaying(false);
  }, [stopAnimation, stopTicker]);

  const hasNotes = useCallback(() => layersHaveSound(getLayersRef.current()), []);

  const startFromTop = useCallback(async (): Promise<boolean> => {
    if (!hasNotes()) {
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
    clockRef.current = { step: 0, time: ctx.currentTime + 0.075 };
    beginPlaying();
    return true;
  }, [beginPlaying, engine, hasNotes, stopAnimation, stopTicker]);

  const resumeOrStart = useCallback(async (): Promise<boolean> => {
    if (modeRef.current === 'playing') return true;
    if (!hasNotes()) {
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
      clockRef.current.time = ctx.currentTime + 0.07;
      beginPlaying();
    } else {
      clockRef.current = { step: 0, time: ctx.currentTime + 0.075 };
      beginPlaying();
    }
    return true;
  }, [beginPlaying, engine, hasNotes, stop]);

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
