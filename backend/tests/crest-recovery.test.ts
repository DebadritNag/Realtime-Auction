import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuctionEngine } from '../src/modules/auction/auction.engine.js';
import { TimerService } from '../src/modules/auction/timer.service.js';
import { CatalogPlayerRepository, demoPlayers } from '../src/modules/players/player.service.js';
import { roomState } from '../src/modules/rooms/room-state.js';
import { ongoingStatus, roomSummary } from '../src/modules/rooms/room-summary.js';
import { RoomManager } from '../src/modules/rooms/room.manager.js';
import { PostgresLiveRoomRepository } from '../src/repositories/postgres-live.js';
import { FakeLiveSql } from './helpers-pg-double.js';
import { crestFixture, type CrestFixture } from './crest-helpers.js';

afterEach(() => vi.useRealTimers());
const durable = () => new PostgresLiveRoomRepository(new FakeLiveSql().fn);
/** Simulates a server restart: new manager, engine and timers over the same durable repository and clock. */
async function restart(f: CrestFixture, repository: PostgresLiveRoomRepository) {
  const manager = new RoomManager(repository, new CatalogPlayerRepository(demoPlayers.slice(0, 2)), f.clock);
  const recovered = await manager.recover();
  const engine = new AuctionEngine(manager);
  const timers = new TimerService(f.clock, (code, id) => engine.onTimer(code, id), () => undefined);
  for (const room of recovered) timers.schedule(room);
  const command = (type: string, userId = 'host', extra: Record<string, unknown> = {}, requestId?: string) =>
    engine.execute(f.room.code, userId, { type, requestId, payload: { roomCode: f.room.code, ...extra } } as never);
  return { manager, engine, timers, state: () => manager.loadRoom(f.room.code), command };
}
/** The timer fires on the new process: the clock jumps to the deadline and the fake timers run. */
async function fireTimer(f: CrestFixture, due: number) {
  const wait = due - f.clock.now();
  f.clock.value = due;
  await vi.advanceTimersByTimeAsync(wait + 5);
}
describe('crest phases survive a restart', () => {
  it('live lot with a bid: state, deadline and bids restored; the re-armed timer sells the lot', async () => {
    vi.useFakeTimers();
    const repository = durable();
    const f = await crestFixture({}, repository);
    await f.start();
    await f.bid('alice', 65);
    const before = await f.state();
    const r = await restart(f, repository);
    const after = await r.state();
    expect(after.sequence).toBe(before.sequence);
    expect(after.crestAuction).toEqual(before.crestAuction);
    const dto = roomState(after, 'bob', f.clock.now()).crestAuction!;
    expect(dto.active).toMatchObject({ crestId: 'barcelona', currentBidLakhs: 65, endsAt: before.crestAuction!.active!.endsAt });
    expect(dto.recentBids).toHaveLength(1);
    expect(ongoingStatus(after)).toBe('CREST_AUCTION');
    expect(roomSummary(after, 'bob', f.clock.now()).resumePath).toBe(`/room/${after.code}/crest`);
    await fireTimer(f, before.crestAuction!.active!.endsAt);
    const sold = await r.state();
    expect(sold.crestAuction!.crests[0]).toMatchObject({ status: 'SOLD', finalPriceLakhs: 65 });
    expect(sold.crestAuction!.nextCrestAt).not.toBeNull();
    r.timers.close();
  });
  it('between lots: the re-armed timer activates the next crest without any host action', async () => {
    vi.useFakeTimers();
    const repository = durable();
    const f = await crestFixture({}, repository);
    await f.start();
    await f.expireLot();
    const before = await f.state();
    expect(before.crestAuction!.nextCrestAt).not.toBeNull();
    const r = await restart(f, repository);
    await fireTimer(f, before.crestAuction!.nextCrestAt!);
    expect((await r.state()).crestAuction!.active!.crestId).toBe('real-madrid');
    r.timers.close();
  });
  it('buyback live: restored and the timer resolves the buyback lot', async () => {
    vi.useFakeTimers();
    const repository = durable();
    const f = await crestFixture({}, repository);
    await f.runToInventoryProcessed();
    await f.command('START_CREST_BUYBACK');
    await f.bid('bob', 60);
    const before = await f.state();
    const r = await restart(f, repository);
    expect((await r.state()).crestAuction).toEqual(before.crestAuction);
    await fireTimer(f, before.crestAuction!.active!.endsAt);
    const c = (await r.state()).crestAuction!;
    expect(c.crests.find(l => l.id === 'bayern-munich')).toMatchObject({ status: 'SOLD', finalPriceLakhs: 60 });
    expect(c.phase).toBe('CREST_COMPLETE');
    r.timers.close();
  });
  it('waiting for the host after the inventory is processed: nothing transitions by itself, host commands still work', async () => {
    vi.useFakeTimers();
    const repository = durable();
    const f = await crestFixture({}, repository);
    await f.runToInventoryProcessed();
    const before = await f.state();
    const r = await restart(f, repository);
    f.clock.value += 3_600_000;
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await r.state()).sequence).toBe(before.sequence);
    expect((await r.state()).crestAuction!.phase).toBe('CREST_AUCTION');
    await r.command('SKIP_CREST_BUYBACK');
    expect((await r.state()).crestAuction!.phase).toBe('CREST_AUCTION');
    await r.command('SKIP_CREST', 'bob');
    expect((await r.state()).crestAuction!.phase).toBe('CREST_COMPLETE');
    r.timers.close();
  });
  it('CREST_COMPLETE and PLAYER_AUCTION are restored; continue works after a restart', async () => {
    vi.useFakeTimers();
    const repository = durable();
    const f = await crestFixture({}, repository);
    await f.runToInventoryProcessed();
    await f.command('SKIP_CREST_BUYBACK');
    await f.skip('bob');
    const r = await restart(f, repository);
    const done = await r.state();
    expect(done.crestAuction).toMatchObject({ phase: 'CREST_COMPLETE', buyback: 'SKIPPED' });
    expect(roomState(done, 'alice', f.clock.now()).crestAuction!.overview!.teamsWithoutCrest).toHaveLength(1);
    await r.command('CONTINUE_TO_PLAYER_AUCTION');
    const r2 = await restart(f, repository);
    const running = await r2.state();
    expect(running).toMatchObject({ status: 'RUNNING', crestAuction: { phase: 'PLAYER_AUCTION' } });
    expect(running.active).not.toBeNull();
    expect(running.teams.find(t => t.userId === 'alice')).toMatchObject({ crestId: 'real-madrid', crestSpentLakhs: 120 });
    r.timers.close(); r2.timers.close();
  });
  it('REJOIN-style reads return the crest state for every member', async () => {
    const f = await crestFixture();
    await f.start();
    for (const user of ['host', 'alice', 'bob']) {
      const dto = roomState(await f.state(), user, f.clock.now()).crestAuction!;
      expect(dto).toMatchObject({ enabled: true, phase: 'CREST_AUCTION', active: { crestId: 'barcelona' } });
      expect(dto.inventory).toHaveLength(10);
    }
  });
});
