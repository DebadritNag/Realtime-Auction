import type { Player,Team,AuctionRoom,RoomSettings,AISuggestion } from '@/types';
import type { PlayerDTO,RoomStateDTO,SettingsDTO,RecommendationDTO,TeamDTO } from '@/types/backend';
export function mapPlayer(p:PlayerDTO,s:RoomStateDTO):Player{
 const purchase=s.soldPlayers.find(sale=>sale.playerId===p.id);
 const stat=(short:string,long:string)=>p.stats[short]??p.stats[long]??null;
 return {id:p.id,name:p.name,ovr:p.ovr,
 // position: broad category for filtering/squad logic (GK|DEF|MID|ATT)
 position:p.position==='FWD'?'ATT':p.position,
 // subPosition: specific football position (CB, LB, ST, CM, etc.) for display
 subPosition:p.subPosition||undefined,
 club:p.club??'',nationality:p.nationality??'',flagEmoji:'',age:p.age??null,preferredFoot:p.preferredFoot??null,
 basePrice:p.basePriceCr,stats:{pac:stat('pac','pace'),sho:stat('sho','shooting'),pas:stat('pas','passing'),dri:stat('dri','dribbling'),def:stat('def','defending'),phy:stat('phy','physical')},
 pot:p.potId,photoUrl:p.photoUrl,
 ...(p.database==='FC27'?{database:'FC27' as const,attributeSet:p.attributeSet??(p.position==='GK'?'GK' as const:'OUTFIELD' as const),...(p.gkStats?{gkStats:p.gkStats}:{}),...(p.sourceId?{sourceId:p.sourceId}:{}),
  ...(p.skillMoves!=null?{skillMoves:p.skillMoves}:{}),...(p.weakFoot!=null?{weakFoot:p.weakFoot}:{}),...(p.traits?.length?{traits:p.traits}:{})}:{}),
 ...(p.playerTag==='UNDERDOG'?{playerTag:'UNDERDOG' as const}:{}),draftPool:p.draftPool,sourceCategory:p.sourceCategory,positions:p.positions,potential:p.potential,fullName:p.fullName,
 isRetained:purchase?.isRetained===true||purchase?.acquisitionType==='RETENTION',
 ...(p.poolMeta?{isNew:p.status==='WAITING',poolBatchId:p.poolMeta.importBatchId,releaseState:p.poolMeta.release}:{}),
 status:({WAITING:'waiting',ACTIVE:'live',SOLD:'sold',UNSOLD:'unsold',SKIPPED:'skipped'} as const)[p.status],
 soldPrice:purchase?.priceCr??undefined,...(purchase?.restoredFromSnapshot?{restoredFromSnapshot:true,...(purchase.recordedPriceCr!=null?{recordedPrice:purchase.recordedPriceCr}:{})}:{}),soldToTeamId:purchase?.teamId,soldToTeamName:s.teams.find(t=>t.id===purchase?.teamId)?.name};
}
// Resolve manager username: prefer backend-supplied username, fall back to neutral label
function resolveUsername(t:TeamDTO & {managerUsername?:string},isCurrentUser:boolean,index:number):string {
 if(t.managerUsername)return t.managerUsername;
 // Backend may not have username for offline connections — use neutral fallback
 return isCurrentUser?'you':'manager'+(index+1);
}
export function mapTeams(s:RoomStateDTO):Team[]{
 const players=s.players.map(p=>mapPlayer(p,s));
 return s.teams.map((t,i)=>{
  const squad=players.filter(p=>t.playerIds.includes(p.id));
  const isCurrentUser=t.id===s.currentUserTeam.id;
  const unclaimed=t.claimed===false;
  const username=unclaimed?'unclaimed':resolveUsername(t as TeamDTO & {managerUsername?:string},isCurrentUser,i);
  return {id:t.id,name:t.name,shortName:t.name.split(/\s+/).map(x=>x[0]).join('').slice(0,4).toUpperCase(),
   logo:t.logoEmoji??'⚽',accentColor:['#00ff87','#38bdf8','#f59e0b','#a78bfa'][i%4],managerId:t.userId,
   managerUsername:username,isCurrentUser,
   budgetTotal:t.startingBudgetCr,budgetSpent:t.spentCr,budgetRemaining:t.remainingBudgetCr,squadCount:t.playersOwned,squad,
   positions:{gk:squad.filter(p=>p.position==='GK').length,def:squad.filter(p=>p.position==='DEF').length,mid:squad.filter(p=>p.position==='MID').length,att:squad.filter(p=>p.position==='ATT').length,total:squad.length},
   ready:false,connected:!unclaimed&&s.connectedUsers.includes(t.userId),
   retainedCount:t.retainedCount??0,retentionSpent:t.retentionSpentCr??0,auctionPurse:t.auctionPurseCr??t.startingBudgetCr,
   ...(t.claimed===undefined?{}:{claimed:t.claimed}),
   ...(t.crestEnabled?{crestEnabled:true,initialPurse:t.initialPurseCr??t.startingBudgetCr,crestSpent:t.crestSpentCr??0,playerSpent:t.playerSpentCr??t.spentCr,
    crest:t.crest?{id:t.crest.id,name:t.crest.name,imagePath:t.crest.imagePath,placeholder:t.crest.placeholder}:null}:{})};
 });
}
export function mapSettings(s:SettingsDTO,name:string):RoomSettings{
 return {auctionName:name,numberOfTeams:s.numberOfTeams,startingBudget:s.startingBudgetCr,minSquadSize:s.minSquadSize,maxSquadSize:s.maxSquadSize,
 playerTimerSeconds:s.playerTimerSeconds,antiSnipingEnabled:s.antiSnipingEnabled,antiSnipingThresholdSeconds:s.antiSnipingThresholdSeconds,
 timerResetDurationSeconds:s.antiSnipingResetSeconds,minPlayerBasePrice:s.minimumBasePriceCr,playerPoolSource:s.playerPoolSource==='FC26'?'fc26':s.playerPoolSource==='FC27'?'fc27':'default',retentionEnabled:s.retention?.enabled===true,crestAuctionEnabled:s.crestAuction?.enabled===true,crestCount:s.crestAuction?.crestCount??12};
}
export function settingsToDTO(s:Partial<RoomSettings>):Partial<SettingsDTO>{
 return Object.fromEntries(Object.entries({numberOfTeams:s.numberOfTeams,startingBudgetCr:s.startingBudget,minSquadSize:s.minSquadSize,maxSquadSize:s.maxSquadSize,
 playerTimerSeconds:s.playerTimerSeconds,antiSnipingEnabled:s.antiSnipingEnabled,antiSnipingThresholdSeconds:s.antiSnipingThresholdSeconds,
 antiSnipingResetSeconds:s.timerResetDurationSeconds,minimumBasePriceCr:s.minPlayerBasePrice,
 playerPoolSource:s.playerPoolSource===undefined?undefined:s.playerPoolSource==='fc26'?'FC26':s.playerPoolSource==='fc27'?'FC27':'DEFAULT',
 retention:s.retentionEnabled===undefined?undefined:{enabled:s.retentionEnabled},
 crestAuction:s.crestAuctionEnabled===undefined?undefined:{enabled:s.crestAuctionEnabled,crestCount:s.crestCount??12}}).filter(([,v])=>v!==undefined));
}
export function mapRoom(s:RoomStateDTO):AuctionRoom{
 return {roomCode:s.roomCode,name:s.room.auctionName,hostId:s.host.userId,hostUsername:s.teams.find(t=>t.userId===s.host.userId)?.name??'Host',
 status:s.status==='RUNNING'?'LIVE':s.status,settings:mapSettings(s.settings,s.room.auctionName),teams:mapTeams(s),createdAt:new Date(s.room.createdAt).toISOString(),
 participants:s.teams.map(t=>({userId:t.userId,username:t.name,teamId:t.id,teamName:t.name,isHost:t.userId===s.host.userId,connected:s.connectedUsers.includes(t.userId),ready:false}))};
}
export const mapRecommendation=(r:RecommendationDTO):AISuggestion=>({recommendedRange:[r.recommendedMinCr,r.recommendedMaxCr],suggestedCeiling:r.suggestedCeilingCr,
 reasons:r.reasons,warnings:r.warnings,riskLevel:r.budgetRisk==='LOW'?'LOW RISK':r.budgetRisk==='HIGH'?'HIGH RISK':'BALANCED'});
