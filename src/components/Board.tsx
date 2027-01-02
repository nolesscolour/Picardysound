import {
  memo,
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ROWS, STEPS, getInstrument, noteFor, type InstrumentKind } from '../data/instruments';
import { formatSigned } from '../audio/theory';
import type { HeadStore } from '../lib/heads';
import { resolveKind, type Feel } from '../lib/layers';
import { withEnergy } from '../lib/energy';
import { SPEED_LABELS, SPEED_MARKS, cellUnder, type Speed } from '../lib/speed';
import { LEVEL_MAX, LEVEL_REST } from '../lib/level';
import { startLevelDrag } from '../hooks/useLevelDrag';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import { SoundBar } from './SoundBar';

export interface Cell {
  row: number;
  step: number;
}

/** Every handler here must keep its identity, or the rows lose their memo. */
export interface BoardActions {
  onTilePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, row: number, step: number) => void;
  onTilePointerEnter: (row: number, step: number) => void;
  onTilePointerLeave: () => void;
  onTileClick: (event: ReactMouseEvent<HTMLButtonElement>, row: number, step: number) => void;
  onSelectRow: (row: number) => void;
  onNavigate: (row: number, step: number) => void;
  onOpenPicker: (row: number, anchor: HTMLElement) => void;
  onToggleMute: (row: number) => void;
  /** Alt + up/down on a focused tile: the keyboard version of swiping it. */
  onTuneTile: (row: number, step: number, direction: 1 | -1) => void;
  onRowLevel: (row: number, level: number) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}

interface BoardProps {
  pattern: PatternSnapshot;
  heads: HeadStore;
  /** Follow your draft instead of the room. */
  followDraft: boolean;
  /** First step of the bar on screen. */
  barStart: number;
  selection: Cell;
  /** Narrow screens: sounds across, time down. */
  tall: boolean;
  /** Show volumes, and drag to change them. */
  levelMode: boolean;
  actions: BoardActions;
}

const BEATS = [0, 1, 2, 3];

interface RowProps {
  row: number;
  kind: InstrumentKind;
  tiles: boolean[];
  cellPitch: (number | null)[];
  rowPitch: number;
  cellLevel: (number | null)[];
  rowLevel: number;
  levelMode: boolean;
  muted: boolean;
  speed: Speed;
  /** Which tiles sound at this energy, as ones and zeros, or null when it's exactly the ones you placed. */
  played: string | null;
  feel: Feel;
  barStart: number;
  /** Selected step if this row is selected, otherwise -1. */
  selected: number;
  /** The one tile in the tab order. */
  tabStop: boolean;
  tall: boolean;
  actions: BoardActions;
}

const TileRow = memo(function TileRow({
  row,
  kind,
  tiles,
  cellPitch,
  rowPitch,
  cellLevel,
  rowLevel,
  levelMode,
  muted,
  speed,
  played,
  feel,
  barStart,
  selected,
  tabStop,
  tall,
  actions,
}: RowProps) {
  const inst = getInstrument(kind);
  const heard = (step: number | null) => {
    const offset = rowPitch + (step === null ? 0 : (cellPitch[step] ?? 0));
    const isLast = step !== null && tiles[step] && tiles.lastIndexOf(true) === step;
    return noteFor(inst, resolveKind(feel, kind, offset, isLast).offset);
  };

  const handleKey = (event: ReactKeyboardEvent<HTMLButtonElement>, step: number) => {
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const direction = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
    if (event.altKey && vertical) {
      event.preventDefault();
      actions.onTuneTile(row, step, direction === 1 ? -1 : 1);
      return;
    }
    let nextRow = row;
    let nextStep = step;
    if (event.key === 'Home') nextStep = barStart;
    else if (event.key === 'End') nextStep = barStart + STEPS - 1;
    else if (event.key.startsWith('Arrow')) {
      if (vertical !== tall) nextRow = Math.max(0, Math.min(ROWS - 1, row + direction));
      else nextStep = Math.max(0, Math.min(tiles.length - 1, step + direction));
    } else return;
    event.preventDefault();
    actions.onNavigate(nextRow, nextStep);
    requestAnimationFrame(() => document.getElementById(`tile-${nextRow}-${nextStep}`)?.focus());
  };

  const isCurrent = selected >= 0;
  const baseNote = heard(null);
  const dragRowLevel = levelMode
    ? (event: ReactPointerEvent<HTMLElement>) => {
        actions.onNavigate(row, Math.max(barStart, selected));
        startLevelDrag(event, {
          level: rowLevel,
          onChange: (level) => actions.onRowLevel(row, level),
          onStart: actions.onGestureStart,
          onEnd: actions.onGestureEnd,
        });
      }
    : undefined;
  return (
    <div
      className={`tileRow ${isCurrent ? 'is-current' : ''} ${muted ? 'is-row-muted' : ''}`}
      style={{ '--row-color': inst.color } as CSSProperties}
    >
      <div className="rowLabel">
        <button
          type="button"
          className="rowPick"
          onPointerDown={tall ? dragRowLevel : undefined}
          onClick={(event) => (tall ? actions.onSelectRow(row) : actions.onOpenPicker(row, event.currentTarget))}
          aria-haspopup={tall ? undefined : 'dialog'}
          aria-pressed={tall ? isCurrent : undefined}
          aria-label={tall ? `Select ${inst.name}, row ${row + 1}` : `Row ${row + 1}: ${inst.name}${muted ? ', muted' : ''}${speed !== 1 ? `, ${SPEED_LABELS[speed].toLowerCase()} speed` : ''}. Change sound or speed`}
          title={tall ? inst.name : 'Change sound'}
        >
          <span className="rowName">{tall ? (levelMode ? rowLevel : inst.short) : inst.name}</span>
          {speed !== 1 && <span className="rowSpeed" aria-hidden="true">{SPEED_MARKS[speed]}</span>}
        </button>
        {!tall && (
          <>
            <button
              type="button"
              className={`rowNote ${(levelMode ? rowLevel !== LEVEL_REST : rowPitch !== 0) ? 'is-edited' : ''}`}
              onPointerDown={dragRowLevel}
              onClick={() => actions.onSelectRow(row)}
              aria-pressed={isCurrent}
              aria-label={
                levelMode
                  ? `Volume of ${inst.name}, ${rowLevel}%`
                  : `Tune ${inst.name}. Sounds ${baseNote}${rowPitch !== 0 ? `, tuned ${formatSigned(rowPitch)}` : ''}`
              }
              title={levelMode ? 'Drag up or down' : 'Select to tune'}
            >
              {levelMode ? rowLevel : baseNote}
            </button>
            <button
              type="button"
              className="rowMute"
              onClick={() => actions.onToggleMute(row)}
              aria-pressed={muted}
              aria-label={`Mute ${inst.name}, row ${row + 1}`}
              title={muted ? 'Unmute' : 'Mute. Tiles stay on'}
            >
              M
            </button>
          </>
        )}
      </div>

      <div className="rowCells">
        {BEATS.map((beat) => (
          <div className="beatGroup" key={beat}>
            {BEATS.map((part) => {
              const step = barStart + beat * 4 + part;
              const isOn = tiles[step];
              const tuned = cellPitch[step];
              const level = cellLevel[step] ?? LEVEL_REST;
              const sounds = played === null ? isOn : played[step] === '1';
              const showLevel = isOn && (levelMode || level !== LEVEL_REST);
              const place = tiles.length > STEPS ? `bar ${Math.floor(step / STEPS) + 1}, step ${(step % STEPS) + 1}` : `step ${step + 1}`;
              return (
                <button
                  type="button"
                  key={step}
                  id={`tile-${row}-${step}`}
                  data-tile
                  data-row={row}
                  data-step={step}
                  className={`tile ${isOn ? 'is-on' : ''} ${selected === step ? 'is-selected' : ''} ${showLevel ? 'has-level' : ''} ${isOn && !sounds ? 'is-resting' : ''} ${!isOn && sounds ? 'is-extra' : ''}`}
                  style={showLevel ? ({ '--level': level / LEVEL_MAX } as CSSProperties) : undefined}
                  aria-pressed={isOn}
                  aria-label={`${inst.name}, ${place}, ${isOn ? 'on' : 'off'}${isOn && !sounds ? ', resting' : !isOn && sounds ? ', filled in by Energy' : ''}, sounds ${heard(step)}${isOn && level !== LEVEL_REST ? `, volume ${level}%` : ''}`}
                  tabIndex={tabStop && selected === step ? 0 : -1}
                  onPointerDown={(event) => actions.onTilePointerDown(event, row, step)}
                  onPointerEnter={() => actions.onTilePointerEnter(row, step)}
                  onPointerLeave={actions.onTilePointerLeave}
                  onContextMenu={(event) => event.preventDefault()}
                  onClick={(event) => actions.onTileClick(event, row, step)}
                  onKeyDown={(event) => handleKey(event, step)}
                >
                  {isOn && (levelMode || tuned !== null) && <span aria-hidden="true">{levelMode ? level : heard(step)}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
});

export function Board({ pattern, heads, followDraft, barStart, selection, tall, levelMode, actions }: BoardProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const loop = stepsIn(pattern);

  const speeds = useSteady(pattern.rowSpeed);
  const played = pattern.energy === 0 ? null : withEnergy(pattern).tiles;

  // The moving column is painted straight onto the page. React never hears about it.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    let lit: Element[] = [];
    let shown = -2;
    const paint = () => {
      const { playhead, pages } = heads.get();
      const head = followDraft ? playhead : pages.beat;
      if (head === shown) return;
      shown = head;
      lit.forEach((cell) => cell.removeAttribute('data-now'));
      lit = [];
      if (head < 0) return;
      const find = (selector: string) => {
        const cell = grid.querySelector(selector);
        if (cell) lit.push(cell);
      };
      find(`.stepHeader [data-step="${head % loop}"]`);
      for (let row = 0; row < ROWS; row++) {
        const speed = speeds[row];
        const cell = cellUnder(head, speed, loop);
        find(`#tile-${row}-${cell}`);
        // Two tiles go by in one step.
        if (speed === 2) find(`#tile-${row}-${cell + 1}`);
      }
      lit.forEach((cell) => cell.setAttribute('data-now', ''));
    };
    paint();
    const unsubscribe = heads.subscribe(paint);
    return () => {
      unsubscribe();
      lit.forEach((cell) => cell.removeAttribute('data-now'));
    };
  }, [barStart, followDraft, heads, loop, speeds]);

  const feel = useFeel(pattern);
  const row = selection.row;
  return (
    <div className={`tray board ${tall ? 'is-tall' : ''}`} role="group" aria-label="Beat tiles">
      {tall && (
        <SoundBar
          kind={pattern.rowInstruments[row]}
          note={noteFor(getInstrument(pattern.rowInstruments[row]), resolveKind(feel, pattern.rowInstruments[row], pattern.rowPitch[row]).offset)}
          muted={pattern.rowMuted[row]}
          onOpenPicker={(anchor) => actions.onOpenPicker(row, anchor)}
          onToggleMute={() => actions.onToggleMute(row)}
        />
      )}
      <div className="boardGrid" ref={gridRef}>
        <div className="stepHeader" aria-hidden="true">
          <span />
          <div className="rowCells">
            {BEATS.map((beat) => (
              <div className="beatGroup" key={beat}>
                {BEATS.map((part) => {
                  const step = barStart + beat * 4 + part;
                  return (
                    <span key={step} data-step={step} className={part === 0 ? 'is-downbeat' : ''}>
                      {(step % STEPS) + 1}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        {pattern.rowInstruments.map((kind, index) => (
          <TileRow
            key={index}
            row={index}
            kind={kind}
            tiles={pattern.tiles[index]}
            cellPitch={pattern.cellPitch[index]}
            rowPitch={pattern.rowPitch[index]}
            cellLevel={pattern.cellLevel[index]}
            rowLevel={pattern.rowLevel[index]}
            levelMode={levelMode}
            muted={pattern.rowMuted[index]}
            speed={pattern.rowSpeed[index]}
            played={played && played[index].map(Number).join('')}
            feel={feel}
            barStart={barStart}
            selected={row === index ? selection.step : -1}
            tabStop={row === index}
            tall={tall}
            actions={actions}
          />
        ))}
      </div>
    </div>
  );
}

/** The same list until something in it changes. */
function useSteady<T>(list: T[]): T[] {
  const ref = useRef(list);
  if (ref.current.join() !== list.join()) ref.current = list;
  return ref.current;
}

/** Key, scale and chord as one stable object, so rows only redraw when one of them changes. */
export function useFeel({ key, scale, chord }: Feel): Feel {
  const ref = useRef<Feel>({ key, scale, chord });
  if (ref.current.key !== key || ref.current.scale !== scale || ref.current.chord !== chord) ref.current = { key, scale, chord };
  return ref.current;
}
