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
import { getInstrument, noteFor } from '../data/instruments';
import type { HeadStore } from '../lib/heads';
import {
  LANES,
  NOTE_RANGE,
  SHORTEST,
  addNote,
  bendNote,
  freeSpan,
  lengthLabel,
  levelNote,
  markNote,
  moveNote,
  removeNote,
  spanOf,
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
import { PageMute } from './PageMute';
import { BendLine, NoteBar, RepeatKey, Ruler, SnapAndZoom, gridStyle } from './Timeline';
import { spanLabel } from '../lib/looper';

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
  follow: boolean;
  onFollow: (on: boolean) => void;
  /** `live` edits belong to a drag and share one undo. */
  onEdit: (lane: number, change: (lane: Lane) => Lane, live?: boolean) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  /** Picking a layer sounds it, unless `quiet`. */
  onSelect: (selection: LaneSelection, quiet?: boolean) => void;
  onAdd: (anchor: HTMLElement) => void;
  /** Record something with the microphone onto a new layer. */
  onRecordSound: () => void;
  pageMuted: boolean;
  onTogglePageMute: () => void;
  keysOpen: boolean;
  onToggleKeys: () => void;
  onDuplicate: (lane: number) => void;
  onDelete: (lane: number) => void;
  onOpenPicker: (lane: number, anchor: HTMLElement) => void;
  onToggleMute: (lane: number) => void;
  /** Choose how soon a layer starts again. */
  onRepeat: (lane: number, span: number) => void;
  /** Run a layer twice as fast (0.5) or half as fast (2). */
  onPace: (lane: number, factor: 0.5 | 2) => void;
  /** Hold a sound while the pointer is down. Silent while the loop is playing, which already plays it. */
  onAudition: (finger: number, lane: number, note: Pick<HeldNote, 'offset' | 'level'> | null) => void;
}

const heardName = (feel: Feel, lane: Lane, offset: number) =>
  noteFor(getInstrument(lane.kind), resolveKind(feel, lane.kind, lane.pitch + offset).offset);

export function nextNoteOffset(feel: Feel, lane: Lane, offset: number, direction: 1 | -1): number | null {
  return nextHeard((value) => resolveKind(feel, lane.kind, lane.pitch + value).offset, offset, direction, NOTE_RANGE);
}

/** Every note in a chord, lowest first. */
const chordName = (feel: Feel, lane: Lane, note: HeldNote) =>
  [0, ...(note.chord ?? [])].sort((a, b) => a - b).map((up) => heardName(feel, lane, note.offset + up)).join(' ');

/** Where each repeat of something `own` steps long begins, after the first. */
export const repeats = (own: number, loop: number): number[] => Array.from({ length: loop / own - 1 }, (_, i) => (i + 1) * own);

interface LaneRowProps {
  /** Steps in the whole loop. */
  loop: number;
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
  loop,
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
  const own = spanOf(lane, loop);
  const place = (start: number, length: number) => ({ left: `${((start - view.from) / view.visible) * 100}%`, width: `${(length / view.visible) * 100}%` });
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
          const name = chordName(feel, lane, note);
          const level = levelOf(note);
          const showLevel = levelMode || level !== LEVEL_REST;
          return (
            <button
              type="button"
              // Keyed by order, so a note keeps its element (and focus) while it is dragged.
              key={lane.notes.indexOf(note)}
              className={`held ${selected === note.start ? 'is-selected' : ''} ${showLevel ? 'has-level' : ''} ${note.glide ? 'is-glide' : ''} ${note.tied ? 'is-tied' : ''}`}
              data-note={note.start}
              data-start={note.start}
              data-end={note.start + note.length}
              style={{ ...place(note.start, note.length), '--level': level / LEVEL_MAX } as CSSProperties}
              aria-pressed={selected === note.start}
              aria-label={`${inst.name}, ${name}, from step ${Number((note.start + 1).toFixed(2))}, ${lengthLabel(note.length)} long${level !== LEVEL_REST ? `, volume ${level}%` : ''}`}
              onKeyDown={(event) => onNoteKey(event, index, note)}
              onClick={(event) => event.detail === 0 && onSelect({ lane: index, start: note.start })}
              onDoubleClick={() => onRemove(index, note.start)}
            >
              <BendLine bend={note.bend} length={note.length} />
              <i aria-hidden="true" />
              <span aria-hidden="true">{levelMode ? `${level}%` : name}</span>
            </button>
          );
        })}
        {own < loop && <span className="repeatEdge" style={{ left: `${((own - view.from) / view.visible) * 100}%` }} aria-hidden="true">{spanLabel(own)}</span>}
        {repeats(own, loop).map((at) =>
          lane.notes.map((note) => (
            <span
              key={`${at}-${note.start}`}
              className="held is-copy"
              aria-hidden="true"
              data-note={note.start}
              data-start={at + note.start}
              data-end={at + note.start + note.length}
              style={place(at + note.start, note.length)}
            />
          )),
        )}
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
  follow,
  onFollow,
  onEdit,
  onGestureStart,
  onGestureEnd,
  onSelect,
  onAdd,
  onRecordSound,
  pageMuted,
  onTogglePageMute,
  keysOpen,
  onToggleKeys,
  onDuplicate,
  onDelete,
  onOpenPicker,
  onToggleMute,
  onRepeat,
  onPace,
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

  const timeline = useTimeline({ page: 'layers', loop, bodyRef, headRef, heads, followDraft, follow, onFollow, mounted: hasLanes });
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
    const lane = pattern.lanes[index];
    const own = spanOf(lane, loop);
    // Every repeat is the same notes, so you can work on whichever one is under your finger.
    const repeat = Math.max(0, Math.floor((from + (startX - box.left) / stepWidth) / own)) * own;
    const stepAt = (x: number) => from + (x - box.left) / stepWidth - repeat;
    const touch = event.pointerType === 'touch';
    const pressed = stepAt(startX);

    const element = (event.target as Element).closest<HTMLElement>('.held');
    let note = element ? lane.notes.find((item) => item.start === Number(element.dataset.note)) : undefined;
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
    let room = { from: 0, to: own };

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
      const gap = freeSpan(lane, Math.min(own, Math.max(0, pressed)), own);
      if (gap.to - gap.from < SHORTEST) return;
      start = Math.max(gap.from, Math.min(start, gap.to - SHORTEST));
      onGestureStart();
      room = gap;
      onEdit(index, (current) => addNote(current, start, grid ?? SHORTEST, own), true);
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
            const drawn = addNote(without, span.start, span.length, own);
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
        onEdit(index, (current) => stretchEnd(current, start, settle(at - grab, grid), own), true);
      } else if (mode === 'move' || mode === 'start') {
        const change = mode === 'move' ? moveNote : stretchStart;
        const target = settle(at - grab, grid);
        let next = start;
        onEdit(
          index,
          (current) => {
            const [changed, landed] = change(current, start, target, own);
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
      if (mode === 'draw' && !moved) onEdit(index, (current) => stretchEnd(current, start, start + 4, own), true);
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
    const own = spanOf(lane, loop);
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const offset = nextNoteOffset(feel, lane, note.offset, direction);
      if (offset !== null) onEdit(index, (current) => tuneNote(current, note.start, offset));
    } else if (event.shiftKey) {
      onEdit(index, (current) => stretchEnd(current, note.start, note.start + note.length + by, own));
    } else {
      onSelect({ lane: index, start: moveNote(lane, note.start, note.start + by, own)[1] });
      onEdit(index, (current) => moveNote(current, note.start, note.start + by, own)[0]);
    }
  });

  const lane = pattern.lanes[selection.lane];
  const note = lane?.notes.find((item) => item.start === selection.start) ?? null;
  const addAtGap = (index: number) => {
    const own = spanOf(pattern.lanes[index], loop);
    for (let start = 0; start < own; start += 4) {
      if (freeSpan(pattern.lanes[index], start, own).to - start < 4) continue;
      onEdit(index, (current) => addNote(current, start, 8, own));
      onSelect({ lane: index, start });
      return;
    }
  };
  const stretch = (by: number) => {
    if (note) onEdit(selection.lane, (current) => stretchEnd(current, note.start, note.start + note.length + by, spanOf(current, loop)));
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
        <p>Add a layer, then play it on the keys or drag along its line. It lasts as long as you hold it. Shuffle writes chords for you.</p>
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
          className="key hasText addLayer"
          onClick={(event) => onAdd(event.currentTarget)}
          disabled={count >= LANES}
          aria-label="Add a layer"
          title={count >= LANES ? 'Sixteen is the most' : undefined}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Layer</span>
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
              glide={note?.glide === true}
              onGlide={() => note && onEdit(selection.lane, (current) => markNote(current, note.start, { ...(note.chord ? { chord: note.chord } : {}), ...(note.glide ? {} : { glide: true }) }))}
              bent={note?.bend !== undefined}
              onStraighten={() => note && onEdit(selection.lane, (current) => bendNote(current, note.start, undefined))}
              onRemove={() => note && remove(selection.lane, note.start)}
              onGestureStart={onGestureStart}
              onGestureEnd={onGestureEnd}
            />
          )
        )}
        <div className="laneExtras">
          {lane && <RepeatKey span={spanOf(lane, loop)} onChange={(span) => onRepeat(selection.lane, span)} onPace={(factor) => onPace(selection.lane, factor)} />}
          <SnapAndZoom timeline={timeline} snapOn={snapOn} onToggleSnap={onToggleSnap} around={middle} />
          <button type="button" className="key" onClick={onRecordSound} disabled={count >= LANES} aria-label="Record a sound with the microphone" title="Record a sound">
            <Mic size={17} aria-hidden="true" />
          </button>
          <button type="button" className="key hasText keysKey" aria-pressed={keysOpen} aria-label="Keyboard" onClick={onToggleKeys} title="Play and record">
            <KeyboardMusic size={18} aria-hidden="true" />
            <span>Keys</span>
          </button>
          <PageMute name="Layers" muted={pageMuted} onToggle={onTogglePageMute} />
        </div>
      </div>

      <div className="laneBody" ref={bodyRef} style={{ '--lanes': count, ...gridStyle(timeline) } as CSSProperties}>
        <Ruler timeline={timeline} />
        {pattern.lanes.map((item, index) => (
          <LaneRow
            key={index}
            loop={loop}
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
              onPick: () => onEdit(menu.lane, ({ span: _span, ...current }) => ({ ...current, notes: [] })),
            },
            { label: 'Delete layer', danger: true, onPick: () => onDelete(menu.lane) },
          ]}
        />
      )}
    </div>
  );
}
