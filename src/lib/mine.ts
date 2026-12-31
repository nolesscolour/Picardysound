import type { AppState, PatternSnapshot } from './state';
import { coerceAppState } from './state';

/** Your own loop, put safely aside when someone's link opens. */
const MINE_KEY = 'picardy-mine-v1';

/**
 * Called as a shared loop opens. If the loop being replaced was itself someone else's and you never
 * changed it, the one already put aside is still yours, so it stays.
 */
export function putAside(current: AppState, sharedKey: string, keyOf: (pattern: PatternSnapshot) => string, untouched: string): void {
  try {
    const key = keyOf(current);
    const saved = JSON.parse(window.localStorage.getItem(MINE_KEY) ?? 'null') as { openedAs?: unknown; loop?: unknown } | null;
    const loop = key === untouched || key === saved?.openedAs ? (saved?.loop ?? null) : current;
    if (loop) window.localStorage.setItem(MINE_KEY, JSON.stringify({ openedAs: sharedKey, loop }));
  } catch {
    // Private mode: nothing is saved anywhere, so there is nothing to protect.
  }
}

export function readAside(): AppState | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(MINE_KEY) ?? 'null') as { loop?: unknown } | null;
    return saved?.loop ? coerceAppState(saved.loop) : null;
  } catch {
    return null;
  }
}

export function forgetAside(): void {
  try {
    window.localStorage.removeItem(MINE_KEY);
  } catch {
    // Private mode.
  }
}
