export interface PlayerImageSource {id?:string;externalId?:string;name?:string;imageUrl?:string;photoUrl?:string;localImagePath?:string;source?:string;isSecretHero?:boolean;metadata?:Record<string,unknown>;database?:string;sourceId?:string}
export const DEFAULT_PLAYER_IMAGE='/images/players/default-player.webp';
export const FC27_IMAGE_DIR='/images/players/fc27/';
/** Matches the slug used by the image download script for heroes: name.toLowerCase().replace(/[^a-z0-9]/g,'_') */
export function heroImageSlug(name:string):string{
 return 'hero_'+name.toLowerCase().replace(/[^a-z0-9]/g,'_')+'.webp';
}
/** FC27 players are ids "fc27:<sofifaId>". The numeric part equals an FC26 id, so it must never reach /images/players/<id>.webp. */
export function fc27SourceId(player:PlayerImageSource):string|null{
 const sources=[player.id,player.externalId,player.metadata?.externalSourceKey,player.metadata?.externalId];
 for(const value of sources){
  if(typeof value==='string'){const match=/^fc27:(\d+)$/.exec(value);if(match)return match[1]!;}
 }
 if(player.database==='FC27'&&typeof player.sourceId==='string'&&/^\d+$/.test(player.sourceId))return player.sourceId;
 return null;
}
export function isFc27Image(player:PlayerImageSource):boolean{return player.database==='FC27'||fc27SourceId(player)!==null;}
export function getPlayerImageCandidates(player:PlayerImageSource):string[]{
 if(isFc27Image(player)){
  const sourceId=fc27SourceId(player);
  // Own namespaced file first, then the dataset CDN url (https only), then the silhouette. Never an FC26 numeric file.
  return [...new Set([
   sourceId?`${FC27_IMAGE_DIR}${sourceId}.webp`:null,
   ...[player.imageUrl,player.photoUrl].filter((url):url is string=>Boolean(url&&(url.startsWith(FC27_IMAGE_DIR)||/^https:\/\//.test(url)))),
   DEFAULT_PLAYER_IMAGE
  ].filter((url):url is string=>Boolean(url)))];
 }
 const raw=[player.externalId,player.metadata?.externalSourceKey,player.metadata?.externalId,player.id].find(x=>typeof x==='string'&&/^\d+$/.test(x));
 const local=player.localImagePath;
 const isHero=player.isSecretHero||player.source==='SECRET_HERO';
 return [...new Set([
  local?.startsWith('/images/players/')?local:null,
  raw?`/images/players/${raw}.webp`:null,
  // Heroes have no numeric id — resolve by name slug
  isHero&&player.name?`/images/players/${heroImageSlug(player.name)}`:null,
  ...[player.imageUrl,player.photoUrl].filter((url):url is string=>Boolean(url&&(/^(https?:\/\/|\/images\/players\/)/.test(url)))),
  DEFAULT_PLAYER_IMAGE
 ].filter((url):url is string=>Boolean(url)))];
}
export const getPlayerImageUrl=(player:PlayerImageSource)=>getPlayerImageCandidates(player)[0]!;
