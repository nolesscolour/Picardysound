import { useCallback, useEffect, useRef, useState } from 'react';
import { getAudioEngine } from '../audio/engine';
import { ROWS, STEPS, getInstrument, type Instrument } from '../data/instruments';
import { partOf } from '../data/shuffle';
import { LanePlayer } from '../audio/lanePlayer';
import { STOPPED, createHeadStore, type HeadStore } from '../lib/heads';
import { cellNote, cueCellNote, cueLineChanges, heldLines, layersHaveSound, lineChanges, swingDelay, type PlaybackLayers } from '../lib/layers';
import { pageSteps, type PageSteps, type Rolls } from '../lib/roll';
import { LANES } from '../lib/lanes';
import { runSteps, type StepClock } from '../lib/stepClock';
import { createTicker } from '../lib/ticker';

type Mode = 'stopped' | 'playing' | 'paused';

interface VisualEvent {
  step: number;
  /** Steps the room played, which differ while a moment is looping. */
  pages: PageSteps;
  time: number;
  stepDur: number;
}

interface SequencerOptions {
  getLayers: () => PlaybackLayers;
  /** Runs just before the first step of every bar is scheduled. */
  onBar?: () => void;
  /** Moments being looped, per page and for the whole room. */
  getRolls?: () => Rolls;
  /** Extra work per scheduled step, such as the count-in click. */
  onSchedule?: (step: number, time: number, stepDur: number) => void;
  /** Let an empty loop run, for recording from nothing. */
  canRunEmpty?: () => boolean;
  onEmpty: () => void;
  onBlocked?: () => void;
}

export interface SequencerApi {
  isPlaying: boolean;
  /** Where playback is. Subscribe to it; it never redraws React by itself. */
  heads: HeadStore;
  /** Step closest to what you are hearing now, or null when stopped. Negative during a count-in. */
  nearestStep: () => number | null;
  /** The same, between steps. */
  position: () => number | null;
  /** Renumber the beat without a break, so that this moment is `at` steps into the loop. */
  realign: (at: number) => void;
  /** Start from step 0 (restarts if already playing), after `countIn` steps with nothing but clicks. Returns true if playback started. */
  startFromTop: (countIn?: number) => Promise<boolean>;
  /** Resume from the paused step, or start from the top when stopped. */
  resumeOrStart: () => Promise<boolean>;
  toggle: () => Promise<void>;
  pause: () => void;
  stop: () => void;
}

function velocityFor(inst: Instrument, step: number): number {
  const offbeat = step % 4 === 2;
  switch (partOf(inst.kind)) {
    case 'kick':
    case 'kickBoom':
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

export function useSequencer(options: SequencerOptions): SequencerApi {
  const engine = getAudioEngine();
  const [isPlaying, setIsPlaying] = useState(false);
  const [heads] = useState(createHeadStore);
  const [held] = useState(() => ({ live: new LanePlayer(engine, 'live'), cue: new LanePlayer(engine, 'cue') }));

  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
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
    engine.keepUp();

    runSteps(clockRef.current, now, now + 0.12, (step, time, late) => {
      if (step >= 0 && step % STEPS === 0) optionsRef.current.onBar?.();
      const layers = optionsRef.current.getLayers();
      // Both mixes share the room's tempo; a draft tempo takes effect when it is dropped.
      const stepDur = 60 / layers.live.bpm / 4;
      if (late) return stepDur;
      // Before the loop: only the count-in is heard.
      if (step < 0) {
        optionsRef.current.onSchedule?.(step, time, stepDur);
        return stepDur;
      }
      const pages = pageSteps(step, optionsRef.current.getRolls?.() ?? {});
      optionsRef.current.onSchedule?.(step, time, stepDur);

      for (let row = 0; row < ROWS; row++) {
        const live = cellNote(layers.live, row, pages.beat);
        if (live !== null) {
          const inst = getInstrument(layers.live.rowInstruments[row]);
          engine.trigger(
            inst.kind,
            live.offset,
            time + swingDelay(step, stepDur, layers.live.swing),
            stepDur,
            velocityFor(inst, pages.beat),
            'live',
            live.chord,
            live.gain,
            'beat',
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
            cue.gain,
          );
        }
      }

      // Places inside a step swing with the tiles, so a note drawn on the grid still lands on them.
      const within = (swing: number) => {
        const from = time + swingDelay(step, stepDur, swing);
        const to = time + stepDur + swingDelay(step + 1, stepDur, swing);
        return (at: number) => from + at * (to - from);
      };
      held.live.sync((line) => lineChanges(layers.live, line, line < LANES ? pages.layers : pages.piano), within(layers.live.swing), heldLines(layers.live));
      held.cue.sync((line) => cueLineChanges(layers, line, step), within((layers.cue ?? layers.live).swing), layers.cue ? heldLines(layers.cue) : []);

      queueRef.current.push({ step, pages, time, stepDur });
      if (queueRef.current.length > 16) queueRef.current.splice(0, queueRef.current.length - 16);
      return stepDur;
    });
  }, [engine, held]);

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
    let latest: VisualEvent | undefined;
    while (queueRef.current.length > 0 && queueRef.current[0].time <= now + 0.022) {
      latest = queueRef.current.shift();
    }
    if (latest) heads.set({ playhead: latest.step, live: latest.pages.all, pages: latest.pages, stepDur: latest.stepDur });
    rafRef.current = requestAnimationFrame(animate);
  }, [engine, heads]);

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

  const stop = useCallback(() => {
    modeRef.current = 'stopped';
    clockRef.current = { step: 0, time: 0 };
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    heads.set(STOPPED);
    held.live.stopAll();
    held.cue.stopAll();
    engine.stopRinging();
    setIsPlaying(false);
  }, [engine, heads, held, stopAnimation, stopTicker]);

  const pause = useCallback(() => {
    if (modeRef.current !== 'playing') return;
    // Paused in the middle of a count-in: there is nothing to go back to.
    if (clockRef.current.step < 0) {
      stop();
      return;
    }
    modeRef.current = 'paused';
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    heads.set(STOPPED);
    held.live.stopAll();
    held.cue.stopAll();
    engine.stopRinging();
    setIsPlaying(false);
  }, [engine, heads, held, stop, stopAnimation, stopTicker]);

  const hasNotes = useCallback(() => layersHaveSound(optionsRef.current.getLayers()) || Boolean(optionsRef.current.canRunEmpty?.()), []);

  const startFromTop = useCallback(async (countIn = 0): Promise<boolean> => {
    if (!hasNotes()) {
      optionsRef.current.onEmpty();
      return false;
    }
    const ok = await engine.unlock();
    if (!ok) {
      optionsRef.current.onBlocked?.();
      return false;
    }
    const ctx = engine.getContext();
    if (!ctx) return false;
    stopTicker();
    stopAnimation();
    queueRef.current = [];
    heads.set(STOPPED);
    held.live.stopAll();
    held.cue.stopAll();
    clockRef.current = { step: -countIn, time: ctx.currentTime + 0.075 };
    beginPlaying();
    return true;
  }, [beginPlaying, engine, hasNotes, heads, held, stopAnimation, stopTicker]);

  const resumeOrStart = useCallback(async (): Promise<boolean> => {
    if (modeRef.current === 'playing') return true;
    if (!hasNotes()) {
      optionsRef.current.onEmpty();
      stop();
      return false;
    }
    const ok = await engine.unlock();
    if (!ok) {
      optionsRef.current.onBlocked?.();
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
      held.live.stopAll();
      held.cue.stopAll();
    };
  }, [held, stopAnimation, stopTicker]);

  const position = useCallback((): number | null => {
    const ctx = engine.getContext();
    if (!ctx || modeRef.current !== 'playing') return null;
    const stepDur = 60 / optionsRef.current.getLayers().live.bpm / 4;
    // Judge the hit against what was in your ears, not what was being sent to the speakers.
    const heard = ctx.currentTime - engine.getSyncDelay() - (ctx.outputLatency || ctx.baseLatency || 0);
    return clockRef.current.step - (clockRef.current.time - heard) / stepDur;
  }, [engine]);
  /** Renumber the beat without a break, so that this moment is `at` steps into the loop. Anything already sent to the speakers still sounds. */
  const realign = useCallback((at: number) => {
    const now = position();
    if (now === null) return;
    const shift = at - now;
    const whole = Math.round(shift);
    const stepDur = 60 / optionsRef.current.getLayers().live.bpm / 4;
    // The beat only moves in time when the loop has to start off the old grid.
    clockRef.current.step += whole;
    clockRef.current.time -= (shift - whole) * stepDur;
    queueRef.current = queueRef.current.map((event) => ({
      ...event,
      step: event.step + whole,
      pages: { all: event.pages.all + whole, beat: event.pages.beat + whole, layers: event.pages.layers + whole, piano: event.pages.piano + whole },
    }));
  }, [position]);
  const nearestStep = useCallback((): number | null => {
    const at = position();
    return at === null ? null : Math.round(at);
  }, [position]);

  return { isPlaying, heads, nearestStep, position, realign, startFromTop, resumeOrStart, toggle, pause, stop };
}
