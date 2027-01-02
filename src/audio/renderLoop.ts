import { stepsIn, type PatternSnapshot } from '../lib/state';
import { periodOf } from '../lib/speed';
import { SCOPES } from '../lib/zones';
import { encodeWav, joinUp, raise, trimEnd } from '../lib/wav';
import { AudioEngine } from './engine';
import { LanePlayer } from './lanePlayer';
import { playStep } from './playStep';

export const RATE = 44100;
/** Room before the first note, for the effects to switch on in. It is cut off again. */
const START = 0.06;
/** Seconds the last echoes get to die away. */
const TAIL = 7;
/** Notes are handed over this many seconds at a time, so a long file never holds more than it needs. */
const PIECE = 0.5;
const JOIN = 0.012;

export interface AudioJob {
  /** Times the loop goes round. */
  times: number;
  /** One round that begins with the echoes of the one before it, so it can repeat in another app without a gap. */
  joins: boolean;
}

const stepSeconds = (pattern: PatternSnapshot) => 60 / pattern.bpm / 4;
/** Seconds one whole round takes. A row at half speed needs two times through the tiles. */
export const roundSeconds = (pattern: PatternSnapshot) => periodOf(pattern) * stepSeconds(pattern);

/** Lengths worth offering, in whole rounds, closest to the seconds people ask for. */
export function audioChoices(pattern: PatternSnapshot): { id: string; label: string; job: AudioJob; seconds: number; passes: number }[] {
  const round = roundSeconds(pattern);
  /** Times the playhead crosses the tiles in one round. */
  const passes = periodOf(pattern) / stepsIn(pattern);
  const choices = [{ id: 'loop', label: passes > 1 ? 'The loop, twice round' : 'The loop, once', job: { times: 1, joins: true }, seconds: round, passes }];
  let most = 1;
  for (const wanted of [15, 30, 60]) {
    const times = Math.max(1, Math.round(wanted / round));
    if (times <= most && most > 1) continue;
    most = Math.max(2, times);
    choices.push({ id: `${wanted}`, label: `About ${wanted === 60 ? '1 minute' : `${wanted} seconds`}`, job: { times: most, joins: false }, seconds: most * round, passes: most * passes });
  }
  return choices;
}

/**
 * Play the loop into a file with the same engine the speakers use, faster than real time. Resolves to null when
 * `isStale` says nobody is waiting for it any more.
 */
export async function renderLoop(pattern: PatternSnapshot, { times, joins }: AudioJob, onProgress: (done: number) => void, isStale: () => boolean): Promise<Uint8Array<ArrayBuffer> | null> {
  const stepDur = stepSeconds(pattern);
  const round = periodOf(pattern);
  // Enough rounds first that echoes and the reverb are where they would be if it had been playing all along.
  const lead = joins ? Math.ceil(5 / (round * stepDur)) : 0;
  const steps = (lead + times) * round;
  const body = START + steps * stepDur;
  const seconds = body + (joins ? JOIN * 2 : TAIL);
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  const engine = new AudioEngine(ctx);
  engine.setFxTempo(pattern.bpm);
  for (const scope of SCOPES) engine.setFx(scope, pattern.fx[scope].on, pattern.fx[scope].filter / 100, pattern.fx[scope].amount / 100);
  engine.openFile();
  const held = new LanePlayer(engine, 'live');

  // A loop that joins up plays a little past its end, for the blend.
  const last = joins ? steps + 1 : steps;
  let step = 0;
  let ended = false;
  const feed = (until: number) => {
    for (; step < last && START + step * stepDur < until; step++) {
      const time = START + step * stepDur;
      engine.tickFx(step, time, stepDur);
      playStep(engine, held, pattern, { step, tiles: step, layers: step, piano: step }, time, stepDur);
    }
    if (step === last && !ended) {
      ended = true;
      if (!joins) held.sync(() => [], () => body, []);
    }
  };

  if (typeof ctx.suspend === 'function') {
    feed(PIECE * 2);
    for (let at = PIECE; at < seconds; at += PIECE) {
      void ctx.suspend(at).then(() => {
        // Nobody is waiting: let it run out in silence, which takes no time.
        if (!isStale()) feed(at + PIECE * 2);
        onProgress(at / seconds);
        void ctx.resume();
      });
    }
  } else {
    feed(Infinity);
  }
  const sound = await ctx.startRendering();
  if (isStale()) return null;

  const from = Math.round((START + lead * round * stepDur) * RATE);
  const length = Math.round(times * round * stepDur * RATE);
  const sides = [0, 1].map((side) => sound.getChannelData(side));
  let channels: Float32Array[];
  if (joins) {
    const blend = Math.round(JOIN * RATE);
    channels = sides.map((side) => {
      const loop = side.slice(from, from + length);
      joinUp(loop, side.slice(from + length, from + length + blend));
      return loop;
    });
  } else {
    channels = trimEnd(sides.map((side) => side.slice(from)), length, Math.round(0.05 * RATE));
  }
  raise(channels);
  return encodeWav(channels, RATE);
}
