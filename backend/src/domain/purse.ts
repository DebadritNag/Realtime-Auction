import type { Team } from './types.js';
/**
 * The ONE authoritative purse helper. The global money unit is unchanged (1 unit = 0.5 Cr = 50 Lakhs).
 * Player prices and Team.spentUnits stay in units; crest prices and Team.crestSpentLakhs are integer Lakhs.
 */
export const LAKHS_PER_CR = 100;
export const LAKHS_PER_UNIT = 50;
export const CREST_BASE_LAKHS = 50;
export const CREST_INCREMENT_LAKHS = 5;
export const lakhsToCr = (lakhs: number): number => lakhs / LAKHS_PER_CR;
export const unitsToLakhs = (units: number): number => units * LAKHS_PER_UNIT;
type PurseTeam = Pick<Team, 'startingBudgetUnits' | 'spentUnits'> & { crestSpentLakhs?: number };
/** Remaining purse in Lakhs. `pendingRetentionUnits` is confirmed retention spend that is not yet part of spentUnits. */
export const remainingPurseLakhs = (team: PurseTeam, pendingRetentionUnits = 0): number =>
  unitsToLakhs(team.startingBudgetUnits) - (team.crestSpentLakhs ?? 0) - unitsToLakhs(team.spentUnits + pendingRetentionUnits);
/** Exact remaining purse in Cr (for example 98.8). */
export const remainingPurseCr = (team: PurseTeam, pendingRetentionUnits = 0): number => lakhsToCr(remainingPurseLakhs(team, pendingRetentionUnits));
/** Largest whole player-bid units a purse of this many Lakhs can fund. */
export const maxAffordableUnits = (remainingLakhs: number): number => Math.max(0, Math.floor(remainingLakhs / LAKHS_PER_UNIT));
export const spendSplit = (team: PurseTeam, pendingRetentionUnits = 0) => ({
  initialLakhs: unitsToLakhs(team.startingBudgetUnits), crestLakhs: team.crestSpentLakhs ?? 0,
  playerLakhs: unitsToLakhs(team.spentUnits + pendingRetentionUnits), remainingLakhs: remainingPurseLakhs(team, pendingRetentionUnits),
});
/** Archive and legacy relational rows only store whole units: crest spend rounds up, so spent + remaining always equals the starting units. */
export const archiveSpentUnits = (team: PurseTeam, playerSpentUnits: number = team.spentUnits): number =>
  playerSpentUnits + Math.ceil((team.crestSpentLakhs ?? 0) / LAKHS_PER_UNIT);
export const archiveRemainingUnits = (team: PurseTeam, playerSpentUnits: number = team.spentUnits): number =>
  Math.max(0, team.startingBudgetUnits - archiveSpentUnits(team, playerSpentUnits));
