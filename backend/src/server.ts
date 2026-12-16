import { z } from 'zod';
import { buildApp } from './app.js';
import { readEnvironment } from './config/env.js';
import { JwtAuthService, StaticTokenAuthService } from './modules/auth-context/auth.service.js';
import { FileRoomRepository } from './repositories/file.js';
import { MemoryRoomRepository } from './repositories/memory.js';
import { PostgresLiveRoomRepository } from './repositories/postgres-live.js';
import type { RoomRepository } from './repositories/interfaces.js';
import { CatalogPlayerRepository } from './modules/players/player.service.js';
import { connectDatabase } from './repositories/postgres.js';
import { resolveFc26Config } from './modules/fc26/fc26.config.js';
import { PostgresPresenceStore } from './realtime/presence.js';
import { PostgresRetentionLedger } from './modules/retention/retention.ledger.js';
import { MemoryFc26Catalog, PostgresFc26Catalog, type Fc26Catalog } from './modules/fc26/fc26.catalog.js';
import { resolveFc27Config } from './modules/fc27/fc27.config.js';
import { MemoryFc27Catalog } from './modules/fc27/fc27.catalog.js';

const env = readEnvironment();

const authService =
  env.AUTH_MODE === 'development'
    ? new StaticTokenAuthService(
        new Map(
          Object.entries(
            z.record(
              z.object({
                userId: z.string().min(1).max(200),
                username: z.string().max(100).optional(),
              }).strict()
            ).parse(JSON.parse(env.DEV_AUTH_TOKENS ?? '{}'))
          )
        )
      )
    : new JwtAuthService({
        secret:   env.JWT_SECRET,
        jwksUrl:  env.JWT_JWKS_URL || (env.SUPABASE_URL ? env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/.well-known/jwks.json' : undefined),
        issuer:   z.string().min(1).parse(env.JWT_ISSUER || (env.SUPABASE_URL ? env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1' : undefined)),
        audience: z.string().min(1).parse(env.JWT_AUDIENCE || 'authenticated'),
      });

// Uses Postgres (DATABASE_URL) whenever available; falls back to in-memory only when DATABASE_URL is absent (local dev without DB).
const db = env.DATABASE_URL ? connectDatabase(env.DATABASE_URL) : null;

// -- FC26 CSV database -----------------------------------------------------
// Non-fatal boot import. Falls back to an in-memory catalog when the FC26 schema is not installed.
const fc26Config = resolveFc26Config(env);
let fc26: Fc26Catalog = db ? new PostgresFc26Catalog(db, fc26Config) : new MemoryFc26Catalog(fc26Config);
const importFc26 = async (catalog: Fc26Catalog) => {
  const report = await catalog.importAll();
  await catalog.stats();
  console.log(`[fc26] imported=${report.imported} skippedDuplicates=${report.skippedDuplicates} invalidRows=${report.invalidRows.length} missingFiles=${report.missingFiles.length}`);
};
try { await importFc26(fc26); }
catch (error) {
  const code = (error as { code?: string }).code;
  console.warn(`[fc26] ${code === 'FC26_SCHEMA_MISSING' ? 'schema missing; apply migration 20261001090000 (backend/scripts/apply-fc26-schema.mjs)' : 'database import failed'}; using in-memory catalog`);
  fc26 = new MemoryFc26Catalog(fc26Config);
  try { await importFc26(fc26); } catch { console.warn('[fc26] in-memory import failed; FC26 source unavailable'); }
}
// -- FC27 CSV database -----------------------------------------------------
// In-memory only (static files, ids namespaced as fc27:<id>); a missing dataset never blocks boot.
const fc27 = new MemoryFc27Catalog(resolveFc27Config(env));
try {
  const report = await fc27.importAll();
  console.log(`[fc27] imported=${report.imported} skippedDuplicates=${report.skippedDuplicates} invalidRows=${report.invalidRows.length} missingFiles=${report.missingFiles.length}`);
} catch { console.warn('[fc27] import failed; FC27 source unavailable'); }
const liveRepository=env.STORAGE==='postgres'&&db?new PostgresLiveRoomRepository(db):null;
if(liveRepository){
  try{await liveRepository.assertReady();console.log('[auction] storage=postgres');}
  catch(error){
    const missing=(error as {code?:string}).code==='42P01';
    console.error(missing?'[auction] FATAL: table public.live_room_snapshots is missing; apply migration 20261003090000_live_room_snapshots.sql before starting.':'[auction] FATAL: live room storage is unreachable.');
    process.exit(1);
  }
}
const auctionRepository:RoomRepository=liveRepository??(env.STORAGE==='file'?new FileRoomRepository(env.DATA_DIR):new MemoryRoomRepository());
if(!liveRepository){console.log('[auction] storage='+env.STORAGE+' nodeEnv='+env.NODE_ENV);if(env.NODE_ENV==='production')console.error('[auction] WARNING: live rooms are ephemeral (ALLOW_EPHEMERAL_STORAGE=true); a restart loses active auctions.');}
const retentionLedger = db ? new PostgresRetentionLedger(db) : undefined;
const presenceStore = db ? new PostgresPresenceStore(db) : undefined;
const { app } = await buildApp({
  presenceStore,
  retentionLedger,
  database: db??undefined,
  authService,
  origins: env.origins,
  logLevel: env.LOG_LEVEL,
  repository: auctionRepository,
  playerRepository: await CatalogPlayerRepository.fromDefaultPool(),
  fc26,
  fc27,
});

retentionLedger?.setLogger(app.log);
presenceStore?.setWarn(message => app.log.warn(message));
if(liveRepository&&env.LIVE_ROOM_LOBBY_TTL_DAYS>0){
  // Only LOBBY rooms untouched for the TTL are deleted. The first run is delayed, never at startup.
  const purge=()=>{liveRepository.purgeStale(env.LIVE_ROOM_LOBBY_TTL_DAYS).then(n=>{if(n>0)app.log.info({purged:n},'Purged abandoned lobby rooms');}).catch(()=>app.log.warn('Lobby cleanup failed'));};
  const first=setTimeout(purge,60_000);first.unref();
  const every=setInterval(purge,6*60*60_000);every.unref();
  app.addHook('onClose',async()=>{clearTimeout(first);clearInterval(every);});
}
if(db)app.addHook('onClose',async()=>{await db.end();});

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    void app.close()
      .then(() => { process.exitCode = 0; })
      .catch(() => { process.exitCode = 1; });
  });

// PORT: Render/Railway inject $PORT at runtime.
// HOST: must be 0.0.0.0 on Render so the platform can route traffic in.
const port = Number(process.env.PORT ?? env.PORT);
const host = process.env.HOST ?? env.HOST;   // env.HOST defaults to '0.0.0.0'

try {
  await app.listen({ port, host });
} catch {
  app.log.fatal('Server failed to start');
  process.exitCode = 1;
  await app.close();
}
