import { describe, expect, it } from 'vitest';
import { guessHeadphones, guessRoom, toOutputs } from '../audio/outputs';
import { cellOffset, cueCellOffset, layersHaveSound } from './layers';
import { createDefaultPattern, patternFromSteps } from './state';
import { runSteps, type StepClock } from './stepClock';

describe('step clock', () => {
  it('emits every step inside the horizon', () => {
    const clock: StepClock = { step: 14, time: 1 };
    const seen: number[] = [];
    runSteps(clock, 1, 1.35, (step) => (seen.push(step), 0.1));
    expect(seen).toEqual([14, 15, 0, 1]);
    expect(clock.step).toBe(18);
  });

  it('flags missed steps as late but still counts them, so bars stay in phase', () => {
    const clock: StepClock = { step: 0, time: 0 };
    const played: number[] = [];
    let bars = 0;
    runSteps(clock, 2, 2.05, (step, _time, late) => {
      if (step === 0) bars += 1;
      if (!late) played.push(step);
      return 0.125;
    });
    expect(played).toEqual([0]);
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
    expect(cellOffset(live, 0, 0)).toBe(0);
    expect(cellOffset(live, 0, 4)).toBeNull();
    expect(cueCellOffset({ live, cue, soloRow: null }, 0, 4)).toBe(0);
  });

  it('solo plays only that row, even when muted', () => {
    const layers = { live, cue, soloRow: 1 };
    expect(cueCellOffset(layers, 0, 4)).toBeNull();
    expect(cueCellOffset(layers, 1, 0)).toBe(0);
    expect(cueCellOffset({ ...layers, soloRow: null }, 1, 0)).toBeNull();
  });

  it('has no cue when cue is off', () => {
    expect(cueCellOffset({ live: createDefaultPattern(), cue: null, soloRow: null }, 0, 0)).toBeNull();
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
