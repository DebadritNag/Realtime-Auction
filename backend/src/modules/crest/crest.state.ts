import type { Room, Team } from '../../domain/types.js';
import { CREST_BASE_LAKHS, CREST_INCREMENT_LAKHS, lakhsToCr, remainingPurseCr, remainingPurseLakhs } from '../../domain/purse.js';
import type { ActivityEntry } from '../rooms/room-state.js';
import { crestPreview, loadCrestManifest } from './crest.catalog.js';
import { crestDecisionOf, decisionCounts, pendingTeams, skipRecordOf } from './crest.decision.js';
import { crestLive, eligibleTeams, maximumCrestBidLakhs, minimumNextCrestBidLakhs } from './crest.service.js';

const ACTIVITY_LIMIT = 60;
/** Newest-first crest feed derived from persisted bids/purchases/lots, so it survives refresh and restart. */
export function crestActivity(room: Room): ActivityEntry[] {
  const c = room.crestAuction;
  if (!c) return [];
  const teamName = (id: string) => room.teams.find(t => t.id === id)?.name;
  const crestName = (id: string) => c.crests.find(l => l.id === id)?.name;
  const entries: ActivityEntry[] = [];
  for (const b of c.bids.slice(-ACTIVITY_LIMIT)) entries.push({ id: b.id, kind: 'CREST_BID', at: b.at, teamId: b.teamId, teamName: teamName(b.teamId),
    crestId: b.crestId, crestName: crestName(b.crestId), amountLakhs: b.amountLakhs, amountCr: lakhsToCr(b.amountLakhs) });
  for (const p of c.purchases.slice(-ACTIVITY_LIMIT)) entries.push({ id: p.id, kind: 'CREST_SOLD', at: p.at, teamId: p.teamId, teamName: teamName(p.teamId),
    crestId: p.crestId, crestName: crestName(p.crestId), amountLakhs: p.priceLakhs, amountCr: lakhsToCr(p.priceLakhs), detail: p.via });
  for (const l of c.crests) if (l.status === 'UNSOLD' && l.resolvedAt !== undefined)
    entries.push({ id: `crest-unsold-${l.id}-${l.resolvedAt}`, kind: 'CREST_UNSOLD', at: l.resolvedAt, crestId: l.id, crestName: l.name });
  for (const d of c.decisions ?? []) entries.push({ id: "crest-skip-${d.id}", kind: 'CREST_SKIPPED', at: d.at, teamId: d.teamId, teamName: teamName(d.teamId), detail: d.via });
  return entries.sort((a, b) => b.at - a.at).slice(0, ACTIVITY_LIMIT);
}

/** Crest room projection for one viewer; null when the feature is off. */
export function crestState(room: Room, viewer: Team, now: number) {
  if (!room.settings.crestAuction.enabled) return null;
  const c = room.crestAuction;
  const live = crestLive(room);
  const active = c?.active ?? null;
  const next = c ? minimumNextCrestBidLakhs(c) : null;
  const eligibleIds = new Set(eligibleTeams(room).map(t => t.id));
  const maxBid = c && live ? maximumCrestBidLakhs(room, viewer) : 0;
  const viewerDecision = crestDecisionOf(room, viewer);
  const canBid = !!(c && live && active && active.biddingOpen && now < active.endsAt && viewerDecision === 'PENDING' && active.highestBidderTeamId !== viewer.id
    && next !== null && next <= maxBid && next <= remainingPurseLakhs(viewer));
  const skipBlockedReason: string | null = !(c && live) ? 'CREST_PHASE_INVALID' : viewerDecision === 'PURCHASED' ? 'CREST_ALREADY_OWNED'
    : viewerDecision === 'SKIPPED' ? 'CREST_TEAM_SKIPPED' : active?.highestBidderTeamId === viewer.id ? 'CREST_SKIP_WHILE_HIGHEST' : null;
  const counts = decisionCounts(room);
  return {
    enabled: true, crestCount: c?.crests.length ?? loadCrestManifest().crests.length, baseCrestPriceLakhs: CREST_BASE_LAKHS, incrementLakhs: CREST_INCREMENT_LAKHS,
    phase: c?.phase ?? 'LOBBY', inventoryProcessed: c?.inventoryProcessed ?? false, buyback: c?.buyback ?? 'NONE',
    // Lobby preview comes from the editable manifest; once started the room's frozen copy is authoritative.
    inventoryPreview: c ? null : crestPreview(loadCrestManifest().crests.length),
    inventory: (c?.crests ?? []).map(l => ({ id: l.id, name: l.name, imagePath: l.imagePath, placeholder: l.placeholder, order: l.order,
      basePriceLakhs: l.basePriceLakhs, status: l.status, ownerTeamId: l.ownerTeamId, finalPriceLakhs: l.finalPriceLakhs, buyback: l.buyback })),
    active: c && active ? { crestId: active.crestId, activationId: active.activationId, currentBidLakhs: active.currentBidLakhs, currentBidCr: lakhsToCr(active.currentBidLakhs),
      highestBidderTeamId: active.highestBidderTeamId, minimumNextBidLakhs: next, endsAt: active.endsAt, remainingTimeMs: Math.max(0, active.endsAt - now),
      biddingOpen: active.biddingOpen, bidCount: active.bidCount, startedAt: active.startedAt, buyback: c.phase === 'CREST_BUYBACK' } : null,
    nextCrestAt: c?.nextCrestAt ?? null,
    teams: room.teams.map(t => ({ teamId: t.id, decision: crestDecisionOf(room, t), decisionVia: skipRecordOf(c, t.id)?.via ?? null, decisionAt: skipRecordOf(c, t.id)?.at ?? null, crestId: t.crestId ?? null, crestSpentLakhs: t.crestSpentLakhs ?? 0, crestSpentCr: lakhsToCr(t.crestSpentLakhs ?? 0),
      remainingPurseCr: remainingPurseCr(t), eligible: live && eligibleIds.has(t.id), isHighest: !!active && active.highestBidderTeamId === t.id })),
    viewer: { teamId: viewer.id, ownCrestId: viewer.crestId ?? null, canBid, maximumPermittedBidLakhs: maxBid, decision: viewerDecision, canSkip: skipBlockedReason === null, skipBlockedReason },
    recentBids: !c || !active ? [] : c.bids.filter(b => b.crestId === active.crestId).slice(-20).reverse().map(b => ({
      id: b.id, teamId: b.teamId, teamName: room.teams.find(t => t.id === b.teamId)?.name ?? '', amountLakhs: b.amountLakhs, at: b.at })),
    activity: crestActivity(room),
    overview: c ? { owners: c.crests.filter(l => l.status === 'SOLD').map(l => ({ crestId: l.id, teamId: l.ownerTeamId, priceLakhs: l.finalPriceLakhs })),
      teamsWithoutCrest: room.teams.filter(t => !t.crestId).map(t => t.id), counts, pendingTeamIds: pendingTeams(room).map(t => t.id),
      skippedTeamIds: room.teams.filter(t => crestDecisionOf(room, t) === 'SKIPPED').map(t => t.id),
      noCrestsLeft: counts.pending > 0 && c.crests.every(l => l.status === 'SOLD'),
      canContinue: c.phase === 'CREST_COMPLETE' && !c.active && c.buyback !== 'ACTIVE' && counts.pending === 0,
      canForceComplete: live && !c.active && counts.pending > 0, unsoldCrestIds: c.crests.filter(l => l.status === 'UNSOLD').map(l => l.id) } : null,
    startedAt: c?.startedAt ?? null, completedAt: c?.completedAt ?? null, playerAuctionAt: c?.playerAuctionAt ?? null,
  };
}
