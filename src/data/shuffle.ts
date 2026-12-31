import { STEPS, getInstrument, type Instrument, type InstrumentKind } from './instruments';

function pickMany(pool: number[], count: number): number[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.max(0, count));
}

function maybe(probability: number): boolean {
  return Math.random() < probability;
}

function between(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/** Newer sounds play the part of an older one that does the same job. */
const PART: Partial<Record<InstrumentKind, InstrumentKind>> = {
  kickTechno: 'kick', kickDeep: 'kick', kickPunch: 'kickBoom', snare: 'clap', clapBig: 'clap', snap: 'clap', hatTight: 'hat', ride: 'ohat',
  tamb: 'shaker', bongo: 'conga', djembe: 'conga', cowbell: 'conga', tom: 'rim', crash: 'riser', vinyl: 'rain',
  sub: 'bass', organbass: 'bass', reese: 'bass', pluckbass: 'bass', funkbass: 'bass', growl: 'acid', bass808: 'kickBoom',
  epiano: 'organ', housepiano: 'stab', dustykeys: 'organ', pluck: 'kalimba', marimba: 'kalimba', steel: 'kalimba', musicbox: 'bells', harp: 'bells', nylon: 'guitar',
  supersaw: 'piano', whistle: 'piano', retrolead: 'piano', brass: 'stab', flute: 'piano', vox: 'guitar', choir: 'pad', strings: 'pad', dreampad: 'pad', warmpad: 'pad', shimmer: 'breath',
  kickClub: 'kick', kickDusty: 'kickBoom', snareRound: 'clap', snareBrush: 'clap', clapTight: 'clap', hatSizzle: 'ohat', hatPedal: 'hat', splash: 'riser',
  tomHigh: 'rim', shekere: 'shaker', guiro: 'shaker', agogo: 'conga', triangleBell: 'ohat', timbale: 'conga', woodblock: 'rim', talkdrum: 'conga',
  udu: 'conga', roundbass: 'bass', wobblebass: 'bass', rubberbass: 'bass', pickbass: 'bass', squarebass: 'bass', clav: 'stab', toypiano: 'bells',
  harpsi: 'guitar', vibes: 'bells', glock: 'bells', koto: 'guitar', sitar: 'guitar', uke: 'guitar', tubular: 'bells', trumpet: 'piano',
  sax: 'piano', soarlead: 'piano', chip: 'piano', hum: 'piano', voxchop: 'guitar', glasspad: 'pad', tapepad: 'pad', fifthspad: 'pad',
  ocean: 'rain', fall: 'riser', impact: 'riser',
};
export const partOf = (kind: InstrumentKind): InstrumentKind => PART[kind] ?? kind;

function stepsFor(kind: InstrumentKind): number[] {
  switch (partOf(kind)) {
    case 'kickBoom': {
      const shapes = [[0, 6, 10], [0, 7, 10], [0, 3, 10], [0, 10, 14], [0, 7, 8, 14]];
      return shapes[Math.floor(Math.random() * shapes.length)];
    }
    case 'snareTrap':
      return maybe(0.7) ? [8] : [8, 15];
    case 'conga': {
      const shapes = [[3, 6, 11, 14], [2, 5, 7, 10, 13], [0, 6, 9, 14], [3, 7, 10, 15]];
      return shapes[Math.floor(Math.random() * shapes.length)];
    }
    case 'clave': {
      const shapes = [[0, 3, 6, 10, 12], [2, 4, 8, 11, 14], [0, 3, 7, 10, 12]];
      return shapes[Math.floor(Math.random() * shapes.length)];
    }
    case 'logdrum':
      return pickMany([2, 3, 6, 7, 10, 11, 14, 15], between(3, 5));
    case 'riser':
      return [0];
    case 'kick': {
      const roll = Math.random();
      if (roll < 0.62) return [0, 4, 8, 12];
      if (roll < 0.86) return [0, 4, 8, 12, 14];
      return [0, 4, 7, 8, 12];
    }
    case 'clap':
      return maybe(0.82) ? [4, 12] : [4, 12, 15];
    case 'hat': {
      const offbeats = [2, 6, 10, 14];
      const ghosts = pickMany([1, 3, 5, 7, 9, 11, 13, 15], between(1, 4));
      return [...offbeats, ...ghosts];
    }
    case 'ohat':
      return pickMany([2, 6, 10, 14], between(2, 3));
    case 'acid': {
      const pool = [0, 2, 3, 6, 8, 10, 11, 14];
      const rest = pickMany(pool.filter((step) => step !== 0), between(2, 5));
      return [0, ...rest];
    }
    case 'organ': {
      const shapes = [
        [0, 8],
        [2, 6, 10, 14],
        [2, 10],
        [0, 4, 8, 12],
        [3, 11],
      ];
      return shapes[Math.floor(Math.random() * shapes.length)];
    }
    case 'stab': {
      if (maybe(0.5)) return pickMany([0, 4, 8, 12], between(1, 2));
      return pickMany([2, 6, 10, 14], between(1, 2));
    }
    case 'kalimba':
    case 'guitar':
      return pickMany([1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15], between(2, 4));
    case 'bells':
    case 'piano':
      return maybe(0.8)
        ? pickMany([0, 2, 4, 6, 8, 10, 12, 14, 3, 7, 11, 15], maybe(0.5) ? between(2, 3) : between(3, 5))
        : [0];
    case 'pad':
      return maybe(0.6) ? pickMany([0, 8], between(1, 2)) : pickMany([0, 4, 8, 12], between(1, 2));
    case 'breath':
      return maybe(0.72) ? [0, 8] : pickMany([0, 4, 8, 12], 2);
    case 'drone':
      return maybe(0.7) ? [0] : [0, 8];
    case 'bass': {
      const pool = [0, 2, 4, 6, 8, 10, 11, 14];
      return [0, ...pickMany(pool.filter((step) => step !== 0), between(1, 4))];
    }
    case 'rain': {
      const pool = [0, 2, 4, 6, 8, 10, 12, 14];
      return maybe(0.35) ? [0, 8] : pickMany(pool, between(2, 4));
    }
    case 'shaker': {
      const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
      return pickMany(pool, between(4, 9));
    }
    case 'rim':
      return pickMany([1, 3, 5, 7, 9, 11, 13, 15, 6, 10, 14], between(2, 4));
    default:
      return [];
  }
}

/** A structured, instrument-aware random groove — enough shape to stay musical, enough chance to surprise. */
function generateBar(kinds: InstrumentKind[]): number[][] {
  const rows = kinds.map((kind) => [...new Set(stepsFor(kind))].sort((a, b) => a - b));

  // Make sure a shuffle never lands on a thin, empty loop.
  const total = rows.reduce((sum, row) => sum + row.length, 0);
  if (total < 12) {
    const anchors = [0, 4, 8, 12];
    for (let row = 0; row < rows.length && rows.reduce((sum, steps) => sum + steps.length, 0) < 15; row++) {
      for (const step of anchors) {
        if (!rows[row].includes(step)) rows[row].push(step);
      }
      rows[row] = [...new Set(rows[row])].sort((a, b) => a - b);
    }
  }
  return rows;
}

/** Same groove with a few rows re-rolled, so longer loops develop instead of repeating or rambling. */
function varyBar(bar: number[][], kinds: InstrumentKind[]): number[][] {
  const changed = new Set(pickMany(kinds.map((_, row) => row), 3));
  return bar.map((steps, row) =>
    changed.has(row) ? [...new Set(stepsFor(kinds[row]))].sort((a, b) => a - b) : steps,
  );
}

export function generateShuffleSteps(kinds: InstrumentKind[], bars = 1): number[][] {
  const first = generateBar(kinds);
  const parts = Array.from({ length: bars }, (_, bar) => (bar % 2 === 0 ? first : varyBar(first, kinds)));
  return kinds.map((_, row) => parts.flatMap((part, bar) => part[row].map((step) => step + bar * STEPS)));
}

/** Convenience wrapper for callers that hold Instrument objects. */
export function generateShuffleStepsFor(instruments: Instrument[]): number[][] {
  return generateShuffleSteps(instruments.map((instrument) => instrument.id));
}

/** Re-exported for callers that only have a kind. */
export function resolveInstrument(kind: InstrumentKind): Instrument {
  return getInstrument(kind);
}
