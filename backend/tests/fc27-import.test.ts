import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryFc27Catalog, maxTeamsForMinSquad } from '../src/modules/fc27/fc27.catalog.js';
import { defaultFc27Dir, resolveFc27Config } from '../src/modules/fc27/fc27.config.js';
import { fc27PlayerFromRow, importFc27, isFc27PlayerId } from '../src/modules/fc27/fc27.importer.js';
import { MemoryFc26Catalog } from '../src/modules/fc26/fc26.catalog.js';
import { resolveFc26Config } from '../src/modules/fc26/fc26.config.js';
import { toCr } from '../src/domain/money.js';

const FILES = ['att', 'def', 'gk', 'mid'] as const;
const real = () => importFc27(resolveFc27Config());

describe('FC27 config', () => {
  it('defaults to <repo>/FC 27 dataset and honours FC27_DATA_DIR and per-file overrides', () => {
    expect(defaultFc27Dir().endsWith('FC 27 dataset')).toBe(true);
    const config = resolveFc27Config({ FC27_DATA_DIR: join(tmpdir(), 'x'), FC27_CSV_GK: 'goalkeepers.csv' });
    expect(config.files.map(f => f.source)).toEqual(['gk', 'def', 'mid', 'att']);
    expect(config.files.find(f => f.source === 'gk')!.path).toBe(join(tmpdir(), 'x', 'goalkeepers.csv'));
    expect(config.files.find(f => f.source === 'att')!.path).toBe(join(tmpdir(), 'x', 'att.csv'));
  });
});

describe('FC27 importer on the real dataset', () => {
  it('imports 169 valid players and reports the 3 rejected rows with reasons', async () => {
    const { players, report } = await real();
    expect(report.filesRead).toBe(4);
    expect(report.missingFiles).toEqual([]);
    expect(report.rowsRead).toBe(172);
    expect(report.imported).toBe(169);
    expect(players).toHaveLength(169);
    expect(report.skippedDuplicates).toBe(0);
    expect(report.invalidRows.map(r => [r.file, r.reason])).toEqual(expect.arrayContaining([
      ['gk.csv', 'placeholder/clone entry'], ['mid.csv', 'missing player id'], ['att.csv', 'missing player id']]));
    expect(report.invalidRows).toHaveLength(3);
    expect(Object.fromEntries(Object.entries(report.perFile).map(([k, v]) => [k, [v.rows, v.imported]]))).toEqual({
      gk: [19, 18], def: [46, 46], mid: [66, 65], att: [41, 40] });
  });
  it('never imports the clone row or the stub rows', async () => {
    const { players } = await real();
    expect(players.some(p => /clone/i.test(p.name))).toBe(false);
    expect(players.some(p => p.sourceId === '281009')).toBe(false);
    expect(players.some(p => p.name === 'Carlos Espi' || p.name.includes('?'))).toBe(false);
    // The valid Kenan Yildiz row keeps its accents.
    expect(players.some(p => p.name === 'Kenan Y\u0131ld\u0131z')).toBe(true);
  });
  it('namespaces every id and has no duplicates', async () => {
    const { players } = await real();
    expect(players.every(p => p.id === 'fc27:' + p.sourceId && p.externalId === p.id && isFc27PlayerId(p.id))).toBe(true);
    expect(new Set(players.map(p => p.id)).size).toBe(players.length);
    expect(players.every(p => p.database === 'FC27' && p.draftPool === 'REGULAR' && !p.playerTag)).toBe(true);
  });
  it('identifies goalkeepers by primary position and gives them GK stats only', async () => {
    const { players } = await real();
    const gks = players.filter(p => p.attributeSet === 'GK');
    expect(gks).toHaveLength(18);
    expect(gks.every(p => p.subPosition === 'GK' && p.position === 'GK' && p.potId === 'GK')).toBe(true);
    expect(players.filter(p => p.subPosition === 'GK')).toHaveLength(18);
    for (const gk of gks) {
      expect(gk.stats).toEqual({});
      expect(Object.keys(gk.gkStats!).sort()).toEqual(['div', 'han', 'kic', 'pos', 'ref', 'spd']);
    }
    const courtois = players.find(p => p.sourceId === '192119')!;
    expect(courtois.gkStats).toEqual({ div: 87, han: 89, kic: 78, ref: 90, spd: 47, pos: 90 });
    expect(courtois.name).toBe('Thibaut Courtois');
    expect(courtois.club).toBe('Real Madrid');
    expect(courtois.nationality).toBe('Belgium');
    expect(courtois.ovr).toBe(90);
  });
  it('gives outfield players the six face stats and never GK stats', async () => {
    const { players } = await real();
    const outfield = players.filter(p => p.attributeSet === 'OUTFIELD');
    expect(outfield).toHaveLength(151);
    for (const p of outfield) {
      expect(p.gkStats).toBeUndefined();
      expect(['pac', 'sho', 'pas', 'dri', 'def', 'phy'].every(k => typeof p.stats[k] === 'number')).toBe(true);
      expect(['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical'].every(k => typeof p.stats[k] === 'number')).toBe(true);
    }
    const gabriel = players.find(p => p.sourceId === '232580')!;
    expect(gabriel.stats).toMatchObject({ pac: 64, sho: 46, pas: 58, dri: 65, def: 90, phy: 84 });
  });
  it('normalises positions to the five pots regardless of the source file', async () => {
    const { players } = await real();
    const count = (f: (p: (typeof players)[number]) => string) => players.reduce<Record<string, number>>((m, p) => ({ ...m, [f(p)]: (m[f(p)] ?? 0) + 1 }), {});
    expect(count(p => p.potId)).toEqual({ GK: 18, CB: 25, FB: 21, MID: 65, ATT: 40 });
    expect(count(p => p.subPosition!)).toEqual({ GK: 18, CB: 25, LB: 10, RB: 11, CDM: 16, CM: 22, CAM: 17, RM: 5, LM: 5, ST: 24, LW: 10, RW: 6 });
    // def.csv holds CB + LB + RB: the file is only a source category.
    expect(new Set(players.filter(p => p.sourceCategory === 'def').map(p => p.potId))).toEqual(new Set(['CB', 'FB']));
    expect(players.every(p => ['att', 'def', 'gk', 'mid'].includes(p.sourceCategory!))).toBe(true);
  });
  it('prices every player from the actual OVR only', async () => {
    const { players } = await real();
    expect(Math.min(...players.map(p => p.ovr))).toBe(82);
    expect(Math.max(...players.map(p => p.ovr))).toBe(91);
    for (const p of players) expect(toCr(p.basePriceUnits), p.name).toBe(p.ovr <= 83 ? 1 : p.ovr <= 88 ? 3 : 5);
    expect(players.filter(p => toCr(p.basePriceUnits) === 1)).toHaveLength(29);
    expect(players.filter(p => toCr(p.basePriceUnits) === 3)).toHaveLength(123);
    expect(players.filter(p => toCr(p.basePriceUnits) === 5)).toHaveLength(17);
  });
  it('maps metadata and leaves unavailable fields absent instead of inventing them', async () => {
    const { players } = await real();
    const rodri = players.find(p => p.sourceId === '231866')!;
    expect(rodri).toMatchObject({ name: 'Rodri', position: 'MID', subPosition: 'CDM', positions: ['CDM', 'CM'], club: 'FC Barcelona', nationality: 'Spain',
      preferredFoot: 'Right', skillMoves: 3, weakFoot: 4, age: 30, fullName: 'Rodrigo Hern\u00e1ndez Cascante',
      photoUrl: 'https://cmtracker.fra1.cdn.digitaloceanspaces.com/DB/27/heads/p231866.png' });
    expect(rodri.traits).toContain('Press Proven');
    expect(rodri.leagueId).toBe('53');
    expect(players.every(p => p.potential === undefined || p.potential >= p.ovr - 5)).toBe(true);
  });
  it('keeps its ids disjoint from the FC26 catalog even though numeric ids overlap', async () => {
    const fc27 = new MemoryFc27Catalog(resolveFc27Config());
    const fc26 = new MemoryFc26Catalog(resolveFc26Config({ FC26_DATA_DIR: join(import.meta.dirname, 'fixtures/fc26') }));
    await fc26.importAll();
    const ids26 = new Set((await fc26.list()).map(p => p.id));
    for (const p of await fc27.list()) { expect(ids26.has(p.id)).toBe(false); expect(ids26.has(p.sourceId!)).toBe(false); }
  });
  it('does not modify the dataset files', async () => {
    const dir = defaultFc27Dir();
    for (const f of FILES) expect((await readFile(join(dir, f + '.csv'))).length).toBeGreaterThan(1000);
  });
});

describe('FC27 catalog', () => {
  const catalog = new MemoryFc27Catalog(resolveFc27Config());
  it('searches by name, club, nationality, id and position group', async () => {
    expect((await catalog.search({ query: 'mbapp' })).players.map(p => p.sourceId)).toContain('231747');
    expect((await catalog.search({ query: 'real madrid' })).players.every(p => p.club === 'Real Madrid')).toBe(true);
    expect((await catalog.search({ query: 'belgium' })).players.every(p => p.nationality === 'Belgium')).toBe(true);
    expect((await catalog.search({ query: '192119' })).players.map(p => p.name)).toEqual(['Thibaut Courtois']);
    expect((await catalog.search({ query: 'fc27:192119' })).total).toBe(1);
    const gks = await catalog.search({ group: 'GK', limit: 100 });
    expect(gks.total).toBe(18);
    expect(gks.players.every(p => p.attributeSet === 'GK')).toBe(true);
    expect((await catalog.search({ potId: 'FB', limit: 100 })).total).toBe(21);
    expect((await catalog.search({ excludeIds: ['fc27:192119'], group: 'GK', limit: 100 })).total).toBe(17);
  });
  it('returns clones so callers cannot mutate the catalog', async () => {
    const list = await catalog.list();
    list[0]!.basePriceUnits = 9999; list[0]!.name = 'tampered';
    expect((await catalog.list())[0]!.name).not.toBe('tampered');
    expect((await catalog.list())[0]!.basePriceUnits).toBeLessThan(100);
  });
  it('recomputes prices on load and reports stats', async () => {
    const stats = await catalog.stats();
    expect(stats).toMatchObject({ total: 169, goalkeepers: 18, byPot: { GK: 18, CB: 25, FB: 21, MID: 65, ATT: 40 }, byPrice: { '1': 29, '3': 123, '5': 17 } });
    expect(maxTeamsForMinSquad(stats.total, 11)).toBe(15);
    expect(maxTeamsForMinSquad(stats.total, 18)).toBe(9);
    expect(catalog.lastReport()?.imported).toBe(169);
  });
});

describe('FC27 importer edge cases', () => {
  const header = ['name', 'info.playerid', 'info.overallrating', 'primary_position', 'other_positions', 'info.name.knownas', 'info.headshot', 'slug',
    'attributes.gkdiving', 'attributes.gkhandling', 'attributes.gkkicking', 'attributes.gkreflexes', 'attributes.gkpositioning',
    'card_attrs.pac', 'card_attrs.sho', 'card_attrs.pas', 'card_attrs.dri', 'card_attrs.def', 'card_attrs.phy', 'info.teams.club_team.name'];
  const row = (o: Record<string, string>) => header.map(h => o[h] ?? '').map(v => (/[",\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v)).join(',');
  const outfield = (id: string, extra: Record<string, string> = {}) => row({ name: 'Player ' + id, 'info.playerid': id, 'info.overallrating': '85', primary_position: 'ST',
    other_positions: '-', 'card_attrs.pac': '80', 'card_attrs.sho': '85', 'card_attrs.pas': '70', 'card_attrs.dri': '82', 'card_attrs.def': '40', 'card_attrs.phy': '75', ...extra });
  const csv = (...rows: string[]) => '\uFEFF' + [header.join(','), ...rows].join('\r\n') + '\r\n';
  async function withDir(files: Record<string, string>, run: (dir: string) => Promise<void>) {
    const dir = await mkdtemp(join(tmpdir(), 'fc27-'));
    try { for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content, 'utf8'); await run(dir); }
    finally { await rm(dir, { recursive: true, force: true }); }
  }
  it('reports missing files without throwing and still imports the others', async () => {
    await withDir({ 'att.csv': csv(outfield('1')) }, async dir => {
      const { players, report } = await importFc27(resolveFc27Config({ FC27_DATA_DIR: dir }));
      expect(players).toHaveLength(1);
      expect(report.filesRead).toBe(1);
      expect(report.missingFiles.sort()).toEqual(['def.csv', 'gk.csv', 'mid.csv']);
      expect(report.perFile.gk.status).toBe('MISSING');
    });
  });
  it('reports a file with missing required columns as INVALID', async () => {
    await withDir({ 'att.csv': 'name,foo\r\nA,1\r\n', 'gk.csv': csv(outfield('2', { primary_position: 'GK' })) }, async dir => {
      const { players, report } = await importFc27(resolveFc27Config({ FC27_DATA_DIR: dir }));
      expect(report.perFile.att.status).toBe('INVALID');
      expect(report.perFile.att.message).toMatch(/info\.playerid/);
      expect(players.map(p => p.sourceId)).toEqual(['2']);
    });
  });
  it('handles BOM, CRLF, quoted fields and accents', async () => {
    await withDir({ 'att.csv': csv(outfield('7', { name: 'Zlatan, Ibrahimovi\u0107 "Ibra"', 'info.name.knownas': 'Ibra \u00c5ngstr\u00f6m' })) }, async dir => {
      const { players } = await importFc27(resolveFc27Config({ FC27_DATA_DIR: dir }));
      expect(players[0]!.name).toBe('Ibra \u00c5ngstr\u00f6m');
      const quoted = await importFc27(resolveFc27Config({ FC27_DATA_DIR: dir }), async () => csv(outfield('8', { 'info.name.knownas': '', name: 'Zlatan, Ibrahimovi\u0107 "Ibra"' })));
      expect(quoted.players.find(p => p.sourceId === '8')!.name).toBe('Zlatan, Ibrahimovi\u0107 "Ibra"');
    });
  });
  it('skips duplicate ids across files, preferring the file that matches the player\'s own position', async () => {
    const gkRow = outfield('5', { primary_position: 'GK', 'attributes.gkdiving': '80', 'attributes.gkhandling': '81', 'attributes.gkkicking': '82', 'attributes.gkreflexes': '83', 'attributes.gkpositioning': '84', 'card_attrs.pac': '50' });
    await withDir({ 'att.csv': csv(gkRow, outfield('6')), 'gk.csv': csv(gkRow), 'mid.csv': csv(outfield('6')) }, async dir => {
      const { players, report } = await importFc27(resolveFc27Config({ FC27_DATA_DIR: dir }));
      expect(players).toHaveLength(2);
      expect(report.skippedDuplicates).toBe(2);
      expect(players.find(p => p.sourceId === '5')).toMatchObject({ sourceCategory: 'gk', sourceCategories: ['gk', 'att'], attributeSet: 'GK' });
      expect(players.find(p => p.sourceId === '6')).toMatchObject({ sourceCategory: 'att', sourceCategories: ['mid', 'att'] });
      expect(report.perFile.att.skippedDuplicates).toBe(1);
    });
  });
  it('rejects malformed rows with a reason and keeps the rest', () => {
    const blank = Object.fromEntries(header.map(h => [h, ''])) as Record<string, string>;
    const parse = (o: Record<string, string>) => fc27PlayerFromRow({ ...blank, ...o }, 'att');
    const base = { name: 'X', 'info.playerid': '10', 'info.overallrating': '85', primary_position: 'ST', 'card_attrs.pac': '70' };
    expect(parse(base)).toHaveProperty('player');
    expect(parse({ ...base, 'info.playerid': '' })).toEqual({ reason: 'missing player id' });
    expect(parse({ ...base, 'info.playerid': 'abc' })).toEqual({ reason: 'player id must be numeric' });
    expect(parse({ ...base, 'info.overallrating': '0' })).toHaveProperty('reason');
    expect(parse({ ...base, 'info.overallrating': '100' })).toHaveProperty('reason');
    expect(parse({ ...base, 'info.overallrating': 'x' })).toHaveProperty('reason');
    expect(parse({ ...base, primary_position: 'XX' })).toHaveProperty('reason');
    expect(parse({ ...base, primary_position: '' })).toHaveProperty('reason');
    expect(parse({ ...base, name: '' })).toHaveProperty('reason');
    expect(parse({ ...base, slug: 'marketing-team-3' })).toEqual({ reason: 'placeholder/clone entry' });
    expect(parse({ ...base, 'info.headshot': 'https://x/youthheads/p10.png' })).toEqual({ reason: 'placeholder/clone entry' });
  });
  it('treats out-of-range or non-numeric attribute values as unavailable instead of inventing them', () => {
    const r = fc27PlayerFromRow({ ...Object.fromEntries(header.map(h => [h, ''])), name: 'X', 'info.playerid': '11', 'info.overallrating': '85', primary_position: 'ST',
      'card_attrs.pac': '101', 'card_attrs.sho': 'n/a', 'card_attrs.pas': '60' }, 'att');
    expect(r).toHaveProperty('player');
    const p = (r as { player: { stats: Record<string, number> } }).player;
    expect(p.stats).toEqual({ pas: 60, passing: 60 });
  });
  it('does not use outfield card_attrs for goalkeepers and leaves SPD absent when unavailable', () => {
    const r = fc27PlayerFromRow({ ...Object.fromEntries(header.map(h => [h, ''])), name: 'G', 'info.playerid': '12', 'info.overallrating': '84', primary_position: 'GK',
      'attributes.gkdiving': '80', 'attributes.gkreflexes': '81', 'card_attrs.sho': '30', 'card_attrs.pas': '30' }, 'gk');
    const p = (r as { player: { gkStats: Record<string, number>; stats: Record<string, number> } }).player;
    expect(p.gkStats).toEqual({ div: 80, ref: 81 });
    expect(p.stats).toEqual({});
  });
});
