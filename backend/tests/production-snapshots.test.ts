import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Sql } from 'postgres';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Room } from '../src/domain/types.js';
import { StaticTokenAuthService } from '../src/modules/auth-context/auth.service.js';
import { CatalogPlayerRepository, demoPlayers } from '../src/modules/players/player.service.js';
import { MemoryRoomRepository } from '../src/repositories/memory.js';
import { ValidatingHydrator } from '../src/modules/rooms/room.manager.js';
import { archiveCompletedAuction } from '../src/modules/manager-mode/completed-auction-archive.js';
import { ManagerModeService } from '../src/modules/manager-mode/manager.service.js';
import { PostgresManagerRepository } from '../src/modules/manager-mode/postgres-manager.repository.js';
import { DomainError } from '../src/domain/errors.js';
// Anonymized copies of real public.live_room_snapshots states: the LOBBY room shown in "Continue Auction"
// and the three COMPLETED FC26 rooms (BNEQPS with retention, CEJZHY, RY2GHP; bids and receipts trimmed, everything else as stored).
const load = (name: string): Room => JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/live-rooms', name), 'utf8')) as Room;
const lobby = load('lobby-default.json');
const completed = load('completed-fc26-retention.json');
const completedRooms = [completed, load('completed-fc26-8-teams.json'), load('completed-fc26-2-teams.json')];
const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });
async function appWith(rooms: Room[], logStream?: { write(m: string): void }) {
  const repository = new MemoryRoomRepository();
  for (const room of rooms) await repository.create(structuredClone(room));
  const users = new Map(rooms.flatMap(r => r.teams.map(t => [t.userId + '-token', { userId: t.userId, username: t.managerUsername }] as const)));
  const built = await buildApp({ authService: new StaticTokenAuthService(users), logger: !!logStream, logStream, repository, timersEnabled: false,
    playerRepository: new CatalogPlayerRepository(demoPlayers.slice(0, 2)) });
  cleanup.push(() => built.app.close());
  await built.app.ready();
  const rest = (userId: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    built.app.inject({ method, url, headers: { authorization: 'Bearer ' + userId + '-token' }, ...(payload ? { payload } : {}) });
  return { ...built, rest };
}
describe('real live room snapshots', () => {
  it('hydrate and serve state, summary, rejoin, results and ongoing lists without server errors', async () => {
    for (const room of [lobby, ...completedRooms]) expect(() => new ValidatingHydrator().hydrate(structuredClone(room))).not.toThrow();
    const { rest } = await appWith([lobby, ...completedRooms]);
    const host = lobby.hostUserId;
    const mine = await rest(host, 'GET', '/api/me/rooms');
    expect(mine.statusCode).toBe(200);
    expect(mine.json().rooms.map((r: { roomCode: string }) => r.roomCode)).toEqual([lobby.code]);
    expect((await rest(host, 'GET', `/api/rooms/${lobby.code}/summary`)).json()).toMatchObject({ roomCode: lobby.code, ongoingStatus: 'NOT_STARTED', canContinue: true });
    expect((await rest(host, 'POST', `/api/rooms/${lobby.code}/rejoin`, {})).statusCode).toBe(200);
    expect((await rest(host, 'GET', `/api/rooms/${lobby.code}/state`)).statusCode).toBe(200);
    for (const room of completedRooms) {
      const member = room.teams[1]!.userId;
      for (const url of [`/api/rooms/${room.code}/state`, `/api/rooms/${room.code}/summary`, `/api/rooms/${room.code}/results`,
        `/api/rooms/${room.code}/history`, `/api/rooms/${room.code}/teams/${room.teams[1]!.id}`, '/api/profile/stats', '/api/profile/history'])
        expect((await rest(member, 'GET', url)).statusCode, room.code + ' ' + url).toBe(200);
    }
  });
  it('logs route, error type and stack for 500 responses', async () => {
    const lines: string[] = [];
    const { app, manager } = await appWith([lobby], { write: m => { lines.push(m); } });
    manager.repository.listOngoingForUser = async () => { throw new TypeError('boom at Bearer abc.def'); };
    const res = await app.inject({ method: 'GET', url: '/api/me/rooms?token=secret', headers: { authorization: 'Bearer ' + lobby.hostUserId + '-token' } });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: { code: 'INTERNAL_ERROR' } });
    const entry = lines.map(l => JSON.parse(l)).find(l => l.eventType === 'REQUEST_FAILED');
    expect(entry).toMatchObject({ method: 'GET', route: '/api/me/rooms', path: '/api/me/rooms', statusCode: 500, errorType: 'TypeError' });
    expect(entry.stack).toContain('TypeError');
    expect(lines.join('\n')).not.toContain('secret');
    expect(lines.join('\n')).not.toContain('abc.def');
  });
});
/** Postgres double for the completion archive and Manager Mode creation. football_players mirrors production:
 * every FC26 row carries fc26_player_id (external_id null) and many FC24 default-pool rows reuse the same id as external_id. */
function productionLikeDb(room: Room) {
  const fc26Uuid = (id: string) => '10000000-0000-4000-a000-' + id.padStart(12, '0');
  const fc24Uuid = (id: string) => '20000000-0000-4000-a000-' + id.padStart(12, '0');
  const fc26ByUuid = new Map(room.players.map(p => [fc26Uuid(p.id), p.id]));
  const archivedPool: { id: string; player_id: string }[] = [];
  let archived = false;
  let tournamentPlayers: { source_player_id: string | null; source_auction_player_id: string | null; source: string }[] = [];
  const tx = ((first: unknown, ...v: unknown[]) => {
    if (!Array.isArray(first) || !('raw' in (first as object))) return { rows: first };
    const text = (first as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    const rows = (v[0] as { rows?: unknown[] } | undefined)?.rows;
    if (text.startsWith('select id from public.auction_rooms')) return Promise.resolve(archived ? [{ id: v[0] }] : []);
    if (text.startsWith('select id,external_id,fc26_player_id from public.football_players'))
      return Promise.resolve(room.players.flatMap(p => [{ id: fc26Uuid(p.id), external_id: null, fc26_player_id: p.id }, { id: fc24Uuid(p.id), external_id: p.id, fc26_player_id: null }]));
    if (text.startsWith('insert into public.auction_pool')) archivedPool.push(...(rows as { id: string; player_id: string }[]));
    if (text.startsWith('insert into public.auction_runtime_snapshots')) archived = true;
    if (text.startsWith('select id from public.manager_tournaments')) return Promise.resolve([]);
    if (text.startsWith('select host_user_id,status from public.auction_rooms')) return Promise.resolve(archived ? [{ host_user_id: room.hostUserId, status: 'COMPLETED' }] : []);
    if (text.startsWith('select ap.id, ap.player_id, fp.external_id'))
      return Promise.resolve(archivedPool.map(r => ({ id: r.id, player_id: r.player_id, external_id: null, fc26_player_id: fc26ByUuid.get(r.player_id) ?? null })));
    if (text.startsWith('insert into public.manager_tournament_players')) {
      tournamentPlayers = rows as typeof tournamentPlayers;
      // Mapping succeeded; stop before the remaining tournament tables, which this double does not model.
      return Promise.reject(new DomainError('TEST_STOP', 'stop', 418));
    }
    return Promise.resolve([]);
  }) as unknown as Sql & { json: (x: unknown) => unknown };
  tx.json = (x: unknown) => x;
  const db = Object.assign(tx, { begin: async (fn: (t: unknown) => Promise<unknown>) => fn(tx) }) as unknown as Sql;
  return { db, fc26Uuid, archivedPool, players: () => tournamentPlayers };
}
describe('Manager Mode from a completed FC26 room', () => {
  it.each(completedRooms.map(r => [r.code, r] as const))('maps every archived FC26 auction player to its FC26 pool row (%s)', async (_code, source) => {
    const { db, fc26Uuid, archivedPool, players } = productionLikeDb(source);
    const room = new ValidatingHydrator().hydrate(structuredClone(source));
    const service = new ManagerModeService(new PostgresManagerRepository(db), async id => (id === room.id ? structuredClone(room) : null), undefined,
      async (_id, user) => archiveCompletedAuction(db, structuredClone(room), user));
    // Before the fix this failed with INVALID_REFERENCE: FC26 ids were matched against football_players.id and external_id only.
    await expect(service.create(room.id, room.hostUserId, { name: 'Production League' })).rejects.toMatchObject({ code: 'TEST_STOP' });
    expect(archivedPool).toHaveLength(room.players.length);
    expect(new Set(archivedPool.map(r => r.player_id))).toEqual(new Set(room.players.map(p => fc26Uuid(p.id))));
    const auctionPlayers = players().filter(p => p.source !== 'EXTERNAL_POOL');
    expect(auctionPlayers).toHaveLength(room.players.length);
    const poolIds = new Set(archivedPool.map(r => r.id));
    expect(auctionPlayers.every(p => p.source_player_id?.startsWith('10000000') && poolIds.has(p.source_auction_player_id!))).toBe(true);
  });
});
