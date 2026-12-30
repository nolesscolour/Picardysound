import type { CSSProperties } from 'react';
import { getInstrument } from '../data/instruments';
import type { PatternSnapshot } from '../lib/state';

interface PadsPageProps {
  pattern: PatternSnapshot;
  /** Position inside this loop, or -1. */
  playhead: number;
  recording: boolean;
  onHit: (row: number) => void;
  onRecord: () => void;
}

/** One pad per row. Hits while recording land on the nearest step. */
export function PadsPage({ pattern, playhead, recording, onHit, onRecord }: PadsPageProps) {
  return (
    <div className="page page-pads">
      <section className="mod" aria-label="Pads">
        <div className="modHead">
          <span className="modLabel">
            {recording ? 'Recording. Hits snap to the nearest step.' : 'Play with your fingers, or keys 1 to 0'}
          </span>
          <button type="button" className="miniKey recordKey" aria-pressed={recording} onClick={onRecord}>
            <i aria-hidden="true" />
            {recording ? 'Stop' : 'Record'}
          </button>
        </div>
        <div className="pads">
          {pattern.rowInstruments.map((kind, row) => {
            const inst = getInstrument(kind);
            const sounding = playhead >= 0 && pattern.tiles[row][playhead] && !pattern.rowMuted[row];
            return (
              <button
                type="button"
                key={row}
                className={`pad ${sounding ? 'is-now' : ''}`}
                style={{ '--row-color': inst.color } as CSSProperties}
                aria-label={`Play ${inst.name}`}
                onPointerDown={(event) => {
                  if (event.button === 0) onHit(row);
                }}
                onClick={(event) => {
                  if (event.detail === 0) onHit(row);
                }}
                onContextMenu={(event) => event.preventDefault()}
              >
                <span>{inst.name}</span>
                <small aria-hidden="true">{(row + 1) % 10}</small>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
