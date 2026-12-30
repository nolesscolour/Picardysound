import { useCallback, useInsertionEffect, useRef } from 'react';

/** A handler that always sees the latest state but never changes identity, so memoised rows can skip redrawing. */
export function useEvent<Args extends unknown[], Result>(handler: (...args: Args) => Result): (...args: Args) => Result {
  const ref = useRef(handler);
  useInsertionEffect(() => {
    ref.current = handler;
  });
  return useCallback((...args: Args) => ref.current(...args), []);
}
