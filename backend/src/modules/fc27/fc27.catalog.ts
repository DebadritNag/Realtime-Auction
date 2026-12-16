import type { Player } from '../../domain/types.js';
import { fc27BasePriceUnits } from '../../domain/pricing.js';
import { toCr } from '../../domain/money.js';
import { matchesPositionGroup, type PositionGroup } from '../fc26/fc26.positions.js';
import type { Fc27Config } from './fc27.config.js';
import { importFc27, type Fc27ImportReport } from './fc27.importer.js';
export interface Fc27SearchQuery { query?: string; group?: PositionGroup; potId?: string; offset?: number; limit?: number; excludeIds?: Iterable<string> }
export interface Fc27SearchResult { total: number; players: Player[] }
export interface Fc27Stats { total: number; goalkeepers: number; byPot: Record<string, number>; byPrice: Record<string, number> }
/** Smallest pool an FC27 auction can run with: every team must be able to reach the minimum squad. */
export const maxTeamsForMinSquad = (poolSize: number, minSquadSize: number): number => Math.floor(poolSize / Math.max(1, minSquadSize));
export interface Fc27Catalog {
  importAll(): Promise<Fc27ImportReport>;
  /** No-op kept for symmetry with the FC26 catalog: the FC27 files are static, so there is nothing to refresh. */
  refresh(maxAgeMs?: number): Promise<void>;
  list(): Promise<Player[]>;
  get(id: string): Promise<Player | null>;
  search(query: Fc27SearchQuery): Promise<Fc27SearchResult>;
  stats(): Promise<Fc27Stats>;
  lastReport(): Fc27ImportReport | null;
}
const haystack = (p: Player): string => [p.name, p.fullName, p.club, p.nationality, p.id, p.sourceId, ...(p.positions ?? [])].filter(Boolean).join(' ').toLowerCase();
/** Prices are always recomputed from the actual OVR; whatever a loaded record carries is never trusted. */
const normalize = (p: Player): Player => ({ ...p, database: 'FC27', draftPool: 'REGULAR', basePriceUnits: fc27BasePriceUnits({ overall: p.ovr }) });
/** In-memory FC27 catalog. It never touches Postgres or the FC26 catalog; ids are namespaced (`fc27:<id>`). */
export class MemoryFc27Catalog implements Fc27Catalog {
  private cache: { players: Player[]; byId: Map<string, Player>; index: Map<string, string> } | null = null;
  private report: Fc27ImportReport | null = null;
  private loading: Promise<Fc27ImportReport> | null = null;
  constructor(private readonly config: Fc27Config, private readonly readFile?: (path: string) => Promise<string>) {}
  async importAll(): Promise<Fc27ImportReport> {
    // Concurrent callers share one import; the cache is swapped only after the new data is complete.
    this.loading ??= importFc27(this.config, this.readFile).then(({ players, report }) => {
      const sorted = players.map(normalize).sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      this.cache = { players: sorted, byId: new Map(sorted.map(p => [p.id, p])), index: new Map(sorted.map(p => [p.id, haystack(p)])) };
      this.report = report;
      return report;
    }).finally(() => { this.loading = null; });
    return structuredClone(await this.loading);
  }
  private async ensure() {
    if (!this.cache) await this.importAll();
    return this.cache!;
  }
  async refresh(): Promise<void> { /* static files */ }
  lastReport(): Fc27ImportReport | null { return this.report ? structuredClone(this.report) : null; }
  async list(): Promise<Player[]> { return structuredClone((await this.ensure()).players); }
  async get(id: string): Promise<Player | null> { const p = (await this.ensure()).byId.get(id); return p ? structuredClone(p) : null; }
  async search(q: Fc27SearchQuery): Promise<Fc27SearchResult> {
    const { players, index } = await this.ensure();
    const tokens = (q.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const excluded = new Set(q.excludeIds ?? []);
    const matches = players.filter(p => !excluded.has(p.id) && (!q.potId || p.potId === q.potId)
      && matchesPositionGroup(p.positions ?? [p.subPosition ?? p.position], q.group ?? 'ALL') && tokens.every(t => index.get(p.id)!.includes(t)));
    const offset = q.offset ?? 0;
    return { total: matches.length, players: structuredClone(matches.slice(offset, offset + (q.limit ?? 50))) };
  }
  async stats(): Promise<Fc27Stats> {
    const { players } = await this.ensure();
    const byPot: Record<string, number> = {}; const byPrice: Record<string, number> = {};
    for (const p of players) { byPot[p.potId] = (byPot[p.potId] ?? 0) + 1; const price = String(toCr(p.basePriceUnits)); byPrice[price] = (byPrice[price] ?? 0) + 1; }
    return { total: players.length, goalkeepers: players.filter(p => p.attributeSet === 'GK').length, byPot, byPrice };
  }
}
