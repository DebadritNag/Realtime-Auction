import { randomUUID } from 'node:crypto';
import type { Room, Team } from '../../domain/types.js';
import { requireThat } from '../../domain/errors.js';
import { toUnits } from '../../domain/money.js';
import { parseSettings, type RoomSettings } from '../../schemas/settings.js';
import type { RoomManager } from './room.manager.js';
import { assertCrestSettingsUnlocked, requireCrestOpenForMembership } from '../crest/crest.service.js';
import { assertRetentionSettingsUnlocked, requireRetentionOpenForMembership, syncRetentionWithSettings } from '../retention/retention.service.js';
import { releaseTeamClaim } from '../../domain/legacy-restore.js';
export function requireMember(room: Room, userId: string): Team {
  const team = room.teams.find(t => t.userId === userId);
  requireThat(team, 'NOT_ROOM_MEMBER', 'You are not a member of this room.', 403);
  return team;
}
export function requireHost(room: Room, userId: string): void {
  requireThat(room.hostUserId === userId, 'HOST_REQUIRED', 'Only the host can do this.', 403);
}
/** The player database chosen at room creation is fixed for the life of the room. */
export function assertPoolSourceLocked(room: Room, next: RoomSettings): void {
  requireThat(next.playerPoolSource === room.settings.playerPoolSource, 'PLAYER_SOURCE_LOCKED',
    'The player database is fixed when the auction is created and cannot be changed.', 409);
}
export class RoomService {
  constructor(private manager: RoomManager) {}
  async join(code: string, userId: string, input: { teamName?: string; teamLogoUrl?: string; teamLogoEmoji?: string }, managerUsername?: string): Promise<Team> {
    return this.manager.mutate(code, (room, events) => {
      const teamName = input.teamName;
      requireThat(teamName, 'VALIDATION_ERROR', 'teamName is required.', 400);
      const existing = room.teams.find(t => t.userId === userId);
      if (existing) {
        requireThat(existing.name === input.teamName && existing.logoUrl === input.teamLogoUrl && existing.logoEmoji === input.teamLogoEmoji, 'MEMBERSHIP_CONFLICT', 'Already joined with different team details.', 409);
        return existing;
      }
      requireThat(room.status === 'LOBBY', 'INVALID_STATE', 'Join is only available in the lobby.', 409);
      requireRetentionOpenForMembership(room);
      requireCrestOpenForMembership(room);
      requireThat(room.teams.length < room.settings.numberOfTeams, 'ROOM_FULL', 'Room is full.', 409);
      requireThat(!room.teams.some(t => t.name.toLowerCase() === teamName.toLowerCase()), 'TEAM_NAME_TAKEN', 'Team name is already taken.', 409);
      const team: Team = { id: randomUUID(), userId, managerUsername, name: teamName, logoUrl: input.teamLogoUrl, logoEmoji: input.teamLogoEmoji,
        startingBudgetUnits: toUnits(room.settings.startingBudgetCr), spentUnits: 0, playerIds: [] };
      room.teams.push(team);
      events.push({ type: 'MEMBER_JOINED', payload: { teamId: team.id } });
      return team;
    });
  }
  async leave(code: string, userId: string): Promise<void> {
    await this.manager.mutate(code, (room, events) => {
      requireMember(room, userId);
      requireThat(room.status === 'LOBBY', 'INVALID_STATE', 'Teams cannot leave a started auction.', 409);
      requireThat(room.hostUserId !== userId, 'HOST_CANNOT_LEAVE', 'Host must close the room instead.');
      requireRetentionOpenForMembership(room);
      requireCrestOpenForMembership(room);
      // Legacy restored rooms only: a restored team owns purchases and a purse, so leaving frees the claim instead of deleting the team.
      if (room.restore) releaseTeamClaim(room.teams.find(t => t.userId === userId)!);
      else room.teams = room.teams.filter(t => t.userId !== userId);
      events.push({ type: 'MEMBER_LEFT', payload: { userId } });
    });
  }
  async updateSettings(code: string, userId: string, patch: Partial<RoomSettings>): Promise<void> {
    await this.manager.mutate(code, async (room, events) => {
      requireHost(room, userId);
      requireThat(room.status === 'LOBBY', 'INVALID_STATE', 'Settings are locked after auction start.', 409);
      assertCrestSettingsUnlocked(room);
      const settings = parseSettings({ ...room.settings, ...patch });
      assertPoolSourceLocked(room, settings);
      await this.manager.assertPoolSource(settings);
      requireThat(settings.numberOfTeams >= room.teams.length, 'ROOM_FULL', 'Cannot reduce capacity below membership.');
      assertRetentionSettingsUnlocked(room, settings);
      room.settings = settings;
      syncRetentionWithSettings(room);
      // Legacy restored rooms: purses are authoritative; a settings update must never overwrite them.
      if (!room.restore) for (const team of room.teams) team.startingBudgetUnits = toUnits(settings.startingBudgetCr);
      events.push({ type: 'ROOM_UPDATED' });
    });
  }
}
