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
 assert.equal(rows.length,1);assert.equal(rows[0].subtitles.length,4);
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
test('iOS wrapper: IMDb, raw episode and object input',()=>{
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
 const ctx=iso();
 vm.runInContext(packed.js,ctx);
 for(const id of packed.ids){
  const p=ctx.TY_LIST.find(p=>p.id===id);
  assert.equal(typeof ctx.tyLoad(p,''),'function');
 }
 if(process.env.TY_SAMPLE_IDS){
  const result=require('node:child_process').spawnSync(process.execPath,['checks.js'],{
    timeout:96000,env:{TY_SAMPLE_IDS:process.env.TY_SAMPLE_IDS,RENDER_EXTERNAL_URL:process.env.RENDER_EXTERNAL_URL||'https://local.example'},encoding:'utf8'});
  console.log((result.stdout||'').split('\n').filter(x=>x.startsWith('Sample')).join('\n')||'No sample results');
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
