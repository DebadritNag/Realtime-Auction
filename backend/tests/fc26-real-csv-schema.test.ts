import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveFc26Config } from '../src/modules/fc26/fc26.config.js';
import { buildFc26Records, readFc26Files } from '../src/modules/fc26/fc26.importer.js';
// The boot import upserts these exact records with `insert ... on conflict (fc26_player_id) do update`. Every row must satisfy the
// football_players CHECK constraints (read from the hosted schema) and ids must be unique inside the statement, otherwise
// Postgres rejects the whole transaction (23514 / 21000).
const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST'];
const POTS = ['GK', 'CB', 'FB', 'MID', 'ATT'];
const inRange = (v: number | undefined, lo: number, hi: number) => v === undefined || (v >= lo && v <= hi);
describe('real FC26 CSVs against the football_players schema', () => {
  it('produces upsert rows that satisfy every CHECK constraint with unique ids', async () => {
    const config = resolveFc26Config({ FC26_DATA_DIR: fileURLToPath(new URL('../../', import.meta.url)) });
    const read = await readFc26Files(config);
    expect(read.missingFiles).toEqual([]);
    const records = buildFc26Records(read.entries, config.topRatingThreshold);
    expect(records.length).toBeGreaterThan(200);
    expect(new Set(records.map(r => r.player.id)).size).toBe(records.length);
    for (const { player: p } of records) {
      const label = p.id + ' ' + p.name;
      expect(POSITIONS, label).toContain(p.subPosition ?? p.position);
      expect(POTS, label).toContain(p.potId);
      expect(inRange(p.ovr, 1, 99), label).toBe(true);
      expect(inRange(p.age, 14, 50), label + ' age ' + p.age).toBe(true);
      expect(['REGULAR', 'UNDERDOG']).toContain(p.draftPool);
      expect(p.basePriceUnits, label).toBeGreaterThanOrEqual(0);
      for (const v of Object.values(p.stats)) expect(inRange(v, 0, 99), label).toBe(true);
      expect(['Left', 'Right', 'Both', undefined], label).toContain(p.preferredFoot);
      expect(() => JSON.stringify(records.find(r => r.player.id === p.id)!.metadata)).not.toThrow();
    }
  });
});
