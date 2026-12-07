"use strict";
// Adapter boundary for locally installed, reviewed provider modules. Never load
// executable code from a manifest or a request. Only operators may add adapters.
const fs=require("node:fs");
const path=require("node:path");
const {Worker}=require("node:worker_threads");
const ROOT=path.join(__dirname,"approved-adapters");
function approvedAdapters(env=process.env.TATA_UNIFIED_ADAPTERS ?? '[{"name":"Anthology","file":"anthology-official.js"}]') {
  try {
    const config=JSON.parse(env||"[]");
    if (!Array.isArray(config)) return [];
    return config.slice(0,16).flatMap(x=>{
      if (!["Anthology","Izlelan"].includes(x?.name)||!/^[-a-zA-Z0-9_]+\.js$/.test(x?.file||"")) return [];
      const target=path.join(ROOT,x.file);
      try {
        const real=fs.realpathSync(target);
        if(path.dirname(real)!==fs.realpathSync(ROOT)||!fs.statSync(real).isFile())return [];
        return [{name:x.name,local:real,signature:x.signature==="object"?"object":"positional"}];
      } catch{return [];}
    });
  }catch{return [];}
}
function parseId(type,id) {
  const m=/^((?:tmdb:)?[1-9]\d{0,9}|tt\d{5,12})(?::(\d{1,3}):([1-9]\d{0,3}))?$/i.exec(id);
  if(!m||type==="movie"&&m[2]||type==="series"&&!m[2])return null;
  return {id:m[1].replace(/^tmdb:/i,""),type:type==="series"?"tv":"movie",season:m[2]?Number(m[2]):undefined,episode:m[3]?Number(m[3]):undefined};
}
function normalizeNative(output) {
  const streams=Array.isArray(output)?output:output?.streams;
  if(!Array.isArray(streams))return [];
  return streams.slice(0,32).flatMap(x=>{
    if(!x||typeof x.url!=="string")return [];
    try{
      const u=new URL(x.url);
      if(u.protocol!=="https:"||u.username||u.password||(u.port&&u.port!=="443"))return [];
      const headers=x.headers||x.behaviorHints?.proxyHeaders?.request||{};
      // Only ordinary noncredential content negotiation. Do not impersonate
      // origin sites, forward credentials or override access controls.
      if(Object.entries(headers).some(([k,v])=>!/^(accept|user-agent)$/i.test(k)||typeof v!=="string"||/[\r\n]/.test(v)||v.length>512))return [];
      const extra=Object.keys(headers).length?{headers}:{};
      const format=String(x.format||"").toLowerCase();
      const filename=x.behaviorHints?.filename||"";
      if(/\.m3u8$/i.test(u.pathname)||/^(hls|m3u8)$/.test(format)||x.isHls||/\.m3u8$/i.test(filename))return [{kind:"native",url:u.href,...extra}];
      const container=/\.(mp4|mkv)$/i.exec(u.pathname)?.[1]||/^(mp4|mkv)$/.exec(format)?.[1]||/\.(mp4|mkv)$/i.exec(filename)?.[1];
      return container?[{kind:"file",url:u.href,format:container.toLowerCase(),...extra}]:[];
    }catch{return [];}
  });
}
async function queryAdapter(feed,type,id,signal) {
  const query=parseId(type,id);
  if(!query||signal.aborted)return [];
  return new Promise(resolve=>{
    let worker,finished=false;
    function done(result){
      if(finished)return;finished=true;
      signal.removeEventListener("abort",abort);
      worker?.terminate().catch(()=>{});
      resolve(result);
    }
    const abort=()=>done([]);
    try {
      worker=new Worker(path.join(__dirname,"unified-adapter-worker.js"),{workerData:{file:feed.local,query,signature:feed.signature},env:{TMDB_API_KEY:process.env.TMDB_API_KEY||""},resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16}});
      worker.once("message",result=>done(normalizeNative(result)));
      worker.once("error",()=>done([]));worker.once("exit",()=>done([]));
      signal.addEventListener("abort",abort,{once:true});
      if(signal.aborted)abort();
    }catch{done([]);}
  });
}
module.exports={approvedAdapters,parseId,normalizeNative,queryAdapter};
