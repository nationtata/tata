process.env.RENDER_EXTERNAL_URL ||= "https://tek.test";
const {test}=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),vm=require('node:vm'),crypto=require('node:crypto');
const {handler,compose,code,engine}=require('./server');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const base='https://tek.example';
const iso=(fetch)=>{const ctx=vm.createContext({module:{exports:{}},require:k=>{
   if(process.env.RENDER==='true'&&k.includes('cheerio'))return require('cheerio');
   if(['cheerio','cheerio-without-node-native','react-native-cheerio'].includes(k))return {load(){throw Error('HTML adapter requires Nuvio')}};
   throw Error('Module unavailable');
 },fetch,CryptoJS:{SHA256:hash}});vm.runInContext(engine,ctx);ctx.TY_ORIGIN=base;return ctx};
test('Registry and call normalization',()=>{
 const c=iso();assert.equal(c.TY_LIST.length,60);
 assert.equal(c.tyOrder('movie').length,47);
 assert.equal(c.tyOrder('tv').length,45);
 const anthology=c.TY_LIST.filter(p=>p.group==='ANTHOLOGY_ANIME');assert.equal(anthology.length,9);
 assert(anthology.every(p=>p.source==='anthology'&&p.anime&&p.version==='1.8.45'&&p.sha256.length===64));
 assert(!c.TY_LIST.some(p=>p.id==='anthology_plus'));
 assert.equal(new Set(c.TY_LIST.map(x=>x.url)).size,60);
 assert.equal(c.tyParse('1396','tv',null,null),null);
 assert.deepEqual([...c.tyParse('tv:1396:2:3')],['1396','tv',2,3]);
 assert.deepEqual([...c.tyParse('1396','series',0,2)],['1396','tv',0,2]);
 assert.throws(()=>c.tyLoad({id:'changed',sha256:'mismatch'},'throw Error()'),/doğrulanamadı/);
});
test('Anthology Anime is excluded from normal searches and enabled for anime movies and episodes',()=>{
 const c=iso();
 for(const type of ['movie','tv'])assert.equal(c.tyOrder(type).some(p=>p.source==='anthology'),false);
 c.TY_ANIME=true;
 for(const type of ['movie','tv'])assert.equal(JSON.stringify(c.tyOrder(type).filter(p=>p.source==='anthology').map(p=>p.id).sort()),JSON.stringify(['anthology_animecix','anthology_animom','anthology_asyaanimeleri','anthology_diziwatch','anthology_seicode','anthology_sonanime']));
});
test('0.7.6 re-enables three candidates and retains three disabled providers',()=>{
 const {activeProviders}=require('./resolver'),registry=require('./registry.json');
 const anime=activeProviders(registry,'tv',true).filter(p=>p.source==='anthology').map(p=>p.id).sort();
 assert.deepEqual(anime,['anthology_animecix','anthology_animom','anthology_asyaanimeleri','anthology_diziwatch','anthology_seicode','anthology_sonanime']);
 for(const id of ['anthology_animecix','anthology_animeprax','anthology_anizium','anthology_anizm','anthology_diziwatch','anthology_sonanime'])assert(registry.some(p=>p.id===id));
 assert.equal(activeProviders(registry,'tv').length,45);assert.equal(activeProviders(registry,'movie').length,47);
 assert(activeProviders(registry,'tv',true).some(p=>p.id==='law'));
});
test('Anthology Anime can be disabled without changing İzlelan routing',()=>{
 const {activeProviders}=require('./resolver'),registry=require('./registry.json');const previous=process.env.TY_ANTHOLOGY_ANIME;
 try{process.env.TY_ANTHOLOGY_ANIME='false';for(const type of ['movie','tv']){const active=activeProviders(registry,type,true);assert(active.length>0);assert(active.every(p=>p.source==='izlelan'))}}
 finally{if(previous===undefined)delete process.env.TY_ANTHOLOGY_ANIME;else process.env.TY_ANTHOLOGY_ANIME=previous}
});
test('Duplicate media and Turkish subtitles from both sources collapse into one profile',async()=>{
 const c=iso(async()=>({ok:true,headers:new Headers({'content-type':'video/mp4'})}));c.TY_VERIFY_CHILD=true;
 const subtitle={url:'https://fixture.example/tr.vtt',lang:'tr',name:'Türkçe'};
 const common={url:'https://fixture.example/movie.mp4',quality:'720p',subtitles:[subtitle]};
 const rows=await c.tyMerge([{...common,_provider:'izlelan/law'},{...common,_provider:'anthology/anthology_sonanime'}],Date.now()+300);
 assert.equal(rows.length,1);assert.equal(rows[0].subtitles.length,1);assert.equal(c.TY_DECLARED_INVENTORY.length,1);
});
test('Anime scan starts İzlelan and Anthology in parallel under one bounded lane budget',async()=>{
 const c=iso(),calls=[];c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.TY_ANIME=true;c.TY_HARD_DEADLINE=true;c.TY_ADAPTIVE=false;c.TY_PROVIDER_LANES=4;c.TY_PROVIDER_EXTRA=4;c.TY_PROVIDER_EXPAND_MS=50;c.TY_SCAN_MS=600;c.TY_FAST_SCAN_MS=0;c.TY_FAST_TOTAL_MS=900;
 c.TY_LIST=[...Array.from({length:4},(_,i)=>({source:'izlelan',id:'iz-'+i,types:['tv'],anime:i===0})),...Array.from({length:2},(_,i)=>({source:'anthology',group:'ANTHOLOGY_ANIME',id:'anth-'+i,types:['tv'],anime:true}))];
 for(const p of c.TY_LIST)c.TY_PACKED[p.id]=function(module){module.exports.getStreams=async()=>{calls.push({source:p.source,id:p.id,at:Date.now()});await new Promise(r=>setTimeout(r,30));return []}};
 await c.tyAll(['99','tv',1,1]);
 assert(calls.some(x=>x.source==='izlelan'));assert(calls.some(x=>x.source==='anthology'));
 assert.equal(c.TY_STATS.maxConcurrent,4);
 assert(calls.filter(x=>x.at<=calls[0].at+10).some(x=>x.source==='izlelan')&&calls.filter(x=>x.at<=calls[0].at+10).some(x=>x.source==='anthology'));
});
test('An Anthology provider exception does not stop İzlelan anime results and is attributed in diagnostics',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.TY_ANIME=true;c.TY_HARD_DEADLINE=true;c.TY_ADAPTIVE=false;c.TY_PROVIDER_LANES=2;c.TY_PROVIDER_EXTRA=1;c.TY_PROVIDER_EXPAND_MS=1000;c.TY_SCAN_MS=400;c.TY_FAST_SCAN_MS=0;c.TY_FAST_TOTAL_MS=700;
 const good={url:'https://fixture.example/izlelan.mp4',quality:'720p'};
 c.TY_LIST=[{id:'iz',source:'izlelan',types:['movie']},{id:'anth',source:'anthology',group:'ANTHOLOGY_ANIME',anime:true,types:['movie']}];
 c.tyRun=async p=>{if(p.source==='anthology')throw Error('synthetic provider failure');return [good]};
 const rows=await c.tyAll(['99','movie']);assert.equal(rows.length,1);assert.equal(rows[0].url,good.url);assert.equal(c.TY_STATS.sourceBreakdown.izlelan.matched,1);assert.equal(c.TY_STATS.sourceBreakdown.anthology.errors,1);
});
test('An İzlelan provider exception does not stop Anthology anime results and is attributed in diagnostics',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.TY_ANIME=true;c.TY_HARD_DEADLINE=true;c.TY_ADAPTIVE=false;c.TY_PROVIDER_LANES=2;c.TY_PROVIDER_EXTRA=1;c.TY_PROVIDER_EXPAND_MS=1000;c.TY_SCAN_MS=400;c.TY_FAST_SCAN_MS=0;c.TY_FAST_TOTAL_MS=700;
 const good={url:'https://fixture.example/anthology.mp4',quality:'720p'};
 c.TY_LIST=[{id:'iz',source:'izlelan',types:['tv']},{id:'anth',source:'anthology',group:'ANTHOLOGY_ANIME',anime:true,types:['tv']}];
 c.tyRun=async p=>{if(p.source==='izlelan')throw Error('synthetic provider failure');return [good]};
 const rows=await c.tyAll(['99','tv',1,1]);assert.equal(rows.length,1);assert.equal(rows[0].url,good.url);assert.equal(c.TY_STATS.sourceBreakdown.izlelan.errors,1);assert.equal(c.TY_STATS.sourceBreakdown.anthology.matched,1);
});
test('One HLS, merged audio and subtitles, matching timelines only',async()=>{
 const master=(h,lang)=>'#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="ag",LANGUAGE="'+lang+'",NAME="'+lang+'",URI="a.m3u8"\n#EXT-X-STREAM-INF:RESOLUTION='+h+',BANDWIDTH=950000,AUDIO="ag"\nv.m3u8';
 const playlist=n=>'#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:'+n+',\n2.ts\n#EXT-X-ENDLIST';
 const fixture={};
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){
   const parsed=JSON.parse(opt.body);
   assert.equal(parsed.videos.length,2);assert.equal(parsed.audio.length,2);
   fixture.master=compose(parsed);
   return {ok:true,json:async()=>({key:'a'.repeat(48)})}
  }
  assert(url in fixture,url);return {ok:true,text:async()=>fixture[url]};
 });
 c.TY_ORIGINAL_LANG='en';
 c.TY_LIST=[];
 for(const [i,res,lang] of [[1,'1920x1080','tr'],[2,'1280x720','en'],[3,'640x360','de']]){
  const root='https://cdn'+i+'.example/';
  const stream={url:root+'master.m3u8',quality:res.split('x')[1]+'p',subtitles:[{url:'https://cdn.example/s.vtt',lang:'tr'},{url:root+'u.vtt',lang}]};
  const src='module.exports.getStreams=async function(id,t,s,e){return id==="99"&&t==="tv"&&s===1&&e===3?['+JSON.stringify(stream)+']:[]}';
  const url=root+'code.js';fixture[url]=src;
  c.TY_LIST.push({id:'p'+i,source:'izlelan',types:['tv'],url,sha256:hash(src)});
  fixture[stream.url]=master(res,lang);
  fixture[root+'v.m3u8']=fixture[root+'a.m3u8']=playlist(i===3?10:4);
 }
 const rows=await c.module.exports.getStreams('99','tv',1,3);
 assert.equal(rows.length,1);assert.equal(rows[0].subtitles.length,2);
 assert(rows[0].url.includes('/v1/play/'));assert(!fixture.master.includes('cdn3.'));
 assert.equal((await c.getStreams('99','tv',1,4)).length,0);
 assert.equal(c.tyTimeline('#EXTM3U\n#EXTINF:3,\n1.ts'),null);
 assert(!c.tyAligned([1,3],[2,3]));
});
test('Direct fallback and untrusted input',async()=>{
 const c=iso(async()=>{throw Error()});
 const r=await c.tyMerge([{url:'https://media.example/x.mp4',quality:'1080p'},{url:'https://media.example/y.mp4'}],Infinity);
 assert.equal(r.length,1);assert.equal(r[0].url,'https://media.example/x.mp4');
 for(const url of ['http://a.example/','https://localhost/','https://127.0.0.1/a','https://a.example/\n#EXT-X-KEY','file:///tmp/test']){
   assert.throws(()=>compose({videos:[{url}],audio:[]}));
 }
});
test('HTTP manifest and in-memory playlist round trip',async t=>{
 const seen=[];
 const fixture=async args=>{
    seen.push(args);
    return {stream:{url:'https://test.example/movie.m3u8',title:'Tek Yayın',subtitles:[]},mix:{videos:[{url:'https://test.example/track.m3u8'}],audio:[]}};
 };
 const srv=http.createServer((req,res)=>handler(req,res,fixture));await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));t.after(()=>srv.close());
 const u='http://127.0.0.1:'+srv.address().port;
 const data=await (await fetch(u+'/manifest.json')).json();assert.equal(data.scrapers.length,1);
 assert.equal(await (await fetch(u+'/'+data.scrapers[0].filename)).text(),code);
 assert.equal((await fetch(u+'/.env')).status,404);
 const ctx=vm.createContext({module:{exports:{}},fetch});
 vm.runInContext(code,ctx);ctx.TY_API=u+'/api/3/';
 const fn=ctx.module.exports.getStreams;
 const r=await fn('tmdb:1396:1:1','series');
 assert.equal(r.length,1);assert.deepEqual(seen[0],['1396','tv',1,1]);
 await fn('tt0111161','movie');assert.equal(seen[1][0],'tt0111161');
 await fn({id:'tv:TRT1.tr',type:'channel'});assert.equal(seen[2][1],'channel');
 assert.equal((await fn('1396','tv')).length,0);
 const key=r[0].url.split('/').pop().split('.')[0];assert.equal(key.length,48);
 const pl=await fetch(u+'/v1/play/'+key+'.m3u8');assert((await pl.text()).startsWith('#EXTM3U'));
});
test('Cross-platform wrapper: IMDb, raw episode and object input',()=>{
 const c=iso();
 assert.deepEqual([...c.tyParse('imdb:tt0903747:1:1','series')],['tt0903747','tv',1,1]);
 assert.deepEqual([...c.tyParse({tmdbId:'1396'},'series',1,1)],['1396','tv',1,1]);
 assert.equal(c.tyParse('movie:603','movie')[0],'603');
});
test('Render: verify and prepare bundled modules',{skip:process.env.RENDER!=='true'},async()=>{
 require('node:child_process').execFileSync('npm',['install','--omit=dev','--ignore-scripts','--no-audit','--no-fund','--no-package-lock'],{timeout:90000,stdio:'inherit'});
 const pack=require('./bundle');
 await pack.prepare();
 const packed=pack.getPack();
 assert.equal(packed.ids.length,60);
 const ctx=iso();
 vm.runInContext(packed.js,ctx);
 for(const id of packed.ids){
  const p=ctx.TY_LIST.find(p=>p.id===id);
  assert.equal(typeof ctx.tyLoad(p,''),'function');
 }

});

test('Server restricts inputs, maps IMDb and merges duplicate lookups',async()=>{
 const {parseRoute,createLookup,mapId,web}=require('./resolver');
 assert.equal(parseRoute('/api/3/movie/https://example.org.json'),null);
 assert.equal(parseRoute('/api/3/tv/1/2.json'),null);
 assert.equal(parseRoute('/api/3/channel/TRT1.tr.json')[1],'channel');
 assert.throws(()=>web('https://127.0.0.1/test'));
 const mock=async()=>({ok:true,json:async()=>({meta:{id:'tt1234567',moviedb_id:234}})});
 assert.equal(await mapId('tt1234567','movie',mock),'234');
 let n=0;
 const lookup=createLookup(async()=>{n++;return {stream:{url:'https://example.org/a'}}});
 await Promise.all([lookup(['1','movie']),lookup(['1','movie'])]);assert.equal(n,1);
});

test('All eligible providers run even after first result; same-source variants and external subtitles survive',async()=>{
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){
   const p=JSON.parse(opt.body);
   assert.equal(p.videos.length,3);
   assert.equal(p.audio.length,2);
   assert.equal(p.subtitles.length,1);
   const master=compose(p);
   assert(master.includes('TYPE=SUBTITLES'));
   assert(master.includes('RESOLUTION=3840x2160'));
   assert(master.includes('RESOLUTION=1920x1080'));
   assert(master.includes('RESOLUTION=1280x720'));
   assert(master.includes('LANGUAGE="tr"')&&master.includes('LANGUAGE="en"'));
   return {ok:true,json:async()=>({key:'b'.repeat(48)})}
  }
  assert(url in fixture,url);
  return {ok:true,text:async()=>fixture[url]};
 });
 const fixture={},called=[];
 const playlist='#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n2.ts\n#EXT-X-ENDLIST';
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.TY_ORIGINAL_LANG='en';
 for(const p of c.TY_LIST){
  c.TY_PACKED[p.id]=(module)=>{module.exports.getStreams=async()=>{
    called.push(p.id);
    if(p.id!=='pedro'&&p.id!=='bonclay')return [];
    const root='https://'+p.id+'.example/';
    const lang=p.id==='pedro'?'tr':'en';
    const rows=[];
    for(const h of (lang==='tr'?['3840x2160','1920x1080']:['1280x720'])){
     const url=root+h+'.m3u8';
     fixture[url]=['#EXTM3U','#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="'+lang+'",LANGUAGE="'+lang+'",URI="audio.m3u8"','#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="'+lang+'",LANGUAGE="'+lang+'",URI="subs.m3u8"','#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION='+h+',AUDIO="a",SUBTITLES="s",CODECS="avc1.640028,mp4a.40.2"','v'+h+'.m3u8'].join('\n');
     fixture[root+'v'+h+'.m3u8']=fixture[root+'audio.m3u8']=fixture[root+'subs.m3u8']=playlist;
     rows.push({url,isHls:true,subtitles:[{url:root+'external.vtt',lang}]});
    }
    return rows;
  }}
 }
 const rows=await c.module.exports.getStreams('99','movie');
 assert.equal(called.length,47);
 assert.equal(new Set(called).size,47);
 assert.equal(c.TY_STATS.attempted,47);
 assert.equal(c.TY_STATS.matched,2);
 assert.equal(rows.length,1);
 assert.equal(rows[0].subtitles.length,1);
 assert.equal(c.TY_MIX_STATS.video,3);
 assert.equal(c.TY_MIX_STATS.audio,2);
 assert.equal(c.TY_MIX_STATS.subtitles,1);
 called.length=0;
 await c.module.exports.getStreams('99','tv',2,1);
 assert.equal(called.length,45);
});
test('Separate request headers cannot be merged; mismatched timing rejected',async()=>{
 const c=iso(async()=>{throw Error('Not available')});
 assert.notEqual(c.tyHeaderKey({headers:{Referer:'https://one.example'}}),c.tyHeaderKey({headers:{Referer:'https://two.example'}}));
 assert.equal(c.tyHeaderKey({headers:{Referer:'x','User-Agent':'y'}}),c.tyHeaderKey({headers:{'user-agent':'y',referer:'x'}}));
 assert(!c.tyAligned([2,4,6],[2,4,6.3]));
 assert(!c.tyAligned([2,4,6],[3,6]));
 assert.equal(c.tyTimeline('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:4,\n1.ts\n#EXT-X-ENDLIST'),null);
});

test('Muxed video variants from independent sources are not combined',async()=>{
 const c=iso(async url=>{
   if(url.endsWith('/v1/mix'))assert.fail('Must not mix embedded dubs');
   return {ok:true,text:async()=> '#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n2.ts\n#EXT-X-ENDLIST'};
 });
 const rows=await c.tyMerge([
   {_provider:'a',url:'https://source-a.example/v.m3u8',quality:'1080p'},
   {_provider:'b',url:'https://source-b.example/v.m3u8',quality:'720p'}],Infinity);
 assert.equal(rows.length,1);
 assert.equal(rows[0].url,'https://source-a.example/v.m3u8');
 assert.equal(c.TY_MIX_STATS,null);
});

test('Late result and alternate subtitle schema are retained in full scan',async()=>{
 const c=iso(async()=>{throw Error('fixture only')});
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;c.TY_SCAN_MS=600;
 c.TY_LIST=[{id:'first',source:'izlelan',types:['tv']},{id:'late',source:'izlelan',types:['tv']}];
 c.TY_PACKED.first=(m)=>{m.exports.getStreams=async()=>[{url:'https://fixture.example/first.mp4',quality:'1080p'}]};
 c.TY_PACKED.late=(m)=>{m.exports.getStreams=async()=>{await new Promise(r=>setTimeout(r,80));return [{url:'https://fixture.example/late.mp4',quality:'720p',subtitleTracks:[{file:'https://fixture.example/tr.vtt',srclang:'tr',label:'Türkçe'}]}]}};
 const rows=await c.module.exports.getStreams('99','tv',1,1);
 assert.equal(c.TY_STATS.matched,2);assert.equal(c.TY_STATS.timeouts,0);
 assert.equal(rows[0].subtitles[0].lang,'tr');
});
test('Legacy API also waits for full scan and reuses cached result',async t=>{
 const {createLookup}=require('./resolver');
 let started=0;
 const initial={url:'https://fixture.example/first.m3u8',isHls:true,headers:{Referer:'https://fixture.example/'},subtitles:[]};
 const mix={videos:[{url:'https://fixture.example/1080.m3u8',res:'1920x1080',captions:[{instream:'CC1',lang:'tr',name:'Turkish'}]},{url:'https://fixture.example/720.m3u8',res:'1280x720'}],audio:[{url:'https://fixture.example/tr.m3u8',lang:'tr'},{url:'https://fixture.example/en.m3u8',lang:'en'}],subtitles:[{url:'https://fixture.example/sub.m3u8',lang:'tr'}]};
 const lookup=createLookup(async(args,progress)=>{
   started++;progress(initial,()=>{});await new Promise(r=>setTimeout(r,30));return {stream:initial,mix};
 });
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const base='http://127.0.0.1:'+srv.address().port;
 const r=await (await fetch(base+'/api/3/tv/99/1/1.json')).json();
 assert.equal(r.streams.length,1);assert.notEqual(r.streams[0].url,initial.url);assert.equal(r.streams[0].headers.Referer,initial.headers.Referer);
 const final=await (await fetch(base+'/api/3/tv/99/1/1.json')).json();
 assert.equal(final.streams[0].url,r.streams[0].url);
 const master=await (await fetch(base+new URL(final.streams[0].url).pathname)).text();
 assert.match(master,/1920x1080/);assert.match(master,/1280x720/);
 assert.equal((master.match(/TYPE=AUDIO/g)||[]).length,2);assert.match(master,/TYPE=SUBTITLES/);assert.match(master,/TYPE=CLOSED-CAPTIONS/);
 assert.equal(started,1);
});
test('Original language and Turkish retained; nonmatching languages removed',()=>{
 const c=iso();
 const tracks=[{lang:'ko'},{lang:'tr'},{lang:'en'},{lang:'ja'}];
 assert.deepEqual(Array.from(c.tyAllowedAudio(tracks,'ko'),x=>x.lang),['ko','tr']);
 assert.deepEqual(Array.from(c.tyAllowedAudio(tracks,'en'),x=>x.lang),['tr','en']);
 assert.equal(c.tyLang('Turkish'),'tr');
 assert.deepEqual(Array.from(c.tyAllowedAudio([{lang:'tr'},{lang:'tr',channels:'6'},{lang:'en'}],'tr'),x=>x.lang),['tr']);
 assert.deepEqual(Array.from(c.tyAllowedAudio([{lang:'en'},{lang:'fr'}],'en'),x=>x.lang),['en']);
});
test('Audio choices are named only Original or Dub and unknown foreign tracks are hidden',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='ja';
 const input=[{url:'https://fixture.example/ja.m3u8',lang:'ja',name:'Breaking_BadS1B01'},{url:'https://fixture.example/tr.m3u8',lang:'tr',name:'Track 1'},{url:'https://fixture.example/en.m3u8',lang:'en',name:'English Dub'}];
 const allowed=Array.from(c.tyAllowedAudio(input,'ja'),x=>c.tyOutputAudio(x,{originalLanguage:'ja'}));
 assert.equal(allowed.map(x=>x.name).sort().join(','),'Dublaj,Orijinal');
 assert(allowed.every(x=>!/(Breaking_|Track 1|English)/i.test(x.name)));
 c.TY_ORIGINAL_LANG='tr';const turkishOriginal=Array.from(c.tyAllowedAudio([{lang:'tr',name:'Track 1'},{lang:'en',name:'English'}],'tr'),x=>c.tyOutputAudio(x,{originalLanguage:'tr'}));
 assert.equal(turkishOriginal.map(x=>x.name).join(','),'Orijinal');
 c.TY_ORIGINAL_LANG='';const unknown=Array.from(c.tyAllowedAudio([{lang:'fr',name:'French'},{lang:'tr',name:'Türkçe Dublaj'}],''),x=>c.tyOutputAudio(x,{}));
 assert.equal(unknown.map(x=>x.name).join(','),'Dublaj');
});
test('Composed audio groups never expose provider or track names',()=>{
 const playlist=compose({videos:[{url:'https://fixture.example/video.m3u8',res:'1920x1080',ag:'a0'}],audio:[{url:'https://fixture.example/ja.m3u8',lang:'ja',name:'Orijinal',preferred:true},{url:'https://fixture.example/tr.m3u8',lang:'tr',name:'Dublaj'}]});
 assert(playlist.includes('NAME="Orijinal"'));assert(playlist.includes('NAME="Dublaj"'));assert(!/Breaking_Bad|Track 1|English Dub/.test(playlist));
});
test('ISO 639-2 and BCP 47 audio labels resolve to the true original language',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='ja';
 assert.deepEqual(Array.from(c.tyAllowedAudio([{lang:'jpn'},{lang:'en-US'},{lang:'tr'}],'ja'),x=>x.lang),['jpn','tr']);
 assert.equal(c.tyLang('swe'),'sv');
 assert.equal(c.tyLang('Swedish'),'sv');
 assert.deepEqual(Array.from(c.tyAllowedAudio([{lang:'swe'},{lang:'en'},{lang:'tur'}],'sv'),x=>x.lang),['swe','tur']);
 assert.equal(c.tyLang('zh-Hant'),'zh');
});
test('A broken child manifest does not pass playable source verification',async()=>{
 const c=iso(async(url)=>{
   if(url.endsWith('/master.m3u8'))return {ok:true,text:async()=> '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=950000,RESOLUTION=1920x1080\nchild.m3u8'};
   return {ok:true,text:async()=> '<html>failure</html>'};
 });
 c.TY_VERIFY_CHILD=true;
 const result=await c.tyProbeHls({url:'https://fixture.example/master.m3u8',quality:'1080p'});
 assert.equal(result,null);
});

test('Quality profile excludes lower resolutions when preferred resolutions exist',()=>{
 const c=iso();
 const variants=[360,480,720,1080,2160].map(h=>({res:'1920x'+h}));
 assert.deepEqual(Array.from(c.tyQualityProfile(variants),v=>c.tyResolution(v)),[720,1080,2160]);
 assert.deepEqual(Array.from(c.tyQualityProfile(variants.slice(0,2)),v=>c.tyResolution(v)),[360,480]);
});
test('Native profile retains original and Turkish audio, Turkish captions, selected picture qualities',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='en';
 const source='https://native.example/';
 const group={s:{url:source+'master.m3u8'},master:true,video:[360,480,720,1080,2160].map(h=>({url:source+h+'.m3u8',res:'1920x'+h,group:'a',sub:'s',cc:'c'})),
 audio:['en','tr','fr'].map(lang=>({url:source+lang+'.m3u8',group:'a',lang,name:lang})),
 subtitles:['tr','en'].map(lang=>({url:source+'s'+lang+'.m3u8',group:'s',lang,name:lang})),
 captions:[{group:'c',lang:'tr',name:'Turkish',instream:'CC1'},{group:'c',lang:'en',name:'English',instream:'CC2'}]};
 const p=c.tyNativeProfile(group);
 assert.equal(p.videos.length,3);assert.equal(p.audio.length,2);assert.equal(p.subtitles.length,1);
 const result=compose(p);
 assert(!result.includes('/360.m3u8'));assert(!result.includes('/480.m3u8'));assert(!result.includes('/fr.m3u8'));assert(!result.includes('/sen.m3u8'));assert(!result.includes('CC2'));
 assert(result.includes('CC1'));
});

test('Player display is just Tek Yayın; technical playback fields remain',()=>{
 const {normalize}=require('./resolver');
 const r=normalize({url:'https://fixture.example/master.m3u8',title:'1080p H264 AAC Altyazı',quality:'1080p H264',isHls:true,subtitles:[{url:'https://fixture.example/tr.vtt',lang:'tr'}],headers:{Referer:'https://fixture.example/'}});
 assert.equal(r.name,'Tek Yayın');assert.equal(r.title,'Tek Yayın');assert.equal(r.quality,undefined);
 assert.equal(r.isHls,true);assert.equal(r.subtitles.length,1);assert(r.headers.Referer);
});

test('Duplicate audio channels cannot hide the richer verified quality ladder',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='en';
 const a={s:{url:'https://fixture.example/a.m3u8'},video:[{res:'1280x720'}],audioTracks:[{lang:'tr'},{lang:'en'},{lang:'tr'},{lang:'en'}],subtitles:10};
 const b={s:{url:'https://fixture.example/b.m3u8'},video:[{res:'1280x720'},{res:'1920x1080'},{res:'3840x2160'}],audioTracks:[{lang:'tr'},{lang:'en'}],subtitles:2};
 assert(c.tyCompareProfiles(a,b)>0);
});
test('First usable child wins without waiting for a slower unused rendition',async()=>{
 const c=iso();let release;
 const slow=new Promise(r=>{release=r});
 const first=await c.tyFirstPlayable([0,1],async i=>{if(!i)return await slow;return {ok:true}});
 assert(first.ok);release(null);
});

test('Polling client waits for a complete profile, not early partial result',async t=>{
 const {createLookup}=require('./resolver');
 let started=0;
 const source={url:'https://fixture.example/master.m3u8',isHls:true,headers:{},subtitles:[]};
 const mix={videos:[{url:'https://fixture.example/720.m3u8',res:'1280x720'},{url:'https://fixture.example/1080.m3u8',res:'1920x1080'},{url:'https://fixture.example/2160.m3u8',res:'3840x2160'}],audio:[{url:'https://fixture.example/en.m3u8',lang:'en',name:'Orijinal'},{url:'https://fixture.example/tr.m3u8',lang:'tr',name:'Dublaj'}],subtitles:[{url:'https://fixture.example/sub.m3u8',lang:'tr',name:'Türkçe'}]};
 const lookup=createLookup(async(args,progress)=>{
   started++;progress(source,()=>{});
   await new Promise(r=>setTimeout(r,50));return {stream:source,mix,stats:{attempted:79,matched:10}};
 });
 process.env.TY_EARLY_MS='0';t.after(()=>delete process.env.TY_EARLY_MS);
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const base='http://127.0.0.1:'+srv.address().port;
 const ctx=vm.createContext({module:{exports:{}},fetch,console});
 vm.runInContext(code,ctx);ctx.TY_API=base+'/api/4/';
 const r=await ctx.module.exports.getStreams('99','movie');
 assert.equal(r.length,1);assert.notEqual(r[0].url,source.url);assert.equal(started,1);
 const master=await (await fetch(base+new URL(r[0].url).pathname)).text();
  assert.match(master,/3840x2160/);assert.match(master,/1280x720/);assert.match(master,/NAME="Dublaj"/);assert.match(master,/NAME="Orijinal"/);assert.match(master,/TYPE=SUBTITLES/);
 const again=await ctx.module.exports.getStreams('99','movie');
 assert.equal(again[0].url,r[0].url);
 const second=await (await fetch(base+new URL(again[0].url).pathname)).text();
 assert.equal(second,master);assert.equal(started,1);
});
test('Multiple native groups preserve their own tracks and canonical names',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='en';
 const root='https://fixture.example/';
 const video=[360,720,1080,2160].map((h,i)=>({url:root+h+'.m3u8',res:'1920x'+h,group:i===3?'b':'a',sub:i===3?'s2':'s1'}));
 const audio=['a','b'].flatMap(group=>['en','tr','tr','fr'].map((lang,i)=>({url:root+group+i+'.m3u8',group,lang,name:'file.stereo.'+i})));
 const subtitles=['s1','s2'].flatMap(group=>['tr','en','tr'].map((lang,i)=>({url:root+group+i+'.m3u8',group,lang,name:lang})));
 const p=c.tyNativeProfile({s:{url:root+'master.m3u8'},master:true,video,audio,subtitles,captions:[]});
 const body=compose(p);
 assert.equal(p.videos.length,3);assert.equal(p.nativeGroups.audio.length,2);
 assert.equal(p.audio.length,2);assert.equal(p.subtitles.length,4);
 assert(!body.includes('/360.m3u8'));assert(!body.includes('stereo'));assert(!body.includes('LANGUAGE="fr"'));
 assert.equal((body.match(/NAME="Dublaj"/g)||[]).length,2);
 assert.equal((body.match(/NAME="Orijinal"/g)||[]).length,2);
 assert.match(body,/RESOLUTION=1920x2160[^\n]+AUDIO="a1",SUBTITLES="s1"/);
 const noDub2160=c.tyNativeProfile({s:{url:root+'master.m3u8'},master:true,video,audio:audio.filter(a=>a.group!=='b'||a.lang==='en'),subtitles,captions:[]});
 assert.equal(noDub2160.videos.length,2);assert(!compose(noDub2160).includes('1920x2160'));
});
test('Explicit Korean muxed metadata can label original in-band audio; unknown remains unknown',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='ko';
 const g={s:{url:'https://fixture.example/media.m3u8',audioLanguage:'ko'},master:false,video:[{url:'https://fixture.example/media.m3u8',res:'1280x720'}],audio:[],subtitles:[],captions:[]};
 const p=c.tyNativeProfile(g);
 assert.match(compose(p),/NAME="Orijinal"/);assert.equal(p.audio[0].inband,true);assert(!compose(p).includes('URI='));
 assert.equal(c.tyNativeProfile({...g,s:{url:g.s.url}}),null);
 const known={s:g.s,video:g.video,audioTracks:[{lang:'ko'}],subtitles:1};
 const higherUnknown={s:{url:g.s.url},video:[{res:'1920x1080'}],audioTracks:[],subtitles:1};
 assert(c.tyCompareProfiles(known,higherUnknown)>0);
});
test('Failed rendition and failed dub are excluded from verified master',async()=>{
 const c=iso(async(url)=>{
 const text=url.endsWith('master.m3u8')?'#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="en",NAME="English",URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="tr",NAME="Turkish",URI="tr.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=950000,RESOLUTION=1280x720,AUDIO="a"\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1950000,RESOLUTION=1920x1080,AUDIO="a"\n1080.m3u8':url.endsWith('tr.m3u8')||url.endsWith('1080.m3u8')?'<html>not found</html>':'#EXTM3U\n#EXTINF:4,\nfixture.ts\n#EXT-X-ENDLIST';
 return {ok:true,text:async()=>text};
 });
 c.TY_VERIFY_CHILD=true;c.TY_ORIGINAL_LANG='en';
 const g=await c.tyProbeHls({url:'https://fixture.example/master.m3u8'});
 assert.equal(g.video.length,1);assert.equal(g.audio.length,1);
 const p=c.tyNativeProfile(g);assert(!compose(p).includes('Dublaj'));assert(!compose(p).includes('1920x1080'));
});

test('Movie profile: separate sources provide 720/1080/2160, exactly two audio languages and Turkish alternatives',async()=>{
 const fixtures={},root='https://fixture.example/';
 const vod='#EXTM3U\n#EXTINF:4,\ncolor1.ts\n#EXTINF:4,\ncolor2.ts\n#EXT-X-ENDLIST';
 let saved;
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){saved=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
  assert(url in fixtures,url);return {ok:true,text:async()=>fixtures[url]};
 });
 c.TY_ORIGINAL_LANG='en';c.TY_VERIFY_CHILD=true;
 const make=(dir,heights,langs,subs)=>{
  const base=root+dir+'/';
  const audio=langs.map((lang,i)=>`#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="${lang}",NAME="file ${i}",URI="a${i}.m3u8"`);
  const subtitles=subs.map((lang,i)=>`#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="${lang}",NAME="file ${i}",URI="s${i}.m3u8"`);
  fixtures[base+'master.m3u8']=['#EXTM3U',...audio,...subtitles,...heights.flatMap(h=>[`#EXT-X-STREAM-INF:BANDWIDTH=${h*1000},RESOLUTION=${Math.round(h*16/9)}x${h},AUDIO="a"${subs.length?',SUBTITLES="s"':''}`,h+'.m3u8'])].join('\n');
  for(const name of [...heights.map(h=>h+'.m3u8'),...langs.map((_,i)=>'a'+i+'.m3u8'),...subs.map((_,i)=>'s'+i+'.m3u8')])fixtures[base+name]=vod;
  return {url:base+'master.m3u8',_provider:dir};
 };
 const a=make('a',[720,1080],['en','tr','tr','fr'],['tr','fr']);
 const b=make('b',[2160],['en'],['tr']);
 const r=await c.tyMerge([a,b],Infinity);
 assert.equal(r.length,1);assert.equal(r[0].name,'Tek Yayın');
 assert(saved);assert.deepEqual([...new Set(saved.videos.map(v=>c.tyResolution(v)))].sort((a,b)=>a-b),[720,1080,2160]);
 assert.equal(saved.audio.length,2);assert.deepEqual(saved.audio.map(a=>a.lang).sort(),['en','tr']);
 assert.equal(saved.subtitles.length,2);assert(saved.subtitles.every(a=>a.lang==='tr'));
 const master=compose(saved);assert.match(master,/NAME="Orijinal"/);assert.match(master,/NAME="Dublaj"/);
 // Exercise fast collection with independent audio/quality/subtitle sources,
 // including a slower provider which must not stall the ready profile.
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;
 c.TY_FAST_SCAN_MS=60;c.TY_FAST_TOTAL_MS=260;c.TY_SCAN_MS=600;
 const x=make('x',[720,1080],['en','tr'],['tr','tr']);
 const y=make('y',[2160],['en'],['tr','tr','tr']);
 c.TY_LIST=[{id:'x',types:['movie'],source:'izlelan'},{id:'y',types:['movie'],source:'izlelan'},{id:'slow',types:['movie'],source:'izlelan'}];
 const attempted=[];c.tyRun=async p=>{attempted.push(p.id);return p.id==='x'?[x]:p.id==='y'?[y]:new Promise(()=>{})};
 const quick=await c.tyAll(['99','movie']);
 assert.equal(quick.length,1);assert.equal(c.TY_STATS.phase,'fast');assert.equal(c.TY_STATS.attempted,3);assert.equal(attempted.length,3);
 assert.deepEqual([...new Set(saved.videos.map(v=>c.tyResolution(v)))].sort((a,b)=>a-b),[720,1080,2160]);
 assert.deepEqual(saved.audio.map(a=>a.lang).sort(),['en','tr']);assert.equal(saved.subtitles.length,5);
});
test('Hybrid profile: explicit in-band original 2160p and separate 720/1080 dual-language tracks',async()=>{
 const root='https://fixture.example/',vod='#EXTM3U\n#EXTINF:4,\ncolor1.ts\n#EXTINF:4,\ncolor2.ts\n#EXT-X-ENDLIST';
 const fixtures={
  [root+'4k.m3u8']:vod,
  [root+'master.m3u8']:'#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="en",NAME="English",URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="tr",NAME="Turkish",URI="tr.m3u8"\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="tr",NAME="tr",URI="sub.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=950000,RESOLUTION=1280x720,AUDIO="a",SUBTITLES="s"\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1950000,RESOLUTION=1920x1080,AUDIO="a",SUBTITLES="s"\n1080.m3u8'
 };
 for(const name of ['en','tr','sub','720','1080'])fixtures[root+name+'.m3u8']=vod;
 let saved;
 const c=iso(async(url,opt)=>{if(url.endsWith('/v1/mix')){saved=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}assert(url in fixtures,url);return {ok:true,text:async()=>fixtures[url]}});
 c.TY_ORIGINAL_LANG='en';c.TY_VERIFY_CHILD=true;
 const a={url:root+'4k.m3u8',quality:'2160p',audioLanguage:'original',_provider:'a'};
 const b={url:root+'master.m3u8',_provider:'b'};
 await c.tyMerge([a,b],Infinity);
 assert(saved);assert.deepEqual([...new Set(saved.videos.map(v=>c.tyResolution(v)))].sort((a,b)=>a-b),[720,1080,2160]);
 assert.equal(saved.audio.length,2);assert.equal(saved.nativeGroups.audio.length,2);
 const hi=saved.videos.find(v=>c.tyResolution(v)===2160);const tracks=saved.nativeGroups.audio.find(g=>g.id===hi.ag).tracks;
 assert(tracks.some(a=>a.lang==='en'&&a.inband));assert(tracks.some(a=>a.lang==='tr'&&a.url===root+'tr.m3u8'));
 assert.match(compose(saved),/TYPE=AUDIO/);
});
test('A 2160p unknown muxed audio or incompatible timing cannot masquerade as a bilingual quality',async()=>{
 const c=iso();c.TY_ORIGINAL_LANG='en';const root='https://fixture.example/';
 const tracks=[{url:root+'en.m3u8',group:'a',lang:'en',timeline:[4,8]},{url:root+'tr.m3u8',group:'a',lang:'tr',timeline:[4,8]}];
 const native={s:{url:root+'master.m3u8'},master:true,video:[{url:root+'720.m3u8',res:'1280x720',group:'a',timeline:[4,8]},{url:root+'1080.m3u8',res:'1920x1080',group:'a',timeline:[4,8]}],audio:tracks,subtitles:[],captions:[]};
 const high={s:{url:root+'2160.m3u8',quality:'2160p'},master:false,video:[{url:root+'2160.m3u8',res:'3840x2160',timeline:[4,8]}],audio:[],subtitles:[],captions:[]};
 assert.equal(c.tyHybridProfile([native,high],new Map()),null);
 high.s.audioLanguage='original';high.video[0].timeline=[4,9];assert.equal(c.tyHybridProfile([native,high],new Map()),null);
 high.video[0].timeline=[4,8];high.s.headers={Referer:'https://other.example/'};assert.equal(c.tyHybridProfile([native,high],new Map()),null);
});
test('Cinema crop picture tiers preserve actual encoded dimensions',()=>{
 const c=iso();
 assert.equal(c.tyResolution({res:'1920x800'}),1080);
 assert.equal(c.tyResolution({res:'3840x1600'}),2160);
 assert.equal(c.tyResolution({res:'1280x536'}),720);
 assert.equal(c.tyResolution({res:'1280x720'}),720);
});

test('High picture tiers are required ahead of legacy fallback tiers when available',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='en';
 const low={s:{url:'https://fixture.example/480.m3u8'},video:[{res:'854x480'}],audioTracks:[{lang:'en'},{lang:'tr'}]};
 const high={s:{url:'https://fixture.example/1080.m3u8'},video:[{res:'1920x1080'}],audioTracks:[{lang:'en'}]};
 assert(c.tyCompareProfiles(low,high)>0);
});
test('Cache keeps unsigned master stable longer and respects explicit short expiry',()=>{
 const {cacheTTL}=require('./resolver');const now=1700000000000;
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8'}},now),600000);
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8?key=fixture'}},now),180000);
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8?exp=1700000090'}},now),60000);
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8?exp=1700000005'}},now),0);
});
test('Direct video fallback must pass a metadata-only HEAD check',async()=>{
 const seen=[];
 const c=iso(async (url,opts)=>{
   seen.push(opts.method);return {ok:true,headers:new Headers({'content-type':url.includes('broken')?'text/html':'video/mp4','content-length':'100'})};
 });
 c.TY_VERIFY_CHILD=true;
 const r=await c.tyMerge([{url:'https://fixture.example/broken.mp4',quality:'2160p'},{url:'https://fixture.example/good.mp4',quality:'1080p'}],Infinity);
 assert.equal(r.length,1);assert.match(r[0].url,/good.mp4/);assert(seen.every(m=>m==='HEAD'));
});

test('First search waits beyond old 23-poll limit; status-only bridge accepts pending HTTP 200',async()=>{
 const token='a'.repeat(48),stream={name:'Tek Yayın',url:'https://fixture.example/master.m3u8'};
 let starts=0,polls=0;
 const c=vm.createContext({module:{exports:{}},console,fetch:async url=>{
  if(url.includes('/poll/')){polls++;return {status:200,json:async()=>polls<=35?{ticket:token,pending:true}:{streams:[stream]}}}
  starts++;return {status:200,json:async()=>({ticket:token,pending:true})};
 }});
 vm.runInContext(code,c);c.TY_API="https://tek.test/api/6/";
 const rows=await c.module.exports.getStreams('99','movie');
 assert.equal(rows.length,1);assert.equal(rows[0].url,stream.url);
 assert.equal(starts,1);assert.equal(polls,36);
});
test('First search recovers from temporary start and poll failures without a manual second search',async()=>{
 const token='b'.repeat(48),stream={url:'https://fixture.example/first.m3u8'};
 let starts=0,polls=0;
 const c=vm.createContext({module:{exports:{}},console,fetch:async url=>{
  if(url.includes('/poll/')){
   polls++;if(polls<=2)return {status:404,json:async()=>({streams:[]})};
   return {status:200,json:async()=>({streams:[stream]})};
  }
  starts++;if(starts===1)return {status:503,json:async()=>({})};
  return {status:200,json:async()=>({ticket:token,pending:true})};
 }});
 vm.runInContext(code,c);c.TY_API="https://tek.test/api/6/";
 const rows=await c.module.exports.getStreams('99','tv',1,1);
 assert.equal(rows.length,1);assert.equal(rows[0].url,stream.url);
 assert.equal(starts,3);assert.equal(polls,3);
});
test('HTTP 200 polling joins the same job, waits for completion, and returns a warm cached result immediately',async t=>{
 const {createLookup}=require('./resolver');
 let starts=0,finish;
 const stream={url:'https://fixture.example/first.m3u8',title:'Tek Yayın',subtitles:[]};
 const lookup=createLookup(async args=>{starts++;return new Promise(r=>{finish=()=>r({stream,mix:null,stats:{attempted:77,matched:2}})})});
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const root='http://127.0.0.1:'+srv.address().port;
 const url=root+'/api/5/tv/99/1/1.json';
 const a=await fetch(url);assert.equal(a.status,200);const first=await a.json();assert(first.pending);
 const b=await fetch(url);assert.equal(b.status,200);const resumed=await b.json();assert.equal(resumed.ticket,first.ticket);assert.equal(starts,1);
 const poll=fetch(root+'/api/5/poll/'+first.ticket+'.json');finish();
 const result=await (await poll).json();assert.equal(result.streams[0].url,stream.url);
 const cached=await (await fetch(url)).json();assert.equal(cached.pending,undefined);assert.equal(cached.streams[0].url,stream.url);assert.equal(starts,1);
});


test('Slow source still returns in the original search when fast snapshot is empty',async()=>{
 const c=iso(async()=>({ok:true,text:async()=> '#EXTM3U\n#EXTINF:4,\nfixture.ts\n#EXT-X-ENDLIST'}));
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;c.TY_VERIFY_CHILD=true;
 c.TY_FAST_SCAN_MS=10;c.TY_FAST_TOTAL_MS=25;c.TY_SCAN_MS=200;
 c.TY_LIST=[{id:'slow',types:['movie'],source:'izlelan'}];
 let attempted=0;c.tyRun=async()=>{attempted++;await new Promise(r=>setTimeout(r,45));return [{url:'https://fixture.example/late.m3u8',quality:'720p'}]};
 const rows=await c.tyAll(['99','movie']);assert.equal(rows.length,1);assert.equal(c.TY_STATS.phase,'full-fallback');assert.equal(attempted,1);
});
test('API 6 waits in first HTTP request, returns ready result without polling and caches it',async t=>{
 const {createLookup}=require('./resolver');let starts=0;
 const stream={url:'https://fixture.example/first.m3u8',title:'Tek Yayın',subtitles:[]};
 const lookup=createLookup(async()=>{starts++;await new Promise(r=>setTimeout(r,60));return {stream,stats:{phase:'fast'}}});
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const url='http://127.0.0.1:'+srv.address().port+'/api/6/movie/99.json';
 const result=await(await fetch(url)).json();assert.equal(result.pending,undefined);assert.equal(result.streams[0].url,stream.url);
 const again=await(await fetch(url)).json();assert.equal(again.streams[0].url,stream.url);assert.equal(starts,1);
});


test('0.6.7 film and TV scan selects only matching İzlelan modules; live TV entry is preserved',()=>{
 const {activeProviders}=require('./resolver');const registry=require('./registry.json');
 for(const [type,n] of [['movie',47],['tv',45]]){
  const active=activeProviders(registry,type);assert.equal(active.length,n);
  assert(active.every(p=>p.source==='izlelan'&&p.types.includes(type)));
 }
 assert.deepEqual(activeProviders(registry,'channel').map(p=>p.id),['anthology_tv']);
 assert.equal(registry.length,60);
});


test('Hard deadline does not wait for a missing late provider',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;
 c.TY_HARD_DEADLINE=true;c.TY_FAST_SCAN_MS=20;c.TY_FAST_TOTAL_MS=50;c.TY_SCAN_MS=20;
 c.TY_LIST=[{id:'slow',types:['movie'],source:'izlelan'}];c.tyRun=async()=>new Promise(()=>{});
 const start=Date.now();const rows=await c.tyAll(['99','movie']);assert.equal(rows.length,0);assert.equal(c.TY_STATS.phase,'deadline-empty');assert(Date.now()-start<500);
});
test('Hard deadline uses verified tracks while incomplete picture, audio, and subtitle checks remain pending',async()=>{
 const root='https://fixture.example/',vod='#EXTM3U\n#EXTINF:4,\nsynthetic.ts\n#EXT-X-ENDLIST';
 const master=['#EXTM3U','#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="en",NAME="Original",URI="en.m3u8"','#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="tr",NAME="Turkish",URI="tr.m3u8"','#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="fr",NAME="French",URI="slow-fr.m3u8"','#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="tr",NAME="Turkish",URI="s.m3u8"','#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="tr",NAME="Slow",URI="slow-s.m3u8"',... [720,1080,2160].flatMap(h=>[`#EXT-X-STREAM-INF:BANDWIDTH=${h*1000},RESOLUTION=${Math.round(h*16/9)}x${h},AUDIO="a",SUBTITLES="s"`,h+'.m3u8'])].join('\n');
 let saved;
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){saved=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
  if(url.includes('slow-')||url.endsWith('/2160.m3u8'))return new Promise(()=>{});
  return {ok:true,text:async()=>url.endsWith('/master.m3u8')?master:vod};
 });
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.TY_HARD_DEADLINE=true;c.TY_ORIGINAL_LANG='en';c.TY_VERIFY_CHILD=true;
 const start=Date.now();const rows=await c.tyMerge([{url:root+'master.m3u8'}],start+1250);
 assert.equal(rows.length,1);assert(saved);assert.deepEqual(saved.videos.map(v=>c.tyResolution(v)).sort((a,b)=>a-b),[720,1080]);assert.deepEqual(saved.audio.map(x=>x.lang).sort(),['en','tr']);assert.equal(saved.subtitles.length,1);assert(Date.now()-start<1500);
});
test('API 7 single HTTP response never reports a pending job after nine seconds',async t=>{
 const {createLookup}=require('./resolver');const lookup=createLookup(async()=>new Promise(()=>{}));
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const start=Date.now();const response=await fetch('http://127.0.0.1:'+srv.address().port+'/api/7/movie/99.json');const result=await response.json();
 assert.equal(response.status,200);assert.deepEqual(result,{streams:[]});assert(Date.now()-start<10000);
});
test('API 7 Nuvio wrapper makes one request and does not poll a slow provider job',async()=>{
 let calls=0;const c=vm.createContext({module:{exports:{}},fetch:async()=>{calls++;return {status:200,json:async()=>({streams:[{url:'https://fixture.example/main.m3u8'}]})}}});
 vm.runInContext(code,c);const result=await c.module.exports.getStreams('99','movie');assert.equal(result.length,1);assert.equal(calls,1);
});


test('Warm worker pool precompiles once and reuses same worker for separate local invalid-id jobs without network',async t=>{
 const {warmPool,shutdownWorkers,workerStatus,createLookup}=require('./resolver');t.after(shutdownWorkers);
 const first=await warmPool();assert.equal(first.ready,true);const pid=first.proc.pid;
 assert.equal(workerStatus().idle,1);
 const lookup=createLookup();
 const a=await lookup(['invalid','movie',null,null]);assert.equal(a.stream,null);
 const b=await lookup(['invalid2','movie',null,null]);assert.equal(b.stream,null);
 const again=await warmPool();assert.equal(again.proc.pid,pid);assert.equal(again.jobs,2);assert.equal(workerStatus().idle,1);
});
test('8 initial and 4 optional lanes bound the number of stalled provider searches',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;c.TY_HARD_DEADLINE=true;c.TY_PROVIDER_LANES=8;c.TY_PROVIDER_EXTRA=4;c.TY_PROVIDER_EXPAND_MS=25;c.TY_FAST_SCAN_MS=80;c.TY_FAST_TOTAL_MS=100;c.TY_SCAN_MS=80;
 c.TY_LIST=Array.from({length:47},(_,i)=>({id:'p'+i,types:['movie'],source:'izlelan'}));
 const attempts=[];c.tyRun=async p=>{attempts.push(p.id);return new Promise(()=>{})};
 const result=await c.tyAll(['99','movie']);assert.equal(result.length,0);assert.equal(attempts.length,12);assert.equal(c.TY_STATS.attempted,12);assert.equal(c.TY_STATS.maxConcurrent,12);assert.equal(c.TY_STATS.notStarted,35);
});
test('Bounded lanes continue into other providers when initial providers finish empty',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;c.TY_HARD_DEADLINE=true;c.TY_PROVIDER_LANES=8;c.TY_PROVIDER_EXTRA=4;c.TY_PROVIDER_EXPAND_MS=25;c.TY_FAST_SCAN_MS=100;c.TY_FAST_TOTAL_MS=200;c.TY_SCAN_MS=100;
 c.TY_LIST=Array.from({length:20},(_,i)=>({id:'p'+i,types:['movie'],source:'izlelan'}));
 const attempts=[];c.tyRun=async p=>{attempts.push(p.id);return p.id==='p19'?[{url:'https://fixture.example/movie.m3u8'}]:[]};
 c.tyMerge=async rows=>rows.slice(0,1);
 const result=await c.tyAll(['99','movie']);assert.equal(result.length,1);assert.equal(attempts.length,20);assert(c.TY_STATS.maxConcurrent<=12);assert.equal(c.TY_STATS.notStarted,0);
});

test('Adaptive profile finishes early only after verified 3 qualities, two languages and distinct Turkish subtitles',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;
 Object.assign(c,{TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_PROVIDER_LANES:3,TY_PROVIDER_EXTRA:1,TY_PROVIDER_EXPAND_MS:15,TY_FAST_SCAN_MS:500,TY_FAST_TOTAL_MS:900,TY_SCAN_MS:500,TY_CHECKPOINT_START_MS:35,TY_CHECKPOINT_STEP_MS:20,TY_ORIGINAL_LANG:'en'});
 c.TY_LIST=[{id:'good',source:'izlelan',types:['movie']},...Array.from({length:5},(_,i)=>({id:'slow'+i,source:'izlelan',types:['movie']}))];
 const stream={url:'https://fixture.example/good.m3u8',subtitles:Array.from({length:4},(_,i)=>({url:'https://fixture.example/'+i+'.vtt',lang:'tr'}))};
 c.tyRun=async p=>p.id==='good'?[stream]:new Promise(()=>{});
 c.TY_PROGRESS=()=>{vm.runInContext("TY_PROBE_OK.set('verified',{video:[],audio:[],subtitles:[]})",c)};
 let captured;c.TY_SAVE_CHECKPOINT=(r,p)=>{captured=p};
 c.tyMerge=async rows=>{
    assert(c.TY_CHECKPOINT); c.TY_MIX_STATS={qualities:[720,1080,2160],languages:['en','tr'],subtitles:0};
    c.TY_SELECTED_PAYLOAD={videos:[720,1080,2160].map(h=>({res:'1280x'+h})),audio:[{lang:'en'},{lang:'tr'}],subtitles:[]};
    return [stream];
 };
 const started=Date.now(),r=await c.tyAll(['99','movie']);assert.equal(r.length,1);assert.equal(c.TY_STATS.phase,'early-complete');assert(captured.allQualitiesBilingual);assert.equal(captured.subtitleCount,4);assert(Date.now()-started<450);
});
test('Adaptive mode does not stop for incomplete subtitle/quality coverage; later compatible source is collected',async()=>{
 const c=iso();c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;
 Object.assign(c,{TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_PROVIDER_LANES:2,TY_PROVIDER_EXTRA:1,TY_PROVIDER_EXPAND_MS:10,TY_FAST_SCAN_MS:300,TY_FAST_TOTAL_MS:900,TY_SCAN_MS:300,TY_CHECKPOINT_START_MS:20,TY_CHECKPOINT_STEP_MS:20,TY_ORIGINAL_LANG:'en'});
 c.TY_LIST=['first','later','slow'].map(id=>({id,source:'izlelan',types:['movie']}));
 c.tyRun=async p=>{if(p.id==='slow')return new Promise(()=>{});if(p.id==='later')await new Promise(r=>setTimeout(r,75));return [{url:'https://fixture.example/'+p.id+'.m3u8'}]};
 c.TY_PROGRESS=()=>vm.runInContext("TY_PROBE_OK.set('verified',{video:[],audio:[],subtitles:[]})",c);
 c.tyMerge=async rows=>{
   const full=rows.length===2;
   c.TY_MIX_STATS={qualities:full?[720,1080,2160]:[720],languages:full?['en','tr']:['en'],subtitles:0};
   c.TY_SELECTED_PAYLOAD={videos:[{}],audio:full?[{lang:'en'},{lang:'tr'}]:[{lang:'en'}],subtitles:[]};
   return [{url:rows.at(-1).url,subtitles:Array.from({length:full?4:1},(_,i)=>({url:'https://fixture.example/'+i+'.vtt'}))}];
 };
 const r=await c.tyAll(['99','movie']);assert.equal(r[0].url,'https://fixture.example/later.m3u8');assert.equal(c.TY_STATS.matched,2);assert.equal(c.TY_STATS.phase,'early-complete');
});
test('Checkpoint HLS merge uses only already confirmed tracks and makes no external network calls',async()=>{
 const c=iso(async(url,opt)=>{assert(url.endsWith('/v1/mix'));return {ok:true,json:async()=>({key:'c'.repeat(48)})}});
 c.TY_HARD_DEADLINE=true;c.TY_VERIFY_CHILD=true;c.TY_CHECKPOINT=true;c.TY_ORIGINAL_LANG='en';
 const source={url:'https://fixture.example/master.m3u8',language:'en'};
 const g={s:source,video:[{url:'https://fixture.example/v.m3u8',res:'1280x720',bw:500000,timeline:[4],group:'a'}],audio:[{url:'https://fixture.example/a.m3u8',lang:'en',group:'a',timeline:[4]}],subtitles:[],captions:[],master:true};
 c.TY_PROBE_OK= new Map([[source.url+'|'+c.tyHeaderKey(source),g]]);
 const out=await c.tyMerge([source],Date.now()+500);
 assert.equal(out.length,1);assert(out[0].url.includes('/v1/play/'));
});
test('Adaptive early release builds the actual synthetic verified HLS master with all requested features',async()=>{
 const base='https://fixture.example/', playlist='#EXTM3U\n#EXTINF:4,\nfixture.ts\n#EXT-X-ENDLIST';
 const master=['#EXTM3U','#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Original",LANGUAGE="en",URI="en.m3u8"','#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Dub",LANGUAGE="tr",URI="tr.m3u8"',...[720,1080,2160].flatMap(h=>['#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION='+Math.round(h*16/9)+'x'+h+',AUDIO="audio"',h+'.m3u8'])].join('\n');
 let output;
 const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix')){output=JSON.parse(opt.body);compose(output);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
   return {ok:true,text:async()=>url===base+'master.m3u8'?master:playlist};
 });
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;
 Object.assign(c,{TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_VERIFY_CHILD:true,TY_PROVIDER_LANES:2,TY_PROVIDER_EXTRA:1,TY_PROVIDER_EXPAND_MS:10,TY_FAST_SCAN_MS:500,TY_FAST_TOTAL_MS:1000,TY_SCAN_MS:500,TY_CHECKPOINT_START_MS:70,TY_CHECKPOINT_STEP_MS:35,TY_ORIGINAL_LANG:'en'});
 c.TY_LIST=[{id:'good',source:'izlelan',types:['movie']},{id:'slow',source:'izlelan',types:['movie']}];
 c.tyRun=async p=>p.id==='good'?[{url:base+'master.m3u8',subtitles:Array.from({length:4},(_,i)=>({url:base+i+'.vtt',lang:'tr'}))}]:new Promise(()=>{});
 c.TY_PROGRESS=rows=>rows.forEach(r=>c.tyProbeHls(r));
 let profile;c.TY_SAVE_CHECKPOINT=(r,p)=>{profile=p};
 const rows=await c.tyAll(['99','movie']);
 assert.equal(c.TY_STATS.phase,'early-complete');assert.equal(rows.length,1);assert.equal(rows[0].subtitles.length,4);
 assert.equal(output.videos.length,3);assert.deepEqual(output.audio.map(a=>a.lang).sort(),['en','tr']);assert(profile.allQualitiesBilingual);
});
test('A served checkpoint stays pinned for refresh/cache even if a different result finishes later',async()=>{
 const {createLookup}=require('./resolver');
 const saved={stream:{url:'https://fixture.example/verified.m3u8'},mix:null,stats:{phase:'verified-checkpoint'}};
 const final={stream:{url:'https://fixture.example/other.m3u8'},mix:null};
 const lookup=createLookup(async(args,progress)=>{progress(null,null,null,saved);await new Promise(r=>setTimeout(r,60));return final});
 const args=['99','movie',null,null],job=lookup.begin(args);
 assert.equal(job.checkpoint,saved);job.pinCheckpoint();
 assert.equal(await job.final,saved);assert.equal(lookup.begin(args).value,saved);
});

test('0.6.9 distinguishes raw, rejected and accepted provider results without title matching',()=>{
 const c=iso();const info={};const p={id:'fixture',source:'izlelan'};
 const rows=c.tyNormalizeCandidates([
  {url:'https://fixture.example/wrong.m3u8',tmdbId:100},
  {url:'https://fixture.example/wrong-episode.m3u8',season:2,episode:1},
  {url:'https://fixture.example/movie.m3u8',mediaType:'movie'},
  {url:'https://fixture.example/denied.m3u8',drm:true},
  {url:'file:///no'},
  {url:'https://fixture.example/verified.m3u8',tmdbId:99,season:1,episode:1},
  {url:'https://fixture.example/plain.m3u8'}
 ],p,['99','tv',1,1],info);
 assert.equal(info.raw,7);assert.equal(rows.length,2);
 assert.equal(info.rejected.IDENTITY_MISMATCH,3);assert.equal(info.rejected.ACCESS_DENIED,1);
 assert.equal(info.rejected.FORMAT_UNSUPPORTED,1);assert.equal(info.explicitId,1);assert.equal(info.contractOnly,1);
 assert.equal(c.tyProviderStatus({outcome:'empty',network:{denied:1}}),'ACCESS_DENIED');
 assert.equal(c.tyProviderStatus({outcome:'empty',network:{ok:1}}),'NO_RESULT');
 assert.equal(c.tyProviderStatus({outcome:'empty',raw:2,rejected:{IDENTITY_MISMATCH:2}}),'IDENTITY_MISMATCH');
 assert.equal(c.tyProviderStatus({outcome:'error',network:{failed:1}}),'NETWORK_ERROR');
 assert.equal(c.tySameCut({editionId:'theater'},{editionId:'extended'}),false);
});
test('0.8.0 eligible İzlelan anime source ordering for movies and episodes',()=>{
 const c=iso();
 for(const type of ['movie','tv']){
   const order=c.tyPrioritizeAnime(c.tyOrder(type));
   assert.equal(JSON.stringify(order.slice(0,5).map(x=>x.id)),JSON.stringify(['law','kaido','bogard','loki','perona']));
   assert.equal(order.length,type==='movie'?47:45);
 }
});
test('0.6.9 first request pending, then poll both clients join one job and preserve result',async t=>{
 const {createLookup}=require('./resolver');
 let starts=0,finish;
 const stream={url:'https://fixture.example/one.m3u8',name:'Tek Yayın'};
 const lookup=createLookup(async()=>{starts++;return new Promise(r=>{finish=()=>r({stream,stats:{phase:'synthetic'}})})});
 const srv=http.createServer((req,res)=>handler(req,res,lookup));
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const base='http://127.0.0.1:'+srv.address().port+'/api/9/';
 const start=Date.now();
 const a=await(await fetch(base+'movie/99.json')).json();
 assert.equal(a.pending,true);assert.match(a.ticket,/^[0-9a-f]{48}$/);
 assert(Date.now()-start<6500);
 const b=await(await fetch(base+'movie/99.json')).json();assert.equal(b.ticket,a.ticket);
 finish();
 const result=await(await fetch(base+'poll/'+a.ticket+'.json')).json();
 assert.equal(result.streams[0].url,stream.url);assert.equal(starts,1);
 const again=await(await fetch(base+'movie/99.json')).json();assert.equal(again.streams[0].url,stream.url);assert.equal(starts,1);
});
test('0.6.9 wrapper sends anime hint, handles pending within one getStreams',async()=>{
 let urls=[];const ticket='f'.repeat(48);
 const c=vm.createContext({module:{exports:{}},fetch:async url=>{
   urls.push(url);return {status:200,json:async()=>urls.length===1?{ticket,pending:true}:{streams:[{url:'https://fixture.example/one.m3u8'}]}};
 }});
 vm.runInContext(code,c);c.TY_API='https://tek.test/api/9/';
 const result=await c.module.exports.getStreams({tmdbId:'99',type:'anime',season:2,episode:1});
 assert.equal(result.length,1);assert.match(urls[0],/api\/9\/tv\/99\/2\/1\.json\?anime=1$/);assert.match(urls[1],/api\/9\/poll\//);
});

test('0.7.4 and previous versioned manifests preserve their versioned one-request clients',async t=>{
 const {createLookup}=require('./resolver');
 let starts=0,requests=0,seen=[];
 const original={url:'https://fixture.example/verified.m3u8',name:'Tek Yayın'};
 const lookup=createLookup(async args=>{
   starts++;seen.push(args);await new Promise(r=>setTimeout(r,70));
   return {stream:original,stats:{phase:'synthetic'},mix:{videos:[{url:'https://fixture.example/video.m3u8',res:'1280x720'}],audio:[]}};
 });
 const srv=http.createServer((req,res)=>handler(req,res,lookup));
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const base='http://127.0.0.1:'+srv.address().port;
 const ctx=vm.createContext({module:{exports:{}},fetch:async(...a)=>{requests++;return fetch(...a)}});
 vm.runInContext(code,ctx);ctx.TY_API=base+'/api/10/';
 const result=await ctx.module.exports.getStreams({tmdbId:'99',type:'anime',season:2,episode:1});
 assert.equal(requests,1);assert.equal(starts,1);assert.equal(result.length,1);
 assert.deepEqual(seen[0],['99','tv',2,1,true]);
 const plain=await(await fetch(base+'/api/10/tv/99/2/1.json?anime=1')).json();
 assert.deepEqual(Object.keys(plain),['streams']);assert.equal(plain.streams[0].url,result[0].url);
 const diag=await(await fetch(base+'/api/10/tv/99/2/1.json?anime=1&diagnostics=1')).json();
 assert.equal(diag.scan.phase,'synthetic');assert.equal(starts,1);
 const legacy=await(await fetch(base+'/v70/manifest.json')).json();
 assert.equal(legacy.version,'0.7.0');assert.equal(await(await fetch(base+'/v70/'+legacy.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v70.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
 const prior=await(await fetch(base+'/v71/manifest.json')).json();
 assert.equal(prior.version,'0.7.1');assert.equal(prior.scrapers[0].filename,'providers/tekyayin-071.js');assert.equal(await(await fetch(base+'/v71/'+prior.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v71.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
 const prior72=await(await fetch(base+'/v72/manifest.json')).json();
 assert.equal(prior72.version,'0.7.2');assert.equal(prior72.scrapers[0].filename,'providers/tekyayin-072.js');assert.equal(await(await fetch(base+'/v72/'+prior72.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v72.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
 const prior73=await(await fetch(base+'/v73/manifest.json')).json();
 assert.equal(prior73.version,'0.7.3');assert.equal(prior73.scrapers[0].filename,'providers/tekyayin-073.js');assert.equal(await(await fetch(base+'/v73/'+prior73.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v73.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
 const current=await(await fetch(base+'/v74/manifest.json')).json();
 assert.equal(current.version,'0.7.4');assert.equal(current.scrapers[0].filename,'providers/tekyayin-074.js');assert.equal(await(await fetch(base+'/v74/'+current.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v74.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
 const next=await(await fetch(base+'/v75/manifest.json')).json();assert.equal(next.version,'0.7.5');assert.equal(next.scrapers[0].filename,'providers/tekyayin-075.js');assert.equal(await(await fetch(base+'/v75/'+next.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v75.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
 const latest=await(await fetch(base+'/v76/manifest.json')).json();assert.equal(latest.version,'0.7.6');assert.equal(latest.scrapers[0].filename,'providers/tekyayin-076.js');assert.equal(await(await fetch(base+'/v76/'+latest.scrapers[0].filename)).text(),require('node:fs').readFileSync('client-v76.js','utf8').replace('__ORIGIN__',process.env.RENDER_EXTERNAL_URL));
});
test('0.7.0 two simultaneous direct searches share a job and the same immutable playlist',async t=>{
 const {createLookup}=require('./resolver');let starts=0;
 const lookup=createLookup(async()=>{starts++;await new Promise(r=>setTimeout(r,70));return {stream:{url:'https://fixture.example/a.m3u8'},mix:{videos:[{url:'https://fixture.example/v.m3u8'}],audio:[]}}});
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const url='http://127.0.0.1:'+srv.address().port+'/api/10/movie/99.json';
 const result=await Promise.all([fetch(url).then(r=>r.json()),fetch(url).then(r=>r.json())]);
 assert.equal(starts,1);assert.equal(result[0].streams[0].url,result[1].streams[0].url);
});
test('0.7.0 selects verified bilingual group without waiting for an unrelated hanging source',async()=>{
 let payload,network=0;
 const c=iso(async(url,opt)=>{
   if(!url.endsWith('/v1/mix')){network++;throw Error('Unexpected optional network')}
   payload=JSON.parse(opt.body);compose(payload);return {ok:true,json:async()=>({key:'c'.repeat(48)})};
 });
 Object.assign(c,{TY_HARD_DEADLINE:true,TY_VERIFY_CHILD:true,TY_READY_ONLY:true,TY_ORIGINAL_LANG:'en'});
 const stereo={url:'https://fixture.example/stereo.m3u8',_provider:'izlelan/stereo',language:'en'};
 const dual={url:'https://fixture.example/dual.m3u8',_provider:'izlelan/dual'};
 const claimed={url:'https://fixture.example/claimed.m3u8',_provider:'izlelan/claimed',audioLanguage:'tr'};
 const late={url:'https://fixture.example/late.m3u8',_provider:'izlelan/late'};
 const group=(s,q,a)=>({s,video:[{url:s.url+'/v.m3u8',res:q,bw:2000000,group:'a',timeline:[4]}],
   audio:a.map(lang=>({url:s.url+'/'+lang+'.m3u8',lang,group:'a',timeline:[4]})),subtitles:[],captions:[],master:true});
 c.TY_PROBE_OK=new Map([group(stereo,'3840x2160',['en']),group(dual,'1920x1080',['en','tr']),group(claimed,'1280x720',['en'])].map(g=>[g.s.url+'|'+c.tyHeaderKey(g.s),g]));
 const r=await c.tyMerge([stereo,dual,claimed,late],Date.now()+500);
 assert.equal(r.length,1);assert.equal(network,0);
 assert.deepEqual(payload.audio.map(a=>a.lang).sort(),['en','tr']);
 const inventory=JSON.parse(JSON.stringify(c.TY_INVENTORY));
 assert.deepEqual(inventory.find(x=>x.provider==='izlelan/claimed').audio,['en']);
 assert(inventory.find(x=>x.provider==='izlelan/claimed').declaredAudio.includes('tr'));
 assert(c.TY_MIX_STATS.languages.includes('tr'));
});
test('0.7.0 inventory ignores an audio group not attached to a verified video',()=>{
 const c=iso();
 const group={video:[{group:'original'}],audio:[{group:'original',lang:'en',url:'https://fixture.example/en.m3u8'},{group:'unused',lang:'tr',url:'https://fixture.example/tr.m3u8'}]};
 assert.deepEqual([...c.tyAttachedAudio(group)].map(a=>a.lang),['en']);
});


test('0.7.5 signed playback preflight rejects a real 403 media segment before returning a stream',async()=>{
 const manifest='#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nsegment-v1.ts\n#EXT-X-ENDLIST';
 const probes=[];
 const c=iso(async(url,opts)=>{
  if(opts?.tyMediaProbe){probes.push({url,method:opts.method});return {ok:false,status:403}}
  return {ok:true,status:200,url,text:async()=>manifest};
 });
 c.TY_VERIFY_SEGMENTS=true;c.TY_VERIFY_CHILD=true;
 const source={url:'https://media.example/index-v1.m3u8?t=fixture&s=1798720885&e=43200',isHls:true};
 assert.equal(await c.tyProbeHls(source),null);
 assert.equal(probes.length,1);
 assert.equal(probes[0].method,'GET');
 assert.equal(probes[0].url,'https://media.example/segment-v1.ts');
});
test('0.7.5 signed playback preflight permits accessible first media segment and leaves unsigned HLS unaffected',async()=>{
 const manifest='#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nsegment-v1.ts\n#EXT-X-ENDLIST';
 let checks=0;
 const c=iso(async(url,opts)=>{
  if(opts?.tyMediaProbe){checks++;return {ok:true,status:206}}
  return {ok:true,status:200,url,text:async()=>manifest};
 });
 c.TY_VERIFY_SEGMENTS=true;c.TY_VERIFY_CHILD=true;
 const signed={url:'https://media.example/ok.m3u8?sig=valid'};
 const unsigned={url:'https://media.example/plain.m3u8'};
 assert((await c.tyProbeHls(signed))?.video?.length===1);
 assert((await c.tyProbeHls(unsigned))?.video?.length===1);
 assert.equal(checks,1);
});
test('0.7.5 signed URL cache is short, and s+e duration expiry is respected',()=>{
 const {cacheTTL}=require('./resolver'),now=1798720885000;
 assert.equal(cacheTTL({stream:{url:'https://media.example/stream.m3u8?t=a&s=1798720885&e=43200'}},now),45000);
 assert.equal(cacheTTL({stream:{url:'https://media.example/stream.m3u8?sig=abc'}},now),45000);
 assert.equal(cacheTTL({stream:{url:'https://media.example/stream.m3u8?t=a&s=1798700000&e=500'}},now),0);
});
test('0.7.5 and immutable 0.7.4 manifest/client routes remain distinct',async t=>{
 const srv=http.createServer((req,res)=>handler(req,res,async()=>({stream:null,mix:null})));
 await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));t.after(()=>srv.close());
 const u='http://127.0.0.1:'+srv.address().port;
 const old=await (await fetch(u+'/v74/manifest.json')).json();
 const current=await (await fetch(u+'/v75/manifest.json')).json();
 assert.equal(old.version,'0.7.4');assert.equal(current.version,'0.7.5');
 assert.equal(old.scrapers[0].filename,'providers/tekyayin-074.js');
 assert.equal(current.scrapers[0].filename,'providers/tekyayin-075.js');
 const oldCode=await (await fetch(u+'/v74/providers/tekyayin-074.js')).text();
 const newCode=await (await fetch(u+'/v75/providers/tekyayin-075.js')).text();
 assert(oldCode.includes('Tek Yayın 0.7.4'));
 assert(newCode.includes('Tek Yayın 0.7.5'));
});

test('0.7.6 versioned clients and default manifest',async t=>{
 const srv=http.createServer((req,res)=>handler(req,res,async()=>({stream:null,mix:null})));
 await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));t.after(()=>srv.close());
 const u='http://127.0.0.1:'+srv.address().port;
 for(const route of ['/manifest.json','/v87/manifest.json']){const m=await(await fetch(u+route)).json();assert.equal(m.version,'0.8.7');assert.equal(m.scrapers[0].filename,'providers/tekyayin-087.js');}
 const v86=await(await fetch(u+'/v86/manifest.json')).json();assert.equal(v86.version,'0.8.6');assert((await(await fetch(u+'/v87/providers/tekyayin-087.js')).text()).includes('Tek Yayın 0.8.7'));
 const v85=await(await fetch(u+'/v85/manifest.json')).json();assert.equal(v85.version,'0.8.5');assert((await(await fetch(u+'/v86/providers/tekyayin-086.js')).text()).includes('Tek Yayın 0.8.6'));
 const v84=await(await fetch(u+'/v84/manifest.json')).json();assert.equal(v84.version,'0.8.4');assert((await(await fetch(u+'/v85/providers/tekyayin-085.js')).text()).includes('Tek Yayın 0.8.5'));
 const v83=await(await fetch(u+'/v83/manifest.json')).json();assert.equal(v83.version,'0.8.3');assert((await(await fetch(u+'/v84/providers/tekyayin-084.js')).text()).includes('Tek Yayın 0.8.4'));
 const v82=await(await fetch(u+'/v82/manifest.json')).json();assert.equal(v82.version,'0.8.2');assert((await(await fetch(u+'/v83/providers/tekyayin-083.js')).text()).includes('Tek Yayın 0.8.3'));
 const v81=await(await fetch(u+'/v81/manifest.json')).json();assert.equal(v81.version,'0.8.1');assert((await(await fetch(u+'/v82/providers/tekyayin-082.js')).text()).includes('Tek Yayın 0.8.2'));
 const v80=await(await fetch(u+'/v80/manifest.json')).json();assert.equal(v80.version,'0.8.0');assert((await(await fetch(u+'/v81/providers/tekyayin-081.js')).text()).includes('Tek Yayın 0.8.1'));
 const v79=await(await fetch(u+'/v79/manifest.json')).json();assert.equal(v79.version,'0.7.9');assert((await(await fetch(u+'/v80/providers/tekyayin-080.js')).text()).includes('Tek Yayın 0.8.0'));
 const v78=await(await fetch(u+'/v78/manifest.json')).json();assert.equal(v78.version,'0.7.8');assert((await(await fetch(u+'/v78/providers/tekyayin-078.js')).text()).includes('Tek Yayın 0.7.8'));
 assert((await(await fetch(u+'/v79/providers/tekyayin-079.js')).text()).includes('Tek Yayın 0.7.9'));
 const v77=await(await fetch(u+'/v77/manifest.json')).json();assert.equal(v77.version,'0.7.7');assert((await(await fetch(u+'/v77/providers/tekyayin-077.js')).text()).includes('Tek Yayın 0.7.7'));
 assert((await(await fetch(u+'/v75/providers/tekyayin-075.js')).text()).includes('Tek Yayın 0.7.5'));
 assert((await(await fetch(u+'/v76/providers/tekyayin-076.js')).text()).includes('Tek Yayın 0.7.6'));
});


test('0.7.7 anime ranks verified original audio above unknown muxed audio without affecting ordinary film ranking',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='ja';const src={url:'https://fixture.example/a.m3u8'};
 const known={s:src,video:[{res:'1920x1080'}],audioTracks:[{lang:'ja'}]};
 const unknown={s:src,video:[{res:'1920x1080'},{res:'3840x2160'}],audioTracks:[]};
 c.TY_ANIME=false;assert(c.tyCompareProfiles(unknown,known)<0);
 c.TY_ANIME=true;assert(c.tyCompareProfiles(known,unknown)<0);
 const bilingual={...known,audioTracks:[{lang:'ja'},{lang:'tr'}]};
 assert(c.tyCompareProfiles(bilingual,known)<0);
});
test('0.7.7 anime verified same-source HLS subtitle becomes a native rendition only on aligned variants',async()=>{
 const calls=[];const c=iso(async(url,options)=>{calls.push([url,options]);return {ok:true,text:async()=> '#EXTM3U\n#EXTINF:4,\nsub.vtt\n#EXTINF:4,\nsub2.vtt\n#EXT-X-ENDLIST'}});
 c.TY_ANIME=true;c.TY_ORIGINAL_LANG='ja';
 const s={url:'https://fixture.example/a.m3u8',_provider:'fixture/a',audioLanguage:'ja',subtitles:[
  {url:'https://fixture.example/tr.m3u8',lang:'tr'},{url:'https://fixture.example/raw.vtt',lang:'tr'},
  {url:'https://fixture.example/en.m3u8',lang:'en'},{url:'https://fixture.example/headers.m3u8',lang:'tr',headers:{Referer:'https://fixture.example/'}}]};
 c.tyAnimeProbeSubtitles(s);await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls.map(x=>x[0]),['https://fixture.example/tr.m3u8']);
 const g={s,master:true,video:[{url:'https://fixture.example/v1.m3u8',res:'1280x720',timeline:[4,8]},{url:'https://fixture.example/v2.m3u8',res:'1920x1080',timeline:[4,9]}],audio:[],subtitles:[],captions:[]};
 const view=c.tyAnimeSubtitleView(g),profile=c.tyNativeProfile(view);
 assert.equal(profile.subtitles.length,1);assert(profile.videos[0].sg);assert.equal(profile.videos.length,1);
 assert.match(compose(JSON.parse(JSON.stringify(profile))),/TYPE=SUBTITLES/);
 c.TY_ANIME=false;assert.equal(c.tyAnimeSubtitleView(g),g);
});
test('0.7.7 denied or encrypted subtitle manifest is never attached',async()=>{
 const c=iso(async url=>url.includes('deny')?{ok:false,status:403}:{ok:true,text:async()=> '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:4,\na.vtt\n#EXT-X-ENDLIST'});
 c.TY_ANIME=true;const s={url:'https://fixture.example/a.m3u8',subtitles:[{url:'https://fixture.example/deny.m3u8',lang:'tr'},{url:'https://fixture.example/key.m3u8',lang:'tr'}]};
 c.tyAnimeProbeSubtitles(s);await new Promise(resolve=>setImmediate(resolve));
 const g={s,video:[{url:'https://fixture.example/v.m3u8',timeline:[4]}],audio:[],subtitles:[],captions:[]};
 assert.equal(c.tyAnimeSubtitleView(g),g);
});
test('0.7.7 component audit records providers only, not media URLs',()=>{
 const c=iso();const s={url:'https://fixture.example/master.m3u8',_provider:'fixture/video',subtitles:[{url:'https://fixture.example/tr.vtt',lang:'tr'}]};
 c.TY_VERIFIED_GROUPS=[{s,video:[{url:'https://fixture.example/v.m3u8'}],audio:[{url:'https://fixture.example/ja.m3u8'}],subtitles:[]}];
 const parts=c.tySelectedParts(s,{videos:[{url:'https://fixture.example/v.m3u8',res:'1920x1080'}],audio:[{url:'https://fixture.example/ja.m3u8',lang:'ja'}],subtitles:[]},[s],c.tySubtitles(s));
 assert.deepEqual(JSON.parse(JSON.stringify(parts)),{video:[{quality:1080,providers:['fixture/video']}],audio:[{language:'ja',providers:['fixture/video']}],embeddedSubtitles:[],externalSubtitles:[{providers:['fixture/video']}]});
 assert(!JSON.stringify(parts).includes('https://'));
});

test('0.7.7 anime hybrid can combine separable video groups with explicit same edition and aligned tracks',()=>{
 const c=iso();c.TY_ANIME=true;c.TY_ORIGINAL_LANG='ja';
 const make=(id,quality)=>({s:{url:'https://fixture.example/'+id+'/master.m3u8',_provider:'fixture/'+id,editionId:'same-cut'},master:true,video:[{url:'https://fixture.example/'+id+'/v.m3u8',res:quality,group:'a',timeline:[4,8]}],audio:[{url:'https://fixture.example/'+id+'/ja.m3u8',group:'a',lang:'ja',timeline:[4,8]},{url:'https://fixture.example/'+id+'/tr.m3u8',group:'a',lang:'tr',timeline:[4,8]}],subtitles:[],captions:[]});
 const a=make('a','1280x720'),b=make('b','1920x1080'),d=make('c','3840x2160');
 const result=c.tyHybridProfile([a,b,d],new Map());assert(result);assert.equal(result.payload.videos.length,3);assert(result.payload.nativeGroups.audio.every(g=>g.tracks.length===2));
 assert.match(compose(JSON.parse(JSON.stringify(result.payload))),/3840x2160/);
 b.s.editionId='other-cut';d.s.editionId='other-cut';assert.equal(c.tyHybridProfile([a,b],new Map()),null);
 delete a.s.editionId;delete b.s.editionId;assert.equal(c.tyHybridProfile([a,b],new Map()),null);
 c.TY_ANIME=false;assert.equal(c.tyHybridProfile([a,b],new Map()),null);
});

test('0.8.0 all 14 user-ranked anime sources lead their eligible queues',()=>{
 const c=iso();c.TY_ANIME=true;
 const list=c.tyPrioritizeAnime(c.tyOrder('tv'));
 const expected=['law','anthology_asyaanimeleri','kaido','bogard','loki','perona','bonclay','teach','shiki','kalgara','shanks','mihawk','hawkins','ace'];
 const eligible=expected.filter(id=>list.some(p=>p.id===id));assert.deepEqual(Array.from(list.slice(0,eligible.length),p=>p.id),eligible);
 assert.deepEqual(Array.from(c.tyPrioritizeAnime(c.tyOrder('movie')).slice(0,14),p=>p.id),expected);
 assert(!list.some(p=>p.id==='anthology_anizm'||p.id==='anthology_anizium'||p.id==='anthology_animeprax'));
});
test('0.7.8 Japanese originality and accessible subtitles outrank an unsubtitled 4K rendition',()=>{
 const c=iso();c.TY_ANIME=true;c.TY_ORIGINAL_LANG='ja';
 const make=(id,res,lang,sub=0)=>({s:{url:'https://fixture.example/'+id+'.m3u8'},video:[{res}],audioTracks:[{lang}],subtitles:sub});
 const target=make('target','1280x720','ja',1),high=make('high','3840x2160','ja'),wrong=make('wrong','3840x2160','en',5);
 assert(c.tyCompareProfiles(target,high)<0);assert(c.tyCompareProfiles(target,wrong)<0);
 const burned=make('burned','1920x1080','ja');burned.s.subtitleMode='hardcoded';burned.s.subtitleLanguage='tr';
 assert(c.tyCompareProfiles(burned,high)<0);
 assert(c.tyCompareProfiles(target,burned)<0);
 const label={description:'Ses: 🇯🇵 • Altyazı: 🇹🇷'};
 assert.equal(c.tyAnimeSubtitleDeclaration(label).declared,true);assert.equal(c.tyAnimeSubtitleDeclaration(label).burned,false);
 assert.equal(c.tyAnimeSubtitleDeclaration(burned.s).burned,true);
});
test('0.7.8 direct anime keeps accessible same-source subtitles only, no denied or HTML track',async()=>{
 const calls=[];
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix'))return{ok:true,json:async()=>({key:'a'.repeat(48)})};
  calls.push([url,opt?.method]);
  if(opt?.method==='GET'){assert(!url.endsWith('.mp4'));return new Response('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nTest.',{status:200,headers:{'content-type':'text/vtt'}})}
  assert.equal(opt?.method,'HEAD');
  const type=url.endsWith('.mp4')?'video/mp4':url.includes('html')?'text/html':'text/vtt';
  return {ok:!url.includes('deny'),status:url.includes('deny')?403:200,headers:new Headers({'content-type':type,'content-length':'100'})};
 });
 Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_READY_ONLY:true,TY_HARD_DEADLINE:true});
 const direct={url:'https://fixture.example/target.mp4',audioLanguage:'ja',quality:'720p',_provider:'fixture/target',subtitles:['good.vtt','deny.vtt','html.vtt','raw.m3u8'].map(x=>({url:'https://fixture.example/'+x,lang:'tr'}))};
 const wrong={url:'https://fixture.example/wrong.mp4',audioLanguage:'en',quality:'2160p',subtitles:[{url:'https://fixture.example/wrong.vtt',lang:'tr'}]};
 const burned={url:'https://fixture.example/burned.mp4',audioLanguage:'ja',quality:'1080p',subtitleMode:'hardcoded',subtitleLanguage:'tr'};
 [direct,wrong,burned].forEach(a=>c.tyAnimeStartChecks(a));await new Promise(r=>setImmediate(r));
 const rows=await c.tyMerge([wrong,burned,direct],Date.now()+400);
 assert.equal(rows[0].url,direct.url);assert.deepEqual(Array.from(rows[0].subtitles,a=>a.url),['https://fixture.example/good.vtt']);
 assert.equal(c.TY_SUBTITLE_AUDIT.metadata.ACCESS_DENIED,1);assert.equal(c.TY_SUBTITLE_AUDIT.metadata.FORMAT_UNSUPPORTED,1);
 assert.equal(calls.filter(([u])=>u.includes('deny')).length,1);assert(!calls.some(([u])=>u.endsWith('.m3u8')));
 const {normalize}=require('./resolver');const one=normalize(rows[0]),two=normalize(rows[0]);
 assert.equal(one.subtitles[0].id,two.subtitles[0].id);assert.equal(one.subtitles[0].langCode,'tur');
 const only=await c.tyMerge([wrong,burned],Date.now()+400);
 assert.equal(only[0].url,burned.url);assert.equal(only[0].subtitles.length,0);
 assert.equal(c.TY_SUBTITLE_AUDIT.burnedInDeclared,true);
 assert.equal((await c.tyMerge([wrong],Date.now()+400)).length,0);
});
test('0.7.8 keeps one native subtitle group across qualities and removes unavailable variants',()=>{
 const c=iso();c.TY_ANIME=true;const a={url:'https://fixture.example/turkish.m3u8',lang:'tr',name:'Türkçe'};
 const payload={videos:[{url:'https://fixture.example/v720.m3u8',res:'1280x720',sg:'s1'},{url:'https://fixture.example/v1080.m3u8',res:'1920x1080',sg:'s2'},{url:'https://fixture.example/v2160.m3u8',res:'3840x2160'}],audio:[],subtitles:[a],nativeGroups:{audio:[],subtitles:[{id:'s1',tracks:[a]},{id:'s2',tracks:[a]}]}};
 const result=c.tyAnimeStablePayload(payload);
 assert.equal(result.videos.length,2);assert(result.videos.every(v=>v.sg==='s0'));assert.equal(result.nativeGroups.subtitles.length,1);
});

test('0.7.9 restores Japanese anime with an accessible Turkish subtitle after HEAD 405',async()=>{
 const calls=[];
 const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix'))return {ok:true,json:async()=>({key:'a'.repeat(48)})};
   calls.push([url,opt.method,JSON.stringify(opt.headers)]);
   if(url.endsWith('.mp4'))return new Response(null,{status:200,headers:{'content-type':'video/mp4'}});
   if(opt.method==='HEAD')return new Response(null,{status:405,headers:{allow:'GET'}});
   return new Response('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nSentetik altyazı.\n',{status:200,headers:{'content-type':'text/vtt'}});
 });
 Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_READY_ONLY:true,TY_HARD_DEADLINE:true,setTimeout,clearTimeout});
 const url='https://fixture.example/caption?id=fixture',headers={Referer:'https://fixture.example/'};
 const src={url:'https://fixture.example/movie.mp4',audioLanguage:'ja',quality:'720p',_provider:'fixture/anime',subtitles:[{url,lang:'tr',headers}]};
 const high={url:'https://fixture.example/high.mp4',audioLanguage:'ja',quality:'2160p'};
 [src,high].forEach(x=>c.tyAnimeStartChecks(x));await new Promise(r=>setImmediate(r));
 const rows=await c.tyMerge([high,src],Date.now()+700);
 assert.equal(rows.length,1);assert.equal(rows[0].url,src.url);assert.equal(rows[0].subtitles.length,1);
 const {normalize}=require('./resolver'),result=normalize(rows[0]);
 assert.equal(result.subtitles[0].url,url);assert.equal(result.subtitles[0].lang,'tr');assert.equal(result.subtitles[0].langCode,'tur');assert.equal(result.subtitles[0].format,'vtt');
 assert.equal(c.TY_SUBTITLE_AUDIT.externalSelected,1);assert.equal(c.TY_SUBTITLE_AUDIT.headFallbacks[405],1);assert.equal(c.TY_SUBTITLE_AUDIT.methods.GET,1);
 assert.deepEqual(calls.filter(x=>x[0]===url).map(x=>x.slice(1)),[['HEAD',JSON.stringify(headers)],['GET',JSON.stringify(headers)]]);
 assert(!JSON.stringify(c.TY_SUBTITLE_AUDIT).includes(url));
});
test('0.7.9 respects deny, throttling, and explicitly unavailable GET methods',async()=>{
 for(const status of [401,403,404,429,451,500]){
   const methods=[];const c=iso(async(url,opt)=>{methods.push(opt.method);return new Response(null,{status})});
   const r=await c.tySubtitleHead({url:'https://fixture.example/tr.vtt'});
   assert.deepEqual(methods,['HEAD']);assert.notEqual(r.status,'METADATA_OK');
 }
 const methods=[];const c=iso(async(url,opt)=>{methods.push(opt.method);return new Response(null,{status:405,headers:{allow:'POST'}})});
 assert.equal((await c.tySubtitleHead({url:'https://fixture.example/tr.vtt'})).status,'HTTP_405');assert.deepEqual(methods,['HEAD']);
 const denied=[];const d=iso(async(url,opt)=>{denied.push(opt.method);return new Response(null,{status:opt.method==='HEAD'?405:403})});
 assert.equal((await d.tySubtitleHead({url:'https://fixture.example/tr.vtt'})).status,'ACCESS_DENIED');assert.deepEqual(denied,['HEAD','GET']);
});
test('0.7.9 recognizes supported subtitle prefixes and rejects fake or empty responses',async()=>{
 const cases=[
  ['text/plain','WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTest.','vtt'],
  ['application/octet-stream','1\r\n00:00:00,200 --> 00:00:01,100\r\nTest.','srt'],
  ['text/plain','[Script Info]\nTitle: Demo\n[V4+ Styles]\n[Events]\n','ass'],
  ['text/plain','[Script Info]\n[V4 Styles]\n[Events]\n','ssa'],
  ['text/html','<html>Test</html>',null],
  ['text/vtt','<html>Test</html>',null],
  ['text/plain','{"ok":false}',null],
  ['application/octet-stream','\u0000\u0001binary',null],
  ['text/plain','#EXTM3U\n#EXTINF:4,\na.ts',null],
  ['text/plain','',null],
  ['video/mp4','WEBVTT\n',null]
 ];
 for(const [mime,body,expected] of cases){
   const c=iso(async(url,opt)=>opt.method==='HEAD'?new Response(null,{status:405}):new Response(body,{status:200,headers:{'content-type':mime}}));
   const r=await c.tySubtitleHead({url:'https://fixture.example/subtitle'});
   assert.equal(r.format||null,expected,mime+': '+body.slice(0,25));
   assert.equal(r.status,expected?'METADATA_OK':'FORMAT_UNSUPPORTED');
 }
});
test('0.7.9 subtitle grace waits only within the final lookup budget, never for checkpoint',async()=>{
 const c=iso(async(url,opt)=>{
   if(opt.method==='HEAD')return new Response(null,{status:405});
   await new Promise(r=>setTimeout(r,30));
   return new Response('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nTest.',{status:200,headers:{'content-type':'text/vtt'}});
 });
 Object.assign(c,{TY_ANIME:true,TY_VERIFY_CHILD:true,setTimeout,clearTimeout});
 const s={url:'https://fixture.example/movie.m3u8',subtitles:[{url:'https://fixture.example/tr.vtt',lang:'tr'}]};
 c.tyAnimeStartChecks(s);c.TY_CHECKPOINT=true;await c.tyAnimeSubtitleGrace([s],Date.now()+1000);
 assert.equal(c.tyAnimeExternalReady(s).length,0);
 c.TY_CHECKPOINT=false;await c.tyAnimeSubtitleGrace([s],Date.now()+1000);
 assert.equal(c.tyAnimeExternalReady(s).length,1);
 const slow=iso(async()=>new Promise(()=>{}));Object.assign(slow,{TY_ANIME:true,TY_VERIFY_CHILD:true,setTimeout,clearTimeout});slow.tyAnimeStartChecks(s);
 const start=Date.now();await slow.tyAnimeSubtitleGrace([s],start+250);assert(Date.now()-start<220);
});
test('0.7.9 HLS subtitle segment HEAD 405 is checked once and remains a native rendition',async()=>{
 const calls=[],manifest='#EXTM3U\n#EXTINF:4,\npart.vtt\n#EXT-X-ENDLIST';
 const c=iso(async(url,opt)=>{calls.push([url,opt.method||'GET']);if(url.endsWith('.m3u8'))return new Response(manifest);
   if(opt.method==='HEAD')return new Response(null,{status:405});
   return new Response('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nTest.',{status:200,headers:{'content-type':'text/vtt'}});
 });
 Object.assign(c,{TY_ANIME:true,TY_VERIFY_CHILD:true,TY_ORIGINAL_LANG:'ja'});
 const src={url:'https://fixture.example/a.m3u8',audioLanguage:'ja',subtitles:[{url:'https://fixture.example/tr.m3u8',lang:'tr'}]};
 c.tyAnimeProbeSubtitles(src);await new Promise(r=>setImmediate(r));
 assert(await c.tyAnimeHlsSubtitleOK('https://fixture.example/tr.m3u8',manifest,{}));
 assert.deepEqual(calls.filter(([url])=>url.endsWith('part.vtt')).map(x=>x[1]),['HEAD','GET']);
 const g={s:src,master:true,video:[{url:'https://fixture.example/v720.m3u8',res:'1280x720',timeline:[4]},{url:'https://fixture.example/v1080.m3u8',res:'1920x1080',timeline:[4]}],audio:[],subtitles:[],captions:[]};
 const profile=c.tyNativeProfile(c.tyAnimeSubtitleView(g));
 assert.equal(profile.subtitles.length,1);assert.equal(profile.videos.length,2);
 assert(profile.videos.every(v=>v.sg===profile.videos[0].sg));assert.match(compose(JSON.parse(JSON.stringify(profile))),/TYPE=SUBTITLES/);
});

test('0.7.9 transport enforces 16 KiB subtitle prefix, refuses HTML and media, and uses normal GET',async t=>{
 const https=require('node:https'),dns=require('node:dns').promises,{EventEmitter}=require('node:events'),{Readable}=require('node:stream');
 const {safeFetch}=require('./resolver');
 const requests=[];let response;
 t.mock.method(dns,'lookup',async()=>[{address:'93.184.216.34',family:4}]);
 t.mock.method(https,'request',(url,opt,cb)=>{
   const req=new EventEmitter();
   req.end=()=>{
     requests.push({method:opt.method,headers:opt.headers});
     const type=url.pathname.includes('html')?'text/html':url.pathname.includes('media')?'audio/mpeg':'text/vtt';
     response=Readable.from([Buffer.from('WEBVTT\n'),Buffer.alloc(65536,65)]);
     response.statusCode=200;response.headers={'content-type':type};cb(response);
   };
   return req;
 });
 const r=await safeFetch('https://subtitle-fixture.example/subtitle',{method:'GET',tySubtitleProbe:true,headers:{Referer:'https://fixture.example/'}});
 assert.equal((await r.arrayBuffer()).byteLength,16384);assert(response.destroyed);
 assert.equal(requests[0].method,'GET');assert.equal(requests[0].headers.referer,'https://fixture.example/');
 assert.equal(requests[0].headers.range,undefined);
 const html=await safeFetch('https://subtitle-fixture.example/html',{method:'GET',tySubtitleProbe:true});
 assert.equal(await html.text(),'');assert(response.destroyed);
 await assert.rejects(safeFetch('https://subtitle-fixture.example/media',{method:'GET',tySubtitleProbe:true}),/media body unsupported/);assert(response.destroyed);
 await assert.rejects(safeFetch('https://subtitle-fixture.example/file.mp3',{method:'GET',tySubtitleProbe:true}),/media body unsupported/);
});

test('0.7.9 delivers 720p/1080p Japanese HLS and two same-source Turkish alternatives after HEAD 405',async()=>{
 let payload;const calls=[];
 const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix')){payload=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
   calls.push([url,opt.method]);
   if(opt.method==='HEAD')return new Response(null,{status:405});
   return new Response(url.endsWith('.srt')?'1\n00:00:01,000 --> 00:00:03,000\nTest.':'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nTest.',{status:200,headers:{'content-type':'text/plain'}});
 });
 Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_READY_ONLY:true,TY_HARD_DEADLINE:true,setTimeout,clearTimeout});
 const src={url:'https://fixture.example/master.m3u8',_provider:'fixture/anime',audioLanguage:'ja',subtitles:[
   {url:'https://fixture.example/tr.vtt',lang:'tr'},
   {url:'https://fixture.example/tr.srt',lang:'tr'},
   {url:'https://fixture.example/en.vtt',lang:'en'},
   {url:'https://fixture.example/tr.vtt',lang:'tur'}]};
 const group={s:src,master:true,video:[{url:'https://fixture.example/v720.m3u8',res:'1280x720',timeline:[4,8],group:'a'},{url:'https://fixture.example/v1080.m3u8',res:'1920x1080',timeline:[4,8],group:'a'}],audio:[{url:'https://fixture.example/ja.m3u8',lang:'ja',group:'a',timeline:[4,8]},{url:'https://fixture.example/en.m3u8',lang:'en',group:'a',timeline:[4,8]}],subtitles:[],captions:[]};
 c.TY_PROBE_OK.set(src.url+'|'+c.tyHeaderKey(src),group);
 const rows=await c.tyMerge([src],Date.now()+1100);
 assert.equal(rows.length,1);assert.match(rows[0].url,/v1\/play/);
 assert.equal(payload.videos.length,2);assert.deepEqual(payload.audio.map(a=>a.lang),['ja']);
 assert.equal(rows[0].subtitles.length,2);assert.deepEqual(Array.from(rows[0].subtitles,a=>a.format).sort(),['srt','vtt']);
 assert.equal(c.TY_SUBTITLE_AUDIT.headFallbacks[405],2);assert.equal(c.TY_SUBTITLE_AUDIT.externalSelected,2);
 assert(!calls.some(([url])=>url.endsWith('en.vtt')));
});


test('0.8.0 Law subtitles survive independent picture selection only with verified compatible edition',async()=>{
 const c=iso(async(url,opt)=>{
  if(opt.method==='HEAD')return new Response(null,{status:200,headers:{'content-type':'text/vtt'}});
  return new Response('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nTest.',{headers:{'content-type':'text/vtt'}});
 });
 Object.assign(c,{TY_ANIME:true,TY_VERIFY_CHILD:true,TY_ORIGINAL_LANG:'ja'});
 const law={url:'https://fixture.example/law.m3u8',_provider:'izlelan/law',editionId:'cut-a',audioLanguage:'ja',subtitles:[{url:'https://fixture.example/law.vtt',lang:'tr'}]};
 const kaido={url:'https://fixture.example/kaido.m3u8',_provider:'izlelan/kaido',editionId:'cut-a',audioLanguage:'ja',subtitles:[{url:'https://fixture.example/kaido.vtt',lang:'tr'}]};
 [kaido,law].forEach(x=>c.tyAnimeStartChecks(x));await new Promise(r=>setImmediate(r));
 const group=(s,timeline)=>({s,video:[{timeline}],audio:[],subtitles:[]});
 c.TY_ANIME_ROWS=[kaido,law];c.TY_VERIFIED_GROUPS=[group(kaido,[4,8]),group(law,[4,8])];
 assert.deepEqual(Array.from(c.tyAnimeExternalFor(kaido),x=>x.url),[law.subtitles[0].url,kaido.subtitles[0].url]);
 assert(c.tyAnimeLawReady(kaido));
 c.TY_VERIFIED_GROUPS=[group(kaido,[4,8]),group(law,[3,8])];
 assert.deepEqual(Array.from(c.tyAnimeExternalFor(kaido),x=>x.url),[kaido.subtitles[0].url]);
 assert(!c.tyAnimeLawReady(kaido));
 c.TY_VERIFIED_GROUPS=[group(kaido,[4,8]),group(law,[4,8])];kaido.editionId='cut-b';
 assert(!c.tyAnimeLawReady(kaido));
});
test('0.8.0 external subtitle HEAD success cannot advertise HTML, denial, or an empty VTT',async()=>{
 for(const [status,body,expected] of [[200,'<html>error</html>','FORMAT_UNSUPPORTED'],[200,'WEBVTT\n','FORMAT_UNSUPPORTED'],[403,'','ACCESS_DENIED'],[200,'WEBVTT\n\n00:01.000 --> 00:02.000\nTest.','METADATA_OK']]){
   const calls=[];const c=iso(async(url,opt)=>{calls.push(opt.method);return opt.method==='HEAD'?new Response(null,{status:200,headers:{'content-type':'text/vtt'}}):new Response(body,{status,headers:{'content-type':'text/vtt'}})});
   const result=await c.tySubtitleHead({url:'https://fixture.example/tr.vtt'},true);assert.equal(result.status,expected);assert.deepEqual(calls,['HEAD','GET']);
 }
});
test('0.8.0 priority is not overridden by quality, and verified Turkish subtitles beat blank preferred sources',()=>{
 const c=iso();Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja'});
 const profile=(id,h,sub,lang='ja')=>({s:{url:'https://fixture.example/'+id+'.m3u8',_provider:'izlelan/'+id},video:[{res:'1920x'+h}],audioTracks:[{lang}],subtitles:sub});
 assert(c.tyCompareProfiles(profile('law',720,1),profile('kaido',2160,1))<0);
 assert(c.tyCompareProfiles(profile('kaido',720,1),profile('ace',2160,1))<0);
 assert(c.tyCompareProfiles(profile('ace',720,1),profile('law',2160,0))>0); // 0.8.7: Ace is the last usable provider
 assert(c.tyCompareProfiles(profile('kaido',720,1),profile('law',2160,1,'en'))<0);
});

test('0.8.0 final profile uses Kaido original audio and compatible verified Law captions despite Law video in English',async()=>{
 const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix'))return {ok:true,json:async()=>({key:'b'.repeat(48)})};
   if(opt.method==='HEAD')return new Response(null,{status:200,headers:{'content-type':'text/vtt'}});
   return new Response('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nTest.',{headers:{'content-type':'text/vtt'}});
 });
 Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_READY_ONLY:true,TY_HARD_DEADLINE:true,setTimeout,clearTimeout});
 const law={url:'https://fixture.example/law.m3u8',editionId:'a',audioLanguage:'en',_provider:'izlelan/law',subtitles:[{url:'https://fixture.example/law.vtt',lang:'tr'}]};
 const kaido={url:'https://fixture.example/kaido.m3u8',editionId:'a',audioLanguage:'ja',_provider:'izlelan/kaido'};
 const group=(s,lang)=>({s,master:true,video:[{url:'https://fixture.example/'+lang+'-v.m3u8',res:'1920x1080',timeline:[4,8],group:'a'}],audio:[{url:'https://fixture.example/'+lang+'-a.m3u8',lang,group:'a',timeline:[4,8]}],subtitles:[],captions:[]});
 for(const [src,lang] of [[law,'en'],[kaido,'ja']])c.TY_PROBE_OK.set(src.url+'|'+c.tyHeaderKey(src),group(src,lang));
 const streams=await c.tyMerge([kaido,law],Date.now()+1500);
 assert.equal(streams.length,1);assert.equal(c.TY_SELECTED_PROVIDER,'izlelan/kaido');assert.equal(streams[0].subtitles[0].url,law.subtitles[0].url);assert.equal(c.TY_SUBTITLE_AUDIT.law.status,'SELECTED');
 assert.equal(c.TY_SELECTED_PARTS.externalSubtitles[0].providers[0],'izlelan/law');
});

test('0.8.0 Law native HLS subtitle group can follow aligned same-edition Kaido video only',()=>{
 const c=iso();c.TY_ANIME=true;
 const law={s:{url:'https://fixture.example/law.m3u8',_provider:'izlelan/law',editionId:'cut-a'},video:[{timeline:[4,8],sub:'law-sub'}],subtitles:[{url:'https://fixture.example/sub.m3u8',lang:'tr',timeline:[4,8],group:'law-sub'}]};
 const kaido={s:{url:'https://fixture.example/kaido.m3u8',_provider:'izlelan/kaido',editionId:'cut-a'},video:[{timeline:[4,8],url:'https://fixture.example/v.m3u8',res:'1920x1080'}],subtitles:[]};
 const result=c.tyAnimeLawHlsView(kaido,[law,kaido]);
 assert.equal(result.subtitles.length,1);assert.equal(result.subtitles[0].group,result.video[0].sub);assert.equal(result.subtitles[0]._tySubtitleOwner,'izlelan/law');
 kaido.s.editionId='cut-b';assert.equal(c.tyAnimeLawHlsView(kaido,[law,kaido]).subtitles.length,0);
 kaido.s.editionId='cut-a';kaido.video[0].timeline=[3,8];assert.equal(c.tyAnimeLawHlsView(kaido,[law,kaido]).subtitles.length,0);
});

test('0.8.3 cold title launches Law and Kaido immediately and late trusted classification avoids duplicate launches',async()=>{
 const c=iso();Object.assign(c,{setTimeout,clearTimeout,TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_PROVIDER_LANES:10,TY_PROVIDER_EXTRA:4,TY_PROVIDER_EXPAND_MS:500,TY_SCAN_MS:1300,TY_FAST_SCAN_MS:0,TY_FAST_TOTAL_MS:1600});
 const ids=['ace','loki','bonclay','katakuri','perona','bogard','mihawk','marco','kuma','roger','law','kaido','clover','shakky','teach'];
 c.TY_LIST=ids.map(id=>({id,source:'izlelan',types:['tv']}));
 const started=[];let fired=false;
 c.tyRun=async p=>{started.push(p.id);if(!fired){fired=true;setTimeout(()=>{c.TY_ANIME=true;c.TY_ORIGINAL_LANG='ja';c.TY_ON_ANIME?.()},40)}await new Promise(r=>setTimeout(r,110));return []};
 await c.tyAll(['99','tv',1,1]);
 assert.deepEqual(started.slice(0,2),['law','kaido']);assert.equal(c.TY_STATS.animeAtStart,false);assert(c.TY_STATS.animeDetectedMs<120);assert(c.TY_STATS.maxConcurrent<=14);assert.equal(new Set(started).size,started.length);
});

test('0.8.1 HLS Turkish subtitle sampling allows empty intro but rejects fake and all-empty text',async()=>{
 const manifest='#EXTM3U\n#EXTINF:4,\na.vtt\n#EXTINF:4,\nb.vtt\n#EXTINF:4,\nc.vtt\n#EXT-X-ENDLIST';
 for(const [variant,expected] of [['valid',true],['empty',false],['html',false],['denied',false]]){
   const calls=[];const c=iso(async(url,opt)=>{
     calls.push([url,opt.method]);
     if(opt.method==='HEAD')return new Response(null,{status:variant==='denied'&&url.endsWith('b.vtt')?403:200,headers:{'content-type':'text/vtt'}});
     const body=url.endsWith('b.vtt')&&variant!=='empty'?(variant==='html'?'<html>bad</html>':'WEBVTT\n\n00:00:04.000 --> 00:00:06.000\nExample.'): 'WEBVTT\n';
     return new Response(body,{headers:{'content-type':'text/vtt'}});
   });
   c.TY_VERIFY_CHILD=true;
   assert.equal(await c.tyAnimeHlsSubtitleOK('https://fixture.example/sub.m3u8',manifest,{}),expected,variant);
   if(variant==='denied')assert.deepEqual(calls.filter(([url])=>url.endsWith('b.vtt')).map(x=>x[1]),['HEAD']);
   else assert(calls.some(([url,method])=>url.endsWith('b.vtt')&&method==='GET'));
 }
});

test('0.8.1 gives distinct Law compatibility reasons with no source URLs in the result',()=>{
 const c=iso(),law={url:'https://fixture.example/law.m3u8',editionId:'a'},base={url:'https://fixture.example/base.m3u8',editionId:'a'};
 const group=(s,timeline)=>({s,video:[{timeline}],audio:[],subtitles:[]});
 c.TY_VERIFIED_GROUPS=[group(base,[4,8])];
 assert.equal(c.tyAnimeRelation(base,law),'DONOR_VIDEO_NOT_VERIFIED');
 c.TY_VERIFIED_GROUPS=[group(law,[4,8])];assert.equal(c.tyAnimeRelation(base,law),'TARGET_VIDEO_NOT_VERIFIED');
 c.TY_VERIFIED_GROUPS=[group(base,[4,8]),group(law,[])];assert.equal(c.tyAnimeRelation(base,law),'TIMELINE_NOT_VERIFIED');
 c.TY_VERIFIED_GROUPS=[group(base,[4,8]),group(law,[3,8])];assert.equal(c.tyAnimeRelation(base,law),'TIMELINE_MISMATCH');
 c.TY_VERIFIED_GROUPS=[group(base,[4,8]),group(law,[4,8])];assert.equal(c.tyAnimeRelation(base,law),'ALIGNED_EDITION');
 law.editionId='b';assert.equal(c.tyAnimeRelation(base,law),'EDITION_MISMATCH');
 delete law.editionId;assert.equal(c.tyAnimeRelation(base,law),'EDITION_NOT_VERIFIED');
 assert.equal(c.tyAligned([],[]),false);
});

test('0.8.1 keeps verified Law subtitle across quality switching rather than a non-Law intersection',()=>{
 const c=iso();c.TY_ANIME=true;
 const sub=(name,owner)=>({url:'https://fixture.example/'+name+'.m3u8',lang:'tr',name,_tySubtitleOwner:owner});
 const law=sub('law','izlelan/law'),other=sub('other','izlelan/kaido');
 const p={videos:[{url:'https://fixture.example/v720.m3u8',res:'1280x720',sg:'a'},{url:'https://fixture.example/v1080.m3u8',res:'1920x1080',sg:'b'},{url:'https://fixture.example/v2160.m3u8',res:'3840x2160',sg:'c'}],audio:[],subtitles:[law,other],nativeGroups:{audio:[],subtitles:[{id:'a',tracks:[law,other]},{id:'b',tracks:[law]},{id:'c',tracks:[other]}]}};
 const result=c.tyAnimeStablePayload(p);
 assert.equal(result.videos.length,2);assert.equal(result.subtitles.length,1);assert.equal(result.subtitles[0].url,law.url);assert(result.videos.every(v=>v.sg==='s0'));
});

test('0.8.1 actual native original-language metadata outranks declared direct audio within equal subtitle profiles',()=>{
 const c=iso();Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja'});
 const declared={s:{url:'https://fixture.example/declared.mp4',_provider:'izlelan/kaido',audioLanguage:'ja'},video:[{res:'3840x2160'}],audioTracks:[],subtitles:1};
 const verified={s:{url:'https://fixture.example/verified.m3u8',_provider:'izlelan/perona'},video:[{res:'1920x1080'}],audioTracks:[{lang:'ja'}],subtitles:1};
 assert(c.tyCompareProfiles(verified,declared)<0);
 assert(c.tyCompareProfiles(verified,{...declared,audioTracks:[{lang:'ja',declaredOnly:true}]})<0);
 assert(c.tyCompareProfiles(verified,{...declared,audioTracks:[{lang:'en'}]})<0);
});

test('0.8.1 unknown anime original language does not make a random English track original',()=>{
 const c=iso();c.TY_ANIME=true;
 assert.equal(c.tyLanguageRank({audioLanguage:'en'}),0);
 assert.equal(c.tyLanguageRank({audioLanguage:'original'}),5);
 c.TY_ORIGINAL_LANG='ko';assert.equal(c.tyLanguageRank({audioLanguage:'en'}),0);
 assert.equal(c.tyLanguageRank({audioLanguage:'ko'}),5);
});

test('0.8.2 unsigned HLS access metadata rejects forbidden or missing video and non-media response, but preserves unknown HEAD support',async()=>{
 const playlist='#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nfixture.ts\n#EXT-X-ENDLIST';
 for(const [status,mime,expected,reason] of [[403,'',false,'ACCESS_DENIED'],[410,'',false,'SEGMENT_MISSING'],[200,'text/html',false,'NOT_MEDIA'],[200,'video/mp2t',true,'HEAD_OK'],[405,'',true,'HEAD_UNSUPPORTED']]){
  const calls=[];const c=iso(async(url,opt)=>{
    calls.push({method:opt.method||'GET',metadata:opt.tySegmentMetadata===true});
    if(opt.method==='HEAD')return new Response(null,{status,headers:mime?{'content-type':mime}:{}});
    return new Response(playlist);
  });
  c.TY_VERIFY_SEGMENTS=true;c.TY_VERIFY_CHILD=true;
  const row={url:'https://fixture.example/video.m3u8',_provider:'izlelan/fixture'};
  assert.equal(!!(await c.tyProbeHls(row)),expected);
  assert.equal(calls.length,2);assert.equal(calls[1].method,'HEAD');assert.equal(calls[1].metadata,true);
  assert.equal(c.tyPlaybackAudit()[0].statuses[reason],1);
  assert(!JSON.stringify(c.tyPlaybackAudit()).includes('fixture.example'));
 }
});
test('0.8.2 checks separate audio access without downloading media',async()=>{
 const master='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Original",LANGUAGE="ja",URI="audio.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720,CODECS="avc1.640028,mp4a.40.2",AUDIO="a"\nvideo.m3u8';
 const calls=[];const c=iso(async(url,opt)=>{
  calls.push([url,opt.method||'GET']);
  if(opt.method==='HEAD')return new Response(null,{status:url.endsWith('audio.ts')?403:200});
  const body=url.endsWith('/master.m3u8')?master:'#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n'+(url.endsWith('/audio.m3u8')?'audio.ts':'video.ts')+'\n#EXT-X-ENDLIST';
  return {ok:true,url,text:async()=>body};
 });
 Object.assign(c,{TY_VERIFY_SEGMENTS:true,TY_VERIFY_CHILD:true,TY_ORIGINAL_LANG:'ja'});
 assert.equal(await c.tyProbeHls({url:'https://fixture.example/master.m3u8',_provider:'izlelan/fixture'}),null);
 assert(calls.some(([url,method])=>url.endsWith('audio.ts')&&method==='HEAD'));
 assert(!calls.some(([url,method])=>url.endsWith('.ts')&&method!=='HEAD'));
 assert.equal(c.tyPlaybackAudit().find(a=>a.stage==='audio').statuses.ACCESS_DENIED,1);
});
test('0.8.2 verified title classification is keyed by type and ID and expires independently of episodes',()=>{
 const {verifiedTitleMetadata,rememberTitleMetadata,cachedTitleMetadata}=require('./resolver');
 const meta={id:998877,original_language:'ja',genres:[{id:16}]};
 assert.deepEqual(verifiedTitleMetadata(meta,'998877'),{language:'ja',anime:true});
 assert.equal(verifiedTitleMetadata(meta,'998878'),null);
 assert.deepEqual(verifiedTitleMetadata({...meta,original_language:'en'},998877),{language:'en',anime:false});
 assert.deepEqual(rememberTitleMetadata('tv',998877,meta,1000),{language:'ja',anime:true});
 assert.equal(cachedTitleMetadata('movie',998877,1001),null);
 assert.equal(cachedTitleMetadata('tv',998878,1001),null);
 assert.deepEqual(cachedTitleMetadata('tv',998877,1001),{language:'ja',anime:true});
 assert.equal(cachedTitleMetadata('tv',998877,3601000),null);
});
test('0.8.2 client uses explicit Japanese animation metadata for the same single HTTP request, not English animation',async()=>{
 const calls=[];const c=vm.createContext({module:{exports:{}},fetch:async url=>{calls.push(url);return {ok:true,json:async()=>({streams:[{url:'https://fixture.example/play.m3u8'}]})}},console});
 vm.runInContext(code,c);
 await c.module.exports.getStreams({tmdbId:'991',type:'tv',season:1,episode:2,genre_ids:[16],original_language:'ja'});
 await c.module.exports.getStreams({tmdbId:'992',type:'tv',season:1,episode:2,genre_ids:[16],original_language:'en'});
 assert.equal(calls.length,2);assert(calls[0].endsWith('/tv/991/1/2.json?anime=1'));assert(calls[1].endsWith('/tv/992/1/2.json'));
});
test('0.8.2 bounded final grace preserves the already-running Law video when its verified subtitle arrived first',async()=>{
 const c=iso();Object.assign(c,{TY_ANIME:true,TY_VERIFY_CHILD:true,setTimeout,clearTimeout});
 const law={url:'https://fixture.example/law.m3u8',_provider:'izlelan/law',subtitles:[{url:'https://fixture.example/fixture.vtt',lang:'tr'}]};
 const sub=c.tySubtitles(law)[0],key=c.tySubtitleKey(law);
 c.TY_ANIME_EXTERNAL.set(c.tySubtitleKey(sub),{status:'METADATA_OK',track:{...sub,format:'vtt'}});
 // ready subtitle and still-pending picture
 const pending=new Promise(resolve=>setTimeout(()=>{c.TY_PROBE_OK.set(key,{s:law,video:[{}]});resolve(true)},65));
 c.TY_PROBES.set(key,pending);
 await c.tyAnimeSubtitleGrace([law],Date.now()+1000);
 assert(c.TY_PROBE_OK.has(key));
});

test('0.8.3 verified same-edition video-only group can extend Law picture to 2160p with the same Japanese and Turkish audio and Turkish subtitles',async()=>{
 let composed;
 const c=iso(async(url,opt)=>{if(url.endsWith('/v1/mix')){composed=JSON.parse(opt.body);return{ok:true,json:async()=>({key:'a'.repeat(48)})}}throw Error('unexpected network')});
 Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_READY_ONLY:true,TY_HARD_DEADLINE:true});
 const law={url:'https://fixture.example/law/master.m3u8',_provider:'izlelan/law',editionId:'fixture-cut',subtitles:[{url:'https://fixture.example/law/alt.vtt',lang:'tr'}]};
 const donor={url:'https://fixture.example/donor/master.m3u8',_provider:'izlelan/kaido',editionId:'fixture-cut'};
 const v=(src,n,group,sub)=>({url:src.url.replace('master.m3u8',n+'.m3u8'),res:({720:'1280x720',1080:'1920x1080',2160:'3840x2160'})[n],bw:n*1000,group,sub,timeline:[4,8]});
 const a=(src,lang,group)=>({url:src.url.replace('master.m3u8',lang+'.m3u8'),lang,group,timeline:[4,8]});
 const base={s:law,master:true,video:[v(law,720,'a','s'),v(law,1080,'a','s')],audio:[a(law,'ja','a'),a(law,'tr','a')],subtitles:[a(law,'tr','s')].map(x=>({...x,url:law.url.replace('master.m3u8','sub.m3u8')})),captions:[]};
 const other={s:donor,master:true,video:[v(donor,2160,'a')],audio:[a(donor,'en','a')],subtitles:[],captions:[]};
 for(const g of [base,other])c.TY_PROBE_OK.set(g.s.url+'|'+c.tyHeaderKey(g.s),g);
 const sub=c.tySubtitles(law)[0];c.TY_ANIME_EXTERNAL.set(c.tySubtitleKey(sub),{status:'METADATA_OK',format:'vtt'});
 const result=await c.tyMerge([law,donor],Date.now()+900);
 assert.equal(result.length,1);assert.match(result[0].url,/v1\/play/);
 assert.deepEqual(composed.videos.map(v=>Number(v.res.split('x')[1])).sort((a,b)=>a-b),[720,1080,2160]);
 assert(composed.videos.every(v=>v.ag==='a0'&&v.sg==='s0'));
 assert.deepEqual(composed.nativeGroups.audio[0].tracks.map(a=>a.lang).sort(),['ja','tr']);
 assert(composed.nativeGroups.audio[0].tracks.every(a=>a.url.startsWith('https://fixture.example/law/')));
 assert.equal(composed.nativeGroups.subtitles[0].tracks.length,1);
 assert.equal(result[0].subtitles[0].name,'Türkçe');
 assert.equal(c.TY_SELECTED_PROVIDER,'izlelan/law');
 assert(c.TY_SELECTED_PARTS.video.some(x=>x.quality===2160&&x.providers.includes('izlelan/kaido')));
 assert(c.TY_ANIME_EXTENSION_AUDIT.some(x=>x.quality===2160&&x.status==='COMPATIBLE'));
 assert.match(compose(composed),/RESOLUTION=3840x2160[^\n]*AUDIO="a0"[^\n]*SUBTITLES="s0"/);
 for(const [change,reason] of [
  [g=>{delete g.s.editionId},'EDITION_NOT_VERIFIED'],
  [g=>{g.video[0].timeline=[3,8]},'TIMELINE_NOT_ALIGNED'],
  [g=>{g.s.headers={Referer:'https://fixture.example/other'}},'HEADER_SET_MISMATCH'],
  [g=>{g.video[0].group=undefined;g.audio=[]},'DONOR_AUDIO_LAYOUT_NOT_SEPARABLE'],
  [g=>{g.encrypted=true},'PLAYLIST_NOT_MIXABLE']
 ]){
   const copy=structuredClone(other);change(copy);
   assert.equal(c.tyAnimeExtendProfile([base,copy],new Map()),null);
   assert(c.TY_ANIME_EXTENSION_AUDIT.some(x=>x.status===reason),reason);
 }
 c.TY_VERIFY_SEGMENTS=true;
 assert.equal(c.tyAnimeExtendProfile([base,other],new Map()),null);
 assert(c.TY_ANIME_EXTENSION_AUDIT.some(x=>x.status==='DONOR_ACCESS_UNVERIFIED'));
 const accessKey=JSON.stringify([donor._provider,'video',other.video[0].url,c.tyHeaderKey(donor)]);
 c.TY_PLAYBACK_CHECKS.set(accessKey,{provider:donor._provider,stage:'video',status:'HEAD_OK'});
 assert.equal(c.tyAnimeExtendProfile([base,other],new Map()).payload.videos.length,3);
});
test('0.8.3 external Turkish alternatives have identical display names but independent IDs, and one native HLS track is unnumbered',()=>{
 const {normalize}=require('./resolver');
 const s={url:'https://fixture.example/master.m3u8',_animeProfile:true,subtitles:[{url:'https://fixture.example/a.vtt',lang:'tr',format:'vtt',name:'Türkçe 1'},{url:'https://fixture.example/b.vtt',lang:'tr',format:'vtt',name:'Türkçe 2'}]};
 const result=normalize(s);
 assert.deepEqual(result.subtitles.map(x=>x.name),['Türkçe','Türkçe']);
 assert.deepEqual(result.subtitles.map(x=>x.label),['Türkçe','Türkçe']);
 assert.deepEqual(result.subtitles.map(x=>x.title),['Türkçe','Türkçe']);
 assert.equal(new Set(result.subtitles.map(x=>x.id)).size,2);
 const fixture={videos:[{url:'https://fixture.example/v.m3u8',res:'1920x1080',bw:1000000}],audio:[],subtitles:[{url:'https://fixture.example/sub.m3u8',lang:'tr'}]};
 assert.match(compose(fixture),/NAME="Türkçe",LANGUAGE="tr"/);
 fixture.subtitles.push({url:'https://fixture.example/sub2.m3u8',lang:'tr'});
 const names=[...compose(fixture).matchAll(/NAME="([^"]+)"/g)].map(x=>x[1]);
 assert.deepEqual(names,['Türkçe','Türkçe (A)']);
 assert.equal(new Set(names).size,2);
});
test('0.8.3 confirmed non-anime keeps ordinary search ordering',async()=>{
 const c=iso();Object.assign(c,{setTimeout,clearTimeout,TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_METADATA_KNOWN:true,TY_ANIME:false,TY_PROVIDER_LANES:10,TY_PROVIDER_EXTRA:4,TY_PROVIDER_EXPAND_MS:50,TY_SCAN_MS:250,TY_FAST_SCAN_MS:0,TY_FAST_TOTAL_MS:400});
 c.TY_LIST=['ace','loki','law','kaido','bonclay'].map(id=>({id,source:'izlelan',types:['tv']}));
 const started=[];c.tyRun=async p=>{started.push(p.id);return []};
 await c.tyAll(['99','tv',1,1]);
 assert.deepEqual(started.slice(0,2),['ace','loki']);assert.equal(new Set(started).size,started.length);
});

test('0.8.4 delayed Turkish audio is retained during final grace and every repeat has the same verified languages',async()=>{
 const master='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="en",URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Turkish",LANGUAGE="tr",URI="tr.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720,CODECS="avc1.640028,mp4a.40.2",AUDIO="a"\nvideo.m3u8';
 for(const wait of [30,90,150]){
  let composed;
  const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix')){composed=JSON.parse(opt.body);return{ok:true,json:async()=>({key:'a'.repeat(48)})}}
   if(opt.method==='HEAD'){if(url.endsWith('/tr.ts'))await new Promise(r=>setTimeout(r,wait));return new Response(null,{status:200,headers:{'content-type':'video/mp2t'}})}
   const txt=url.endsWith('/master.m3u8')?master:'#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n'+url.split('/').at(-1).replace('.m3u8','.ts')+'\n#EXT-X-ENDLIST';
   return {ok:true,url,text:async()=>txt};
  });
  Object.assign(c,{setTimeout,clearTimeout,TY_HARD_DEADLINE:true,TY_READY_ONLY:true,TY_VERIFY_CHILD:true,TY_VERIFY_SEGMENTS:true,TY_ORIGINAL_LANG:'en',TY_AUDIO_DEADLINE:Date.now()+1500});
  const row={url:'https://fixture.example/master.m3u8',_provider:'izlelan/fixture',audioLanguages:['en','tr']};
  const job=c.tyProbeHls(row);
  await new Promise(r=>setTimeout(r,10));
  assert(c.TY_PROBE_OK.size>0,'original picture ready before Turkish track');
  const result=await c.tyMerge([row],Date.now()+1500);
  await job;
  assert.equal(result.length,1);
  assert.deepEqual(composed.audio.map(a=>a.lang).sort(),['en','tr']);
  assert(c.TY_AUDIO_GRACE_MS>0);
 }
});
test('0.8.4 retries transient audio HEAD once, never explicit rejection or network policy',async()=>{
 const playlist='#EXTM3U\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST';
 for(const [failure,success,attempts] of [[503,true,2],[403,false,1],[429,false,1],[405,false,1],['ECONNRESET',true,2],['network',false,1]]){
  let count=0;
  const c=iso(async(url,opt)=>{
   assert.equal(opt.method,'HEAD');
   if(++count===1){
    if(typeof failure==='string'){let e=Error(failure);e.code=failure;throw e}
    return new Response(null,{status:failure});
   }
   return new Response(null,{status:200,headers:{'content-type':'audio/aac'}});
  });
  Object.assign(c,{setTimeout,clearTimeout,TY_HARD_DEADLINE:true,TY_VERIFY_SEGMENTS:true,TY_AUDIO_DEADLINE:Date.now()+2000});
  assert.equal(await c.tyPlaybackReachable('https://fixture.example/audio.m3u8',playlist,{},'',{_provider:'fixture'},'audio'),success);
  assert.equal(count,attempts);
  assert.equal(c.tyPlaybackAudit()[0].retries||0,attempts-1);
 }
});
test('0.8.4 bounded title history learns verified Turkish only and incomplete cache is not pinned',()=>{
 const {rememberedDubProviders,rememberDubProviders,cacheTTL}=require('./resolver');
 rememberDubProviders('tv','fixture',[{provider:'izlelan/first',audio:['en','tr']},{provider:'izlelan/declared-only',audio:[],declaredAudio:['tr']}],1000);
 assert.deepEqual(rememberedDubProviders('tv','fixture',1001),['first']);
 assert.deepEqual(rememberedDubProviders('movie','fixture',1001),[]);
 assert.deepEqual(rememberedDubProviders('tv','fixture',3601000),[]);
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8'},stats:{dubDeclared:true,dubSelected:false}}),0);
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8'},stats:{dubDeclared:true,dubSelected:true}}),600000);
});
test('0.8.4 non-anime quality extension requires explicit same edition and fully separable tracks',()=>{
 const c=iso();Object.assign(c,{TY_AUDIO_STABILITY:true,TY_ORIGINAL_LANG:'en'});
 const src={url:'https://fixture.example/anchor.m3u8',editionId:'fixture-edition',_provider:'izlelan/anchor'};
 const donor={url:'https://fixture.example/donor.m3u8',editionId:'fixture-edition',_provider:'izlelan/donor'};
 const video=(url,res)=>({url:'https://fixture.example/'+url,res,bw:1000,group:'a',timeline:[4,8]});
 const audio=(name,lang)=>({url:'https://fixture.example/'+name,lang,group:'a',timeline:[4,8]});
 const a={s:src,master:true,video:[video('720.m3u8','1280x720')],audio:[audio('en.m3u8','en'),audio('tr.m3u8','tr')],subtitles:[],captions:[]};
 const b={s:donor,master:true,video:[video('1080.m3u8','1920x1080')],audio:[audio('other.m3u8','en')],subtitles:[],captions:[]};
 const result=c.tyAnimeExtendProfile([a,b],new Map());
 assert(result);assert.deepEqual(Array.from(result.payload.videos,v=>v.res).sort(),['1280x720','1920x1080']);
 assert.deepEqual(Array.from(result.payload.audio,a=>a.lang).sort(),['en','tr']);
 assert(result.payload.videos.every(v=>v.ag==='a0'));
 assert.equal(c.tyAnimeExtendProfile([a,{...b,s:{...donor,editionId:'different'}}],new Map()),null);
 assert.equal(c.tyAnimeExtendProfile([a,{...b,audioLayout:[{group:'a',external:false}]}],new Map()),null);
});

test('0.8.5 unsupported HEAD is native-only metadata evidence; denied audio is never rescued',async()=>{
 const root='https://fixture.example/';
 const master='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Track 1",LANGUAGE="ja",URI="ja.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English Stereo",LANGUAGE="en",URI="en.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1920x1080,AUDIO="a"\nvideo.m3u8';
 const textFor=url=>'#EXTM3U\n#EXTINF:4,\n'+url.split('/').at(-1).replace('.m3u8','.ts')+'\n#EXT-X-ENDLIST';
 for(const status of [405,501,403,429]){
  const calls=[];let payload;
  const c=iso(async(url,opt)=>{
   calls.push([url,opt.method||'GET']);
   if(url.endsWith('/v1/mix')){payload=JSON.parse(opt.body);return{ok:true,json:async()=>({key:'a'.repeat(48)})}}
   if(url.endsWith('.vtt'))return new Response(opt.method==='HEAD'?null:'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nFixture cue\n',{status:200,headers:{'content-type':'text/vtt'}});
   if(opt.method==='HEAD')return new Response(null,{status:/\/(ja|en)\.ts$/.test(url)?status:200,headers:{'content-type':'video/mp2t'}});
   return {ok:true,url,text:async()=>url===root+'law/master.m3u8'?master:textFor(url)};
  });
  Object.assign(c,{setTimeout,clearTimeout,TY_AUDIO_STABILITY:true,TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_VERIFY_SEGMENTS:true,TY_HARD_DEADLINE:true,TY_READY_ONLY:true,TY_AUDIO_DEADLINE:Date.now()+1600});
  const law={url:root+'law/master.m3u8',_provider:'izlelan/law',subtitles:[{url:root+'law/tr.vtt',lang:'tr'}]};
  const ace={url:root+'ace/1080.m3u8',_provider:'izlelan/ace',quality:'1080p',audioLanguage:'original'};
  const g=await c.tyProbeHls(law);await c.tyProbeHls(ace);
  const r=await c.tyMerge([law,ace],Date.now()+1300);assert.equal(r.length,1);
  if(status===405||status===501){
   assert(g);assert.equal(g.audio.length,0);assert.equal(g.metadataAudio.length,2);
   assert.equal(c.TY_SELECTED_PROVIDER,'izlelan/law');
   assert.equal(r[0].subtitles.length,1);
   assert.deepEqual(payload.audio.map(a=>[a.lang,a.name,a.metadataOnly]),[['ja','Orijinal',true]]);
   assert(payload.videos.every(v=>v.url.includes('/law/')));
   assert.equal(c.tyAudioAudit(true).find(x=>x.language==='ja').metadataOnly,1);
   assert(!c.TY_INVENTORY.find(x=>x.provider==='izlelan/law').audio.length);
   assert.equal(c.tyAnimeExtendProfile([g],new Map()),null);
  }else{assert.equal(g,null);assert.equal(c.TY_SELECTED_PROVIDER,'izlelan/ace');assert.equal(r[0].subtitles.length,0)}
  assert(!calls.some(([url,method])=>url.endsWith('.ts')&&method!=='HEAD'));
  assert.equal(calls.filter(([url,method])=>url.endsWith('/ja.ts')&&method==='HEAD').length,1);
 }
});
test('0.8.5 picture preflight starts before a delayed audio HEAD returns',async()=>{
 const master='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="en",URI="en.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1920x1080,AUDIO="a"\nvideo.m3u8';
 const events=[];
 const c=iso(async(url,opt)=>{
  if(opt.method==='HEAD'){
   events.push(url.endsWith('en.ts')?'audio-start':'video-start');
   if(url.endsWith('en.ts')){await new Promise(r=>setTimeout(r,75));events.push('audio-end')}
   return new Response(null,{status:200});
  }
  return {ok:true,url,text:async()=>url.endsWith('master.m3u8')?master:'#EXTM3U\n#EXTINF:4,\n'+url.split('/').at(-1).replace('.m3u8','.ts')+'\n#EXT-X-ENDLIST'};
 });
 Object.assign(c,{setTimeout,clearTimeout,TY_VERIFY_CHILD:true,TY_VERIFY_SEGMENTS:true,TY_HARD_DEADLINE:true,TY_ORIGINAL_LANG:'en'});
 assert(await c.tyProbeHls({url:'https://fixture.example/master.m3u8'}));
 assert(events.indexOf('video-start')<events.indexOf('audio-end'));
});
test('0.8.5 final manifest audio names are canonical, ordered, and unique per group',()=>{
 const videos=[{url:'https://fixture.example/video.m3u8',res:'1920x1080'}];
 const payload={videos,audio:[{url:'https://fixture.example/tr.m3u8',lang:'tr',name:'Turkish Stereo'},{url:'https://fixture.example/en.m3u8',lang:'en',name:'Pilot Stereo',preferred:true},{url:'https://fixture.example/duplicate.m3u8',lang:'en',name:'Track 2'}]};
 assert.deepEqual([...compose(payload).matchAll(/TYPE=AUDIO[^\n]*NAME="([^"]+)"/g)].map(m=>m[1]),['Orijinal','Dublaj']);
 assert(!compose(payload).includes('duplicate.m3u8'));
 payload.audio=[{url:'https://fixture.example/tr.m3u8',lang:'tr',name:'Orijinal',preferred:true},{url:'https://fixture.example/en.m3u8',lang:'en',name:'Track 2'}];
 assert.deepEqual([...compose(payload).matchAll(/TYPE=AUDIO[^\n]*NAME="([^"]+)"/g)].map(m=>m[1]),['Orijinal']);
});
test('0.8.5 parent history survives a store reload; known providers only, TTL, and no stream URLs',()=>{
 const {createDubHistoryStore,cacheTTL}=require('./resolver'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ty85-test-')),file=path.join(dir,'history.json');let clock=1000;
 try{
  createDubHistoryStore(file,()=>clock).record('tv','249522',['kalgara','https://fixture.example/token'],{language:'en',anime:false});
  const store=createDubHistoryStore(file,()=>clock);
  assert.deepEqual(store.read('tv','249522').providers,['kalgara']);
  assert.equal(store.read('tv','249522').meta.language,'en');
  assert(!fs.readFileSync(file,'utf8').includes('fixture.example'));
  assert.deepEqual(store.read('movie','249522').providers,[]);
  clock+=3600001;
  assert.deepEqual(createDubHistoryStore(file,()=>clock).read('tv','249522').providers,[]);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8'},stats:{metadataOnlyAudioSelected:true}}),0);
 assert.equal(cacheTTL({stream:{url:'https://fixture.example/master.m3u8'},stats:{omittedVerifiedQualities:[1080]}}),15000);
});

test('0.8.5 explicit method restriction excludes unsupported audio from native metadata fallback',async()=>{
 const master='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Original",LANGUAGE="ja",URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1920x1080,AUDIO="a"\nv.m3u8';
 const c=iso(async(url,opt)=>{
  if(opt.method==='HEAD')return new Response(null,{status:url.endsWith('/a.ts')?405:200,headers:{allow:'POST'}});
  return {ok:true,url,text:async()=>url.endsWith('master.m3u8')?master:'#EXTM3U\n#EXTINF:4,\n'+url.split('/').at(-1).replace('.m3u8','.ts')+'\n#EXT-X-ENDLIST'};
 });
 Object.assign(c,{setTimeout,clearTimeout,TY_AUDIO_STABILITY:true,TY_VERIFY_CHILD:true,TY_VERIFY_SEGMENTS:true,TY_HARD_DEADLINE:true,TY_ORIGINAL_LANG:'ja'});
 assert.equal(await c.tyProbeHls({url:'https://fixture.example/master.m3u8'}),null);
 assert.equal(c.tyPlaybackAudit().find(a=>a.stage==='audio').statuses.METHOD_RESTRICTED,1);
});

test('0.8.6 source discovery retries public metadata GET once but refuses retry for access denial, rate limits, missing, method, DNS and policy errors',async()=>{
 const {isDiscoveryRead,discoveryTransient,retryDiscoveryRead}=require('./resolver');
 const url='https://fixture.example/catalog?page=2',opts={tyProviderId:'fixture'};
 assert(isDiscoveryRead(url,opts));
 for(const [u,o] of [[url,{...opts,headers:{Cookie:'session=fixture'}}],[url,{...opts,headers:{Authorization:'Bearer fixture'}}],[url,{...opts,method:'POST'}],[url,{...opts,tyPlaylist:true}],[url,{...opts,tyMediaProbe:true}],[url,{...opts,tyDirectMetadata:true}],[url,{...opts,headers:{Range:'bytes=0-0'}}],['https://fixture.example/catalog?token=fixture',opts],['https://fixture.example/clip.mp4',opts],['https://fixture.example/video.m3u8',opts],['http://fixture.example/catalog',opts]])assert.equal(isDiscoveryRead(u,o),false);
 for(const [status,expected] of [[500,2],[502,2],[503,2],[504,2],[401,1],[403,1],[451,1],[429,1],[404,1],[405,1],[410,1],[501,1]]){
   let calls=0,taken=0,reasons=[];
   const r=await retryDiscoveryRead(async()=>++calls===1?new Response(null,{status}):new Response('fixture',{status:200}),{eligible:true,deadline:Date.now()+2000,takeRetry:()=>{taken++;return true},delay:async()=>{},onRetry:x=>reasons.push(x)});
   assert.equal(calls,expected,status);assert.equal(taken,expected-1);assert.equal(reasons.length,expected-1);
   assert.equal(r.status,expected===2?200:status);
 }
 for(const code of ['EAI_AGAIN','ECONNRESET','ENOTFOUND','CERT_HAS_EXPIRED','DESTINATION_POLICY']){
   let calls=0;const run=retryDiscoveryRead(async()=>{if(++calls===1){const e=Error('fixture');e.code=code;throw e}return new Response(null,{status:200})},{eligible:true,deadline:Date.now()+2000,takeRetry:()=>true,delay:async()=>{}});
   if(['EAI_AGAIN','ECONNRESET'].includes(code)){assert.equal((await run).status,200);assert.equal(calls,2)}else{await assert.rejects(run);assert.equal(calls,1)}
 }
 assert.equal(discoveryTransient(new Response(null,{status:503,headers:{'Retry-After':'10'}})),null);
});

test('0.8.6 metadata retries honor deadline, cancellation, budget and explicit Retry-After',async()=>{
 const {retryDiscoveryRead}=require('./resolver');
 for(const [eligible,deadline,signal,budget,retryAfter] of [[false,2000,null,true,false],[true,100,null,true,false],[true,2000,AbortSignal.abort(),true,false],[true,2000,null,false,false],[true,2000,null,true,true]]){
   let count=0;const r=await retryDiscoveryRead(async()=>{count++;return new Response(null,{status:503,headers:retryAfter?{'Retry-After':'10'}:{}})},{eligible,deadline:Date.now()+deadline,signal,takeRetry:()=>budget,delay:async()=>{}});
   assert.equal(r.status,503);assert.equal(count,1);
 }
});

test('0.8.6 direct anime preflight uses a separate HEAD timeout and recovers from a transient failure, never from denial',async()=>{
 const {probeTimeout}=require('./resolver');assert.equal(probeTimeout({tyDirectMetadata:true}),3500);assert.equal(probeTimeout({tySubtitleProbe:true}),2200);
 const row={url:'https://fixture.example/video.mp4',quality:'720p',audioLanguages:['original'],_provider:'fixture/example'};
 for(const [failure,ok,attempts,status] of [[503,true,2,'METADATA_OK'],['EAI_AGAIN',true,2,'METADATA_OK'],[403,false,1,'ACCESS_DENIED'],[429,false,1,'THROTTLED'],[405,false,1,'HEAD_UNSUPPORTED'],[404,false,1,'NOT_FOUND'],['ENOTFOUND',false,1,'NETWORK_UNVERIFIED']]){
   let calls=0;
   const c=iso(async(url,opts)=>{
     assert.equal(url,row.url);assert.equal(opts.method,'HEAD');assert.equal(opts.tyDirectMetadata,true);assert(!opts.tySubtitleProbe);
     if(++calls===1){if(typeof failure==='string'){const e=Error('fixture');e.code=failure;throw e}return new Response(null,{status:failure})}
     return new Response(null,{status:200,headers:{'content-type':'video/mp4','content-length':'100'}});
   });
   Object.assign(c,{setTimeout,clearTimeout,TY_ANIME:true,TY_ORIGINAL_LANG:'ja',TY_VERIFY_CHILD:true,TY_HARD_DEADLINE:true,TY_DIRECT_DEADLINE:Date.now()+2000});
   c.tyAnimeStartChecks(row);const item=c.TY_ANIME_DIRECT.get(c.tySubtitleKey(row));await item.job;
   const r=await c.tyMerge([row],Date.now()+600);
   assert.equal(r.length,Number(ok),String(failure));assert.equal(calls,attempts);
   const audit=c.tyDirectAudit()[0];assert.equal(audit.status,status);assert.equal(audit.attempts,attempts);assert(!JSON.stringify(audit).includes('https://'));
 }
});

test('0.8.6 direct verification does not retry after deadline or accept non-video metadata',async()=>{
 const row={url:'https://fixture.example/video.mp4',_provider:'fixture/one'};
 let calls=0;const c=iso(async()=>{calls++;return new Response(null,{status:503})});
 c.TY_DIRECT_DEADLINE=Date.now()+100;assert.equal(await c.tyVerifyDirect(row),false);assert.equal(calls,1);
 const bad=iso(async()=>new Response(null,{status:200,headers:{'content-type':'text/html'}}));
 assert.equal(await bad.tyVerifyDirect(row),false);assert.equal(bad.tyDirectAudit()[0].status,'FORMAT_UNSUPPORTED');
});

test('0.8.6 provider diagnostics distinguish absent output from unsupported contracts and restricted optional modules without exposing messages',async()=>{
 const c=iso();const p={id:'fixture',source:'fixture',types:['tv']};
 c.TY_PACKED.fixture=function(module,exports,global,global2,window,req){module.exports.getStreams=async()=>{try{req('fs')}catch{};return {unexpected:true}}};
 let info={};assert.equal((await c.tyRun(p,['99','tv',1,1],()=>true,null,info)).length,0);
 assert.equal(info.unavailableModules.fs,1);assert.equal(info.stage,'COMPLETE');assert.equal(info.outputShape,'UNSUPPORTED');assert.equal(c.tyProviderStatus({...info,outcome:'empty'}),'FORMAT_UNSUPPORTED');
 c.TY_PACKED.fixture=function(module){module.exports.getStreams=async()=>[]};
 info={};await c.tyRun(p,['99','tv',1,1],()=>true,null,info);assert.equal(c.tyProviderStatus({...info,outcome:'empty'}),'NO_RESULT');
 c.TY_PACKED.fixture=function(module){module.exports.getStreams=async()=>{throw Error('private diagnostic text')}};
 info={};await assert.rejects(c.tyRun(p,['99','tv',1,1],()=>true,null,info));assert.equal(info.stage,'EXECUTE');assert(!JSON.stringify(info).includes('private diagnostic text'));
});

test('0.8.6 late anime classification interleaves eligible source groups without extra lanes, duplicate starts or denied providers',async()=>{
 const c=iso();Object.assign(c,{setTimeout,clearTimeout,TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_PROVIDER_LANES:4,TY_PROVIDER_EXTRA:0,TY_PROVIDER_EXPAND_MS:600,TY_SCAN_MS:500,TY_FAST_SCAN_MS:0,TY_FAST_TOTAL_MS:700});
 c.TY_LIST=[...['law','kaido','ace','loki','bogard','perona','bonclay','teach','shiki','kalgara','shanks','mihawk'].map(id=>({id,source:'izlelan',types:['tv']})),...['anthology_asyaanimeleri','anthology_seicode','anthology_diziwatch','anthology_animeprax'].map(id=>({id,source:'anthology',types:['tv'],group:'ANTHOLOGY_ANIME',anime:true}))];
 const started=[];let fired=false;
 c.tyRun=async p=>{started.push(p.id);if(!fired){fired=true;setTimeout(()=>{c.TY_ANIME=true;c.TY_ON_ANIME?.()},5)}await new Promise(r=>setTimeout(r,20));return []};
 await c.tyAll(['99','tv',1,1]);
 assert.deepEqual(started.slice(0,2),['law','kaido']);assert(started.slice(4,8).some(x=>x.startsWith('anthology_')));assert(started.slice(4,8).some(x=>!x.startsWith('anthology_')));assert(!started.includes('anthology_animeprax'));assert.equal(new Set(started).size,started.length);assert(c.TY_STATS.maxConcurrent<=4);
});

test('0.8.6 transport rejects misuse of direct metadata probe before any network access',async()=>{
 const {safeFetch}=require('./resolver');
 await assert.rejects(safeFetch('https://fixture.example/video.mp4',{method:'GET',tyDirectMetadata:true}),/probe conflict/);
 await assert.rejects(safeFetch('https://fixture.example/video.mp4',{method:'HEAD',tyDirectMetadata:true,tySubtitleProbe:true}),/probe conflict/);
});
test('0.8.6 standard Headers objects preserve comparison and permitted delivery metadata without widening the delivery allowlist',()=>{
 const c=iso();c.Headers=Headers;
 const one={url:'https://fixture.example/a.mp4',headers:new Headers({'Accept':'video/mp4','Referer':'https://fixture.example/one'})};
 const two={url:one.url,headers:new Headers({'Accept':'video/mp4','Referer':'https://fixture.example/two'})};
 assert.notEqual(c.tyHeaderKey(one),c.tyHeaderKey(two));assert.equal(c.tyHeaders(one).accept,'video/mp4');
 const {normalize,discoveryTransient}=require('./resolver');
 const normalized=normalize({...one,headers:new Headers({...Object.fromEntries(one.headers),Cookie:'fixture-secret',Authorization:'Bearer fixture-secret'})});
 assert.equal(normalized.headers.accept,'video/mp4');assert(!('cookie' in normalized.headers));assert(!('authorization' in normalized.headers));
 assert.equal(discoveryTransient(null,Object.assign(Error('synthetic abort'),{name:'AbortError',cause:{name:'TimeoutError'}})),'TIMEOUT');
 assert.equal(discoveryTransient(null,Object.assign(Error('synthetic cancellation'),{name:'AbortError',cause:{name:'AbortError'}})),null);
});

test('0.8.7 Law then AsyaAnimeleri win equivalent eligible anime profiles; language and subtitle safety remain',()=>{
 const c=iso();Object.assign(c,{TY_ANIME:true,TY_ORIGINAL_LANG:'ja'});
 const profile=(id,h,lang='ja',sub=1)=>({s:{url:'https://fixture.example/'+id+'.m3u8',_provider:id},video:[{res:'1920x'+h}],audioTracks:[{lang}],subtitles:sub});
 const law=profile('izlelan/law',720),asya=profile('anthology/anthology_asyaanimeleri',720),kaido=profile('izlelan/kaido',2160),ace=profile('izlelan/ace',2160);
 assert(c.tyCompareProfiles(law,asya)<0);assert(c.tyCompareProfiles(asya,kaido)<0);
 assert(c.tyCompareProfiles(kaido,ace)<0);assert(c.tyCompareProfiles(profile('izlelan/kaido',480,'ja',0),ace)<0);
 assert(c.tyCompareProfiles(ace,profile('izlelan/law',720,'en'))<0);
 assert(c.tyCompareProfiles(kaido,profile('izlelan/law',720,'ja',0))<0);
});

test('0.8.7 verified non-Ace HLS wins globally and never imports optional Ace video/audio/subtitles',async()=>{
 for(const anime of [false,true]){
  const c=iso(async(url,opt)=>{assert(url.endsWith('/v1/mix'));return{ok:true,json:async()=>({key:'a'.repeat(48)})}});
  Object.assign(c,{TY_ANIME:anime,TY_ORIGINAL_LANG:anime?'ja':'en',TY_HARD_DEADLINE:true,TY_VERIFY_CHILD:true,TY_READY_ONLY:true});
  const make=(id,h)=>{const root='https://fixture.example/'+id+'/';const s={url:root+'master.m3u8',_provider:'izlelan/'+id,editionId:'same-cut',audioLanguage:anime?'ja':'en',subtitles:[{url:root+'tr.vtt',lang:'tr'}]};return {s,master:true,video:[{url:root+'video.m3u8',res:h===720?'1280x720':'3840x2160',group:'a',timeline:[4,8]}],audio:[{url:root+'original.m3u8',lang:anime?'ja':'en',group:'a',timeline:[4,8]},...(id==='ace'?[{url:root+'dub.m3u8',lang:'tr',group:'a',timeline:[4,8]}]:[])],subtitles:[],captions:[]}};
  const ace=make('ace',2160),perona=make('perona',720);
  for(const g of [ace,perona])c.TY_PROBE_OK.set(g.s.url+'|'+c.tyHeaderKey(g.s),g);
  const rows=await c.tyMerge([ace.s,perona.s],Date.now()+600);
  assert.equal(rows.length,1);assert.equal(c.TY_SELECTED_PROVIDER,'izlelan/perona');
  assert(c.TY_SELECTED_PAYLOAD.videos.every(v=>v.url.includes('/perona/')));
  assert(c.TY_SELECTED_PAYLOAD.audio.every(a=>a.url.includes('/perona/')));
  assert(!rows[0].subtitles.some(a=>a.url.includes('/ace/')));
  assert(c.TY_INVENTORY.some(g=>g.provider==='izlelan/ace'));
  // A failed/missing competing preflight does not ban Ace outright.
  c.TY_PROBE_OK.delete(perona.s.url+'|'+c.tyHeaderKey(perona.s));
  const fallback=await c.tyMerge([ace.s,perona.s],Date.now()+600);
  assert.equal(fallback.length,1);assert.equal(c.TY_SELECTED_PROVIDER,'izlelan/ace');
 }
});

test('0.8.7 non-Ace verified direct and plain HLS alternatives beat Ace generated profiles; denied alternatives do not',async()=>{
 for(const kind of ['direct','hls','denied']){
  const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix'))return{ok:true,json:async()=>({key:'a'.repeat(48)})};
   assert.equal(opt.method,'HEAD');return new Response(null,{status:kind==='denied'?403:200,headers:{'content-type':'video/mp4'}});
  });
  Object.assign(c,{TY_ORIGINAL_LANG:'en',TY_HARD_DEADLINE:true,TY_VERIFY_CHILD:true,TY_READY_ONLY:true,setTimeout,clearTimeout});
  const ace={url:'https://fixture.example/ace/master.m3u8',_provider:'izlelan/ace',audioLanguage:'en'};
  const alt={url:'https://fixture.example/perona/480.'+(kind==='hls'?'m3u8':'mp4'),_provider:'izlelan/perona',audioLanguage:kind==='hls'?undefined:'en',quality:'480p'};
  c.TY_PROBE_OK.set(ace.url+'|'+c.tyHeaderKey(ace),{s:ace,master:true,video:[{url:'https://fixture.example/ace/video.m3u8',res:'3840x2160',group:'a',timeline:[4,8]}],audio:[{url:'https://fixture.example/ace/audio.m3u8',lang:'en',group:'a',timeline:[4,8]}],subtitles:[],captions:[]});
  if(kind==='hls')c.TY_PROBE_OK.set(alt.url+'|'+c.tyHeaderKey(alt),{s:alt,master:false,video:[{url:alt.url,res:'854x480',timeline:[4,8]}],audio:[],subtitles:[],captions:[]});
  else{c.tyStartAlternativeDirectChecks([ace,alt]);await new Promise(r=>setImmediate(r))}
  const rows=await c.tyMerge([ace,alt],Date.now()+900);
  assert.equal(rows.length,1);assert.equal(c.TY_SELECTED_PROVIDER,kind==='denied'?'izlelan/ace':'izlelan/perona');
  if(kind!=='denied')assert.equal(rows[0].url,alt.url);
 }
});

test('0.8.7 complete Ace checkpoint cannot end the scan early or supersede a later verified alternative',async()=>{
 const c=iso();Object.assign(c,{setTimeout,clearTimeout,TY_HARD_DEADLINE:true,TY_ADAPTIVE:true,TY_PROVIDER_LANES:2,TY_PROVIDER_EXTRA:1,TY_PROVIDER_EXPAND_MS:15,TY_SCAN_MS:220,TY_FAST_SCAN_MS:220,TY_FAST_TOTAL_MS:900,TY_CHECKPOINT_START_MS:15,TY_CHECKPOINT_STEP_MS:15,TY_ORIGINAL_LANG:'en'});
 c.TY_LIST=['ace','perona','slow'].map(id=>({id,types:['movie'],source:'izlelan'}));
 c.tyRun=async p=>{if(p.id==='slow')return new Promise(()=>{});if(p.id==='perona')await new Promise(r=>setTimeout(r,65));return [{url:'https://fixture.example/'+p.id+'.m3u8',_provider:'izlelan/'+p.id}]};
 c.TY_PROGRESS=()=>vm.runInContext("TY_PROBE_OK.set('verified',{video:[],audio:[],subtitles:[]})",c);
 const saved=[];c.TY_SAVE_CHECKPOINT=(r,p)=>saved.push({url:r.url,ace:p.aceFallback});
 c.tyMerge=async rows=>{
   const best=rows.find(r=>r._provider==='izlelan/perona')||rows[0],ace=best._provider==='izlelan/ace';
   c.TY_SELECTED_PROVIDER=best._provider;c.TY_MIX_STATS={qualities:ace?[720,1080,2160]:[720],languages:ace?['en','tr']:['en']};
   c.TY_SELECTED_PAYLOAD={videos:(ace?[720,1080,2160]:[720]).map(h=>({res:'1280x'+h})),audio:ace?[{lang:'en'},{lang:'tr'}]:[{lang:'en'}],subtitles:[]};
   return [{...best,subtitles:Array.from({length:ace?4:0},(_,i)=>({url:'https://fixture.example/'+i+'.vtt'}))}];
 };
 const result=await c.tyAll(['99','movie']);assert.equal(result[0]._provider,'izlelan/perona');
 assert(saved.some(x=>x.ace));assert.equal(saved.at(-1).ace,false);assert.notEqual(c.TY_STATS.phase,'early-complete');
});

test('0.8.7 cache does not pin Ace fallback or Ace-dependent composite',()=>{
 const {cacheTTL}=require('./resolver');const stream={url:'https://fixture.example/master.m3u8'};
 assert.equal(cacheTTL({stream,stats:{selectedProvider:'izlelan/ace'}}),0);
 assert.equal(cacheTTL({stream,stats:{selectedProvider:'izlelan/perona',selectedParts:{video:[{providers:['izlelan/ace']}]}}}),0);
 assert.equal(cacheTTL({stream,stats:{selectedProvider:'izlelan/perona'}}),600000);
});
