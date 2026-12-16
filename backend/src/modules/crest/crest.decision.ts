import type { CrestDecisionRecord, CrestDecisionStatus, Room, RoomCrestAuction, Team } from '../../domain/types.js';

/** Legacy snapshot (no `decisions`) whose crest phase already closed: crest-less teams were never asked, so they count as SKIPPED. */
const legacyClosed = (c: RoomCrestAuction): boolean => c.decisions === undefined && (c.phase === 'CREST_COMPLETE' || c.phase === 'PLAYER_AUCTION');

export const skipRecordOf = (c: RoomCrestAuction | undefined, teamId: string): CrestDecisionRecord | undefined =>
  c?.decisions?.find(d => d.teamId === teamId);

/** PURCHASED if the team owns a crest, SKIPPED if a skip record exists, otherwise PENDING. Never stored per team. */
export function crestDecisionOf(room: { crestAuction?: RoomCrestAuction }, team: Team): CrestDecisionStatus {
  if (team.crestId) return 'PURCHASED';
  const c = room.crestAuction;
  if (!c) return 'PENDING';
  if (skipRecordOf(c, team.id) || legacyClosed(c)) return 'SKIPPED';
  return 'PENDING';
}
export const pendingTeams = (room: Room): Team[] => room.teams.filter(t => crestDecisionOf(room, t) === 'PENDING');

export function decisionCounts(room: Room) {
  const c = room.crestAuction;
  let purchased = 0, skipped = 0, pending = 0;
  for (const t of room.teams) {
    const d = crestDecisionOf(room, t);
    if (d === 'PURCHASED') purchased++; else if (d === 'SKIPPED') skipped++; else pending++;
  }
  return { totalTeams: room.teams.length, purchased, skipped, pending, completed: purchased + skipped,
    soldCrests: c ? c.crests.filter(l => l.status === 'SOLD').length : 0, unsoldCrests: c ? c.crests.filter(l => l.status === 'UNSOLD').length : 0 };
}
