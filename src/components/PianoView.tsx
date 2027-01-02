import { ChevronDown, ChevronUp, ChevronsUpDown, KeyboardMusic } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { midiToName } from '../audio/theory';
import { getInstrument, noteFor, type InstrumentKind } from '../data/instruments';
import { useEvent } from '../hooks/useEvent';
import { drawnSpan, settle, useTimeline, type View } from '../hooks/useTimeline';
import type { HeadStore } from '../lib/heads';
import { NOTE_KEYS } from '../lib/keys';
import { SHORTEST, addNote, bendNote, freeSpan, homePitch, lengthLabel, levelNote, markNote, removeNote, spanOf, stretchEnd, stretchStart, toFine, type HeldNote } from '../lib/lanes';
import { LEVEL_MAX, LEVEL_REST, dragLevel, levelOf, withLevel } from '../lib/level';
import { findNote, inKey, lineOf, movePianoNote, pianoRows, removePianoNote, rowOf, withLine, type Feel, type Piano, type PianoNoteId } from '../lib/piano';
import { SWIPE_START } from '../lib/swipe';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import { useFeel } from './Board';
import { repeats } from './LanesView';
import { PageMute } from './PageMute';
import { BendLine, NoteBar, RepeatKey, Ruler, SnapAndZoom, gridStyle } from './Timeline';

interface PianoViewProps {
  pattern: PatternSnapshot;
  heads: HeadStore;
  followDraft: boolean;
  selection: PianoNoteId | null;
  /** Show volumes, and drag notes up or down to change them. */
  levelMode: boolean;
  snapOn: boolean;
  onToggleSnap: () => void;
  follow: boolean;
  onFollow: (on: boolean) => void;
  /** `live` edits belong to a drag and share one undo. */
  onEdit: (change: (piano: Piano) => Piano, live?: boolean) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  onSelect: (selection: PianoNoteId | null) => void;
  onOpenPicker: (anchor: HTMLElement) => void;
  /** Hold a note while the pointer is down. Silent while the loop is playing, which already plays it. */
  onAudition: (finger: number, note: Pick<HeldNote, 'offset' | 'level'> | null) => void;
  /** Tunings sounding now, from fingers, the computer or a plugged-in keyboard. */
  down: ReadonlySet<number>;
  onPress: (finger: string, offset: number) => void;
  onRelease: (finger: string) => void;
  pageMuted: boolean;
  onTogglePageMute: () => void;
  keysOpen: boolean;
  onToggleKeys: () => void;
  /** Choose how soon the piano starts again. */
  onRepeat: (span: number) => void;
  /** Run it twice as fast (0.5) or half as fast (2). */
  onPace: (factor: 0.5 | 2) => void;
  /** The computer's own keyboard plays too, so show its letters. */
  showKeys: boolean;
}

/** Lowest row a finger can hit without catching the next one. */
const ROW = 30;

const isBlackKey = (kind: InstrumentKind, offset: number) => {
  const inst = getInstrument(kind);
  return Boolean(inst.pitched) && midiToName((inst.baseMidi ?? 60) + offset).includes('#');
};

interface KeysProps {
  rows: number[];
  kind: InstrumentKind;
  home: number;
  down: ReadonlySet<number>;
  showKeys: boolean;
  onPress: (finger: string, offset: number) => void;
  onRelease: (finger: string) => void;
}

/** The keyboard down the side. Press to hear, drag to scroll. */
const PianoKeys = memo(function PianoKeys({ rows, kind, home, down, showKeys, onPress, onRelease }: KeysProps) {
  const inst = getInstrument(kind);
  const first = rows.indexOf(home);
  return (
    <div className="pianoKeys" role="group" aria-label="Piano keys">
      {rows.map((offset, row) => {
        const letter = showKeys && first >= row ? NOTE_KEYS[first - row] : undefined;
        const finger = (id: number) => `piano-${id}`;
        return (
          <button
            type="button"
            key={offset}
            className={`pianoKey ${isBlackKey(kind, offset) ? 'is-black' : ''} ${(offset - home) % 12 === 0 ? 'is-home' : ''} ${down.has(offset) ? 'is-down' : ''}`}
            aria-label={`Play ${noteFor(inst, offset)}`}
            onPointerDown={(event) => event.button === 0 && onPress(finger(event.pointerId), offset)}
            onPointerUp={(event) => onRelease(finger(event.pointerId))}
            onPointerCancel={(event) => onRelease(finger(event.pointerId))}
            onPointerLeave={(event) => onRelease(finger(event.pointerId))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.repeat) return;
              event.preventDefault();
              onPress(`focus-${offset}`, offset);
            }}
            onKeyUp={(event) => event.key === 'Enter' && onRelease(`focus-${offset}`)}
            onBlur={() => onRelease(`focus-${offset}`)}
          >
            {letter && <kbd aria-hidden="true">{letter}</kbd>}
            <span>{noteFor(inst, offset)}</span>
          </button>
        );
      })}
    </div>
  );
});

interface NotesProps {
  piano: Piano;
  /** Steps in the whole loop. */
  loop: number;
  feel: Feel;
  view: View;
  /** Row of each note, top row first. */
  places: number[];
  selected: PianoNoteId | null;
  levelMode: boolean;
  onKey: (event: ReactKeyboardEvent, note: HeldNote) => void;
  onSelect: (id: PianoNoteId) => void;
  onRemove: (id: PianoNoteId) => void;
}

const PianoNotes = memo(function PianoNotes({ piano, loop, feel, view, places, selected, levelMode, onKey, onSelect, onRemove }: NotesProps) {
  const inst = getInstrument(piano.kind);
  const copies = repeats(spanOf(piano, loop), loop).flatMap((at) =>
    piano.notes.map((note, index) => (
      <span
        key={`${at}-${index}`}
        className="held is-copy"
        aria-hidden="true"
        data-note={note.start}
        data-start={at + note.start}
        data-end={at + note.start + note.length}
        data-offset={note.offset}
        style={{ left: `${((at + note.start - view.from) / view.visible) * 100}%`, width: `${(note.length / view.visible) * 100}%`, '--place': places[index] } as CSSProperties}
      />
    )),
  );
  const notes = piano.notes.map((note, index) => {
    // The note you hear, which the scale may have moved.
    const name = noteFor(inst, inKey(feel, piano.kind, note.offset));
    const level = levelOf(note);
    const showLevel = levelMode || level !== LEVEL_REST;
    const isSelected = selected?.start === note.start && selected.offset === note.offset;
    return (
      <button
        type="button"
        // Keyed by order: the element under a finger must stay in the page, or Safari stops reporting that finger.
        key={index}
        className={`held ${isSelected ? 'is-selected' : ''} ${showLevel ? 'has-level' : ''} ${note.glide ? 'is-glide' : ''} ${note.tied ? 'is-tied' : ''}`}
        data-note={note.start}
        data-start={note.start}
        data-end={note.start + note.length}
        data-offset={note.offset}
        style={
          {
            left: `${((note.start - view.from) / view.visible) * 100}%`,
            width: `${(note.length / view.visible) * 100}%`,
            '--place': places[index],
            '--level': level / LEVEL_MAX,
          } as CSSProperties
        }
        aria-pressed={isSelected}
        aria-label={`${name}, from step ${Number((note.start + 1).toFixed(2))}, ${lengthLabel(note.length)} long${level !== LEVEL_REST ? `, volume ${level}%` : ''}`}
        onKeyDown={(event) => onKey(event, note)}
        onClick={(event) => event.detail === 0 && onSelect(note)}
        onDoubleClick={() => onRemove(note)}
      >
        <BendLine bend={note.bend} length={note.length} />
        <i aria-hidden="true" />
        <span aria-hidden="true">{levelMode ? `${level}%` : name}</span>
      </button>
    );
  });
  return (
    <>
      {notes}
      {copies}
    </>
  );
});

/** A piano roll: every pitch has its own row, so notes can overlap and stack into chords. */
export function PianoView({
  pattern,
  heads,
  followDraft,
  selection,
  levelMode,
  snapOn,
  onToggleSnap,
  follow,
  onFollow,
  onEdit,
  onGestureStart,
  onGestureEnd,
  onSelect,
  onOpenPicker,
  onAudition,
  down,
  onPress,
  onRelease,
  pageMuted,
  onTogglePageMute,
  keysOpen,
  onToggleKeys,
  onRepeat,
  onPace,
  showKeys,
}: PianoViewProps) {
  const { piano } = pattern;
  const loop = stepsIn(pattern);
  /** Steps after which the piano starts again. */
  const own = spanOf(piano, loop);
  const feel = useFeel(pattern);
  const inst = getInstrument(piano.kind);
  const rows = useMemo(() => pianoRows(feel, piano.kind), [feel, piano.kind]);
  const home = homePitch(piano.kind, feel.key);
  const places = useMemo(() => piano.notes.map((note) => rowOf(rows, feel, piano.kind, note.offset)), [feel, piano.kind, piano.notes, rows]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const timeline = useTimeline({ page: 'piano', loop, bodyRef: scrollRef, headRef, heads, followDraft, follow, onFollow, mounted: true });
  const { view, from, visible, snap } = timeline;
  /** Null when notes may go anywhere. */
  const grid = snapOn ? snap : null;
  const nudge = grid ?? SHORTEST;

  // Rows are as tall as a finger needs, and taller when there is room to spare.
  const [tall, setTall] = useState(0);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const measure = () => setTall(box.clientHeight - (gridRef.current?.offsetTop ?? 0));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const rowHeight = Math.max(ROW, Math.floor(tall / rows.length));

  // Open on the tune, or on the home note when there isn't one.
  const middle = places.length > 0 ? (Math.min(...places) + Math.max(...places) + 1) / 2 : rowOf(rows, feel, piano.kind, home) + 0.5;
  const centre = useEvent(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = middle * rowHeight - tall / 2;
  });
  useLayoutEffect(() => {
    if (tall > 0) centre();
    // Only when the page opens, the scale changes the rows, or the sound does. Not while drawing.
  }, [centre, piano.kind, rows.length, tall > 0]);

  const octaveRows = rows.filter((offset) => offset > rows[0] - 12).length;
  const shiftOctave = (direction: 1 | -1) => scrollRef.current?.scrollBy({ top: -direction * octaveRows * rowHeight, behavior: 'smooth' });

  /** One entry per finger, so several can draw at once. */
  const fingersRef = useRef(new Map<number, () => void>());
  useEffect(() => {
    const fingers = fingersRef.current;
    return () => [...fingers.values()].forEach((finish) => finish());
  }, []);

  const remove = useEvent((id: PianoNoteId) => {
    onEdit((current) => removePianoNote(current, id));
    onSelect(null);
  });

  const handleGridDown = useEvent((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const track = event.currentTarget;
    const { pointerId, clientX: startX, clientY: startY } = event;
    fingersRef.current.get(pointerId)?.();
    const touch = event.pointerType === 'touch';
    if (touch) (event.target as Element).releasePointerCapture?.(pointerId);
    const box = track.getBoundingClientRect();
    const stepWidth = box.width / visible;
    // Every repeat is the same notes, so you can work on whichever one is under your finger.
    const repeat = Math.max(0, Math.floor((from + (startX - box.left) / stepWidth) / own)) * own;
    const stepAt = (x: number) => from + (x - box.left) / stepWidth - repeat;
    // Read afresh each time, because the grid may scroll under the finger.
    const rowAt = (y: number) => Math.max(0, Math.min(rows.length - 1, Math.floor((y - track.getBoundingClientRect().top) / rowHeight)));
    const pressed = stepAt(startX);
    const startRow = rowAt(startY);

    const element = (event.target as Element).closest<HTMLElement>('.held');
    let note = element ? findNote(piano, { start: Number(element.dataset.note), offset: Number(element.dataset.offset) }) : null;
    // The chosen note's ends can also be caught from just outside it, which is what makes a short one easy to stretch.
    if (!note) {
      const chosen = findNote(piano, selection);
      const reach = (touch ? 16 : 7) / stepWidth;
      if (chosen && rowOf(rows, feel, piano.kind, chosen.offset) === startRow && pressed > chosen.start - reach && pressed < chosen.start + chosen.length + reach) note = chosen;
    }

    let mode: 'press' | 'draw' | 'end' | 'start' | 'move' | 'level' = 'press';
    let id: PianoNoteId;
    let level = LEVEL_REST;
    let grab = 0;
    /** Start of the gap a drawing has to stay in. */
    let first = 0;
    onGestureStart();
    if (note) {
      id = { start: note.start, offset: note.offset };
      level = levelOf(note);
      const edge = Math.min(touch ? 24 : 12, (note.length * stepWidth) / 3) / stepWidth;
      const end = note.start + note.length;
      if (end - pressed < edge) mode = 'end';
      else if (pressed - note.start < edge) mode = 'start';
      // Keep the finger's distance from what it holds, so nothing jumps when the drag begins.
      grab = pressed - (mode === 'end' ? end : note.start);
    } else {
      const offset = rows[startRow];
      const gap = freeSpan(lineOf(piano, offset), Math.min(own, Math.max(0, pressed)), own);
      if (gap.to - gap.from < SHORTEST) {
        onGestureEnd();
        return;
      }
      const wanted = grid ? Math.floor(pressed / grid) * grid : toFine(pressed);
      id = { start: Math.max(gap.from, Math.min(wanted, gap.to - SHORTEST)), offset };
      first = gap.from;
      const { start } = id;
      onEdit((current) => withLine(current, offset, (line) => addNote(line, start, grid ?? SHORTEST, own)), true);
      mode = 'draw';
    }
    const chosenRow = note ? rowOf(rows, feel, piano.kind, note.offset) : startRow;
    const origin = id.start;
    const levelFrom = level;
    onSelect(id);
    onAudition(pointerId, { offset: id.offset, level });

    /** Apply a change that may move the note, and keep hold of it. */
    const follow = (change: (current: Piano) => [Piano, PianoNoteId]) => {
      let landed = id;
      onEdit((current) => {
        const [next, where] = change(current);
        landed = where;
        return next;
      }, true);
      if (landed.start === id.start && landed.offset === id.offset) return;
      const retuned = landed.offset !== id.offset;
      id = landed;
      onSelect(id);
      if (retuned) onAudition(pointerId, { offset: id.offset, level });
    };

    let moved = false;
    /** A straight lift to another pitch shouldn't nudge the timing. */
    let sideways = false;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      const dx = move.clientX - startX;
      const dy = move.clientY - startY;
      if (!moved) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_START) return;
        moved = true;
        if (mode === 'press') mode = levelMode && Math.abs(dy) > Math.abs(dx) ? 'level' : 'move';
      }
      const at = stepAt(move.clientX);
      const { start, offset } = id;
      if (mode === 'draw') {
        const span = drawnSpan(origin, at, first, grid);
        follow((current) => {
          let landed = start;
          const next = withLine(current, offset, (line) => {
            const without = removeNote(line, start);
            const drawn = addNote(without, span.start, span.length, own);
            if (drawn === without) return line;
            landed = span.start;
            return drawn;
          });
          return [next, { start: landed, offset }];
        });
      } else if (mode === 'end') {
        onEdit((current) => withLine(current, offset, (line) => stretchEnd(line, start, settle(at - grab, grid), own)), true);
      } else if (mode === 'start') {
        follow((current) => {
          let landed = start;
          const next = withLine(current, offset, (line) => {
            const [changed, where] = stretchStart(line, start, settle(at - grab, grid), own);
            landed = where;
            return changed;
          });
          return [next, { start: landed, offset }];
        });
      } else if (mode === 'level') {
        level = dragLevel(levelFrom, -Math.sign(dy) * Math.max(0, Math.abs(dy) - SWIPE_START));
        onEdit((current) => withLine(current, offset, (line) => levelNote(line, start, level)), true);
        onAudition(pointerId, { offset, level });
      } else if (mode === 'move') {
        sideways ||= Math.abs(dx) >= SWIPE_START;
        const row = Math.max(0, Math.min(rows.length - 1, chosenRow + rowAt(move.clientY) - startRow));
        // On its own row it keeps the tuning it was given, even one outside the scale.
        const pitch = row === chosenRow && note ? note.offset : rows[row];
        follow((current) => movePianoNote(current, { start, offset }, sideways ? settle(at - grab, grid) : start, pitch, own));
        // Carrying a note to the edge brings more rows into view.
        const scroller = scrollRef.current;
        if (scroller) {
          const area = scroller.getBoundingClientRect();
          if (move.clientY < area.top + 48) scroller.scrollTop -= 6;
          else if (move.clientY > area.bottom - 24) scroller.scrollTop += 6;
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
      if (mode === 'draw' && !moved) onEdit((current) => withLine(current, id.offset, (line) => stretchEnd(line, id.start, id.start + 4, own)), true);
      onAudition(pointerId, null);
      onGestureEnd();
    };
    fingersRef.current.set(pointerId, () => finish());
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  });

  // Notes trade places in the list as they move, so follow the chosen one with focus.
  const refocusRef = useRef(false);
  useEffect(() => {
    if (!refocusRef.current) return;
    refocusRef.current = false;
    gridRef.current?.querySelector<HTMLElement>('.held.is-selected')?.focus();
  });

  const handleNoteKey = useEvent((event: ReactKeyboardEvent, note: HeldNote) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(note);
      return;
    }
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
    if (event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      onEdit((current) => withLine(current, note.offset, (line) => stretchEnd(line, note.start, note.start + note.length + direction * nudge, own)));
      return;
    }
    const upright = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const row = rowOf(rows, feel, piano.kind, note.offset);
    const offset = upright ? (rows[row - direction] ?? note.offset) : note.offset;
    const start = upright ? note.start : note.start + direction * nudge;
    refocusRef.current = true;
    onSelect(movePianoNote(piano, note, start, offset, own)[1]);
    onEdit((current) => movePianoNote(current, note, start, offset, own)[0]);
  });

  const chosen = findNote(piano, selection);
  const lines = rows.map((offset) => `${isBlackKey(piano.kind, offset) ? 'is-black' : ''} ${(offset - home) % 12 === 0 ? 'is-home' : ''}`);

  return (
    <div className="tray piano" role="group" aria-label="Piano roll" style={{ '--row-color': inst.color, '--row': `${rowHeight}px` } as CSSProperties}>
      <div className="laneBar pianoBar">
        <button type="button" className="key hasText pianoSound" aria-label={`Change sound. Now ${inst.name}${piano.muted ? ', muted' : ''}`} onClick={(event) => onOpenPicker(event.currentTarget)}>
          <i aria-hidden="true" />
          <span>{piano.muted ? `${inst.name}, muted` : inst.name}</span>
          <ChevronsUpDown size={15} aria-hidden="true" />
        </button>
        {piano.notes.length === 0 ? (
          <p className="soundHint">Drag along a row to hold a note. Stack rows for a chord. Drag the keys to scroll.</p>
        ) : (
          <NoteBar
            length={chosen?.length ?? null}
            onStretch={(direction) =>
              chosen && onEdit((current) => withLine(current, chosen.offset, (line) => stretchEnd(line, chosen.start, chosen.start + chosen.length + direction * nudge, own)))
            }
            volumeLabel={chosen ? 'Volume' : 'Piano volume'}
            level={levelOf(chosen ?? piano)}
            color={inst.color}
            onLevel={(level) =>
              onEdit((current) => (chosen ? withLine(current, chosen.offset, (line) => levelNote(line, chosen.start, level)) : withLevel(current, level)), true)
            }
            glide={chosen?.glide === true}
            onGlide={() => chosen && onEdit((current) => withLine(current, chosen.offset, (line) => markNote(line, chosen.start, chosen.glide ? {} : { glide: true })))}
            bent={chosen?.bend !== undefined}
            onStraighten={() => chosen && onEdit((current) => withLine(current, chosen.offset, (line) => bendNote(line, chosen.start, undefined)))}
            onRemove={() => chosen && remove(chosen)}
            onGestureStart={onGestureStart}
            onGestureEnd={onGestureEnd}
          />
        )}
        <div className="laneExtras">
          <RepeatKey span={own} onChange={onRepeat} onPace={onPace} />
          <SnapAndZoom timeline={timeline} snapOn={snapOn} onToggleSnap={onToggleSnap} around={chosen ? chosen.start + chosen.length / 2 : from + visible / 2} />
          <button type="button" className="key hasText keysKey" aria-pressed={keysOpen} aria-label="Keyboard" onClick={onToggleKeys} title="Play and record">
            <KeyboardMusic size={18} aria-hidden="true" />
            <span>Keys</span>
          </button>
          <PageMute name="Piano" muted={pageMuted} onToggle={onTogglePageMute} />
          <div className="zoomKeys octaveKeys" role="group" aria-label="Octave">
            <button type="button" className="key" aria-label="Lower notes" title="Down an octave" onClick={() => shiftOctave(-1)}>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            <button type="button" className="key" aria-label="Higher notes" title="Up an octave" onClick={() => shiftOctave(1)}>
              <ChevronUp size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="pianoScroll" ref={scrollRef} style={gridStyle(timeline)}>
        <Ruler timeline={timeline} />
        <PianoKeys rows={rows} kind={piano.kind} home={home} down={down} showKeys={showKeys} onPress={onPress} onRelease={onRelease} />
        <div className="pianoGrid" ref={gridRef} onPointerDown={handleGridDown}>
          {lines.map((name, row) => (
            <b key={rows[row]} className={name} aria-hidden="true" />
          ))}
          <PianoNotes piano={piano} loop={loop} feel={feel} view={view} places={places} selected={selection} levelMode={levelMode} onKey={handleNoteKey} onSelect={onSelect} onRemove={remove} />
          {own < loop && <span className="repeatEdge" style={{ left: `${((own - from) / visible) * 100}%` }} aria-hidden="true" />}
          <div className="laneHead" ref={headRef} hidden />
        </div>
      </div>
    </div>
  );
}
