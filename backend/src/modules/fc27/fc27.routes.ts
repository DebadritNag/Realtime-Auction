import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DomainError } from '../../domain/errors.js';
import { toCr } from '../../domain/money.js';
import { FC27_LOW_MAX_OVR, FC27_MID_MAX_OVR } from '../../domain/pricing.js';
import type { Player } from '../../domain/types.js';
import { publicPlayer } from '../teams/team.service.js';
import { maxTeamsForMinSquad, type Fc27Catalog } from './fc27.catalog.js';
/** Full FC27 player view for catalog screens: the shared DTO plus the detail attributes that are kept out of room events. */
export const fc27CatalogPlayer = (p: Player) => ({ ...publicPlayer(p), ...(p.attributes ? { attributes: p.attributes } : {}) });
/** FC27 catalog status, search and import. Paths come from server configuration only; clients never supply any. */
export function registerFc27Routes(app: FastifyInstance, catalog: Fc27Catalog | undefined): void {
  const need = (): Fc27Catalog => {
    if (!catalog) throw new DomainError('FC27_UNAVAILABLE', 'FC27 database is not configured on this server.', 503);
    return catalog;
  };
  app.get('/api/fc27/status', async request => {
    const { minSquadSize } = z.object({ minSquadSize: z.coerce.number().int().min(1).max(50).default(11) }).strict().parse(request.query);
    const c = need();
    const stats = await c.stats();
    return { ...stats, minSquadSize, maxTeamsForMinSquad: maxTeamsForMinSquad(stats.total, minSquadSize),
      pricing: { lowMaxOvr: FC27_LOW_MAX_OVR, midMaxOvr: FC27_MID_MAX_OVR }, lastImport: c.lastReport() };
  });
  app.get('/api/fc27/players', async request => {
    const query = z.object({
      search: z.string().trim().max(100).optional(),
      potId: z.string().min(1).max(100).optional(),
      group: z.enum(['ALL', 'GK', 'CB', 'FB', 'CM', 'CDM', 'CMID', 'CAM', 'WM', 'ST', 'W']).default('ALL'),
      offset: z.coerce.number().int().min(0).default(0),
      limit: z.coerce.number().int().min(1).max(500).default(200),
    }).strict().parse(request.query);
    const c = need();
    const [found, stats] = await Promise.all([c.search({ query: query.search, potId: query.potId, group: query.group, offset: query.offset, limit: query.limit }), c.stats()]);
    return { total: found.total, catalogTotal: stats.total, offset: query.offset, pots: Object.keys(stats.byPot), players: found.players.map(fc27CatalogPlayer) };
  });
  app.get('/api/fc27/players/:id', async request => {
    const { id } = z.object({ id: z.string().regex(/^fc27:\d{1,12}$/) }).parse(request.params);
    const player = await need().get(id);
    if (!player) throw new DomainError('PLAYER_NOT_FOUND', 'Player is not in the FC27 database.', 404);
    return { player: { ...fc27CatalogPlayer(player), basePriceCr: toCr(player.basePriceUnits) } };
  });
  app.post('/api/fc27/import', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async request => {
    z.object({}).strict().parse(request.body ?? {});
    return need().importAll();
  });
}
