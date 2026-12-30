/** Pixels a press must travel before it counts as a drag rather than a tap. */
export const SWIPE_START = 7;
/** Pixels of travel per note. */
export const SWIPE_NOTCH = 16;

/** Notes to move for a vertical swipe. Up is positive. The first note arrives early so the swipe feels connected. */
export function swipeNotches(startY: number, y: number): number {
  const travel = startY - y;
  const size = Math.max(0, Math.abs(travel) - SWIPE_START);
  return size === 0 ? 0 : Math.sign(travel) * Math.ceil(size / SWIPE_NOTCH);
}
