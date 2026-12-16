import type { RoomSettings } from '../schemas/settings.js';
export type RoomStatus = 'LOBBY' | 'STARTING' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CLOSED';
export type PlayerStatus = 'WAITING' | 'ACTIVE' | 'SOLD' | 'UNSOLD' | 'SKIPPED';
export interface AuthContext { userId: string; username?: string; expiresAt?: number }
export interface Player {
  externalId?: string;
  club?: string; nationality?: string; age?: number; preferredFoot?: string; photoUrl?: string;
  subPosition?: string; secondaryPositions?: string; league?: string; ratingTier?: string;
  id: string; name: string; position: 'GK' | 'DEF' | 'MID' | 'FWD' | 'ATT'; ovr: number;
  stats: Record<string, number>; basePriceUnits: number; potId: string;
  // FC26 database fields (optional: absent for the default FC24 pool and for old snapshots).
  fullName?: string; potential?: number; positions?: string[];
  draftPool?: 'REGULAR' | 'UNDERDOG'; playerTag?: 'UNDERDOG'; sourceCategory?: string; sourceCategories?: string[];
  // FC27 database fields (absent for the default pool and FC26). `database` is the catalog the player came from.
  // `attributeSet` decides which stat set is shown: GK players carry `gkStats` and an empty `stats`, outfield players carry `stats` only.
  database?: 'FC26' | 'FC27'; attributeSet?: 'OUTFIELD' | 'GK'; gkStats?: Record<string, number>;
  sourceId?: string; leagueId?: string; skillMoves?: number; weakFoot?: number; traits?: string[]; birthdate?: string;
  /** Detail attributes of the source dataset (outfield and goalkeeper), optional. */
  attributes?: Record<string, number>;
}
/** Metadata of a player added to a live auction. FOLLOW plays after all regular waiting players; HELD waits for the host. */
export interface PoolMeta {
  poolStatus: 'PENDING'; importBatchId: string; importedAt: number; importedBy: string;
  sourceFile: string; sourceCategory: string; release: 'FOLLOW' | 'HELD';
}
export interface AuctionPlayer extends Player { status: PlayerStatus; round: number; unsoldReason?: 'UNANIMOUS_SKIP'; poolMeta?: PoolMeta;
  /** Set on players restored from a snapshot; they start as SOLD and are never auctioned. */
  restoredFromSnapshot?: true; restoreSource?: 'FC26' | 'DEFAULT_POOL' | 'MANUAL' }
export interface PoolImportRowResult { row: number; playerId: string; name: string; code: string; reason: string }
export interface PoolImportBatch {
  batchId: string; contentHash: string; at: number; by: string; sourceKind: 'CSV' | 'FC26_DATABASE' | 'FC27_DATABASE' | 'DEFAULT_POOL';
  sourceFile: string; totalRecords: number; addedPlayerIds: string[]; addedRows: { row: number; playerId: string }[]; categoryCounts: Record<string, number>; heldCount: number;
  skipped: PoolImportRowResult[]; rejected: PoolImportRowResult[];
}
export interface Team {
  id: string; userId: string; managerUsername?: string; name: string; logoUrl?: string; logoEmoji?: string;
  startingBudgetUnits: number; spentUnits: number; playerIds: string[];
  // Restored rooms only: the host reserved this team for a registered user; only that user may claim it. reservedLabel is that user's display name.
  reservedUserId?: string; reservedLabel?: string;
  /** Crest auction (absent when off and on old snapshots). Crest spend is integer Lakhs and never part of spentUnits. */
  crestId?: string | null; crestSpentLakhs?: number;
}
export interface Bid { id: string; roomId: string; playerId: string; teamId: string; amountUnits: number; at: number; round: number }
export interface Purchase {
  id: string; playerId: string; teamId: string; priceUnits: number; bidCount: number; at: number; durationMs: number;
  // Absent on ordinary auction purchases and old snapshots.
  acquisitionType?: 'AUCTION' | 'RETENTION'; isRetained?: boolean;
  // Restored purchases carry priceUnits 0 (the restored purse is authoritative); the historical price, when known, is informational only.
  restoredFromSnapshot?: true; recordedPriceUnits?: number | null;
}
export type RetentionPhase = 'NOT_STARTED' | 'TEAM_SELECTING' | 'ALL_TEAMS_COMPLETED' | 'FINALIZED';
/** Player data frozen at selection time so announcements and lists do not depend on the catalog. */
export type RetentionSnapshot = Omit<Player, 'basePriceUnits'> & { basePriceUnits: number };
/** Confirmed retention. Optional fields are absent on picks written by the first (free-for-all) implementation. */
export interface RetentionPick {
  id: string; teamId: string; playerId: string; priceUnits: number; at: number; userId: string;
  turnId?: string; order?: number; confirmedAt?: number; confirmedBy?: string; snapshot?: RetentionSnapshot;
}
/** Unconfirmed selection of the active team. Never exposed to other viewers. */
export interface RetentionDraft { teamId: string; playerId: string; snapshot: RetentionSnapshot; at: number }
/** One completed team turn. `id` doubles as the announcement event id. */
export interface RetentionTurn {
  id: string; teamId: string; order: number; kind: 'RETAINED' | 'SKIPPED'; playerIds: string[];
  spentUnits: number; remainingUnits: number; nextTeamId: string | null; allCompleted: boolean; at: number; confirmedBy: string;
}
export interface RoomRetention {
  phase: RetentionPhase; picks: RetentionPick[]; finalizedAt?: number;
  order?: string[]; activeTeamId?: string | null; turns?: RetentionTurn[]; drafts?: RetentionDraft[];
  /** Announcement id for "all teams completed". */
  completion?: { id: string; at: number };
}
export interface ActiveAuction {
  skipVoterUserIds?: string[];
  playerId: string; currentBidUnits: number; highestBidderTeamId: string | null;
  startedAt: number; endsAt: number; biddingOpen: boolean; remainingTimeMs: number | null;
  lastBidAt: number | null; bidCount: number; activationId: string;
}
export interface CommandReceipt { fingerprint: string; sequence: number; expiresAt: number }
/** Legacy: creating a room from a restore snapshot has been removed. Kept so persisted rooms that carry restore fields still hydrate. */
export interface RoomRestore {
  version: 1; source: 'TEMPLATE' | 'CUSTOM'; snapshotName: string; snapshotHash: string; restoredAt: number; warnings: string[];
  teams: { teamId: string; name: string; purseUnits: number; squadSize: number; retainedCount: number; auctionCount: number }[];
}
export type CrestPhase = 'LOBBY' | 'CREST_AUCTION' | 'CREST_BUYBACK' | 'CREST_COMPLETE' | 'PLAYER_AUCTION';
export type CrestStatus = 'AVAILABLE' | 'LIVE' | 'SOLD' | 'UNSOLD';
export interface CrestLot { id: string; name: string; imagePath: string; placeholder: boolean; basePriceLakhs: number; order: number;
  status: CrestStatus; ownerTeamId: string | null; finalPriceLakhs: number | null; buyback: boolean; resolvedAt?: number }
export interface CrestBid { id: string; crestId: string; teamId: string; amountLakhs: number; at: number }
export interface CrestPurchase { id: string; crestId: string; teamId: string; priceLakhs: number; bidCount: number; at: number; via: 'AUCTION' | 'BUYBACK' }
export interface ActiveCrest { crestId: string; activationId: string; currentBidLakhs: number; highestBidderTeamId: string | null;
  startedAt: number; endsAt: number; biddingOpen: boolean; lastBidAt: number | null; bidCount: number }
/** Derived per team: PURCHASED (owns a crest), SKIPPED (has a decision record) or PENDING. Only skips are stored. */
export type CrestDecisionStatus = 'PENDING' | 'PURCHASED' | 'SKIPPED';
export interface CrestDecisionRecord { id: string; teamId: string; status: 'SKIPPED'; via: 'SKIP' | 'FORCE_COMPLETED'; at: number }
export interface RoomCrestAuction {
  /** Skip records. Absent on snapshots created before the skip feature (legacy). */
  decisions?: CrestDecisionRecord[];
  phase: CrestPhase; crests: CrestLot[]; queue: string[]; active: ActiveCrest | null; nextCrestAt: number | null;
  bids: CrestBid[]; purchases: CrestPurchase[]; inventoryProcessed: boolean; buyback: 'NONE' | 'ACTIVE' | 'ENDED' | 'SKIPPED';
  startedAt?: number; completedAt?: number; playerAuctionAt?: number;
}
export interface Room {
  id: string; code: string; hostUserId: string; auctionName: string; status: RoomStatus;
  createdAt: number; settings: RoomSettings; teams: Team[]; players: AuctionPlayer[];
  active: ActiveAuction | null; playerQueue: string[]; purchases: Purchase[]; bids: Bid[];
  // Pre-auction retention sub-phase of LOBBY; present only for rooms with settings.retention.enabled.
  retention?: RoomRetention;
  playerHistory?: { type: 'PLAYER_UNSOLD' | 'PLAYER_RECALLED'; playerId: string; round: number; at: number; userId?: string; reason?: 'UNANIMOUS_SKIP' }[];
  // Anti-streak tracking: track the last pot used and how many times in a row
  lastPot?: string; consecutivePotCount?: number;
  /** Live additions in import order; played after every regular waiting player. Absent on old snapshots. */
  addedQueue?: string[]; poolImports?: PoolImportBatch[];
  sequence: number; nextPlayerAt: number | null; receipts: Record<string, CommandReceipt>;
  /** Epoch ms of the last committed change; falls back to createdAt on old snapshots. */
  lastActivityAt?: number;
  /** Legacy (restore creation removed): audit record of a room created from a restore snapshot; its purses are the authoritative opening balances. */
  restore?: RoomRestore;
  /** Crest auction state; lives inside status LOBBY until PLAYER_AUCTION. Absent when never started. */
  crestAuction?: RoomCrestAuction;
}
export interface ServerEvent {
  type: string; roomId?: string; sequence: number; serverTime: number;
  requestId?: string; payload: unknown;
}
