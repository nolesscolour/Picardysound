import { ChevronUp } from 'lucide-react';
import { memo, useSyncExternalStore, type CSSProperties } from 'react';
import { ROWS, getInstrument } from '../data/instruments';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import { spanOf } from '../lib/lanes';
import type { HeadStore } from '../lib/heads';
import { PIANO_RANGE } from '../lib/piano';

const copies = (item: { span?: number }, steps: number) => Array.from({ length: steps / spanOf(item, steps) }, (_, i) => i * spanOf(item, steps));

const LoopMap = memo(function LoopMap({ pattern }: { pattern: PatternSnapshot }) {
  const steps = stepsIn(pattern);
  return (
    <svg className="loopMap" viewBox={`0 0 ${steps} ${ROWS}`} preserveAspectRatio="none" aria-hidden="true">
      {pattern.lanes.map((lane, index) =>
        copies(lane, steps).flatMap((at) => lane.notes.map((note) => (
          <rect
            key={`${index}-${at}-${note.start}`}
            x={at + note.start + 0.1}
            y={(index / pattern.lanes.length) * ROWS + 0.1}
            width={note.length - 0.2}
            height={ROWS / pattern.lanes.length - 0.2}
            fill={getInstrument(lane.kind).color}
            opacity={lane.muted || pattern.lanesMuted ? 0.08 : 0.26}
          />
        ))),
      )}
      {copies(pattern.piano, steps).flatMap((at) => pattern.piano.notes.map((note) => (
        <rect
          key={`${at}-${note.offset}-${note.start}`}
          x={at + note.start + 0.08}
          y={((PIANO_RANGE - note.offset) / (PIANO_RANGE * 2)) * (ROWS - 0.4)}
          width={Math.max(0.2, note.length - 0.16)}
          height={0.4}
          fill={getInstrument(pattern.piano.kind).color}
          opacity={pattern.piano.muted ? 0.15 : 0.7}
        />
      )))}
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
              opacity={pattern.rowMuted[row] || pattern.beatMuted ? 0.25 : 1}
            />
          ) : null,
        ),
      )}
    </svg>
  );
});

/** These two are the only parts of the app that redraw on every step. */
function Playhead({ heads, live, steps }: { heads: HeadStore; live: boolean; steps: number }) {
  const head = useSyncExternalStore(heads.subscribe, () => (live ? heads.get().live : heads.get().playhead));
  if (head < 0) return null;
  return <span className="loopHead" style={{ transform: `translateX(${((head % steps) / steps) * 100}%)`, '--steps': steps } as CSSProperties} />;
}

function Position({ heads, live, steps }: { heads: HeadStore; live: boolean; steps: number }) {
  const beat = useSyncExternalStore(heads.subscribe, () => {
    const head = live ? heads.get().live : heads.get().playhead;
    return Math.floor((head < 0 ? 0 : head % steps) / 4);
  });
  return (
    <span className="screenReadout">
      {Math.floor(beat / 4) + 1}.{(beat % 4) + 1}
      <small>Bar</small>
    </span>
  );
}

interface LoopScreenProps {
  /** The loop being edited. */
  pattern: PatternSnapshot;
  /** What the room hears while cue is on, otherwise null. */
  live: PatternSnapshot | null;
  heads: HeadStore;
  muted: boolean;
  /** Master is letting only part of the loop through. */
  soloing: boolean;
  /** Master is open. */
  open: boolean;
  onToggle: () => void;
}

/** The whole loop at a glance, held layers behind the tiles. Press it for Master. With cue on, the room gets its own line. */
export const LoopScreen = memo(function LoopScreen({ pattern, live, heads, muted, soloing, open, onToggle }: LoopScreenProps) {
  const steps = stepsIn(pattern);
  return (
    <button type="button" className="screen" aria-expanded={open} aria-label="Master: everything in the loop" title="Open Master" onClick={onToggle}>
      <div className="screenLines">
        {live && (
          <div className="screenLine">
            <span>Room</span>
            <div className="screenBody">
              <LoopMap pattern={live} />
              <Playhead heads={heads} live steps={stepsIn(live)} />
            </div>
          </div>
        )}
        <div className="screenLine">
          {live && <span>You</span>}
          <div className="screenBody">
            <LoopMap pattern={pattern} />
            <Playhead heads={heads} live={!live} steps={steps} />
          </div>
        </div>
      </div>
      <div className="screenReadouts" aria-hidden="true">
        {muted ? (
          <span className="screenReadout is-warning">
            Muted
            <small>Room</small>
          </span>
        ) : soloing ? (
          <span className="screenReadout">
            Solo
            <small>Master</small>
          </span>
        ) : (
          <span className="screenReadout">
            {(live ?? pattern).bpm}
            <small>BPM</small>
          </span>
        )}
        <Position heads={heads} live={!live} steps={steps} />
      </div>
      <span className="screenOpen" aria-hidden="true">
        <span>Master</span>
        <ChevronUp size={16} />
      </span>
    </button>
  );
});
