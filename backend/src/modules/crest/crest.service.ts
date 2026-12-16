import { randomUUID } from 'node:crypto';
import type { CrestLot, Room, RoomCrestAuction, Team } from '../../domain/types.js';
import { requireThat } from '../../domain/errors.js';
import { isUnclaimed } from '../../domain/legacy-restore.js';
import { CREST_BASE_LAKHS, CREST_INCREMENT_LAKHS, LAKHS_PER_UNIT, lakhsToCr, remainingPurseCr, remainingPurseLakhs } from '../../domain/purse.js';
import type { PendingEvent } from '../rooms/room.manager.js';
import { retentionPhase } from '../retention/retention.service.js';
import { getRequiredReserve } from '../auction/budget.service.js';
import { loadCrestManifest } from './crest.catalog.js';
import { crestDecisionOf, pendingTeams } from './crest.decision.js';

/** Crest phases live inside room.status === 'LOBBY' (like retention) until PLAYER_AUCTION. */
export const crestEnabled = (room: Room): boolean => room.settings.crestAuction.enabled;
export const crestPhase = (room: Room) => room.crestAuction?.phase ?? 'LOBBY';
/** True while the crest auction, buyback or completion overview owns the room. */
export const crestPhaseActive = (room: Room): boolean => ['CREST_AUCTION', 'CREST_BUYBACK', 'CREST_COMPLETE'].includes(crestPhase(room));
export const crestLive = (room: Room): boolean => ['CREST_AUCTION', 'CREST_BUYBACK'].includes(crestPhase(room));

/** All settings (including crest) are frozen once the crest auction has started. */
export function assertCrestSettingsUnlocked(room: Room): void {
  requireThat(crestPhase(room) === 'LOBBY', 'CREST_SETTINGS_LOCKED', 'Settings are locked once the crest auction has started.', 409);
}
export function requireCrestOpenForMembership(room: Room): void {
  requireThat(crestPhase(room) === 'LOBBY', 'CREST_PHASE_ACTIVE', 'Membership is locked once the crest auction has started.', 409);
}
export function requireCrestNotStarted(room: Room): void {
  requireThat(crestPhase(room) === 'LOBBY', 'CREST_PHASE_ACTIVE', 'Retention is closed once the crest auction has started.', 409);
}
const ensure = (room: Room): RoomCrestAuction => {
  requireThat(room.crestAuction, 'CREST_PHASE_INVALID', 'Crest auction has not started.', 409);
  return room.crestAuction;
};
const lotOf = (c: RoomCrestAuction, id: string): CrestLot => c.crests.find(x => x.id === id)!;
/** Teams that may bid or join buyback: only those without a final decision. */
export const eligibleTeams = (room: Room): Team[] => pendingTeams(room);
export const minimumNextCrestBidLakhs = (c: RoomCrestAuction): number | null =>
  c.active ? (c.active.highestBidderTeamId ? c.active.currentBidLakhs + CREST_INCREMENT_LAKHS : c.active.currentBidLakhs) : null;
/** Largest crest bid a team may place right now (purse minus the minimum-squad reserve). */
export const maximumCrestBidLakhs = (room: Room, team: Team): number =>
  Math.max(0, remainingPurseLakhs(team) - getRequiredReserve(team, room.settings, false) * LAKHS_PER_UNIT);

export function startCrestAuction(room: Room, now: number, events: PendingEvent[], transitionDelayMs: number): void {
  requireThat(room.status === 'LOBBY', 'INVALID_STATE', 'Crest auction can only start from the lobby.', 409);
  requireThat(crestEnabled(room), 'CREST_NOT_ENABLED', 'Crest auction is not enabled for this auction.', 409);
  requireThat(crestPhase(room) === 'LOBBY', 'CREST_PHASE_INVALID', 'Crest auction has already started.', 409);
  requireThat(['OFF', 'FINALIZED'].includes(retentionPhase(room)), 'RETENTION_NOT_FINALIZED', 'Finalize player retentions before starting the crest auction.', 409);
  requireThat(room.teams.length >= room.settings.minimumParticipants, 'NOT_ENOUGH_PARTICIPANTS', 'Not enough participants.');
  requireThat(!room.teams.some(isUnclaimed), 'RESTORE_TEAMS_UNCLAIMED', 'Every restored team needs a manager before the auction can start.', 409);
  const { crests } = loadCrestManifest();
  // The inventory is always the full manifest (exactly 10 real crests); settings.crestCount is kept only so older rooms still load.
  const count = crests.length;
  // Frozen copy: later manifest edits never change this room.
  const lots: CrestLot[] = crests.slice(0, count).map((c, i) => ({ id: c.id, name: c.name, imagePath: c.image, placeholder: c.placeholder,
    basePriceLakhs: CREST_BASE_LAKHS, order: i + 1, status: 'AVAILABLE', ownerTeamId: null, finalPriceLakhs: null, buyback: false }));
  for (const team of room.teams) { team.crestId = null; team.crestSpentLakhs = 0; }
  room.crestAuction = { phase: 'CREST_AUCTION', crests: lots, queue: lots.map(l => l.id), active: null, nextCrestAt: null, bids: [], purchases: [],
    inventoryProcessed: false, buyback: 'NONE', startedAt: now, decisions: [] };
  events.push({ type: 'CREST_AUCTION_STARTED', payload: { total: lots.length, basePriceLakhs: CREST_BASE_LAKHS } });
  activateNext(room, events, now, transitionDelayMs);
}

function activateNext(room: Room, events: PendingEvent[], now: number, transitionDelayMs: number): void {
  const c = ensure(room);
  // Nobody can bid when every team already decided: close the remaining lots without a wait.
  if (c.queue.length && eligibleTeams(room).length === 0) {
    for (const id of c.queue) { const lot = lotOf(c, id); lot.status = 'UNSOLD'; lot.resolvedAt = now; events.push({ type: 'CREST_UNSOLD', payload: { crestId: id } }); }
    c.queue = [];
  }
  const id = c.queue.shift();
  if (!id) { finishQueue(room, events, now); return; }
  const lot = lotOf(c, id);
  lot.status = 'LIVE';
  c.active = { crestId: id, activationId: randomUUID(), currentBidLakhs: lot.basePriceLakhs, highestBidderTeamId: null, startedAt: now,
    endsAt: now + room.settings.playerTimerSeconds * 1000, biddingOpen: true, lastBidAt: null, bidCount: 0 };
  c.nextCrestAt = null;
  events.push({ type: 'CREST_STARTED', payload: { crest: { ...lot }, basePriceLakhs: lot.basePriceLakhs, endsAt: c.active.endsAt, activationId: c.active.activationId,
    buyback: lot.buyback } });
  void transitionDelayMs;
}

/** The queue is empty: the initial pass reports inventory processed, the buyback pass ends the buyback. Completes only when no team is pending. */
function finishQueue(room: Room, events: PendingEvent[], now: number): void {
  const c = ensure(room);
  c.active = null; c.nextCrestAt = null;
  if (c.phase === 'CREST_BUYBACK') {
    c.buyback = 'ENDED'; c.phase = 'CREST_AUCTION';
    events.push({ type: 'CREST_BUYBACK_ENDED', payload: { reason: 'COMPLETED' } });
    maybeComplete(room, events, now);
    return;
  }
  c.inventoryProcessed = true;
  const unsold = c.crests.filter(l => l.status === 'UNSOLD').length;
  const eligible = eligibleTeams(room).length;
  events.push({ type: 'CREST_INVENTORY_PROCESSED', payload: { unsoldCount: unsold, eligibleTeamCount: eligible } });
  maybeComplete(room, events, now);
}
/** Completes the crest phase only when every team has decided; otherwise the room stays in CREST_AUCTION so pending teams can still skip. */
function maybeComplete(room: Room, events: PendingEvent[], now: number): void {
  if (pendingTeams(room).length === 0) complete(room, events, now);
}
/** After a skip: with nobody left to bid, settle the live lot UNSOLD at once, close the queue and complete. */
function afterDecisionChange(room: Room, events: PendingEvent[], now: number, delayMs: number): void {
  const c = ensure(room);
  if (pendingTeams(room).length > 0) return;
  if (c.active) resolveActive(room, events, now);
  if (c.queue.length || !c.inventoryProcessed || c.phase === 'CREST_BUYBACK') activateNext(room, events, now, delayMs);
  else maybeComplete(room, events, now);
}
function complete(room: Room, events: PendingEvent[], now: number): void {
  const c = ensure(room);
  c.phase = 'CREST_COMPLETE'; c.active = null; c.queue = []; c.nextCrestAt = null; c.completedAt = now;
  events.push({ type: 'CREST_AUCTION_COMPLETED', payload: { owners: c.crests.filter(l => l.status === 'SOLD').map(l => ({ crestId: l.id, teamId: l.ownerTeamId, priceLakhs: l.finalPriceLakhs })) } });
}

/** Settles the live lot: highest bid wins, otherwise UNSOLD. Re-checks ownership so a crest or team is never assigned twice. */
function resolveActive(room: Room, events: PendingEvent[], now: number): void {
  const c = ensure(room);
  const active = c.active!;
  active.biddingOpen = false;
  const lot = lotOf(c, active.crestId);
  lot.resolvedAt = now;
  if (active.highestBidderTeamId) {
    const team = room.teams.find(t => t.id === active.highestBidderTeamId)!;
    requireThat(team && crestDecisionOf(room, team) === 'PENDING' && lot.ownerTeamId === null, 'CREST_ALREADY_OWNED', 'Crest or team is already assigned.', 409);
    requireThat(remainingPurseLakhs(team) >= active.currentBidLakhs, 'INVALID_STATE', 'Winner purse invalid.', 409);
    lot.status = 'SOLD'; lot.ownerTeamId = team.id; lot.finalPriceLakhs = active.currentBidLakhs;
    team.crestId = lot.id; team.crestSpentLakhs = (team.crestSpentLakhs ?? 0) + active.currentBidLakhs;
    c.purchases.push({ id: randomUUID(), crestId: lot.id, teamId: team.id, priceLakhs: active.currentBidLakhs, bidCount: active.bidCount, at: now,
      via: c.phase === 'CREST_BUYBACK' ? 'BUYBACK' : 'AUCTION' });
    events.push({ type: 'CREST_SOLD', payload: { crestId: lot.id, teamId: team.id, priceLakhs: active.currentBidLakhs,
      remainingBudgetCr: remainingPurseCr(team), crestSpentCr: lakhsToCr(team.crestSpentLakhs) } },
      { type: 'TEAM_UPDATED', payload: { teamId: team.id } },
      { type: 'BUDGET_UPDATED', payload: { teamId: team.id, spentCr: team.spentUnits / 2, crestSpentCr: lakhsToCr(team.crestSpentLakhs), remainingBudgetCr: remainingPurseCr(team) } });
  } else {
    lot.status = 'UNSOLD';
    events.push({ type: 'CREST_UNSOLD', payload: { crestId: lot.id } });
  }
  c.active = null;
}
/** After a lot settles: schedule the next lot (or finish) so the timer service can advance without the host. */
function planNext(room: Room, events: PendingEvent[], now: number, delayMs: number): void {
  const c = ensure(room);
  if (c.queue.length && eligibleTeams(room).length > 0) { c.nextCrestAt = now + delayMs; return; }
  activateNext(room, events, now, delayMs);
}

export function placeCrestBid(room: Room, team: Team, amountLakhs: number, crestId: string | undefined, now: number, events: PendingEvent[]): void {
  const c = room.crestAuction;
  requireThat(room.status === 'LOBBY' && c && crestLive(room), 'CREST_PHASE_INVALID', 'Crest bidding is not open.', 409);
  const active = c.active;
  requireThat(active && lotOf(c, active.crestId).status === 'LIVE', 'NO_ACTIVE_CREST', 'No crest is being auctioned.', 409);
  requireThat(active.biddingOpen && now < active.endsAt, 'TIMER_EXPIRED', 'Bidding has closed.');
  if (crestId !== undefined) requireThat(crestId === active.crestId, 'STALE_STATE', 'Active crest changed.', 409);
  requireThat(!team.crestId, 'CREST_ALREADY_OWNED', 'Your team already owns a crest.', 409);
  requireThat(crestDecisionOf(room, team) !== 'SKIPPED', 'CREST_TEAM_SKIPPED', 'Your team skipped the crest auction.', 409);
  requireThat(active.highestBidderTeamId !== team.id, 'ALREADY_HIGHEST_BIDDER', 'You already hold the highest bid.');
  requireThat(Number.isSafeInteger(amountLakhs) && amountLakhs >= CREST_BASE_LAKHS && (amountLakhs - CREST_BASE_LAKHS) % CREST_INCREMENT_LAKHS === 0,
    'INVALID_INCREMENT', 'Crest bids must be 50 Lakhs plus a multiple of 5 Lakhs.', 400, { minimumNextBidLakhs: minimumNextCrestBidLakhs(c) });
  const minimum = minimumNextCrestBidLakhs(c)!;
  requireThat(amountLakhs >= minimum, 'BID_TOO_LOW', 'Bid is below the next allowed bid.', 400, { minimumNextBidLakhs: minimum });
  requireThat(amountLakhs <= remainingPurseLakhs(team), 'INSUFFICIENT_BUDGET', 'Bid exceeds remaining purse.');
  requireThat(amountLakhs <= maximumCrestBidLakhs(room, team), 'SQUAD_RESERVE_REQUIRED', 'Reserve funds for the remaining minimum squad.');
  active.currentBidLakhs = amountLakhs; active.highestBidderTeamId = team.id; active.lastBidAt = now; active.bidCount++;
  c.bids.push({ id: randomUUID(), crestId: active.crestId, teamId: team.id, amountLakhs, at: now });
  if (room.settings.antiSnipingEnabled && active.endsAt - now <= room.settings.antiSnipingThresholdSeconds * 1000) {
    active.endsAt = now + room.settings.antiSnipingResetSeconds * 1000;
    events.push({ type: 'CREST_TIMER_EXTENDED', payload: { crestId: active.crestId, endsAt: active.endsAt } });
  }
  events.push({ type: 'CREST_BID_UPDATED', payload: { crestId: active.crestId, amountLakhs, highestBidderTeamId: team.id,
    minimumNextBidLakhs: amountLakhs + CREST_INCREMENT_LAKHS, endsAt: active.endsAt, bidCount: active.bidCount } });
}

function requireBuybackPreconditions(room: Room): RoomCrestAuction {
  const c = ensure(room);
  requireThat(c.phase === 'CREST_AUCTION' && c.inventoryProcessed && !c.active && c.buyback === 'NONE', 'CREST_PHASE_INVALID',
    'Buyback is only available once every crest has been auctioned.', 409);
  requireThat(c.crests.some(l => l.status === 'UNSOLD') && eligibleTeams(room).length > 0, 'NO_UNSOLD_CRESTS', 'There is nothing to buy back.', 409);
  return c;
}
export function startCrestBuyback(room: Room, now: number, events: PendingEvent[], delayMs: number): void {
  const c = requireBuybackPreconditions(room);
  c.phase = 'CREST_BUYBACK'; c.buyback = 'ACTIVE';
  c.queue = c.crests.filter(l => l.status === 'UNSOLD').map(l => l.id);
  for (const id of c.queue) { const lot = lotOf(c, id); lot.buyback = true; delete lot.resolvedAt; }
  events.push({ type: 'CREST_BUYBACK_STARTED', payload: { crestIds: [...c.queue], eligibleTeamIds: eligibleTeams(room).map(t => t.id) } });
  activateNext(room, events, now, delayMs);
}
export function skipCrestBuyback(room: Room, now: number, events: PendingEvent[]): void {
  const c = requireBuybackPreconditions(room);
  c.buyback = 'SKIPPED';
  events.push({ type: 'CREST_BUYBACK_SKIPPED', payload: {} });
  maybeComplete(room, events, now);
}
export function endCrestBuyback(room: Room, now: number, events: PendingEvent[]): void {
  const c = ensure(room);
  requireThat(c.phase === 'CREST_BUYBACK' && c.buyback === 'ACTIVE', 'CREST_PHASE_INVALID', 'No buyback is running.', 409);
  // Honor an accepted high bid on the live lot; everything else stays unsold.
  if (c.active) resolveActive(room, events, now);
  for (const id of c.queue) { const lot = lotOf(c, id); lot.status = 'UNSOLD'; }
  c.queue = []; c.buyback = 'ENDED'; c.phase = 'CREST_AUCTION'; c.nextCrestAt = null;
  events.push({ type: 'CREST_BUYBACK_ENDED', payload: { reason: 'HOST_ENDED' } });
  maybeComplete(room, events, now);
}
/** A pending team declines the crest auction. Idempotent for an already skipped team; no purse change, no crest. */
export function skipCrest(room: Room, team: Team, now: number, events: PendingEvent[], delayMs: number): void {
  const c = room.crestAuction;
  requireThat(room.status === 'LOBBY' && c && crestLive(room), 'CREST_PHASE_INVALID', 'Crests can only be skipped while the crest auction is running.', 409);
  requireThat(!team.crestId, 'CREST_ALREADY_OWNED', 'Your team already owns a crest.', 409);
  if (crestDecisionOf(room, team) === 'SKIPPED') return;
  requireThat(c.active?.highestBidderTeamId !== team.id, 'CREST_SKIP_WHILE_HIGHEST', 'You hold the highest bid on the live crest and cannot skip.', 409);
  (c.decisions ??= []).push({ id: randomUUID(), teamId: team.id, status: 'SKIPPED', via: 'SKIP', at: now });
  events.push({ type: 'CREST_TEAM_SKIPPED', payload: { teamId: team.id, via: 'SKIP', pendingCount: pendingTeams(room).length } });
  afterDecisionChange(room, events, now, delayMs);
}
/** Host administrative action: every pending team becomes SKIPPED, unprocessed lots become UNSOLD and the crest phase completes. */
export function forceCompleteCrest(room: Room, now: number, events: PendingEvent[]): void {
  const c = room.crestAuction;
  requireThat(room.status === 'LOBBY' && c && crestLive(room), 'CREST_PHASE_INVALID', 'The crest auction is not running.', 409);
  requireThat(!c.active, 'CREST_LOT_LIVE', 'Wait for the live crest to settle before force-completing.', 409);
  const pending = pendingTeams(room);
  requireThat(pending.length > 0, 'CREST_NOTHING_PENDING', 'Every team has already decided.', 409);
  const list = (c.decisions ??= []);
  for (const t of pending) {
    list.push({ id: randomUUID(), teamId: t.id, status: 'SKIPPED', via: 'FORCE_COMPLETED', at: now });
    events.push({ type: 'CREST_TEAM_SKIPPED', payload: { teamId: t.id, via: 'FORCE_COMPLETED', pendingCount: pendingTeams(room).length } });
  }
  for (const id of c.queue) {
    const lot = lotOf(c, id);
    if (lot.status !== 'UNSOLD') { lot.status = 'UNSOLD'; lot.resolvedAt = now; events.push({ type: 'CREST_UNSOLD', payload: { crestId: id } }); }
  }
  c.queue = []; c.inventoryProcessed = true;
  if (c.buyback === 'ACTIVE') { c.buyback = 'ENDED'; c.phase = 'CREST_AUCTION'; events.push({ type: 'CREST_BUYBACK_ENDED', payload: { reason: 'FORCE_COMPLETED' } }); }
  complete(room, events, now);
}
/** Validates the host may leave the crest phase; the engine performs the player-auction start in the same mutation. */
export function assertReadyForPlayerAuction(room: Room): void {
  const c = room.crestAuction;
  requireThat(c && c.phase === 'CREST_COMPLETE' && !c.active && c.buyback !== 'ACTIVE', 'CREST_NOT_COMPLETE',
    'Finish the crest auction and any buyback before continuing.', 409);
  requireThat(pendingTeams(room).length === 0, 'CREST_DECISIONS_PENDING', 'Every team must buy or skip a crest before continuing.', 409);
}
export function markPlayerAuctionPhase(room: Room, now: number, events: PendingEvent[]): void {
  const c = ensure(room);
  c.phase = 'PLAYER_AUCTION'; c.playerAuctionAt = now;
  events.push({ type: 'PLAYER_AUCTION_PHASE_STARTED', payload: { roomCode: room.code } });
}

/** Timer entry: settles an expired lot or activates the next one. Returns false when nothing was due (stale timer). */
export function onCrestDue(room: Room, activationId: string | null, now: number, events: PendingEvent[], delayMs: number): boolean {
  const c = room.crestAuction;
  if (room.status !== 'LOBBY' || !c || !crestLive(room)) return false;
  if (activationId !== null) {
    if (c.active?.activationId !== activationId || c.active.endsAt > now) return false;
    resolveActive(room, events, now);
    planNext(room, events, now, delayMs);
    return true;
  }
  if (!c.active && c.nextCrestAt !== null && c.nextCrestAt <= now) { activateNext(room, events, now, delayMs); return true; }
  return false;
}
export const crestDelayMs = (room: Room): number => room.settings.transitionDelaySeconds * 1000;
/** The host closed the room mid-crest-auction: nothing may stay live. */
export function closeCrestAuction(room: Room): void {
  const c = room.crestAuction;
  if (!c) return;
  if (c.active) { const lot = lotOf(c, c.active.crestId); lot.status = 'UNSOLD'; c.active = null; }
  for (const id of c.queue) { const lot = lotOf(c, id); if (lot.status === 'AVAILABLE') lot.status = 'UNSOLD'; }
  c.queue = []; c.nextCrestAt = null;
}
