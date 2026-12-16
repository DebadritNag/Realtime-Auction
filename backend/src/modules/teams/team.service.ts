import type { Player, RoomCrestAuction, RoomRetention, Team } from '../../domain/types.js';
import { isUnclaimed } from '../../domain/legacy-restore.js';
import { toCr } from '../../domain/money.js';
import { lakhsToCr, unitsToLakhs } from '../../domain/purse.js';
import { crestDecisionOf } from '../crest/crest.decision.js';
import { remainingBudgetCr, getMaximumPermittedBid } from '../auction/budget.service.js';
import type { RoomSettings } from '../../schemas/settings.js';
export function publicPlayer(player: Player) {
  // FC27 detail attributes stay out of room DTOs and events (served by /api/fc27/players); card stats are always included.
  const { basePriceUnits, attributes: _detailAttributes, ...rest } = player;
  return { ...rest, basePriceCr: toCr(basePriceUnits) };
}
/** Crest data of one team, resolved from the room's frozen inventory. Never exposes another team's crest. */
export function publicCrest(team: Team, crestAuction?: RoomCrestAuction) {
  const lot = team.crestId ? crestAuction?.crests.find(c => c.id === team.crestId) : undefined;
  return lot ? { id: lot.id, name: lot.name, imagePath: lot.imagePath, placeholder: lot.placeholder, finalPriceLakhs: lot.finalPriceLakhs } : null;
}
export function publicTeam(team: Team, settings: RoomSettings, retention?: RoomRetention, crestAuction?: RoomCrestAuction) {
  const picks = (retention?.picks ?? []).filter(p => p.teamId === team.id);
  const retentionSpentUnits = picks.reduce((sum, p) => sum + p.priceUnits, 0);
  // Confirmed retentions only reach team.spentUnits at finalize; until then they are subtracted here.
  const pendingUnits = retention?.phase === 'FINALIZED' ? 0 : retentionSpentUnits;
  const claimed = !isUnclaimed(team);
  // Legacy restored rooms only: the unclaimed sentinel is never exposed as a user id.
  return { id: team.id, userId: claimed ? team.userId : '', claimed, remainingSlots: Math.max(0, settings.maxSquadSize - team.playerIds.length),
    name: team.name, logoUrl: team.logoUrl, logoEmoji: team.logoEmoji,
    startingBudgetCr: toCr(team.startingBudgetUnits), spentCr: toCr(team.spentUnits + pendingUnits),
    remainingBudgetCr: remainingBudgetCr(team, pendingUnits), playerIds: team.playerIds,
    // Purse split: initial, crest (Lakhs converted to Cr), player (includes pending retention) and remaining.
    initialPurseCr: toCr(team.startingBudgetUnits), crestSpentCr: lakhsToCr(team.crestSpentLakhs ?? 0), playerSpentCr: toCr(team.spentUnits + pendingUnits),
    crestEnabled: settings.crestAuction.enabled, crestId: team.crestId ?? null, crest: publicCrest(team, crestAuction),
    crestDecision: settings.crestAuction.enabled ? crestDecisionOf({ crestAuction }, team) : null,
    playersOwned: team.playerIds.length, maximumPermittedBidCr: toCr(getMaximumPermittedBid(team, settings)),
    minimumSquadMet: team.playerIds.length >= settings.minSquadSize,
    retainedCount: picks.length, retentionSpentCr: toCr(retentionSpentUnits), auctionPurseCr: lakhsToCr(unitsToLakhs(team.startingBudgetUnits - retentionSpentUnits) - (team.crestSpentLakhs ?? 0)) };
}
