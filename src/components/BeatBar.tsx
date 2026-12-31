import { AudioLines } from 'lucide-react';
import { PageMute } from './PageMute';

interface BeatBarProps {
  bars: number;
  currentBar: number;
  onSelectBar: (bar: number) => void;
  onStyles: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

/** What the whole beat needs: a style to start from, which bar you're on, and its mute. */
export function BeatBar({ bars, currentBar, onSelectBar, onStyles, muted, onToggleMute }: BeatBarProps) {
  return (
    <div className="beatBar">
      <button type="button" className="key hasText" aria-haspopup="dialog" onClick={onStyles} title="Start from a style of music">
        <AudioLines size={17} aria-hidden="true" />
        Styles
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
