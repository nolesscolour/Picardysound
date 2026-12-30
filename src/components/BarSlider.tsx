import type { CSSProperties } from 'react';

interface BarSliderProps {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Where the fill starts, for controls with a middle rest point. */
  origin?: number;
  onChange: (value: number) => void;
}

/** Label, level and value in one bar. The whole bar is the drag target. */
export function BarSlider({ label, valueText, value, min, max, step = 1, origin = min, onChange }: BarSliderProps) {
  const at = (n: number) => ((n - min) / (max - min)) * 100;
  const from = Math.min(at(origin), at(value));
  const to = Math.max(at(origin), at(value));
  return (
    <label
      className="barSlider"
      style={{ '--from': `${from}%`, '--to': `${to}%`, '--at': `${at(value)}%` } as CSSProperties}
    >
      <span className="barSliderLabel">{label}</span>
      <span className="barSliderValue">{valueText}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={valueText}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
