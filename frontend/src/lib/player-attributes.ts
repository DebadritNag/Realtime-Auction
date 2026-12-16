/**
 * Single source of truth for which card attributes a player shows.
 * FC27 goalkeepers (attributeSet GK) show DIV HAN KIC REF SPD POS; FC27 outfield players show PAC SHO PAS DRI DEF PHY.
 * A missing value is null and renders as "-". Nothing is ever defaulted to 0 or mapped across the two sets.
 */
export type AttributeKind = 'OUTFIELD' | 'GK';
export interface AttributeRow { key: string; label: string; value: number | null }
export const OUTFIELD_ATTRIBUTES = [
  ['pac', 'PAC'], ['sho', 'SHO'], ['pas', 'PAS'], ['dri', 'DRI'], ['def', 'DEF'], ['phy', 'PHY'],
] as const;
export const GK_ATTRIBUTES = [
  ['div', 'DIV'], ['han', 'HAN'], ['kic', 'KIC'], ['ref', 'REF'], ['spd', 'SPD'], ['pos', 'POS'],
] as const;
export const GK_ATTRIBUTE_NAMES: Record<string, string> = {
  DIV: 'Diving', HAN: 'Handling', KIC: 'Kicking', REF: 'Reflexes', SPD: 'Speed', POS: 'Positioning',
};
export interface AttributePlayer {
  database?: string;
  attributeSet?: AttributeKind;
  position?: string;
  stats?: Partial<Record<'pac' | 'sho' | 'pas' | 'dri' | 'def' | 'phy', number | null>> | null;
  gkStats?: Partial<Record<'div' | 'han' | 'kic' | 'ref' | 'spd' | 'pos', number | null | undefined>> | null;
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** True for FC27 goalkeepers. The discriminator is attributeSet (set by the backend from the primary position). */
export function isGoalkeeperSet(player: AttributePlayer): boolean {
  return player.attributeSet === 'GK';
}
/** Attribute rows for FC27 players. Non-FC27 players keep their existing outfield mapping. */
export function attributeRows(player: AttributePlayer): AttributeRow[] {
  if (isGoalkeeperSet(player)) {
    const gk = player.gkStats ?? {};
    return GK_ATTRIBUTES.map(([key, label]) => ({ key, label, value: num(gk[key]) }));
  }
  const stats = player.stats ?? {};
  return OUTFIELD_ATTRIBUTES.map(([key, label]) => ({ key, label, value: num(stats[key]) }));
}
export const formatAttribute = (value: number | null): string => (value === null ? '-' : String(value));
/** Radar / comparison axes: same rows, label plus a 0..100 ratio (null values plot at 0 but keep value null). */
export function radarAxes(player: AttributePlayer): { label: string; value: number | null; ratio: number }[] {
  return attributeRows(player).map(r => ({ label: r.label, value: r.value, ratio: r.value === null ? 0 : Math.max(0, Math.min(1, r.value / 100)) }));
}
