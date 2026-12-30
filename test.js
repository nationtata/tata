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
 const c=iso();assert.equal(c.TY_LIST.length,83);
 assert.equal(c.tyOrder('movie').length,79);
 assert.equal(c.tyOrder('tv').length,77);
 assert.equal(new Set(c.TY_LIST.map(x=>x.url)).size,83);
 assert.equal(c.tyParse('1396','tv',null,null),null);
 assert.deepEqual([...c.tyParse('tv:1396:2:3')],['1396','tv',2,3]);
 assert.deepEqual([...c.tyParse('1396','series',0,2)],['1396','tv',0,2]);
 assert.throws(()=>c.tyLoad({id:'changed',sha256:'mismatch'},'throw Error()'),/doğrulanamadı/);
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
 c.TY_LIST=[];
 for(const [i,res,lang] of [[1,'1920x1080','tr'],[2,'1280x720','en'],[3,'640x360','de']]){
  const root='https://cdn'+i+'.example/';
  const stream={url:root+'master.m3u8',quality:res.split('x')[1]+'p',subtitles:[{url:'https://cdn.example/s.vtt',lang:'tr'},{url:root+'u.vtt',lang}]};
  const src='module.exports.getStreams=async function(id,t,s,e){return id==="99"&&t==="tv"&&s===1&&e===3?['+JSON.stringify(stream)+']:[]}';
  const url=root+'code.js';fixture[url]=src;
  c.TY_LIST.push({id:'p'+i,source:i===1?'anthology':'izlelan',types:['tv'],url,sha256:hash(src)});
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
 assert.equal(packed.ids.length,83);
 const nativeCode=require('./server').buildLocalCode(packed);
 for(const id of packed.ids)assert(nativeCode.includes('TY_PACKED['+JSON.stringify(id)+']'));
 const ctx=iso();
 vm.runInContext(packed.js,ctx);ctx.TY_LOCAL=true;ctx.TMDB_API_KEY='fixture-local-only';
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
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;
 for(const p of c.TY_LIST){
  c.TY_PACKED[p.id]=(module)=>{module.exports.getStreams=async()=>{
    called.push(p.id);
    if(p.id!=='setfilmizle'&&p.id!=='bonclay')return [];
    const root='https://'+p.id+'.example/';
    const lang=p.id==='setfilmizle'?'tr':'en';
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
 assert.equal(called.length,79);
 assert.equal(new Set(called).size,79);
 assert.equal(c.TY_STATS.attempted,79);
 assert.equal(c.TY_STATS.matched,2);
 assert.equal(rows.length,1);
 assert.equal(rows[0].subtitles.length,1);
 assert.equal(c.TY_MIX_STATS.video,3);
 assert.equal(c.TY_MIX_STATS.audio,2);
 assert.equal(c.TY_MIX_STATS.subtitles,1);
 called.length=0;
 await c.module.exports.getStreams('99','tv',2,1);
 assert.equal(called.length,77);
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
 c.TY_LIST=[{id:'first',source:'anthology',types:['tv']},{id:'late',source:'izlelan',types:['tv']}];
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
 const mix={videos:[{url:'https://fixture.example/720.m3u8',res:'1280x720'},{url:'https://fixture.example/1080.m3u8',res:'1920x1080'},{url:'https://fixture.example/2160.m3u8',res:'3840x2160'}],audio:[{url:'https://fixture.example/en.m3u8',lang:'en',name:'Orijinal (İngilizce)'},{url:'https://fixture.example/tr.m3u8',lang:'tr',name:'Türkçe Dublaj'}],subtitles:[{url:'https://fixture.example/sub.m3u8',lang:'tr',name:'Türkçe'}]};
 const lookup=createLookup(async(args,progress)=>{
   started++;progress(source,()=>{});
   await new Promise(r=>setTimeout(r,50));return {stream:source,mix,stats:{attempted:79,matched:10}};
 });
 process.env.TY_EARLY_MS='0';t.after(()=>delete process.env.TY_EARLY_MS);
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const base='http://127.0.0.1:'+srv.address().port;
 const ctx=vm.createContext({module:{exports:{}},fetch,console});
 vm.runInContext(code,ctx);ctx.TY_API=base+'/api/5/';
 const r=await ctx.module.exports.getStreams('99','movie');
 assert.equal(r.length,1);assert.notEqual(r[0].url,source.url);assert.equal(started,1);
 const master=await (await fetch(base+new URL(r[0].url).pathname)).text();
 assert.match(master,/3840x2160/);assert.match(master,/1280x720/);assert.match(master,/NAME="Türkçe Dublaj"/);assert.match(master,/NAME="Orijinal \(İngilizce\)"/);assert.match(master,/TYPE=SUBTITLES/);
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
 assert.equal((body.match(/NAME="Türkçe Dublaj"/g)||[]).length,2);
 assert.equal((body.match(/NAME="Orijinal \(İngilizce\)"/g)||[]).length,2);
 assert.match(body,/RESOLUTION=1920x2160[^\n]+AUDIO="a1",SUBTITLES="s1"/);
 const noDub2160=c.tyNativeProfile({s:{url:root+'master.m3u8'},master:true,video,audio:audio.filter(a=>a.group!=='b'||a.lang==='en'),subtitles,captions:[]});
 assert.equal(noDub2160.videos.length,2);assert(!compose(noDub2160).includes('1920x2160'));
});
test('Explicit Korean muxed metadata can label original in-band audio; unknown remains unknown',()=>{
 const c=iso();c.TY_ORIGINAL_LANG='ko';
 const g={s:{url:'https://fixture.example/media.m3u8',audioLanguage:'ko'},master:false,video:[{url:'https://fixture.example/media.m3u8',res:'1280x720'}],audio:[],subtitles:[],captions:[]};
 const p=c.tyNativeProfile(g);
 assert.match(compose(p),/NAME="Orijinal \(Korece\)"/);assert.equal(p.audio[0].inband,true);assert(!compose(p).includes('URI='));
 assert.equal(c.tyNativeProfile({...g,s:{url:g.s.url}}),null);
 const known={s:g.s,video:g.video,audioTracks:[{lang:'ko'}],subtitles:1};
 const higherUnknown={s:{url:g.s.url},video:[{res:'1920x1080'}],audioTracks:[],subtitles:1};
 assert(c.tyCompareProfiles(known,higherUnknown)<0);
});
test('Failed rendition and failed dub are excluded from verified master',async()=>{
 const c=iso(async(url)=>{
 const text=url.endsWith('master.m3u8')?'#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="en",NAME="English",URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="tr",NAME="Turkish",URI="tr.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=950000,RESOLUTION=1280x720,AUDIO="a"\n720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1950000,RESOLUTION=1920x1080,AUDIO="a"\n1080.m3u8':url.endsWith('tr.m3u8')||url.endsWith('1080.m3u8')?'<html>not found</html>':'#EXTM3U\n#EXTINF:4,\nfixture.ts\n#EXT-X-ENDLIST';
 return {ok:true,text:async()=>text};
 });
 c.TY_VERIFY_CHILD=true;c.TY_ORIGINAL_LANG='en';
 const g=await c.tyProbeHls({url:'https://fixture.example/master.m3u8'});
 assert.equal(g.video.length,1);assert.equal(g.audio.length,1);
 const p=c.tyNativeProfile(g);assert(!compose(p).includes('Türkçe Dublaj'));assert(!compose(p).includes('1920x1080'));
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
 const master=compose(saved);assert.match(master,/NAME="Orijinal \(İngilizce\)"/);assert.match(master,/NAME="Türkçe Dublaj"/);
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

test('Signal-like title preserves verified Korean audio instead of higher unknown or known English',async()=>{
 const root='https://fixture.example/',vod='#EXTM3U\n#EXTINF:4,\ncolor1.ts\n#EXTINF:4,\ncolor2.ts\n#EXT-X-ENDLIST';
 const fixture={[root+'ko.m3u8']:vod,[root+'unknown.m3u8']:vod,[root+'english.m3u8']:vod};
 let saved;
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){saved=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
  return {ok:true,text:async()=>fixture[url]};
 });
 c.TY_VERIFY_CHILD=true;c.TY_ORIGINAL_LANG='ko';
 const streams=[{url:root+'unknown.m3u8',quality:'1080p'},{url:root+'english.m3u8',quality:'2160p',audioLanguage:'en'},{url:root+'ko.m3u8',quality:'720p',audioLanguage:'ko',subtitles:[{url:root+'caption.vtt',languageCode:'tr'}]}];
 const r=await c.tyMerge(streams,Infinity);
 assert.equal(r.length,1);assert(saved);assert(saved.videos.every(v=>v.url===root+'ko.m3u8'));
 assert.equal(saved.audio.length,1);assert.equal(saved.audio[0].lang,'ko');assert.equal(saved.audio[0].name,'Orijinal (Korece)');
 assert.equal(r[0].subtitles.length,1);assert.equal(c.TY_COVERAGE.originalVerified,true);assert.equal(c.TY_COVERAGE.turkishAudio,false);
 assert(c.TY_COVERAGE.unmergedQualities.includes(1080));assert(c.TY_COVERAGE.unmergedQualities.includes(2160));
});
test('Known wrong-language-only sources do not return a fake original',async()=>{
 const c=iso(async()=>({ok:true,text:async()=> '#EXTM3U\n#EXTINF:4,\ncolor.ts\n#EXT-X-ENDLIST'}));
 c.TY_VERIFY_CHILD=true;c.TY_ORIGINAL_LANG='ko';
 assert.equal((await c.tyMerge([{url:'https://fixture.example/en.m3u8',quality:'1080p',audioLanguage:'en'}],Infinity)).length,0);
});
test('HTTP 200 polling resumes identical in-flight job and serves finished cache without second search',async t=>{
 const {createLookup}=require('./resolver');let finish,started=0;
 const source={url:'https://fixture.example/movie.m3u8',isHls:true};
 const lookup=createLookup(async()=>{started++;return new Promise(r=>{finish=r})});
 const srv=http.createServer((req,res)=>handler(req,res,lookup));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const url='http://127.0.0.1:'+srv.address().port+'/api/5/movie/99.json';
 const first=await fetch(url);assert.equal(first.status,200);const a=await first.json();assert(a.pending);
 const second=await fetch(url);assert.equal(second.status,200);const b=await second.json();assert.equal(a.ticket,b.ticket);assert.equal(started,1);
 finish({stream:source});await lookup(['99','movie',null,null]);
 const final=await (await fetch(url)).json();assert.equal(final.pending,undefined);assert.equal(final.streams[0].url,source.url);assert.equal(started,1);
});
test('New client accepts HTTP 200 even if bridge omits ok flag',async()=>{
 let count=0;
 const c=vm.createContext({module:{exports:{}},console,fetch:async()=>{
  count++;return {status:200,json:async()=>count===1?{ticket:'a'.repeat(48),pending:true}:{streams:[{url:'https://fixture.example/master.m3u8'}]}};
 }});
 vm.runInContext(code,c);const r=await c.module.exports.getStreams('99','movie');assert.equal(r.length,1);assert.equal(count,2);
});
test('Independently declared HLS audio can join the picture plan without guessing its language',async()=>{
 const root='https://fixture.example/',vod='#EXTM3U\n#EXTINF:4,\ncolor1.ts\n#EXTINF:4,\ncolor2.ts\n#EXT-X-ENDLIST';
 const fixture={[root+'ko.m3u8']:vod,[root+'dub.m3u8']:vod};
 let saved;const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){saved=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
  if(!fixture[url])throw Error('unexpected test url');return {ok:true,text:async()=>fixture[url]};
 });
 c.TY_ORIGINAL_LANG='ko';c.TY_VERIFY_CHILD=true;
 const r=await c.tyMerge([{url:root+'ko.m3u8',quality:'720p',audioLanguage:'ko',audioTracks:[{url:root+'dub.m3u8',language:'tr'},{url:root+'not-hls.m4a',language:'en'}]}],Infinity);
 assert.equal(r.length,1);assert(saved);assert.equal(saved.audio.length,2);assert(saved.audio.some(a=>a.lang==='ko'&&a.inband));assert(saved.audio.some(a=>a.lang==='tr'&&a.url===root+'dub.m3u8'));
});

test('Exact TMDB/IMDb identity, film type and episode are required',()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','tv',2,1]);
 const base='https://fixture.example/';
 const row={url:base+'a.m3u8',tmdbId:123,mediaType:'tv',season:2,episode:1};
 assert.equal(gate.classify('p',row).status,'verified');
 for(const bad of [{...row,tmdbId:124},{...row,season:1},{...row,episode:2},{...row,mediaType:'movie'},{...row,metadata:{episode:9}}])assert.equal(gate.classify('p',bad).status,'mismatch');
 assert.equal(gate.classify('p',{url:row.url,title:'Nearly the same title'}).status,'unverified');
 assert.equal(gate.classify('p',{url:row.url,tmdbId:123,mediaType:'tv'}).status,'unverified');
});
test('Only exact ID-linked playback response graph qualifies; fuzzy searches and other episodes do not',()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','tv',2,1]);
 const body=x=>Buffer.from(JSON.stringify(x));
 gate.record('p','https://api.themoviedb.org/3/tv/123/external_ids','https://api.themoviedb.org/3/tv/123/external_ids',body({id:123,imdb_id:'tt1234567'}),200);
 gate.record('p','https://fixture.example/vs/tt1234567/s2/e01','https://fixture.example/vs/tt1234567/s2/e01',body({streams:[{embed:'https://embed.example/abc'}],recommendations:[{url:'https://fixture.example/wrong.m3u8'}]}),200);
 gate.record('p','https://embed.example/abc','https://embed.example/abc',body({sources:[{file:'https://media.example/correct.m3u8'}]}),200);
 gate.record('p','https://fixture.example/vs/tt1234567/s1/e01','https://fixture.example/vs/tt1234567/s1/e01',body({streams:[{url:'https://media.example/wrong-episode.m3u8'}]}),200);
 gate.record('p','https://fixture.example/search?q=similar-title','https://fixture.example/search?q=similar-title',body({streams:[{url:'https://media.example/fuzzy.m3u8'}]}),200);
 assert.equal(gate.classify('p',{url:'https://media.example/correct.m3u8'}).status,'verified');
 for(const url of ['https://fixture.example/wrong.m3u8','https://media.example/wrong-episode.m3u8','https://media.example/fuzzy.m3u8'])assert.notEqual(gate.classify('p',{url}).status,'verified');
});
test('Different movie sequel is rejected even if its display title is similar',()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','movie',null,null]);const root='https://fixture.example/';
 const b=Buffer.from(JSON.stringify({streams:[{tmdbId:124,mediaType:'movie',url:root+'wrong.m3u8'},{tmdbId:123,mediaType:'movie',url:root+'right.m3u8'}]}));
 gate.record('p',root+'api?tmdbId=123&type=movie',root+'api?tmdbId=123&type=movie',b,200);
 assert.equal(gate.classify('p',{url:root+'wrong.m3u8'}).status,'mismatch');
 assert.equal(gate.classify('p',{url:root+'right.m3u8'}).status,'verified');
});
test('POST lookup with namespaced identity and exact episode is supported',()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','tv',2,1]);const root='https://fixture.example/';
 const data=Buffer.from(JSON.stringify({streams:[{url:root+'good.m3u8'}]}));
 gate.record('p',root+'api',root+'api',data,200,JSON.stringify({tmdbId:123,mediaType:'tv',season:2,episode:1}));
 assert.equal(gate.classify('p',{url:root+'good.m3u8'}).status,'verified');
});
test('Client prioritizes explicit TMDB ID and rejects contradictory episode input',async()=>{
 const seen=[];const c=vm.createContext({module:{exports:{}},console,fetch:async url=>{seen.push(url);return {status:200,json:async()=>({streams:[]})}}});
 vm.runInContext(code,c);
 await c.module.exports.getStreams({id:'999',tmdbId:'123',mediaType:'tv',season:2,episode:1});
 assert(seen[0].endsWith('/tv/123/2/1.json'));
 seen.length=0;assert.equal((await c.module.exports.getStreams('123:1:1','tv',2,1)).length,0);assert.equal(seen.length,0);
});

test('Provider-reported opaque URLs survive; explicit contradictory identities do not',()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','tv',2,1]);
 const opaque={url:'https://fixture.example/movie/storage.m3u8?s=9&e=7'};
 assert.equal(gate.classify('p',opaque).status,'unverified');
 assert.equal(gate.accepts('p',opaque),true);
 assert.equal(gate.verify('p',opaque),true);
 assert.equal(gate.verify('p',{...opaque,tmdbId:123,mediaType:'tv',season:2,episode:1}),true);
 assert.equal(gate.verify('p',{...opaque,tmdbId:124}),false);
 assert.equal(gate.verify('p',{...opaque,episode:2}),false);
 assert.equal(gate.stats.accepted,2);assert.equal(gate.stats.providerReported,1);
 assert.equal(gate.stats.verified,1);assert.equal(gate.stats.mismatch,2);
});
test('An explicit wrong-episode playback chain cannot be rescued by positive evidence',()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','tv',2,1]);
 const root='https://fixture.example/';
 const bad=root+'tmdb/tv/123/s1/e1',good=root+'tmdb/tv/123/s2/e1',embed=root+'embed/opaque',url=root+'media/opaque.m3u8';
 const record=(from,streams)=>gate.record('p',from,from,Buffer.from(JSON.stringify({streams})),200);
 record(good,[{embed}]);record(bad,[{embed}]);record(embed,[{file:url}]);
 assert.equal(gate.classify('p',{url,tmdbId:123,mediaType:'tv',season:2,episode:1}).status,'mismatch');
 assert.equal(gate.accepts('p',{url}),false);
 // Unrelated provider's opaque stream is not contaminated by the other trace.
 assert.equal(gate.accepts('other',{url}),true);
});
test('Full first scan preserves both provider inventories and merges compatible renditions',async()=>{
 const {createIdentity}=require('./identity');const gate=createIdentity(['123','tv',2,1]);
 const items=[],fixture={},calls=[],progress=[];let mix;
 const c=iso(async(url,opt)=>{
  if(url.endsWith('/v1/mix')){mix=JSON.parse(opt.body);return {ok:true,json:async()=>({key:'a'.repeat(48)})}}
  assert(url in fixture,url);return {ok:true,text:async()=>fixture[url]};
 });
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;c.AbortController=AbortController;
 c.TY_SCAN=true;c.TY_SCAN_MS=1500;c.TY_VERIFY_CHILD=true;c.TY_ORIGINAL_LANG='ja';
 c.TY_IDENTITY_CHECK=(p,s)=>gate.verify(p,s);c.TY_IDENTITY_PRECHECK=(p,s)=>gate.accepts(p,s);
 c.TY_PROGRESS=rows=>progress.push(rows.map(s=>s.url));
 const media='#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n2.ts\n#EXT-X-ENDLIST';
 for(const [id,source,lang,res,episode] of [['a','izlelan','ja','1920x1080',null],['b','anthology','tr','1280x720',null],['bad','izlelan','tr','3840x2160',2]]){
  const root='https://'+id+'.example/';
  const stream={url:root+'master.m3u8',quality:res.split('x')[1]+'p',...(episode?{tmdbId:123,mediaType:'tv',season:2,episode}:{}),subtitles:[{url:root+'tr.vtt',lang:'tr'}]};
  items.push({id,source,types:['tv']});
  c.TY_PACKED[id]=m=>{m.exports.getStreams=async(...args)=>{calls.push(args);return [stream]}};
  fixture[stream.url]='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="'+lang+'",NAME="'+lang+'",URI="a.m3u8"\n#EXT-X-STREAM-INF:RESOLUTION='+res+',BANDWIDTH=950000,AUDIO="a"\nv.m3u8';
  fixture[root+'v.m3u8']=fixture[root+'a.m3u8']=media;
 }
 c.TY_LIST=items;
 const rows=await c.module.exports.getStreams('123','tv',2,1);
 assert.equal(calls.length,3);for(const args of calls)assert.deepEqual(args,['123','tv',2,1]);
 assert.equal(rows.length,1);assert.equal(c.TY_STATS.rawMatchedUrls,3);assert.equal(c.TY_STATS.urls,2);
 assert.equal(gate.stats.providerReported,2);assert.equal(gate.stats.mismatch,1);
 assert(progress.every(batch=>batch.every(url=>!url.includes('bad.example'))));
 assert(mix);assert.equal(mix.videos.length,2);assert.equal(mix.audio.length,2);
 assert(rows[0].subtitles.every(s=>!s.url.includes('bad.example')));
});

// Nuvio's QuickJS bridge exposes entries()/forEach() but no Symbol.iterator.
class NativeSearchParams {
 constructor(init){this.params=new URLSearchParams(init)}
 get(k){return this.params.get(k)}
 entries(){return Array.from(this.params.entries())}
 forEach(fn){this.params.forEach(fn)}
}
class NativeURL extends URL {
 get searchParams(){return new NativeSearchParams(super.search)}
}

test('0.7 device-native plugin passes the original identity to both providers and composes all compatible tracks on its first call',async()=>{
 const {localCode}=require('./server');
 const fixture={},calls=[],posts=[];let lookupCalls=0;
 const c=vm.createContext({module:{exports:{}},URL:NativeURL,URLSearchParams:NativeSearchParams,console,AbortController,setTimeout,clearTimeout,
  TMDB_API_KEY:'fixture-local-key',SCRAPER_SETTINGS:{private:'fixture-do-not-copy'},
  fetch:async(url,opts)=>{
   if(url.includes('/api/5/')){lookupCalls++;throw Error('Must not do server lookup')}
   if(url.endsWith('/v1/mix')){
    const payload=JSON.parse(opts.body);posts.push(payload);compose(payload);
    assert(!opts.body.includes('fixture-local-key'));assert(!opts.body.includes('fixture-do-not-copy'));
    return {ok:true,json:async()=>({key:'a'.repeat(48)})};
   }
   assert(url in fixture,url);
   return {ok:true,status:200,url,headers:{get:()=> 'application/vnd.apple.mpegurl'},text:async()=>fixture[url]};
  }
 });
 vm.runInContext(localCode,c);
 c.TY_SCAN_MS=1000;
 const media='#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n2.ts\n#EXT-X-ENDLIST';
 const items=[];
 for(const [id,source,lang,res] of [['a','izlelan','en','1920x1080'],['b','anthology','tr','1280x720']]){
  const root='https://'+id+'.example/';
  items.push({id,source,types:['tv']});
  const row={url:root+'master.m3u8',quality:res.split('x')[1]+'p',originalLanguage:'en',imdbId:'tt33333333',season:1,episode:1,mediaType:'tv',
   subtitles:[{url:root+'tr.vtt',language:'tr'},{url:root+'other.vtt',language:'en'}]};
  c.TY_PACKED[id]=(m,e,g)=>{
   assert.equal(g.SCRAPER_ID,id);assert.equal(g.TMDB_API_KEY,'fixture-local-key');assert.equal(Object.keys(g.SCRAPER_SETTINGS).length,0);
   m.exports.getStreams=async(...args)=>{calls.push(args);return [row]};
  };
  fixture[row.url]='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="'+lang+'",NAME="'+lang+'",URI="audio.m3u8"\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="tr",NAME="Turkish",URI="embedded.m3u8"\n#EXT-X-STREAM-INF:RESOLUTION='+res+',BANDWIDTH=950000,AUDIO="a",SUBTITLES="s"\nv.m3u8';
  fixture[root+'audio.m3u8']=fixture[root+'v.m3u8']=fixture[root+'embedded.m3u8']=media;
 }
 items.push({id:'wrong',source:'izlelan',types:['tv']});
 c.TY_PACKED.wrong=m=>{m.exports.getStreams=async()=>[{url:'https://wrong.example/other.m3u8',imdbId:'tt99999999',season:1,episode:1,mediaType:'tv'}]};
 c.TY_LIST=items;
 const rows=await c.module.exports.getStreams('tt33333333','tv',1,1);
 assert.equal(rows.length,1);assert.equal(lookupCalls,0);assert.equal(calls.length,2);
 for(const args of calls)assert.deepEqual(args,['tt33333333','tv',1,1]);
 assert(posts.length);const final=posts.at(-1);
 assert.deepEqual([...new Set(final.videos.map(x=>x.res))].sort(),['1280x720','1920x1080']);
 assert.deepEqual([...new Set(final.audio.map(a=>a.lang))].sort(),['en','tr']);
 assert.equal(final.subtitles.length,2);assert.equal(rows[0].subtitles.length,2);
 assert(rows[0].subtitles.every(s=>s.language==='tr'));assert(!JSON.stringify(final).includes('wrong.example'));
 assert.equal(rows[0].title,'Tek Yayın');assert.equal(rows[0].quality,undefined);
});

test('0.7 manifest and bounded metadata composer are available without changing old manifest',async t=>{
 const srv=http.createServer((req,res)=>handler(req,res,async()=>{throw Error('No provider search expected')}));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
 const root='http://127.0.0.1:'+srv.address().port;
 const old=await (await fetch(root+'/v62/manifest.json')).json();
 const m=await (await fetch(root+'/v71/manifest.json')).json();
 assert.equal(old.version,'0.6.2');assert.equal(m.version,'0.7.1');assert.equal(m.name,'Tek Yayın');
 const js=await (await fetch(root+'/v71/'+m.scrapers[0].filename)).text();
 assert(js.includes('Tek Yayın 0.7.1'));assert(js.includes('"kuma"'));assert(js.includes('"anthology_plus"'));
 const payload={videos:[{url:'https://fixture.example/v.m3u8',res:'1920x1080'}],audio:[],subtitles:[]};
 const post=obj=>fetch(root+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)});
 const r=await post(payload);assert.equal(r.status,200);
 const key=(await r.json()).key;
 const pl=await (await fetch(root+'/v1/play/'+key+'.m3u8')).text();
 assert.match(pl,/1920x1080/);assert.equal((await post({videos:[{url:'https://localhost/private.m3u8'}],audio:[]})).status,400);
 assert.equal((await fetch(root+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:' '.repeat(160001)})).status,413);
});

test('0.7 direct Turkish subtitle advertised by HLS is preserved as a selectable external file',async()=>{
 const root='https://fixture.example/';
 const c=iso(async(url,opt)=>{
   if(url.endsWith('/v1/mix'))return {ok:true,json:async()=>({key:'b'.repeat(48)})};
   if(url.endsWith('/master.m3u8'))return {ok:true,text:async()=> '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="tr",NAME="Turkish",URI="tr.vtt"\n#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=1280x720,SUBTITLES="s"\nv.m3u8'};
   if(url.endsWith('/v.m3u8'))return {ok:true,text:async()=> '#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n2.ts\n#EXT-X-ENDLIST'};
   assert.fail('Raw subtitle is not parsed as media playlist: '+url);
 });
 c.TY_LOCAL=true;c.TY_VERIFY_CHILD=true;c.TY_ORIGINAL_LANG='en';
 const result=await c.tyMerge([{url:root+'master.m3u8',audioLanguage:'en'}],Infinity);
 assert.equal(result.length,1);assert.equal(result[0].subtitles[0].url,root+'tr.vtt');
});

test('Nuvio non-iterable URL query and form metadata preserve exact ID checks',()=>{
 const fs=require('node:fs');
 const ctx=vm.createContext({module:{exports:{}},URL:NativeURL,URLSearchParams:NativeSearchParams,Buffer});
 vm.runInContext(fs.readFileSync(__dirname+'/identity.js','utf8'),ctx);
 const gate=ctx.module.exports.createIdentity(['123','tv',2,1]);
 assert.equal(gate.classify('p',{url:'https://fixture.example/a.m3u8?TMDB_ID=999&media_type=tv&season=2&episode=1'}).status,'mismatch');
 assert.equal(gate.classify('p',{url:'https://fixture.example/a.m3u8?TMDB_ID=123&media_type=tv&season=2&episode=1'}).status,'verified');
 assert.equal(gate.classify('p',{url:'https://fixture.example/opaque.m3u8'}).status,'unverified');
 assert.equal(gate.verify('p',{url:'https://fixture.example/opaque.m3u8'}),true);
 gate.record('p','https://fixture.example/api','https://fixture.example/api',Buffer.from(JSON.stringify({streams:[{file:'https://fixture.example/linked.m3u8'}]})),200,'tmdbId=123&mediaType=tv&season=2&episode=1');
 assert.equal(gate.classify('p',{url:'https://fixture.example/linked.m3u8'}).status,'verified');
});
