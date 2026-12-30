'use strict';
// Identity evidence is title/episode metadata and the request-response link
// graph, not a provider's display label or a guess from similar titles.
// This module never downloads media or performs additional network calls.
const typeOf=v=>/^(tv|series|show|anime)$/i.test(String(v||''))?'tv':/^(movie|film)$/i.test(String(v||''))?'movie':'';
const number=v=>/^\d+$/.test(String(v??''))?String(Number(v)):'';
const imdb=v=>/^tt\d+$/i.test(String(v||''))?String(v).toLowerCase():'';
// Nuvio's QuickJS URLSearchParams implements entries()/forEach(), not
// Symbol.iterator. Do not spread it or pass it directly to fromEntries().
function queryFields(params,lower=true){
 const result=Object.create(null);
 try{
  if(typeof params?.forEach==='function')params.forEach((value,key)=>{result[lower?String(key).toLowerCase():String(key)]=String(value)});
  else if(typeof params?.entries==='function')for(const [key,value] of Array.from(params.entries()))result[lower?String(key).toLowerCase():String(key)]=String(value);
 }catch{}
 return result;
}
const get=(obj,keys)=>{for(const k of keys)if(obj?.[k]!=null&&obj[k]!=='')return obj[k];return undefined};
const cleanURL=(v,base)=>{
 try{const u=new URL(String(v),base);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}
};
const metadataHost=h=>/(^|\.)(themoviedb\.org|strem\.io|imdb\.com)$/.test(h);
function createIdentity(args,mappedId=args[0]){
 const target={tmdb:number(mappedId),imdb:imdb(args[0]),type:args[1],season:args[2]==null?'':number(args[2]),episode:args[3]==null?'':number(args[3])};
 const traces=new Map();let records=0;
 const stats={verified:0,mismatch:0,unverified:0,accepted:0,providerReported:0,reasons:{}};
 function update(url,body){
  let u;try{u=new URL(url)}catch{return}
  if(u.hostname!=='api.themoviedb.org')return;
  const p=u.pathname.split('/').filter(Boolean);
  if(p[0]==='3'&&p[1]==='find'&&imdb(p[2])===target.imdb&&target.imdb&&u.searchParams.get('external_source')==='imdb_id'){
   const hits=target.type==='tv'?body?.tv_results:body?.movie_results;
   if(!target.tmdb&&Array.isArray(hits)&&hits.length===1&&number(hits[0]?.id))target.tmdb=number(hits[0].id);
   return;
  }
  if(p[0]!=='3'||p[1]!==target.type||number(p[2])!==target.tmdb)return;
  if(p.length===3&&number(body?.id)!==target.tmdb||body?.id!=null&&number(body.id)!==target.tmdb)return;
  if(p.length===3||p[3]==='external_ids'){
   const found=imdb(body?.imdb_id||body?.external_ids?.imdb_id);
   if(found&&!target.imdb)target.imdb=found;
  }
 }
 // Extract only explicitly namespaced IDs. A provider's generic "id"
 // can refer to its own database, so it is never treated as a TMDB ID.
 function fields(obj,prior={}){
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return prior;
  const ext=obj.external_ids||obj.externalIds||{};
  const tm=get(obj,['tmdbId','tmdb_id','tmdb','tmdbID'])??get(ext,['tmdb','tmdb_id','tmdbId']);
  const im=get(obj,['imdbId','imdb_id','imdb','imdbID'])??get(ext,['imdb','imdb_id','imdbId']);
  const typ=typeOf(get(obj,['mediaType','media_type','contentType','content_type','type']));
  const se=get(obj,['season','seasonNumber','season_number','seasonNum']);
  const ep=get(obj,['episode','episodeNumber','episode_number','episodeNum']);
  return {...prior,...(tm!=null?{tmdb:number(tm)}:{}),...(im!=null?{imdb:imdb(im)}:{}),...(typ?{type:typ}:{}),...(se!=null&&number(se)?{season:number(se)}:{}),...(ep!=null&&number(ep)?{episode:number(ep)}:{})};
 }
 function checkFields(f){
  if(f.tmdb&&target.tmdb&&f.tmdb!==target.tmdb||f.imdb&&target.imdb&&f.imdb!==target.imdb||f.type&&f.type!==target.type||target.type==='tv'&&(f.season&&f.season!==target.season||f.episode&&f.episode!==target.episode))return 'mismatch';
  const idMatch=!!(f.imdb&&target.imdb&&f.imdb===target.imdb)||!!(f.tmdb&&target.tmdb&&f.tmdb===target.tmdb&&f.type===target.type);
  if(!idMatch)return 'unverified';
  if(target.type==='tv'&&(f.season!==target.season||f.episode!==target.episode))return 'unverified';
  if(target.type==='movie'&&(f.season||f.episode))return 'mismatch';
  return 'verified';
 }
 function urlFields(raw){
  let u;try{u=new URL(raw)}catch{return {}}
  if(metadataHost(u.hostname))return {};
  let path;try{path=decodeURIComponent(u.pathname)}catch{path=u.pathname}
  const f={};const q=queryFields(u.searchParams);
  f.tmdb=number(q.tmdb_id||q.tmdbid||q.tmdb);
  f.imdb=imdb(q.imdb_id||q.imdbid||q.imdb);
  f.type=typeOf(q.media_type||q.mediatype||q.type);
  f.season=number(q.season||q.season_number||q.s);
  f.episode=number(q.episode||q.episode_number||q.e);
  const typed=path.match(/(?:^|\/)(movie|film|tv|series|show|vm|vs)\b/i);
  if(typed&&!f.type)f.type=/^(tv|series|show|vs)$/i.test(typed[1])?'tv':'movie';
  const tm=path.match(/(?:^|\/)(?:tmdb|tmdb-id)\/(?:movie\/|tv\/|series\/)?(\d+)(?=\/|:|\.|$)/i);
  if(tm&&!f.tmdb)f.tmdb=number(tm[1]);
  const im=path.match(/(?:^|\/)(tt\d+)(?=\/|:|\.|$)/i);
  if(im&&!f.imdb)f.imdb=imdb(im[1]);
  const episode=path.match(/(?:\/s(?:eason\/?)?(\d+)\/e(?:pisode\/?)?(\d+)|:(\d+):(\d+))(?=\/|\.|$)/i);
  if(episode){f.season=f.season||number(episode[1]||episode[3]);f.episode=f.episode||number(episode[2]||episode[4])}
  // Explicit ID-qualified episode endpoints may also use /1/2.
  const plain=path.match(/(?:tt\d+|tmdb\/(?:tv\/)?\d+)\/(\d+)\/(\d+)(?=\/|\.|$)/i);
  if(plain){f.season=f.season||number(plain[1]);f.episode=f.episode||number(plain[2])}
  // A CDN path such as /movie/ or a query parameter named s/e can be
  // a storage convention. Treat it as content identity only with a namespaced ID.
  if(!f.tmdb&&!f.imdb)return {};
  return Object.fromEntries(Object.entries(f).filter(([,v])=>v));
 }
 function record(provider,request,final,bytes,status,requestBody){
  if(!provider||status<200||status>=300||records>=1200)return;
  const from=cleanURL(request),url=cleanURL(final,request)||from;
  if(!url||!from)return;
  let text;
  try{if(bytes.length>350000)return;text=bytes.toString('utf8')}catch{return}
  const trimmed=text.trimStart();
  if(!/^[{[<]/.test(trimmed)&&!trimmed.startsWith('#EXTM3U'))return; // metadata only, not media
  let json=null;try{if(/^[{[]/.test(trimmed))json=JSON.parse(text)}catch{}
  if(json)update(url,json);
  if(metadataHost(new URL(url).hostname))return;
  // Retain only URL relations, not media body content or tokens in logs.
  const links=new Map(),identities=new Map();let walked=0;
  function add(v,base=url,f={}){
   if(typeof v!=='string'||v.length>4096||!(/^(?:https:\/\/|\/\/|\/)/i.test(v)))return;
   const dest=cleanURL(v,base);if(!dest)return;
   if(links.size<180)links.set(dest,true);
   const verdict=checkFields(f);
   if((verdict==='verified'||verdict==='mismatch')&&identities.size<180&&checkFields(identities.get(dest)||{})!=='mismatch')identities.set(dest,{...f});
  }
  function walk(node,prior={},depth=0,play=false){
   if(depth>12||++walked>2200||node==null)return;
   if(typeof node==='string'){if(play)add(node,url,prior);return}
   if(Array.isArray(node)){for(const n of node.slice(0,160))walk(n,prior,depth+1,play);return}
   if(typeof node!=='object')return;
   const own=fields(node,prior);
   for(const [k,v] of Object.entries(node)){
    if(/^(recommendations|related|similar|suggestions|trailers|cast|poster|backdrop|images|ads|advertisements)$/i.test(k))continue;
    const media=/^(file|src|embed|iframe|stream|streamUrl|stream_url|playbackUrl|playback_url|hls|manifest)$/i.test(k);
    const context=play||/^(streams|sources|servers|links|embeds|renditions|playback|videos)$/i.test(k);
    if(typeof v==='string'&&(media||/^(url|href|link)$/i.test(k)&&(context||/\.(m3u8|mp4|mkv|webm)(?:[?#]|$)/i.test(v)||checkFields(own)==='verified')))add(v,url,own);
    else if(v&&typeof v==='object')walk(v,own,depth+1,context);
   }
  }
  if(json)walk(json);
  const normalized=text.replace(/\\\//g,'/').replace(/\\u0026/g,'&').replace(/&amp;/g,'&');
  // Do not treat generic links or recommendation cards as playback provenance.
  for(const m of normalized.matchAll(/<(?:iframe|video|source)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)){if(links.size>=180)break;add(m[1]);}
  if(!json)for(const m of normalized.matchAll(/https:\/\/[^\s"'<>\\]{3,4096}\.(?:m3u8|mp4|mkv|webm)(?:\?[^\s"'<>\\]*)?/gi)){if(links.size>=180)break;add(m[0]);}
  const rows=traces.get(provider)||[];
  if(rows.length>=90)rows.shift();
  let root=urlFields(from);
  if(requestBody&&typeof requestBody==='string'&&requestBody.length<=12000){
   try{
    let payload;try{payload=JSON.parse(requestBody)}catch{payload=queryFields(new URLSearchParams(requestBody),false)}
    if(payload&&typeof payload==='object')root=fields(payload,root);
   }catch{}
  }
  rows.push({from,url,links,identities,root});traces.set(provider,rows);records++;
 }
 function classify(provider,s){
  const dest=cleanURL(s.url);
  if(!dest)return {status:'mismatch',reason:'invalid-url'};
  const declared=fields(s);if(checkFields(declared)==='mismatch')return {status:'mismatch',reason:'explicit-id-or-episode'};
  for(const key of ['metadata','meta','content','item','video','episodeInfo']){
   if(!s[key]||typeof s[key]!=='object')continue;
   const nested=fields(s[key],declared);if(checkFields(nested)==='mismatch')return {status:'mismatch',reason:'nested-id-or-episode'};Object.assign(declared,nested);
  }
  const explicit=checkFields(declared),inURL=checkFields(urlFields(dest));
  if(explicit==='mismatch'||inURL==='mismatch')return {status:'mismatch',reason:'explicit-id-or-episode'};
  const rows=traces.get(provider)||[];
  // Explicit contradictions take precedence over a positive identity trace.
  // Follow only playback links actually returned by the same provider.
  const proven=new Set(),contradicted=new Set();
  if(explicit==='verified'||inURL==='verified')proven.add(dest);
  for(const row of rows){
   const f=row.identities.get(dest);
   if(f&&checkFields(f)==='mismatch')return {status:'mismatch',reason:'response-id-or-episode'};
   if(checkFields(row.root)==='verified'){proven.add(row.from);proven.add(row.url)}
   if(checkFields(row.root)==='mismatch'){contradicted.add(row.from);contradicted.add(row.url)}
   for(const [link,id] of row.identities){
    if(checkFields(id)==='verified')proven.add(link);
    if(checkFields(id)==='mismatch')contradicted.add(link);
   }
  }
  for(let n=0;n<8;n++){
   let changed=false;
   for(const row of rows){
    if(!contradicted.has(row.from)&&!contradicted.has(row.url))continue;
    for(const link of [row.from,row.url,...row.links.keys()]){
     // A separately identified result can be a correct item returned by a
     // multi-result endpoint, rather than the item of its request URL.
     if(checkFields(row.identities.get(link)||{})==='verified')continue;
     if(!contradicted.has(link)){contradicted.add(link);changed=true}
    }
   }
   if(!changed)break;
  }
  if(contradicted.has(dest))return {status:'mismatch',reason:'contradictory-playback-chain'};
  // Link chain must originate at exact content ID + episode, not at
  // a search result, a matching title, or a metadata lookup.
  for(let n=0;n<8;n++){
   let changed=false;
   for(const row of rows){
    if(!proven.has(row.from)&&!proven.has(row.url))continue;
    for(const link of [row.from,row.url,...row.links.keys()]){
     const f=row.identities.get(link);
     if(f&&checkFields(f)==='mismatch'||checkFields(urlFields(link))==='mismatch')continue;
     if(!proven.has(link)){proven.add(link);changed=true}
    }
   }
   if(!changed)break;
  }
  return proven.has(dest)?{status:'verified',reason:'exact-id-link-chain'}:{status:'unverified',reason:'no-content-id-evidence'};
 }
 function verify(provider,s){
  const result=classify(provider,s);stats[result.status]++;
  stats.reasons[result.reason]=(stats.reasons[result.reason]||0)+1;
  // The registry provider was invoked with the requested exact ID/type/episode.
  // Opaque links are provider-reported, not independently verified.
  if(result.status==='mismatch')return false;
  stats.accepted++;
  if(result.status==='unverified')stats.providerReported++;
  return true;
 }
 function accepts(provider,s){return classify(provider,s).status!=='mismatch'}
 return {target,stats,record,update,classify,verify,accepts};
}
module.exports={createIdentity};
