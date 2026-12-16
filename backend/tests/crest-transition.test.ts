import { describe, expect, it } from 'vitest';
import { roomState } from '../src/modules/rooms/room-state.js';
import { crestFixture, type CrestFixture } from './crest-helpers.js';

/** Alice buys real-madrid for 1.20 Cr; every other lot passes; the host skips the buyback. Phase CREST_COMPLETE. */
async function complete(f: CrestFixture) {
  await f.start();
  await f.pass();
  await f.sell('alice', 120);
  while ((await f.crest()).active) await f.pass();
  await f.command('SKIP_CREST_BUYBACK');
  expect((await f.crest()).phase).toBe('CREST_AUCTION');
  await f.skip('host'); await f.skip('bob');
  expect((await f.crest()).phase).toBe('CREST_COMPLETE');
}
describe('continue to the player auction', () => {
  it('is host only and rejected until the crest auction and buyback have ended', async () => {
    const f = await crestFixture();
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_COMPLETE' });
    await f.start();
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_COMPLETE' });
    await f.sell('alice', 100);
    while ((await f.crest()).active) await f.pass();
    await f.command('START_CREST_BUYBACK');
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_COMPLETE' });
    await f.command('END_CREST_BUYBACK');
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION', 'alice')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION', 'mallory')).rejects.toMatchObject({ code: 'NOT_ROOM_MEMBER' });
    expect((await f.state()).status).toBe('LOBBY');
  });
  it('keeps the room code and purses, starts a player lot, and is idempotent per requestId', async () => {
    const f = await crestFixture();
    await complete(f);
    const before = await f.state();
    const first = await f.command('CONTINUE_TO_PLAYER_AUCTION', 'host', {}, 'go-1');
    const room = await f.state();
    expect(room).toMatchObject({ code: before.code, id: before.id, status: 'RUNNING' });
    expect(room.crestAuction).toMatchObject({ phase: 'PLAYER_AUCTION', active: null });
    expect(room.active).not.toBeNull();
    expect(room.teams.map(t => t.id)).toEqual(before.teams.map(t => t.id));
    const alice = roomState(room, 'alice', f.clock.now()).teams.find(t => t.userId === 'alice')!;
    expect(alice).toMatchObject({ crestId: 'real-madrid', crestSpentCr: 1.2, remainingBudgetCr: 98.8, initialPurseCr: 100 });
    expect(await f.command('CONTINUE_TO_PLAYER_AUCTION', 'host', {}, 'go-1')).toEqual({ sequence: first.sequence, duplicate: true });
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toBeTruthy();
    expect((await f.state()).sequence).toBe(room.sequence);
  });
  it('player bids validate against the remaining Lakhs: 98 Cr allowed, 99 Cr rejected at 98.80 Cr remaining', async () => {
    const f = await crestFixture();
    await complete(f);
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    await expect(f.command('PLACE_BID', 'alice', { amountCr: 99 })).rejects.toMatchObject({ code: 'INSUFFICIENT_BUDGET' });
    await expect(f.command('PLACE_BID', 'alice', { amountCr: 98.5 })).resolves.toBeTruthy();
    const f2 = await crestFixture();
    await complete(f2);
    await f2.command('CONTINUE_TO_PLAYER_AUCTION');
    await f2.command('PLACE_BID', 'alice', { amountCr: 98 });
    expect((await f2.state()).active!.currentBidUnits).toBe(196);
    // Bob never bought a crest and keeps the full 100 Cr: 99 Cr is fine for him.
    await f2.command('PLACE_BID', 'bob', { amountCr: 100 });
  });
  it('a sold player deducts from the player spend only; crest spend and crest ownership are unchanged', async () => {
    const f = await crestFixture();
    await complete(f);
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    await f.command('PLACE_BID', 'alice', { amountCr: 10 });
    await f.expire();
    const alice = (await f.state()).teams.find(t => t.userId === 'alice')!;
    expect(alice).toMatchObject({ spentUnits: 20, crestSpentLakhs: 120, crestId: 'real-madrid' });
    const dto = roomState(await f.state(), 'alice', f.clock.now()).teams.find(t => t.userId === 'alice')!;
    expect(dto).toMatchObject({ playerSpentCr: 10, crestSpentCr: 1.2, remainingBudgetCr: 88.8, spentCr: 10, playersOwned: 1 });
  });
  it('a failing player-auction start rolls back and stays in CREST_COMPLETE', async () => {
    const f = await crestFixture({}, undefined, 0);
    await complete(f);
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'EMPTY_PLAYER_POOL' });
    const room = await f.state();
    expect(room.status).toBe('LOBBY');
    expect(room.crestAuction!.phase).toBe('CREST_COMPLETE');
  });
  it('pause, resume and unsold handling still work in a room that used crests', async () => {
    const f = await crestFixture();
    await complete(f);
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    await f.command('PAUSE_AUCTION');
    await f.command('RESUME_AUCTION');
    await f.command('MARK_UNSOLD');
    expect((await f.state()).players.filter(p => p.status === 'UNSOLD')).toHaveLength(1);
    await f.command('END_AUCTION');
    const room = await f.state();
    expect(room.status).toBe('COMPLETED');
    expect(room.teams.find(t => t.userId === 'alice')!.crestId).toBe('real-madrid');
  });
});
