import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Minus, Plus } from 'lucide-react';

interface SliderProps {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  /** Where the fill starts, and where a double press returns to. */
  rest?: number;
  /** A drag this close to rest lands on it, and arrow keys move this far. */
  snap?: number;
  /** Colour of the level. Only sounds have one. */
  accent?: string;
  onChange: (value: number) => void;
  /** Adds − and + keys for exact moves. */
  onNudge?: (direction: 1 | -1) => void;
  onStart?: () => void;
  onEnd?: () => void;
}

/**
 * The whole bar is the handle. Pressing it changes nothing; the value moves with the drag,
 * so a press in the wrong place can't throw a setting. A hidden range input covers keyboards.
 */
export function Slider({ label, valueText, value, min, max, rest = min, snap = 1, accent, onChange, onNudge, onStart, onEnd }: SliderProps) {
  const dragRef = useRef<{ id: number; x: number; from: number; moved: boolean; last: number } | null>(null);
  // The panel can close mid-drag. The edit still has to be let go of.
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(
    () => () => {
      if (dragRef.current?.moved) endRef.current?.();
    },
    [],
  );
  const at = (n: number) => (n - min) / (max - min);
  const low = Math.min(at(rest), at(value));
  const high = Math.max(at(rest), at(value));

  const handleDown = (event: ReactPointerEvent<HTMLLabelElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id: event.pointerId, x: event.clientX, from: value, moved: false, last: value };
  };
  const handleMove = (event: ReactPointerEvent<HTMLLabelElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(dx) < 4) return;
      drag.moved = true;
      drag.x = event.clientX;
      onStart?.();
      return;
    }
    const width = event.currentTarget.clientWidth;
    const raw = Math.max(min, Math.min(max, Math.round(drag.from + (dx / width) * (max - min))));
    const next = Math.abs(raw - rest) < snap ? rest : raw;
    if (next === drag.last) return;
    drag.last = next;
    onChange(next);
  };
  const handleUp = (event: ReactPointerEvent<HTMLLabelElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) onEnd?.();
  };

  const bar = (
    <label
      className={`slider ${value === rest ? 'is-rest' : ''}`}
      style={{ '--low': low, '--span': high - low, '--at': at(value), '--accent': accent } as CSSProperties}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onDoubleClick={() => value !== rest && onChange(rest)}
    >
      <i className="sliderFill" aria-hidden="true" />
      <i className="sliderGrip" aria-hidden="true" />
      <span className="sliderLabel">{label}</span>
      <span className="sliderValue">{valueText}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={snap}
        value={value}
        aria-valuetext={valueText}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
  if (!onNudge) return bar;
  return (
    <div className="sliderRow">
      <button type="button" className="key" onClick={() => onNudge(-1)} disabled={value <= min} aria-label={`${label} down`}>
        <Minus size={15} aria-hidden="true" />
      </button>
      {bar}
      <button type="button" className="key" onClick={() => onNudge(1)} disabled={value >= max} aria-label={`${label} up`}>
        <Plus size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
