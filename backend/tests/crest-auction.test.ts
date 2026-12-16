import { describe, expect, it } from 'vitest';
import { roomState } from '../src/modules/rooms/room-state.js';
import { assertRoom } from '../src/modules/auction/squad.service.js';
import { crestFixture } from './crest-helpers.js';
import { fixture } from './helpers.js';

describe('crest auction: start and bidding rules', () => {
  it('start freezes 10 crests at 50 Lakhs, first LIVE, host only', async () => {
    const f = await crestFixture();
    await expect(f.command('START_CREST_AUCTION', 'alice')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    await f.start();
    const c = await f.crest();
    expect(c.phase).toBe('CREST_AUCTION');
    expect(c.crests).toHaveLength(10);
    expect(c.crests.every(l => l.basePriceLakhs === 50)).toBe(true);
    expect(c.crests[0]!.status).toBe('LIVE');
    expect(c.crests.slice(1).every(l => l.status === 'AVAILABLE')).toBe(true);
    expect(c.active!.currentBidLakhs).toBe(50);
    await expect(f.start()).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
  });
  it('crest OFF: the crest commands are rejected and START_AUCTION is unchanged', async () => {
    const f = await fixture({ minSquadSize: 1 });
    await expect(f.command('START_CREST_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_ENABLED' });
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_ENABLED' });
    await f.command('START_AUCTION');
    const room = await f.state();
    expect(room.status).toBe('RUNNING');
    expect(room.crestAuction).toBeUndefined();
  });
  it('enforces the 5 Lakh increment: 52 rejected, 55 accepted, then 60', async () => {
    const f = await crestFixture();
    await f.start();
    await expect(f.bid('alice', 52)).rejects.toMatchObject({ code: 'INVALID_INCREMENT' });
    await f.bid('alice', 50);
    await expect(f.bid('bob', 50)).rejects.toMatchObject({ code: 'BID_TOO_LOW', details: { minimumNextBidLakhs: 55 } });
    await expect(f.bid('bob', 52)).rejects.toMatchObject({ code: 'INVALID_INCREMENT' });
    await f.bid('bob', 55);
    await f.bid('alice', 60);
    const c = await f.crest();
    expect(c.active).toMatchObject({ currentBidLakhs: 60, bidCount: 3 });
    expect(c.bids.map(b => b.amountLakhs)).toEqual([50, 55, 60]);
    await expect(f.bid('bob', 1055 * 0 + 50)).rejects.toMatchObject({ code: 'BID_TOO_LOW' });
  });
  it('rejects the current highest bidder, stale crest id, stale sequence and non-members', async () => {
    const f = await crestFixture();
    await f.start();
    await f.bid('alice', 50);
    await expect(f.bid('alice', 55)).rejects.toMatchObject({ code: 'ALREADY_HIGHEST_BIDDER' });
    await expect(f.bid('bob', 55, { crestId: 'real-madrid' })).rejects.toMatchObject({ code: 'STALE_STATE' });
    await expect(f.bid('bob', 55, { expectedSequence: 1 })).rejects.toMatchObject({ code: 'STALE_STATE' });
    await expect(f.bid('mallory', 55)).rejects.toMatchObject({ code: 'NOT_ROOM_MEMBER' });
  });
  it('idempotent requestId returns the same ack; a different payload conflicts', async () => {
    const f = await crestFixture();
    await f.start();
    const first = await f.bid('alice', 50, {}, 'r1');
    const again = await f.bid('alice', 50, {}, 'r1');
    expect(again).toEqual({ sequence: first.sequence, duplicate: true });
    expect((await f.crest()).bids).toHaveLength(1);
    await expect(f.bid('alice', 55, {}, 'r1')).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });
  it('rejects crest bids in the lobby and after the timer expires', async () => {
    const f = await crestFixture();
    await expect(f.bid('alice', 50)).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
    await f.start();
    const c = await f.crest();
    f.clock.value = c.active!.endsAt;
    await expect(f.bid('alice', 50)).rejects.toMatchObject({ code: 'TIMER_EXPIRED' });
  });
  it('rejects a bid above the purse and a bid that breaks the minimum-squad reserve', async () => {
    const f = await crestFixture({ startingBudgetCr: 2 });
    await f.start();
    await expect(f.bid('alice', 205)).rejects.toMatchObject({ code: 'INSUFFICIENT_BUDGET' });
    // minSquadSize 1 with a 1 Cr minimum base price keeps 100 Lakhs in reserve: 2 Cr purse allows at most 100 Lakhs.
    await expect(f.bid('alice', 105)).rejects.toMatchObject({ code: 'SQUAD_RESERVE_REQUIRED' });
    await f.bid('alice', 100);
  });
  it('anti-snipe extends the crest timer', async () => {
    const f = await crestFixture({ antiSnipingEnabled: true, antiSnipingThresholdSeconds: 3, antiSnipingResetSeconds: 5 });
    await f.start();
    const c = await f.crest();
    f.clock.value = c.active!.endsAt - 1000;
    await f.bid('alice', 50);
    expect((await f.crest()).active!.endsAt).toBe(f.clock.value + 5000);
  });
});

describe('crest auction: settling, purse and ownership', () => {
  it('sold deducts exact Lakhs: 100 Cr start and a 1.20 Cr crest leave 98.80 Cr, separate from player spend and squad', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('alice', 120);
    const room = await f.state();
    const alice = room.teams.find(t => t.userId === 'alice')!;
    expect(alice).toMatchObject({ crestId: 'barcelona', crestSpentLakhs: 120, spentUnits: 0, playerIds: [] });
    expect(room.purchases).toHaveLength(0);
    expect(room.crestAuction!.crests[0]).toMatchObject({ status: 'SOLD', ownerTeamId: alice.id, finalPriceLakhs: 120 });
    const dto = roomState(room, 'alice', f.clock.now()).teams.find(t => t.id === alice.id)!;
    expect(dto).toMatchObject({ initialPurseCr: 100, crestSpentCr: 1.2, playerSpentCr: 0, spentCr: 0, remainingBudgetCr: 98.8, playersOwned: 0,
      crestId: 'barcelona', crestEnabled: true, crest: { id: 'barcelona', name: expect.any(String), imagePath: '/crests/barcelona.png' } });
    const other = roomState(room, 'alice', f.clock.now()).teams.find(t => t.userId === 'bob')!;
    expect(other).toMatchObject({ crest: null, crestId: null, remainingBudgetCr: 100 });
  });
  it('a team that owns a crest cannot buy a second one', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('alice', 100);
    await expect(f.bid('alice', 50)).rejects.toMatchObject({ code: 'CREST_ALREADY_OWNED' });
    await f.bid('bob', 50);
    expect((await f.crest()).active!.highestBidderTeamId).not.toBe((await f.team('alice')).id);
  });
  it('concurrent equal bids: exactly one accepted, the other BID_TOO_LOW, and one team gets one crest', async () => {
    const f = await crestFixture();
    await f.start();
    const results = await Promise.allSettled([f.bid('alice', 50), f.bid('bob', 50), f.bid('host', 50)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(r => r.status === 'rejected').every(r => (r as PromiseRejectedResult).reason.code === 'BID_TOO_LOW')).toBe(true);
    await f.expireLot();
    const owners = (await f.crest()).crests.filter(l => l.status === 'SOLD').map(l => l.ownerTeamId);
    expect(owners).toHaveLength(1);
  });
  it('a lot with no bids becomes UNSOLD and auto-advances after the transition delay', async () => {
    const f = await crestFixture();
    await f.start();
    await f.expireLot();
    let c = await f.crest();
    expect(c.crests[0]!.status).toBe('UNSOLD');
    expect(c.active).toBeNull();
    expect(c.nextCrestAt).toBe(f.clock.value + 3000);
    await f.engine.onTimer(f.room.code, null);
    expect((await f.crest()).active, 'not due yet').toBeNull();
    await f.advance();
    c = await f.crest();
    expect(c.crests[1]!.status).toBe('LIVE');
  });
  it('a stale timer activation does nothing', async () => {
    const f = await crestFixture();
    await f.start();
    const before = await f.state();
    f.clock.value += 60_000;
    await f.engine.onTimer(f.room.code, 'not-the-active-id');
    expect((await f.state()).sequence).toBe(before.sequence);
  });
  it('hand-built corrupt rooms are rejected by assertRoom', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('alice', 100);
    const room = structuredClone(await f.state());
    const bad = structuredClone(room);
    bad.teams.find(t => t.userId === 'alice')!.crestSpentLakhs = 105;
    expect(() => assertRoom(bad)).toThrow();
    const dup = structuredClone(room);
    dup.teams.find(t => t.userId === 'bob')!.crestId = 'barcelona';
    expect(() => assertRoom(dup)).toThrow();
    expect(() => assertRoom(room)).not.toThrow();
  });
  it('closing the room mid-crest-auction leaves nothing live', async () => {
    const f = await crestFixture();
    await f.start();
    await f.command('END_AUCTION');
    const room = await f.state();
    expect(room.status).toBe('CLOSED');
    expect(room.crestAuction!.active).toBeNull();
  });
  it('join, leave, kick and retention commands are rejected once the crest auction started', async () => {
    const f = await crestFixture();
    await f.start();
    await expect(f.rooms.join(f.room.code, 'carol', { teamName: 'Carol FC' })).rejects.toBeTruthy();
    await expect(f.rooms.leave(f.room.code, 'bob')).rejects.toMatchObject({ code: 'CREST_PHASE_ACTIVE' });
    await expect(f.command('KICK_MEMBER', 'host', { targetTeamId: (await f.team('bob')).id })).rejects.toMatchObject({ code: 'CREST_PHASE_ACTIVE' });
    await expect(f.command('START_RETENTION')).rejects.toMatchObject({ code: 'CREST_PHASE_ACTIVE' });
  });
  it('START_AUCTION is rejected while the crest auction is enabled', async () => {
    const f = await crestFixture();
    await expect(f.command('START_AUCTION')).rejects.toMatchObject({ code: 'CREST_AUCTION_PENDING' });
    await f.start();
    await expect(f.command('START_AUCTION')).rejects.toMatchObject({ code: 'CREST_AUCTION_PENDING' });
  });
  it('summary reports CREST_AUCTION and the crest room path; DTO carries the activity feed', async () => {
    const f = await crestFixture();
    await f.start();
    await f.bid('alice', 50);
    const { roomSummary, ongoingStatus } = await import('../src/modules/rooms/room-summary.js');
    const room = await f.state();
    expect(ongoingStatus(room)).toBe('CREST_AUCTION');
    expect(roomSummary(room, 'alice', f.clock.now())).toMatchObject({ resumePath: `/room/${room.code}/crest`, crest: { phase: 'CREST_AUCTION', soldCount: 0, total: 10 } });
    const dto = roomState(room, 'alice', f.clock.now()).crestAuction!;
    expect(dto.activity[0]).toMatchObject({ kind: 'CREST_BID', amountLakhs: 50 });
    expect(dto.viewer.canBid).toBe(false);
    expect(roomState(room, 'bob', f.clock.now()).crestAuction!.viewer).toMatchObject({ canBid: true });
  });
});
