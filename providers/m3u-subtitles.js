"use strict";
const { requestMedia } = require("./stream-metadata");
const cache = new Map(), pending = new Map();
function attrs(raw) {
  const out = {};
  for (const match of raw.matchAll(/(?:^|,)([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) out[match[1]] = match[2].replace(/^"|"$/g,"");
  return out;
}
function lang(raw) {
  const s = String(raw || "").trim().toLowerCase();
  const aliases = {tur:"tr",turkish:"tr","türkçe":"tr",turkce:"tr",eng:"en",english:"en",ingilizce:"en",deu:"de",ger:"de",fra:"fr",fre:"fr",spa:"es",jpn:"ja",kor:"ko",ara:"ar",rus:"ru"};
  return aliases[s] || (/^[a-z]{2}(?:-[a-z]{2})?$/.test(s) ? s.slice(0,2) : "und");
}
function absolute(value, base) {
  try { const u=new URL(value,base);return u.protocol==="https:"&&!u.username&&!u.password&&(!u.port||u.port==="443")?u.href:null; } catch{return null;}
}
function unique(tracks) {
  const seen=new Set();return tracks.filter(t=>{if(!t?.url)return false;const k=t.url+"|"+t.lang;if(seen.has(k))return false;seen.add(k);return true;}).slice(0,24);
}
function playlistSubtitles(lines, base, headers={}) {
  const result=[];
  const add=(value,language,label)=>{
    for(const part of String(value||"").split(/[|;]/).slice(0,12)){
      const url=absolute(part.trim(),base);
      if(!url||!/\.(?:srt|vtt)(?:[?#]|$)/i.test(url))continue;
      result.push({url,lang:lang(language),label:label||"M3U",type:/\.srt(?:[?#]|$)/i.test(url)?"srt":"vtt",headers});
    }
  };
  for(const line of lines||[]){
    if(/^#EXTINF:/i.test(line)){
      const pairs=[...line.matchAll(/(?:^|\s)([\w-]+)="([^"]+)"/g)];
      const language=pairs.find(x=>/^(?:sub-lang|subtitle-lang|subtitle-language)$/i.test(x[1]))?.[2];
      for(const pair of pairs)if(/^(?:subtitle|subtitles|subtitle-url|subtitles-url|subtitle_uri|sub-file|tvg-subtitle)$/i.test(pair[1]))add(pair[2],language,"M3U");
    }else if(/^#EXTVLCOPT:sub-file=/i.test(line))add(line.slice(line.indexOf("=")+1),"","M3U");
    else if(/^#EXT-X-MEDIA:/i.test(line)){const a=attrs(line.slice(13));if(a.TYPE==="SUBTITLES")add(a.URI,a.LANGUAGE||a.NAME,a.NAME);}
  }
  return unique(result);
}
function parseHlsSubtitles(body,base,headers={}) {
  if(!/^\s*#EXTM3U/.test(body))return [];
  const result=[];
  for(const line of body.split(/\r?\n/)){
    if(!line.startsWith("#EXT-X-MEDIA:"))continue;
    const a=attrs(line.slice(13));if(a.TYPE!=="SUBTITLES"||!a.URI)continue;
    const url=absolute(a.URI,base);
    if(!url||!/\.(?:m3u8|vtt|srt)(?:[?#]|$)/i.test(url))continue;
    result.push({url,lang:lang(a.LANGUAGE||a.NAME),label:a.NAME||"HLS",type:/\.m3u8(?:[?#]|$)/i.test(url)?"hls-vtt":/\.srt(?:[?#]|$)/i.test(url)?"srt":"vtt",headers});
  }
  return unique(result);
}
async function discover(stream) {
  const url=stream.url||"";
  if(!(/\.m3u8(?:[?#]|$)/i.test(url)||/\.m3u8$/i.test(stream.behaviorHints?.filename||"")))return [];
  const headers=stream.behaviorHints?.proxyHeaders?.request||stream.headers||{};
  const key=JSON.stringify([url,headers]),hit=cache.get(key);
  if(hit&&hit.expire>Date.now())return hit.tracks;
  if(pending.has(key))return pending.get(key);
  const task=(async()=>{
    const r=await requestMedia(url,headers,{maxBytes:262144,deadline:Date.now()+4500});
    return r.status==="valid"?parseHlsSubtitles(r.buffer.toString("utf8"),r.finalUrl||url,headers):[];
  })().catch(()=>[]).then(tracks=>{if(cache.size>500)cache.delete(cache.keys().next().value);cache.set(key,{tracks,expire:Date.now()+(tracks.length?3600000:60000)});return tracks;}).finally(()=>pending.delete(key));
  pending.set(key,task);return task;
}
async function enrichM3USubtitles(streams) {
  return Promise.all(streams.map(async stream=>{
    const tracks=await discover(stream);
    return tracks.length?{...stream,subtitles:unique([...(stream.subtitles||[]),...tracks])}:stream;
  }));
}
module.exports={playlistSubtitles,parseHlsSubtitles,enrichM3USubtitles};
