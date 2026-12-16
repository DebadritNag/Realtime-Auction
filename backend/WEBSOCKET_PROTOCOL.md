# WebSocket protocol v1

Native WebSocket at `/ws`. Browsers authenticate with `Sec-WebSocket-Protocol: auction.v1, bearer.<access-token>` (the server selects only `auction.v1` and never echoes the token; `bearer.` without `auction.v1` is rejected with 400). An Authorization Bearer header is accepted for non-browser clients. The `?token=<URL-encoded-access-token>` query is **deprecated**; it still works, and the server logger strips the query string. Order of precedence: Authorization header, subprotocol, query. Origin must exactly match an allowed frontend origin. Authentication occurs before upgrade.

Close codes: `4001` authentication expired or heartbeat lost (an `ERROR` with reason `UNAUTHENTICATED` and message "Your session expired. Sign in again." is sent first when the token expired); `4003` superseded. A user may hold at most 8 sockets; opening a 9th sends `ERROR` reason `CONNECTION_SUPERSEDED` to the oldest and closes it with 4003. Clients must not auto-reconnect after 4003.

Reconnect rules: `REJOIN_ROOM` / `JOIN_ROOM` / `REQUEST_STATE` are read-only and idempotent. They verify membership, subscribe the socket and return `ROOM_STATE`; they never create a team, change `sequence`, `endsAt`, bids or status. The team identity always comes from the token, never from the payload. Repeated rejoins on one socket count once in presence.

Timer across a server restart: `endsAt` is an absolute wall-clock deadline and keeps running while the server is down. On boot an overdue lot is resolved exactly once (sold to the highest bidder, else unsold) and an overdue `nextPlayerAt` activates one next player. Bids at or after `endsAt` get `TIMER_EXPIRED`. PAUSED rooms keep `remainingTimeMs` and no timer is scheduled; `RESUME_AUCTION` sets `endsAt = now + remainingTimeMs`. There is no grace extension and no implicit pause.

Host policy: there is no host transfer and no automatic pause when the host disconnects. Only the host can pause, resume or end.

Presence: `PRESENCE_UPDATED` is sent per connection. Everyone receives `{connectedUsers}`. The host additionally receives `teamPresence: [{teamId, userId, managerUsername, connected, lastSeenAt}]` (`lastSeenAt` epoch ms or null). Host `ROOM_STATE` carries the same `teamPresence`; other viewers never receive it. Last-seen is persisted in `public.live_room_presence` (best effort; memory fallback). Disconnected teams are never removed.

`ROOM_STATE` additionally carries `activity` (<=60 entries, newest first), `recentBids` (<=20, active player, newest first), `lastActivityAt`, `ongoingStatus` and `resumePath`.

## Envelopes

Client:

```json
{
  "type": "PLACE_BID",
  "requestId": "unique-client-generated-id",
  "payload": {
    "roomCode": "ABC234",
    "amountCr": 22,
    "playerId": "demo-1",
    "expectedSequence": 104
  }
}
```

roomCode is the room address in this version. requestId is optional but strongly recommended for all mutations. playerId and expectedSequence are optional stale-command guards on bids; expectedSequence is accepted by all host commands. userId/teamId/currentBid/remainingBudget supplied as actor fields are rejected.

Server:

```json
{
  "type": "BID_UPDATED",
  "roomId": "server-generated-uuid",
  "sequence": 105,
  "serverTime": 1780000000000,
  "payload": {
    "playerId": "demo-1",
    "amountCr": 22,
    "highestBidderTeamId": "team-uuid",
    "minimumNextBidCr": 24,
    "endsAt": 1780000005000,
    "bidCount": 7
  }
}
```

Times are epoch milliseconds. All exposed monetary values are Cr, not internal units. Socket-local events may omit roomId and use sequence=0. requestId is echoed on direct responses.

## Commands

| Type | Payload / behavior |
| --- | --- |
| JOIN_ROOM / REJOIN_ROOM | {roomCode}; subscribe existing REST-created membership; returns ROOM_STATE |
| REQUEST_STATE | {roomCode}; membership-checked complete snapshot; also subscribes |
| START_AUCTION | {roomCode, expectedSequence?}; host |
| PLACE_BID | {roomCode, amountCr, playerId?, expectedSequence?} |
| PAUSE_AUCTION / RESUME_AUCTION | {roomCode, expectedSequence?}; host |
| NEXT_PLAYER | {roomCode, expectedSequence?}; host, no active player |
| MARK_UNSOLD | {roomCode, expectedSequence?}; host, active player without bids |
| START_RECALL | {roomCode, expectedSequence?}; host, round exhausted |
| END_AUCTION | {roomCode, expectedSequence?}; host |
| KICK_MEMBER | {roomCode, targetTeamId, expectedSequence?}; host, lobby |
| UPDATE_SETTINGS | {roomCode, settings: partialSettings, expectedSequence?}; host, lobby. `settings.playerPoolSource` (`DEFAULT`/`FC26`) and `settings.retention.enabled` are synchronized to every member through ROOM_STATE.settings. FC26 players add optional `fullName`, `potential`, `positions`, `draftPool`, `playerTag`, `sourceCategory`; pots are GK/CB/FB/MID/ATT. |
| START_RETENTION | {roomCode, expectedSequence?}; host, lobby, `retention.enabled`, phase NOT_STARTED, at least `minimumParticipants` teams. Freezes the team order (Team 1..N) and opens Team 1. Errors: RETENTION_NOT_ENABLED, RETENTION_ALREADY_STARTED, NOT_ENOUGH_PARTICIPANTS. |
| RETAIN_PLAYER | {roomCode, playerId, expectedSequence?}; the ACTIVE team's manager only. Adds an unconfirmed selection (draft); nothing is charged until FINALIZE_RETENTIONS. Fixed 15 Cr (30 units), max 3 per team. Errors: NOT_ACTIVE_TEAM (403), TURN_ALREADY_COMPLETED, RETENTION_NOT_STARTED, RETENTION_CLOSED, RETENTION_PLAYER_NOT_FOUND (404), ALREADY_SELECTED, PLAYER_RESERVED, PLAYER_ALREADY_RETAINED, RETENTION_LIMIT_REACHED, SQUAD_FULL, INSUFFICIENT_PURSE. |
| REMOVE_RETENTION_PLAYER | {roomCode, playerId, expectedSequence?}; active team only. Removes one of its own drafts (DRAFT_NOT_FOUND 404). |
| CONFIRM_RETENTION | {roomCode, expectedSequence?}; active team only. Locks 1..3 drafts as confirmed picks, completes the turn and advances to the next team (or ALL_TEAMS_COMPLETED). Zero drafts is rejected with USE_SKIP_RETENTION. |
| SKIP_RETENTION | {roomCode, expectedSequence?}; active team's manager, or the host on its behalf (absent manager). Discards drafts, records a SKIPPED turn and advances. |
| FINALIZE_RETENTIONS / RESET_RETENTIONS | {roomCode, expectedSequence?}; host, lobby. Finalize needs phase ALL_TEAMS_COMPLETED (RETENTION_NOT_COMPLETE otherwise), then adds every confirmed pick to its team squad (acquisitionType RETENTION, 15 Cr) and deducts the purses in one commit. Reset reverses a finalized state, clears drafts, picks and turns and returns to NOT_STARTED. |
| PING | {} or omitted payload; returns PONG |

Subscribe before auction mutations. A socket can subscribe to multiple rooms. REST creates/joins membership; WS JOIN_ROOM does not create a team.

## Events

- CONNECTED: connectionId, userId, heartbeatIntervalMs.
- ROOM_STATE: full personalized snapshot described below.
- ROOM_UPDATED: settings/recall/closure or persistence reconciliation.
- MEMBER_JOINED / MEMBER_LEFT: membership identifiers; reconstruct teams from the following snapshot.
- PRESENCE_UPDATED: connectedUsers; multi-socket presence is deduplicated by user.
- AUCTION_STARTED: start marker.
- PLAYER_STARTED: player, basePriceCr, currentBidCr, minimumNextBidCr, highestBidderTeamId=null, startedAt, endsAt.
- BID_UPDATED: playerId, amountCr, highestBidderTeamId, minimumNextBidCr, endsAt, bidCount.
- TIMER_EXTENDED: playerId, endsAt.
- PLAYER_SOLD: playerId, teamId, priceCr, remainingBudgetCr, teamPlayerCount. Resolve player/team details from ROOM_STATE.
- PLAYER_UNSOLD: playerId.
- RETENTION_STARTED: order [{teamId, name, order}], activeTeamId. RETENTION_TURN_STARTED: teamId, teamName, order (sent for Team 1 and after every completed turn).
- RETENTION_PLAYER_RESERVED / RETENTION_PLAYER_RELEASED: playerId only. Other teams see the player as unavailable, never which team selected it.
- RETENTION_TEAM_CONFIRMED (one per completed turn, retained or skipped): eventId (unique per turn; clients dedupe on it), kind RETAINED|SKIPPED, teamId, teamName, teamOrder, totalTeams, players [{playerId, name, fullName, ovr, position, positions, club, nationality, imageUrl, playerTag, draftPool, priceCr}], spentCr, remainingPurseCr, nextTeamId, nextTeamName, nextTeamOrder, allCompleted, at. Followed by TEAM_UPDATED, BUDGET_UPDATED and RETENTION_TURN_STARTED or RETENTION_ALL_COMPLETED. Only confirmed data is sent.
- RETENTION_ALL_COMPLETED: eventId, at, teams [{teamId, name, order, retainedCount, spentCr, remainingPurseCr}].
- TEAM_UPDATED: teamId; updated squad follows in ROOM_STATE.
- RETENTION_FINALIZED: totalRetained, totalSpentCr, finalizedAt (followed by TEAM_UPDATED and BUDGET_UPDATED per team). RETENTION_RESET: removed or reason; sent on host reset and when the lobby is closed.
- BUDGET_UPDATED: teamId, spentCr, remainingBudgetCr.
- AUCTION_PAUSED: remainingTimeMs.
- AUCTION_RESUMED: endsAt, or null between players.
- AUCTION_COMPLETED: completion marker; fetch results.
- COMMAND_ACK: {sequence, duplicate}, with requestId; sent to command sender only.
- BID_REJECTED / ERROR: {reason, message, minimumNextBidCr?}, with requestId when command validation succeeded.
- PONG: serverTime in the envelope.

Every committed mutation broadcasts its domain events followed by a fresh personalized ROOM_STATE to subscribed members. Presence is ephemeral and does not increment the durable sequence.

## Snapshot and reconciliation

ROOM_STATE payload contains room identity/name/creation time, roomId/code, settings, status, host, currentPlayer, activePotId, activePlayerId, currentBidCr, highestBidderTeamId, minimumNextBidCr, maximumPermittedBidCr, startedAt, endsAt, remainingTimeMs, biddingOpen, lastBidAt, bidCount, nextPlayerAt, serverTime, sequence, teams, currentUserTeam, connectedUsers, players, playerQueue, playerQueueSummary, soldPlayers and unsoldPlayers.

Teams include startingBudgetCr, spentCr, remainingBudgetCr, playerIds, playersOwned, maximumPermittedBidCr and minimumSquadMet. Internal receipts, tokens and activation IDs are not exposed.

One transaction may emit several events **with the same sequence**. Ignore events with sequence **less than** the latest applied version; do not discard all equal-sequence events. Treat ROOM_STATE as the authoritative UI replacement. If sequence jumps, REQUEST_STATE; no event replay is required. Do not use sequence=0 local errors/acks to replace room version. Duplicate ACK can refer to an older committed sequence and is followed by current ROOM_STATE.

Display remaining time using serverTime and endsAt with a measured clock offset. When paused display remainingTimeMs; do not use the old deadline. Timers are not ticked each second over the network.

On disconnect keep the team, reconnect with a valid token, then REJOIN_ROOM. If disconnected during a bid, retry the identical command/requestId after rejoining. Accepted mutation receipts are keyed by authenticated user + room + requestId, retained 5 minutes with a maximum of 2000 recent entries per room. Reusing an ID with a changed payload rejects with IDEMPOTENCY_CONFLICT. Rejected commands are not cached. After receipt expiry/eviction, never blindly retry: inspect fresh state first.

## Rejections and transport behavior

Auction/bid reasons include AUCTION_NOT_RUNNING, AUCTION_PAUSED, NO_ACTIVE_PLAYER, TIMER_EXPIRED, INVALID_INCREMENT, BID_TOO_LOW, INSUFFICIENT_BUDGET, SQUAD_RESERVE_REQUIRED, SQUAD_FULL, ALREADY_HIGHEST_BIDDER, NOT_ROOM_MEMBER, HOST_REQUIRED, INVALID_STATE, STALE_STATE, BIDS_EXIST, NO_WAITING_PLAYERS, NO_UNSOLD_PLAYERS, IDEMPOTENCY_CONFLICT and PERSISTENCE_UNAVAILABLE.

Malformed JSON, unknown commands or unexpected fields receive ERROR / INVALID_MESSAGE. Such invalid envelopes may have no echoed requestId. No bid rejection is broadcast to other users.

Heartbeat uses native ping/pong every 30 seconds, which browsers answer automatically. Optional application PING estimates clock skew. Close 4001 means authentication/heartbeat expiry; 1013 means overload/slow consumer. Reconnect with backoff and request state. Maximum inbound payload 16 KiB, 30 commands/user/second across sockets, 32 queued commands/socket, 1 MiB outbound backlog. Rejected attempts count toward the throttle but do not otherwise block the next valid bid.


## Selected unsold-player recall

Host command (RUNNING or PAUSED only):

```json
{"type":"RECALL_PLAYERS","requestId":"unique-retry-id","payload":{"roomCode":"ABC234","playerIds":["player-id"]}}
```

Accepts 1–2000 distinct IDs belonging to the room, all currently UNSOLD and not already in the legacy recall queue. Validation is atomic under the room mutation lock. Unknown IDs return PLAYER_NOT_FOUND; duplicate IDs return DUPLICATE_PLAYER_IDS; unavailable/queued players return PLAYER_NOT_RECALLABLE. Existing membership, HOST_REQUIRED and INVALID_STATE checks apply. Reusing an accepted requestId with the same command returns COMMAND_ACK with duplicate=true; retrying with a new ID after recall is rejected without mutation.

Transitions UNSOLD → WAITING. The existing random category/player selector later activates recalled players with their preserved base price and incremented round. No priority queue entry is added; the active player, timer, budgets and anti-streak counters remain unchanged. When running idle with autoAdvance enabled, the normal transition delay is scheduled. Paused rooms wait for resume or the host's next-player action.

Each selected player emits PLAYER_RECALLED with payload {playerId,status:"WAITING",round}. The hub then sends each member an authoritative ROOM_STATE at the same new sequence and acknowledges the command. Persistence succeeds before broadcasts. Optional playerHistory in the room snapshot appends PLAYER_UNSOLD and PLAYER_RECALLED audit entries; existing snapshots remain compatible. Historical bids/purchases are untouched. Older snapshots cannot retroactively recover previously unrecorded unsold events.

The legacy START_RECALL whole-round command remains supported. The new UI uses RECALL_PLAYERS only.

## Unanimous participant skip voting

Client commands use the existing authenticated socket and request envelope:

```json
{"type":"VOTE_SKIP_PLAYER","requestId":"unique-id","payload":{"roomCode":"ABC234","playerId":"player-id","activationId":"server-activation-uuid"}}
```

`REMOVE_SKIP_VOTE` uses the same payload. `activationId` comes from ROOM_STATE and distinguishes repeat/recall appearances of the same player. Never send a trusted voter identity. Membership, host exclusion, RUNNING state, biddingOpen, activation identity and server expiry are checked under the bidding/timer mutation lock.

Eligible voters are all current non-host team owners, regardless of connection presence. Zero voters never produces unanimity. Existing room policy prohibits leaving/kicking after the lobby; a disconnect or Exit-to-lobby keeps membership and threshold intact. No new live membership-removal mechanism is introduced.

Each member has one vote. Duplicate clicks with a new requestId return ALREADY_VOTED; an accepted request retried with the same requestId is acknowledged idempotently. Removing a missing vote returns NO_SKIP_VOTE. Other errors include HOST_CANNOT_VOTE, NOT_ROOM_MEMBER, AUCTION_PAUSED, AUCTION_NOT_RUNNING, NO_ACTIVE_PLAYER, STALE_STATE, TIMER_EXPIRED and BIDS_EXIST.

`SKIP_VOTE_UPDATED` broadcasts `{playerId,activationId,votes,required,reason}` where reason is VOTE_CAST, VOTE_REMOVED or BID_ACCEPTED. Each mutation is followed by personalized ROOM_STATE containing `activationId` and `skipVote:{votes,required,hasCurrentUserVoted}`. Clients display the snapshot rather than incrementing local counters. No voter ID list is exposed in the vote event.

Every accepted bid clears existing votes and broadcasts BID_ACCEPTED reset feedback. Invalid bids do not clear votes. Once any accepted bidder exists, new skip votes are disallowed: neither participants nor the host's existing Mark Unsold can discard that accepted bid. Normal bidding continues while votes are incomplete.

At unanimity the server reuses its unsold resolution, with PLAYER_UNSOLD `{playerId,reason:"UNANIMOUS_SKIP"}`. The player is recall-eligible, budgets are untouched, and the normal random selector runs after the configured transition delay (including when ordinary autoAdvance is disabled). If no waiting players remain, the auction remains between rounds for host recall/end. Persistence succeeds before events publish. The active vote array is discarded with the resolved player; new activations start empty. Pausing preserves votes but disallows cast/remove commands until resume.

Votes persist in the existing active-room snapshot as optional `skipVoterUserIds`; older snapshots default to no votes. `unsoldReason` on the player and an appended playerHistory entry preserve UNANIMOUS_SKIP. Recall preserves history; the next activation clears the current outcome reason. No database tables are added.

## Player retention (pre-auction, sequential)
Lobby sub-phase, not a new room status. Phases: NOT_STARTED, TEAM_SELECTING, ALL_TEAMS_COMPLETED, FINALIZED (`OFF` when disabled). The server owns the order and the active team; commands from other teams are rejected. `ROOM_STATE.retention` = {enabled, config:{priceCr:15, maxPerTeam:3, minPerTeam:0}, phase, order:[{teamId,name,order,turnStatus PENDING|ACTIVE|COMPLETED|SKIPPED}], activeTeamId, activeTeamName, progress:{completed,total}, canAct, canSkipForActive, picks:[confirmed picks with teamName, order, confirmedAt, acquisitionType, player], turns:[announcement payloads], lastCompleted, completion, reservedPlayerIds (anonymous ids of all unconfirmed drafts), ownDraft:{players, spentCr, remainingPurseCr} (only the draft owner receives its contents), teams:[{teamId, retainedCount, remainingSlots, spentCr, remainingPurseCr, turnStatus}], totals, finalizedAt}. A reconnecting client (REJOIN_ROOM / REQUEST_STATE) receives the same state and dedupes announcements by `eventId`. Until finalize, confirmed spend is subtracted from the public team fields (`spentCr`, `remainingBudgetCr`); `team.playerIds`, `players` and `soldPlayers` change only at finalize. `soldPlayers` entries carry `acquisitionType` and `isRetained`; GET /api/rooms/:code/teams/:teamId players carry `acquisitionType`, `isRetained`, `acquiredByTeamId`, `acquisitionPriceCr`. `START_AUCTION` fails with RETENTION_NOT_FINALIZED (409) unless the phase is FINALIZED. Once started, join, leave and kick fail with RETENTION_IN_PROGRESS until the host resets; `startingBudgetCr`, `playerPoolSource` and `retention.enabled` are locked (RETENTION_LOCKED, 409). REST: `GET /api/rooms/:code/retention/players?search&group&offset&limit<=100` (members only; groups ALL/GK/CB/FB/CM/CDM/CMID/CAM/WM/ST/W, where CM = CDM+CM+CAM and CMID = CM only; confirmed picks and other teams' reservations are excluded; the viewer's own drafts are flagged `selected`).
## Adding players to a live auction (additive)

Host-only. Allowed while the room is RUNNING or PAUSED; LOBBY and finished rooms answer 409 INVALID_STATE. The live lot, bids, timer, purses, squads, history and the existing selection are never changed. See LIVE_ADD_PLAYERS.md for the model.

HTTP (Bearer auth, per-route body limit 2 MB, 10 requests/min):

- POST /api/rooms/:code/pool-import/preview and POST /api/rooms/:code/pool-import/commit. Body (strict): {source:"CSV"|"FC26_DATABASE"|"DEFAULT_POOL", fileName?, csv?, playerIds?(<=500), potIds?, search?, batchId?(uuid, required for commit)}. CSV text is limited to 1,500,000 characters and 1000 data rows. FC26_DATABASE needs an FC26 room, DEFAULT_POOL a default-pool room (else 409 SOURCE_MISMATCH).
- Response: {mode:"PREVIEW"|"COMMIT", batchId?, duplicate?, sequence, totals:{totalRecords,eligible,added,skipped,rejected,byReason}, rows:[{row,playerId,name,positions?,ovr?,potId?,categoryState?,basePriceCr?,underdog?,status:"ELIGIBLE"|"SKIPPED"|"REJECTED",code,reason}]}.
- Skip codes: DUPLICATE_IN_FILE, RETAINED, CURRENTLY_LIVE, SOLD, ALREADY_UNSOLD, ALREADY_IN_POOL. Reject code: INVALID. Whole-file 400 codes: EMPTY_FILE, INVALID_CSV, MISSING_COLUMNS, TOO_MANY_ROWS, BATCH_ID_REQUIRED; 413 FILE_TOO_LARGE; 403 HOST_REQUIRED / NOT_ROOM_MEMBER; 409 IDEMPOTENCY_CONFLICT.
- Preview never changes state. Commit re-validates against the latest room inside the room lock. Repeating a batchId with the same content returns the stored report with duplicate:true and commits nothing.

Event PLAYER_POOL_UPDATED (emitted only when at least one player was added): {auctionId,roomCode,batchId,addedCount,addedPlayerIds,addedPlayers:[{playerId,category,releaseState:"FOLLOW"|"HELD"}],categoryCounts,heldCount,importedAt}. It is followed by the usual ROOM_STATE at the same sequence.

Command RELEASE_POOL_ADDITIONS (host): payload {roomCode, playerIds?}. Omitting playerIds releases every held addition. Emits POOL_ADDITIONS_RELEASED {playerIds,count}. Errors: NO_HELD_ADDITIONS (409), PLAYER_NOT_RELEASABLE (409).

ROOM_STATE additions: players[].poolMeta {poolStatus:"PENDING",importBatchId,importedAt,importedBy,sourceFile,sourceCategory,release}, playerQueueSummary.heldAdditions, and poolAdditions {pendingCount,followCount,heldCount,held:[{playerId,potId}],batches:[{batchId,at,addedCount,addedPlayerIds,categoryCounts,heldCount,sourceFile,importedBy,totalRecords,skippedCount,rejectedCount}]}. Host viewers also get skipped and rejected lists per batch.
## Crest auction (pre-player-auction)

Optional phase enabled by `settings.crestAuction = { enabled, crestCount (accepted 10..15 only so older rooms load, default 10; the inventory is always the 10 real club crests) }` (default OFF, identical for every participant, host-changeable only in the lobby before the crest auction starts; afterwards `CREST_SETTINGS_LOCKED`). When OFF the flow is unchanged. `room.status` stays `LOBBY` during the crest phases; the authoritative sub-phase is `crestAuction.phase`: `LOBBY -> CREST_AUCTION -> CREST_BUYBACK (optional) -> CREST_COMPLETE -> PLAYER_AUCTION`. With crest ON, `START_AUCTION` is rejected (`CREST_AUCTION_PENDING`); the host uses `CONTINUE_TO_PLAYER_AUCTION`.

Money: crest prices are integer Lakhs (base 50, increment 5, 100 Lakhs = 1 Cr). The global unit (1 unit = 0.5 Cr) is unchanged; player bids stay in Cr/units and are validated against `floor(remainingLakhs / 50)` units. Crest spend never enters `spentUnits`, `purchases` or the squad.

### Commands (all accept `requestId`; payload carries `roomCode` and optional `expectedSequence`)
| Type | Who | Payload extra | Notes |
|---|---|---|---|
| `PLACE_CREST_BID` | any member | `amountLakhs` (int), `crestId?` | Rejections arrive as `BID_REJECTED` with `reason`: `CREST_PHASE_INVALID`, `NO_ACTIVE_CREST`, `TIMER_EXPIRED`, `STALE_STATE`, `CREST_ALREADY_OWNED`, `CREST_TEAM_SKIPPED`, `ALREADY_HIGHEST_BIDDER`, `INVALID_INCREMENT`, `BID_TOO_LOW` (`minimumNextBidLakhs`), `INSUFFICIENT_BUDGET`, `SQUAD_RESERVE_REQUIRED` |
| `START_CREST_AUCTION` | host | none | Retention must be OFF or FINALIZED. Freezes all 10 manifest crests (real club crests, see `frontend/public/crests/CREDITS.md`) into the room. |
| `START_CREST_BUYBACK` | host | none | Only after the inventory is processed, with unsold crests and at least one team without a crest. |
| `SKIP_CREST_BUYBACK` | host | none | Unsold crests stay unassigned; phase becomes `CREST_COMPLETE` only when no team is PENDING, otherwise it stays `CREST_AUCTION` (buyback `SKIPPED`). |
| `END_CREST_BUYBACK` | host | none | Honors an accepted high bid on the live lot, leaves the rest unsold; phase `CREST_COMPLETE` only when no team is PENDING, otherwise back to `CREST_AUCTION` (buyback `ENDED`). |
| `SKIP_CREST` | any member | none | The team declines the crest auction (PENDING -> SKIPPED). No purse change, no crest, no further bids or buyback. A repeat is a silent no-op. Errors (as `ERROR`): `CREST_PHASE_INVALID` (not CREST_AUCTION/CREST_BUYBACK), `CREST_ALREADY_OWNED`, `CREST_SKIP_WHILE_HIGHEST` (holds the top bid on the live lot). |
| `FORCE_COMPLETE_CREST` | host | none | Administrative: every PENDING team becomes SKIPPED (`via: FORCE_COMPLETED`), unprocessed lots become UNSOLD, an active buyback ends, phase `CREST_COMPLETE`. Errors: `CREST_LOT_LIVE` (a lot is live), `CREST_NOTHING_PENDING`, `CREST_PHASE_INVALID`. |
| `CONTINUE_TO_PLAYER_AUCTION` | host | none | Rejected with `CREST_NOT_COMPLETE` until the crest auction and any buyback ended, and with `CREST_DECISIONS_PENDING` while any team is PENDING. Teams without a crest enter the player auction normally. Starts the player auction in the same room (same code and purses). |

Other errors: `CREST_NOT_ENABLED`, `CREST_PHASE_ACTIVE` (join/leave/kick/retention commands once crest started), `NO_UNSOLD_CRESTS`, `RETENTION_NOT_FINALIZED`.

### Events (broadcast to the room; a fresh `ROOM_STATE` follows every commit)
`CREST_AUCTION_STARTED {total, basePriceLakhs}`, `CREST_STARTED {crest, basePriceLakhs, endsAt, activationId, buyback}`, `CREST_BID_UPDATED {crestId, amountLakhs, highestBidderTeamId, minimumNextBidLakhs, endsAt, bidCount}`, `CREST_TIMER_EXTENDED {crestId, endsAt}`, `CREST_SOLD {crestId, teamId, priceLakhs, remainingBudgetCr, crestSpentCr}`, `CREST_UNSOLD {crestId}`, `CREST_INVENTORY_PROCESSED {unsoldCount, eligibleTeamCount}`, `CREST_BUYBACK_STARTED {crestIds, eligibleTeamIds}`, `CREST_BUYBACK_ENDED {reason}`, `CREST_BUYBACK_SKIPPED`, `CREST_TEAM_SKIPPED {teamId, via ('SKIP'|'FORCE_COMPLETED'), pendingCount}` (one per team), `CREST_AUCTION_COMPLETED {owners}`, `PLAYER_AUCTION_PHASE_STARTED {roomCode}`. Each sale also emits `TEAM_UPDATED {teamId}` and `BUDGET_UPDATED {teamId, spentCr, crestSpentCr, remainingBudgetCr}`. `BUDGET_UPDATED` now always carries `crestSpentCr`; `remainingBudgetCr` is exact (for example 98.8).

### Timing
The server owns the lot deadline (`endsAt`), anti-sniping (same settings as players), the auto-advance delay (`transitionDelaySeconds`, exposed as `nextCrestAt`) and re-arms all of them after a restart. Host disconnect never transitions anything. Crest lots are auctioned in manifest order.

### Snapshot
`ROOM_STATE.crestAuction` is `null` when OFF, otherwise `{ enabled, crestCount, baseCrestPriceLakhs, incrementLakhs, phase, inventoryProcessed, buyback ('NONE'|'ACTIVE'|'ENDED'|'SKIPPED'), inventoryPreview (lobby only, from the manifest), inventory[{id,name,imagePath,placeholder,order,basePriceLakhs,status,ownerTeamId,finalPriceLakhs,buyback}], active{crestId,activationId,currentBidLakhs,currentBidCr,highestBidderTeamId,minimumNextBidLakhs,endsAt,remainingTimeMs,biddingOpen,bidCount,startedAt,buyback}|null, nextCrestAt, teams[{teamId,decision ('PENDING'|'PURCHASED'|'SKIPPED'),decisionVia ('SKIP'|'FORCE_COMPLETED'|null),decisionAt,crestId,crestSpentLakhs,crestSpentCr,remainingPurseCr,eligible,isHighest}], viewer{teamId,ownCrestId,canBid,maximumPermittedBidLakhs,decision,canSkip,skipBlockedReason (null|'CREST_PHASE_INVALID'|'CREST_ALREADY_OWNED'|'CREST_TEAM_SKIPPED'|'CREST_SKIP_WHILE_HIGHEST')}, recentBids[], activity[], overview{owners,teamsWithoutCrest,unsoldCrestIds,counts{totalTeams,purchased,skipped,pending,completed,soldCrests,unsoldCrests},pendingTeamIds,skippedTeamIds,noCrestsLeft,canContinue,canForceComplete}|null }`. `activity` entries use kinds `CREST_BID`, `CREST_SOLD`, `CREST_UNSOLD`, `CREST_SKIPPED` (`detail` = via) (also merged into the room `activity`). Team DTOs add `crestDecision` (null when crest is OFF).

Decision rules: status is derived, never stored per team: PURCHASED if the team owns a crest, SKIPPED if `crestAuction.decisions` holds a record for it, else PENDING (snapshots without `decisions` derive PURCHASED/PENDING in flight and SKIPPED once the crest phase closed). Only PENDING teams may bid or join buyback. The phase reaches `CREST_COMPLETE` only when no team is PENDING (or via `FORCE_COMPLETE_CREST`); when the queue or buyback ends with PENDING teams the phase stays `CREST_AUCTION` so they can still skip. When the last PENDING team decides, a live lot with no bid is settled UNSOLD immediately and the remaining lots close UNSOLD. Team DTOs add `initialPurseCr`, `crestSpentCr`, `playerSpentCr`, `remainingBudgetCr`, `crestEnabled`, `crestId`, `crest {id,name,imagePath,placeholder,finalPriceLakhs}|null`. `ongoingStatus` is `CREST_AUCTION` during the crest phases and `resumePath` is `/room/{code}/crest`; `GET /api/me/rooms` summaries add `crest {phase, activeCrestName, soldCount, total}`. `GET /api/crests/manifest` returns the editable manifest preview.
