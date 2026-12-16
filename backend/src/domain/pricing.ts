import { toUnits } from './money.js';
/** Single source of truth for FC26 base prices. No rating conditions may live anywhere else. */
export const UNDERDOG_BASE_PRICE_CR = 1;
export const MEDIUM_BASE_PRICE_CR = 3;
export const TOP_BASE_PRICE_CR = 5;
export const DEFAULT_TOP_RATING_THRESHOLD = 90;
export type DraftPool = 'REGULAR' | 'UNDERDOG';
/** Default (non-FC26) pool tier ladder in Cr, by overall rating. */
export const defaultPoolBasePriceCr = (ovr: number): number => ovr >= 90 ? 9 : ovr >= 87 ? 7 : ovr >= 84 ? 5 : ovr >= 81 ? 2 : 1;
export function fc26BasePriceUnits(player: { overall: number; draftPool: DraftPool },
  threshold: number = DEFAULT_TOP_RATING_THRESHOLD): number {
  if (player.draftPool === 'UNDERDOG') return toUnits(UNDERDOG_BASE_PRICE_CR);
  return toUnits(player.overall >= threshold ? TOP_BASE_PRICE_CR : MEDIUM_BASE_PRICE_CR);
}
/** FC27 base prices depend only on the player's actual OVR (never on position, file or client input). */
export const FC27_LOW_MAX_OVR = 83;
export const FC27_MID_MAX_OVR = 88;
export const FC27_LOW_BASE_PRICE_CR = 1;
export const FC27_MID_BASE_PRICE_CR = 3;
export const FC27_TOP_BASE_PRICE_CR = 5;
export function fc27BasePriceUnits(player: { overall: number }): number {
  const { overall } = player;
  return toUnits(overall <= FC27_LOW_MAX_OVR ? FC27_LOW_BASE_PRICE_CR : overall <= FC27_MID_MAX_OVR ? FC27_MID_BASE_PRICE_CR : FC27_TOP_BASE_PRICE_CR);
}
/**
 * Dispatcher for catalog-priced rooms. FC26 keeps its Underdog/threshold rule, FC27 uses the OVR ladder.
 * The default pool is not priced here (its prices come from the player repository).
 */
export function roomBasePriceUnits(source: 'FC26' | 'FC27', player: { overall: number; draftPool?: DraftPool | undefined },
  fc26Threshold: number = DEFAULT_TOP_RATING_THRESHOLD): number {
  return source === 'FC27' ? fc27BasePriceUnits(player)
    : fc26BasePriceUnits({ overall: player.overall, draftPool: player.draftPool ?? 'REGULAR' }, fc26Threshold);
}
