import { Minus, Plus, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { CSSProperties } from 'react';
import { PITCH_RANGE, describeOffset, type Instrument } from '../data/instruments';
import { CHORD_MODES, KEY_NAMES, SCALES, type ChordMode, type ScaleId } from '../audio/harmony';
import { formatSigned } from '../audio/theory';
import { BPM_MAX, BPM_MIN, SWING_MAX, SWING_MIN, type PatternSnapshot } from '../lib/state';

export type PitchScope = 'row' | 'tile';

interface KnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  accent?: string;
  onChange: (value: number) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  valueText: string;
  bipolar?: boolean;
  size?: 'lg' | 'md';
}

const KNOB_START = -135;
const KNOB_SWEEP = 270;

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: 50 + Math.sin(rad) * radius, y: 50 - Math.cos(rad) * radius };
}

function arcPath(fromT: number, toT: number, radius: number): string {
  const startT = Math.max(0, Math.min(1, Math.min(fromT, toT)));
  const endT = Math.max(0, Math.min(1, Math.max(fromT, toT)));
  if (Math.abs(endT - startT) < 0.002) return '';
  const startAngle = KNOB_START + KNOB_SWEEP * startT;
  const endAngle = KNOB_START + KNOB_SWEEP * endT;
  const start = polar(startAngle, radius);
  const end = polar(endAngle, radius);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function Knob({
  label,
  value,
  min,
  max,
  step = 1,
  accent = 'var(--yellow)',
  onChange,
  onGestureStart,
  onGestureEnd,
  valueText,
  bipolar = false,
  size = 'lg',
}: KnobProps) {
  const clamped = Math.max(min, Math.min(max, value));
  const fraction = max === min ? 0 : (clamped - min) / (max - min);
  const angle = KNOB_START + KNOB_SWEEP * fraction;
  const activeFrom = bipolar ? 0.5 : 0;
  const dialStyle = { '--knob-angle': `${angle.toFixed(2)}deg`, '--knob-accent': accent } as CSSProperties;

  return (
    <div className={`knob knob-${size}`} style={{ '--knob-accent': accent } as CSSProperties}>
      <svg className="knobSvg" viewBox="0 0 100 100" aria-hidden="true">
        {Array.from({ length: 13 }, (_, index) => {
          const tickT = index / 12;
          const tickAngle = KNOB_START + KNOB_SWEEP * tickT;
          const major = index % 3 === 0;
          const outer = polar(tickAngle, 47);
          const inner = polar(tickAngle, major ? 41.5 : 43.6);
          return (
            <line
              key={index}
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              className={`knobTick ${major ? 'is-major' : ''}`}
            />
          );
        })}
        <path className="knobTrack" d={arcPath(0, 1, 37)} />
        <path className="knobArc" d={arcPath(activeFrom, fraction, 37)} style={{ stroke: accent }} />
        {bipolar && (
          <line
            x1={polar(KNOB_START + KNOB_SWEEP * 0.5, 34).x}
            y1={polar(KNOB_START + KNOB_SWEEP * 0.5, 34).y}
            x2={polar(KNOB_START + KNOB_SWEEP * 0.5, 33).x}
            y2={polar(KNOB_START + KNOB_SWEEP * 0.5, 33).y}
            className="knobZeroDot"
          />
        )}
      </svg>
      <div className="knobDial" style={dialStyle} aria-hidden="true">
        <span className="knobNeedle" />
      </div>
      <input
        type="range"
        className="knobInput"
        min={min}
        max={max}
        step={step}
        value={clamped}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerDown={onGestureStart}
        onPointerUp={onGestureEnd}
        onPointerCancel={onGestureEnd}
        onLostPointerCapture={onGestureEnd}
        onBlur={onGestureEnd}
        aria-label={label}
        aria-valuetext={valueText}
        title={label}
      />
    </div>
  );
}

export interface ControlDeckProps {
  pattern: PatternSnapshot;
  inst: Instrument;
  selection: { row: number; step: number };
  pitchScope: PitchScope;
  rowOffset: number;
  tileOffset: number | null;
  activeScopeOffset: number;
  effectiveOffset: number;
  /** Offset of the note you hear once the scale is applied. */
  heardOffset: number;
  muted: boolean;
  volume: number;
  onPitchChange: (value: number) => void;
  onPitchNudge: (delta: number) => void;
  onPitchReset: () => void;
  onPitchGestureStart: () => void;
  onPitchGestureEnd: () => void;
  onScopeChange: (scope: PitchScope) => void;
  onBpmChange: (bpm: number) => void;
  onBpmGestureStart: () => void;
  onBpmGestureEnd: () => void;
  onFeelChange: (patch: Partial<Pick<PatternSnapshot, 'swing' | 'key' | 'scale' | 'chord'>>) => void;
  onVolumeChange: (value: number) => void;
  onMuteToggle: () => void;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function ControlDeck(props: ControlDeckProps) {
  const {
    pattern,
    inst,
    selection,
    pitchScope,
    rowOffset,
    tileOffset,
    activeScopeOffset,
    effectiveOffset,
    heardOffset,
    muted,
    volume,
    onPitchChange,
    onPitchNudge,
    onPitchReset,
    onPitchGestureStart,
    onPitchGestureEnd,
    onScopeChange,
    onBpmChange,
    onBpmGestureStart,
    onBpmGestureEnd,
    onFeelChange,
    onVolumeChange,
    onMuteToggle,
  } = props;

  const tuned = describeOffset(inst, heardOffset);
  const tileIsOff = !pattern.tiles[selection.row][selection.step];
  const unit = inst.pitched ? 'semitone' : 'tone step';
  const unitShort = inst.pitched ? 'st' : 'tone';
  const resetLabel = pitchScope === 'row' ? 'Reset instrument tuning' : 'Reset tile tuning';
  const sliderText =
    activeScopeOffset === 0
      ? 'no change'
      : `${formatSigned(activeScopeOffset)} ${unit}${Math.abs(activeScopeOffset) === 1 ? '' : 's'}`;
  const scopeLabel = pitchScope === 'row' ? `Row ${pad2(selection.row + 1)}` : `Step ${pad2((selection.step % 16) + 1)}`;
  const hasPitchOffset = rowOffset !== 0 || tileOffset !== null;
  const volumePercent = Math.round(volume * 100);

  return (
    <section className="controlDeck" aria-label="Sound controls">
      <div className="deckHead">
        <span className="deckTitle">
          <span className="deckMark" aria-hidden="true" />
          Control deck
        </span>
        <span className="deckHint">
          <kbd>Space</kbd> play <span className="dotSep">·</span> <kbd>M</kbd> mute <span className="dotSep">·</span>{' '}
          <kbd>⇧</kbd> click a tile to tune it
        </span>
      </div>

      <div className="modGrid">
        <section className="mod mod-tempo" aria-label="Tempo">
          <div className="modHead">
            <span className="modLabel">Tempo</span>
            <span className="modMeta">4/4</span>
          </div>
          <div className="modBody">
            <Knob
              label="Tempo in beats per minute"
              value={pattern.bpm}
              min={BPM_MIN}
              max={BPM_MAX}
              step={1}
              accent="var(--yellow)"
              onChange={onBpmChange}
              onGestureStart={onBpmGestureStart}
              onGestureEnd={onBpmGestureEnd}
              valueText={`${pattern.bpm} beats per minute`}
            />
            <div className="readout">
              <div className="readoutLine">
                <span className="readoutValue">{pattern.bpm}</span>
                <span className="readoutUnit">BPM</span>
              </div>
              <label className="swingField">
                Swing {pattern.swing === SWING_MIN ? 'off' : `${pattern.swing}%`}
                <input
                  type="range"
                  min={SWING_MIN}
                  max={SWING_MAX}
                  step={1}
                  value={pattern.swing}
                  onChange={(event) => onFeelChange({ swing: Number(event.target.value) })}
                />
              </label>
            </div>
          </div>
        </section>

        <section className="mod mod-tune" aria-label="Contextual pitch">
          <div className="modHead">
            <span className="modLabel">Tune</span>
            <div className="scopeSeg" role="group" aria-label="Pitch edit scope">
              <button
                type="button"
                className={pitchScope === 'row' ? 'is-active' : ''}
                aria-pressed={pitchScope === 'row'}
                onClick={() => onScopeChange('row')}
                title="Tune the whole instrument row"
              >
                Instrument
              </button>
              <button
                type="button"
                className={pitchScope === 'tile' ? 'is-active' : ''}
                aria-pressed={pitchScope === 'tile'}
                onClick={() => onScopeChange('tile')}
                title="Fine-tune only the selected tile, on top of the row tuning"
              >
                Tile
              </button>
            </div>
          </div>
          <div className="modBody modBodyTune">
            <Knob
              label={pitchScope === 'row' ? `Tune ${inst.name}` : `Fine-tune ${inst.name}, step ${(selection.step % 16) + 1}`}
              value={activeScopeOffset}
              min={-PITCH_RANGE}
              max={PITCH_RANGE}
              step={1}
              bipolar
              accent="var(--coral)"
              onChange={onPitchChange}
              onGestureStart={onPitchGestureStart}
              onGestureEnd={onPitchGestureEnd}
              valueText={`${sliderText}. Sound is ${tuned.big}, ${tuned.caption}`}
            />
            <div className="readout tuneReadout" aria-live="polite">
              <div className="tuneContext">
                <span>{scopeLabel}</span>
                <span className="dotSep">·</span>
                <span>
                  {inst.short} {inst.name}
                </span>
                {tileIsOff && <span className="offTag">off</span>}
              </div>
              <div className="readoutLine">
                <span className="readoutValue tuneBig">{tuned.big}</span>
                <span className="readoutUnit">{tuned.caption}</span>
              </div>
              <div className="tuneBits">
                <span className={rowOffset !== 0 ? 'is-lit' : ''}>
                  INST {formatSigned(rowOffset)} {unitShort}
                </span>
                <span className={tileOffset !== null ? 'is-lit' : ''}>
                  TILE {tileOffset === null ? `0 ${unitShort}` : `${formatSigned(tileOffset)} ${unitShort}`}
                </span>
                {hasPitchOffset && (
                  <span className="tuneTotal">
                    {formatSigned(effectiveOffset)} {unitShort}
                  </span>
                )}
              </div>
            </div>
            <div className="tuneActions">
              <button
                type="button"
                className="knobMiniBtn"
                onClick={() => onPitchNudge(-1)}
                disabled={activeScopeOffset <= -PITCH_RANGE}
                aria-label={`Lower ${pitchScope === 'row' ? 'instrument pitch' : 'this tile'} by one ${unit}`}
                title={`Lower by one ${unit}`}
              >
                <Minus size={13} />
              </button>
              <button
                type="button"
                className="knobMiniBtn"
                onClick={() => onPitchNudge(1)}
                disabled={activeScopeOffset >= PITCH_RANGE}
                aria-label={`Raise ${pitchScope === 'row' ? 'instrument pitch' : 'this tile'} by one ${unit}`}
                title={`Raise by one ${unit}`}
              >
                <Plus size={13} />
              </button>
              <button
                type="button"
                className="knobReset"
                onClick={onPitchReset}
                disabled={activeScopeOffset === 0}
                aria-label={resetLabel}
                title={resetLabel}
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </section>

        <section className="mod mod-level" aria-label="Master volume">
          <div className="modHead">
            <span className="modLabel">Level</span>
            <span className="modMeta">{muted ? 'Muted' : 'Master out'}</span>
          </div>
          <div className="modBody">
            <Knob
              label="Master volume"
              value={volumePercent}
              min={0}
              max={100}
              step={1}
              accent="var(--green)"
              onChange={(value) => onVolumeChange(value / 100)}
              valueText={`${volumePercent} percent`}
            />
            <div className="readout">
              <div className="readoutLine">
                <span className="readoutValue">{volumePercent}</span>
                <span className="readoutUnit">% VOL</span>
              </div>
              <button
                type="button"
                className={`mutePill ${muted ? 'is-muted' : ''}`}
                onClick={onMuteToggle}
                aria-pressed={muted}
                aria-label={muted ? 'Unmute master sound' : 'Mute master sound'}
                title="Mute / unmute master sound (M)"
              >
                {muted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                <span>{muted ? 'Muted' : 'Mute'}</span>
              </button>
            </div>
          </div>
        </section>

        <section className="mod mod-key" aria-label="Key and chords">
          <div className="modHead">
            <span className="modLabel">Key</span>
            <span className="modMeta">{pattern.scale === 'free' ? 'Any note' : 'Notes stay in key'}</span>
          </div>
          <div className="keyFields">
            <label>
              Note
              <select
                value={pattern.key}
                disabled={pattern.scale === 'free'}
                onChange={(event) => onFeelChange({ key: Number(event.target.value) })}
              >
                {KEY_NAMES.map((name, index) => (
                  <option key={name} value={index}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Scale
              <select value={pattern.scale} onChange={(event) => onFeelChange({ scale: event.target.value as ScaleId })}>
                {SCALES.map((scale) => (
                  <option key={scale.id} value={scale.id}>
                    {scale.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="is-wide">
              Stab chord
              <select value={pattern.chord} onChange={(event) => onFeelChange({ chord: event.target.value as ChordMode })}>
                {CHORD_MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>
                    {mode.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      </div>
    </section>
  );
}
