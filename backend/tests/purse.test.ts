import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveRemainingUnits, archiveSpentUnits, maxAffordableUnits, remainingPurseCr, remainingPurseLakhs, spendSplit } from '../src/domain/purse.js';
import { remainingBudget } from '../src/modules/auction/budget.service.js';
import { loadCrestManifest } from '../src/modules/crest/crest.catalog.js';
import { crestFixture } from './crest-helpers.js';
import { fixture } from './helpers.js';
import { roomState } from '../src/modules/rooms/room-state.js';

const team = (extra: Record<string, unknown> = {}) => ({ startingBudgetUnits: 200, spentUnits: 0, ...extra });
describe('purse helper', () => {
  it('100 Cr minus a 1.20 Cr crest leaves 98.80 Cr and 197 affordable units', () => {
    const t = team({ crestSpentLakhs: 120 });
    expect(remainingPurseLakhs(t)).toBe(9880);
    expect(remainingPurseCr(t)).toBe(98.8);
    expect(maxAffordableUnits(9880)).toBe(197);
    expect(remainingBudget(t as never)).toBe(197);
    expect(spendSplit(t)).toEqual({ initialLakhs: 10000, crestLakhs: 120, playerLakhs: 0, remainingLakhs: 9880 });
  });
  it('player and crest spend combine; pending retention is subtracted', () => {
    expect(remainingPurseLakhs(team({ spentUnits: 30, crestSpentLakhs: 55 }), 30)).toBe(10000 - 55 - 3000);
  });
  it('archive split rounds crest spend up so spent plus remaining equals the starting units', () => {
    for (const crest of [0, 5, 50, 55, 120, 9495]) {
      const t = team({ spentUnits: 10, crestSpentLakhs: crest });
      expect(archiveSpentUnits(t) + archiveRemainingUnits(t)).toBe(200);
    }
  });
  it('crest OFF teams (undefined fields) match the old arithmetic', () => {
    const t = team({ spentUnits: 37 });
    expect(remainingBudget(t as never)).toBe(163);
    expect(archiveSpentUnits(t)).toBe(37);
    expect(archiveRemainingUnits(t)).toBe(163);
  });
});
describe('crest manifest', () => {
  it('has 15 unique placeholder crests at 50 Lakhs and matches the frontend copy', () => {
    const m = loadCrestManifest();
    expect(m.crests).toHaveLength(15);
    expect(new Set(m.crests.map(c => c.id)).size).toBe(15);
    expect(m.crests.every(c => c.placeholder && c.image.startsWith('/crests/'))).toBe(true);
    const frontend = resolve(import.meta.dirname, '../../frontend/public/crests');
    expect(readFileSync(resolve(import.meta.dirname, '../data/crests/manifest.json'), 'utf8')).toBe(readFileSync(resolve(frontend, 'manifest.json'), 'utf8'));
    for (const c of m.crests) expect(() => readFileSync(resolve(frontend, c.image.replace('/crests/', '')))).not.toThrow();
  });
});
describe('crest settings', () => {
  it('defaults OFF and exposes no crest state', async () => {
    const f = await fixture();
    const room = await f.state();
    expect(room.settings.crestAuction).toEqual({ enabled: false, crestCount: 12 });
    expect(roomState(room, 'alice', 1).crestAuction).toBeNull();
    expect(room.crestAuction).toBeUndefined();
  });
  it('toggle persists and every member sees the same setting; only the host can change it', async () => {
    const f = await fixture();
    await expect(f.command('UPDATE_SETTINGS', 'alice', { settings: { crestAuction: { enabled: true, crestCount: 10 } } })).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    await f.command('UPDATE_SETTINGS', 'host', { settings: { crestAuction: { enabled: true, crestCount: 10 } } });
    for (const user of ['host', 'alice', 'bob']) expect(roomState(await f.state(), user, 1).settings.crestAuction).toEqual({ enabled: true, crestCount: 10 });
    expect(roomState(await f.state(), 'alice', 1).crestAuction).toMatchObject({ enabled: true, phase: 'LOBBY', inventoryPreview: { crests: expect.any(Array) } });
    expect(roomState(await f.state(), 'alice', 1).crestAuction!.inventoryPreview!.crests).toHaveLength(10);
  });
  it('crestCount outside 10..15 is rejected', async () => {
    const f = await fixture();
    for (const crestCount of [9, 16]) await expect(f.command('UPDATE_SETTINGS', 'host', { settings: { crestAuction: { enabled: true, crestCount } } })).rejects.toThrow();
    for (const crestCount of [10, 15]) await f.command('UPDATE_SETTINGS', 'host', { settings: { crestAuction: { enabled: true, crestCount } } });
  });
  it('settings lock once the crest auction starts and stay locked in the player auction', async () => {
    const f = await crestFixture();
    await f.start();
    await expect(f.command('UPDATE_SETTINGS', 'host', { settings: { crestAuction: { enabled: false, crestCount: 12 } } })).rejects.toMatchObject({ code: 'CREST_SETTINGS_LOCKED' });
    await expect(f.rooms.updateSettings(f.room.code, 'host', { playerTimerSeconds: 30 })).rejects.toMatchObject({ code: 'CREST_SETTINGS_LOCKED' });
  });
  it('the frozen inventory is not changed by later manifest edits', async () => {
    const f = await crestFixture();
    await f.start();
    const before = JSON.stringify((await f.crest()).crests);
    const { setCrestManifestForTests, loadCrestManifest: load } = await import('../src/modules/crest/crest.catalog.js');
    const edited = structuredClone(load()); edited.crests[0]!.name = 'Renamed Crest'; edited.crests[0]!.image = '/crests/other.svg';
    setCrestManifestForTests(edited);
    try { expect(JSON.stringify((await f.crest()).crests)).toBe(before); } finally { setCrestManifestForTests(null); }
  });
});

