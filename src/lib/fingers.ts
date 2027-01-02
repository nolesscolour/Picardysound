/** Everything touching the screen. Views that move by themselves wait until it is empty. */
const down = new Set<number>();

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (event) => down.add(event.pointerId), true);
  for (const name of ['pointerup', 'pointercancel'] as const) window.addEventListener(name, (event) => down.delete(event.pointerId), true);
  window.addEventListener('blur', () => down.clear());
}

export const isTouching = () => down.size > 0;
