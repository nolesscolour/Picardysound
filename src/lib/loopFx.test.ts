import { describe, expect, it } from 'vitest';
import v7 from './fixtures/share-v7.txt?raw';
import { patternKey } from '../hooks/usePatternHistory';
import { styleLoop } from '../data/styles';
import { FX_REST, coerceFx, fxKey, withFx, withFxOn, type LoopFx } from './loopFx';
import { decodeLoopFile, encodeLoopFile } from './loopFile';
import { KITS } from './pads';
import { NO_FX_VERSION, NO_SPEED_VERSION, coerceAppState, decodeShare, encodeShare, patternFromShuffle, withBars } from './state';

const wet: LoopFx = withFx(withFxOn(withFxOn(FX_REST, 'layers', 'pump', true), 'layers', 'echo', true), 'beat', { filter: -40, amount: 85 });
const versionOf = (token: string) => atob(token.replace(/-/g, '+').replace(/_/g, '/')).charCodeAt(0);
const loop = { ...styleLoop('deep'), fx: wet };

describe('effects in a loop', () => {
  it('survive being saved, resized and shuffled', () => {
    expect(coerceAppState(JSON.parse(JSON.stringify({ ...loop, volume: 0.5, hoverSound: true })))?.fx).toEqual(wet);
    expect(withBars(loop, 4).fx).toEqual(wet);
    expect(patternFromShuffle(loop, [], 120).fx).toEqual(wet);
  });

  it('survive a share link', () => {
    const token = encodeShare(loop);
    expect(versionOf(token)).toBe(NO_SPEED_VERSION);
    expect(decodeShare(token)).toEqual(loop);
    expect(decodeShare(encodeShare({ ...loop, fx: withFxOn(withFx(wet, 'master', { filter: 100, amount: 0 }), 'master', 'swirl', true) }))?.fx.master).toEqual({ on: ['swirl'], filter: 100, amount: 0 });
  });

  it('leave the pads out of a link, because the pads aren’t in it', () => {
    const token = encodeShare({ ...styleLoop('deep'), fx: withFxOn(FX_REST, 'pads', 'echo', true) });
    expect(versionOf(token)).toBe(NO_FX_VERSION);
    expect(decodeShare(token)?.fx).toEqual(FX_REST);
  });

  it('go in a file, pads too', async () => {
    const pattern = { ...loop, fx: withFxOn(wet, 'pads', 'space', true) };
    expect((await decodeLoopFile(await encodeLoopFile({ pattern, pads: KITS[0].pads, recordings: [] }))).pattern.fx).toEqual(pattern.fx);
  });

  it('count as a change, but leave loops without any comparing as before', () => {
    expect(patternKey(loop)).not.toBe(patternKey(styleLoop('deep')));
    expect(fxKey(FX_REST)).toBe('');
    expect(fxKey(withFxOn(wet, 'layers', 'echo', false))).not.toBe(fxKey(wet));
  });

  it('never keep Build, Brake or nonsense', () => {
    expect(withFxOn(FX_REST, 'beat', 'build', true).beat.on).toEqual([]);
    expect(coerceFx({ beat: { on: ['brake', 'nope', 'grit', 'grit', 4], filter: 900, amount: 'loud' }, layers: 7, piano: null }).beat).toEqual({ on: ['grit'], filter: 100, amount: 60 });
    for (const bad of [undefined, null, 5, 'x', [], { beat: { on: 'echo' } }]) expect(coerceFx(bad)).toEqual(FX_REST);
  });

  it('are refused in a link when the bytes are wrong', () => {
    const bytes = [...atob(encodeShare(loop).replace(/-/g, '+').replace(/_/g, '/'))].map((letter) => letter.charCodeAt(0));
    const send = (all: number[]) => decodeShare(btoa(String.fromCharCode(...all)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    const at = bytes.length - 16;
    const swap = (index: number, value: number) => bytes.map((byte, i) => (i === at + index ? value : byte));
    expect(send(bytes)).toEqual(loop);
    expect(send(swap(1, 1))).toBeNull(); // Build
    expect(send(swap(2, 201))).toBeNull(); // filter
    expect(send(swap(3, 101))).toBeNull(); // amount
    expect(send(bytes.slice(0, -1))).toBeNull();
    expect(send([...bytes, 0])).toBeNull();
  });

  it('aren’t in links from version 7, which still open the same', () => {
    expect(versionOf(v7)).toBe(7);
    expect(decodeShare(v7)).toEqual(styleLoop('deep'));
    // A loop without effects is still written the old way, byte for byte.
    expect(encodeShare(styleLoop('deep'))).toBe(v7);
  });
});
