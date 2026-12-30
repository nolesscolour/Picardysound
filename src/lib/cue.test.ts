import { describe, expect, it } from 'vitest';
import { guessHeadphones, guessRoom, toOutputs } from '../audio/outputs';
import { cellNote, cueCellNote, layersHaveSound, nextOffset, resolveNote, swingDelay } from './layers';
import { createDefaultPattern, patternFromSteps, withBars } from './state';
import { rollStep, type Roll } from './roll';
import { swipeNotches } from './swipe';
import { runSteps, type StepClock } from './stepClock';

describe('step clock', () => {
  it('emits every step inside the horizon', () => {
    const clock: StepClock = { step: 14, time: 1 };
    const seen: number[] = [];
    runSteps(clock, 1, 1.35, (step) => (seen.push(step), 0.1));
    expect(seen).toEqual([14, 15, 16, 17]);
    expect(clock.step).toBe(18);
  });

  it('flags missed steps as late but still counts them, so bars stay in phase', () => {
    const clock: StepClock = { step: 0, time: 0 };
    const played: number[] = [];
    let bars = 0;
    runSteps(clock, 2, 2.05, (step, _time, late) => {
      if (step % 16 === 0) bars += 1;
      if (!late) played.push(step);
      return 0.125;
    });
    expect(played).toEqual([16]);
    expect(bars).toBe(2);
    expect(clock.step).toBe(17);
  });

  it('stops instead of looping forever on a bad duration', () => {
    const clock: StepClock = { step: 0, time: 0 };
    runSteps(clock, 0, 1, () => Number.NaN);
    expect(clock.step).toBe(0);
  });
});

describe('live and cue layers', () => {
  const live = patternFromSteps([[0]], 100);
  const cue = patternFromSteps([[4], [0]], 120, { muted: [false, true] });

  it('keeps the draft out of the room', () => {
    expect(cellNote(live, 0, 0)?.offset).toBe(0);
    expect(cellNote(live, 0, 4)).toBeNull();
    expect(cueCellNote({ live, cue, soloRow: null }, 0, 4)?.offset).toBe(0);
  });

  it('solo plays only that row, even when muted', () => {
    const layers = { live, cue, soloRow: 1 };
    expect(cueCellNote(layers, 0, 4)).toBeNull();
    expect(cueCellNote(layers, 1, 0)?.offset).toBe(0);
    expect(cueCellNote({ ...layers, soloRow: null }, 1, 0)).toBeNull();
  });

  it('has no cue when cue is off', () => {
    expect(cueCellNote({ live: createDefaultPattern(), cue: null, soloRow: null }, 0, 0)).toBeNull();
  });

  it('counts sound in either layer', () => {
    const empty = patternFromSteps([], 100);
    expect(layersHaveSound({ live: empty, cue: null, soloRow: null })).toBe(false);
    expect(layersHaveSound({ live: empty, cue, soloRow: null })).toBe(true);
    expect(layersHaveSound({ live: empty, cue, soloRow: 5 })).toBe(false);
  });
});

describe('output devices', () => {
  const out = (deviceId: string, label: string) => ({ kind: 'audiooutput' as const, deviceId, label });
  const devices = toOutputs([
    out('default', 'Default - AirPods'),
    out('a', 'MacBook Pro Speakers'),
    out('b', 'AirPods Pro'),
    out('b', 'AirPods Pro'),
    out('c', ''),
    { kind: 'audioinput', deviceId: 'm', label: 'Microphone' },
  ]);

  it('lists real, labelled outputs once', () => {
    expect(devices.map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('guesses headphones and a different room output', () => {
    expect(guessHeadphones(devices)?.id).toBe('b');
    expect(guessRoom(devices, 'b')?.id).toBe('a');
  });
});

describe('key, scale and chords', () => {
  const inKey = { swing: 50, key: 9, scale: 'minor', chord: 'match' } as const;
  const at = (feel: object, rowPitch: number[] = []) =>
    patternFromSteps([[0], [], [], [0], [], [0, 8]], 100, { rowPitch, feel: { ...inKey, ...feel } });

  it('snaps pitched rows into the scale without touching the stored tuning', () => {
    const pattern = at({}, [0, 0, 0, 4]); // acid bass: A + 4 = C#, not in A minor
    expect(resolveNote(pattern, 3, 0).offset).toBe(3);
    expect(pattern.rowPitch[3]).toBe(4);
    expect(resolveNote({ ...pattern, scale: 'free' }, 3, 0).offset).toBe(4);
  });

  it('leaves the kick alone', () => {
    expect(resolveNote(at({}, [1]), 0, 0).offset).toBe(1);
  });

  it('builds the stab from the scale: C in A minor is C major seventh', () => {
    expect(resolveNote(at({}), 5, 0)).toMatchObject({ offset: 0, chord: [0, 4, 7, 11] });
    expect(resolveNote(at({ scale: 'free' }), 5, 0).chord).toEqual([0, 3, 7, 10]);
  });

  it('Picardy resolves only the last stab, to the major chord on the home note', () => {
    const pattern = at({ chord: 'picardy' });
    expect(resolveNote(pattern, 5, 0).chord).toEqual([0, 4, 7, 11]);
    expect(resolveNote(pattern, 5, 8)).toMatchObject({ offset: -3, chord: [0, 4, 7, 12] });
  });

  it('a nudge always lands on a different note, or stops at the end', () => {
    expect(nextOffset(at({}), 3, null, 1, 12)).toBe(2);
    expect(nextOffset(at({ scale: 'free' }), 3, null, 1, 12)).toBe(1);
    expect(nextOffset(at({}, [0, 0, 0, 12]), 3, null, 1, 12)).toBeNull();
  });
});

describe('bars and swing', () => {
  it('growing repeats the loop and shrinking trims it', () => {
    const one = patternFromSteps([[0, 5]], 100);
    const two = withBars(one, 2);
    expect(two.tiles[0].flatMap((on, step) => (on ? [step] : []))).toEqual([0, 5, 16, 21]);
    expect(withBars(two, 1)).toEqual(one);
  });

  it('loops of different lengths stay in phase', () => {
    const short = patternFromSteps([[0]], 100);
    const long = patternFromSteps([[16]], 100, { bars: 2 });
    expect(cellNote(short, 0, 16)).not.toBeNull();
    expect(cellNote(long, 0, 0)).toBeNull();
    expect(cellNote(long, 0, 48)).not.toBeNull();
  });

  it('delays only the second 16th of each pair', () => {
    expect(swingDelay(1, 0.1, 50)).toBe(0);
    expect(swingDelay(2, 0.1, 75)).toBe(0);
    expect(swingDelay(1, 0.1, 75)).toBeCloseTo(0.05);
  });
});

describe('swipe to tune', () => {
  it('ignores small movement, then moves one note per notch in both directions', () => {
    expect(swipeNotches(100, 95)).toBe(0);
    expect(swipeNotches(100, 90)).toBe(1);
    expect(swipeNotches(100, 100 - 7 - 17)).toBe(2);
    expect(swipeNotches(100, 100 + 7 + 33)).toBe(-3);
  });
});

describe('looping a zone', () => {
  it('repeats the zone you pressed in, then rejoins the running beat', () => {
    const roll: Roll = { size: 4, start: null };
    expect([6, 7, 8, 9, 10, 11, 12].map((step) => rollStep(step, roll))).toEqual([6, 7, 4, 5, 6, 7, 4]);
    expect(rollStep(13, null)).toBe(13);
  });

  it('a quarter-beat loop sticks on one step', () => {
    const roll: Roll = { size: 1, start: null };
    expect([5, 6, 7].map((step) => rollStep(step, roll))).toEqual([5, 5, 5]);
  });
});
