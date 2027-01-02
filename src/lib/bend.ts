import { clamp } from '../audio/theory';
import { toFine } from './fine';

/** Steps from the start of the note, and how far it is bent there, in semitones. It moves in a straight line between points. */
export type BendPoint = [at: number, by: number];

/** As far as the strip reaches, either way. */
export const BEND_RANGE = 2;
/** The finest bend that is kept: about six hundredths of a semitone. */
export const BEND_UNIT = 1 / 16;
/** Most points one note keeps. */
export const BEND_MAX = 24;
/** Nobody hears a bend this far off. */
const CLOSE = 0.08;
/** A jump this short, in steps, is as good as sudden. */
const SUDDEN = 1 / 16;

const toUnit = (by: number) => Math.round(clamp(by, -BEND_RANGE, BEND_RANGE) / BEND_UNIT) * BEND_UNIT + 0;

export function bendAt(bend: readonly BendPoint[], at: number): number {
  const next = bend.findIndex((point) => point[0] >= at);
  if (next === -1) return bend.at(-1)?.[1] ?? 0;
  if (next === 0) return bend[0][1];
  const [from, to] = [bend[next - 1], bend[next]];
  return to[0] === from[0] ? to[1] : from[1] + ((at - from[0]) / (to[0] - from[0])) * (to[1] - from[1]);
}

/** Add a movement of the strip to what it has done so far. It only speaks when it moves, so after `still` steps of silence it was being held. */
export function pushBend(trace: BendPoint[], at: number, by: number, still = 1): void {
  const last = trace.at(-1);
  if (last && at <= last[0]) {
    last[1] = by;
    return;
  }
  if (last && at - last[0] > still) trace.push([at - SUDDEN, last[1]]);
  trace.push([at, by]);
}

/** Drop every point a straight line would pass close to anyway. */
function simplify(points: BendPoint[], close: number): BendPoint[] {
  if (points.length < 3) return points;
  const [first, last] = [points[0], points[points.length - 1]];
  let worst = 0;
  let split = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const off = Math.abs(points[i][1] - bendAt([first, last], points[i][0]));
    if (off > worst) [worst, split] = [off, i];
  }
  if (worst <= close) return [first, last];
  return [...simplify(points.slice(0, split + 1), close), ...simplify(points.slice(split), close).slice(1)];
}

function tidy(points: BendPoint[]): BendPoint[] | undefined {
  let close = CLOSE;
  let kept = simplify(points, close);
  while (kept.length > BEND_MAX) kept = simplify(points, (close *= 1.6));
  const out: BendPoint[] = [];
  for (const [at, by] of kept) {
    const point: BendPoint = [toFine(at), toUnit(by)];
    if (out.length > 0 && point[0] <= out[out.length - 1][0]) out[out.length - 1][1] = point[1];
    else out.push(point);
  }
  // A straight note needs no points, and a steady one needs only the first.
  if (out.every(([, by]) => by === 0)) return undefined;
  return out.every(([, by]) => by === out[0][1]) ? [out[0]] : out;
}

/** The part of the strip's movements that falls inside a note, or nothing when it never moved. */
export function bendFrom(trace: readonly BendPoint[], start: number, length: number): BendPoint[] | undefined {
  if (trace.length === 0) return undefined;
  // Before its first movement the strip was at rest.
  const whole: BendPoint[] = [[Math.min(trace[0][0], start) - 1, 0], ...(trace[0][0] > start ? [[trace[0][0] - SUDDEN, 0] as BendPoint] : []), ...trace];
  const end = start + length;
  return tidy([
    [0, bendAt(whole, start)],
    ...whole.filter(([at]) => at > start && at < end).map(([at, by]): BendPoint => [at - start, by]),
    [length, bendAt(whole, end)],
  ]);
}

/** Two halves of a bend, for a note that runs over the end of the loop. */
export function splitBend(bend: BendPoint[] | undefined, at: number): [BendPoint[] | undefined, BendPoint[] | undefined] {
  if (!bend) return [undefined, undefined];
  const middle = bendAt(bend, at);
  return [
    tidy([...bend.filter((point) => point[0] < at), [at, middle]]),
    tidy([[0, middle], ...bend.filter((point) => point[0] > at).map((point): BendPoint => [point[0] - at, point[1]])]),
  ];
}

export const scaleBend = (bend: BendPoint[] | undefined, factor: number): BendPoint[] | undefined => bend && tidy(bend.map(([at, by]) => [at * factor, by]));

export const bendKey = (bend: BendPoint[] | undefined): string => (bend ? `b${bend.map((point) => point.join('/')).join('.')}` : '');

/** Saved points, checked. Anything that isn't a clean climb through time is dropped. */
export function coerceBend(raw: unknown): BendPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const points: BendPoint[] = [];
  for (const item of raw.slice(0, BEND_MAX)) {
    if (!Array.isArray(item) || !Number.isFinite(item[0]) || !Number.isFinite(item[1]) || item[0] < 0) continue;
    const at = toFine(item[0]);
    if (at > (points.at(-1)?.[0] ?? -1)) points.push([at, toUnit(item[1])]);
  }
  return points.some(([, by]) => by !== 0) ? points : undefined;
}
