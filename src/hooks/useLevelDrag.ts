import type { PointerEvent as ReactPointerEvent } from 'react';
import { dragLevel } from '../lib/level';
import { SWIPE_START } from '../lib/swipe';

export interface LevelDrag {
  level: number;
  onChange: (level: number) => void;
  onStart: () => void;
  onEnd: () => void;
}

/** Drag anything up or down to change its volume. A plain press is left alone, so it still clicks. */
export function startLevelDrag(event: ReactPointerEvent<HTMLElement>, { level, onChange, onStart, onEnd }: LevelDrag): void {
  if (event.button !== 0) return;
  const { currentTarget: target, pointerId, clientY } = event;
  let moving = false;
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) return;
    const travel = clientY - move.clientY;
    if (!moving) {
      if (Math.abs(travel) < SWIPE_START) return;
      moving = true;
      onStart();
    }
    onChange(dragLevel(level, travel - Math.sign(travel) * SWIPE_START));
  };
  const finish = (up: PointerEvent) => {
    if (up.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    if (!moving) return;
    onEnd();
    // The drag ends with a click on the same button. That click isn't a press.
    const swallow = (click: Event) => {
      click.stopPropagation();
      click.preventDefault();
    };
    target.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => target.removeEventListener('click', swallow, { capture: true }), 350);
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}
