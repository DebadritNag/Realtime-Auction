import type { TournamentState, TournamentSummary } from './manager-mode';
/** Wire contract: backend/src/modules/rooms/room-state.ts and WEBSOCKET_PROTOCOL.md.
 * All public monetary amounts are Cr; integer half-Cr units stay inside Fastify. */
export type RoomStatus = 'LOBBY'|'STARTING'|'RUNNING'|'PAUSED'|'COMPLETED'|'CLOSED';
export interface SettingsDTO {
 numberOfTeams:number; minimumParticipants:number; startingBudgetCr:number; minSquadSize:number; maxSquadSize:number;
 playerTimerSeconds:number; antiSnipingEnabled:boolean; antiSnipingThresholdSeconds:number; antiSnipingResetSeconds:number;
 minimumBasePriceCr:number; allowCustomBids:boolean; autoAdvance:boolean; transitionDelaySeconds:number;
 playerPoolConfig:{playerIds?:string[];potIds?:string[]};
 playerPoolSource?:'DEFAULT'|'FC26'|'FC27'; retention?:{enabled:boolean}; crestAuction?:{enabled:boolean;crestCount:number};
}
export interface PlayerDTO {
 id:string;name:string;position:'GK'|'DEF'|'MID'|'FWD';ovr:number;stats:Record<string,number>;basePriceCr:number;potId:string;
 status:'WAITING'|'ACTIVE'|'SOLD'|'UNSOLD'|'SKIPPED';round:number;unsoldReason?:'UNANIMOUS_SKIP';
 club?:string;nationality?:string;age?:number;preferredFoot?:string;photoUrl?:string;
 subPosition?:string; // specific football position, e.g. CB, LB, ST, CM
 fullName?:string;potential?:number;positions?:string[];draftPool?:'REGULAR'|'UNDERDOG';playerTag?:'UNDERDOG';sourceCategory?:string;
 poolMeta?:PoolMetaDTO;
 /** FC27 only: database discriminator, attribute set and goalkeeper values. Absent for FC26/default players. */
 database?:'FC26'|'FC27';attributeSet?:'OUTFIELD'|'GK';gkStats?:Gk27StatsDTO;sourceId?:string;skillMoves?:number;weakFoot?:number;traits?:string[];
}
/** Set by the backend on players added to a live auction. `release` HELD = waits for the host to release it. */
export interface PoolMetaDTO {poolStatus:'PENDING';importBatchId:string;importedAt:number;importedBy:string;sourceFile:string;sourceCategory:string;release:'FOLLOW'|'HELD'}
export interface PoolImportRowDTO {
 row:number;playerId:string;name:string;positions?:string[];ovr?:number;potId?:string;categoryState?:'ACTIVE'|'COMPLETED'|'NOT_IN_AUCTION';
 basePriceCr?:number;underdog?:boolean;status:'ELIGIBLE'|'SKIPPED'|'REJECTED';code:string;reason:string;
}
export interface PoolImportReportDTO {
 mode:'PREVIEW'|'COMMIT';batchId?:string;duplicate?:boolean;sequence:number;
 totals:{totalRecords:number;eligible:number;added:number;skipped:number;rejected:number;byReason:Record<string,number>};rows:PoolImportRowDTO[];
}
export interface Gk27StatsDTO {div?:number;han?:number;kic?:number;ref?:number;spd?:number;pos?:number}
export type PoolImportSource='CSV'|'FC26_DATABASE'|'FC27_DATABASE'|'DEFAULT_POOL';
export interface PoolImportRequestDTO {source:PoolImportSource;fileName?:string;csv?:string;playerIds?:string[];potIds?:string[];search?:string;batchId?:string}
export interface PoolBatchDTO {
 batchId:string;at:number;addedCount:number;addedPlayerIds:string[];categoryCounts:Record<string,number>;heldCount:number;sourceFile:string;importedBy:string;
 totalRecords:number;skippedCount:number;rejectedCount:number;skipped?:PoolBatchRowDTO[];rejected?:PoolBatchRowDTO[];
}
export interface PoolBatchRowDTO {row:number;playerId:string;name:string;code:string;reason:string}
export interface PoolAdditionsDTO {pendingCount:number;followCount:number;heldCount:number;held:{playerId:string;potId:string}[];batches:PoolBatchDTO[]}
export interface TeamDTO {
 id:string;userId:string;name:string;logoUrl?:string;logoEmoji?:string;startingBudgetCr:number;spentCr:number;
 remainingBudgetCr:number;playerIds:string[];playersOwned:number;maximumPermittedBidCr:number;minimumSquadMet:boolean;
 managerUsername?:string; // real username when available from hub connections
 retainedCount?:number;retentionSpentCr?:number;auctionPurseCr?:number;
 /** Legacy restored rooms: false while no manager has claimed the team. */claimed?:boolean;remainingSlots?:number;
 /** Crest auction purse split (Cr); crest is the team's purchased crest or null. */
 crestEnabled?:boolean;crestId?:string|null;crest?:{id:string;name:string;imagePath:string;placeholder:boolean;finalPriceLakhs?:number|null}|null;
 initialPurseCr?:number;crestSpentCr?:number;playerSpentCr?:number;
}
/** priceCr is null for players restored from a snapshot: their historical price is not known to the auction. */
export interface PurchaseDTO {id:string;playerId:string;teamId:string;priceCr:number|null;bidCount:number;at:number;durationMs:number;acquisitionType?:'AUCTION'|'RETENTION';isRetained?:boolean;restoredFromSnapshot?:boolean;recordedPriceCr?:number|null}
export type RetentionPhase='OFF'|'NOT_STARTED'|'TEAM_SELECTING'|'ALL_TEAMS_COMPLETED'|'FINALIZED';
export type RetentionTurnStatus='PENDING'|'ACTIVE'|'COMPLETED'|'SKIPPED';
export interface RetentionPickDTO {
 id:string;teamId:string;teamName:string;playerId:string;priceCr:number;at:number;order:number|null;turnId:string|null;
 confirmedAt:number;acquisitionType:'RETENTION';player:PlayerDTO|null;
}
export interface RetentionTeamDTO {teamId:string;retainedCount:number;remainingSlots:number;spentCr:number;remainingPurseCr:number;turnStatus:RetentionTurnStatus}
export interface RetentionOrderDTO {teamId:string;name:string;order:number;turnStatus:RetentionTurnStatus}
/** Display data of one retained player inside an announcement. */
export interface RetentionAnnouncedPlayerDTO {
 playerId:string;name:string;fullName:string;ovr:number;position:string;positions:string[];club:string|null;nationality:string|null;
 imageUrl:string|null;playerTag:'UNDERDOG'|null;draftPool:'REGULAR'|'UNDERDOG';priceCr:number;
}
/** Payload of RETENTION_TEAM_CONFIRMED and each entry of ROOM_STATE.retention.turns. `eventId` is the dedupe key. */
export interface RetentionTurnAnnouncementDTO {
 eventId:string;kind:'RETAINED'|'SKIPPED';teamId:string;teamName:string;teamOrder:number;totalTeams:number;
 players:RetentionAnnouncedPlayerDTO[];spentCr:number;remainingPurseCr:number;
 nextTeamId:string|null;nextTeamName:string|null;nextTeamOrder:number|null;allCompleted:boolean;at:number;
}
export interface RetentionCompletionAnnouncementDTO {
 eventId:string;at:number;
 teams:{teamId:string;name:string;order:number;retainedCount:number;spentCr:number;remainingPurseCr:number}[];
}
export interface RetentionStateDTO {
 enabled:boolean;config:{priceCr:number;maxPerTeam:number;minPerTeam:number};phase:RetentionPhase;
 order:RetentionOrderDTO[];activeTeamId:string|null;activeTeamName:string|null;progress:{completed:number;total:number};
 canAct:boolean;canSkipForActive:boolean;
 picks:RetentionPickDTO[];turns:RetentionTurnAnnouncementDTO[];lastCompleted:RetentionTurnAnnouncementDTO|null;
 completion:RetentionCompletionAnnouncementDTO|null;
 /** Ids reserved by an unconfirmed selection. The owner is never disclosed. */
 reservedPlayerIds:string[];
 /** Viewer's own unconfirmed selection (empty unless the viewer's team is active). */
 ownDraft:{players:(PlayerDTO&{retentionPriceCr:number})[];spentCr:number;remainingPurseCr:number};
 teams:RetentionTeamDTO[];totals:{retained:number;spentCr:number};finalizedAt:number|null;
}
export type RetentionGroup='ALL'|'GK'|'CB'|'FB'|'CDM'|'CMID'|'CAM'|'WM'|'ST'|'W';
export interface RetentionPlayerDTO extends Omit<PlayerDTO,'status'|'round'>{retentionPriceCr:number;retainedByTeamId:string|null;selected?:boolean}
export interface RetentionPlayersResponse {total:number;offset:number;limit:number;retentionPriceCr:number;players:RetentionPlayerDTO[]}
export interface Fc26FileReportDTO {source:string;file:string;status:'READ'|'MISSING'|'UNREADABLE'|'INVALID';message?:string;rows:number;valid:number;invalid:number;imported:number;skippedDuplicates:number}
export interface Fc26ImportReportDTO {
 filesRead:number;missingFiles:string[];rowsRead:number;imported:number;skippedDuplicates:number;
 invalidRows:{file:string;row:number;reason:string}[];perFile:Record<string,Fc26FileReportDTO>;underdogImported:number;
}
export interface Fc26StatusDTO {total:number;underdogs:number;byPot:Record<string,number>;topRatingThreshold:number;lastImport:Fc26ImportReportDTO|null}
export interface Fc27StatusDTO {total:number;goalkeepers:number;byPot:Record<string,number>;byPrice:Record<string,number>;minSquadSize:number;maxTeamsForMinSquad:number;pricing:{lowMaxOvr:number;midMaxOvr:number};lastImport:unknown|null}
export interface BidDTO {id:string;roomId:string;playerId:string;teamId:string;amountCr:number;at:number;round:number}
export interface RoomStateDTO {
 room:{id:string;code:string;auctionName:string;createdAt:number}; roomId:string;roomCode:string;settings:SettingsDTO;status:RoomStatus;
 activationId:string|null;skipVote:{votes:number;required:number;hasCurrentUserVoted:boolean};
 host:{userId:string;teamId?:string};currentPlayer:PlayerDTO|null;activePotId:string|null;activePlayerId:string|null;
 currentBidCr:number|null;highestBidderTeamId:string|null;minimumNextBidCr:number|null;maximumPermittedBidCr:number;
 startedAt:number|null;endsAt:number|null;remainingTimeMs:number|null;biddingOpen:boolean;lastBidAt:number|null;
 bidCount:number;nextPlayerAt:number|null;serverTime:number;sequence:number;teams:TeamDTO[];currentUserTeam:TeamDTO;
 connectedUsers:string[];players:PlayerDTO[];playerQueue:string[];playerQueueSummary:{remaining:number;heldAdditions?:number};poolAdditions?:PoolAdditionsDTO;
 soldPlayers:PurchaseDTO[];unsoldPlayers:PlayerDTO[];retention?:RetentionStateDTO;
 activity?:ActivityDTO[];recentBids?:RecentBidDTO[];lastActivityAt?:number;ongoingStatus?:OngoingStatus;resumePath?:string;
 /** Null when the crest auction is off. */crestAuction?:CrestAuctionDTO|null;
 /** Host viewers only. */teamPresence?:TeamPresenceDTO[];
}
export type OngoingStatus='NOT_STARTED'|'WAITING_FOR_TEAMS'|'RETENTION_IN_PROGRESS'|'READY_TO_START'|'LIVE_AUCTION'|'PAUSED'|'COMPLETED'|'CANCELLED'|'CREST_AUCTION';
export interface ActivityDTO {id:string;kind:'BID'|'SOLD'|'UNSOLD'|'RECALLED'|'RETENTION'|'CREST_BID'|'CREST_SOLD'|'CREST_UNSOLD';at:number;teamId?:string;teamName?:string;playerId?:string;playerName?:string;amountCr?:number;detail?:string;
 crestId?:string;crestName?:string;amountLakhs?:number}
export type CrestPhase='LOBBY'|'CREST_AUCTION'|'CREST_BUYBACK'|'CREST_COMPLETE'|'PLAYER_AUCTION';
export type CrestStatus='AVAILABLE'|'LIVE'|'SOLD'|'UNSOLD';
export interface CrestLotDTO {id:string;name:string;imagePath:string;placeholder:boolean;order:number;basePriceLakhs:number;status:CrestStatus;ownerTeamId:string|null;finalPriceLakhs:number|null;buyback:boolean}
export interface CrestPreviewDTO {label:string;total:number;crests:{id:string;name:string;imagePath:string;placeholder:boolean;basePriceLakhs:number;order:number}[]}
export interface CrestActiveDTO {crestId:string;activationId:string;currentBidLakhs:number;currentBidCr:number;highestBidderTeamId:string|null;minimumNextBidLakhs:number|null;endsAt:number;remainingTimeMs:number;biddingOpen:boolean;bidCount:number;startedAt:number;buyback:boolean}
export interface CrestAuctionDTO {
 enabled:boolean;crestCount:number;baseCrestPriceLakhs:number;incrementLakhs:number;phase:CrestPhase;inventoryProcessed:boolean;buyback:'NONE'|'ACTIVE'|'ENDED'|'SKIPPED';
 inventoryPreview:CrestPreviewDTO|null;inventory:CrestLotDTO[];active:CrestActiveDTO|null;nextCrestAt:number|null;
 teams:{teamId:string;crestId:string|null;crestSpentLakhs:number;crestSpentCr:number;remainingPurseCr:number;eligible:boolean;isHighest:boolean}[];
 viewer:{teamId:string;ownCrestId:string|null;canBid:boolean;maximumPermittedBidLakhs:number};
 recentBids:{id:string;teamId:string;teamName:string;amountLakhs:number;at:number}[];activity:ActivityDTO[];
 overview:{owners:{crestId:string;teamId:string|null;priceLakhs:number|null}[];teamsWithoutCrest:string[];unsoldCrestIds:string[]}|null;
 startedAt:number|null;completedAt:number|null;playerAuctionAt:number|null;
}
export interface RecentBidDTO {id:string;teamId:string;teamName:string;amountCr:number;at:number}
export interface TeamPresenceDTO {teamId:string;userId?:string;managerUsername:string;connected:boolean;lastSeenAt:number|null}
export interface RoomSummaryDTO {
 roomId:string;roomCode:string;auctionName:string;ongoingStatus:OngoingStatus;rawStatus:RoomStatus;playerPoolSource?:'DEFAULT'|'FC26'|'FC27';
 retention:{phase:string;activeTeamName:string|null;completed:number;total:number}|null;
 crest?:{phase:string;activeCrestName:string|null;soldCount:number;total:number}|null;
 teamCount:number;capacity:number;role:{isHost:boolean;teamId:string|null;teamName:string|null};round:number|null;category:string|null;
 currentPlayer:{id:string;name:string;position:string;potId:string;currentBidCr:number;highestBidderTeamName:string|null;endsAt:number|null;remainingTimeMs:number|null}|null;
 playersSold:number;playersRetained:number;playersUnsold:number;playersRemaining:number|null;
 lastActivityAt:number;createdAt:number;canContinue:boolean;resumePath:string;serverTime:number;
}
export interface RoomDetailsDTO extends RoomSummaryDTO {
 teams:{id:string;name:string;managerUsername:string;isHost:boolean;remainingBudgetCr:number;playersOwned:number;retainedCount:number;connected:boolean;lastSeenAt?:number|null}[];
}
export interface RecommendationDTO {
 recommendedMinCr:number;recommendedMaxCr:number;suggestedCeilingCr:number;budgetRisk:'LOW'|'MEDIUM'|'HIGH';
 squadNeedScore:number;scarcityScore:number;reasons:string[];warnings:string[];sequence:number;playerId:string;
}
export interface ResultsDTO {
 roomId:string;status:RoomStatus;sequence:number;provisional:boolean;teams:(TeamDTO & {players:PlayerDTO[]})[];
 playersSold:number;unsoldCount:number;skippedCount:number;totalSpendCr:number;averageSaleCr:number;
 mostExpensivePurchase:{playerId:string;teamId:string;priceCr:number}|null;
 highestRemainingBudget:TeamDTO|null;longestBiddingWar:{playerId:string;bidCount:number;durationMs:number}|null;
 mostPlayersPurchased:TeamDTO|null;
}
type RoomPayload={roomCode:string;expectedSequence?:number};
export type HostCommand='START_AUCTION'|'PAUSE_AUCTION'|'RESUME_AUCTION'|'NEXT_PLAYER'|'MARK_UNSOLD'|'START_RECALL'|'END_AUCTION'|CrestHostCommand;
export type CrestHostCommand='START_CREST_AUCTION'|'START_CREST_BUYBACK'|'END_CREST_BUYBACK'|'SKIP_CREST_BUYBACK'|'CONTINUE_TO_PLAYER_AUCTION';
export type ClientCommand =
 | {type:'JOIN_ROOM'|'REJOIN_ROOM'|'REQUEST_STATE';payload:{roomCode:string};requestId?:string}
 | {type:HostCommand;payload:RoomPayload;requestId?:string}
 | {type:'PLACE_BID';payload:RoomPayload & {amountCr:number;playerId?:string};requestId?:string}
 | {type:'PLACE_CREST_BID';payload:RoomPayload & {amountLakhs:number;crestId?:string};requestId?:string}
 | {type:'VOTE_SKIP_PLAYER'|'REMOVE_SKIP_VOTE';payload:RoomPayload & {playerId:string;activationId:string};requestId?:string}
 | {type:'RETAIN_PLAYER'|'REMOVE_RETENTION_PLAYER';payload:RoomPayload & {playerId:string};requestId?:string}
 | {type:'START_RETENTION'|'CONFIRM_RETENTION'|'SKIP_RETENTION'|'FINALIZE_RETENTIONS'|'RESET_RETENTIONS';payload:RoomPayload;requestId?:string}
 | {type:'RELEASE_POOL_ADDITIONS';payload:RoomPayload & {playerIds?:string[]};requestId?:string}
 | {type:'RECALL_PLAYERS';payload:RoomPayload & {playerIds:string[]};requestId?:string}
 | {type:'KICK_MEMBER';payload:RoomPayload & {targetTeamId:string};requestId?:string}
 | {type:'UPDATE_SETTINGS';payload:RoomPayload & {settings:Partial<SettingsDTO>};requestId?:string}
 | {type:'PING';payload?:Record<string,never>;requestId?:string};
interface Payloads {
 CUP_SETTINGS_UPDATED:{tournamentId:string};CUP_ENABLED:{tournamentId:string};CUP_QUALIFIERS_CONFIRMED:{tournamentId:string};CUP_DRAW_COMPLETED:{tournamentId:string};CUP_FIXTURE_UPDATED:{tournamentId:string};CUP_GROUP_STANDINGS_UPDATED:{tournamentId:string};CUP_SEMI_FINAL_READY:{tournamentId:string};CUP_FINAL_READY:{tournamentId:string};CUP_COMPLETED:{tournamentId:string};TROPHY_AWARDED:{tournamentId:string};
 FIXTURE_RESULT_UPDATED:{tournamentId:string}; FIXTURE_SCORERS_UPDATED:{tournamentId:string}; PLAYER_STATS_UPDATED:{tournamentId:string}; STANDINGS_UPDATED:{tournamentId:string};
 SECRET_PLAYER_CLAIMED:{tournamentId:string}; SECRET_PLAYER_POOL_UPDATED:{tournamentId:string}; SECRET_PLAYER_REVEALED:{tournamentId:string};
 SQUAD_UPDATED:{tournamentId:string}; FIXTURE_FORMAT_UPDATED:{tournamentId:string}; FIXTURES_GENERATED:{tournamentId:string};
 MANAGER_PLAYER_SOLD:{tournamentId:string};
SEASON_COMPLETED:{tournamentId:string};
LEAGUE_SHIELD_AWARDED:{tournamentId:string};
SEASON_BONUSES_AWARDED:{tournamentId:string};
NEXT_SEASON_STARTED:{tournamentId:string};
MANAGER_MODE_ENDED:{tournamentId:string};
BUYOUT_CREATED:{tournamentId:string};
BUYOUT_UPDATED:{tournamentId:string};
BUYOUT_ACCEPTED:{tournamentId:string};
BUYOUT_REJECTED:{tournamentId:string};
BUYOUT_COUNTERED:{tournamentId:string};
TEAM_BUDGET_UPDATED:{tournamentId:string};
NEGOTIATION_STARTED:{tournamentId:string};
NEGOTIATION_UPDATED:{tournamentId:string};
FREE_AGENT_OFFER_UPDATED:{tournamentId:string};
FREE_AGENT_ACCEPTED:{tournamentId:string};
FREE_AGENT_SIGNED:{tournamentId:string};
FREE_AGENT_SIGNED_ELSEWHERE:{tournamentId:string};
TRADE_CREATED:{tournamentId:string};
TRADE_UPDATED:{tournamentId:string};
PLAYER_TRANSFERRED:{tournamentId:string};
TRANSFER_WINDOW_OPENED:{tournamentId:string};
TRANSFER_WINDOW_CLOSED:{tournamentId:string};
 NOTIFICATION_CREATED:TournamentState['notifications'][number];
 MANAGER_MODE_PATCH:{tournamentId:string;baseSequence:number;changes:Partial<TournamentState>};MANAGER_MODE_SUMMARY:TournamentSummary;PLAYER_RELEASED:{tournamentId:string};FREE_AGENT_POOL_UPDATED:{tournamentId:string};
 MANAGER_MODE_STATE:TournamentState;MANAGER_MODE_INBOX:TournamentSummary[];
 MANAGER_MODE_CREATED:{tournamentId:string};MANAGER_MODE_UPDATED:{tournamentId:string};MANAGER_MODE_DELETED:{tournamentId:string};
 CONNECTED:{connectionId:string;userId:string;heartbeatIntervalMs:number};
 ROOM_STATE:RoomStateDTO;
 ROOM_UPDATED:{reason?:string};MEMBER_JOINED:{teamId:string};MEMBER_LEFT:{teamId?:string;userId?:string};
 PRESENCE_UPDATED:{connectedUsers:string[];teamPresence?:TeamPresenceDTO[]};
 AUCTION_STARTED:Record<string,never>;
 PLAYER_STARTED:{player:PlayerDTO;basePriceCr:number;currentBidCr:number;minimumNextBidCr:number;highestBidderTeamId:null;startedAt:number;endsAt:number};
 BID_UPDATED:{playerId:string;amountCr:number;highestBidderTeamId:string;minimumNextBidCr:number;endsAt:number;bidCount:number};
 TIMER_EXTENDED:{playerId:string;endsAt:number};
 PLAYER_SOLD:{playerId:string;teamId:string;priceCr:number;remainingBudgetCr:number;teamPlayerCount:number};
 SKIP_VOTE_UPDATED:{playerId:string;activationId:string;votes:number;required:number;reason:'BID_ACCEPTED'|'VOTE_CAST'|'VOTE_REMOVED'};
 PLAYER_UNSOLD:{playerId:string;reason?:'UNANIMOUS_SKIP'};
 PLAYER_RECALLED:{playerId:string;status:'WAITING';round:number};
 PLAYER_POOL_UPDATED:{auctionId:string;roomCode:string;batchId:string;addedCount:number;addedPlayerIds:string[];addedPlayers:{playerId:string;category:string;releaseState:'FOLLOW'|'HELD'}[];categoryCounts:Record<string,number>;heldCount:number;importedAt:number};
 POOL_ADDITIONS_RELEASED:{playerIds:string[];count:number};
 TEAM_UPDATED:{teamId:string};
 RETENTION_STARTED:{order:{teamId:string;name:string;order:number}[];activeTeamId:string|null};
 RETENTION_TURN_STARTED:{teamId:string;teamName:string;order:number};
 RETENTION_PLAYER_RESERVED:{playerId:string};RETENTION_PLAYER_RELEASED:{playerId:string};
 RETENTION_TEAM_CONFIRMED:RetentionTurnAnnouncementDTO;
 RETENTION_ALL_COMPLETED:RetentionCompletionAnnouncementDTO;
 RETENTION_FINALIZED:{totalRetained:number;totalSpentCr:number;finalizedAt?:number};
 RETENTION_RESET:{removed?:number;teamId?:string;reason?:string};
 BUDGET_UPDATED:{teamId:string;spentCr:number;remainingBudgetCr:number;crestSpentCr?:number};
 CREST_AUCTION_STARTED:{total:number;basePriceLakhs:number};
 CREST_STARTED:{crest:{id:string;name:string};basePriceLakhs:number;endsAt:number;activationId:string;buyback?:boolean};
 CREST_BID_UPDATED:{crestId:string;amountLakhs:number;highestBidderTeamId:string;minimumNextBidLakhs:number;endsAt:number;bidCount:number};
 CREST_TIMER_EXTENDED:{crestId:string;endsAt:number};
 CREST_SOLD:{crestId:string;teamId:string;priceLakhs:number;remainingBudgetCr:number;crestSpentCr:number};
 CREST_UNSOLD:{crestId:string};
 CREST_INVENTORY_PROCESSED:{unsoldCount:number;eligibleTeamCount:number};
 CREST_BUYBACK_STARTED:{crestIds:string[];eligibleTeamIds:string[]};
 CREST_BUYBACK_ENDED:{reason:string};CREST_BUYBACK_SKIPPED:Record<string,never>;
 CREST_AUCTION_COMPLETED:{owners:{crestId:string;teamId:string|null;priceLakhs:number|null}[]};
 PLAYER_AUCTION_PHASE_STARTED:{roomCode:string};
 AUCTION_PAUSED:{remainingTimeMs:number|null};AUCTION_RESUMED:{endsAt:number|null};
 AUCTION_COMPLETED:Record<string,never>;
 COMMAND_ACK:{sequence:number;duplicate:boolean};
 BID_REJECTED:{reason:string;message:string;minimumNextBidCr?:number};
 ERROR:{reason:string;message:string;minimumNextBidCr?:number};PONG:Record<string,never>;
}
export type ServerEvent = {[K in keyof Payloads]:{type:K;payload:Payloads[K];roomId?:string;sequence:number;serverTime:number;requestId?:string}}[keyof Payloads];
export function parseServerEvent(raw:string):ServerEvent | null {
 const value:unknown=JSON.parse(raw);
 if(!value || typeof value!=='object') throw new Error('Invalid server event');
 const e=value as Record<string,unknown>;
 const names=['NOTIFICATION_CREATED','MANAGER_MODE_PATCH','MANAGER_MODE_SUMMARY','PLAYER_RELEASED','FREE_AGENT_POOL_UPDATED','MANAGER_PLAYER_SOLD','SEASON_COMPLETED','LEAGUE_SHIELD_AWARDED','SEASON_BONUSES_AWARDED','NEXT_SEASON_STARTED','MANAGER_MODE_ENDED','BUYOUT_CREATED','BUYOUT_UPDATED','BUYOUT_ACCEPTED','BUYOUT_REJECTED','BUYOUT_COUNTERED','TEAM_BUDGET_UPDATED','NEGOTIATION_STARTED','NEGOTIATION_UPDATED','FREE_AGENT_OFFER_UPDATED','FREE_AGENT_ACCEPTED','FREE_AGENT_SIGNED','FREE_AGENT_SIGNED_ELSEWHERE','TRADE_CREATED','TRADE_UPDATED','PLAYER_TRANSFERRED','TRANSFER_WINDOW_OPENED','TRANSFER_WINDOW_CLOSED','MANAGER_MODE_STATE','MANAGER_MODE_INBOX','MANAGER_MODE_CREATED','MANAGER_MODE_UPDATED','MANAGER_MODE_DELETED','CONNECTED','ROOM_STATE','ROOM_UPDATED','MEMBER_JOINED','MEMBER_LEFT','PRESENCE_UPDATED','AUCTION_STARTED','PLAYER_STARTED','BID_UPDATED','TIMER_EXTENDED','PLAYER_SOLD','PLAYER_UNSOLD','SKIP_VOTE_UPDATED','PLAYER_RECALLED','PLAYER_POOL_UPDATED','POOL_ADDITIONS_RELEASED','TEAM_UPDATED','RETENTION_STARTED','RETENTION_TURN_STARTED','RETENTION_PLAYER_RESERVED','RETENTION_PLAYER_RELEASED','RETENTION_TEAM_CONFIRMED','RETENTION_ALL_COMPLETED','RETENTION_FINALIZED','RETENTION_RESET','BUDGET_UPDATED','CREST_AUCTION_STARTED','CREST_STARTED','CREST_BID_UPDATED','CREST_TIMER_EXTENDED','CREST_SOLD','CREST_UNSOLD','CREST_INVENTORY_PROCESSED','CREST_BUYBACK_STARTED','CREST_BUYBACK_ENDED','CREST_BUYBACK_SKIPPED','CREST_AUCTION_COMPLETED','PLAYER_AUCTION_PHASE_STARTED','AUCTION_PAUSED','AUCTION_RESUMED','AUCTION_COMPLETED','COMMAND_ACK','BID_REJECTED','ERROR','PONG'];
 names.push('CUP_SETTINGS_UPDATED', 'CUP_ENABLED','CUP_QUALIFIERS_CONFIRMED','CUP_DRAW_COMPLETED','CUP_FIXTURE_UPDATED','CUP_GROUP_STANDINGS_UPDATED','CUP_SEMI_FINAL_READY','CUP_FINAL_READY','CUP_COMPLETED','TROPHY_AWARDED','FIXTURE_RESULT_UPDATED','FIXTURE_SCORERS_UPDATED','PLAYER_STATS_UPDATED','STANDINGS_UPDATED','SECRET_PLAYER_CLAIMED','SECRET_PLAYER_POOL_UPDATED','SECRET_PLAYER_REVEALED','SQUAD_UPDATED','FIXTURE_FORMAT_UPDATED','FIXTURES_GENERATED');
 if(typeof e.type!=='string'||!Number.isSafeInteger(e.sequence)||typeof e.serverTime!=='number'||!Number.isFinite(e.serverTime)||!e.payload||typeof e.payload!=='object') throw new Error('Invalid server envelope');
 // New informational signals during a rolling deployment are not corrupt state.
 if(!names.includes(e.type)) return null;
 if(e.type==='MANAGER_MODE_PATCH'){const p=e.payload as Record<string,unknown>;const c=p.changes as Record<string,unknown>|undefined;if(typeof p.tournamentId!=='string'||!Number.isSafeInteger(p.baseSequence)||!c||typeof c!=='object'||c.sequence!==e.sequence||(c.id!==undefined&&c.id!==p.tournamentId))throw new Error('Invalid tournament patch');}
 if(e.type==='MANAGER_MODE_STATE'){const p=e.payload as Record<string,unknown>;if(typeof p.id!=='string'||typeof p.sequence!=='number'||!Array.isArray(p.teams)||!Array.isArray(p.players)||!Array.isArray(p.fixtures)||!Array.isArray(p.standings))throw new Error('Invalid tournament snapshot');}
 if(e.type==='ROOM_STATE'){
  const p=e.payload as Record<string,unknown>;
  if(typeof p.roomCode!=='string'||typeof p.sequence!=='number'||!Array.isArray(p.teams)||!Array.isArray(p.players)||!p.settings||!p.currentUserTeam) throw new Error('Invalid room snapshot');
 }
 return value as ServerEvent;
}
