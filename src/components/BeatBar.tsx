import { Plus } from 'lucide-react';
import { ENERGY_MAX, energyLabel } from '../lib/energy';
import { PageMute } from './PageMute';
import { Slider } from './Slider';
import { FollowKey } from './Timeline';

interface BeatBarProps {
  bars: number;
  currentBar: number;
  onSelectBar: (bar: number) => void;
  /** The bar on screen changes with the music. */
  follow: boolean;
  onToggleFollow: () => void;
  energy: number;
  onEnergy: (energy: number) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  onNew: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

/** What the whole beat needs: a fresh start, which bar you're on, how busy it is, and its mute. */
export function BeatBar({ bars, currentBar, onSelectBar, follow, onToggleFollow, energy, onEnergy, onGestureStart, onGestureEnd, onNew, muted, onToggleMute }: BeatBarProps) {
  return (
    <div className={`beatBar ${bars > 1 ? 'has-bars' : ''}`}>
      <button type="button" className="key hasText newKey" aria-haspopup="dialog" aria-label="New beat" onClick={onNew} title="Start empty or from a style">
        <Plus size={17} aria-hidden="true" />
        <span>
          New<span className="barWord"> beat</span>
        </span>
      </button>
      {bars > 1 && (
        <div className="barGroup">
          <div className="segment barKeys" role="group" aria-label="Bar to edit">
            {Array.from({ length: bars }, (_, bar) => (
              <button type="button" key={bar} aria-pressed={currentBar === bar} aria-label={`Edit bar ${bar + 1}`} onClick={() => onSelectBar(bar)}>
                <span className="barWord">Bar </span>
                {bar + 1}
              </button>
            ))}
          </div>
          <FollowKey on={follow} onToggle={onToggleFollow} />
        </div>
      )}
      <Slider
        label="Energy"
        valueText={energyLabel(energy)}
        value={energy}
        min={-ENERGY_MAX}
        max={ENERGY_MAX}
        rest={0}
        snap={5}
        onChange={onEnergy}
        onStart={onGestureStart}
        onEnd={onGestureEnd}
      />
      <PageMute name="Beat" muted={muted} onToggle={onToggleMute} />
    </div>
  );
}
