import { Plus } from 'lucide-react';
import { PageMute } from './PageMute';

interface BeatBarProps {
  bars: number;
  currentBar: number;
  onSelectBar: (bar: number) => void;
  onNew: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

/** What the whole beat needs: a fresh start, which bar you're on, and its mute. */
export function BeatBar({ bars, currentBar, onSelectBar, onNew, muted, onToggleMute }: BeatBarProps) {
  return (
    <div className="beatBar">
      <button type="button" className="key hasText" aria-haspopup="dialog" onClick={onNew} title="Start empty or from a style">
        <Plus size={17} aria-hidden="true" />
        New beat
      </button>
      {bars > 1 && (
        <div className="segment barKeys" role="group" aria-label="Bar to edit">
          {Array.from({ length: bars }, (_, bar) => (
            <button type="button" key={bar} aria-pressed={currentBar === bar} aria-label={`Edit bar ${bar + 1}`} onClick={() => onSelectBar(bar)}>
              <span className="barWord">Bar </span>
              {bar + 1}
            </button>
          ))}
        </div>
      )}
      <PageMute name="Beat" muted={muted} onToggle={onToggleMute} />
    </div>
  );
}
