import type { CrestDecisionStatus, CrestPhase, CrestStatus, RoomStateDTO } from '@/types/backend';

/** Crest prices are integer Lakhs on the wire (100 Lakhs = 1 Cr). The backend validates every bid. */
export const CREST_BASE_LAKHS = 50;
export const CREST_INCREMENT_LAKHS = 5;
export const quickRaiseLakhs = [5, 10, 20, 50] as const;
export const crToLakhs = (cr: number): number => Math.round(cr * 100);
export const lakhsToCr = (lakhs: number): number => lakhs / 100;

const RUPEE = '\u20B9';
/** Crest prices are always shown in Lakhs, e.g. "55 Lakhs". */
export const formatLakhs = (lakhs: number): string => `${lakhs} Lakhs`;
/** Purse amounts in Cr with exactly two decimals, e.g. 98.8 -> "₹98.80 Cr". */
export const formatCr2 = (cr: number): string => `${RUPEE}${(Number.isFinite(cr) ? cr : 0).toFixed(2)} Cr`;
/** Bid price: "₹0.55 Cr (55 Lakhs)". */
export const formatCrestPrice = (lakhs: number): string => `${formatCr2(lakhsToCr(lakhs))} (${formatLakhs(lakhs)})`;

/** True when a typed amount follows the crest rules; the server remains the authority. */
export function validateCustomLakhs(value: string, minimum: number, maximum: number): { ok: true; amount: number } | { ok: false; message: string } {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return { ok: false, message: 'Enter a whole number of Lakhs.' };
  const amount = Number(text);
  if ((amount - CREST_BASE_LAKHS) % CREST_INCREMENT_LAKHS !== 0) return { ok: false, message: `Bids go up in steps of ${CREST_INCREMENT_LAKHS} Lakhs (${CREST_BASE_LAKHS}, ${CREST_BASE_LAKHS + CREST_INCREMENT_LAKHS}, ...).` };
  if (amount < minimum) return { ok: false, message: `Bid at least ${formatLakhs(minimum)}.` };
  if (amount > maximum) return { ok: false, message: `Your permitted maximum is ${formatLakhs(maximum)}.` };
  return { ok: true, amount };
}

export const CREST_PHASE_LABEL: Record<CrestPhase, string> = {
  LOBBY: 'CREST AUCTION',
  CREST_AUCTION: 'CREST AUCTION',
  CREST_BUYBACK: 'CREST BUYBACK',
  CREST_COMPLETE: 'CREST AUCTION COMPLETE',
  PLAYER_AUCTION: 'PLAYER AUCTION',
};
export const CREST_DECISION_LABEL: Record<CrestDecisionStatus, string> = { PENDING: 'Pending', PURCHASED: 'Purchased', SKIPPED: 'Skipped' };
export const CREST_STATUS_LABEL: Record<CrestStatus, string> = { AVAILABLE: 'Available', LIVE: 'Live now', SOLD: 'Sold', UNSOLD: 'Unsold' };

export const isCrestPhaseActive = (phase: CrestPhase | undefined): boolean =>
  phase === 'CREST_AUCTION' || phase === 'CREST_BUYBACK' || phase === 'CREST_COMPLETE';

/** Where the browser must be for this snapshot, or null when the crest room is the right place. */
export function crestRedirect(snapshot: RoomStateDTO, roomCode: string): string | null {
  const crest = snapshot.crestAuction;
  if (snapshot.status === 'COMPLETED') return '/results/' + roomCode;
  if (snapshot.status === 'RUNNING' || snapshot.status === 'PAUSED' || crest?.phase === 'PLAYER_AUCTION') return '/auction/' + roomCode;
  if (!crest || !crest.enabled || crest.phase === 'LOBBY') return '/room/' + roomCode;
  return null;
}
