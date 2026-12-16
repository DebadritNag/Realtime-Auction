import { expect } from 'vitest';
import type { RoomRepository } from '../src/repositories/interfaces.js';
import type { RoomSettings } from '../src/schemas/settings.js';
import { fixture } from './helpers.js';
/** Crest auction fixture: users host, alice, bob; 100 Cr purse; crest auction ON (10 crests); minSquadSize 1. */
export async function crestFixture(settings: Partial<RoomSettings> | Record<string, unknown> = {}, repository?: RoomRepository, playerCount = 2) {
  const f = await fixture({ startingBudgetCr: 100, minSquadSize: 1, maxSquadSize: 5, crestAuction: { enabled: true, crestCount: 10 }, ...settings } as never, repository, playerCount);
  const crest = async () => (await f.state()).crestAuction!;
  const bid = (user: string, amountLakhs: number, extra: Record<string, unknown> = {}, requestId?: string) => f.command('PLACE_CREST_BID', user, { amountLakhs, ...extra }, requestId);
  const expireLot = async () => { const c = await crest(); f.clock.value = Math.max(f.clock.value, c.active!.endsAt); await f.engine.onTimer(f.room.code, c.active!.activationId); };
  const advance = async () => { const c = await crest(); if (c.nextCrestAt !== null) { f.clock.value = Math.max(f.clock.value, c.nextCrestAt); await f.engine.onTimer(f.room.code, null); } };
  /** Sell the live lot to `user` at `lakhs`, then activate the next lot. */
  const sell = async (user: string, lakhs: number) => { await bid(user, lakhs); await expireLot(); await advance(); };
  /** Let the live lot expire without bids, then activate the next one. */
  const pass = async () => { await expireLot(); await advance(); };
  const skip = (user: string, requestId?: string) => f.command('SKIP_CREST', user, {}, requestId);
  const lot = async (id: string) => (await crest()).crests.find(l => l.id === id)!;
  const team = async (user: string) => (await f.state()).teams.find(t => t.userId === user)!;
  const start = () => f.command('START_CREST_AUCTION');
  /** host and alice buy barcelona/02, every other lot passes; bob stays without a crest. Ends with the inventory processed. */
  const runToInventoryProcessed = async () => {
    await start(); await sell('host', 100); await sell('alice', 120);
    while ((await crest()).active) await pass();
    expect((await crest()).inventoryProcessed).toBe(true);
  };
  return { ...f, crest, skip, bid, expireLot, advance, sell, pass, lot, team, start, runToInventoryProcessed };
}
export type CrestFixture = Awaited<ReturnType<typeof crestFixture>>;
