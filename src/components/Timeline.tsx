import { LocateFixed, Magnet, Minus, Plus, Repeat, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { STEPS } from '../data/instruments';
import { CLOSEST, type Timeline } from '../hooks/useTimeline';
import { SHORTEST, SPANS, canPace, lengthLabel } from '../lib/lanes';
import { BEND_RANGE, type BendPoint } from '../lib/bend';
import { spanLabel } from '../lib/looper';
import { LEVEL_MAX, LEVEL_REST } from '../lib/level';
import { LaneMenu } from './LaneMenu';
import { Slider } from './Slider';

/** Beat numbers. Zoomed in, it is also the handle that slides along the loop. */
export function Ruler({ timeline }: { timeline: Timeline }) {
  const { from, visible, loop, follow, onToggleFollow, onRulerDown } = timeline;
  const label = (beat: number) => {
    if (loop <= STEPS) return beat + 1;
    if (visible <= STEPS) return `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}`;
    return beat % 4 === 0 ? `Bar ${beat / 4 + 1}` : '';
  };
  return (
    <div className={`laneRuler ${visible < loop ? 'is-zoomed' : ''}`}>
      {/* The empty corner, so nothing else has to move when it appears. */}
      <span>{visible < loop && <FollowKey on={follow} onToggle={onToggleFollow} />}</span>
      <div aria-hidden="true" onPointerDown={onRulerDown}>
        {Array.from({ length: loop / 4 }, (_, beat) => (
          <span key={beat} className={beat % 4 === 0 ? 'is-downbeat' : ''} style={{ left: `${((beat * 4 - from) / visible) * 100}%` }}>
            {label(beat)}
          </span>
        ))}
        {visible < loop && <i style={{ left: `${(from / loop) * 100}%`, width: `${(visible / loop) * 100}%` }} />}
      </div>
    </div>
  );
}

/** Grid lines for a track, set on whatever holds the tracks. */
export function gridStyle({ width, visible, from, snap }: Timeline): CSSProperties {
  return { '--step': `${width / visible}px`, '--grid': snap, '--shift': `${(-from * width) / visible}px` } as CSSProperties;
}

/** Keeps what is playing on screen. Moving the view by hand switches it off. */
export function FollowKey({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="key followKey" aria-pressed={on} aria-label="Follow the music" title={on ? 'The view follows the music' : 'Follow the music'} onClick={onToggle}>
      <LocateFixed size={17} aria-hidden="true" />
    </button>
  );
}

/** The path of a bend, drawn on its note. */
export function BendLine({ bend, length }: { bend: BendPoint[] | undefined; length: number }) {
  if (!bend) return null;
  const all: BendPoint[] = [[0, bend[0][1]], ...bend, [Math.max(length, bend[bend.length - 1][0]), bend[bend.length - 1][1]]];
  return (
    <svg className="bendLine" viewBox={`0 ${-BEND_RANGE - 0.4} ${length} ${BEND_RANGE * 2 + 0.8}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={all.map(([at, by]) => `${at},${-by}`).join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function SnapAndZoom({ timeline, snapOn, onToggleSnap, around }: { timeline: Timeline; snapOn: boolean; onToggleSnap: () => void; around: number }) {
  const { visible, loop, zoomTo } = timeline;
  return (
    <>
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
        <button type="button" className="key" aria-label="Zoom out" disabled={visible >= loop} onClick={() => zoomTo(Math.max(1, loop / visible / 2), around)}>
          <ZoomOut size={17} aria-hidden="true" />
        </button>
        <button type="button" className="key" aria-label="Zoom in" disabled={visible <= CLOSEST} onClick={() => zoomTo((loop / visible) * 2, around)}>
          <ZoomIn size={17} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}

/** How soon this layer, or the piano, starts again, and how fast it runs. */
export function RepeatKey({ span, onChange, onPace }: { span: number; onChange: (span: number) => void; onPace: (factor: 0.5 | 2) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [close] = useState(() => () => setAnchor(null));
  return (
    <>
      <button
        type="button"
        className="key hasText repeatKey"
        aria-haspopup="menu"
        aria-label={`Repeats every ${spanLabel(span)}. Change repeat or speed`}
        title={`Repeats every ${spanLabel(span)}. Speed is here too`}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <Repeat size={15} aria-hidden="true" />
        <span>{spanLabel(span)}</span>
      </button>
      {anchor && (
        <LaneMenu
          name="Repeat and speed"
          anchor={anchor}
          onClose={close}
          items={[
            ...SPANS.map((length) => ({ label: `Every ${spanLabel(length)}`, checked: length === span, onPick: () => onChange(length) })),
            { label: 'Double speed', disabled: !canPace(span, 0.5), onPick: () => onPace(0.5) },
            { label: 'Half speed', disabled: !canPace(span, 2), onPick: () => onPace(2) },
          ]}
        />
      )}
    </>
  );
}

interface NoteBarProps {
  /** Length of the chosen note, or null when none is. */
  length: number | null;
  onStretch: (direction: 1 | -1) => void;
  volumeLabel: string;
  level: number;
  color: string;
  onLevel: (level: number) => void;
  /** Whether it slides in from the note before. */
  glide: boolean;
  onGlide: () => void;
  /** It was bent as it was played. */
  bent: boolean;
  onStraighten: () => void;
  onRemove: () => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}

/** Length, volume and delete for the chosen note, or just the volume of everything when none is chosen. */
export function NoteBar({ length, onStretch, volumeLabel, level, color, onLevel, glide, onGlide, bent, onStraighten, onRemove, onGestureStart, onGestureEnd }: NoteBarProps) {
  return (
    <div className={`noteBar ${bent ? 'is-bent' : ''}`}>
      {length !== null && (
        <div className="noteTools" role="group" aria-label="Note length">
          <button type="button" className="key" aria-label="Shorter" onClick={() => onStretch(-1)} disabled={length <= SHORTEST}>
            <Minus size={15} aria-hidden="true" />
          </button>
          <output>{lengthLabel(length)}</output>
          <button type="button" className="key" aria-label="Longer" onClick={() => onStretch(1)}>
            <Plus size={15} aria-hidden="true" />
          </button>
        </div>
      )}
      <Slider
        label={volumeLabel}
        valueText={`${level}%`}
        value={level}
        min={0}
        max={LEVEL_MAX}
        rest={LEVEL_REST}
        accent={color}
        onChange={onLevel}
        onStart={onGestureStart}
        onEnd={onGestureEnd}
      />
      {length !== null && (
        <button type="button" className="key slideKey" aria-pressed={glide} aria-label="Slide in from the note before" title="Slide in from the note before" onClick={onGlide}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M2 18h5c5 0 5-12 10-12h5" />
          </svg>
        </button>
      )}
      {length !== null && bent && (
        <button type="button" className="key" aria-label="Straighten: remove the bend" title="Remove the bend" aria-pressed onClick={onStraighten}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M2 13c4 0 4-8 8-8s5 14 12 14" />
          </svg>
        </button>
      )}
      {length !== null && (
        <button type="button" className="key" aria-label="Delete note" onClick={onRemove}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
