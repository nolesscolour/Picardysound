import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { getAudioEngine } from '../audio/engine';
import { PITCH_RANGE } from '../data/instruments';
import { nextOffset } from '../lib/layers';
import { LEVEL_REST, dragLevel } from '../lib/level';
import { SWIPE_START, swipeNotches } from '../lib/swipe';
import { withCellLevel, withTile, type PatternSnapshot } from '../lib/state';
import type { HistoryApi } from './usePatternHistory';
import { useEvent } from './useEvent';

interface TileGestureOptions extends Pick<HistoryApi, 'apply' | 'beginGesture' | 'releaseGesture' | 'endGesture'> {
  patternRef: RefObject<PatternSnapshot>;
  /** Dragging a lit tile changes its volume instead of its note, and a tap only selects it. */
  levelMode: boolean;
  selectTile: (row: number, step: number, scope: 'auto' | 'tile') => void;
  /** Sound a tile after a short delay, so fast drags don't stack notes. */
  preview: (row: number, step: number, delay: number, velocity?: number) => void;
}

/** Tap toggles. Up and down on a lit tile tunes it, sideways erases. Dragging from an empty tile paints. In volume mode, lit tiles are safe from taps. */
export function useTileGestures({ patternRef, levelMode, apply, beginGesture, releaseGesture, endGesture, selectTile, preview }: TileGestureOptions) {
  const engine = getAudioEngine();
  /** One entry per finger, so several can work at once. */
  const fingersRef = useRef(new Map<number, () => void>());
  useEffect(() => {
    const fingers = fingersRef.current;
    return () => [...fingers.values()].forEach((finish) => finish());
  }, []);

  /** The tile being tuned, and where to float its note. */
  const [swipe, setSwipe] = useState<{ row: number; step: number; x: number; y: number } | null>(null);
  const swipingRef = useRef(false);
  // On scrolling layouts a held tile takes over the touch, so the page must not scroll under it.
  useEffect(() => {
    const hold = (event: TouchEvent) => {
      if (swipingRef.current && event.cancelable) event.preventDefault();
    };
    document.addEventListener('touchmove', hold, { passive: false });
    return () => document.removeEventListener('touchmove', hold);
  }, []);

  /** Move one tile to the next note up or down. Returns false at the end of the range. */
  const stepPitch = (row: number, step: number, direction: 1 | -1, options: { history?: boolean; coalesce?: string }) => {
    let moved = false;
    // Read from the updater, not the last render: a fast swipe takes several steps between renders.
    apply((current) => {
      const value = nextOffset(current, row, step, direction, PITCH_RANGE);
      if (value === null) return current;
      moved = true;
      return {
        ...current,
        cellPitch: current.cellPitch.map((cells, r) =>
          r === row ? cells.map((item, s) => (s === step ? value || null : item)) : cells,
        ),
      };
    }, options);
    return moved;
  };

  const track = (pointerId: number, onMove: (event: PointerEvent) => void, onEnd: () => void) => {
    const move = (event: PointerEvent) => {
      if (event.pointerId === pointerId) onMove(event);
    };
    const finish = (event?: PointerEvent) => {
      if (event && event.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      fingersRef.current.delete(pointerId);
      onEnd();
    };
    fingersRef.current.set(pointerId, finish);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  /** Follow one pointer up and down until it lifts, one note per notch. The whole swipe is a single undo. */
  const startSwipe = (pointerId: number, row: number, step: number, startY: number) => {
    fingersRef.current.get(pointerId)?.();
    selectTile(row, step, 'tile');
    beginGesture();
    swipingRef.current = true;
    const box = document.getElementById(`tile-${row}-${step}`)?.getBoundingClientRect();
    setSwipe({ row, step, x: box ? box.left + box.width / 2 : 0, y: box ? box.top : startY });
    void engine.unlock();
    if (levelMode) {
      const from = patternRef.current.cellLevel[row][step] ?? LEVEL_REST;
      const travelled = (event: PointerEvent) => startY - event.clientY;
      track(
        pointerId,
        (event) => {
          const travel = travelled(event);
          const level = dragLevel(from, Math.sign(travel) * Math.max(0, Math.abs(travel) - SWIPE_START));
          apply((current) => withCellLevel(current, row, step, level), { history: false });
          // Waits for the finger to settle, so a drag doesn't machine-gun the sound.
          preview(row, step, 110);
        },
        () => {
          swipingRef.current = false;
          setSwipe(null);
          releaseGesture();
        },
      );
      return;
    }
    let done = 0;
    track(
      pointerId,
      (event) => {
        const target = swipeNotches(startY, event.clientY);
        let changed = false;
        while (done !== target) {
          const direction = target > done ? 1 : -1;
          if (!stepPitch(row, step, direction, { history: false })) break;
          done += direction;
          changed = true;
        }
        if (changed) preview(row, step, 0);
      },
      () => {
        swipingRef.current = false;
        setSwipe(null);
        releaseGesture();
      },
    );
  };

  /** Paint or erase every tile the pointer crosses. */
  const startPaint = (pointerId: number, row: number, step: number, value: boolean) => {
    fingersRef.current.get(pointerId)?.();
    beginGesture();
    const visited = new Set<string>();
    const applyCell = (nextRow: number, nextStep: number) => {
      const id = `${nextRow}:${nextStep}`;
      if (visited.has(id)) return;
      visited.add(id);
      selectTile(nextRow, nextStep, 'auto');
      apply((current) => withTile(current, nextRow, nextStep, value), { history: false });
      if (value) preview(nextRow, nextStep, 25);
    };
    applyCell(row, step);
    if (value) {
      void engine.unlock().then((ok) => {
        if (ok) preview(row, step, 0);
      });
    }
    track(
      pointerId,
      (event) => {
        const tile = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-tile]');
        if (tile) applyCell(Number(tile.dataset.row), Number(tile.dataset.step));
      },
      releaseGesture,
    );
  };

  /** One switch, for taps, keyboards and assistive tools. */
  const toggle = (row: number, step: number) => {
    endGesture();
    selectTile(row, step, 'auto');
    const next = !patternRef.current.tiles[row][step];
    apply((current) => withTile(current, row, step, next));
    if (next) {
      void engine.unlock().then((ok) => {
        if (ok) preview(row, step, 0);
      });
    }
  };

  const onPointerDown = useEvent((event: ReactPointerEvent<HTMLButtonElement>, row: number, step: number) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    // Shift/Alt-click selects a tile for tuning without changing whether it is on.
    if (event.shiftKey || event.altKey) {
      event.preventDefault();
      selectTile(row, step, 'tile');
      document.getElementById(`tile-${row}-${step}`)?.focus({ preventScroll: true });
      void engine.unlock().then((ok) => {
        if (ok) preview(row, step, 0, 0.9);
      });
      return;
    }

    const { pointerId, clientX: startX, clientY: startY } = event;
    const isOn = patternRef.current.tiles[row][step];
    // Layouts that fit the window turn off touch scrolling on tiles, so fingers can paint and swipe like a mouse.
    const pageScrolls = event.pointerType === 'touch' && getComputedStyle(event.currentTarget).touchAction !== 'none';
    if (event.pointerType === 'touch') event.currentTarget.releasePointerCapture?.(pointerId);

    if (!isOn && !pageScrolls) {
      startPaint(pointerId, row, step, true);
      return;
    }

    // Wait to see what this press becomes: a tap, a swipe to tune, a drag to erase, or a page scroll.
    fingersRef.current.get(pointerId)?.();
    let holdTimer: number | null = null;
    const detach = () => {
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (fingersRef.current.get(pointerId) === detach) fingersRef.current.delete(pointerId);
    };
    function onMove(move: PointerEvent) {
      if (move.pointerId !== pointerId) return;
      const dx = Math.abs(move.clientX - startX);
      const dy = Math.abs(move.clientY - startY);
      if (Math.max(dx, dy) < SWIPE_START) return;
      detach();
      if (pageScrolls) return;
      if (dy > dx || levelMode) startSwipe(pointerId, row, step, startY);
      else startPaint(pointerId, row, step, false);
    }
    function onUp(up: PointerEvent) {
      if (up.pointerId !== pointerId) return;
      detach();
      if (!levelMode || !isOn) {
        toggle(row, step);
        return;
      }
      selectTile(row, step, 'tile');
      void engine.unlock().then((ok) => {
        if (ok) preview(row, step, 0);
      });
    }
    function onCancel(cancel: PointerEvent) {
      if (cancel.pointerId === pointerId) detach();
    }
    if (pageScrolls && isOn) {
      holdTimer = window.setTimeout(() => {
        detach();
        navigator.vibrate?.(8);
        startSwipe(pointerId, row, step, startY);
      }, 220);
    }
    fingersRef.current.set(pointerId, detach);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  });

  const onClick = useEvent((event: ReactMouseEvent<HTMLButtonElement>, row: number, step: number) => {
    // Mouse and touch presses are handled above; detail === 0 means keyboard or assistive activation.
    if (event.detail === 0) toggle(row, step);
  });

  const onTune = useEvent((row: number, step: number, direction: 1 | -1) => {
    selectTile(row, step, 'tile');
    if (stepPitch(row, step, direction, { coalesce: `pitch:tile:${row}:${step}` })) preview(row, step, 0);
  });

  return { swipe, onPointerDown, onClick, onTune };
}
