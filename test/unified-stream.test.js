"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {collect,normalize,buildMaster,select}=require("../providers/unified-stream");
const base="https://media.example/";
const row=(kind,extra={})=>({kind,url:base+kind+".m3u8",timelineId:"asset-v1",originalLanguage:"en",duration:120,...extra});
const video=(height,extra={})=>row("video",{url:base+height+".m3u8",width:height*16/9|0,height,bandwidth:height*5000,codec:"avc1.640028",videoOnly:true,...extra});
const audio=(language,extra={})=>row("audio",{url:base+language+".m3u8",language,codec:"mp4a.40.2",bandwidth:128000,...extra});
const measured=x=>({...normalize(x),duration:x.duration});
test("one HLS master, aligned video/audio and Turkish subtitles",()=>{
 const rows=[video(1080),video(720),audio("tr"),audio("en"),row("subtitle",{language:"tr"})].map(measured);
 const m=buildMaster(rows);
 assert.deepEqual(m.qualities,["1080p","720p"]); assert.deepEqual(m.audio,["tr","en"]); assert.equal(m.subtitles,1);
 assert.match(m.body,/TYPE=SUBTITLES/); assert.match(m.body,/AUDIO="audio"/);
 assert.deepEqual(select(rows,base).map(x=>x.quality),["1080p","720p"]);
});
test("no mixing different timelines or durations",()=>{
 assert.equal(buildMaster([measured(video(1080)),measured(audio("tr",{timelineId:"other"}))]),null);
 assert.equal(buildMaster([measured(video(1080)),measured(audio("tr",{duration:125}))]),null);
});
test("reject non-Turkish foreign dubs, non-HTTPS and multiplexed video",()=>{
 assert.equal(normalize(audio("de")),null);
 assert.equal(normalize(video(1080,{url:"http://example.com/x"})),null);
 assert.equal(normalize(video(1080,{videoOnly:false})),null);
});
test("parallel collection, deadline, late results excluded and invalid excluded",async()=>{
 const feeds=[{name:"Anthology"},{name:"Izlelan"},{name:"late"}];
 const output=await collect("movie","tmdb:123",{feeds,budget:70,
 query:async f=>{if(f.name==="late")await new Promise(r=>setTimeout(r,180));return [video(f.name==="Anthology"?1080:720)];},
 check:async x=>x.height===720?null:{...x,duration:120}});
 assert.equal(output.length,1);assert.equal(output[0].height,1080);
 await new Promise(r=>setTimeout(r,140));assert.equal(output.length,1);
});
test("native master fallback, and no fake stream when none verified",()=>{
 assert.equal(select([],base).length,0);
 assert.deepEqual(select([{kind:"master",url:base+"native.m3u8"}],base).map(x=>x.url),[base+"native.m3u8"]);
});

test("reviewed adapter contract handles TMDB and season/episode, and accepts direct media without credential headers",()=>{
 const {parseId,normalizeNative,approvedAdapters}=require("../providers/unified-adapters");
 assert.deepEqual(parseId("series","tmdb:123:2:4"),{id:"123",type:"tv",season:2,episode:4});
 assert.equal(parseId("movie","tmdb:123:2:4"),null);
 assert.equal(approvedAdapters('[{"name":"Anthology","file":"../x.js"}]').length,0);
 assert.deepEqual(normalizeNative([{url:base+"native.m3u8"},{url:base+"secret.m3u8",headers:{Referer:"x"}},{url:base+"movie.mp4"}]),[{kind:"native",url:base+"native.m3u8"},{kind:"file",url:base+"movie.mp4",format:"mp4"}]);
 assert.equal(select([{kind:"native",url:base+"native.m3u8"}],base).length,1);
});

test("official broadcaster adapter matches exact season and episode; rejects unrelated links",()=>{
 const {slug,findEpisode,embeddedHls}=require("../providers/approved-adapters/anthology-official");
 assert.equal(slug("Kızılcık Şerbeti"),"kizilcik-serbeti");
 const html="/dizi/tum_bolumler/kizilcik-serbeti-sezon-2-bolum-4-izle/123 /dizi/tum_bolumler/kizilcik-serbeti-bolum-4-izle/456";
 assert.equal(findEpisode(html,"kizilcik-serbeti",2,4),"/dizi/tum_bolumler/kizilcik-serbeti-sezon-2-bolum-4-izle/123");
 assert.equal(findEpisode(html,"kizilcik-serbeti",3,4),null);
 assert.deepEqual(embeddedHls("data-hope-video='"+JSON.stringify({media:{m3u8:[{src:"https://vmcdn.ciner.com.tr/sample.m3u8"},{src:"https://example.com/sample.m3u8"}]}})+"'"),["https://vmcdn.ciner.com.tr/sample.m3u8"]);
});

test("curated YouTube is a single official-ID fallback only for addon protocol",()=>{
 const row=normalize({kind:"youtube",ytId:"X_yBRarj8lE"});
 assert.deepEqual(row,{kind:"youtube",ytId:"X_yBRarj8lE"});
 assert.equal(normalize({kind:"youtube",ytId:"invalid"}),null);
 assert.deepEqual(select([row],base),[]);
 assert.deepEqual(select([row],base,{allowYouTube:true}),[{name:"TATA",ytId:"X_yBRarj8lE",externalUrl:"https://www.youtube.com/watch?v=X_yBRarj8lE",description:"Resmî YouTube (harici oynatma)"}]);
 assert.equal(select([row,{kind:"native",url:base+"native.m3u8"}],base,{allowYouTube:true})[0].url,base+"native.m3u8");
});
test("Show TV canonical listing requires the exact slug",()=>{
 const {canonicalListing}=require("../providers/approved-adapters/anthology-official");
 assert.equal(canonicalListing('<a href="/dizi/tanitim/kizilcik-serbeti/2875">',"kizilcik-serbeti"),"/dizi/tanitim/kizilcik-serbeti/2875");
 assert.equal(canonicalListing('<a href="/dizi/tanitim/kizilcik-serbeti/2875">',"other"),null);
});

test("selects the highest three distinct verified quality tiers, not arrival order",()=>{
 const rows=[video(360),video(480),video(720),video(1080),video(2160),audio("en"),audio("tr"),row("subtitle",{language:"tr"})].map(measured);
 const streams=select(rows,base);
 assert.deepEqual(streams.map(x=>x.quality),["4K","1080p","720p"]);
 assert.ok(streams.every(x=>x.name==="TATA"&&x.description.includes("Türkçe / Orijinal")&&x.description.includes("Türkçe altyazı: 1")));
 assert.equal(new Set(streams.map(x=>x.url)).size,3);
});
test("does not duplicate a quality or add unknown sources to ranked results",()=>{
 const rows=[{kind:"native",url:base+"low.m3u8",quality:"480p"},{kind:"master",url:base+"high.m3u8",quality:"1080p",adaptive:true},{kind:"native",url:base+"duplicate.m3u8",quality:"1080p"},{kind:"native",url:base+"unknown.m3u8"}];
 assert.deepEqual(select(rows,base).map(x=>x.quality),["1080p","480p"]);
 assert.match(select(rows,base)[0].description,/otomatik/);
});
test("only aligned tracks are included in each fixed quality playlist",()=>{
 const rows=[video(1080),audio("en"),audio("tr",{timelineId:"other"}),row("subtitle",{language:"tr",timelineId:"other"})].map(measured);
 const results=select(rows,base);
 assert.equal(results.length,1);assert.match(results[0].description,/Orijinal/);
 assert.doesNotMatch(results[0].description,/Türkçe/);
});
test("master variants use actual dimensions, resolve relative URLs and follow quality order",()=>{
 const {nativeVariants,tier}=require("../providers/unified-stream");
 assert.equal(tier(1440,2560),null);
 assert.deepEqual(nativeVariants("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10,RESOLUTION=1280x720\nlow.m3u8\n#EXT-X-STREAM-INF:RESOLUTION=3840x2160,BANDWIDTH=20\nhigh.m3u8\n",base),[{quality:"4K",url:base+"high.m3u8"},{quality:"720p",url:base+"low.m3u8"}]);
});

test("open film is mapped exclusively to its own exact IMDb and TMDB IDs",()=>{
 const {lookup}=require("../providers/unified-open-film");
 assert.equal(lookup("movie","tt1254207").length,1);
 assert.equal(lookup("movie","tmdb:10378").length,1);
 assert.deepEqual(lookup("movie","tt15398776"),[]);
 assert.deepEqual(lookup("series","tt1254207"),[]);
});
test("only native masters without linked tracks or special state may split into independent URLs",()=>{
 const {canSplitNative}=require("../providers/unified-stream");
 assert.equal(canSplitNative("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10,RESOLUTION=1280x720\nv.m3u8"),true);
 assert.equal(canSplitNative('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=10,AUDIO="a"\nv.m3u8'),false);
 assert.equal(canSplitNative('#EXTM3U\n#EXT-X-SESSION-KEY:METHOD=AES-128,URI="key"\n'),false);
});
test("collection accepts multiple independently verified variants from a native master",async()=>{
 const result=await collect("movie","tt1254207",{feeds:[{name:"Open Film"}],budget:50,
 query:async()=>[{kind:"master",url:base+"master.m3u8"}],
 check:async()=>[{kind:"native",url:base+"1080.m3u8",quality:"1080p"},{kind:"native",url:base+"720.m3u8",quality:"720p"}]});
 assert.deepEqual(select(result,base).map(x=>x.quality),["1080p","720p"]);
});

test("authorized direct MP4 and MKV results retain format and rank by verified quality",()=>{
 const {normalizeNative}=require("../providers/unified-adapters");
 const raw=normalizeNative([{url:base+"movie.mp4",headers:{Accept:"video/mp4"}},{url:base+"movie.mkv"},{url:base+"denied.mp4",headers:{Authorization:"secret"}}]);
 assert.equal(raw.length,2);
 assert.deepEqual(raw.map(x=>normalize(x).format),["mp4","mkv"]);
 const rows=raw.map((x,i)=>({...normalize(x),quality:i?"720p":"1080p",audio:["en","tr"],subs:["tr"]}));
 const selected=select(rows,base);
 assert.deepEqual(selected.map(x=>x.quality),["1080p","720p"]);
 assert.equal(selected[0].behaviorHints.filename,"tata.mp4");
 assert.equal(selected[1].behaviorHints.filename,"tata.mkv");
 assert.deepEqual(selected[0].behaviorHints.proxyHeaders.request,{Accept:"video/mp4"});
 assert.match(selected[0].description,/Altyazı: Türkçe/);
});
test("native result claims no guessed resolution and rejects access credentials",()=>{
 assert.equal(normalize({kind:"file",format:"mp4",url:base+"x.mp4",headers:{Cookie:"secret"}}),null);
 assert.equal(normalize({kind:"file",format:"avi",url:base+"x.avi"}),null);
 assert.equal(select([{kind:"file",format:"mp4",url:base+"x.mp4"}],base)[0].quality,undefined);
});

test("TATA native provider repository preserves all upstream entries and original script paths",()=>{
 const m=require("../public/nuvio-sources/manifest.json");
 const p=require("../public/nuvio-sources/provenance.json");
 assert.equal(m.name,"TATA");
 assert.equal(m.version,"0.2.9");
 assert.equal(m.scrapers.length,71);
 assert.equal(new Set(m.scrapers.map(x=>x.id)).size,71);
 assert.ok(m.scrapers.every(x=>x.enabled===true));
 assert.deepEqual(p.sources.map(x=>x.providerIds.length),[33,38]);
 for(const source of p.sources)for(const id of source.providerIds){
   const entry=m.scrapers.find(x=>x.id===id);
   assert.ok(entry);
   assert.equal(new URL(entry.filename).origin,new URL(source.manifest).origin);
   assert.match(entry.filename,/\/providers\/[a-z0-9_-]+\.js$/i);
 }
});
