/** The four places sound comes from. Each has its own effects. */
export const ZONES = ['beat', 'layers', 'piano', 'pads'] as const;
export type Zone = (typeof ZONES)[number];

/** Where an effect applies: one page, or everything in the room. */
export type Scope = Zone | 'master';
export const SCOPES: readonly Scope[] = ['master', ...ZONES];

export const ZONE_NAMES: Record<Zone, string> = { beat: 'Beat', layers: 'Layers', piano: 'Piano', pads: 'Pads' };
