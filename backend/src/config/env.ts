import { z } from 'zod';

const envSchema = z.object({
  NEGOTIATION_DIALOGUE_PROVIDER:z.enum(['template','groq','custom']).default('template'),
  GROQ_API_KEY:z.string().optional(),
  GROQ_MODEL:z.string().regex(/^[a-zA-Z0-9_./:-]{1,120}$/).default('openai/gpt-oss-20b'),
  NEGOTIATION_DIALOGUE_URL:z.string().url().optional(),
  NEGOTIATION_DIALOGUE_API_KEY:z.string().optional(),
  // ---- Server
  PORT:             z.coerce.number().int().min(1).max(65535).default(4000),
  HOST:             z.string().default('0.0.0.0'),       // 0.0.0.0 required for Render/Railway
  NODE_ENV:         z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_ORIGIN:  z.string().default('http://localhost:3000'),
  LOG_LEVEL:        z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),

  // ---- Live auction storage; Manager Mode uses DATABASE_URL.
  // Defaults to postgres in production and file elsewhere (resolved in readEnvironment).
  STORAGE:  z.enum(['memory', 'file', 'postgres']).optional(),
  // Days after which an untouched LOBBY room is deleted; 0 disables cleanup.
  LIVE_ROOM_LOBBY_TTL_DAYS: z.coerce.number().int().min(0).default(14),
  DATA_DIR: z.string().default('./data'),
  // Number of reverse-proxy hops to trust for request.ip (Render = 1). Defaults to 1 in production, else 0.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
  // Explicit opt-in to non-durable live-room storage in production.
  ALLOW_EPHEMERAL_STORAGE: z.enum(['true','false']).default('false'),

  // ---- Authentication (jwt or development only)
  AUTH_MODE:       z.enum(['jwt', 'development']).default('jwt'),
  JWT_SECRET:      z.string().optional(),
  JWT_JWKS_URL:    z.string().url().optional(),
  JWT_ISSUER:      z.string().optional(),
  JWT_AUDIENCE:    z.string().optional(),
  DEV_AUTH_TOKENS: z.string().optional(),

  // ---- Supabase (used by Fastify for server-side DB calls)
  SUPABASE_URL:              z.string().url().optional(),
  SUPABASE_ANON_KEY:         z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  DATABASE_URL:              z.string().optional(),
  // ---- FC26 CSV database (server-side paths; never supplied by clients)
  FC26_DATA_DIR:             z.string().min(1).optional(),
  FC26_CSV_GK:               z.string().min(1).optional(),
  FC26_CSV_CB:               z.string().min(1).optional(),
  FC26_CSV_FULLBACKS:        z.string().min(1).optional(),
  FC26_CSV_MID:              z.string().min(1).optional(),
  FC26_CSV_ATT:              z.string().min(1).optional(),
  FC26_CSV_UNDERDOG:         z.string().min(1).optional(),
  FC26_TOP_RATING_THRESHOLD: z.coerce.number().int().min(50).max(99).default(90),
  // ---- FC27 CSV database (server-side paths; never supplied by clients). Default: <repo>/FC 27 dataset
  FC27_DATA_DIR:             z.string().min(1).optional(),
  FC27_CSV_ATT:              z.string().min(1).optional(),
  FC27_CSV_DEF:              z.string().min(1).optional(),
  FC27_CSV_GK:               z.string().min(1).optional(),
  FC27_CSV_MID:              z.string().min(1).optional(),

});

export type Env = ReturnType<typeof readEnvironment>;

export function readEnvironment(input: NodeJS.ProcessEnv = process.env) {
  const env = envSchema.parse(input);

  if (env.AUTH_MODE === 'development' && env.NODE_ENV === 'production')
    throw new Error('Development authentication is forbidden in production.');

  if (env.NODE_ENV === 'production' && !env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required in production.');

  if (env.NODE_ENV === 'production' && !env.DATABASE_URL)
    throw new Error('DATABASE_URL is required in production.');

  if(env.NODE_ENV==='production'&&env.NEGOTIATION_DIALOGUE_URL&&!env.NEGOTIATION_DIALOGUE_URL.startsWith('https://')) throw new Error('Production dialogue endpoint requires HTTPS.');
  const origins = env.FRONTEND_ORIGIN.split(',')
    .map((v) => v.trim().replace(/\/+$/, '')); // strip accidental trailing slashes
  for (const origin of origins)
    if (new URL(origin).origin !== origin)
      throw new Error(`FRONTEND_ORIGIN must contain exact origins (no path). Bad value: "${origin}"`);

  if (env.NODE_ENV === 'production' && env.JWT_JWKS_URL && !env.JWT_JWKS_URL.startsWith('https://'))
    throw new Error('Production JWKS requires HTTPS.');

  const STORAGE = env.STORAGE ?? (env.NODE_ENV === 'production' ? 'postgres' : 'file');
  if (STORAGE === 'postgres' && !env.DATABASE_URL)
    throw new Error('DATABASE_URL is required when STORAGE=postgres.');
  if (env.NODE_ENV === 'production' && STORAGE !== 'postgres' && env.ALLOW_EPHEMERAL_STORAGE !== 'true')
    throw new Error('STORAGE=' + STORAGE + ' loses live rooms on restart; use STORAGE=postgres or set ALLOW_EPHEMERAL_STORAGE=true.');
  const TRUST_PROXY_HOPS = env.TRUST_PROXY_HOPS ?? (env.NODE_ENV === 'production' ? 1 : 0);
  return { ...env, STORAGE, TRUST_PROXY_HOPS, origins };
}
