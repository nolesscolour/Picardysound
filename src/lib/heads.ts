export interface Heads {
  /** Steps since the loop started, not wrapped. -1 when stopped. */
  playhead: number;
  /** Same, but following any looped zone in the room. */
  live: number;
  /** Seconds per step. */
  stepDur: number;
}

/**
 * The playhead lives outside React. It moves about eight times a second, and
 * redrawing the app that often is what made playback stutter.
 */
export interface HeadStore {
  get: () => Heads;
  set: (next: Heads) => void;
  subscribe: (listener: () => void) => () => void;
}

export const STOPPED: Heads = { playhead: -1, live: -1, stepDur: 0.14 };

export function createHeadStore(): HeadStore {
  let heads = STOPPED;
  const listeners = new Set<() => void>();
  return {
    get: () => heads,
    set: (next) => {
      heads = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
