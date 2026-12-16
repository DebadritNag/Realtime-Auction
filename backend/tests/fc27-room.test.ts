import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { Sql } from 'postgres';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { toCr } from '../src/domain/money.js';
import type { Player, Room } from '../src/domain/types.js';
import { StaticTokenAuthService } from '../src/modules/auth-context/auth.service.js';
import { PoolImportService } from '../src/modules/auction/pool-import/pool-import.service.js';
import { MemoryFc26Catalog } from '../src/modules/fc26/fc26.catalog.js';
import { resolveFc26Config } from '../src/modules/fc26/fc26.config.js';
import { MemoryFc27Catalog, type Fc27Catalog } from '../src/modules/fc27/fc27.catalog.js';
import { resolveFc27Config } from '../src/modules/fc27/fc27.config.js';
import { archiveCompletedAuction } from '../src/modules/manager-mode/completed-auction-archive.js';
import { CatalogPlayerRepository, demoPlayers } from '../src/modules/players/player.service.js';
import { roomState } from '../src/modules/rooms/room-state.js';
import { RoomManager } from '../src/modules/rooms/room.manager.js';
import { PostgresLiveRoomRepository } from '../src/repositories/postgres-live.js';
import { settingsSchema } from '../src/schemas/settings.js';
import { FakeLiveSql } from './helpers-pg-double.js';
import { fixture } from './helpers.js';

afterEach(() => vi.restoreAllMocks());
const FC26_FIXTURES = resolve(import.meta.dirname, 'fixtures/fc26');
const loadFc27 = async () => { const c = new MemoryFc27Catalog(resolveFc27Config()); await c.importAll(); return c; };
const loadFc26 = async () => { const c = new MemoryFc26Catalog(resolveFc26Config({ FC26_DATA_DIR: FC26_FIXTURES })); await c.importAll(); return c; };
const code = (error: unknown) => (error as { code?: string }).code;
const rejects = async (promise: Promise<unknown>, expected: string) => {
  const error = await promise.then(() => null, e => e);
  expect(code(error), String(error)).toBe(expected);
};
const durable = () => new PostgresLiveRoomRepository(new FakeLiveSql().fn);
const COURTOIS = 'fc27:192119';
const MBAPPE = 'fc27:231747';
const RODRI = 'fc27:231866';
const GABRIEL = 'fc27:232580';
async function room27(settings: Record<string, unknown> = {}, repository?: PostgresLiveRoomRepository, fc27?: Fc27Catalog) {
  const catalog = fc27 ?? await loadFc27();
  const f = await fixture({ playerPoolSource: 'FC27', startingBudgetCr: 100, minSquadSize: 1, maxSquadSize: 5, ...settings } as never, repository, 2, undefined, catalog);
  return { ...f, catalog };
}
const expectedCr = (ovr: number) => (ovr <= 83 ? 1 : ovr <= 88 ? 3 : 5);

describe('FC27 room settings', () => {
  it('stores the FC27 database in the room settings and forces the 1 Cr minimum base price', async () => {
    const f = await room27({ minimumBasePriceCr: 5 });
    const room = await f.state();
    expect(room.settings.playerPoolSource).toBe('FC27');
    expect(room.settings.minimumBasePriceCr).toBe(1);
  });
  it('refuses to create an FC27 room when the catalog is not configured or empty', async () => {
    await rejects(fixture({ playerPoolSource: 'FC27' } as never), 'FC27_CATALOG_EMPTY');
    const empty = new MemoryFc27Catalog(resolveFc27Config({ FC27_DATA_DIR: resolve(import.meta.dirname, 'fixtures/does-not-exist') }));
    await rejects(fixture({ playerPoolSource: 'FC27' } as never, undefined, 2, undefined, empty), 'FC27_CATALOG_EMPTY');
  });
  it('rejects any change of the database after creation, over HTTP-service and engine paths', async () => {
    const f = await room27();
    await rejects(f.rooms.updateSettings(f.room.code, 'host', { playerPoolSource: 'DEFAULT' }), 'PLAYER_SOURCE_LOCKED');
    await rejects(f.rooms.updateSettings(f.room.code, 'host', { playerPoolSource: 'FC26' }), 'PLAYER_SOURCE_LOCKED');
    await rejects(f.command('UPDATE_SETTINGS', 'host', { settings: { playerPoolSource: 'DEFAULT' } }), 'PLAYER_SOURCE_LOCKED');
    expect((await f.state()).settings.playerPoolSource).toBe('FC27');
    // Other settings still change and the unchanged source is accepted.
    await f.rooms.updateSettings(f.room.code, 'host', { playerPoolSource: 'FC27', playerTimerSeconds: 30 });
    await f.command('UPDATE_SETTINGS', 'host', { settings: { playerTimerSeconds: 25 } });
    expect((await f.state()).settings).toMatchObject({ playerPoolSource: 'FC27', playerTimerSeconds: 25 });
  });
  it('also locks FC26 and DEFAULT rooms against switching to FC27', async () => {
    const dflt = await fixture({});
    await rejects(dflt.rooms.updateSettings(dflt.room.code, 'host', { playerPoolSource: 'FC27' }), 'PLAYER_SOURCE_LOCKED');
    const fc26 = await fixture({ playerPoolSource: 'FC26' } as never, undefined, 2, await loadFc26());
    await rejects(fc26.rooms.updateSettings(fc26.room.code, 'host', { playerPoolSource: 'FC27' }), 'PLAYER_SOURCE_LOCKED');
    await rejects(fc26.command('UPDATE_SETTINGS', 'host', { settings: { playerPoolSource: 'DEFAULT' } }), 'PLAYER_SOURCE_LOCKED');
    expect((await fc26.state()).settings.playerPoolSource).toBe('FC26');
  });
  it('every participant receives the same database in their room state', async () => {
    const f = await room27();
    const room = await f.state();
    const sources = ['host', 'alice', 'bob'].map(user => roomState(room, user, 0).settings.playerPoolSource);
    expect(sources).toEqual(['FC27', 'FC27', 'FC27']);
  });
  it('settings schema accepts FC27 and a legacy settings object without the field defaults to DEFAULT', () => {
    expect(settingsSchema.parse({ playerPoolSource: 'FC27' }).playerPoolSource).toBe('FC27');
    expect(settingsSchema.parse({}).playerPoolSource).toBe('DEFAULT');
    expect(() => settingsSchema.parse({ playerPoolSource: 'FC28' })).toThrow();
    expect(() => settingsSchema.parse({ playerPoolSource: 'FC27', retention: { enabled: true } })).not.toThrow();
    expect(() => settingsSchema.parse({ playerPoolSource: 'DEFAULT', retention: { enabled: true } })).toThrow();
  });
});

describe('FC27 persistence and restart', () => {
  it('keeps the database and the player queue across a restart; a legacy snapshot without the field stays DEFAULT', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const repository = durable();
    const f = await room27({}, repository);
    await f.command('START_AUCTION');
    const before = await f.state();
    const catalog = await loadFc27();
    const restarted = new RoomManager(repository, new CatalogPlayerRepository(demoPlayers.slice(0, 2)), f.clock, undefined, undefined, undefined, catalog);
    const recovered = await restarted.recover();
    expect(recovered).toHaveLength(1);
    const after = await restarted.loadRoom(f.room.code);
    expect(after.settings.playerPoolSource).toBe('FC27');
    expect(after.players.map(p => [p.id, p.basePriceUnits, p.status])).toEqual(before.players.map(p => [p.id, p.basePriceUnits, p.status]));
    expect(after.active).toEqual(before.active);
    expect(after.playerQueue).toEqual(before.playerQueue);
    // A restart never switches the source even when the other catalogs are present.
    const other = new RoomManager(repository, new CatalogPlayerRepository(demoPlayers.slice(0, 2)), f.clock, undefined, undefined, await loadFc26(), undefined);
    expect((await other.loadRoom(f.room.code)).settings.playerPoolSource).toBe('FC27');
    // Legacy snapshot: settings without playerPoolSource.
    const legacy = await fixture({});
    const raw = structuredClone(await legacy.state()) as Room;
    delete (raw.settings as { playerPoolSource?: string }).playerPoolSource;
    const legacyRepo = durable();
    await legacyRepo.create(raw);
    const legacyManager = new RoomManager(legacyRepo, new CatalogPlayerRepository(demoPlayers.slice(0, 2)), legacy.clock);
    expect((await legacyManager.loadRoom(raw.code)).settings.playerPoolSource).toBe('DEFAULT');
  });
});

describe('FC27 START_AUCTION', () => {
  it('builds the pool only from FC27 players with backend-computed OVR prices', async () => {
    const f = await room27();
    // The catalog is not trusted: even if it handed over wrong prices, START recomputes them from the OVR.
    const tampered: Fc27Catalog = Object.assign(Object.create(f.catalog) as Fc27Catalog, { list: async () => (await f.catalog.list()).map(p => ({ ...p, basePriceUnits: 999 })) });
    const g = await room27({}, undefined, tampered);
    await g.command('START_AUCTION');
    const room = await g.state();
    expect(room.status).toBe('RUNNING');
    expect(room.players).toHaveLength(169);
    expect(room.players.every(p => p.id.startsWith('fc27:') && p.database === 'FC27')).toBe(true);
    expect(room.players.every(p => p.status === 'WAITING' || p.status === 'ACTIVE')).toBe(true);
    for (const p of room.players) expect(toCr(p.basePriceUnits), p.name).toBe(expectedCr(p.ovr));
    expect(room.players.some(p => demoPlayers.some(d => d.id === p.id))).toBe(false);
    // The opening bid equals the lot's base price; increments are unchanged.
    expect(room.active!.currentBidUnits).toBe(room.players.find(p => p.id === room.active!.playerId)!.basePriceUnits);
  });
  it('honours pot filters and explicit player ids, and rejects unknown or FC26 ids', async () => {
    const gk = await room27({ playerPoolConfig: { potIds: ['GK'] } });
    await gk.command('START_AUCTION');
    const players = (await gk.state()).players;
    expect(players).toHaveLength(18);
    expect(players.every(p => p.potId === 'GK' && p.attributeSet === 'GK')).toBe(true);
    const picked = await room27({ playerPoolConfig: { playerIds: [COURTOIS, MBAPPE, GABRIEL] } });
    await picked.command('START_AUCTION');
    expect((await picked.state()).players.map(p => p.id).sort()).toEqual([COURTOIS, MBAPPE, GABRIEL].sort());
    const bad = await room27({ playerPoolConfig: { playerIds: ['192119'] } });
    await rejects(bad.command('START_AUCTION'), 'EMPTY_PLAYER_POOL');
    const mixed = await room27({ playerPoolConfig: { playerIds: [COURTOIS, '192119'] } });
    await rejects(mixed.command('START_AUCTION'), 'INVALID_PLAYER_POOL');
  });
  it('rejects the start with POOL_TOO_SMALL when the pool cannot fill the minimum squads', async () => {
    const small = await room27({ minSquadSize: 7, maxSquadSize: 9, playerPoolConfig: { potIds: ['GK'] } });
    await rejects(small.command('START_AUCTION'), 'POOL_TOO_SMALL');
    expect((await small.state()).status).toBe('LOBBY');
    const fits = await room27({ minSquadSize: 6, maxSquadSize: 9, playerPoolConfig: { potIds: ['GK'] } });
    await fits.command('START_AUCTION');
    expect((await fits.state()).status).toBe('RUNNING');
  });
  it('leaves FC26 and default rooms unchanged', async () => {
    const fc26 = await fixture({ playerPoolSource: 'FC26', startingBudgetCr: 100 } as never, undefined, 2, await loadFc26(), await loadFc27());
    await fc26.command('START_AUCTION');
    const players = (await fc26.state()).players;
    expect(players.length).toBeGreaterThan(0);
    expect(players.some(p => p.id.startsWith('fc27:') || p.database === 'FC27')).toBe(false);
    const dflt = await fixture({}, undefined, 2, undefined, await loadFc27());
    await dflt.command('START_AUCTION');
    expect((await dflt.state()).players.some(p => p.id.startsWith('fc27:'))).toBe(false);
  });
  it('shows goalkeepers with GK stats only and never ships the detail attributes in the room state', async () => {
    const f = await room27({ playerPoolConfig: { playerIds: [COURTOIS, RODRI, GABRIEL] } });
    await f.command('START_AUCTION');
    const view = roomState(await f.state(), 'alice', 0);
    const all = [...(view.players ?? [])] as Record<string, unknown>[];
    const gk = all.find(p => p.id === COURTOIS)!;
    const out = all.find(p => p.id === RODRI)!;
    expect(gk).toMatchObject({ attributeSet: 'GK', stats: {}, gkStats: { div: 87, han: 89, kic: 78, ref: 90, spd: 47, pos: 90 }, database: 'FC27' });
    expect(out).toMatchObject({ attributeSet: 'OUTFIELD', database: 'FC27' });
    expect(out.gkStats).toBeUndefined();
    expect(Object.keys(out.stats as object)).toEqual(expect.arrayContaining(['pac', 'sho', 'pas', 'dri', 'def', 'phy']));
    expect(all.every(p => p.attributes === undefined)).toBe(true);
  });
});

describe('FC27 retention', () => {
  const retentionRoom = async () => room27({ retention: { enabled: true }, startingBudgetCr: 100 });
  it('searches and drafts only from the FC27 catalog and prices the snapshot from the OVR', async () => {
    const f = await retentionRoom();
    await f.command('START_RETENTION');
    await rejects(f.command('RETAIN_PLAYER', 'host', { playerId: '192119' }), 'RETENTION_PLAYER_NOT_FOUND');
    await rejects(f.command('RETAIN_PLAYER', 'host', { playerId: 'nobody' }), 'RETENTION_PLAYER_NOT_FOUND');
    await f.command('RETAIN_PLAYER', 'host', { playerId: MBAPPE });
    const draft = (await f.state()).retention!.drafts![0]!;
    const mbappe = (await f.catalog.get(MBAPPE))!;
    expect(draft.snapshot).toMatchObject({ id: MBAPPE, database: 'FC27' });
    expect(toCr(draft.snapshot.basePriceUnits)).toBe(expectedCr(mbappe.ovr));
    await f.command('CONFIRM_RETENTION', 'host');
    await f.command('SKIP_RETENTION', 'alice');
    await f.command('SKIP_RETENTION', 'bob');
    await f.command('FINALIZE_RETENTIONS');
    await f.command('START_AUCTION');
    const room = await f.state();
    const kept = room.players.find(p => p.id === MBAPPE)!;
    expect(kept.status).toBe('SOLD');
    expect(toCr(kept.basePriceUnits)).toBe(expectedCr(mbappe.ovr));
    expect(room.players).toHaveLength(169);
    expect(room.players.filter(p => p.status === 'WAITING' || p.status === 'ACTIVE')).toHaveLength(168);
    expect(room.teams[0]!.playerIds).toEqual([MBAPPE]);
  });
  it('an FC26 room cannot retain an FC27 player', async () => {
    const f = await fixture({ playerPoolSource: 'FC26', retention: { enabled: true }, startingBudgetCr: 100, minSquadSize: 1, maxSquadSize: 5 } as never, undefined, 2, await loadFc26(), await loadFc27());
    await f.command('START_RETENTION');
    await rejects(f.command('RETAIN_PLAYER', 'host', { playerId: MBAPPE }), 'RETENTION_PLAYER_NOT_FOUND');
  });
  it('the retention search route uses the room database and the shared Fc27 player shape', async () => {
    const fc27 = await loadFc27();
    const { app } = await buildApp({ authService: new StaticTokenAuthService(new Map([['host', { userId: 'host' }], ['alice', { userId: 'alice' }]])), fc27, fc26: await loadFc26(), logger: false });
    const host = { authorization: 'Bearer host' };
    const created = await app.inject({ method: 'POST', url: '/api/rooms', headers: host, payload: { auctionName: 'Retention 27', teamName: 'Host FC',
      settings: { playerPoolSource: 'FC27', retention: { enabled: true }, startingBudgetCr: 100, minSquadSize: 1, maxSquadSize: 5, numberOfTeams: 2, minimumParticipants: 2 } } });
    expect(created.statusCode).toBe(201);
    expect(created.json().settings.playerPoolSource).toBe('FC27');
    const roomCode = created.json().roomCode as string;
    const found = await app.inject({ url: `/api/rooms/${roomCode}/retention/players?search=courtois`, headers: host });
    expect(found.statusCode).toBe(200);
    const body = found.json();
    expect(body.total).toBe(1);
    expect(body.players[0]).toMatchObject({ id: COURTOIS, attributeSet: 'GK', gkStats: { div: 87 }, retentionPriceCr: 15 });
    expect(body.players[0].attributes).toBeUndefined();
    // FC26 ids never appear in an FC27 room search.
    const fc26Name = await app.inject({ url: `/api/rooms/${roomCode}/retention/players?limit=100`, headers: host });
    expect(fc26Name.json().players.every((p: { id: string }) => p.id.startsWith('fc27:'))).toBe(true);
    await app.close();
  });
});

describe('FC27 live add-players', () => {
  async function live(pool = [COURTOIS, MBAPPE, 'fc27:232580']) {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f = await room27({ playerPoolConfig: { playerIds: pool } });
    await f.command('START_AUCTION');
    return { ...f, svc: new PoolImportService(f.manager) };
  }
  const csv = 'player_id,short_name,overall,player_positions\r\n9001,X,80,ST\r\n';
  it('only accepts the FC27 catalog as the source and prices additions from the OVR', async () => {
    const t = await live();
    await rejects(t.svc.commit(t.room.code, 'host', { source: 'CSV', csv, batchId: randomUUID() }), 'SOURCE_MISMATCH');
    await rejects(t.svc.commit(t.room.code, 'host', { source: 'FC26_DATABASE', batchId: randomUUID() }), 'SOURCE_MISMATCH');
    await rejects(t.svc.commit(t.room.code, 'host', { source: 'DEFAULT_POOL', batchId: randomUUID() }), 'SOURCE_MISMATCH');
    const report = await t.svc.commit(t.room.code, 'host', { source: 'FC27_DATABASE', playerIds: [COURTOIS, RODRI, 'fc27:232580'], batchId: randomUUID() });
    expect(report.totals).toMatchObject({ totalRecords: 3, added: 1, skipped: 2 });
    expect(report.rows.find(r => r.playerId === COURTOIS)).toMatchObject({ status: 'SKIPPED', code: 'ALREADY_IN_POOL' });
    const room = await t.state();
    const added = room.players.filter(p => p.poolMeta);
    expect(added.map(p => p.id)).toEqual([RODRI]);
    for (const p of added) {
      expect(toCr(p.basePriceUnits), p.name).toBe(expectedCr(p.ovr));
      expect(p.database).toBe('FC27');
      expect(p.poolMeta!.sourceFile).toBe('FC27 database');
    }
    expect(room.poolImports![0]!.sourceKind).toBe('FC27_DATABASE');
  });
  it('FC26 and default rooms reject FC27_DATABASE', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f = await fixture({ playerPoolSource: 'FC26', startingBudgetCr: 100, minSquadSize: 1, maxSquadSize: 5 } as never, undefined, 2, await loadFc26(), await loadFc27());
    await f.command('START_AUCTION');
    const svc = new PoolImportService(f.manager);
    await rejects(svc.commit(f.room.code, 'host', { source: 'FC27_DATABASE', playerIds: [COURTOIS], batchId: randomUUID() }), 'SOURCE_MISMATCH');
    const d = await fixture({}, undefined, 2, undefined, await loadFc27());
    await d.command('START_AUCTION');
    await rejects(new PoolImportService(d.manager).commit(d.room.code, 'host', { source: 'FC27_DATABASE', playerIds: [COURTOIS], batchId: randomUUID() }), 'SOURCE_MISMATCH');
  });
});

describe('FC27 archive', () => {
  it('archives players with namespaced external ids and the GK stat set, never an fc26_player_id lookup', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f = await room27({ playerPoolConfig: { playerIds: [COURTOIS, RODRI, GABRIEL] } });
    await f.command('START_AUCTION');
    await f.command('END_AUCTION');
    const room = await f.state();
    const written: Record<string, unknown[]> = {};
    const queries: string[] = [];
    const tx: any = (first: unknown, ...v: unknown[]) => {
      if (!Array.isArray(first) || !('raw' in (first as object))) return { rows: first };
      const text = (first as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
      queries.push(text);
      const target = text.match(/^insert into (public\.\w+)/)?.[1];
      const rows = (v[0] as { rows?: unknown[] } | undefined)?.rows;
      if (target && rows) written[target] = rows;
      return Promise.resolve([]);
    };
    tx.json = (x: unknown) => x;
    await archiveCompletedAuction({ begin: async (fn: (x: unknown) => Promise<void>) => fn(tx) } as unknown as Sql, room, 'host');
    const players = written['public.football_players'] as { external_id: string; metadata: Record<string, unknown>; image_url: string | null }[];
    expect(players.map(p => p.external_id).sort()).toEqual([COURTOIS, GABRIEL, RODRI].sort());
    expect(queries.some(q => q.includes('fc26_player_id'))).toBe(false);
    const gk = players.find(p => p.external_id === COURTOIS)!;
    expect(gk.metadata).toMatchObject({ database: 'FC27', attributeSet: 'GK', sourceId: '192119', gkStats: { div: 87 } });
    expect(players.find(p => p.external_id === RODRI)!.metadata).toMatchObject({ database: 'FC27', attributeSet: 'OUTFIELD' });
    expect(gk.image_url).toContain('p192119.png');
  });
});

describe('FC27 HTTP API', () => {
  async function api() {
    const fc27 = await loadFc27();
    const { app } = await buildApp({ authService: new StaticTokenAuthService(new Map([['host', { userId: 'host' }]])), fc27, logger: false });
    return app;
  }
  const auth = { authorization: 'Bearer host' };
  it('requires authentication', async () => {
    const app = await api();
    expect((await app.inject({ url: '/api/fc27/status' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/fc27/players' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/fc27/import' })).statusCode).toBe(401);
    await app.close();
  });
  it('reports status, searches and exposes the detail attributes of one player', async () => {
    const app = await api();
    const status = (await app.inject({ url: '/api/fc27/status', headers: auth })).json();
    expect(status).toMatchObject({ total: 169, goalkeepers: 18, maxTeamsForMinSquad: 15, minSquadSize: 11, pricing: { lowMaxOvr: 83, midMaxOvr: 88 } });
    expect(status.lastImport).toMatchObject({ imported: 169 });
    expect((await app.inject({ url: '/api/fc27/status?minSquadSize=18', headers: auth })).json().maxTeamsForMinSquad).toBe(9);
    const gks = (await app.inject({ url: '/api/fc27/players?group=GK&limit=50', headers: auth })).json();
    expect(gks.total).toBe(18);
    expect(gks.players.every((p: { attributeSet: string; stats: object }) => p.attributeSet === 'GK' && Object.keys(p.stats).length === 0)).toBe(true);
    const one = (await app.inject({ url: `/api/fc27/players/${encodeURIComponent(COURTOIS)}`, headers: auth })).json();
    expect(one.player).toMatchObject({ id: COURTOIS, basePriceCr: 5 });
    expect(one.player.attributes.gkdiving).toBe(87);
    expect((await app.inject({ url: '/api/fc27/players/fc27:1', headers: auth })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/fc27/players/192119', headers: auth })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/fc27/players?bogus=1', headers: auth })).statusCode).toBe(400);
    const preview = (await app.inject({ url: '/api/players?source=FC27&search=rodri', headers: auth })).json();
    expect(preview.players.map((p: { id: string }) => p.id)).toContain(RODRI);
    const imported = await app.inject({ method: 'POST', url: '/api/fc27/import', headers: auth, payload: {} });
    expect(imported.statusCode).toBe(200);
    expect(imported.json().imported).toBe(169);
    expect((await app.inject({ method: 'POST', url: '/api/fc27/import', headers: auth, payload: { path: '/etc/passwd' } })).statusCode).toBe(400);
    await app.close();
  });
  it('returns 503 when the catalog is not configured', async () => {
    const { app } = await buildApp({ authService: new StaticTokenAuthService(new Map([['host', { userId: 'host' }]])), logger: false });
    expect((await app.inject({ url: '/api/fc27/status', headers: auth })).statusCode).toBe(503);
    expect((await app.inject({ url: '/api/players?source=FC27', headers: auth })).statusCode).toBe(503);
    await app.close();
  });
});

describe('FC26 and FC27 separation', () => {
  it('never shares ids, so a numeric sofifa id cannot select a player of the other database', async () => {
    const fc27 = await loadFc27();
    const fc26 = await loadFc26();
    const ids26 = new Set((await fc26.list()).map(p => p.id));
    const players27: Player[] = await fc27.list();
    expect(players27.every(p => !ids26.has(p.id) && !ids26.has(p.sourceId!))).toBe(true);
    expect(await fc27.get('231747')).toBeNull();
    expect(await fc26.get(MBAPPE)).toBeNull();
  });
});
