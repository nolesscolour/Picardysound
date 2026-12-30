import { memo } from 'react';
import { ROWS, STEPS, getInstrument } from '../data/instruments';
import { barsIn, stepsIn, type PatternSnapshot } from '../lib/state';
import { Lettering } from './Lettering';

const LoopMap = memo(function LoopMap({ pattern }: { pattern: PatternSnapshot }) {
  const steps = stepsIn(pattern);
  return (
    <svg className="loopMap" viewBox={`0 0 ${steps} ${ROWS}`} preserveAspectRatio="none" aria-hidden="true">
      {pattern.tiles.map((cells, row) =>
        cells.map((on, step) =>
          on ? (
            <rect
              key={`${row}-${step}`}
              x={step + 0.08}
              y={row + 0.14}
              width={0.84}
              height={0.72}
              fill={getInstrument(pattern.rowInstruments[row]).color}
              opacity={pattern.rowMuted[row] ? 0.25 : 1}
            />
          ) : null,
        ),
      )}
    </svg>
  );
});

function Playhead({ steps, playhead }: { steps: number; playhead: number }) {
  if (playhead < 0) return null;
  return <span className="loopHead" style={{ left: `${((playhead % steps) / steps) * 100}%`, width: `${100 / steps}%` }} />;
}

interface LoopScreenProps {
  /** The loop being edited. */
  pattern: PatternSnapshot;
  /** What the room hears while cue is on, otherwise null. */
  live: PatternSnapshot | null;
  /** Steps since the loop started, or -1. */
  playhead: number;
  livePlayhead: number;
  currentBar: number;
  muted: boolean;
  onSelectBar: (bar: number) => void;
}

/** The whole loop at a glance. Each bar is a button; with cue on, the room gets its own line. */
export function LoopScreen({ pattern, live, playhead, livePlayhead, currentBar, muted, onSelectBar }: LoopScreenProps) {
  const steps = stepsIn(pattern);
  const bars = barsIn(pattern);
  const local = playhead < 0 ? 0 : playhead % steps;
  const position = `${Math.floor(local / STEPS) + 1}.${String((local % STEPS) + 1).padStart(2, '0')}`;
  return (
    <section className={`screen ${live ? 'has-live' : ''}`} aria-label="Loop overview">
      <div className="lanes">
        {live && (
          <div className="lane is-live">
            <span className="laneName">Room</span>
            <div className="laneBody">
              <LoopMap pattern={live} />
              <Playhead steps={stepsIn(live)} playhead={livePlayhead} />
            </div>
          </div>
        )}
        <div className="lane">
          <span className="laneName">{live ? 'You' : 'Loop'}</span>
          <div className="laneBody">
            <LoopMap pattern={pattern} />
            <Playhead steps={steps} playhead={playhead} />
            <div className="laneBars" role="group" aria-label="Bar to edit">
              {Array.from({ length: bars }, (_, bar) => (
                <button
                  type="button"
                  key={bar}
                  aria-pressed={bars > 1 ? currentBar === bar : undefined}
                  aria-label={`Edit bar ${bar + 1}`}
                  disabled={bars === 1}
                  onClick={() => onSelectBar(bar)}
                >
                  {bars > 1 && <span>{bar + 1}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="screenReadouts" aria-hidden="true">
        <span className="screenReadout">
          <Lettering text={String((live ?? pattern).bpm)} />
          <small>BPM</small>
        </span>
        <span className="screenReadout">
          <Lettering text={position} />
          <small className={muted ? 'is-warning' : ''}>{muted ? 'Room muted' : 'Bar'}</small>
        </span>
      </div>
    </section>
  );
}
