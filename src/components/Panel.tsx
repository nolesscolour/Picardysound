import { ChevronDown, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { ReactNode } from 'react';
import { HOLD_FX, canUseFx } from '../audio/roomFx';
import { CHORD_MODES, KEY_NAMES, SCALES, type ChordMode, type ScaleId } from '../audio/harmony';
import { PITCH_RANGE } from '../data/instruments';
import { formatSigned } from '../audio/theory';
import { LEVEL_MAX, LEVEL_REST } from '../lib/level';
import type { PerformApi } from '../hooks/usePerform';
import { ZONE_NAMES, type Zone } from '../lib/zones';
import { ROLL_SIZES } from '../lib/roll';
import { BAR_CHOICES, BPM_MAX, BPM_MIN, SWING_MAX, SWING_MIN, barsIn, type PatternSnapshot } from '../lib/state';
import { HoldKey } from './HoldKey';
import { Slider } from './Slider';

export type Feel = Pick<PatternSnapshot, 'swing' | 'key' | 'scale' | 'chord'>;

/** Whatever is selected on the current page: a row, a tile, a layer, a held note or a pad. */
export interface TuneTarget {
  name: string;
  color: string;
  note: string;
  value: number;
  /** Furthest it can be tuned either way. */
  range?: number;
  scopes?: { id: string; label: string; active: boolean; disabled?: boolean; onPick: () => void }[];
  onChange: (value: number) => void;
  onNudge: (direction: 1 | -1) => void;
  /** Percent, 0 to 200. */
  level: number;
  onLevel: (level: number) => void;
}

interface SoundPanelProps {
  pattern: PatternSnapshot;
  /** A sentence instead, when the page has nothing to tune yet. */
  tune: TuneTarget | string;
  volume: number;
  muted: boolean;
  /** Headphone level, or null while cue is off. */
  cueVolume: number | null;
  onBpm: (bpm: number) => void;
  onFeel: (patch: Partial<Feel>) => void;
  onBars: (bars: number) => void;
  onVolume: (volume: number) => void;
  onCueVolume: (volume: number) => void;
  onMute: () => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}

function Choice({ label, value, onChange, disabled, children }: { label: string; value: string | number; onChange: (value: string) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className="choice">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </label>
  );
}

export function SoundPanel({
  pattern,
  tune,
  volume,
  muted,
  cueVolume,
  onBpm,
  onFeel,
  onBars,
  onVolume,
  onCueVolume,
  onMute,
  onGestureStart,
  onGestureEnd,
}: SoundPanelProps) {
  const percent = Math.round(volume * 100);
  const gesture = { onStart: onGestureStart, onEnd: onGestureEnd };
  return (
    <div className="panelPage panelSound">
      <section aria-label="Time">
        <Slider
          label="Tempo"
          valueText={`${pattern.bpm} BPM`}
          value={pattern.bpm}
          min={BPM_MIN}
          max={BPM_MAX}
          onChange={onBpm}
          onNudge={(direction) => onBpm(pattern.bpm + direction)}
          {...gesture}
        />
        <Slider
          label="Swing"
          valueText={pattern.swing === SWING_MIN ? 'Off' : `${pattern.swing}%`}
          value={pattern.swing}
          min={SWING_MIN}
          max={SWING_MAX}
          onChange={(swing) => onFeel({ swing })}
        />
        <div className="choice" role="group" aria-label="Loop length">
          <span>Length</span>
          <div className="segment">
            {BAR_CHOICES.map((count) => (
              <button type="button" key={count} aria-pressed={barsIn(pattern) === count} onClick={() => onBars(count)}>
                {count} {count === 1 ? 'bar' : 'bars'}
              </button>
            ))}
          </div>
        </div>
      </section>

      {typeof tune !== 'string' ? (
      <section aria-label="Tune">
        <div className="tuneHead">
          <span className="tuneName" style={{ color: tune.color }}>
            {tune.name}
          </span>
          <output aria-live="polite">{tune.note}</output>
          {tune.scopes && (
            <div className="segment" role="group" aria-label="What to change">
              {tune.scopes.map((scope) => (
                <button type="button" key={scope.id} aria-pressed={scope.active} disabled={scope.disabled} onClick={scope.onPick}>
                  {scope.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <Slider
          label="Tune"
          valueText={tune.value === 0 ? 'Original' : formatSigned(tune.value)}
          value={tune.value}
          min={-(tune.range ?? PITCH_RANGE)}
          max={tune.range ?? PITCH_RANGE}
          rest={0}
          accent={tune.color}
          onChange={tune.onChange}
          onNudge={tune.onNudge}
          {...gesture}
        />
        <div className="tuneFoot">
          <Slider
            label="Volume"
            valueText={`${tune.level}%`}
            value={tune.level}
            min={0}
            max={LEVEL_MAX}
            rest={LEVEL_REST}
            accent={tune.color}
            onChange={tune.onLevel}
            {...gesture}
          />
          <button
            type="button"
            className="key"
            aria-label="Reset tuning and volume"
            title="Reset"
            disabled={tune.value === 0 && tune.level === LEVEL_REST}
            onClick={() => {
              if (tune.value !== 0) tune.onChange(0);
              if (tune.level !== LEVEL_REST) tune.onLevel(LEVEL_REST);
            }}
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
        </div>
      </section>
      ) : (
        <section aria-label="Tune">
          <p className="tuneEmpty">{tune}</p>
        </section>
      )}

      <section aria-label="Harmony">
        <Choice label="Key" value={pattern.key} disabled={pattern.scale === 'free'} onChange={(key) => onFeel({ key: Number(key) })}>
          {KEY_NAMES.map((name, index) => (
            <option key={name} value={index}>
              {name}
            </option>
          ))}
        </Choice>
        <Choice label="Scale" value={pattern.scale} onChange={(scale) => onFeel({ scale: scale as ScaleId })}>
          {SCALES.map((scale) => (
            <option key={scale.id} value={scale.id}>
              {scale.label}
            </option>
          ))}
        </Choice>
        <Choice label="Stab chord" value={pattern.chord} onChange={(chord) => onFeel({ chord: chord as ChordMode })}>
          {CHORD_MODES.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.label}
            </option>
          ))}
        </Choice>
      </section>

      <section aria-label="Level">
        <Slider label="Master" valueText={`${percent}%`} value={percent} min={0} max={100} onChange={(value) => onVolume(value / 100)} />
        {cueVolume !== null && (
          <Slider
            label="Headphones"
            valueText={`${Math.round(cueVolume * 100)}%`}
            value={Math.round(cueVolume * 100)}
            min={0}
            max={100}
            onChange={(value) => onCueVolume(value / 100)}
          />
        )}
        <button type="button" className="key hasText muteKey" aria-pressed={muted} onClick={onMute} title="M">
          {muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
          {muted ? 'Room muted' : 'Mute room'}
        </button>
      </section>
    </div>
  );
}

export const FX_KEYS = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'] as const;
export const ROLL_KEYS = ['z', 'x', 'c', 'v', 'b'] as const;

/** Tap it or swipe it down. */
export function PanelHandle({ label = 'Hide controls', onHide }: { label?: string; onHide: () => void }) {
  return (
    <button
      type="button"
      className="panelHandle"
      title={label}
      onClick={onHide}
      onPointerDown={(event) => {
        const { currentTarget, pointerId, clientY } = event;
        currentTarget.setPointerCapture(pointerId);
        const onMove = (move: PointerEvent) => {
          if (move.pointerId === pointerId && move.clientY - clientY > 24) {
            stop();
            onHide();
          }
        };
        const stop = () => {
          currentTarget.removeEventListener('pointermove', onMove);
          currentTarget.removeEventListener('pointerup', stop);
          currentTarget.removeEventListener('pointercancel', stop);
        };
        currentTarget.addEventListener('pointermove', onMove);
        currentTarget.addEventListener('pointerup', stop);
        currentTarget.addEventListener('pointercancel', stop);
      }}
    >
      {label}
      <ChevronDown size={15} aria-hidden="true" />
    </button>
  );
}

interface FxTargetProps {
  page: Zone;
  /** The panel changes the whole room, not just this page. */
  everything: boolean;
  /** Master is open, and that is always about everything. */
  locked: boolean;
  /** Something is on that you'd otherwise not see from here. */
  pageActive: boolean;
  roomActive: boolean;
  onPick: (everything: boolean) => void;
}

/** What the effects land on. */
export function FxTarget({ page, everything, locked, pageActive, roomActive, onPick }: FxTargetProps) {
  return (
    <div className="segment fxTarget" role="group" aria-label="Effects change">
      {!locked && (
        <button type="button" aria-label={`Effects on ${ZONE_NAMES[page]}`} aria-pressed={!everything} onClick={() => onPick(false)}>
          {ZONE_NAMES[page]}
          {pageActive && <i className="fxDot" />}
        </button>
      )}
      <button type="button" aria-label="Effects on everything" aria-pressed={everything} onClick={() => onPick(true)}>
        Everything
        {roomActive && <i className="fxDot" />}
      </button>
    </div>
  );
}

interface FxPanelProps {
  perform: PerformApi;
  isPlaying: boolean;
  showKeys: boolean;
  /** Pads are played by hand, so there is no loop to repeat a moment of. */
  canLoop: boolean;
  /** A drag is one undo. */
  onStart: () => void;
  onEnd: () => void;
}

export function FxPanel({ perform, isPlaying, showKeys, canLoop, onStart, onEnd }: FxPanelProps) {
  const { filter, latch } = perform;
  const filterText = filter === 0 ? 'Flat' : filter < 0 ? `Dark ${-filter}` : `Bright ${filter}`;
  return (
    <div className="panelPage panelFx">
      <section aria-label="Loop a moment">
        {!canLoop && <p className="fxNote">To repeat a pad, use the repeat keys beside the pads. Loop keys work on the other pages.</p>}
        {canLoop && <div className="holdGrid is-loops">
          {ROLL_SIZES.map(({ size, label }, index) => (
            <HoldKey
              key={size}
              on={perform.rollSize === size}
              latch={latch}
              disabled={!isPlaying}
              hint={showKeys ? ROLL_KEYS[index] : undefined}
              onChange={(on) => perform.holdRoll(size, on)}
            >
              <small>Loop</small> {label}
            </HoldKey>
          ))}
        </div>}
        <Slider
          label="Filter"
          valueText={filterText}
          value={filter}
          min={-100}
          max={100}
          rest={0}
          snap={5}
          onChange={perform.setFilter}
          onStart={onStart}
          onEnd={onEnd}
        />
      </section>
      <section aria-label="Effect keys">
        <div className="holdGrid is-fx">
          {HOLD_FX.map(({ id, label }, index) => (
            <HoldKey
              key={id}
              on={perform.fx[id]}
              latch={latch}
              disabled={!canUseFx(id, isPlaying, latch)}
              hint={showKeys ? FX_KEYS[index] : undefined}
              onChange={(on) => perform.holdFx(id, on)}
            >
              {label}
            </HoldKey>
          ))}
        </div>
        <Slider label="Amount" valueText={`${perform.amount}%`} value={perform.amount} min={0} max={100} rest={60} onChange={perform.setAmount} onStart={onStart} onEnd={onEnd} />
      </section>
      <section className="fxSwitches" aria-label="Effect options">
        <button type="button" className="key hasText" aria-pressed={latch} onClick={perform.toggleLatch} title="Press once for on, again for off">
          Keep on
        </button>
        <button type="button" className="key hasText" disabled={!perform.isActive} onClick={perform.clear}>
          Clear
        </button>
      </section>
    </div>
  );
}
