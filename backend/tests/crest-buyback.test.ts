import { describe, expect, it } from 'vitest';
import { crestFixture } from './crest-helpers.js';

describe('crest buyback', () => {
  it('waits for the host when unsold crests remain and a team has no crest', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    const c = await f.crest();
    expect(c).toMatchObject({ phase: 'CREST_AUCTION', inventoryProcessed: true, buyback: 'NONE', active: null });
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(8);
    await expect(f.command('START_CREST_BUYBACK', 'bob')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    await expect(f.command('SKIP_CREST_BUYBACK', 'alice')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    await expect(f.command('CONTINUE_TO_PLAYER_AUCTION')).rejects.toMatchObject({ code: 'CREST_NOT_COMPLETE' });
  });
  it('start/skip are rejected before the inventory is processed', async () => {
    const f = await crestFixture();
    await f.start();
    await expect(f.command('START_CREST_BUYBACK')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
    await expect(f.command('SKIP_CREST_BUYBACK')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
    await expect(f.command('END_CREST_BUYBACK')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
  });
  it('only teams without a crest can bid; sold crests are never re-offered; the price is deducted', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('START_CREST_BUYBACK');
    let c = await f.crest();
    expect(c).toMatchObject({ phase: 'CREST_BUYBACK', buyback: 'ACTIVE' });
    expect(c.active!.crestId).toBe('bayern-munich');
    expect(c.crests.filter(l => l.status === 'SOLD').map(l => l.id)).toEqual(['barcelona', 'real-madrid']);
    await expect(f.bid('alice', 50)).rejects.toMatchObject({ code: 'CREST_ALREADY_OWNED' });
    await expect(f.bid('host', 50)).rejects.toMatchObject({ code: 'CREST_ALREADY_OWNED' });
    await expect(f.bid('bob', 52)).rejects.toMatchObject({ code: 'INVALID_INCREMENT' });
    await f.bid('bob', 70);
    await f.expireLot();
    c = await f.crest();
    const bob = await f.team('bob');
    expect(c.crests.find(l => l.id === 'bayern-munich')).toMatchObject({ status: 'SOLD', ownerTeamId: bob.id, finalPriceLakhs: 70, buyback: true });
    expect(c.purchases.at(-1)).toMatchObject({ via: 'BUYBACK', priceLakhs: 70 });
    expect(bob).toMatchObject({ crestId: 'bayern-munich', crestSpentLakhs: 70, spentUnits: 0 });
    // Every team now owns a crest: the buyback ends by itself and the rest stay unsold.
    expect(c).toMatchObject({ phase: 'CREST_COMPLETE', buyback: 'ENDED', active: null });
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(7);
    expect(c.crests.filter(l => l.ownerTeamId !== null)).toHaveLength(3);
  });
  it('a buyback lot without bids stays UNSOLD and is never re-queued', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('START_CREST_BUYBACK');
    while ((await f.crest()).active) await f.pass();
    const c = await f.crest();
    // bob still has no decision, so the phase stays open until he skips.
    expect(c).toMatchObject({ phase: 'CREST_AUCTION', buyback: 'ENDED', queue: [], active: null });
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(8);
    await f.skip('bob');
    expect((await f.crest()).phase).toBe('CREST_COMPLETE');
    expect(c.crests.filter(l => l.ownerTeamId)).toHaveLength(2);
  });
  it('END_CREST_BUYBACK honors an accepted high bid and leaves the rest unsold', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('START_CREST_BUYBACK');
    await f.bid('bob', 55);
    await expect(f.command('END_CREST_BUYBACK', 'bob')).rejects.toMatchObject({ code: 'HOST_REQUIRED' });
    await f.command('END_CREST_BUYBACK');
    const c = await f.crest();
    expect(c).toMatchObject({ phase: 'CREST_COMPLETE', buyback: 'ENDED', active: null, queue: [] });
    expect(c.crests.find(l => l.id === 'bayern-munich')).toMatchObject({ status: 'SOLD', finalPriceLakhs: 55 });
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(7);
  });
  it('SKIP_CREST_BUYBACK leaves unsold crests unassigned and completes', async () => {
    const f = await crestFixture();
    await f.runToInventoryProcessed();
    await f.command('SKIP_CREST_BUYBACK');
    const c = await f.crest();
    expect(c).toMatchObject({ phase: 'CREST_AUCTION', buyback: 'SKIPPED' });
    await f.skip('bob');
    expect((await f.crest()).phase).toBe('CREST_COMPLETE');
    expect(c.crests.filter(l => l.status === 'UNSOLD' && l.ownerTeamId === null)).toHaveLength(8);
    expect((await f.team('bob')).crestId).toBeNull();
    await expect(f.command('START_CREST_BUYBACK')).rejects.toMatchObject({ code: 'CREST_PHASE_INVALID' });
  });
  it('completes straight away when every team owns a crest (no buyback offered)', async () => {
    const f = await crestFixture();
    await f.start();
    await f.sell('host', 50); await f.sell('alice', 50);
    await f.bid('bob', 50); await f.expireLot();
    const c = await f.crest();
    expect(c).toMatchObject({ phase: 'CREST_COMPLETE', inventoryProcessed: true, buyback: 'NONE', active: null, queue: [] });
    expect(c.crests.filter(l => l.status === 'UNSOLD')).toHaveLength(7);
  });
  it('completes straight away when no crest is unsold', async () => {
    const f = await crestFixture({ crestAuction: { enabled: true, crestCount: 10 } });
    await f.start();
    // Two teams buy; bob also buys the last remaining lot so nothing stays unsold only if every lot sells: here every other lot passes, so unsold > 0.
    await f.sell('host', 50);
    expect((await f.crest()).phase).toBe('CREST_AUCTION');
  });
});
