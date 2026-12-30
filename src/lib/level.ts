import { clamp } from '../audio/theory';

/** Volume in percent. 100 is the sound as it comes, 200 is as loud as it goes. */
export const LEVEL_REST = 100;
export const LEVEL_MAX = 200;

export const levelOf = (item: { level?: number }): number => item.level ?? LEVEL_REST;

/**
 * Loudness multiplier for levels that stack, such as a tile on its row. Squared, because ears hear
 * that as even steps: 50 sounds about half as loud, and 200 adds 12 dB.
 */
export function gainOf(...levels: number[]): number {
  return Math.min(8, levels.reduce((gain, level) => gain * (level / 100) ** 2, 1));
}

/** Stored only when it differs from normal, so untouched loops stay small and old ones stay equal. */
export function withLevel<T extends { level?: number }>(item: T, level: number): T {
  const next = coerceLevel(level);
  if (levelOf(item) === next) return item;
  const { level: _level, ...rest } = item;
  return (next === LEVEL_REST ? rest : { ...rest, level: next }) as T;
}

export function coerceLevel(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, 0, LEVEL_MAX)) : LEVEL_REST;
}

/** Percent per pixel when dragging. A full lift is a short, comfortable swipe. */
const PER_PIXEL = 0.8;

/** Level after a vertical drag. It settles on 100 when it passes close by, so normal is easy to find again. */
export function dragLevel(from: number, travel: number): number {
  const level = clamp(from + travel * PER_PIXEL, 0, LEVEL_MAX);
  return Math.abs(level - LEVEL_REST) <= 3 ? LEVEL_REST : Math.round(level);
}
