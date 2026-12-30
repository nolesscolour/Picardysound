import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Ellipsis, KeyboardMusic, Magnet, Mic, Minus, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { PITCH_RANGE, STEPS, getInstrument, noteFor } from '../data/instruments';
import type { HeadStore } from '../lib/heads';
import {
  LANES,
  SHORTEST,
  addNote,
  freeSpan,
  lengthLabel,
  levelNote,
  moveNote,
  removeNote,
  stretchEnd,
  stretchStart,
  toFine,
  tuneNote,
  type HeldNote,
  type Lane,
} from '../lib/lanes';
import { nextHeard, resolveKind, type Feel } from '../lib/layers';
import { LEVEL_MAX, LEVEL_REST, dragLevel, levelOf, withLevel } from '../lib/level';
import { SWIPE_START, swipeNotches } from '../lib/swipe';
import { startLevelDrag } from '../hooks/useLevelDrag';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import { useEvent } from '../hooks/useEvent';
import { useFeel } from './Board';
import { LaneMenu } from './LaneMenu';
import { Slider } from './Slider';

export interface LaneSelection {
  lane: number;
  /** Start of the selected note, or null when only the layer is selected. */
  start: number | null;
}

interface LanesViewProps {
  pattern: PatternSnapshot;
  heads: HeadStore;
  followDraft: boolean;
  selection: LaneSelection;
  /** No room for note names and mutes on every line. */
  compact: boolean;
  /** Show volumes, and drag notes up or down to change them. */
  levelMode: boolean;
  /** Hold notes to the grid. Off, they go exactly where you put them. */
  snapOn: boolean;
  onToggleSnap: () => void;
  /** `live` edits belong to a drag and share one undo. */
  onEdit: (lane: number, change: (lane: Lane) => Lane, live?: boolean) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  /** Picking a layer sounds it, unless `quiet`. */
  onSelect: (selection: LaneSelection, quiet?: boolean) => void;
  onAdd: (anchor: HTMLElement) => void;
  /** Record something with the microphone onto a new layer. */
  onRecordSound: () => void;
  keysOpen: boolean;
  onToggleKeys: () => void;
  onDuplicate: (lane: number) => void;
  onDelete: (lane: number) => void;
  onOpenPicker: (lane: number, anchor: HTMLElement) => void;
  onToggleMute: (lane: number) => void;
  /** Hold a sound while the pointer is down. Silent while the loop is playing, which already plays it. */
  onAudition: (finger: number, lane: number, note: Pick<HeldNote, 'offset' | 'level'> | null) => void;
}

/** Part of the loop on screen, in steps. */
interface View {
  from: number;
  visible: number;
}

/** Closest zoom shows one beat, where a step is as wide as a thumb. */
const CLOSEST = 4;

const heardName = (feel: Feel, lane: Lane, offset: number) =>
  noteFor(getInstrument(lane.kind), resolveKind(feel, lane.kind, lane.pitch + offset).offset);

export function nextNoteOffset(feel: Feel, lane: Lane, offset: number, direction: 1 | -1): number | null {
  return nextHeard((value) => resolveKind(feel, lane.kind, lane.pitch + value).offset, offset, direction, PITCH_RANGE);
}

interface LaneRowProps {
  index: number;
  lane: Lane;
  view: View;
  feel: Feel;
  levelMode: boolean;
  /** -2 not selected, -1 the layer itself, otherwise the start of the selected note. */
  selected: number;
  compact: boolean;
  onTrackDown: (event: ReactPointerEvent<HTMLDivElement>, index: number) => void;
  onNoteKey: (event: ReactKeyboardEvent, index: number, note: HeldNote) => void;
  onSelect: (selection: LaneSelection) => void;
  onRemove: (index: number, start: number) => void;
  onOpenMenu: (lane: number, anchor: HTMLElement) => void;
  onToggleMute: (lane: number) => void;
  onLevelDown: (event: ReactPointerEvent<HTMLElement>, index: number) => void;
}

const LaneRow = memo(function LaneRow({
  index,
  lane,
  view,
  feel,
  levelMode,
  selected,
  compact,
  onTrackDown,
  onNoteKey,
  onSelect,
  onRemove,
  onOpenMenu,
  onToggleMute,
  onLevelDown,
}: LaneRowProps) {
  const inst = getInstrument(lane.kind);
  const isCurrent = selected >= -1;
  return (
    <div
      className={`laneRow ${isCurrent ? 'is-current' : ''} ${lane.muted ? 'is-row-muted' : ''}`}
      style={{ '--row-color': inst.color } as CSSProperties}
    >
      <div className="rowLabel">
        <button
          type="button"
          className="rowPick"
          aria-pressed={isCurrent}
          aria-label={`Select layer ${index + 1}, ${inst.name}, ${heardName(feel, lane, 0)}${lane.muted ? ', muted' : ''}${levelOf(lane) !== LEVEL_REST ? `, volume ${levelOf(lane)}%` : ''}`}
          onPointerDown={levelMode ? (event) => onLevelDown(event, index) : undefined}
          onClick={() => onSelect({ lane: index, start: null })}
        >
          <span className="rowName">{inst.name}</span>
          <span className="laneNote">{lane.muted ? 'Muted' : levelMode ? `${levelOf(lane)}%` : heardName(feel, lane, 0)}</span>
        </button>
        {!compact && (
          <button
            type="button"
            className="rowMute"
            aria-pressed={lane.muted}
            aria-label={`Mute layer ${index + 1}, ${inst.name}`}
            onClick={() => onToggleMute(index)}
          >
            M
          </button>
        )}
        <button
          type="button"
          className="laneMore"
          aria-haspopup="menu"
          aria-label={`Options for layer ${index + 1}, ${inst.name}`}
          onClick={(event) => onOpenMenu(index, event.currentTarget)}
        >
          <Ellipsis size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="laneTrack" data-lane={index} onPointerDown={(event) => onTrackDown(event, index)}>
        {lane.notes.map((note) => {
          const name = heardName(feel, lane, note.offset);
          const level = levelOf(note);
          const showLevel = levelMode || level !== LEVEL_REST;
          return (
            <button
              type="button"
              // Keyed by order, so a note keeps its element (and focus) while it is dragged.
              key={lane.notes.indexOf(note)}
              className={`held ${selected === note.start ? 'is-selected' : ''} ${showLevel ? 'has-level' : ''}`}
              data-start={note.start}
              data-end={note.start + note.length}
              style={{ left: `${((note.start - view.from) / view.visible) * 100}%`, width: `${(note.length / view.visible) * 100}%`, '--level': level / LEVEL_MAX } as CSSProperties}
              aria-pressed={selected === note.start}
              aria-label={`${inst.name}, ${name}, from step ${Number((note.start + 1).toFixed(2))}, ${lengthLabel(note.length)} long${level !== LEVEL_REST ? `, volume ${level}%` : ''}`}
              onKeyDown={(event) => onNoteKey(event, index, note)}
              onClick={(event) => event.detail === 0 && onSelect({ lane: index, start: note.start })}
              onDoubleClick={() => onRemove(index, note.start)}
            >
              <i aria-hidden="true" />
              <span aria-hidden="true">{levelMode ? `${level}%` : name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

/** Sounds that hold for as long as you draw them, looping with the tiles. Add up to sixteen. */
export function LanesView({
  pattern,
  heads,
  followDraft,
  selection,
  compact,
  levelMode,
  snapOn,
  onToggleSnap,
  onEdit,
  onGestureStart,
  onGestureEnd,
  onSelect,
  onAdd,
  onRecordSound,
  keysOpen,
  onToggleKeys,
  onDuplicate,
  onDelete,
  onOpenPicker,
  onToggleMute,
  onAudition,
}: LanesViewProps) {
  const loop = stepsIn(pattern);
  const feel = useFeel(pattern);
  const hasLanes = pattern.lanes.length > 0;
  const bodyRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ lane: number; anchor: HTMLElement } | null>(null);
  const closeMenu = useEvent(() => setMenu(null));
  const openMenu = useEvent((index: number, anchor: HTMLElement) => {
    onSelect({ lane: index, start: null }, true);
    setMenu({ lane: index, anchor });
  });
  /** One entry per finger, so several can draw at once. */
  const fingersRef = useRef(new Map<number, () => void>());
  useEffect(() => {
    const fingers = fingersRef.current;
    return () => [...fingers.values()].forEach((finish) => finish());
  }, []);

  // A layer you just added may be below the fold.
  useEffect(() => {
    bodyRef.current?.querySelector('.laneRow.is-current')?.scrollIntoView({ block: 'nearest' });
  }, [selection.lane, pattern.lanes.length]);

  const [zoom, setZoom] = useState(1);
  const [scroll, setScroll] = useState(0);
  const visible = Math.max(CLOSEST, loop / zoom);
  const from = Math.max(0, Math.min(scroll, loop - visible));
  const viewRef = useRef<View>({ from, visible });
  if (viewRef.current.from !== from || viewRef.current.visible !== visible) viewRef.current = { from, visible };
  const view = viewRef.current;
  /** Zoom around a place in the loop, which stays where it is on screen. */
  const zoomTo = useEvent((next: number, around: number) => {
    const width = Math.max(CLOSEST, loop / next);
    if (width > loop || width === visible) return;
    setZoom(loop / width);
    setScroll(around - ((around - from) / visible) * width);
  });

  // Four bars on a phone puts a step at five pixels. Snap to something a finger can hit.
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const track = headRef.current?.parentElement;
    if (!track) return;
    const measure = () => setWidth(track.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [hasLanes]);
  const snap = [1, 2, 4].find((size) => (width / visible) * size >= 11) ?? 4;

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
      setScroll(Math.max(0, Math.min(loop - span, left + (by / track.width) * span)));
    };
    body.addEventListener('wheel', onWheel, { passive: false });
    return () => body.removeEventListener('wheel', onWheel);
  }, [hasLanes, loop, zoomTo]);

  /** Drag the ruler to slide along the loop. */
  const handleRulerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (visible >= loop || event.button !== 0) return;
    const { currentTarget: ruler, pointerId, clientX } = event;
    ruler.setPointerCapture(pointerId);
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
      const { playhead, live, stepDur } = heads.get();
      const head = followDraft ? playhead : live;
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
  }, [followDraft, hasLanes, heads, loop, view]);

  const handleTrackDown = useEvent((event: ReactPointerEvent<HTMLDivElement>, index: number) => {
    if (event.button !== 0) return;
    const track = event.currentTarget;
    const { pointerId, clientX: startX, clientY: startY } = event;
    fingersRef.current.get(pointerId)?.();
    if (event.pointerType === 'touch') (event.target as Element).releasePointerCapture?.(pointerId);
    const box = track.getBoundingClientRect();
    const stepWidth = box.width / visible;
    const stepAt = (x: number) => from + (x - box.left) / stepWidth;
    const toGrid = (value: number) => (snapOn ? Math.round(value / snap) * snap : toFine(value));
    const lane = pattern.lanes[index];
    const touch = event.pointerType === 'touch';
    const pressed = stepAt(startX);

    const element = (event.target as Element).closest<HTMLElement>('.held');
    let note = element ? lane.notes.find((item) => item.start === Number(element.dataset.start)) : undefined;
    // The chosen note's ends can also be caught from just outside it, which is what makes a short one easy to stretch.
    if (!note && selection.lane === index) {
      const reach = (touch ? 16 : 7) / stepWidth;
      const chosen = lane.notes.find((item) => item.start === selection.start);
      if (chosen && pressed > chosen.start - reach && pressed < chosen.start + chosen.length + reach) note = chosen;
    }
    let start = note ? note.start : snapOn ? Math.floor(pressed / snap) * snap : toFine(pressed);
    let mode: 'press' | 'draw' | 'end' | 'start' | 'move' | 'tune' | 'level' = 'press';
    let offset = 0;
    let level = LEVEL_REST;
    let grab = 0;
    /** Room to draw in, and where the drawing began. */
    let room = { from: 0, to: loop };

    if (note) {
      offset = note.offset;
      level = levelOf(note);
      const edge = Math.min(touch ? 24 : 12, (note.length * stepWidth) / 3) / stepWidth;
      const end = start + note.length;
      if (end - pressed < edge) mode = 'end';
      else if (pressed - start < edge) mode = 'start';
      // Keep the finger's distance from what it holds, so nothing jumps when the drag begins.
      grab = pressed - (mode === 'end' ? end : start);
      onGestureStart();
    } else {
      // Pressing just before a note that is off the grid still finds the gap around it.
      const gap = freeSpan(lane, Math.min(loop, Math.max(0, pressed)), loop);
      if (gap.to - gap.from < SHORTEST) return;
      start = Math.max(gap.from, Math.min(start, gap.to - SHORTEST));
      onGestureStart();
      room = gap;
      onEdit(index, (current) => addNote(current, start, snapOn ? snap : SHORTEST, loop), true);
      mode = 'draw';
    }
    onSelect({ lane: index, start });
    onAudition(pointerId, index, { offset, level });
    const levelFrom = level;
    const origin = start;

    let moved = false;
    let notches = 0;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      const dx = move.clientX - startX;
      const dy = move.clientY - startY;
      if (!moved) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_START) return;
        moved = true;
        if (mode === 'press') mode = Math.abs(dy) <= Math.abs(dx) ? 'move' : levelMode ? 'level' : 'tune';
      }
      const at = stepAt(move.clientX);
      if (mode === 'draw') {
        // Either way from where it began, so drawing backwards works too.
        const least = snapOn ? snap : SHORTEST;
        const left = snapOn ? Math.floor(at / snap) * snap : toFine(at);
        const right = snapOn ? Math.ceil(at / snap) * snap : toFine(at);
        const next = Math.max(room.from, Math.min(origin, left));
        const end = at < origin ? origin + (snapOn ? snap : 0) : right;
        let landed = start;
        onEdit(
          index,
          (current) => {
            const without = removeNote(current, start);
            const drawn = addNote(without, next, Math.max(least, end - next), loop);
            if (drawn === without) return current;
            landed = next;
            return drawn;
          },
          true,
        );
        if (landed !== start) {
          start = landed;
          onSelect({ lane: index, start });
        }
      } else if (mode === 'end') {
        onEdit(index, (current) => stretchEnd(current, start, toGrid(at - grab), loop), true);
      } else if (mode === 'move' || mode === 'start') {
        const change = mode === 'move' ? moveNote : stretchStart;
        const target = toGrid(at - grab);
        let next = start;
        onEdit(
          index,
          (current) => {
            const [changed, landed] = change(current, start, target, loop);
            next = landed;
            return changed;
          },
          true,
        );
        if (next !== start) {
          start = next;
          onSelect({ lane: index, start });
        }
      } else if (mode === 'level') {
        level = dragLevel(levelFrom, -Math.sign(dy) * Math.max(0, Math.abs(dy) - SWIPE_START));
        onEdit(index, (current) => levelNote(current, start, level), true);
        onAudition(pointerId, index, { offset, level });
      } else if (mode === 'tune') {
        const target = swipeNotches(startY, move.clientY);
        const before = offset;
        while (notches !== target) {
          const direction = target > notches ? 1 : -1;
          const next = nextNoteOffset(feel, lane, offset, direction);
          if (next === null) break;
          offset = next;
          notches += direction;
        }
        if (offset !== before) {
          onEdit(index, (current) => tuneNote(current, start, offset), true);
          onAudition(pointerId, index, { offset, level });
        }
      }
    };
    const finish = (up?: PointerEvent) => {
      if (up && up.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      fingersRef.current.delete(pointerId);
      // A plain press leaves one beat, which is easy to see and to grab.
      if (mode === 'draw' && !moved) onEdit(index, (current) => stretchEnd(current, start, start + 4, loop), true);
      onAudition(pointerId, index, null);
      onGestureEnd();
    };
    fingersRef.current.set(pointerId, () => finish());
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  });

  const remove = useEvent((index: number, start: number) => {
    onEdit(index, (lane) => removeNote(lane, start));
    onSelect({ lane: index, start: null });
  });

  /** How far a button or arrow key moves an edge. */
  const nudge = snapOn ? snap : SHORTEST;

  const dragLaneLevel = useEvent((event: ReactPointerEvent<HTMLElement>, index: number) => {
    startLevelDrag(event, {
      level: levelOf(pattern.lanes[index]),
      onChange: (level) => onEdit(index, (current) => withLevel(current, level), true),
      onStart: () => {
        onSelect({ lane: index, start: null }, true);
        onGestureStart();
      },
      onEnd: onGestureEnd,
    });
  });

  const handleNoteKey = useEvent((event: ReactKeyboardEvent, index: number, note: HeldNote) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(index, note.start);
      return;
    }
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
    const by = direction * nudge;
    const lane = pattern.lanes[index];
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const offset = nextNoteOffset(feel, lane, note.offset, direction);
      if (offset !== null) onEdit(index, (current) => tuneNote(current, note.start, offset));
    } else if (event.shiftKey) {
      onEdit(index, (current) => stretchEnd(current, note.start, note.start + note.length + by, loop));
    } else {
      onSelect({ lane: index, start: moveNote(lane, note.start, note.start + by, loop)[1] });
      onEdit(index, (current) => moveNote(current, note.start, note.start + by, loop)[0]);
    }
  });

  const lane = pattern.lanes[selection.lane];
  const note = lane?.notes.find((item) => item.start === selection.start) ?? null;
  const addAtGap = (index: number) => {
    for (let start = 0; start < loop; start += 4) {
      if (freeSpan(pattern.lanes[index], start, loop).to - start < 4) continue;
      onEdit(index, (current) => addNote(current, start, 8, loop));
      onSelect({ lane: index, start });
      return;
    }
  };
  const stretch = (by: number) => {
    if (note) onEdit(selection.lane, (current) => stretchEnd(current, note.start, note.start + note.length + by, loop));
  };
  const count = pattern.lanes.length;
  const target = note ?? lane;
  const setLevel = (level: number) =>
    onEdit(selection.lane, (current) => (note ? levelNote(current, note.start, level) : withLevel(current, level)), true);
  const middle = note ? note.start + note.length / 2 : from + visible / 2;
  const barred = loop > STEPS;

  if (count === 0) {
    return (
      <div className="tray lanesEmpty" role="group" aria-label="Layers">
        <h2>Hold a sound under your beat</h2>
        <p>Add a layer, then drag along its line. It plays for as long as you draw. Shuffle writes chords for you.</p>
        <button type="button" className="key hasText is-bone" onClick={(event) => onAdd(event.currentTarget)}>
          <Plus size={17} aria-hidden="true" />
          Add a layer
        </button>
        <button type="button" className="key hasText" onClick={onRecordSound}>
          <Mic size={17} aria-hidden="true" />
          Record a sound
        </button>
      </div>
    );
  }

  const menuLane = menu ? pattern.lanes[menu.lane] : undefined;
  return (
    <div className={`tray lanes ${compact ? 'is-compact' : ''}`} role="group" aria-label="Layers">
      <div className="laneBar">
        <button
          type="button"
          className="key hasText"
          onClick={(event) => onAdd(event.currentTarget)}
          disabled={count >= LANES}
          aria-label="Add a layer"
          title={count >= LANES ? 'Sixteen is the most' : undefined}
        >
          <Plus size={16} aria-hidden="true" />
          Layer
        </button>
        {pattern.lanes.every((item) => item.notes.length === 0) ? (
          <p className="soundHint">Drag along a line to hold a sound, for exactly as long as you draw. Drag either end to change it.</p>
        ) : (
          target && (
            <div className="noteBar">
              {note && (
                <div className="noteTools" role="group" aria-label="Note length">
                  <button type="button" className="key" aria-label="Shorter" onClick={() => stretch(-nudge)} disabled={note.length <= SHORTEST}>
                    <Minus size={15} aria-hidden="true" />
                  </button>
                  <output>{lengthLabel(note.length)}</output>
                  <button type="button" className="key" aria-label="Longer" onClick={() => stretch(nudge)}>
                    <Plus size={15} aria-hidden="true" />
                  </button>
                </div>
              )}
              <Slider
                label={note ? 'Volume' : 'Layer volume'}
                valueText={`${levelOf(target)}%`}
                value={levelOf(target)}
                min={0}
                max={LEVEL_MAX}
                rest={LEVEL_REST}
                accent={getInstrument(lane.kind).color}
                onChange={setLevel}
                onStart={onGestureStart}
                onEnd={onGestureEnd}
              />
              {note && (
                <button type="button" className="key" aria-label="Delete note" onClick={() => remove(selection.lane, note.start)}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
            </div>
          )
        )}
        <div className="laneExtras">
          <button
            type="button"
            className="key hasText snapKey"
            aria-pressed={snapOn}
            aria-label="Snap to the grid"
            title={snapOn ? 'Notes hold to the grid' : 'Notes go exactly where you put them'}
            onClick={onToggleSnap}
          >
            <Magnet size={16} aria-hidden="true" />
            <span>Snap</span>
          </button>
          <div className="zoomKeys" role="group" aria-label="Zoom">
            <button type="button" className="key" aria-label="Zoom out" disabled={visible >= loop} onClick={() => zoomTo(Math.max(1, loop / visible / 2), middle)}>
              <ZoomOut size={17} aria-hidden="true" />
            </button>
            <button type="button" className="key" aria-label="Zoom in" disabled={visible <= CLOSEST} onClick={() => zoomTo((loop / visible) * 2, middle)}>
              <ZoomIn size={17} aria-hidden="true" />
            </button>
          </div>
          <button type="button" className="key" onClick={onRecordSound} disabled={count >= LANES} aria-label="Record a sound with the microphone" title="Record a sound">
            <Mic size={17} aria-hidden="true" />
          </button>
          <button type="button" className="key hasText" aria-pressed={keysOpen} aria-label="Keyboard" onClick={onToggleKeys} title="Play this layer by hand">
            <KeyboardMusic size={18} aria-hidden="true" />
            <span>Keys</span>
          </button>
        </div>
      </div>

      <div className="laneBody" ref={bodyRef} style={{ '--lanes': count, '--step': `${width / visible}px`, '--grid': snap, '--shift': `${(-from * width) / visible}px` } as CSSProperties}>
        <div className={`laneRuler ${visible < loop ? 'is-zoomed' : ''}`} aria-hidden="true">
          <span />
          <div onPointerDown={handleRulerDown}>
            {Array.from({ length: loop / 4 }, (_, beat) => (
              <span key={beat} className={beat % 4 === 0 ? 'is-downbeat' : ''} style={{ left: `${((beat * 4 - from) / visible) * 100}%` }}>
                {!barred ? beat + 1 : visible <= STEPS ? `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}` : beat % 4 === 0 ? `Bar ${beat / 4 + 1}` : ''}
              </span>
            ))}
            {visible < loop && <i style={{ left: `${(from / loop) * 100}%`, width: `${(visible / loop) * 100}%` }} />}
          </div>
        </div>
        {pattern.lanes.map((item, index) => (
          <LaneRow
            key={index}
            index={index}
            lane={item}
            view={view}
            feel={feel}
            levelMode={levelMode}
            selected={selection.lane === index ? (selection.start ?? -1) : -2}
            compact={compact}
            onTrackDown={handleTrackDown}
            onNoteKey={handleNoteKey}
            onSelect={onSelect}
            onRemove={remove}
            onOpenMenu={openMenu}
            onToggleMute={onToggleMute}
            onLevelDown={dragLaneLevel}
          />
        ))}
        <div className="laneOverlay" aria-hidden="true">
          <span />
          <div>
            <div className="laneHead" ref={headRef} hidden />
          </div>
        </div>
      </div>
      {menu && menuLane && (
        <LaneMenu
          name={getInstrument(menuLane.kind).name}
          anchor={menu.anchor}
          onClose={closeMenu}
          items={[
            { label: 'Change sound', onPick: () => onOpenPicker(menu.lane, menu.anchor) },
            { label: 'Add a note', onPick: () => addAtGap(menu.lane) },
            { label: menuLane.muted ? 'Unmute' : 'Mute', onPick: () => onToggleMute(menu.lane) },
            { label: 'Duplicate', disabled: count >= LANES, onPick: () => onDuplicate(menu.lane) },
            {
              label: 'Clear notes',
              disabled: menuLane.notes.length === 0,
              onPick: () => onEdit(menu.lane, (current) => ({ ...current, notes: [] })),
            },
            { label: 'Delete layer', danger: true, onPick: () => onDelete(menu.lane) },
          ]}
        />
      )}
    </div>
  );
}
