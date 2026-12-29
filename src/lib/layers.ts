import type { PatternSnapshot } from './state';

/** `live` is what the room hears. `cue` is the draft in the headphones, or null when cue is off. */
export interface PlaybackLayers {
  live: PatternSnapshot;
  cue: PatternSnapshot | null;
  /** When set, the headphones hear only this row. */
  soloRow: number | null;
}

/** Offset to play for a cell, or null when the cell is silent. */
export function cellOffset(pattern: PatternSnapshot, row: number, step: number, ignoreMute = false): number | null {
  if (!pattern.tiles[row][step]) return null;
  if (pattern.rowMuted[row] && !ignoreMute) return null;
  return pattern.rowPitch[row] + (pattern.cellPitch[row][step] ?? 0);
}

/** Soloing a muted row still plays it, so you can check it before bringing it in. */
export function cueCellOffset(layers: PlaybackLayers, row: number, step: number): number | null {
  if (!layers.cue) return null;
  if (layers.soloRow !== null && layers.soloRow !== row) return null;
  return cellOffset(layers.cue, row, step, layers.soloRow === row);
}

export function hasSound(pattern: PatternSnapshot): boolean {
  return pattern.tiles.some((cells, row) => !pattern.rowMuted[row] && cells.some(Boolean));
}

export function layersHaveSound(layers: PlaybackLayers): boolean {
  if (hasSound(layers.live)) return true;
  if (!layers.cue) return false;
  if (layers.soloRow !== null) return layers.cue.tiles[layers.soloRow].some(Boolean);
  return hasSound(layers.cue);
}
