import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Ellipsis, KeyboardMusic, Mic, Plus } from 'lucide-react';
import { PITCH_RANGE, getInstrument, noteFor } from '../data/instruments';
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
import { drawnSpan, settle, useTimeline, type View } from '../hooks/useTimeline';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import { useEvent } from '../hooks/useEvent';
import { useFeel } from './Board';
import { LaneMenu } from './LaneMenu';
import { NoteBar, Ruler, SnapAndZoom, gridStyle } from './Timeline';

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

  const timeline = useTimeline({ loop, bodyRef, headRef, heads, followDraft, mounted: hasLanes });
  const { view, from, visible, snap } = timeline;
  /** Null when notes may go anywhere. */
  const grid = snapOn ? snap : null;

  const handleTrackDown = useEvent((event: ReactPointerEvent<HTMLDivElement>, index: number) => {
    if (event.button !== 0) return;
    const track = event.currentTarget;
    const { pointerId, clientX: startX, clientY: startY } = event;
    fingersRef.current.get(pointerId)?.();
    if (event.pointerType === 'touch') (event.target as Element).releasePointerCapture?.(pointerId);
    const box = track.getBoundingClientRect();
    const stepWidth = box.width / visible;
    const stepAt = (x: number) => from + (x - box.left) / stepWidth;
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
    let start = note ? note.start : grid ? Math.floor(pressed / grid) * grid : toFine(pressed);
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
      onEdit(index, (current) => addNote(current, start, grid ?? SHORTEST, loop), true);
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
        const span = drawnSpan(origin, at, room.from, grid);
        let landed = start;
        onEdit(
          index,
          (current) => {
            const without = removeNote(current, start);
            const drawn = addNote(without, span.start, span.length, loop);
            if (drawn === without) return current;
            landed = span.start;
            return drawn;
          },
          true,
        );
        if (landed !== start) {
          start = landed;
          onSelect({ lane: index, start });
        }
      } else if (mode === 'end') {
        onEdit(index, (current) => stretchEnd(current, start, settle(at - grab, grid), loop), true);
      } else if (mode === 'move' || mode === 'start') {
        const change = mode === 'move' ? moveNote : stretchStart;
        const target = settle(at - grab, grid);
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
  const nudge = grid ?? SHORTEST;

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
            <NoteBar
              length={note?.length ?? null}
              onStretch={(direction) => stretch(direction * nudge)}
              volumeLabel={note ? 'Volume' : 'Layer volume'}
              level={levelOf(target)}
              color={getInstrument(lane.kind).color}
              onLevel={setLevel}
              onRemove={() => note && remove(selection.lane, note.start)}
              onGestureStart={onGestureStart}
              onGestureEnd={onGestureEnd}
            />
          )
        )}
        <div className="laneExtras">
          <SnapAndZoom timeline={timeline} snapOn={snapOn} onToggleSnap={onToggleSnap} around={middle} />
          <button type="button" className="key" onClick={onRecordSound} disabled={count >= LANES} aria-label="Record a sound with the microphone" title="Record a sound">
            <Mic size={17} aria-hidden="true" />
          </button>
          <button type="button" className="key hasText" aria-pressed={keysOpen} aria-label="Keyboard" onClick={onToggleKeys} title="Play this layer by hand">
            <KeyboardMusic size={18} aria-hidden="true" />
            <span>Keys</span>
          </button>
        </div>
      </div>

      <div className="laneBody" ref={bodyRef} style={{ '--lanes': count, ...gridStyle(timeline) } as CSSProperties}>
        <Ruler timeline={timeline} />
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
