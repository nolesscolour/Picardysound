import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { ROWS, STEPS, getInstrument, noteFor } from '../data/instruments';
import { formatSigned } from '../audio/theory';
import { resolveNote } from '../lib/layers';
import { stepsIn, type PatternSnapshot } from '../lib/state';

export interface Cell {
  row: number;
  step: number;
}

interface BoardProps {
  pattern: PatternSnapshot;
  /** Position inside this loop, or -1. */
  playhead: number;
  /** First step of the bar on screen. */
  barStart: number;
  selection: Cell;
  pickerRow: number | null;
  onTilePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, row: number, step: number) => void;
  onTilePointerEnter: (row: number, step: number) => void;
  onTilePointerLeave: (row: number, step: number) => void;
  onTileClick: (event: ReactMouseEvent<HTMLButtonElement>, row: number, step: number) => void;
  onSelectRow: (row: number) => void;
  onNavigate: (row: number, step: number) => void;
  onOpenPicker: (row: number, anchor: HTMLElement) => void;
  onToggleMute: (row: number) => void;
  /** Alt + up/down on a focused tile: the keyboard version of swiping it. */
  onTuneTile: (row: number, step: number, direction: 1 | -1) => void;
}

const BEATS = [0, 1, 2, 3];

/** The note a row or tile really plays, after the key and scale are applied. */
function heardNote(pattern: PatternSnapshot, row: number, step: number | null): string {
  return noteFor(getInstrument(pattern.rowInstruments[row]), resolveNote(pattern, row, step).offset);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function tileLabel(pattern: PatternSnapshot, row: number, step: number): string {
  const inst = getInstrument(pattern.rowInstruments[row]);
  const rowOffset = pattern.rowPitch[row];
  const override = pattern.cellPitch[row][step];
  const isOn = pattern.tiles[row][step];
  const parts = [
    stepsIn(pattern) > STEPS
      ? `${inst.name}, bar ${Math.floor(step / STEPS) + 1}, step ${(step % STEPS) + 1}`
      : `${inst.name}, step ${step + 1}`,
    isOn ? 'on' : 'off',
    `sounds ${heardNote(pattern, row, step)}`,
  ];
  if (rowOffset !== 0) parts.push(`instrument tune ${formatSigned(rowOffset)}`);
  if (override !== null) parts.push(`tile tune ${formatSigned(override)}`);
  if (pattern.rowMuted[row]) parts.push('row muted');
  return parts.join(', ');
}

function tileClass(pattern: PatternSnapshot, playhead: number, selection: Cell, row: number, step: number): string {
  const classes = ['tile'];
  if (pattern.tiles[row][step]) classes.push('is-on');
  if (pattern.cellPitch[row][step] !== null) classes.push('has-override');
  if (playhead === step) classes.push('is-now');
  if (selection.row === row && selection.step === step) classes.push('is-selected');
  if (pattern.rowMuted[row]) classes.push('is-soft-muted');
  return classes.join(' ');
}

/** Standard 16-column × 10-row board. */
export function Board({
  pattern,
  playhead,
  barStart,
  selection,
  pickerRow,
  onTilePointerDown,
  onTilePointerEnter,
  onTilePointerLeave,
  onTileClick,
  onSelectRow,
  onNavigate,
  onOpenPicker,
  onToggleMute,
  onTuneTile,
}: BoardProps) {
  const handleTileKey = (event: ReactKeyboardEvent<HTMLButtonElement>, row: number, step: number) => {
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      onTuneTile(row, step, event.key === 'ArrowUp' ? 1 : -1);
      return;
    }
    let nextRow = row;
    let nextStep = step;
    switch (event.key) {
      case 'ArrowLeft':
        nextStep = Math.max(0, step - 1);
        break;
      case 'ArrowRight':
        nextStep = Math.min(stepsIn(pattern) - 1, step + 1);
        break;
      case 'ArrowUp':
        nextRow = Math.max(0, row - 1);
        break;
      case 'ArrowDown':
        nextRow = Math.min(ROWS - 1, row + 1);
        break;
      case 'Home':
        nextStep = barStart;
        break;
      case 'End':
        nextStep = barStart + STEPS - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onNavigate(nextRow, nextStep);
    requestAnimationFrame(() => {
      document.getElementById(`tile-${nextRow}-${nextStep}`)?.focus();
    });
  };

  return (
    <div className="board" role="group" aria-label="Tile sequencer — instruments are rows, steps are columns">
      <div className="stepHeader" aria-hidden="true">
        <span className="cornerLabel">Voice</span>
        <div className="rowCells">
          {BEATS.map((beat) => (
            <div className="beatGroup" key={beat}>
              {[0, 1, 2, 3].map((offset) => {
                const step = barStart + beat * 4 + offset;
                return (
                  <span
                    key={step}
                    className={`stepNum ${offset === 0 ? 'is-downbeat' : ''} ${playhead === step ? 'is-now' : ''}`}
                  >
                    {pad2((step % STEPS) + 1)}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {Array.from({ length: ROWS }, (_, row) => {
        const inst = getInstrument(pattern.rowInstruments[row]);
        const rowOffset = pattern.rowPitch[row];
        const tunedNote = heardNote(pattern, row, null);
        const isPitchRow = selection.row === row;
        const isMuted = pattern.rowMuted[row];
        return (
          <div
            className={`tileRow ${isPitchRow ? 'is-current' : ''} ${isMuted ? 'is-row-muted' : ''}`}
            key={row}
            style={{ '--row-color': inst.color } as CSSProperties}
          >
            <div className="rowLabel">
              <button
                type="button"
                className="rowPick"
                data-row-pick={row}
                onClick={(event) => onOpenPicker(row, event.currentTarget)}
                aria-haspopup="dialog"
                aria-expanded={pickerRow === row}
                aria-label={`Row ${row + 1} voice: ${inst.name}${isMuted ? ', muted' : ''}. Change instrument`}
                title={`Change row ${row + 1} voice`}
              >
                <span className="rowPickBody">
                  <span className="rowName">{inst.name}</span>
                </span>
                <ChevronDown size={14} className="rowPickChevron" aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`notePill ${rowOffset !== 0 ? 'is-edited' : ''}`}
                onClick={() => onSelectRow(row)}
                aria-pressed={isPitchRow}
                aria-label={`Tune ${inst.name} for row ${row + 1}. Base sound ${tunedNote}${
                  rowOffset !== 0 ? `, instrument tune ${formatSigned(rowOffset)}` : ''
                }`}
                title={`Tune ${inst.name}${rowOffset !== 0 ? ` (${formatSigned(rowOffset)})` : ''}`}
              >
                {tunedNote}
              </button>
              <button
                type="button"
                className="rowMute"
                data-row-mute={row}
                onClick={() => onToggleMute(row)}
                aria-pressed={isMuted}
                aria-label={isMuted ? `Unmute ${inst.name} on row ${row + 1}` : `Mute ${inst.name} on row ${row + 1}`}
                title={isMuted ? 'Unmute this row' : 'Mute this row — tiles stay on'}
              >
                M
              </button>
            </div>

            <div className="rowCells">
              {BEATS.map((beat) => (
                <div className="beatGroup" key={beat}>
                  {[0, 1, 2, 3].map((offset) => {
                    const step = barStart + beat * 4 + offset;
                    const isOn = pattern.tiles[row][step];
                    const override = pattern.cellPitch[row][step];
                    return (
                      <button
                        type="button"
                        key={step}
                        id={`tile-${row}-${step}`}
                        data-tile
                        data-row={row}
                        data-step={step}
                        className={tileClass(pattern, playhead, selection, row, step)}
                        aria-pressed={isOn}
                        aria-label={tileLabel(pattern, row, step)}
                        tabIndex={selection.row === row && selection.step === step ? 0 : -1}
                        onPointerDown={(event) => onTilePointerDown(event, row, step)}
                        onPointerEnter={() => onTilePointerEnter(row, step)}
                        onPointerLeave={() => onTilePointerLeave(row, step)}
                        onContextMenu={(event) => event.preventDefault()}
                        onClick={(event) => onTileClick(event, row, step)}
                        onKeyDown={(event) => handleTileKey(event, row, step)}
                      >
                        {isOn && override !== null && (
                          <span className="tileNote" aria-hidden="true">
                            {heardNote(pattern, row, step).replace(' kHz', 'k').replace(' Hz', '')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Compact 10-column × 16-row board for narrow screens. */
export function TransposedBoard({
  pattern,
  playhead,
  barStart,
  selection,
  pickerRow,
  onTilePointerDown,
  onTilePointerEnter,
  onTilePointerLeave,
  onTileClick,
  onSelectRow,
  onNavigate,
  onOpenPicker,
  onToggleMute,
  onTuneTile,
}: BoardProps) {
  const handleTileKey = (event: ReactKeyboardEvent<HTMLButtonElement>, row: number, step: number) => {
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      onTuneTile(row, step, event.key === 'ArrowUp' ? 1 : -1);
      return;
    }
    let nextRow = row;
    let nextStep = step;
    switch (event.key) {
      case 'ArrowLeft':
        nextRow = Math.max(0, row - 1);
        break;
      case 'ArrowRight':
        nextRow = Math.min(ROWS - 1, row + 1);
        break;
      case 'ArrowUp':
        nextStep = Math.max(0, step - 1);
        break;
      case 'ArrowDown':
        nextStep = Math.min(stepsIn(pattern) - 1, step + 1);
        break;
      case 'Home':
        nextStep = barStart;
        break;
      case 'End':
        nextStep = barStart + STEPS - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onNavigate(nextRow, nextStep);
    requestAnimationFrame(() => {
      document.getElementById(`tile-${nextRow}-${nextStep}`)?.focus();
    });
  };

  const selectedRow = selection.row;
  const selectedInst = getInstrument(pattern.rowInstruments[selectedRow]);
  const selectedMuted = pattern.rowMuted[selectedRow];
  const selectedOffset = pattern.rowPitch[selectedRow];
  const selectedNote = heardNote(pattern, selectedRow, null);

  return (
    <div className="board board-t" role="group" aria-label="Tile sequencer — instruments are columns, steps are rows">
      <div className="rowInspector" style={{ '--row-color': selectedInst.color } as CSSProperties}>
        <button
          type="button"
          className="inspPick"
          data-inspector-pick
          onClick={(event) => onOpenPicker(selectedRow, event.currentTarget)}
          aria-haspopup="dialog"
          aria-expanded={pickerRow === selectedRow}
          aria-label={`Row ${selectedRow + 1} voice: ${selectedInst.name}${selectedMuted ? ', muted' : ''}. Change instrument`}
        >
          <span className="inspName">{selectedInst.name}</span>
          <ChevronDown size={15} className="rowPickChevron" aria-hidden="true" />
        </button>
        <span
          className={`notePill inspNote ${selectedOffset !== 0 ? 'is-edited' : ''}`}
          title={`Base sound ${selectedNote}`}
        >
          {selectedNote}
        </span>
        <button
          type="button"
          className="rowMute inspMute"
          data-inspector-mute
          onClick={() => onToggleMute(selectedRow)}
          aria-pressed={selectedMuted}
          aria-label={selectedMuted ? `Unmute ${selectedInst.name} on row ${selectedRow + 1}` : `Mute ${selectedInst.name} on row ${selectedRow + 1}`}
          title={selectedMuted ? 'Unmute this row' : 'Mute this row — tiles stay on'}
        >
          M
        </button>
      </div>

      <div className="tHead">
        <span className="tCorner">Step</span>
        <div className="tHeadCells">
          {Array.from({ length: ROWS }, (_, row) => {
            const inst = getInstrument(pattern.rowInstruments[row]);
            const rowOffset = pattern.rowPitch[row];
            const muted = pattern.rowMuted[row];
            const tunedNote = heardNote(pattern, row, null).replace(' kHz', 'k').replace(' Hz', '');
            return (
              <button
                type="button"
                key={row}
                data-head-row={row}
                style={{ '--row-color': inst.color } as CSSProperties}
                className={`tHeadBtn ${selection.row === row ? 'is-current' : ''} ${rowOffset !== 0 ? 'is-edited' : ''} ${
                  muted ? 'is-muted' : ''
                }`}
                onClick={() => onSelectRow(row)}
                aria-pressed={selection.row === row}
                aria-label={`Select ${inst.name} on row ${row + 1} for tuning. Base sound ${heardNote(pattern, row, null)}${
                  rowOffset !== 0 ? `, instrument tune ${formatSigned(rowOffset)}` : ''
                }${muted ? ', muted' : ''}`}
                title={`${inst.name}${muted ? ' (muted)' : ''} · ${tunedNote}`}
              >
                <span className="tHeadCode">{inst.short}</span>
                <span className="tHeadNote">{tunedNote}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="tBeats">
        {BEATS.map((beat) => (
          <div className="tBeatGroup" key={beat}>
            {[0, 1, 2, 3].map((offset) => {
              const step = barStart + beat * 4 + offset;
              return (
                <div className={`tStepRow ${playhead === step ? 'is-now' : ''}`} key={step}>
                  <span className={`tStepNum ${offset === 0 ? 'is-downbeat' : ''} ${playhead === step ? 'is-now' : ''}`}>
                    {pad2((step % STEPS) + 1)}
                  </span>
                  <div className="tCells">
                    {Array.from({ length: ROWS }, (_, row) => {
                      const inst = getInstrument(pattern.rowInstruments[row]);
                      const isOn = pattern.tiles[row][step];
                      const override = pattern.cellPitch[row][step];
                      return (
                        <button
                          type="button"
                          key={row}
                          id={`tile-${row}-${step}`}
                          data-tile
                          data-row={row}
                          data-step={step}
                          style={{ '--row-color': inst.color } as CSSProperties}
                          className={tileClass(pattern, playhead, selection, row, step)}
                          aria-pressed={isOn}
                          aria-label={tileLabel(pattern, row, step)}
                          tabIndex={selection.row === row && selection.step === step ? 0 : -1}
                          onPointerDown={(event) => onTilePointerDown(event, row, step)}
                          onPointerEnter={() => onTilePointerEnter(row, step)}
                          onPointerLeave={() => onTilePointerLeave(row, step)}
                          onContextMenu={(event) => event.preventDefault()}
                        onClick={(event) => onTileClick(event, row, step)}
                          onKeyDown={(event) => handleTileKey(event, row, step)}
                        >
                          {isOn && override !== null && (
                            <span className="tileNote" aria-hidden="true">
                              {heardNote(pattern, row, step).replace(' kHz', 'k').replace(' Hz', '')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
