/** Line lettering drawn on a 4 × 6 grid. Used only for readouts and the wordmark. */
const GLYPHS: Record<string, { d: string; w: number }> = {
  '0': { d: 'M0 0H4V6H0ZM2 2.6V3.4', w: 4 },
  '1': { d: 'M0 0H1.4V6', w: 1.4 },
  '2': { d: 'M0 0H4V3H0V6H4', w: 4 },
  '3': { d: 'M0 0H4V6H0M1.2 3H4', w: 4 },
  '4': { d: 'M0 0V3.8H4M3 1.8V6', w: 4 },
  '5': { d: 'M4 0H0V3H4V6H0', w: 4 },
  '6': { d: 'M4 0H0V6H4V3H0', w: 4 },
  '7': { d: 'M0 0H4L1.6 6', w: 4 },
  '8': { d: 'M0 0H4V6H0ZM0 3H4', w: 4 },
  '9': { d: 'M4 3H0V0H4V6H0', w: 4 },
  A: { d: 'M0 6V1.6L1.6 0H4V6M0 3.7H4', w: 4 },
  B: { d: 'M0 0H3.2V3H0ZM0 3H4V6H0Z', w: 4 },
  C: { d: 'M4 0H1.6L0 1.6V6H4', w: 4 },
  D: { d: 'M0 0H2.4L4 1.6V6H0Z', w: 4 },
  E: { d: 'M4 0H0V6H4M0 3H3', w: 4 },
  F: { d: 'M4 0H0V6M0 3H3', w: 4 },
  G: { d: 'M4 0H1.6L0 1.6V6H4V3.4H2.4', w: 4 },
  I: { d: 'M0 0V6', w: 0 },
  N: { d: 'M0 6V0H2.4L4 1.6V6', w: 4 },
  O: { d: 'M1.6 0H4V6H0V1.6Z', w: 4 },
  P: { d: 'M0 6V0H4V3.7H0', w: 4 },
  R: { d: 'M0 6V0H4V3.4H0M1.8 3.4L4 6', w: 4 },
  S: { d: 'M4 0H1.6L0 1.6V3H4V6H0', w: 4 },
  U: { d: 'M0 0V6H4V0', w: 4 },
  Y: { d: 'M0 0V3H4M4 0V6H0.8', w: 4 },
  '#': { d: 'M1 1V5M3 1V5M0 2.1H4M0 3.9H4', w: 4 },
  '-': { d: 'M0 3H2.6', w: 2.6 },
  '+': { d: 'M1.5 1.5V4.5M0 3H3', w: 3 },
  '.': { d: 'M0 5.8V6', w: 0 },
  ' ': { d: '', w: 1.6 },
};

const GAP = 1.7;
const PAD = 0.5;

interface LetteringProps {
  text: string;
  className?: string;
  /** Spoken text. Leave out when a nearby label already says it. */
  label?: string;
}

export function Lettering({ text, className = '', label }: LetteringProps) {
  let x = 0;
  const parts = [...text.toUpperCase()].flatMap((char, index) => {
    const glyph = GLYPHS[char];
    if (!glyph) return [];
    const at = x;
    x += glyph.w + GAP;
    return [<path key={index} d={glyph.d} transform={`translate(${at} 0)`} />];
  });
  const width = Math.max(1, x - GAP);
  return (
    <svg
      className={`lettering ${className}`}
      viewBox={`${-PAD} ${-PAD} ${width + PAD * 2} ${6 + PAD * 2}`}
      style={{ aspectRatio: `${width + PAD * 2} / ${6 + PAD * 2}` }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {parts}
    </svg>
  );
}

/** Splits "1.4 kHz" or "C#4" into the drawn part and a small unit. */
export function NoteReadout({ note, className = '' }: { note: string; className?: string }) {
  const [value, unit] = note.split(' ');
  return (
    <span className={`noteReadout ${className}`}>
      <Lettering text={value} label={note} />
      {unit && <small aria-hidden="true">{unit}</small>}
    </span>
  );
}
