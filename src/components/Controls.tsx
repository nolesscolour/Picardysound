import { Minus, Plus, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { CSSProperties } from 'react';
import { BarSlider } from './BarSlider';
import { Lettering, NoteReadout } from './Lettering';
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
}

const KNOB_START = -135;
const KNOB_SWEEP = 270;

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: 50 + Math.sin(rad) * radius, y: 50 - Math.cos(rad) * radius };
}

function Knob({
  label,
  value,
  min,
  max,
  step = 1,
  accent = 'var(--bone)',
  onChange,
  onGestureStart,
  onGestureEnd,
  valueText,
  bipolar = false,
}: KnobProps) {
  const clamped = Math.max(min, Math.min(max, value));
  const fraction = max === min ? 0 : (clamped - min) / (max - min);
  const angle = KNOB_START + KNOB_SWEEP * fraction;
  const activeFrom = bipolar ? 0.5 : 0;

  return (
    <div className="knob" style={{ '--knob-accent': accent } as CSSProperties}>
      <svg className="knobSvg" viewBox="0 0 100 100" aria-hidden="true">
        {Array.from({ length: 25 }, (_, index) => {
          const t = index / 24;
          const lit = bipolar ? (t - 0.5) * (fraction - 0.5) >= 0 && Math.abs(t - 0.5) <= Math.abs(fraction - 0.5) + 0.001 : t >= activeFrom && t <= fraction + 0.001;
          const outer = polar(KNOB_START + KNOB_SWEEP * t, 49);
          const inner = polar(KNOB_START + KNOB_SWEEP * t, index % 6 === 0 ? 41 : 44);
          return (
            <line key={index} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} className={`knobTick ${lit ? 'is-lit' : ''}`} />
          );
        })}
      </svg>
      <div className="knobDial" style={{ transform: `rotate(${angle.toFixed(2)}deg)` }} aria-hidden="true">
        <span className="knobNeedle" />
      </div>
      <span className="knobLight" aria-hidden="true" />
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
  activeScopeOffset: number;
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
    activeScopeOffset,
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
  const unit = inst.pitched ? 'semitone' : 'tone step';
  const resetLabel = pitchScope === 'row' ? 'Reset instrument tuning' : 'Reset tile tuning';
  const sliderText =
    activeScopeOffset === 0
      ? 'no change'
      : `${formatSigned(activeScopeOffset)} ${unit}${Math.abs(activeScopeOffset) === 1 ? '' : 's'}`;
  const scopeLabel = pitchScope === 'row' ? 'Whole row' : `Step ${pad2((selection.step % 16) + 1)}`;
  const volumePercent = Math.round(volume * 100);

  return (
    <section className="controlDeck" aria-label="Sound controls">
      <div className="modGrid">
        <section className="mod mod-tempo" aria-label="Tempo">
          <div className="modHead">
            <span className="modLabel">Tempo</span>
          </div>
          <div className="modBody">
            <Knob
              label="Tempo in beats per minute"
              value={pattern.bpm}
              min={BPM_MIN}
              max={BPM_MAX}
              step={1}
              accent="var(--bone)"
              onChange={onBpmChange}
              onGestureStart={onBpmGestureStart}
              onGestureEnd={onBpmGestureEnd}
              valueText={`${pattern.bpm} beats per minute`}
            />
            <div className="readout">
              <div className="readoutLine">
                <Lettering className="readoutValue" text={String(pattern.bpm)} />
                <span className="readoutUnit">BPM</span>
              </div>
              <BarSlider
                label="Swing"
                valueText={pattern.swing === SWING_MIN ? 'Off' : `${pattern.swing}%`}
                value={pattern.swing}
                min={SWING_MIN}
                max={SWING_MAX}
                onChange={(swing) => onFeelChange({ swing })}
              />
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
                Row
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
              accent={inst.color}
              onChange={onPitchChange}
              onGestureStart={onPitchGestureStart}
              onGestureEnd={onPitchGestureEnd}
              valueText={`${sliderText}. Sound is ${tuned.big}, ${tuned.caption}`}
            />
            <div className="readout tuneReadout" aria-live="polite">
              <div className="tuneContext">
                <span className="tuneName">{inst.name}</span>
                <span>
                  {scopeLabel}
                  {activeScopeOffset !== 0 && `, ${formatSigned(activeScopeOffset)}`}
                </span>
              </div>
              <div className="readoutLine">
                <NoteReadout className="tuneBig" note={tuned.big} />
                <span className="readoutUnit">{tuned.caption}</span>
              </div>
              <span className="tuneHint">Drag a lit tile up or down to tune it</span>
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
          </div>
          <div className="modBody">
            <Knob
              label="Master volume"
              value={volumePercent}
              min={0}
              max={100}
              step={1}
              accent="var(--bone)"
              onChange={(value) => onVolumeChange(value / 100)}
              valueText={`${volumePercent} percent`}
            />
            <div className="readout">
              <div className="readoutLine">
                <Lettering className="readoutValue" text={String(volumePercent)} />
                <span className="readoutUnit">%</span>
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
            <span className="modLabel">Harmony</span>
          </div>
          <div className="keyFields">
            <label className="field">
              <span>Key</span>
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
            <label className="field">
              <span>Scale</span>
              <select value={pattern.scale} onChange={(event) => onFeelChange({ scale: event.target.value as ScaleId })}>
                {SCALES.map((scale) => (
                  <option key={scale.id} value={scale.id}>
                    {scale.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Stab chord</span>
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
