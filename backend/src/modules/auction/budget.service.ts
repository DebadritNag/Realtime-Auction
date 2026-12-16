import type { Team } from '../../domain/types.js';
import type { RoomSettings } from '../../schemas/settings.js';
import { toUnits } from '../../domain/money.js';
import { maxAffordableUnits, remainingPurseCr, remainingPurseLakhs } from '../../domain/purse.js';
/** Whole units a player bid can use. Crest spend (Lakhs) is already deducted through the authoritative purse helper. */
export const remainingBudget = (team: Team): number => maxAffordableUnits(remainingPurseLakhs(team));
/** Exact remaining purse in Cr for DTOs and events (for example 98.8). */
export const remainingBudgetCr = (team: Team, pendingRetentionUnits = 0): number => remainingPurseCr(team, pendingRetentionUnits);
export const getRequiredReserve = (team: Team, settings: RoomSettings, prospectivePurchase = false): number =>
  Math.max(0, settings.minSquadSize - team.playerIds.length - (prospectivePurchase ? 1 : 0)) * toUnits(settings.minimumBasePriceCr);
export const getMaximumPermittedBid = (team: Team, settings: RoomSettings): number =>
  team.playerIds.length >= settings.maxSquadSize ? 0 : Math.max(0, remainingBudget(team) - getRequiredReserve(team, settings, true));
