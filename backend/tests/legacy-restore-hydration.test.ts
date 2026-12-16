import { describe, expect, it } from 'vitest';
import type { Room } from '../src/domain/types.js';
import { unclaimedUserId } from '../src/domain/legacy-restore.js';
import { ValidatingHydrator, RoomManager } from '../src/modules/rooms/room.manager.js';
import { roomState } from '../src/modules/rooms/room-state.js';
import { CatalogPlayerRepository, demoPlayers } from '../src/modules/players/player.service.js';
import { MemoryRoomRepository } from '../src/repositories/memory.js';
import { AuctionEngine } from '../src/modules/auction/auction.engine.js';
import { fixture } from './helpers.js';

/** Restore creation was removed; rooms persisted by it must still load, render and refuse to start with unmanaged teams. */
async function legacySnapshot() {
  const f = await fixture();
  const room = structuredClone(await f.state()) as Room;
  const alice = room.teams.find(t => t.userId === 'alice')!;
  const player = { ...demoPlayers[0]!, status: 'SOLD' as const, round: 0 };
  room.players.push(player as never);
  room.purchases.push({ id: 'legacy-buy', playerId: player.id, teamId: alice.id, priceUnits: 0, bidCount: 0, at: 5, durationMs: 0,
    restoredFromSnapshot: true, recordedPriceUnits: 12 } as never);
  alice.playerIds = [player.id];
  (room.players[0] as { restoredFromSnapshot?: true }).restoredFromSnapshot = true;
  alice.userId = unclaimedUserId(alice.id); delete alice.managerUsername;
  alice.reservedUserId = 'someone'; alice.reservedLabel = 'Someone';
  room.restore = { version: 1, source: 'CUSTOM', snapshotName: 'Old snapshot', snapshotHash: 'abc', restoredAt: 1, warnings: [],
    teams: room.teams.map(t => ({ teamId: t.id, name: t.name, purseUnits: t.startingBudgetUnits, squadSize: t.playerIds.length, retainedCount: 0, auctionCount: t.playerIds.length })) };
  return { f, room, alice, player };
}

describe('legacy restore snapshots', () => {
  it('hydrates a persisted room that carries restore fields and builds its room state', async () => {
    const { room, player } = await legacySnapshot();
    const hydrated = new ValidatingHydrator().hydrate(structuredClone(room));
    expect(hydrated.restore?.snapshotName).toBe('Old snapshot');
    const state = roomState(hydrated, 'host', 1_000_000);
    expect(state).not.toHaveProperty('restore');
    expect(state.soldPlayers.find(p => p.playerId === player.id)).toMatchObject({ priceCr: null, recordedPriceCr: 6 });
  });
  it('loads through the manager and refuses to start while a restored team has no manager', async () => {
    const { f, room } = await legacySnapshot();
    const repo = new MemoryRoomRepository();
    await repo.create(room);
    const manager = new RoomManager(repo, new CatalogPlayerRepository(demoPlayers.slice(0, 2)), f.clock);
    const loaded = await manager.loadRoom(room.code);
    expect(loaded.teams).toHaveLength(3);
    await expect(new AuctionEngine(manager).execute(room.code, 'host', { type: 'START_AUCTION', payload: { roomCode: room.code } } as never))
      .rejects.toMatchObject({ code: 'RESTORE_TEAMS_UNCLAIMED' });
  });
  it('ignores unknown restore-only fields on teams and purchases', async () => {
    const { room } = await legacySnapshot();
    (room.teams[0] as Record<string, unknown>).someFutureRestoreField = 1;
    expect(() => new ValidatingHydrator().hydrate(structuredClone(room))).not.toThrow();
  });
});
