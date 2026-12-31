import { HOLD_FX, MOVES, type HoldFx } from '../audio/roomFx';
import { clamp } from '../audio/theory';
import { SCOPES, type Scope } from './zones';

/** The effects that stay on for one page, or for everything. This is part of the loop. */
export interface FxSetting {
  /** In the order of `HOLD_FX`. */
  on: HoldFx[];
  /** -100 is dark, 100 is bright, 0 is flat. */
  filter: number;
  /** Percent. */
  amount: number;
}

export type LoopFx = Record<Scope, FxSetting>;

export const AMOUNT_REST = 60;
const REST: FxSetting = { on: [], filter: 0, amount: AMOUNT_REST };
/** No effects anywhere, which is how every loop starts and how older ones load. */
export const FX_REST: LoopFx = Object.fromEntries(SCOPES.map((scope) => [scope, REST])) as LoopFx;

/** Build and Brake are going somewhere, so they are never part of a loop. */
export const canKeep = (fx: HoldFx): boolean => !MOVES.includes(fx);

const inOrder = (names: readonly unknown[]): HoldFx[] => HOLD_FX.filter(({ id }) => canKeep(id) && names.includes(id)).map(({ id }) => id);

const settingKey = ({ on, filter, amount }: FxSetting) => `${on.join('+')};${filter};${amount}`;
const REST_KEY = settingKey(REST);

export const isAtRest = (setting: FxSetting): boolean => settingKey(setting) === REST_KEY;

/** Empty when nothing is set, so loops without effects compare as they did before effects were saved. */
export function fxKey(fx: LoopFx): string {
  return SCOPES.map((scope) => (isAtRest(fx[scope]) ? '' : `${scope}:${settingKey(fx[scope])}`)).join('');
}

export function withFx(fx: LoopFx, scope: Scope, change: Partial<FxSetting>): LoopFx {
  const next = { ...fx[scope], ...change };
  return settingKey(next) === settingKey(fx[scope]) ? fx : { ...fx, [scope]: next };
}

export function withFxOn(fx: LoopFx, scope: Scope, name: HoldFx, on: boolean): LoopFx {
  const others = fx[scope].on.filter((id) => id !== name);
  return withFx(fx, scope, { on: on ? inOrder([...others, name]) : others });
}

const whole = (value: unknown, low: number, high: number, otherwise: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, low, high)) : otherwise;

/** Saved or imported effects, with anything unusable left out. */
export function coerceFx(raw: unknown): LoopFx {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<Scope, Partial<Record<keyof FxSetting, unknown>> | null>>;
  return Object.fromEntries(
    SCOPES.map((scope) => {
      const item = saved[scope];
      if (!item || typeof item !== 'object') return [scope, REST];
      return [
        scope,
        {
          on: Array.isArray(item.on) ? inOrder(item.on) : [],
          filter: whole(item.filter, -100, 100, 0),
          amount: whole(item.amount, 0, 100, AMOUNT_REST),
        },
      ];
    }),
  ) as LoopFx;
}

/* Share links. Pads aren't sent in a link, so neither are their effects. */

const SENT: readonly Scope[] = ['master', 'beat', 'layers', 'piano'];
/** Bit numbers are places in `HOLD_FX`, so that list is append only. */
const KEEPABLE_BITS = HOLD_FX.reduce((bits, { id }, index) => (canKeep(id) ? bits | (1 << index) : bits), 0);
export const FX_BYTES = SENT.length * 4;

export const isSent = (fx: LoopFx): boolean => SENT.some((scope) => !isAtRest(fx[scope]));

export function writeFx(fx: LoopFx): number[] {
  return SENT.flatMap((scope) => {
    const { on, filter, amount } = fx[scope];
    const bits = HOLD_FX.reduce((sum, { id }, index) => (on.includes(id) ? sum | (1 << index) : sum), 0);
    return [bits & 0xff, bits >> 8, filter + 100, amount];
  });
}

/** Null when the bytes make no sense. */
export function readFx(next: () => number): LoopFx | null {
  let fx = FX_REST;
  for (const scope of SENT) {
    const bits = next() | (next() << 8);
    const filter = next() - 100;
    const amount = next();
    if (bits < 0 || (bits & ~KEEPABLE_BITS) !== 0 || filter < -100 || filter > 100 || amount < 0 || amount > 100) return null;
    fx = withFx(fx, scope, { on: HOLD_FX.filter((_, index) => bits & (1 << index)).map(({ id }) => id), filter, amount });
  }
  return fx;
}
