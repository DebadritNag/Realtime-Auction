import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { buildApp } from '../src/app.js';
import { StaticTokenAuthService } from '../src/modules/auth-context/auth.service.js';
import type { ServerEvent } from '../src/domain/types.js';
import { MemoryFc26Catalog } from '../src/modules/fc26/fc26.catalog.js';
import { resolveFc26Config } from '../src/modules/fc26/fc26.config.js';
import { ManagerModeService } from '../src/modules/manager-mode/manager.service.js';
import { MemoryManagerRepository } from '../src/modules/manager-mode/manager.repository.js';
import { buildArchiveRows } from '../src/modules/manager-mode/completed-auction-archive.js';
import { DeterministicRecommendationService } from '../src/modules/recommendations/recommendation.service.js';
import { calculateResults } from '../src/modules/results/result.service.js';
import { roomState } from '../src/modules/rooms/room-state.js';
import { fixture } from './helpers.js';
import { crestFixture } from './crest-helpers.js';

const FIXTURES = resolve(import.meta.dirname, 'fixtures/fc26');
describe('crest auction with retention', () => {
  it('retention first (15 Cr each), crest only after finalize, retention locked after the crest start, purses carry forward', async () => {
    const catalog = new MemoryFc26Catalog(resolveFc26Config({ FC26_DATA_DIR: FIXTURES }));
    await catalog.importAll();
    const f = await fixture({ playerPoolSource: 'FC26', retention: { enabled: true }, crestAuction: { enabled: true, crestCount: 10 },
      startingBudgetCr: 100, minSquadSize: 1, maxSquadSize: 5 } as never, undefined, 2, catalog);
    await expect(f.command('START_CREST_AUCTION')).rejects.toMatchObject({ code: 'RETENTION_NOT_FINALIZED' });
    await f.command('START_RETENTION');
    await f.command('RETAIN_PLAYER', 'host', { playerId: '2001' });
    await f.command('CONFIRM_RETENTION', 'host');
    await f.command('SKIP_RETENTION', 'alice');
    await f.command('SKIP_RETENTION', 'bob');
    await expect(f.command('START_CREST_AUCTION')).rejects.toMatchObject({ code: 'RETENTION_NOT_FINALIZED' });
    await f.command('FINALIZE_RETENTIONS');
    await f.command('START_CREST_AUCTION');
    await expect(f.command('RESET_RETENTIONS')).rejects.toMatchObject({ code: 'CREST_PHASE_ACTIVE' });
    await expect(f.command('START_RETENTION')).rejects.toMatchObject({ code: 'CREST_PHASE_ACTIVE' });
    await f.command('PLACE_CREST_BID', 'host', { amountLakhs: 100 });
    const c = (await f.state()).crestAuction!;
    f.clock.value = c.active!.endsAt;
    await f.engine.onTimer(f.room.code, c.active!.activationId);
    const host = roomState(await f.state(), 'host', f.clock.now()).teams.find(t => t.userId === 'host')!;
    expect(host).toMatchObject({ initialPurseCr: 100, playerSpentCr: 15, crestSpentCr: 1, remainingBudgetCr: 84, playersOwned: 1, retainedCount: 1 });
  });
});
describe('crest rooms: results, recommendations, archive, Manager Mode', () => {
  async function finished() {
    const f = await crestFixture();
    await f.start();
    await f.pass();
    await f.sell('alice', 120);
    while ((await f.crest()).active) await f.pass();
    await f.command('SKIP_CREST_BUYBACK');
    await f.command('CONTINUE_TO_PLAYER_AUCTION');
    return f;
  }
  it('results carry crest spend separately from player spend', async () => {
    const f = await finished();
    await f.command('PLACE_BID', 'alice', { amountCr: 10 });
    await f.expire();
    await f.command('END_AUCTION');
    const results = calculateResults(await f.state());
    const alice = results.teams.find(t => t.name === 'Alice FC')!;
    expect(alice).toMatchObject({ totalSpentCr: 10, crestSpentCr: 1.2, remainingBudgetCr: 88.8, crest: { id: 'real-madrid' } });
    expect(results.totalSpendCr).toBe(10);
    expect(results.highestRemainingBudget!.name).not.toBe('Alice FC');
  });
  it('recommendations use the reduced purse', async () => {
    const f = await finished();
    const room = await f.state();
    const alice = room.teams.find(t => t.userId === 'alice')!;
    const bob = room.teams.find(t => t.userId === 'bob')!;
    const rec = new DeterministicRecommendationService();
    const a = await rec.recommend(room, alice);
    const b = await rec.recommend(room, bob);
    expect(a.suggestedCeilingCr).toBeLessThanOrEqual(b.suggestedCeilingCr);
    expect(a.recommendedMaxCr).toBeLessThanOrEqual(98.5);
  });
  it('archive rows are unaffected and Manager Mode carries the crest-adjusted purse', async () => {
    const f = await finished();
    await f.command('PLACE_BID', 'alice', { amountCr: 10 });
    await f.expire();
    await f.command('END_AUCTION');
    const room = await f.state();
    expect(buildArchiveRows(room, new Map(room.players.map(p => [p.id, p.id])))).toHaveLength(room.players.length);
    const csv = 'player_id,name,overall,position\n' + Array.from({ length: 50 }, (_, i) => `external${i},External ${i},82,CB`).join('\n');
    const service = new ManagerModeService(new MemoryManagerRepository(), async () => room);
    const state = await service.create(room.id, 'host', { addUnusedAuctionPurse: true, name: 'League', csv });
    const alice = state.teams.find(t => t.name === 'Alice FC')!;
    // 1.20 Cr crest rounds up to 3 units; 20 units for the player; 200 start.
    expect(alice).toMatchObject({ auctionSpentUnits: 23, auctionRemainingUnits: 177 });
    expect(alice.transferBudgetUnits).toBe(200 + 177);
    const bob = state.teams.find(t => t.name === 'Bob FC')!;
    expect(bob).toMatchObject({ auctionSpentUnits: 0, auctionRemainingUnits: 200 });
    expect(state.players.filter(p => p.currentTeamId)).toHaveLength(1);
  });
});
describe('crest websocket delivery', () => {
  const cleanup: Array<() => Promise<unknown>> = [];
  afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });
  const origin = 'http://localhost:5173';
  const collect = (socket: WebSocket) => { const seen: ServerEvent[] = []; socket.on('message', raw => seen.push(JSON.parse(raw.toString()) as ServerEvent)); return seen; };
  const send = (socket: WebSocket, type: string, payload: unknown, response = 'COMMAND_ACK') => {
    const requestId = crypto.randomUUID();
    const result = new Promise<ServerEvent>((resolveEvent, reject) => {
      const timer = setTimeout(() => { socket.off('message', listener); reject(new Error('Timed out waiting for ' + response)); }, 3000);
      function listener(raw: Buffer) {
        const message = JSON.parse(raw.toString()) as ServerEvent;
        if (message.type === response && message.requestId === requestId) { clearTimeout(timer); socket.off('message', listener); resolveEvent(message); }
      }
      socket.on('message', listener);
    });
    socket.send(JSON.stringify({ type, payload, requestId }));
    return result;
  };
  it('broadcasts CREST_* events to every client and answers an invalid crest bid with BID_REJECTED', async () => {
    const users = ['host', 'alice'];
    const { app } = await buildApp({ authService: new StaticTokenAuthService(new Map(users.map(u => [u + '-token', { userId: u }]))), logger: false, timersEnabled: false });
    cleanup.push(() => app.close());
    await app.ready();
    const created = await app.inject({ method: 'POST', url: '/api/rooms', headers: { authorization: 'Bearer host-token' },
      payload: { auctionName: 'Crest WS', teamName: 'Host FC', settings: { crestAuction: { enabled: true, crestCount: 10 }, minSquadSize: 1, minimumParticipants: 2 } } });
    const roomCode = created.json().roomCode as string;
    await app.inject({ method: 'POST', url: `/api/rooms/${roomCode}/join`, headers: { authorization: 'Bearer alice-token' }, payload: { teamName: 'Alice FC' } });
    const sockets = new Map<string, WebSocket>(); const feeds = new Map<string, ServerEvent[]>();
    for (const user of users) {
      const socket = await app.injectWS('/ws?token=' + user + '-token', { headers: { origin } });
      sockets.set(user, socket); feeds.set(user, collect(socket));
      await send(socket, 'JOIN_ROOM', { roomCode }, 'ROOM_STATE');
    }
    await send(sockets.get('alice')!, 'START_CREST_AUCTION', { roomCode }, 'ERROR');
    await send(sockets.get('host')!, 'START_CREST_AUCTION', { roomCode });
    const rejected = await send(sockets.get('alice')!, 'PLACE_CREST_BID', { roomCode, amountLakhs: 52 }, 'BID_REJECTED');
    expect(rejected.payload).toMatchObject({ reason: 'INVALID_INCREMENT' });
    await send(sockets.get('alice')!, 'PLACE_CREST_BID', { roomCode, amountLakhs: 55 });
    await new Promise(r => setTimeout(r, 100));
    for (const user of users) {
      const types = feeds.get(user)!.map(e => e.type);
      expect(types).toContain('CREST_AUCTION_STARTED');
      expect(types).toContain('CREST_STARTED');
      expect(feeds.get(user)!.find(e => e.type === 'CREST_BID_UPDATED')!.payload).toMatchObject({ crestId: 'barcelona', amountLakhs: 55, minimumNextBidLakhs: 60 });
    }
  });
});