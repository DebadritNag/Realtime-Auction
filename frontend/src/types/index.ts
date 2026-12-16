// Core domain types for Real-Time Football Auction platform

export type PlayerPosition = "GK" | "DEF" | "MID" | "ATT";

export type PotCategory = string;

export interface PlayerStats {
  pac: number | null;
  sho: number | null;
  pas: number | null;
  dri: number | null;
  def: number | null;
  phy: number | null;
}

/** Goalkeeper card values (DIV HAN KIC REF SPD POS). A key is absent when the dataset has no value. */
export interface GkStats {
  div?: number;
  han?: number;
  kic?: number;
  ref?: number;
  spd?: number;
  pos?: number;
}
export interface Player {
  id: string;
  name: string;
  ovr: number;
  position: PlayerPosition;
  subPosition?: string; // e.g. "ST", "CB", "CM"
  club: string;
  nationality: string;
  flagEmoji: string;
  age: number | null;
  preferredFoot: string | null;
  basePrice: number; // In Crores (₹ Cr)
  stats: PlayerStats;
  pot: PotCategory;
  photoUrl?: string;
  status: "waiting" | "live" | "sold" | "unsold" | "skipped";
  /** FC26 fields; absent for the default pool. */
  playerTag?: "UNDERDOG";
  draftPool?: "REGULAR" | "UNDERDOG";
  sourceCategory?: string;
  positions?: string[];
  potential?: number;
  fullName?: string;
  /** FC27 fields; absent for FC26/default players. gkStats is only set for goalkeepers and stats is all-null for them. */
  database?: "FC26" | "FC27";
  attributeSet?: "OUTFIELD" | "GK";
  gkStats?: GkStats;
  sourceId?: string;
  skillMoves?: number;
  weakFoot?: number;
  traits?: string[];
  isRetained?: boolean;
  /** Added to a live auction and still waiting; poolBatchId is the import batch. releaseState HELD waits for the host. */
  isNew?: boolean;
  poolBatchId?: string;
  releaseState?: "FOLLOW" | "HELD";
  soldPrice?: number;
  /** Restored from a snapshot: no price is known, so views show "Restored" instead of a price. */
  restoredFromSnapshot?: boolean;
  /** Recorded acquisition price of a restored player (history only; never used for budgets). */
  recordedPrice?: number;
  soldToTeamId?: string;
  soldToTeamName?: string;
}

export interface SquadBreakdown {
  gk: number;
  def: number | null;
  mid: number;
  att: number;
  total: number;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  logo: string; // emoji or SVG/image icon
  accentColor: string;
  managerId: string;
  managerUsername: string;
  isCurrentUser?: boolean;
  budgetTotal: number; // Starting purse in ₹ Cr
  budgetSpent: number; // Spent in ₹ Cr
  budgetRemaining: number; // Remaining in ₹ Cr
  squadCount: number;
  squad: Player[];
  positions: SquadBreakdown;
  ready: boolean;
  connected: boolean;
  /** Retention figures; zero when retention is off. Cr values. */
  retainedCount?: number;
  retentionSpent?: number;
  auctionPurse?: number;
  /** Crest auction purse split (Cr). Present only when the crest auction is enabled for the room. */
  crestEnabled?: boolean;
  initialPurse?: number;
  crestSpent?: number;
  playerSpent?: number;
  crest?: { id: string; name: string; imagePath: string; placeholder: boolean } | null;
  /** Legacy restored rooms only. claimed is false while no manager owns the team. */
  claimed?: boolean;
}

export interface User {
  id: string;
  username: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  defaultTeamName: string;
  defaultTeamLogo: string;
}

export interface UserCareerStats {
  auctionsPlayed: number;
  auctionsWon: number | null;
  playersPurchased: number;
  totalSpend: number; // in ₹ Cr
  highestPurchase: {
    playerName: string;
    price: number;
    auctionName: string;
    date: string;
  } | null;
  averagePurchase: number; // in ₹ Cr
  roomsHosted: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt?: string;
}

export interface AuctionHistoryRecord {
  id: string;
  auctionName: string;
  roomCode: string;
  date: string;
  teamUsed: string;
  playersPurchased: number;
  moneySpent: number;
  status: "COMPLETED" | "ACTIVE" | "ABANDONED";
}

export interface RoomSettings {
  auctionName: string;
  numberOfTeams: number;
  startingBudget: number; // in ₹ Cr (e.g. 150)
  minSquadSize: number;
  maxSquadSize: number;
  playerTimerSeconds: number; // e.g. 15
  antiSnipingEnabled: boolean;
  antiSnipingThresholdSeconds: number; // e.g. 5
  timerResetDurationSeconds: number; // e.g. 5
  minPlayerBasePrice: number; // e.g. 2
  playerPoolSource: "default" | "csv" | "custom" | "fc26" | "fc27";
  retentionEnabled?: boolean;
  /** Crest auction before the player auction. Default off; the inventory is always the 10 real club crests (crestCount stays 10). */
  crestAuctionEnabled?: boolean;
  crestCount?: number;
  filters?: {
    minOvr: number;
    maxOvr: number;
    gkCount: number;
    defCount: number;
    midCount: number;
    attCount: number;
  };
}

export interface RoomParticipant {
  userId: string;
  username: string;
  teamId?: string;
  teamName?: string;
  isHost: boolean;
  connected: boolean;
  ready: boolean;
}

export interface AuctionRoom {
  roomCode: string;
  name: string;
  hostId: string;
  hostUsername: string;
  status: "LOBBY" | "STARTING" | "LIVE" | "PAUSED" | "COMPLETED" | "CLOSED";
  settings: RoomSettings;
  teams: Team[];
  participants: RoomParticipant[];
  createdAt: string;
}

export interface Bid {
  id: string;
  amount: number; // in ₹ Cr
  teamId: string;
  teamName: string;
  teamShortName: string;
  bidderId: string;
  bidderUsername: string;
  timestamp: number;
}

export interface AISuggestion {
  recommendedRange: [number, number]; // [min, max] in ₹ Cr
  suggestedCeiling: number; // Max prudent bid in ₹ Cr
  reasons: string[];
  warnings: string[];
  riskLevel: "LOW RISK" | "BALANCED" | "HIGH RISK";
}

export interface AuctionAnalytics {
  provisional?: boolean;
  roomCode: string;
  auctionName: string;
  totalTeams: number;
  playersSold: number;
  totalSpend: number; // in ₹ Cr
  unsoldPlayers: number;
  averageSale: number; // in ₹ Cr
  mostExpensivePlayer: {
    player: Player;
    price: number;
    boughtByTeam: string;
  } | null;
  biggestSpenderTeam: {
    teamName: string;
    totalSpent: number;
  } | null;
  longestBiddingWar: {
    player: Player;
    totalBids: number;
    finalPrice: number;
  } | null;
  mostPlayersPurchased: {
    teamName: string;
    count: number;
  } | null;
  highestRemainingBudget: {
    teamName: string;
    budget: number;
  } | null;
  transfers: {
    player: Player;
    teamName: string;
    price: number;
    timestamp: number;
  }[];
  unsoldList: Player[];
}


export type { ServerEvent, ClientCommand } from "./backend";
