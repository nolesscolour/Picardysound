import { describe, expect, it } from 'vitest';
import { PATCHES } from '../audio/patches';
import { snapToScale } from '../audio/harmony';
import { resolveKind } from '../lib/layers';
import { decodeShare, encodeShare } from '../lib/state';
import { GENRES, INSTRUMENTS, getInstrument } from './instruments';
import { generateShuffleSteps } from './shuffle';
import { STYLES, styleLoop } from './styles';

describe('starters', () => {
  it.each(GENRES.map(({ id }) => id))('%s is whole, in key and survives a link', (id) => {
    const loop = styleLoop(id);
    const style = STYLES[id];
    expect(style.beat).toHaveLength(10);
    expect(new Set(style.beat.map(([kind]) => kind)).size).toBe(10);
    expect(style.beat.every(([, hits]) => /^[x.]*$/.test(hits) && [0, 8, 16, 32].includes(hits.length))).toBe(true);
    // Nothing was dropped for want of room.
    expect(loop.lanes.map((lane) => lane.notes.length)).toEqual(style.layers.map((part) => part.notes.length));
    expect(loop.piano.notes).toHaveLength(style.tune.notes.length);
    const heard = [
      ...loop.lanes.flatMap((lane) => lane.notes.flatMap((note) => [0, ...(note.chord ?? [])].map((up) => [lane.kind, lane.pitch + note.offset + up] as const))),
      ...loop.piano.notes.map((note) => [loop.piano.kind, note.offset] as const),
    ];
    for (const [kind, offset] of heard) {
      const midi = getInstrument(kind).baseMidi! + offset;
      expect(snapToScale(midi, loop.key, loop.scale), `${kind} ${midi}`).toBe(midi);
      if (kind !== 'stab') expect(resolveKind(loop, kind, offset).offset).toBe(offset);
    }
    expect(decodeShare(encodeShare(loop))).toEqual(loop);
  });
});

describe('the sound library', () => {
  it('has a recipe for every new sound and something for every style', () => {
    expect(INSTRUMENTS).toHaveLength(109);
    expect(INSTRUMENTS.slice(18).every((inst) => inst.kind in PATCHES)).toBe(true);
    for (const { id } of GENRES) {
      const own = INSTRUMENTS.filter((inst) => inst.genres.includes(id));
      expect(new Set(own.map((inst) => inst.category)).size, id).toBeGreaterThanOrEqual(5);
    }
  });

  it('gives every sound something to do in a shuffle', () => {
    for (const inst of INSTRUMENTS) expect(generateShuffleSteps(Array(10).fill(inst.kind))[0].length, inst.kind).toBeGreaterThan(0);
  });
});
