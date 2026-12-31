import { describe, expect, it } from 'vitest';
import { createDefaultPattern } from './state';
import { allKeys, openAt, wideKeys } from './keyboard';

const minor = createDefaultPattern();

describe('the keyboard', () => {
  it('has six octaves with black keys where a piano has them', () => {
    const keys = allKeys({ ...minor, scale: 'free' }, 'piano');
    expect(keys).toHaveLength(73);
    expect(keys.filter((key) => key.isBlack)).toHaveLength(30);
    expect(keys.every((key) => key.fits)).toBe(true);
  });

  it('plays the nearest right note from a wrong key', () => {
    const keys = allKeys(minor, 'piano');
    const wrong = keys.filter((key) => !key.fits);
    expect(wrong).toHaveLength(30);
    expect(wrong.every((key) => Math.abs(key.heard - key.offset) === 1)).toBe(true);
    expect(wideKeys(keys, true).every((key) => key.fits)).toBe(true);
  });

  it('gives drums plain keys', () => {
    const keys = allKeys(minor, 'conga');
    expect(keys).toHaveLength(25);
    expect(wideKeys(keys, false)).toHaveLength(25);
    expect(keys[12].label).toBe('0');
  });

  it('opens with the home note on screen', () => {
    for (const kind of ['piano', 'bass808', 'whistle', 'kick'] as const) {
      const wide = wideKeys(allKeys(minor, kind), false);
      for (const count of [8, 14, 24]) {
        const from = openAt(wide, Math.min(count, wide.length));
        expect(wide.slice(from, from + count).some((key) => key.isHome)).toBe(true);
      }
    }
  });
});
