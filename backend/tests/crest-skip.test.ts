import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Room, ServerEvent, Team } from '../src/domain/types.js';
import { AuctionEngine } from '../src/modules/auction/auction.engine.js';
import { TimerService } from '../src/modules/auction/timer.service.js';
import { crestDecisionOf, decisionCounts } from '../src/modules/crest/crest.decision.js';
import { CatalogPlayerRepository, demoPlayers } from '../src/modules/players/player.service.js';
import { roomState } from '../src/modules/rooms/room-state.js';
import { RoomManager } from '../src/modules/rooms/room.manager.js';
import { PostgresLiveRoomRepository } from '../src/repositories/postgres-live.js';
import { FakeLiveSql } from './helpers-pg-double.js';
import { crestFixture, type CrestFixture } from './crest-helpers.js';

afterEach(() => vi.useRealTimers());
const dto = async (f: CrestFixture, user: string) => roomState(await f.state(), user, f.clock.now()).crestAuction!;
/** Records every committed event of the fixture's manager. */
const capture = (f: CrestFixture) => { const seen: ServerEvent[] = []; f.manager.subscribe((_room, events) => seen.push(...events)); return seen; };
const decisionOf = async (f: CrestFixture, user: string) => { const room = await f.state(); return crestDecisionOf(room, room.teams.find(t => t.userId === user)!); };

describe('SKIP_CREST', () => {
  it('a team that buys a crest is PURCHASED; untouched teams stay PENDING', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('host', 100);
    expect(await decisionOf(f, 'host')).toBe('PURCHASED');
    expect(await decisionOf(f, 'alice')).toBe('PENDING');
    const d = await dto(f, 'host');
    expect(d.viewer).toMatchObject({ decision: 'PURCHASED', canSkip: false, skipBlockedReason: 'CREST_ALREADY_OWNED' });
    expect(d.overview!.counts).toMatchObject({ totalTeams: 3, purchased: 1, skipped: 0, pending: 2, completed: 1, soldCrests: 1 });
  });

  it('skipping marks SKIPPED, broadcasts, keeps the purse and crest untouched and shows in the feed', async () => {
    const f = await crestFixture();
    await f.start();
    const seen = capture(f);
    const before = await f.team('bob');
    await f.skip('bob');
    const bob = await f.team('bob');
    expect(bob.crestId).toBeNull();
    expect(bob.crestSpentLakhs ?? 0).toBe(0);
    expect(bob.spentUnits).toBe(before.spentUnits);
    expect(await decisionOf(f, 'bob')).toBe('SKIPPED');
    const evt = seen.find(e => e.type === 'CREST_TEAM_SKIPPED')!;
    expect(evt.payload).toEqual({ teamId: bob.id, via: 'SKIP', pendingCount: 2 });
    const d = await dto(f, 'bob');
    expect(d.teams.find(t => t.teamId === bob.id)).toMatchObject({ decision: 'SKIPPED', decisionVia: 'SKIP', eligible: false });
    expect(d.viewer).toMatchObject({ decision: 'SKIPPED', canSkip: false, canBid: false, skipBlockedReason: 'CREST_TEAM_SKIPPED' });
    expect(d.activity.find(a => a.kind === 'CREST_SKIPPED')).toMatchObject({ teamId: bob.id, detail: 'SKIP' });
    expect(d.overview!.skippedTeamIds).toEqual([bob.id]);
    expect(roomState(await f.state(), 'alice', f.clock.now()).teams.find(t => t.id === bob.id)).toMatchObject({ crestDecision: 'SKIPPED' });
  });

  it('is idempotent per requestId and a repeat skip is a silent no-op', async () => {
    const f = await crestFixture();
    await f.start();
    const first = await f.skip('bob', 'req-1');
    const again = await f.skip('bob', 'req-1');
    expect(again).toMatchObject({ duplicate: true, sequence: first.sequence });
    const seen = capture(f);
    await f.skip('bob', 'req-2');
    expect(seen.filter(e => e.type === 'CREST_TEAM_SKIPPED')).toHaveLength(0);
    expect((await f.crest()).decisions).toHaveLength(1);
  });

  it('rejects a purchased team and the highest bidder of the live lot', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('host', 100);
    await expect(f.skip('host')).rejects.toMatchObject({ code: 'CREST_ALREADY_OWNED' });
    await f.bid('alice', 60);
    await expect(f.skip('alice')).rejects.toMatchObject({ code: 'CREST_SKIP_WHILE_HIGHEST' });
    expect((await dto(f, 'alice')).viewer).toMatchObject({ canSkip: false, skipBlockedReason: 'CREST_SKIP_WHILE_HIGHEST' });
    await f.skip('bob');
    await f.bid('bob', 65).catch(e => expect(e).toMatchObject({ code: 'CREST_TEAM_SKIPPED' }));
  });

  it('a skipped team cannot bid on later crests', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('bob');
    await expect(f.bid('bob', 50)).rejects.toMatchObject({ code: 'CREST_TEAM_SKIPPED' });
    await f.pass();
    await expect(f.bid('bob', 50)).rejects.toMatchObject({ code: 'CREST_TEAM_SKIPPED' });
    await f.bid('alice', 50);
    expect((await f.crest()).active!.highestBidderTeamId).toBe((await f.team('alice')).id);
  });

  it('skipping is only possible while the crest auction runs', async () => {
    const f = await crestFixture();
    await expect(f.skip('bob')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
  });

  it('a skip by another team at expiry cannot flip the winner', async () => {
    const f = await crestFixture();
    await f.start();
    await f.bid('alice', 70);
    await f.skip('bob');
    await f.expireLot();
    expect((await f.crest()).crests[0]).toMatchObject({ status: 'SOLD', finalPriceLakhs: 70 });
    expect((await f.team('alice')).crestId).toBe('barcelona');
  });
});

describe('buyback eligibility', () => {
  it('a skipped team is excluded from buyback and an unsold crest stays available to pending teams', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('host');
    await f.sell('alice', 120);
    while ((await f.crest()).active) await f.pass();
    const seen = capture(f);
    await f.command('START_CREST_BUYBACK');
    const started = seen.find(e => e.type === 'CREST_BUYBACK_STARTED')!;
    expect(started.payload).toMatchObject({ eligibleTeamIds: [(await f.team('bob')).id] });
    const hostId = (await f.team('host')).id;
    expect((await dto(f, 'host')).teams.find(t => t.teamId === hostId)!.eligible).toBe(false);
    await expect(f.bid('host', 50)).rejects.toMatchObject({ code: 'CREST_TEAM_SKIPPED' });
    await f.bid('bob', 55);
    expect((await f.crest()).active!.highestBidderTeamId).toBe((await f.team('bob')).id);
  });

  it('buyback is refused when only skipped or purchased teams remain', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('host'); await f.skip('bob');
    await f.sell('alice', 120);
    // Every team decided mid-queue: the remaining lots are closed UNSOLD and the phase is complete.
    const c = await f.crest();
    expect(c.phase).toBe('CREST_COMPLETE');
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(9);
    await expect(f.command('START_CREST_BUYBACK')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
  });
});

describe('completion gate and force-complete', () => {
  it('CONTINUE is rejected while a team is pending and works once everyone decided', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('SKIP_CREST_BUYBACK');
    expect((await f.crest()).phase).toBe('CREST_AUCTION');
    expect((await dto(f, 'host')).overview).toMatchObject({ canContinue: false, canForceComplete: true, pendingTeamIds: [(await f.team('bob')).id] });
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_COMPLETE' });
    await f.skip('bob');
    expect((await dto(f, 'host')).overview).toMatchObject({ canContinue: true, canForceComplete: false });
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    expect((await f.crest()).phase).toBe('PLAYER_AUCTION');
  });

  it('CONTINUE is host only', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('SKIP_CREST_BUYBACK'); await f.skip('bob');
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION', 'alice')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
  });

  it('the buyback ending or being ended with a pending team keeps the phase open', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('START_CREST_BUYBACK');
    while ((await f.crest()).active) await f.pass();
    expect(await f.crest()).toMatchObject({ phase: 'CREST_AUCTION', buyback: 'ENDED', active: null, nextCrestAt: null });
    await expect(f.command('START_CREST_BUYBACK')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
    await f.skip('bob');
    expect((await f.crest()).phase).toBe('CREST_COMPLETE');
  });

  it('FORCE_COMPLETE_CREST is host only, refused with a live lot, and converts pending teams', async () => {
    const f = await crestFixture();
    await f.start();
    await expect(f.command('FORCE_COMPLETE_CREST')).rejects.toMatchObject({ code: 'CREST_LOT_LIVE' });
    while ((await f.crest()).active) await f.pass();
    expect((await f.crest()).inventoryProcessed).toBe(true);
    await expect(f.command('FORCE_COMPLETE_CREST', 'alice')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    const seen = capture(f);
    await f.command('FORCE_COMPLETE_CREST');
    const c = await f.crest();
    expect(c.phase).toBe('CREST_COMPLETE');
    expect(c.decisions!.filter(d => d.via === 'FORCE_COMPLETED')).toHaveLength(3);
    expect(seen.filter(e => e.type === 'CREST_TEAM_SKIPPED')).toHaveLength(3);
    expect(seen.some(e => e.type === 'CREST_AUCTION_COMPLETED')).toBe(true);
    await expect(f.command('FORCE_COMPLETE_CREST')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    expect((await f.crest()).phase).toBe('PLAYER_AUCTION');
  });

  it('FORCE_COMPLETE_CREST during a running buyback between lots ends the buyback', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('START_CREST_BUYBACK');
    await f.expireLot(); // no bid: lot UNSOLD, next lot scheduled (no live lot)
    expect((await f.crest()).active).toBeNull();
    await f.command('FORCE_COMPLETE_CREST');
    expect(await f.crest()).toMatchObject({ phase: 'CREST_COMPLETE', buyback: 'ENDED', queue: [] });
  });
});

describe('all-skip and mid-lot completion', () => {
  it('every team skipping during the first lot closes all crests UNSOLD at once and everyone enters the player auction', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('host'); await f.skip('alice');
    expect((await f.crest()).phase).toBe('CREST_AUCTION');
    await f.skip('bob');
    const c = await f.crest();
    expect(c).toMatchObject({ phase: 'CREST_COMPLETE', active: null, nextCrestAt: null, queue: [], inventoryProcessed: true });
    expect(c.crests.every(l => l.status === 'UNSOLD')).toBe(true);
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    const room = await f.state();
    expect(room.status).toBe('RUNNING');
    for (const t of room.teams) expect(t).toMatchObject({ crestId: null, crestSpentLakhs: 0 });
    expect(roomState(room, 'bob', f.clock.now()).teams.map(t => t.remainingBudgetCr)).toEqual([100, 100, 100]);
    expect(c.decisions).toHaveLength(3);
  });

  it('the last pending team skipping mid-lot settles the lot UNSOLD immediately', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('host'); await f.sell('alice', 120);
    expect((await f.crest()).active).not.toBeNull();
    await f.skip('bob');
    const c = await f.crest();
    expect(c.phase).toBe('CREST_COMPLETE');
    expect(c.active).toBeNull();
    expect(c.crests.filter(l => l.status === 'SOLD')).toHaveLength(1);
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(9);
  });

  it('the last pending team buying completes without a dead wait', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('host'); await f.skip('bob');
    await f.bid('alice', 80);
    await f.expireLot();
    expect(await f.crest()).toMatchObject({ phase: 'CREST_COMPLETE', active: null });
  });
});

describe('purses', () => {
  it('only actual crest purchases are deducted: buyer 98.80 Cr, skipper keeps the full purse', async () => {
    const f = await crestFixture();
    await f.start();
    await f.skip('bob');
    await f.pass();
    await f.sell('alice', 120);
    while ((await f.crest()).active) await f.pass();
    await f.command('SKIP_CREST_BUYBACK');
    await f.skip('host');
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    const teams = roomState(await f.state(), 'host', f.clock.now()).teams;
    expect(teams.find(t => t.name === 'Alice FC')).toMatchObject({ remainingBudgetCr: 98.8, crestSpentCr: 1.2, crestDecision: 'PURCHASED' });
    expect(teams.find(t => t.name === 'Bob FC')).toMatchObject({ remainingBudgetCr: 100, crestSpentCr: 0, crestDecision: 'SKIPPED' });
    expect(teams.find(t => t.name === 'Host FC')).toMatchObject({ remainingBudgetCr: 100, crestId: null });
  });
});

describe('decision counts', () => {
  const team = (id: string, crestId: string | null): Team => ({ id, userId: id, name: id, crestId } as unknown as Team);
  it('8 teams: 3 purchased, 2 skipped, 3 pending', () => {
    const ids = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
    const room = { teams: ids.map(id => team(id, ['t1', 't2', 't4'].includes(id) ? `crest-${id}` : null)),
      crestAuction: { phase: 'CREST_AUCTION', decisions: ['t3', 't5'].map(teamId => ({ id: teamId, teamId, status: 'SKIPPED', via: 'SKIP', at: 1 })),
        crests: [{ status: 'SOLD' }, { status: 'SOLD' }, { status: 'SOLD' }, { status: 'UNSOLD' }, { status: 'UNSOLD' }] } } as unknown as Room;
    expect(decisionCounts(room)).toEqual({ totalTeams: 8, purchased: 3, skipped: 2, pending: 3, completed: 5, soldCrests: 3, unsoldCrests: 2 });
  });

  it('noCrestsLeft is reported when every crest is sold but a team is still pending', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    const room = structuredClone(await f.state());
    for (const l of room.crestAuction!.crests) l.status = 'SOLD';
    expect(roomState(room, 'host', f.clock.now()).crestAuction!.overview).toMatchObject({ noCrestsLeft: true, canForceComplete: true });
  });
});

describe('persistence', () => {
  it('skips survive a restart and still block bidding', async () => {
    vi.useFakeTimers();
    const repository = new PostgresLiveRoomRepository(new FakeLiveSql().fn);
    const f = await crestFixture({}, repository);
    await f.start();
    await f.skip('bob');
    const manager = new RoomManager(repository, new CatalogPlayerRepository(demoPlayers.slice(0, 2)), f.clock);
    await manager.recover();
    const engine = new AuctionEngine(manager);
    const timers = new TimerService(f.clock, (code, id) => engine.onTimer(code, id), () => undefined);
    const room = await manager.loadRoom(f.room.code);
    expect(room.crestAuction!.decisions).toHaveLength(1);
    expect(crestDecisionOf(room, room.teams.find(t => t.userId === 'bob')!)).toBe('SKIPPED');
    await expect(engine.execute(f.room.code, 'bob', { type: 'PLACE_CREST_BID', payload: { roomCode: f.room.code, amountLakhs: 50 } } as never))
      .rejects.toMatchObject({ code: 'CREST_TEAM_SKIPPED' });
    timers.close();
  });

  it('legacy snapshots without decisions derive PURCHASED / PENDING in flight and SKIPPED once the phase closed', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('host', 100);
    const live = structuredClone(await f.state());
    delete live.crestAuction!.decisions;
    expect(live.teams.map(t => crestDecisionOf(live, t))).toEqual(['PURCHASED', 'PENDING', 'PENDING']);
    const closed = structuredClone(live);
    closed.crestAuction!.phase = 'CREST_COMPLETE'; closed.crestAuction!.active = null;
    expect(closed.teams.map(t => crestDecisionOf(closed, t))).toEqual(['PURCHASED', 'SKIPPED', 'SKIPPED']);
    expect(roomState(closed, 'alice', f.clock.now()).crestAuction!.overview).toMatchObject({ canContinue: true });
  });
});
