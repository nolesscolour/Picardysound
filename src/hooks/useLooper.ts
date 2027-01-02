import { useCallback, useEffect, useRef, useState } from 'react';
import { STEPS } from '../data/instruments';
import { spanOf, type HeldNote } from '../lib/lanes';
import { LONGEST, finishTake, playInto, spanFor, type LoopTarget, type TakeNote } from '../lib/looper';
import { bendFrom, pushBend, type BendPoint } from '../lib/bend';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import type { SequencerApi } from './useSequencer';
import { useEvent } from './useEvent';

/**
 * `count`: clicks before the take. `take`: playing something new, its length not decided yet.
 * `adding`: it goes round, and anything else you play joins it.
 */
export type LooperStage = 'idle' | 'count' | 'take' | 'adding';

/** What the strip above the keys draws. Read every frame, so it never redraws React. */
export interface TakePicture {
  notes: { start: number; length: number; offset: number }[];
  /** Steps the strip shows. */
  width: number;
  head: number | null;
  /** Where the take would loop if you pressed now, or null once it does. */
  willLoop: number | null;
}

interface LooperOptions {
  sequencer: Pick<SequencerApi, 'position' | 'realign' | 'startFromTop' | 'stop' | 'isPlaying'>;
  getPattern: () => PatternSnapshot;
  target: LoopTarget;
  /** Whether anything else can be heard, which decides if your first note sets beat 1. */
  hasSound: () => boolean;
  apply: (change: (pattern: PatternSnapshot) => PatternSnapshot, options?: { coalesce?: string }) => void;
  beginGesture: () => void;
  releaseGesture: () => void;
  endGesture: () => void;
  /** Round to whole steps as you play. */
  snap: boolean;
  /** Keeps an empty loop running. Set before React hears of it. */
  runningRef: { current: boolean };
  /** Notes still held when a take ends need letting go in the recording, though they keep sounding. */
  onLooped: (span: number) => void;
}

/** Longest delay to make up for, in milliseconds. */
const LATEST = 250;
/** Seconds without a movement after which the bend strip was being held still, not moving slowly. */
const HELD_STILL = 0.09;
/** Keys this close together, in steps, are one chord. */
const TOGETHER = 0.5;
/** Step counted from before the loop starts, in four beats. */
const COUNT = STEPS;

const notesOf = (pattern: PatternSnapshot, target: LoopTarget): HeldNote[] => (target === 'piano' ? pattern.piano.notes : (pattern.lanes[target]?.notes ?? []));

/** Record what you play into a loop that has no blank space, then keep adding to it. */
export function useLooper(options: LooperOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const { sequencer } = options;
  const [stage, setStageState] = useState<LooperStage>('idle');
  const stageRef = useRef<LooperStage>('idle');
  const targetRef = useRef<LoopTarget>(0);
  /** First step that counts. */
  const originRef = useRef(0);
  const freeRef = useRef(true);
  const notesRef = useRef<TakeNote[]>([]);
  /** The last key down, so a chord played together is written together. */
  const lastOnRef = useRef<{ at: number; start: number } | null>(null);
  const openRef = useRef(new Map<string, { start: number; offset: number; glide?: true }>());

  /** Everything the bend strip has done during this take. */
  const traceRef = useRef<BendPoint[]>([]);
  const bentRef = useRef(0);

  const setStage = useCallback((next: LooperStage) => {
    stageRef.current = next;
    optionsRef.current.runningRef.current = next !== 'idle';
    setStageState(next);
  }, []);

  const clear = () => {
    lastOnRef.current = null;
    notesRef.current = [];
    openRef.current.clear();
    // A strip that is already held counts from the start.
    traceRef.current = bentRef.current === 0 ? [] : [[-1e6, bentRef.current]];
  };

  /** Where the press or release being handled really happened. A busy screen can deliver it late, but it is stamped on time. */
  const touchedAt = (): number | null => {
    const at = sequencer.position();
    const stamp = window.event?.timeStamp;
    if (at === null || !stamp) return at;
    const late = Math.max(0, Math.min(LATEST, performance.now() - stamp));
    return at - late / (60000 / optionsRef.current.getPattern().bpm / 4);
  };

  /** The strip moved. */
  const bend = useEvent((semitones: number) => {
    bentRef.current = semitones;
    if (stageRef.current === 'idle') {
      clear();
      return;
    }
    const at = touchedAt();
    if (at === null) return;
    pushBend(traceRef.current, at, semitones, HELD_STILL / (60 / optionsRef.current.getPattern().bpm / 4));
    // Nobody holds a note this long. Without it an hour of playing would never be let go of.
    if (traceRef.current.length > 6000) traceRef.current = traceRef.current.slice(-3000);
  });

  const withBend = (note: TakeNote): TakeNote => {
    const curve = bendFrom(traceRef.current, note.start, note.length);
    return curve ? { ...note, bend: curve } : note;
  };

  /** Where a key press lands. Null while it's too early to count. */
  const now = (): number | null => {
    const at = touchedAt();
    if (at === null) return null;
    const placed = optionsRef.current.snap ? Math.round(at) : at;
    if (stageRef.current === 'adding') return Math.max(0, placed);
    // Half a step early still counts as on time.
    return at < originRef.current - 0.5 ? null : Math.max(originRef.current, placed);
  };

  const start = useEvent(async () => {
    if (stageRef.current !== 'idle') return;
    const { getPattern, target, hasSound, beginGesture, endGesture } = optionsRef.current;
    endGesture();
    clear();
    targetRef.current = target;
    const hasNotes = notesOf(getPattern(), target).length > 0;
    const at = sequencer.isPlaying ? sequencer.position() : null;
    freeRef.current = !hasSound();
    if (hasNotes && at !== null) {
      // The loop is already going round, so you can join in whenever you like.
      setStage('adding');
      beginGesture();
      return;
    }
    originRef.current = at === null ? 0 : Math.ceil((at + 8) / STEPS) * STEPS;
    setStage('count');
    if (at === null && !(await sequencer.startFromTop(COUNT))) setStage('idle');
  });

  /** Close every note that is still held, as of now. */
  const closeOpen = () => {
    const at = now();
    if (at !== null) for (const note of openRef.current.values()) notesRef.current.push(withBend({ ...note, length: Math.max(0.25, at - note.start) }));
    openRef.current.clear();
  };

  /** Give up, or stop adding. Playback carries on unless there is nothing to play. */
  const finish = useEvent(() => {
    const was = stageRef.current;
    if (was === 'idle') return;
    if (was === 'adding') {
      for (const id of [...openRef.current.keys()]) noteOff(id);
      optionsRef.current.releaseGesture();
    }
    clear();
    setStage('idle');
    if ((was === 'count' && (sequencer.position() ?? 0) < 0) || !optionsRef.current.hasSound()) sequencer.stop();
  });

  /** The take becomes a loop, and you carry on from the same spot in it. */
  const loopIt = useEvent(() => {
    if (stageRef.current !== 'take') return;
    closeOpen();
    const notes = notesRef.current;
    if (notes.length === 0) {
      finish();
      return;
    }
    const { apply, beginGesture, endGesture, getPattern, onLooped } = optionsRef.current;
    const at = sequencer.position();
    const result = finishTake(getPattern(), targetRef.current, notes, freeRef.current);
    endGesture();
    apply(() => result.pattern);
    if (at !== null && result.shift !== 0) sequencer.realign(at + result.shift);
    clear();
    setStage('adding');
    beginGesture();
    onLooped(result.span);
  });

  const noteOn = useEvent((id: string, offset: number, glide?: true) => {
    if (stageRef.current === 'idle') return;
    let at = now();
    const exact = touchedAt() ?? 0;
    // Rounding must not pull one finger of a chord onto the next step.
    const last = lastOnRef.current;
    if (at !== null && last && optionsRef.current.snap && exact - last.at < TOGETHER) at = last.start;
    else if (at !== null) lastOnRef.current = { at: exact, start: at };
    if (at !== null) openRef.current.set(id, { start: at, offset, ...(glide ? { glide } : {}) });
  });

  const noteOff = useEvent((id: string) => {
    const note = openRef.current.get(id);
    if (!note) return;
    openRef.current.delete(id);
    const at = now();
    if (at === null) return;
    const played = withBend({ ...note, length: Math.max(optionsRef.current.snap ? 1 : 0.25, at - note.start) });
    if (stageRef.current === 'adding') optionsRef.current.apply((latest) => playInto(latest, targetRef.current, played), { coalesce: 'record' });
    else notesRef.current.push(played);
  });

  // Counting ends, and long takes loop by themselves.
  useEffect(() => {
    if (stage !== 'count' && stage !== 'take') return;
    let frame = 0;
    const tick = () => {
      const at = sequencer.position();
      if (at !== null) {
        if (stageRef.current === 'count' && at >= originRef.current - 0.5) {
          const adding = notesOf(optionsRef.current.getPattern(), targetRef.current).length > 0;
          setStage(adding ? 'adding' : 'take');
          if (adding) optionsRef.current.beginGesture();
        }
        const starts = [...notesRef.current, ...openRef.current.values()].map((note) => note.start);
        if (stageRef.current === 'take' && starts.length > 0 && at - Math.min(...starts) >= LONGEST) loopIt();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [loopIt, sequencer, setStage, stage]);

  // Pausing ends whatever was going on. What you played so far is kept, as a loop.
  const { isPlaying } = sequencer;
  const wasPlayingRef = useRef(false);
  useEffect(() => {
    if (wasPlayingRef.current && !isPlaying) {
      loopIt();
      finish();
    }
    wasPlayingRef.current = isPlaying;
  }, [finish, isPlaying, loopIt]);

  /** Whole beats left to count, or null. */
  const beatsLeft = useCallback((): number | null => {
    if (stageRef.current !== 'count') return null;
    const at = sequencer.position();
    if (at === null) return null;
    const left = Math.ceil((originRef.current - at) / 4);
    // The clock starts a touch before its first beat, which must not show as one beat more.
    return at < 0 ? Math.min(left, COUNT / 4) : left;
  }, [sequencer]);

  const picture = useCallback((): TakePicture | null => {
    const at = sequencer.position();
    if (stageRef.current === 'adding') {
      const pattern = optionsRef.current.getPattern();
      const target = targetRef.current;
      const width = spanOf(target === 'piano' ? pattern.piano : (pattern.lanes[target] ?? {}), stepsIn(pattern));
      const base = target === 'piano' ? 0 : (pattern.lanes[target]?.pitch ?? 0);
      const notes = notesOf(pattern, target).flatMap((note) => [0, ...(note.chord ?? [])].map((up) => ({ start: note.start, length: note.length, offset: base + note.offset + up })));
      const open = at === null ? [] : [...openRef.current.values()].map((note) => ({ start: note.start % width, length: Math.min(width, at - note.start), offset: note.offset }));
      return { notes: [...notes, ...open], width, head: at === null ? null : ((at % width) + width) % width, willLoop: null };
    }
    if (stageRef.current !== 'take' || at === null) return null;
    const notes = [...notesRef.current, ...[...openRef.current.values()].map((note) => ({ ...note, length: Math.max(0.25, at - note.start) }))];
    if (notes.length === 0) return { notes: [], width: STEPS, head: null, willLoop: null };
    const first = Math.min(...notes.map((note) => note.start));
    const willLoop = spanFor(notes);
    const elapsed = at - first;
    let width = willLoop;
    while (width < elapsed && width < LONGEST) width *= 2;
    return { notes: notes.map((note) => ({ ...note, start: note.start - first })), width, head: Math.min(elapsed, width), willLoop };
  }, [sequencer]);

  return { stage, start, loopIt, finish, noteOn, noteOff, bend, beatsLeft, picture };
}

export type LooperApi = ReturnType<typeof useLooper>;
