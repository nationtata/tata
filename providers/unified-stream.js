"use strict";
const { randomUUID } = require("node:crypto");
const { requestMedia, validateHls, inspect } = require("./stream-metadata");
const { approvedAdapters, queryAdapter } = require("./unified-adapters");
const {lookup:lookupCurated}=require("./unified-curated");
const {lookup:lookupOpenFilm}=require("./unified-open-film");
const TTL = 6 * 60 * 60 * 1000;
const sessions = new Map();
const validId = (type,id) => type === "movie" ? /^(?:tmdb:)?[1-9]\d{0,9}$|^tt\d{5,12}$/i.test(id) : type === "series" && /^(?:(?:tmdb:)?[1-9]\d{0,9}|tt\d{5,12}):\d{1,3}:[1-9]\d{0,3}$/i.test(id);
function httpsUrl(value) {
  try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function normalize(row) {
  if (!row || !["video","audio","subtitle","master","native","youtube","file"].includes(row.kind)) return null;
  if(row.kind==="youtube") return /^[A-Za-z0-9_-]{11}$/.test(row.ytId||"") ? {kind:"youtube",ytId:row.ytId} : null;
  const url = httpsUrl(row.url);
  if (!url) return null;
  const kind = row.kind;
  if (kind === "master" || kind === "native" || kind === "file") {
    const headers=row.headers||{};
    if(Object.entries(headers).some(([k,v])=>!/^(accept|user-agent)$/i.test(k)||typeof v!=="string"||/[\r\n]/.test(v)||v.length>512))return null;
    const extra=Object.keys(headers).length?{headers}:{};
    if(kind==="file"){
      if(!["mp4","mkv"].includes(row.format))return null;
      return {kind,url,format:row.format,...extra};
    }
    return {kind,url,...extra};
  }
  if (!/^[a-zA-Z0-9._:-]{1,160}$/.test(row.timelineId || "")) return null;
  const language = String(row.language || "").toLowerCase().split("-")[0];
  const original = String(row.originalLanguage || "").toLowerCase().split("-")[0];
  const bandwidth = Number(row.bandwidth);
  const codec = String(row.codec || "");
  if (kind === "video" && (!/^(?:avc1|avc3|hvc1|hev1|av01|vp09)\.[A-Za-z0-9.]+$/.test(codec) ||
    !Number.isSafeInteger(row.width) || !Number.isSafeInteger(row.height) || row.width < 1 || row.height < 1 ||
    !Number.isSafeInteger(bandwidth) || bandwidth < 1 || bandwidth > 1000000000 || row.videoOnly !== true)) return null;
  if (kind === "audio" && (!/^[a-z]{2,3}$/.test(language) || !/^(?:mp4a\.[A-Za-z0-9.]+|ac-3|ec-3)$/.test(codec) ||
    !Number.isSafeInteger(bandwidth) || bandwidth < 1 || bandwidth > 10000000 || (language !== "tr" && language !== original))) return null;
  if (kind === "subtitle" && language !== "tr") return null;
  return {kind,url,timelineId:row.timelineId,language,original,bandwidth,codec,width:row.width,height:row.height};
}

const QUALITY_ORDER=["4K","1080p","720p","480p","360p"];
function tier(height,width) {
  const h=Number(height),w=Number(width);
  if(h===2160||w===3840)return "4K";
  if(h===1080||w===1920)return "1080p";
  if(h===720||w===1280)return "720p";
  if(h===480||w===854||w===853)return "480p";
  if(h===360||w===640)return "360p";
  return null;
}
function nativeVariants(body,base) {
  const result=[];
  let resolution=null;
  for(const raw of body.split(/\r?\n/)) {
    const line=raw.trim();
    if(line.startsWith("#EXT-X-STREAM-INF:")){
      const m=line.match(/(?:^|,)RESOLUTION=(\d+)x(\d+)(?:,|$)/i) || line.match(/:RESOLUTION=(\d+)x(\d+)(?:,|$)/i);
      resolution=m?tier(Number(m[2]),Number(m[1])):null;
      continue;
    }
    if(!line||line.startsWith("#"))continue;
    if(resolution) {
      try { const url=httpsUrl(new URL(line,base).href);if(url)result.push({quality:resolution,url}); } catch {}
    }
    resolution=null;
  }
  return QUALITY_ORDER.flatMap(q=>result.filter(x=>x.quality===q).slice(0,1));
}
function canSplitNative(body) {
  // A direct variant is only safe if the master declares no separate
  // rendition groups, session keys, variable substitution or steering.
  return !/^#EXT-X-(?:MEDIA:|SESSION-KEY:|DEFINE:|CONTENT-STEERING:|SESSION-DATA:)/mi.test(body)
      && !/(?:^|,)(?:AUDIO|SUBTITLES|VIDEO|CLOSED-CAPTIONS)=(?!"?NONE(?:,|$))/mi.test(body);
}
async function checkNative(row,first,body,deadline) {
  const variants=nativeVariants(body,first.finalUrl||row.url);
  if(variants.length) {
    const checks=await Promise.allSettled(variants.map(async variant=>{
      const child=await requestMedia(variant.url,row.headers||{}, {deadline,maxBytes:262144});
      if(child.status!=="valid")return null;
      const verified=await validateHls(child,variant.url,row.headers||{},deadline);
      return verified.status==="valid"?{...variant,url:httpsUrl(child.finalUrl||variant.url)||variant.url}:null;
    }));
    const qualities=checks.filter(x=>x.status==="fulfilled"&&x.value).map(x=>x.value);
    if(qualities.length){
      if(canSplitNative(body))return qualities.map(x=>({...row,kind:"native",quality:x.quality,adaptive:false,url:x.url}));
      return {...row,quality:qualities[0].quality,adaptive:true,url:httpsUrl(first.finalUrl||row.url)||row.url};
    }
  }
  // Unclassified or single native HLS: do not invent a resolution.
  const checked=await validateHls(first,row.url,row.headers||{},deadline);
  return checked.status==="valid"?{...row,adaptive:/^#EXT-X-STREAM-INF:/m.test(body),url:httpsUrl(first.finalUrl||row.url)||row.url}:null;
}

async function verify(row, deadline) {
  if(row.kind==="youtube") {
    // Curated official YouTube ID: check status via public official API when configured.
    if(!process.env.YOUTUBE_DATA_API_KEY || deadline<=Date.now())return null;
    try {
      const u=new URL("https://www.googleapis.com/youtube/v3/videos");
      u.search=new URLSearchParams({part:"status",id:row.ytId,key:process.env.YOUTUBE_DATA_API_KEY});
      const r=await fetch(u,{signal:AbortSignal.timeout(Math.max(1,deadline-Date.now())),redirect:"error"});
      if(!r.ok)return null;
      const status=(await r.json()).items?.[0]?.status;
      return status?.privacyStatus==="public"&&status.embeddable===true&&status.uploadStatus==="processed" ? row : null;
    }catch{return null;}
  }
  if(row.kind==="file"){
    const data=await inspect({url:row.url,format:row.format,headers:row.headers||{}},deadline);
    // A successful HTTP response by itself is not proof of valid video.
    if(data.status!=="valid"||!data.videoCodec||!data.width||!data.height)return null;
    return {...row,quality:tier(data.height,data.width)||undefined,audio:data.audio||[],subs:data.subs||[]};
  }
  const first = await requestMedia(row.url, row.headers||{}, {deadline,maxBytes:262144});
  if (first.status !== "valid") return null;
  const body = first.buffer.toString("utf8");
  if (!/^\s*#EXTM3U/.test(body)) return null;
  if (row.kind === "master" && !/^#EXT-X-STREAM-INF:/m.test(body)) return null;
  if (row.kind !== "master" && row.kind !== "native" && (!/^#EXT-X-ENDLIST\s*$/m.test(body) || /^#EXT-X-STREAM-INF:/m.test(body))) return null;
  const duration = [...body.matchAll(/^#EXTINF:([\d.]+)/gm)].reduce((n,m)=>n+Number(m[1]),0);
  if (row.kind !== "master" && row.kind !== "native" && (!Number.isFinite(duration) || duration <= 0)) return null;
  if (row.kind === "native" && !/^#EXT-X-STREAM-INF:/m.test(body) && !/^#EXT-X-ENDLIST\s*$/m.test(body)) return null;
  if(row.kind==="master"||row.kind==="native")return checkNative(row,first,body,deadline);
  const result = await validateHls(first,row.url,{},deadline);
  if (result.status !== "valid") return null;
  return {...row,duration,url:httpsUrl(first.finalUrl || row.url) || row.url};
}
function feedsFromEnv() {
  // Explicit operator-controlled endpoints only. Never execute downloaded scraper JS.
  try {
    const list = JSON.parse(process.env.TATA_UNIFIED_FEEDS || "[]");
    if (!Array.isArray(list)) return [];
    return list.slice(0,16).filter(x=>["Anthology","Izlelan"].includes(x?.name) && httpsUrl(x?.url))
      .map(x=>({name:x.name,url:httpsUrl(x.url)}));
  } catch { return []; }
}
async function queryFeed(feed,type,id,signal) {
  if (feed.openFilm) return lookupOpenFilm(type,id);
  if (feed.curated) return lookupCurated(type,id,signal);
  if (feed.local) return queryAdapter(feed,type,id,signal);
  const u = new URL(feed.url);
  u.searchParams.set("type",type); u.searchParams.set("id",id);
  const response = await fetch(u,{signal,redirect:"error",headers:{accept:"application/json"}});
  if (!response.ok || !response.body) return [];
  const reader = response.body.getReader(), chunks = []; let total = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 262144) { await reader.cancel(); return []; }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  return Array.isArray(data?.renditions) ? data.renditions : [];
}
function unique(rows,key) {
  const found = new Map();
  for (const row of rows) if (!found.has(key(row))) found.set(key(row),row);
  return [...found.values()];
}
function buildMaster(rows,{singleVideo=false}={}) {
  // timelineId is an explicit packager assertion of the same cut, PTS, and segment alignment.
  // Equal duration alone is NOT proof of alignment.
  const groups = new Map();
  for (const row of rows.filter(x=>x.kind !== "master" && x.kind !== "native" && x.kind !== "youtube" && x.kind !== "file")) {
    if (!groups.has(row.timelineId)) groups.set(row.timelineId,[]);
    groups.get(row.timelineId).push(row);
  }
  const choices = [];
  for (const group of groups.values()) {
    const videos = group.filter(x=>x.kind === "video").sort((a,b)=>b.height-a.height || b.bandwidth-a.bandwidth);
    for (const anchor of videos) {
      const compatible = group.filter(x=>Math.abs(x.duration-anchor.duration)<=0.5 && x.original === anchor.original);
      const v = unique(compatible.filter(x=>x.kind==="video" && x.codec.split(".")[0]===anchor.codec.split(".")[0]).sort((a,b)=>b.height-a.height||b.bandwidth-a.bandwidth),x=>x.width+"x"+x.height).slice(0,singleVideo?1:Infinity);
      const a = unique(compatible.filter(x=>x.kind==="audio").sort((a,b)=>Number(b.language==="tr")-Number(a.language==="tr") || b.bandwidth-a.bandwidth),x=>x.language+"|"+x.url);
      const s = unique(compatible.filter(x=>x.kind==="subtitle"),x=>x.url);
      if (v.length && a.length) choices.push({v,a,s});
    }
  }
  choices.sort((x,y)=>(y.a.length-x.a.length)||(y.v.length-x.v.length)||(Math.max(...y.v.map(v=>v.height))-Math.max(...x.v.map(v=>v.height)))||(y.s.length-x.s.length));
  const best = choices[0];
  if (!best) return null;
  const {v,a,s} = best;
  const quote = value => '"' + String(value).replace(/["\r\n]/g,encodeURIComponent) + '"';
  const lines = ["#EXTM3U","#EXT-X-VERSION:6"];
  const audioCounts=new Map();
  a.forEach((x,i)=>{const n=(audioCounts.get(x.language)||0)+1;audioCounts.set(x.language,n);const label=(x.language==="tr"?"Türkçe":"Orijinal ("+x.language+")")+(n>1?" "+n:"");lines.push("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\",NAME="+quote(label)+",LANGUAGE="+quote(x.language)+",DEFAULT="+(i===0?"YES":"NO")+",AUTOSELECT="+(n===1?"YES":"NO")+",URI="+quote(x.url));});
  s.forEach((x,i)=>lines.push("#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"subs\",NAME="+quote("Türkçe "+(i+1))+",LANGUAGE=\"tr\",DEFAULT=NO,AUTOSELECT="+(i===0?"YES":"NO")+",FORCED=NO,URI="+quote(x.url)));
  const maxAudio = Math.max(...a.map(x=>x.bandwidth));
  v.sort((x,y)=>y.height-x.height).forEach(x=>{
    const codecs = [...new Set([x.codec,...a.map(z=>z.codec)])].join(",");
    lines.push("#EXT-X-STREAM-INF:BANDWIDTH="+(x.bandwidth+maxAudio)+",RESOLUTION="+x.width+"x"+x.height+",CODECS="+quote(codecs)+",AUDIO=\"audio\""+(s.length?",SUBTITLES=\"subs\"":""),x.url);
  });
  return {body:lines.join("\n")+"\n",qualities:v.map(x=>x.height+"p"),audio:a.map(x=>x.language),subtitles:s.length};
}
async function collect(type,id,{feeds=[...feedsFromEnv(),...approvedAdapters(),{name:"TATA Official YouTube",curated:true},{name:"TATA Open Film",openFilm:true}],query=queryFeed,check=verify,budget=5000}={}) {
  if (!validId(type,id)) return [];
  const deadline=Date.now()+budget, controller=new AbortController();
  const verified=[], seen=new Set(); let closed=false;
  const tasks=feeds.map(async feed=>{
    try {
      const rows=await query(feed,type,id,controller.signal);
      if (closed || !Array.isArray(rows)) return;
      await Promise.allSettled(rows.slice(0,32).map(async raw=>{
        const row=normalize(raw);
        if (!row || closed || seen.size>=64) return;
        const key=JSON.stringify(row);
        if (seen.has(key)) return; seen.add(key);
        const result=await check(row,deadline);
        if (result && !closed && Date.now()<=deadline) verified.push(...(Array.isArray(result)?result:[result]));
      }));
    } catch {}
  });
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,deadline-Date.now())));
  closed=true; controller.abort();
  // Don't wait for providers that ignore AbortSignal; their results cannot mutate the snapshot.
  void Promise.allSettled(tasks);
  return verified.slice();
}
function nativeResult(row) {
  const quality=row.quality;
  const description=[quality?(row.adaptive?"Doğrulanan: "+quality+" (otomatik çözünürlük)":quality):"",row.audio?.length?"Ses: "+row.audio.join(" / "):"",row.subs?.includes("tr")?"Altyazı: Türkçe":""].filter(Boolean).join("\n");
  return {name:"TATA",url:row.url,...(quality?{quality}:{}),...(description?{description}:{}),
    behaviorHints:{filename:"tata."+(row.format||"m3u8"),...(row.headers&&Object.keys(row.headers).length?{proxyHeaders:{request:row.headers}}:{})}};
}
function select(rows,base,{allowYouTube=false}={}) {
  const natives=unique(rows.filter(x=>x.kind==="master"||x.kind==="native"||x.kind==="file"),x=>x.url);
  const result=[];
  const now=Date.now();
  for(const [key,session] of sessions)if(session.expires<=now)sessions.delete(key);
  for(const quality of QUALITY_ORDER) {
    if(result.length===3)break;
    const eligible=rows.filter(x=>x.kind!=="video"||tier(x.height,x.width)===quality);
    const merged=buildMaster(eligible,{singleVideo:true});
    if(merged) {
      while(sessions.size>=128)sessions.delete(sessions.keys().next().value);
      const key=randomUUID();sessions.set(key,{...merged,expires:now+TTL});
      const languages=[...new Set(merged.audio.map(x=>x==="tr"?"Türkçe":"Orijinal"))];
      const description=[quality,languages.length?"Ses: "+languages.join(" / "):"",merged.subtitles?"Türkçe altyazı: "+merged.subtitles:""].filter(Boolean).join("\n");
      result.push({name:"TATA",url:new URL("/unified/session/"+key+".m3u8",base).href,description,quality,behaviorHints:{filename:"tata.m3u8"}});
      continue;
    }
    const native=natives.find(x=>x.quality===quality);
    if(native)result.push(nativeResult(native));
  }
  if(result.length)return result;
  // Do not pad ranked results with unknown-quality or duplicate sources.
  const native=natives[0];
  if(native)return [nativeResult(native)];
  const yt=allowYouTube&&rows.find(x=>x.kind==="youtube");
  return yt?[{name:"TATA",ytId:yt.ytId,externalUrl:"https://www.youtube.com/watch?v="+yt.ytId,description:"Resmî YouTube (harici oynatma)"}]:[];
}
function mount(app) {
  app.get("/unified-addon/manifest.json",(req,res)=>res.set("Cache-Control","no-store").json({id:"org.tata.unified",version:require("../package.json").version,name:"TATA",description:"Up to three verified quality tiers; compatible HLS tracks and official YouTube fallback",resources:["stream"],types:["movie","series"],catalogs:[],idPrefixes:["tt","tmdb:"]}));
  app.get(["/unified/stream/:type(movie|series)/:id.json","/unified-addon/stream/:type(movie|series)/:id.json"],async(req,res)=>{
    res.set("Cache-Control","no-store");
    try {
      const base=process.env.TATA_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
      if (!base || !httpsUrl(base)) return res.status(503).json({streams:[]});
      const rows=await collect(req.params.type,req.params.id);
      return res.json({streams:select(rows,base,{allowYouTube:req.path.startsWith("/unified-addon/")})});
    } catch {return res.json({streams:[]});}
  });
  app.get("/unified/status",(req,res)=>{
    const feeds=[...feedsFromEnv(),...approvedAdapters(),...(process.env.YOUTUBE_DATA_API_KEY?[{name:"TATA Official YouTube",curated:true}]:[]),{name:"TATA Open Film",openFilm:true}];
    res.set("Cache-Control","no-store").json({version:require("../package.json").version,configured:feeds.map(x=>x.name),ready:feeds.some(x=>!x.curated)||!!process.env.YOUTUBE_DATA_API_KEY,curatedYouTubeConfigured:!!process.env.YOUTUBE_DATA_API_KEY,searchMs:5000,maxResults:3,qualityOrder:QUALITY_ORDER});
  });
  app.get("/unified/session/:id.m3u8",(req,res)=>{
    const session=sessions.get(req.params.id);
    if (!session || session.expires<=Date.now()) return res.sendStatus(404);
    res.set("Cache-Control","no-store").type("application/vnd.apple.mpegurl").send(session.body);
  });
}
module.exports={mount,collect,normalize,buildMaster,select,validId,tier,nativeVariants,canSplitNative};
