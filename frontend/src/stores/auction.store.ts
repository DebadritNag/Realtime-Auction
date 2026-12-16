import { create } from 'zustand';
import type { Player,Team,Bid,AISuggestion } from '@/types';
import type { RoomStateDTO,ServerEvent,HostCommand,CrestHostCommand } from '@/types/backend';
import { webSocketService } from '@/services/websocket.service';
import { roomService } from '@/services/room.service';
import { mapPlayer,mapTeams,mapRecommendation } from '@/services/contract';
import { useRoomStore } from './room.store';
import { normalizeError,ApiError } from '@/services/api';
import { recommendationFetcher,type RecommendationStatus } from '@/services/recommendation.service';
import { backoffDelay } from '@/services/websocket.service';
import { croreToUnits } from '@/lib/money';
import { toast } from './toast.store';
import { FRESH_ANNOUNCEMENT_MS,fromCompletion,fromTurn,loadSeen,saveSeen,trimSeen,type RetentionAnnouncement } from '@/lib/retention-announcements';
/** Live activity line. Filled only from backend-confirmed events. */
export interface ActivityEntry {id:string;kind:'BID'|'SOLD'|'UNSOLD'|'RECALLED'|'SQUAD'|'RETENTION';at:number;teamName?:string;playerName?:string;amountCr?:number;detail?:string}
export interface SoldOverlayState {active:boolean;player:Player|null;winningTeam:Team|null;price:number}
export interface UnsoldOverlayState {active:boolean;player:Player|null;recallCount:number;reason?:'UNANIMOUS_SKIP'}
/** Backend-confirmed result drawn as a stamp on the player card. id = confirming event sequence + player id; each id is shown once. */
export interface ResultStamp {id:string;kind:'SOLD'|'UNSOLD';playerId:string;team:Team|null;priceCr?:number}
export interface PoolNotice {batchId:string;count:number;playerIds:string[];at:number}
interface Store{
 roomCode:string|null;snapshot:RoomStateDTO|null;sequence:number;auctionStatus:string;activePlayer:Player|null;
 currentBid:number;highestBidder:Team|null;endsAt:number|null;remainingTimeMs:number|null;serverTimeOffset:number;
 minimumNextBid:number;maximumPermittedBid:number;currentPot:string;teams:Team[];players:Player[];recentBids:Bid[];aiSuggestion:AISuggestion|null;
 /** Only an authoritative room lookup (REST /state 404 ROOM_NOT_FOUND or WS ROOM_NOT_FOUND) may set roomMissing. */
 roomMissing:boolean;syncNotice:string|null;recommendationStatus:RecommendationStatus;
 skipVoteNotice:string|null;soldOverlay:SoldOverlayState;unsoldOverlay:UnsoldOverlayState;resultStamp:ResultStamp|null;bidErrorNotice:string|null;
 retentionAnnouncement:RetentionAnnouncement|null;retentionQueue:RetentionAnnouncement[];retentionSeen:string[];activityFeed:ActivityEntry[];
 dismissRetentionAnnouncement:()=>void;
 /** Set only by a server PLAYER_POOL_UPDATED event, once per batch. Never by ROOM_STATE or a local import response. */
 poolNotice:PoolNotice|null;dismissPoolNotice:()=>void;
 initAuction:(code:string)=>void;leaveAuction:()=>void;handleServerEvent:(e:ServerEvent)=>void;
 placeBid:(amount:number)=>void;placeCrestBid:(amountLakhs:number)=>void;crestCommand:(type:CrestHostCommand)=>Promise<void>;skipCrest:()=>Promise<void>;hostCommand:(type:HostCommand)=>Promise<void>;hostPause:()=>void;hostResume:()=>void;hostSkip:()=>void;hostEnd:()=>void;
 reconnect:()=>void;clearBidError:()=>void;dismissSoldOverlay:()=>void;dismissUnsoldOverlay:()=>void;
}
let unsubscribe:(()=>void)|undefined;let generation=0;
let stampTimer:ReturnType<typeof setTimeout>|undefined;let lastStampId:string|null=null;
/** The stamp stays on the card this long; a result event older than STAMP_MAX_AGE_MS (replay, reconnect) is never animated. */
const STAMP_HOLD_MS=3000,STAMP_MAX_AGE_MS=8000;
let syncTimer:ReturnType<typeof setTimeout>|undefined;
const SYNC_RETRY_LIMIT=5;
let noticeTimer:ReturnType<typeof setTimeout>|undefined;
const bidFail=(message:string)=>{toast.error(message);useAuctionStore.setState({bidErrorNotice:message});};
let seenLoadedKey:string|null=null;
const seenPoolBatches=new Set<string>();
const FEED_LIMIT=60;
const SEQUENCE_EXEMPT=new Set(['ROOM_STATE','PRESENCE_UPDATED','ERROR','BID_REJECTED','COMMAND_ACK','PONG','CONNECTED']);
const initial={
 poolNotice:null as PoolNotice|null,
 retentionAnnouncement:null,retentionQueue:[] as RetentionAnnouncement[],retentionSeen:[] as string[],activityFeed:[] as ActivityEntry[],
 roomMissing:false,syncNotice:null as string|null,recommendationStatus:'idle' as RecommendationStatus,
 skipVoteNotice:null,roomCode:null,snapshot:null,sequence:0,auctionStatus:'LOBBY',activePlayer:null,currentBid:0,highestBidder:null,endsAt:null,
 remainingTimeMs:null,serverTimeOffset:0,minimumNextBid:0,maximumPermittedBid:0,currentPot:'',teams:[],players:[],recentBids:[],aiSuggestion:null,
 soldOverlay:{active:false,player:null,winningTeam:null,price:0},unsoldOverlay:{active:false,player:null,recallCount:0},resultStamp:null as ResultStamp|null,bidErrorNotice:null,
};
const retentionText=(d?:string)=>d==='SKIPPED'?'skipped retention':d?.startsWith('RETAINED:')?'retained '+d.slice(9)+' player(s)':d;
const feedWith=(feed:ActivityEntry[],entry:ActivityEntry)=>feed.some(e=>e.id===entry.id)?feed:[entry,...feed].slice(0,FEED_LIMIT);
/** Show an announcement once per backend event id; ids are remembered per room and user across refreshes. */
function offerAnnouncement(a:RetentionAnnouncement){
 const s=useAuctionStore.getState();
 if(s.retentionSeen.includes(a.id))return;
 const seen=trimSeen([...s.retentionSeen,a.id]);
 const uid=s.snapshot?.currentUserTeam.userId;if(s.roomCode&&uid)saveSeen(s.roomCode,uid,seen);
 if(s.retentionAnnouncement)useAuctionStore.setState({retentionSeen:seen,retentionQueue:[...s.retentionQueue,a]});
 else useAuctionStore.setState({retentionSeen:seen,retentionAnnouncement:a});
}
function markSeen(id:string){
 const s=useAuctionStore.getState();if(s.retentionSeen.includes(id))return;
 const seen=trimSeen([...s.retentionSeen,id]);
 const uid=s.snapshot?.currentUserTeam.userId;if(s.roomCode&&uid)saveSeen(s.roomCode,uid,seen);
 useAuctionStore.setState({retentionSeen:seen});
}
/** ROOM_STATE carries the persisted turns: recent unseen ones are announced, old ones are only remembered. */
function syncAnnouncements(s:RoomStateDTO,serverTime:number){
 const key=s.roomCode+':'+s.currentUserTeam.userId;
 if(seenLoadedKey!==key){
  seenLoadedKey=key;
  const stored=loadSeen(s.roomCode,s.currentUserTeam.userId);
  useAuctionStore.setState(c=>({retentionSeen:trimSeen([...new Set([...stored,...c.retentionSeen])])}));
 }
 const r=s.retention;if(!r)return;
 const all=[...r.turns.map(fromTurn),...(r.completion?[fromCompletion(r.completion)]:[])].sort((a,b)=>a.at-b.at);
 for(const a of all){
  if(useAuctionStore.getState().retentionSeen.includes(a.id))continue;
  if(serverTime-a.at<FRESH_ANNOUNCEMENT_MS)offerAnnouncement(a);else markSeen(a.id);
 }
}
/** Toasts for backend-confirmed crest events. The activity feed itself comes from the persisted snapshot. */
function crestToast(event:ServerEvent,state:Store){
 const crest=state.snapshot?.crestAuction;if(!crest)return;
 const mine=state.snapshot?.currentUserTeam.id;
 const lot=(id:string)=>crest.inventory.find(l=>l.id===id);
 const team=(id:string|null|undefined)=>state.teams.find(t=>t.id===id);
 switch(event.type){
  case 'CREST_STARTED':toast.info(event.payload.crest.name+' is up for auction at '+event.payload.basePriceLakhs+' Lakhs.');break;
  case 'CREST_BID_UPDATED':{
   const p=event.payload;
   if(p.highestBidderTeamId===mine)toast.success('Your bid of '+p.amountLakhs+' Lakhs is the highest.');
   else if(crest.active?.highestBidderTeamId===mine&&mine)toast.warning('You were outbid: '+(team(p.highestBidderTeamId)?.name??'Another team')+' bid '+p.amountLakhs+' Lakhs.');
   break;}
  case 'CREST_SOLD':{
   const p=event.payload,name=lot(p.crestId)?.name??'The crest';
   if(p.teamId===mine)toast.success('You acquired '+name+' for '+p.priceLakhs+' Lakhs.');
   else toast.info(name+' sold to '+(team(p.teamId)?.name??'a team')+' for '+p.priceLakhs+' Lakhs.');
   break;}
  case 'CREST_UNSOLD':toast.info((lot(event.payload.crestId)?.name??'The crest')+' went unsold.');break;
  case 'CREST_TEAM_SKIPPED':{
   const p=event.payload,name=team(p.teamId)?.name??'A team';
   if(p.via==='FORCE_COMPLETED')toast.info(p.teamId===mine?'The host completed the crest auction. You have no crest.':name+' was marked as skipped by the host.');
   else toast.info(p.teamId===mine?'You skipped the crest auction.':name+' skipped the crest auction.');
   break;}
  case 'CREST_BUYBACK_STARTED':toast.info('Unsold crest buyback has started. Teams without a crest can bid.');break;
  case 'CREST_BUYBACK_ENDED':toast.info('Unsold crest buyback has ended.');break;
  case 'CREST_BUYBACK_SKIPPED':toast.info('The host skipped the unsold crest buyback.');break;
  case 'CREST_AUCTION_COMPLETED':toast.success('The crest auction is complete.');break;
  case 'PLAYER_AUCTION_PHASE_STARTED':toast.success('The player auction is starting.');break;
 }
}
/** Stamp a backend-confirmed result once: skips an id already shown and events too old to be a live result (reconnect replays). */
function showStamp(event:ServerEvent,r:Omit<ResultStamp,'id'>){
 const id=event.sequence+':'+r.playerId;
 if(id===lastStampId)return;
 lastStampId=id;
 const age=Date.now()+useAuctionStore.getState().serverTimeOffset-event.serverTime;
 if(age>STAMP_MAX_AGE_MS)return;
 clearTimeout(stampTimer);
 useAuctionStore.setState({resultStamp:{id,...r}});
 stampTimer=setTimeout(()=>{if(useAuctionStore.getState().resultStamp?.id===id)useAuctionStore.setState({resultStamp:null});},STAMP_HOLD_MS);
}
export const useAuctionStore=create<Store>((set,get)=>({
 ...initial,
 initAuction:code=>{
  if(get().roomCode===code)return;
  get().leaveAuction();set({roomCode:code});const current=++generation;
  unsubscribe=webSocketService.subscribe(e=>get().handleServerEvent(e));
  // REST handles direct refresh/membership errors; socket replaces this with its newest snapshot.
  const loadState=(attempt:number)=>{
   void roomService.getState(code).then(s=>{if(current===generation)get().handleServerEvent({type:'ROOM_STATE',payload:s,roomId:s.roomId,sequence:s.sequence,serverTime:s.serverTime});})
    .catch(e=>{
     if(current!==generation)return;
     const err=normalizeError(e);
     // Only the authoritative lookup answering 404 ROOM_NOT_FOUND proves the room is gone.
     if(err instanceof ApiError&&err.status===404&&err.code==='ROOM_NOT_FOUND'){set({roomMissing:true,syncNotice:null});return;}
     // Anything else (429, 5xx, network, 401/403) keeps the last known state and retries a bounded number of times.
     set({syncNotice:err.message});
     if(attempt>=SYNC_RETRY_LIMIT||err.status===401||err.status===403)return;
     clearTimeout(syncTimer);
     syncTimer=setTimeout(()=>{if(current===generation&&!get().snapshot)loadState(attempt+1);},Math.max(err.retryAfterMs??0,backoffDelay(attempt)));
    });
  };
  loadState(0);
  webSocketService.connect(code);
 },
 leaveAuction:()=>{generation++;unsubscribe?.();unsubscribe=undefined;recommendationFetcher.reset();clearTimeout(syncTimer);clearTimeout(noticeTimer);clearTimeout(stampTimer);lastStampId=null;webSocketService.disconnect();seenLoadedKey=null;seenPoolBatches.clear();set(initial);useRoomStore.getState().reset();},
 dismissPoolNotice:()=>set({poolNotice:null}),
 dismissRetentionAnnouncement:()=>{const s=get();const [next,...rest]=s.retentionQueue;set({retentionAnnouncement:next??null,retentionQueue:rest});},
 handleServerEvent:event=>{
  const state=get();
  if(event.roomId&&state.snapshot&&event.roomId!==state.snapshot.roomId)return;
  // Replayed or stale events are dropped; snapshots, presence and socket-local events are always evaluated.
  if(event.roomId&&event.sequence>0&&!SEQUENCE_EXEMPT.has(event.type)&&event.sequence<=state.sequence)return;
  if(event.roomId&&event.sequence<state.sequence&&event.type!=='ERROR')return;
  if(event.type==='ROOM_STATE'){
   const s=event.payload;if(s.roomCode!==state.roomCode||s.sequence<state.sequence)return;
   const teams=mapTeams(s),players=s.players.map(p=>mapPlayer(p,s));
   const playerChanged=s.activePlayerId!==state.activePlayer?.id || s.activationId!==state.snapshot?.activationId;
   clearTimeout(syncTimer);
   set({roomMissing:false,syncNotice:null,snapshot:s,sequence:s.sequence,auctionStatus:s.status==='RUNNING'?'LIVE':s.status,teams,players,
    activePlayer:players.find(p=>p.id===s.activePlayerId)??null,currentBid:s.currentBidCr??0,
    highestBidder:teams.find(t=>t.id===s.highestBidderTeamId)??null,minimumNextBid:s.minimumNextBidCr??0,
    maximumPermittedBid:s.maximumPermittedBidCr,endsAt:s.endsAt,remainingTimeMs:s.remainingTimeMs,
    serverTimeOffset:event.serverTime-Date.now(),currentPot:s.activePotId??'',
    ...(playerChanged?{aiSuggestion:null,recentBids:[],skipVoteNotice:null}:{}),
    // The persisted snapshot is the source of the feed and recent bids, so a refresh restores them without duplicates.
    ...(s.activity?{activityFeed:s.activity.filter((a):a is typeof a&{kind:ActivityEntry['kind']}=>!a.kind.startsWith('CREST_')).slice(0,FEED_LIMIT).map(a=>({id:a.id,kind:a.kind,at:a.at,teamName:a.teamName,playerName:a.playerName,amountCr:a.amountCr,detail:a.kind==='RETENTION'?retentionText(a.detail):a.detail}))}:{}),
    ...(s.recentBids?{recentBids:s.recentBids.map(b=>{const team=teams.find(t=>t.id===b.teamId);return {id:b.id,amount:b.amountCr,teamId:b.teamId,teamName:team?.name??b.teamName,teamShortName:team?.shortName,bidderId:team?.managerId,bidderUsername:team?.managerUsername,timestamp:b.at} as Bid;})}:{})});
   useRoomStore.getState().applySnapshot(s);
   syncAnnouncements(s,event.serverTime);
   // Recommendations are informational: fetched only when the active player or the current bid changes, never per snapshot.
   if(s.status==='RUNNING'&&s.activePlayerId){
    recommendationFetcher.request(s.roomCode,s.roomCode+'|'+(s.activationId??s.activePlayerId)+'|'+(s.currentBidCr??0),{
     result:r=>{if(get().roomCode===s.roomCode&&get().snapshot?.activePlayerId===r.playerId)set({aiSuggestion:mapRecommendation(r)});},
     status:recommendationStatus=>{if(get().roomCode===s.roomCode){set({recommendationStatus});if(recommendationStatus==='unavailable')toast.warning('Recommendations temporarily unavailable. The auction is not affected.');}},
    });
   }else{recommendationFetcher.reset();set({recommendationStatus:'idle',aiSuggestion:null});}
  }else if(event.type==='PRESENCE_UPDATED'&&state.snapshot){
   const s={...state.snapshot,connectedUsers:event.payload.connectedUsers,...(event.payload.teamPresence?{teamPresence:event.payload.teamPresence}:{})};
   set({snapshot:s,teams:mapTeams(s)});useRoomStore.getState().applySnapshot(s);
  }else if(event.type==='BID_UPDATED'){
   const team=state.teams.find(t=>t.id===event.payload.highestBidderTeamId);
   if(team)set({recentBids:[{id:String(event.sequence),amount:event.payload.amountCr,teamId:team.id,teamName:team.name,teamShortName:team.shortName,bidderId:team.managerId,bidderUsername:team.managerUsername,timestamp:event.serverTime},...state.recentBids].slice(0,20),
    activityFeed:feedWith(state.activityFeed,{id:event.sequence+'-bid',kind:'BID',at:event.serverTime,teamName:team.name,playerName:state.players.find(p=>p.id===event.payload.playerId)?.name,amountCr:event.payload.amountCr})});
  }else if(event.type==='PLAYER_POOL_UPDATED'){
   // Only the pool notice changes; the live lot, bid, bidder and timer come from their own events and snapshots.
   const p=event.payload;
   if(p.addedCount>0&&!seenPoolBatches.has(p.batchId)){
    seenPoolBatches.add(p.batchId);
    set({poolNotice:{batchId:p.batchId,count:p.addedCount,playerIds:p.addedPlayerIds,at:event.serverTime}});
   }
  }else if(event.type==='SKIP_VOTE_UPDATED'){
   if(event.payload.reason==='BID_ACCEPTED'){set({skipVoteNotice:'Skip votes reset after a valid bid.'});toast.info('Skip votes reset after a valid bid.');}
  }else if(event.type==='PLAYER_STARTED'){
   set({skipVoteNotice:null});
   clearTimeout(stampTimer);
   set({soldOverlay:initial.soldOverlay,unsoldOverlay:initial.unsoldOverlay,resultStamp:null,bidErrorNotice:null});
  }else if(event.type==='PLAYER_SOLD'){
   const soldPlayer=state.players.find(p=>p.id===event.payload.playerId)??null,soldTeam=state.teams.find(t=>t.id===event.payload.teamId)??null;
   let feed=feedWith(state.activityFeed,{id:event.sequence+'-sold',kind:'SOLD',at:event.serverTime,teamName:soldTeam?.name,playerName:soldPlayer?.name,amountCr:event.payload.priceCr});
   feed=feedWith(feed,{id:event.sequence+'-squad',kind:'SQUAD',at:event.serverTime,teamName:soldTeam?.name,playerName:soldPlayer?.name,detail:'Squad size '+event.payload.teamPlayerCount});
   set({activityFeed:feed,soldOverlay:{active:true,player:soldPlayer,winningTeam:soldTeam,price:event.payload.priceCr}});
   showStamp(event,{kind:'SOLD',playerId:event.payload.playerId,team:soldTeam,priceCr:event.payload.priceCr});
  }else if(event.type==='PLAYER_UNSOLD'){
   const unsoldPlayer=state.players.find(p=>p.id===event.payload.playerId)??null;
   set({activityFeed:feedWith(state.activityFeed,{id:event.sequence+'-unsold',kind:'UNSOLD',at:event.serverTime,playerName:unsoldPlayer?.name}),
    unsoldOverlay:{active:true,player:unsoldPlayer,recallCount:(state.snapshot?.unsoldPlayers.length??0)+1,reason:event.payload.reason}});
   showStamp(event,{kind:'UNSOLD',playerId:event.payload.playerId,team:null});
  }else if(event.type==='RETENTION_TEAM_CONFIRMED'){
   offerAnnouncement(fromTurn(event.payload));
   const t=event.payload;
   set({activityFeed:feedWith(get().activityFeed,{id:event.sequence+'-retention',kind:'RETENTION',at:t.at,teamName:t.teamName,detail:t.kind==='SKIPPED'?'skipped retention':'retained '+t.players.map(p=>p.name).join(', ')})});
  }else if(event.type==='RETENTION_ALL_COMPLETED'){
   offerAnnouncement(fromCompletion(event.payload));
  }else if(event.type==='RETENTION_RESET'){
   set({retentionAnnouncement:null,retentionQueue:[]});
  }else if(event.type.startsWith('CREST_')||event.type==='PLAYER_AUCTION_PHASE_STARTED'){
   crestToast(event,state);
  }else if(event.type==='BID_REJECTED'||event.type==='ERROR'){toast.error(event.payload.message);set({bidErrorNotice:event.payload.message,...(event.type==='ERROR'&&event.payload.reason==='ROOM_NOT_FOUND'?{roomMissing:true}:{})});}
 },
 placeBid:amount=>{
  const s=get().snapshot;if(!s?.activePlayerId)return;
  try{croreToUnits(amount);}catch(e){bidFail(normalizeError(e).message);return;}
  void webSocketService.send({type:'PLACE_BID',payload:{roomCode:s.roomCode,amountCr:amount,playerId:s.activePlayerId}}).catch(e=>bidFail(normalizeError(e).message));
 },
 placeCrestBid:amountLakhs=>{
  const s=get().snapshot;if(!s?.crestAuction?.active)return;
  if(!Number.isSafeInteger(amountLakhs)||amountLakhs<=0){bidFail('Enter a whole number of Lakhs.');return;}
  void webSocketService.send({type:'PLACE_CREST_BID',payload:{roomCode:s.roomCode,amountLakhs,crestId:s.crestAuction.active.crestId}}).catch(e=>bidFail(normalizeError(e).message));
 },
 crestCommand:async type=>{
  const code=get().roomCode;if(!code)return;
  try{await webSocketService.send({type,payload:{roomCode:code}});}catch(e){bidFail(normalizeError(e).message);throw e;}
 },
 skipCrest:async()=>{
  const code=get().roomCode;if(!code)return;
  try{await webSocketService.send({type:'SKIP_CREST',payload:{roomCode:code}});}catch(e){bidFail(normalizeError(e).message);throw e;}
 },
 hostCommand:async type=>{
  const code=get().roomCode;if(!code)return;
  try{await webSocketService.send({type,payload:{roomCode:code}});}catch(e){bidFail(normalizeError(e).message);throw e;}
 },
 hostPause:()=>{void get().hostCommand('PAUSE_AUCTION').catch(()=>{});},
 hostResume:()=>{void get().hostCommand('RESUME_AUCTION').catch(()=>{});},
 hostSkip:()=>{void get().hostCommand(get().activePlayer?'MARK_UNSOLD':'NEXT_PLAYER').catch(()=>{});},
 hostEnd:()=>{void get().hostCommand('END_AUCTION').catch(()=>{});},
 reconnect:()=>{webSocketService.reconnect();},
 clearBidError:()=>set({bidErrorNotice:null}),
 dismissSoldOverlay:()=>set({soldOverlay:initial.soldOverlay}),dismissUnsoldOverlay:()=>set({unsoldOverlay:initial.unsoldOverlay}),
}));
