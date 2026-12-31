/** Beats left before a recording starts, big enough to read from an instrument's length away. */
export function CountIn({ left, label }: { left: number; label: string }) {
  return (
    <div className="countIn" role="status" aria-label={`${label} in ${left}`}>
      <strong key={left}>{left}</strong>
      <span>{label}</span>
    </div>
  );
}
