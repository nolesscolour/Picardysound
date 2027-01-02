/** How fast a row runs against the beat. Halves and doubles only, so nothing ever drifts out of time. */
export const SPEEDS = [0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];

export const SPEED_LABELS: Record<Speed, string> = { 0.5: 'Half', 1: 'Normal', 2: 'Double' };
/** Short enough for a row's name. */
export const SPEED_MARKS: Record<Speed, string> = { 0.5: '½×', 1: '', 2: '2×' };

export const coerceSpeed = (value: unknown): Speed => SPEEDS.find((speed) => speed === value) ?? 1;

/** A tile to play, and how far through the step it falls, 0 to 1. */
export interface CellHit {
  cell: number;
  at: number;
}

/** Tiles a row reaches during one step of the beat. `step` counts on without wrapping, because a slow row needs two rounds to finish. */
export function cellsAt(step: number, speed: Speed, loop: number): CellHit[] {
  if (speed === 1) return [{ cell: step % loop, at: 0 }];
  if (speed === 2) return [{ cell: (step * 2) % loop, at: 0 }, { cell: (step * 2 + 1) % loop, at: 0.5 }];
  return step % 2 === 0 ? [{ cell: (step / 2) % loop, at: 0 }] : [];
}

/** The tile a row is on, for lighting it. */
export const cellUnder = (step: number, speed: Speed, loop: number): number => Math.floor(step * speed) % loop;

/** Steps until everything has come round to where it began. */
export function periodOf({ tiles, rowSpeed }: { tiles: boolean[][]; rowSpeed: Speed[] }): number {
  return tiles[0].length * (tiles.some((cells, row) => rowSpeed[row] === 0.5 && cells.some(Boolean)) ? 2 : 1);
}
