import type { Team } from './types.js';
/**
 * Legacy support only. Creating an auction from a restore snapshot has been removed, but rooms created that way may still
 * exist in persisted snapshots. These helpers keep such rooms hydrating, showing presence and refusing to start with unmanaged teams.
 */
/** A restored team nobody manages carries this sentinel instead of a user id. It is unique per team and never equals a real user id. */
export const UNCLAIMED_PREFIX = 'unclaimed:';
export const unclaimedUserId = (teamId: string): string => UNCLAIMED_PREFIX + teamId;
export const isUnclaimed = (team: Pick<Team, 'userId'>): boolean => team.userId.startsWith(UNCLAIMED_PREFIX);
/** Frees a legacy restored team for another manager. The team, its squad and its purse stay untouched. */
export function releaseTeamClaim(team: Team): void {
  team.userId = unclaimedUserId(team.id);
  delete team.managerUsername;
}
