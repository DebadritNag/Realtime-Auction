/** Test-owned snapshot builder for the crest room. It only shapes data the way the backend DTO does; no rules are decided here besides the viewer flags the server would send. */
import manifest from '../public/crests/manifest.json';

export const TEAMS = [
  { id: 't1', name: 'Alpha FC' }, { id: 't2', name: 'Beta FC' }, { id: 't3', name: 'Gamma FC' }, { id: 't4', name: 'Delta FC' },
];
export const CRESTS = manifest.crests;
export const START_LAKHS = 10000;

const teamDTO = (t, spentLakhs) => ({
  id: t.id, userId: 'u-' + t.id, name: t.name, startingBudgetCr: 100, spentCr: 0, remainingBudgetCr: (START_LAKHS - spentLakhs) / 100, playerIds: [], playersOwned: 0,
  maximumPermittedBidCr: 100, minimumSquadMet: false, managerUsername: 'mgr_' + t.id, crestEnabled: true, initialPurseCr: 100, crestSpentCr: spentLakhs / 100, playerSpentCr: 0,
});

/**
 * spec: { phase, viewer, host, count, lots: {crestId: {status, owner?, price?, buyback?}}, active: {crestId, bid, by, remainingMs, bidCount},
 *         activity: [...], inventoryProcessed, buyback }
 */
export function build(spec = {}) {
  const now = Date.now();
  const count = spec.count ?? 10;
  const phase = spec.phase ?? 'CREST_AUCTION';
  const viewer = spec.viewer ?? 't1';
  const lots = CRESTS.slice(0, count).map((c, i) => {
    const o = spec.lots?.[c.id] ?? {};
    const live = spec.active?.crestId === c.id;
    return { id: c.id, name: c.name, imagePath: c.image, placeholder: false, order: i + 1, basePriceLakhs: 50,
      status: live ? 'LIVE' : o.status ?? 'AVAILABLE', ownerTeamId: o.owner ?? null, finalPriceLakhs: o.price ?? null, buyback: o.buyback === true };
  });
  const spent = Object.fromEntries(TEAMS.map((t) => [t.id, 0]));
  const crestOf = {};
  for (const l of lots) if (l.status === 'SOLD' && l.ownerTeamId) { spent[l.ownerTeamId] += l.finalPriceLakhs; crestOf[l.ownerTeamId] = l.id; }
  const a = spec.active;
  const activeDTO = a ? {
    crestId: a.crestId, activationId: 'act-' + a.crestId, currentBidLakhs: a.bid ?? 50, currentBidCr: (a.bid ?? 50) / 100, highestBidderTeamId: a.by ?? null,
    minimumNextBidLakhs: a.by ? (a.bid ?? 50) + 5 : 50, endsAt: now + (a.remainingMs ?? 12000), remainingTimeMs: a.remainingMs ?? 12000, biddingOpen: true, bidCount: a.bidCount ?? (a.by ? 1 : 0), startedAt: now - 3000,
    buyback: phase === 'CREST_BUYBACK' } : null;
  const live = phase === 'CREST_AUCTION' || phase === 'CREST_BUYBACK';
  const remaining = (id) => START_LAKHS - spent[id];
  const eligible = (id) => live && !crestOf[id];
  const me = remaining(viewer);
  const nextMin = activeDTO ? activeDTO.minimumNextBidLakhs : 50;
  const canBid = !!(activeDTO && !crestOf[viewer] && activeDTO.highestBidderTeamId !== viewer && nextMin <= me);
  const teams = TEAMS.map((t) => ({ ...teamDTO(t, spent[t.id]), crestId: crestOf[t.id] ?? null,
    crest: crestOf[t.id] ? { id: crestOf[t.id], name: lots.find((l) => l.id === crestOf[t.id]).name, imagePath: lots.find((l) => l.id === crestOf[t.id]).imagePath, placeholder: false } : null }));
  const crestAuction = {
    enabled: true, crestCount: count, baseCrestPriceLakhs: 50, incrementLakhs: 5, phase, inventoryProcessed: spec.inventoryProcessed ?? false, buyback: spec.buyback ?? 'NONE',
    inventoryPreview: null, inventory: lots, active: activeDTO, nextCrestAt: null,
    teams: TEAMS.map((t) => ({ teamId: t.id, crestId: crestOf[t.id] ?? null, crestSpentLakhs: spent[t.id], crestSpentCr: spent[t.id] / 100, remainingPurseCr: remaining(t.id) / 100,
      eligible: eligible(t.id), isHighest: activeDTO?.highestBidderTeamId === t.id })),
    viewer: { teamId: viewer, ownCrestId: crestOf[viewer] ?? null, canBid, maximumPermittedBidLakhs: me },
    recentBids: [], activity: (spec.activity ?? []).map((e, i) => ({ id: 'a' + i, at: now - i * 1000, ...e })),
    overview: { owners: lots.filter((l) => l.status === 'SOLD').map((l) => ({ crestId: l.id, teamId: l.ownerTeamId, priceLakhs: l.finalPriceLakhs })),
      teamsWithoutCrest: TEAMS.filter((t) => !crestOf[t.id]).map((t) => t.id), unsoldCrestIds: lots.filter((l) => l.status === 'UNSOLD').map((l) => l.id) },
    startedAt: now - 60000, completedAt: null, playerAuctionAt: null,
  };
  return {
    room: { id: 'room-1', code: 'ABC234', auctionName: 'Champions Auction', createdAt: now }, roomId: 'room-1', roomCode: 'ABC234', status: spec.status ?? 'LOBBY',
    settings: { numberOfTeams: 4, minimumParticipants: 2, crestAuction: { enabled: true, crestCount: count } },
    host: { userId: 'u-' + (spec.host ?? 't1') }, teams, currentUserTeam: teams.find((t) => t.id === viewer), connectedUsers: teams.map((t) => t.userId),
    players: [], unsoldPlayers: [], soldPlayers: [], serverTime: now, sequence: spec.sequence ?? 1, crestAuction,
  };
}
