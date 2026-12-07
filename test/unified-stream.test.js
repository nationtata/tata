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
 assert.equal(select(rows,base).length,1);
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

test("reviewed adapter contract handles TMDB and season/episode, and avoids header-bound media",()=>{
 const {parseId,normalizeNative,approvedAdapters}=require("../providers/unified-adapters");
 assert.deepEqual(parseId("series","tmdb:123:2:4"),{id:"123",type:"tv",season:2,episode:4});
 assert.equal(parseId("movie","tmdb:123:2:4"),null);
 assert.equal(approvedAdapters('[{"name":"Anthology","file":"../x.js"}]').length,0);
 assert.deepEqual(normalizeNative([{url:base+"native.m3u8"},{url:base+"secret.m3u8",headers:{Referer:"x"}},{url:base+"movie.mp4"}]),[{kind:"native",url:base+"native.m3u8"}]);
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
 assert.deepEqual(select([row],base,{allowYouTube:true}),[{name:"TATA",ytId:"X_yBRarj8lE",description:"Resmî YouTube"}]);
 assert.equal(select([row,{kind:"native",url:base+"native.m3u8"}],base,{allowYouTube:true})[0].url,base+"native.m3u8");
});
test("Show TV canonical listing requires the exact slug",()=>{
 const {canonicalListing}=require("../providers/approved-adapters/anthology-official");
 assert.equal(canonicalListing('<a href="/dizi/tanitim/kizilcik-serbeti/2875">',"kizilcik-serbeti"),"/dizi/tanitim/kizilcik-serbeti/2875");
 assert.equal(canonicalListing('<a href="/dizi/tanitim/kizilcik-serbeti/2875">',"other"),null);
});
