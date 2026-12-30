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
import { Ellipsis, KeyboardMusic, Mic, Minus, Plus, Trash2 } from 'lucide-react';
import { PITCH_RANGE, STEPS, getInstrument, noteFor } from '../data/instruments';
import type { HeadStore } from '../lib/heads';
import {
  LANES,
  addNote,
  freeSpan,
  lengthLabel,
  moveNote,
  removeNote,
  stretchEnd,
  stretchStart,
  tuneNote,
  type HeldNote,
  type Lane,
} from '../lib/lanes';
import { nextHeard, resolveKind, type Feel } from '../lib/layers';
import { SWIPE_START, swipeNotches } from '../lib/swipe';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import { useEvent } from '../hooks/useEvent';
import { useFeel } from './Board';
import { LaneMenu } from './LaneMenu';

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
  onAudition: (finger: number, lane: number, offset: number | null) => void;
}

const heardName = (feel: Feel, lane: Lane, offset: number) =>
  noteFor(getInstrument(lane.kind), resolveKind(feel, lane.kind, lane.pitch + offset).offset);

export function nextNoteOffset(feel: Feel, lane: Lane, offset: number, direction: 1 | -1): number | null {
  return nextHeard((value) => resolveKind(feel, lane.kind, lane.pitch + value).offset, offset, direction, PITCH_RANGE);
}

interface LaneRowProps {
  index: number;
  lane: Lane;
  loop: number;
  feel: Feel;
  /** -2 not selected, -1 the layer itself, otherwise the start of the selected note. */
  selected: number;
  compact: boolean;
  onTrackDown: (event: ReactPointerEvent<HTMLDivElement>, index: number) => void;
  onNoteKey: (event: ReactKeyboardEvent, index: number, note: HeldNote) => void;
  onSelect: (selection: LaneSelection) => void;
  onRemove: (index: number, start: number) => void;
  onOpenMenu: (lane: number, anchor: HTMLElement) => void;
  onToggleMute: (lane: number) => void;
}

const LaneRow = memo(function LaneRow({
  index,
  lane,
  loop,
  feel,
  selected,
  compact,
  onTrackDown,
  onNoteKey,
  onSelect,
  onRemove,
  onOpenMenu,
  onToggleMute,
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
          aria-label={`Select layer ${index + 1}, ${inst.name}, ${heardName(feel, lane, 0)}${lane.muted ? ', muted' : ''}`}
          onClick={() => onSelect({ lane: index, start: null })}
        >
          <span className="rowName">{inst.name}</span>
          <span className="laneNote">{lane.muted ? 'Muted' : heardName(feel, lane, 0)}</span>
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
          return (
            <button
              type="button"
              // Keyed by order, so a note keeps its element (and focus) while it is dragged.
              key={lane.notes.indexOf(note)}
              className={`held ${selected === note.start ? 'is-selected' : ''}`}
              data-start={note.start}
              data-end={note.start + note.length}
              style={{ left: `${(note.start / loop) * 100}%`, width: `${(note.length / loop) * 100}%` }}
              aria-pressed={selected === note.start}
              aria-label={`${inst.name}, ${name}, from step ${note.start + 1}, ${lengthLabel(note.length)} long`}
              onKeyDown={(event) => onNoteKey(event, index, note)}
              onClick={(event) => event.detail === 0 && onSelect({ lane: index, start: note.start })}
              onDoubleClick={() => onRemove(index, note.start)}
            >
              <i aria-hidden="true" />
              <span aria-hidden="true">{name}</span>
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

  // Four bars on a phone puts a step at five pixels. Snap to something a finger can hit.
  const [snap, setSnap] = useState(1);
  useLayoutEffect(() => {
    const track = headRef.current?.parentElement;
    if (!track) return;
    const measure = () => {
      const width = track.clientWidth / loop;
      setSnap([1, 2, 4].find((size) => width * size >= 11) ?? 4);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [hasLanes, loop]);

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
        note.toggleAttribute('data-now', step >= Number(note.dataset.start) && step < Number(note.dataset.end));
      });
      glide?.cancel();
      if (step < 0) return;
      const from = `translateX(${(step / loop) * 100}%)`;
      line.style.transform = from;
      if (!calm) {
        glide = line.animate([{ transform: from }, { transform: `translateX(${((step + 1) / loop) * 100}%)` }], {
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
  }, [followDraft, hasLanes, heads, loop]);

  const handleTrackDown = useEvent((event: ReactPointerEvent<HTMLDivElement>, index: number) => {
    if (event.button !== 0) return;
    const track = event.currentTarget;
    const { pointerId, clientX: startX, clientY: startY } = event;
    fingersRef.current.get(pointerId)?.();
    if (event.pointerType === 'touch') (event.target as Element).releasePointerCapture?.(pointerId);
    const box = track.getBoundingClientRect();
    const stepWidth = box.width / loop;
    const stepAt = (x: number) => (x - box.left) / stepWidth;
    const toGrid = (value: number) => Math.round(value / snap) * snap;
    const lane = pattern.lanes[index];

    const element = (event.target as Element).closest<HTMLElement>('.held');
    let start = element ? Number(element.dataset.start) : Math.floor(stepAt(startX) / snap) * snap;
    let mode: 'press' | 'draw' | 'end' | 'start' | 'move' | 'tune' = 'press';
    let offset = 0;
    let grab = 0;

    if (element) {
      const note = lane.notes.find((item) => item.start === start);
      if (!note) return;
      offset = note.offset;
      grab = stepAt(startX) - start;
      const edge = Math.min(event.pointerType === 'touch' ? 22 : 12, (note.length * stepWidth) / 3);
      const noteBox = element.getBoundingClientRect();
      if (noteBox.right - startX < edge) mode = 'end';
      else if (startX - noteBox.left < edge) mode = 'start';
      onGestureStart();
    } else {
      // Pressing just before a note that is off the grid still finds the gap around it.
      const { from, to } = freeSpan(lane, Math.min(loop - 1, Math.floor(stepAt(startX))), loop);
      if (to <= from) return;
      start = Math.max(start, from);
      onGestureStart();
      onEdit(index, (current) => addNote(current, start, snap, loop), true);
      mode = 'draw';
    }
    onSelect({ lane: index, start });
    onAudition(pointerId, index, offset);

    let moved = false;
    let notches = 0;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      const dx = move.clientX - startX;
      const dy = move.clientY - startY;
      if (!moved) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_START) return;
        moved = true;
        if (mode === 'press') mode = Math.abs(dy) > Math.abs(dx) ? 'tune' : 'move';
      }
      const at = stepAt(move.clientX);
      if (mode === 'draw') {
        onEdit(index, (current) => stretchEnd(current, start, Math.ceil(at / snap) * snap, loop), true);
      } else if (mode === 'end') {
        onEdit(index, (current) => stretchEnd(current, start, toGrid(at), loop), true);
      } else if (mode === 'move' || mode === 'start') {
        const change = mode === 'move' ? moveNote : stretchStart;
        const target = toGrid(mode === 'move' ? at - grab : at);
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
          onAudition(pointerId, index, offset);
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

  const handleNoteKey = useEvent((event: ReactKeyboardEvent, index: number, note: HeldNote) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(index, note.start);
      return;
    }
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
    const lane = pattern.lanes[index];
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const offset = nextNoteOffset(feel, lane, note.offset, direction);
      if (offset !== null) onEdit(index, (current) => tuneNote(current, note.start, offset));
    } else if (event.shiftKey) {
      onEdit(index, (current) => stretchEnd(current, note.start, note.start + note.length + direction, loop));
    } else {
      onSelect({ lane: index, start: moveNote(lane, note.start, note.start + direction, loop)[1] });
      onEdit(index, (current) => moveNote(current, note.start, note.start + direction, loop)[0]);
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
        {note ? (
          <>
            <div className="noteTools" role="group" aria-label="Note length">
              <button type="button" className="key" aria-label="Shorter" onClick={() => stretch(-snap)} disabled={note.length <= 1}>
                <Minus size={15} aria-hidden="true" />
              </button>
              <output>{lengthLabel(note.length)}</output>
              <button type="button" className="key" aria-label="Longer" onClick={() => stretch(snap)}>
                <Plus size={15} aria-hidden="true" />
              </button>
            </div>
            <button type="button" className="key" aria-label="Delete note" onClick={() => remove(selection.lane, note.start)}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </>
        ) : (
          <p className="soundHint">Drag along a line to hold a sound. Drag its end to stretch it, or up and down to tune it.</p>
        )}
        <div className="laneExtras">
          <button type="button" className="key" onClick={onRecordSound} disabled={count >= LANES} aria-label="Record a sound with the microphone" title="Record a sound">
            <Mic size={17} aria-hidden="true" />
          </button>
          <button type="button" className="key hasText" aria-pressed={keysOpen} aria-label="Keyboard" onClick={onToggleKeys} title="Play this layer by hand">
            <KeyboardMusic size={18} aria-hidden="true" />
            <span>Keys</span>
          </button>
        </div>
      </div>

      <div className="laneBody" ref={bodyRef} style={{ '--lanes': count, '--loop': loop, '--beats': loop / 4, '--grid': loop / snap } as CSSProperties}>
        <div className="laneRuler" aria-hidden="true">
          <span />
          <div>
            {Array.from({ length: loop / 4 }, (_, beat) => (
              <span key={beat} className={beat % 4 === 0 ? 'is-downbeat' : ''}>
                {loop > STEPS ? (beat % 4 === 0 ? `Bar ${beat / 4 + 1}` : '') : beat + 1}
              </span>
            ))}
          </div>
        </div>
        {pattern.lanes.map((item, index) => (
          <LaneRow
            key={index}
            index={index}
            lane={item}
            loop={loop}
            feel={feel}
            selected={selection.lane === index ? (selection.start ?? -1) : -2}
            compact={compact}
            onTrackDown={handleTrackDown}
            onNoteKey={handleNoteKey}
            onSelect={onSelect}
            onRemove={remove}
            onOpenMenu={openMenu}
            onToggleMute={onToggleMute}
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
