import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { HeadStore } from '../lib/heads';
import { FINE, SHORTEST, toFine } from '../lib/lanes';
import { isTouching } from '../lib/fingers';
import { useEvent } from './useEvent';

/** Part of the loop on screen, in steps. */
export interface View {
  from: number;
  visible: number;
}

/** Closest zoom shows one beat, where a step is as wide as a thumb. */
export const CLOSEST = 4;

export interface Timeline extends View {
  /** Same object until it changes, so rows can be memoised on it. */
  view: View;
  loop: number;
  /** Width of the track in pixels. */
  width: number;
  /** Steps per grid line that a finger can hit at this zoom. */
  snap: number;
  zoomTo: (next: number, around: number) => void;
  follow: boolean;
  onToggleFollow: () => void;
  onRulerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

interface TimelineOptions {
  page: 'layers' | 'piano';
  loop: number;
  /** Holds the tracks. Wheels are read here, and `.held` notes inside it light up. */
  bodyRef: RefObject<HTMLElement | null>;
  /** The line that shows where playback is. Its parent is as wide as the track. */
  headRef: RefObject<HTMLElement | null>;
  heads: HeadStore;
  followDraft: boolean;
  /** Turn the page when the music leaves it. */
  follow: boolean;
  onFollow: (on: boolean) => void;
  /** Changes when the elements above appear or go. */
  mounted: boolean;
}

/** Zoom, ruler and playhead for a page of notes. Nothing really scrolls: `view` says which steps to draw. */
export function useTimeline({ page, loop, bodyRef, headRef, heads, followDraft, follow, onFollow, mounted }: TimelineOptions): Timeline {
  const [zoom, setZoom] = useState(1);
  const [scroll, setScroll] = useState(0);
  const visible = Math.max(CLOSEST, loop / zoom);
  const from = Math.max(0, Math.min(scroll, loop - visible));
  const viewRef = useRef<View>({ from, visible });
  if (viewRef.current.from !== from || viewRef.current.visible !== visible) viewRef.current = { from, visible };
  const view = viewRef.current;

  /** Zoom around a place in the loop, which stays where it is on screen. */
  const zoomTo = useEvent((next: number, around: number) => {
    const span = Math.max(CLOSEST, loop / next);
    if (span > loop || span === visible) return;
    setZoom(loop / span);
    setScroll(around - ((around - from) / visible) * span);
  });

  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const track = headRef.current?.parentElement;
    if (!track) return;
    const measure = () => setWidth(track.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [headRef, mounted]);

  /** You moved the view yourself, so it stays where you put it. */
  const letGo = useEvent(() => follow && onFollow(false));

  // A trackpad zooms with a pinch and slides sideways, as in any timeline.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const onWheel = (event: WheelEvent) => {
      const track = headRef.current?.parentElement?.getBoundingClientRect();
      if (!track) return;
      const { from: left, visible: span } = viewRef.current;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const around = left + (Math.max(0, Math.min(track.width, event.clientX - track.left)) / track.width) * span;
        zoomTo((loop / span) * 2 ** (-event.deltaY / 120), around);
        return;
      }
      const by = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
      if (span >= loop || Math.abs(by) < Math.abs(event.shiftKey ? 0 : event.deltaY)) return;
      event.preventDefault();
      letGo();
      setScroll(Math.max(0, Math.min(loop - span, left + (by / track.width) * span)));
    };
    body.addEventListener('wheel', onWheel, { passive: false });
    return () => body.removeEventListener('wheel', onWheel);
  }, [bodyRef, headRef, letGo, loop, mounted, zoomTo]);

  // A page at a time: a view that slides all the time is impossible to draw on.
  useEffect(() => {
    if (!follow || visible >= loop) return;
    return heads.subscribe(() => {
      const { playhead, pages } = heads.get();
      const head = followDraft ? playhead : pages[page];
      if (head < 0 || isTouching()) return;
      const step = head % loop;
      const { from: left, visible: span } = viewRef.current;
      if (step < left || step >= left + span) setScroll(Math.min(loop - span, Math.floor(step / span) * span));
    });
  }, [follow, followDraft, heads, loop, page, visible]);

  /** Drag the ruler to slide along the loop. */
  const onRulerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (visible >= loop || event.button !== 0) return;
    const { currentTarget: ruler, pointerId, clientX } = event;
    ruler.setPointerCapture(pointerId);
    letGo();
    const perPixel = visible / ruler.clientWidth;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId === pointerId) setScroll(Math.max(0, Math.min(loop - visible, from - (move.clientX - clientX) * perPixel)));
    };
    const stop = () => {
      ruler.removeEventListener('pointermove', onMove);
      ruler.removeEventListener('pointerup', stop);
      ruler.removeEventListener('pointercancel', stop);
    };
    ruler.addEventListener('pointermove', onMove);
    ruler.addEventListener('pointerup', stop);
    ruler.addEventListener('pointercancel', stop);
  };

  // One line glides across on the compositor. Held notes light up as it reaches them.
  useEffect(() => {
    const body = bodyRef.current;
    const line = headRef.current;
    if (!body || !line) return;
    let glide: Animation | null = null;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const paint = () => {
      const { playhead, pages, stepDur } = heads.get();
      const head = followDraft ? playhead : pages[page];
      const step = head < 0 ? -1 : head % loop;
      line.hidden = step < 0;
      body.querySelectorAll<HTMLElement>('.held').forEach((note) => {
        note.toggleAttribute('data-now', step >= 0 && step + 1 > Number(note.dataset.start) && step < Number(note.dataset.end));
      });
      glide?.cancel();
      if (step < 0) return;
      const place = (at: number) => `translateX(${((at - view.from) / view.visible) * 100}%)`;
      line.style.transform = place(step);
      if (!calm) {
        glide = line.animate([{ transform: place(step) }, { transform: place(step + 1) }], {
          duration: stepDur * 1000,
          fill: 'forwards',
        });
      }
    };
    paint();
    const unsubscribe = heads.subscribe(paint);
    return () => {
      unsubscribe();
      glide?.cancel();
    };
  }, [bodyRef, followDraft, headRef, heads, loop, mounted, page, view]);

  // Four bars on a phone puts a step at five pixels. Snap to something a finger can hit.
  const snap = [1, 2, 4].find((size) => (width / visible) * size >= 11) ?? 4;
  return { view, from, visible, loop, width, snap, zoomTo, follow, onToggleFollow: () => onFollow(!follow), onRulerDown };
}

/** Where a drawing reaches, either way from where it began, so drawing backwards works too. */
export function drawnSpan(origin: number, at: number, first: number, grid: number | null): { start: number; length: number } {
  const left = grid ? Math.floor(at / grid) * grid : toFine(at);
  const right = grid ? Math.ceil(at / grid) * grid : toFine(at);
  const start = Math.max(first, Math.min(origin, left));
  const end = at < origin ? origin + (grid ?? 0) : right;
  return { start, length: Math.max(grid ?? SHORTEST, end - start) };
}

/** Rounds to the grid, or to something too fine to hear without one. */
export const settle = (value: number, grid: number | null) => (grid ? Math.round(value / grid) * grid : Math.round(value / FINE) * FINE);
