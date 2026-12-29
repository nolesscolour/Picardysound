import { BAR_CHOICES } from '../lib/state';

interface BarNavProps {
  bars: number;
  /** Bar on screen, from 0. */
  current: number;
  /** Bar playing now, or -1. */
  playing: number;
  onSelect: (bar: number) => void;
  onLength: (bars: number) => void;
}

export function BarNav({ bars, current, playing, onSelect, onLength }: BarNavProps) {
  return (
    <div className="barNav">
      {bars > 1 && (
        <div className="barTabs" role="group" aria-label="Bar to edit">
          {Array.from({ length: bars }, (_, bar) => (
            <button
              type="button"
              key={bar}
              className={`barTab ${playing === bar ? 'is-now' : ''}`}
              aria-pressed={current === bar}
              aria-label={`Edit bar ${bar + 1}`}
              onClick={() => onSelect(bar)}
            >
              {bar + 1}
            </button>
          ))}
        </div>
      )}
      <select
        className="barLength"
        aria-label="Loop length"
        value={bars}
        onChange={(event) => onLength(Number(event.target.value))}
      >
        {BAR_CHOICES.map((count) => (
          <option key={count} value={count}>
            {count === 1 ? '1 bar' : `${count} bars`}
          </option>
        ))}
      </select>
    </div>
  );
}
