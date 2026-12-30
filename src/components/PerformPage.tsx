import type { HoldFx } from '../audio/roomFx';
import type { PerformApi } from '../hooks/usePerform';
import { ROLL_SIZES } from '../lib/roll';
import { Knob } from './Controls';
import { HoldKey } from './HoldKey';

const FX: { id: HoldFx; label: string }[] = [
  { id: 'echo', label: 'Echo' },
  { id: 'space', label: 'Space' },
  { id: 'thin', label: 'No bass' },
  { id: 'grit', label: 'Grit' },
];

export function PerformPage({ perform, isPlaying }: { perform: PerformApi; isPlaying: boolean }) {
  const { filter } = perform;
  const filterText = filter === 0 ? 'Flat' : filter < 0 ? `Dark ${-filter}` : `Bright ${filter}`;
  return (
    <div className="page page-perform">
      <section className="mod" aria-label="Loop a zone">
        <div className="modHead">
          <span className="modLabel">{isPlaying ? (perform.latch ? 'Loop' : 'Hold to loop') : 'Press play to loop'}</span>
        </div>
        <div className="holdRow">
          {ROLL_SIZES.map(({ size, label }) => (
            <HoldKey
              key={size}
              on={perform.rollSize === size}
              latch={perform.latch}
              disabled={!isPlaying}
              onChange={(on) => {
                if (on) perform.setRoll(size);
                else if (perform.rollRef.current?.size === size) perform.setRoll(null);
              }}
            >
              {label}
            </HoldKey>
          ))}
        </div>
      </section>

      <section className="mod" aria-label="Effects">
        <div className="modHead">
          <span className="modLabel">{perform.latch ? 'Effects' : 'Hold for effects'}</span>
          <div className="modActions">
            <button type="button" className="miniKey" aria-pressed={perform.latch} onClick={perform.toggleLatch}>
              Keep on
            </button>
            <button type="button" className="miniKey" disabled={!perform.isActive} onClick={perform.clear}>
              Clear
            </button>
          </div>
        </div>
        <div className="holdRow">
          {FX.map(({ id, label }) => (
            <HoldKey key={id} on={perform.fx[id]} latch={perform.latch} onChange={(on) => perform.holdFx(id, on)}>
              {label}
            </HoldKey>
          ))}
        </div>
      </section>

      <section className="mod mod-filter" aria-label="Filter">
        <div className="modHead">
          <span className="modLabel">Filter</span>
        </div>
        <div className="modBody">
          <Knob
            label="Filter, dark to bright"
            value={filter}
            min={-100}
            max={100}
            bipolar
            onChange={(value) => perform.setFilter(Math.abs(value) < 5 ? 0 : value)}
            valueText={filterText}
          />
          <div className="readout">
            <span className="tuneName">{filterText}</span>
            <button type="button" className="miniKey" disabled={filter === 0} onClick={() => perform.setFilter(0)}>
              Reset
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
