import { ROWS, getInstrument, type Instrument } from '../data/instruments';
import { partOf } from '../data/shuffle';
import { withEnergy } from '../lib/energy';
import { LANES } from '../lib/lanes';
import { cellNote, cueCellNote, cueLineChanges, heldLines, lineChanges, swingDelay, type PlaybackLayers, type PlayedNote } from '../lib/layers';
import { cellsAt } from '../lib/speed';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import type { AudioEngine, Bus } from './engine';
import type { LanePlayer } from './lanePlayer';
import type { Zone } from '../lib/zones';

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

/** Places inside a step swing with the tiles, so anything on the grid still lands on them. */
function timesWithin(step: number, time: number, stepDur: number, swing: number): (at: number) => number {
  const from = time + swingDelay(step, stepDur, swing);
  const to = time + stepDur + swingDelay(step + 1, stepDur, swing);
  return (at) => from + at * (to - from);
}

function playTiles(engine: AudioEngine, pattern: PatternSnapshot, step: number, timeAt: (at: number) => number, stepDur: number, bus: Bus, zone: Zone | null, noteFor: (row: number, cell: number) => PlayedNote | null): void {
  const loop = stepsIn(pattern);
  for (let row = 0; row < ROWS; row++) {
    const speed = pattern.rowSpeed[row];
    for (const { cell, at } of cellsAt(step, speed, loop)) {
      const note = noteFor(row, cell);
      if (!note) continue;
      const inst = getInstrument(pattern.rowInstruments[row]);
      engine.trigger(inst.kind, note.offset, timeAt(at), stepDur / speed, velocityFor(inst, cell), bus, note.chord, note.gain, zone);
    }
  }
}

/** Steps counted from the start. They differ while a page is looping a moment. */
export interface StepPlaces {
  step: number;
  tiles: number;
  layers: number;
  piano: number;
}

/** Everything one step of a loop sounds. The speakers and the audio download both come through here, so they can't differ. */
export function playStep(engine: AudioEngine, held: LanePlayer, loop: PatternSnapshot, { step, tiles, layers, piano }: StepPlaces, time: number, stepDur: number): void {
  const pattern = withEnergy(loop);
  const timeAt = timesWithin(step, time, stepDur, pattern.swing);
  playTiles(engine, pattern, tiles, timeAt, stepDur, 'live', 'beat', (row, cell) => cellNote(pattern, row, cell));
  held.sync((line) => lineChanges(pattern, line, line < LANES ? layers : piano), timeAt, heldLines(pattern), stepDur);
}

/** The same for the headphones. */
export function playCue(engine: AudioEngine, held: LanePlayer, { cue, ...solo }: PlaybackLayers, step: number, time: number, stepDur: number): void {
  const draft = cue && withEnergy(cue);
  const layers = { ...solo, cue: draft };
  const timeAt = timesWithin(step, time, stepDur, (draft ?? solo.live).swing);
  if (draft) playTiles(engine, draft, step, timeAt, stepDur, 'cue', null, (row, cell) => cueCellNote(layers, row, cell));
  held.sync((line) => cueLineChanges(layers, line, step), timeAt, draft ? heldLines(draft) : [], stepDur);
}
