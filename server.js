'use strict';
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto');
const registry=require('./registry.json'),manifest=require('./manifest.json');
const template=fs.readFileSync(__dirname+'/plugin.js','utf8');
const origin=process.env.RENDER_EXTERNAL_URL || 'http://127.0.0.1:'+(process.env.PORT||10000);
const pack=require('./bundle').getPack();
const code=fs.readFileSync(__dirname+'/client.js','utf8').replace('__ORIGIN__',origin);
const {parseRoute,createLookup}=require('./resolver');
const lookup=createLookup();
const engine=template.replace('/*PACKED*/',()=>pack.js).replace('/*REGISTRY*/[]',()=>JSON.stringify(registry)).replace('__ORIGIN__',origin);
const counts={anthology:registry.filter(x=>x.source==='anthology').length,izlelan:registry.filter(x=>x.source==='izlelan').length};
const memory=new Map(),sessions=new Map(),tickets=new Map();
function mediaURL(s){
  if(typeof s!=='string'||s.length>4096||/[\s"\\<>\u0000-\u001f]/.test(s))throw Error();
  const u=new URL(s);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!/^([a-z\d-]+\.)+[a-z]{2,}$/.test(u.hostname)||/\.(local|internal|localhost|arpa|lan|home)$/.test(u.hostname))throw Error();
  return u.href;
}
function compose(data){
  const {videos,audio,subtitles=[]}=data;
  if(!Array.isArray(videos)||!Array.isArray(audio)||!Array.isArray(subtitles)||!videos.length||videos.length>100||audio.length>100||subtitles.length>200)throw Error('playlist size');
  const list=['#EXTM3U','#EXT-X-VERSION:6'];
  function renditions(tracks,type,group){
    const languages=new Set();
    const preferred=tracks.findIndex(a=>a.preferred);
    for(const [i,a] of tracks.entries()){
      const lang=/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(a.lang)?a.lang:'und';
      const name=String(a.name||lang).replace(/[^a-zA-Z0-9 ._()çÇğĞİıöÖşŞüÜ-]/g,'').slice(0,48)||lang;
      const channels=type==='AUDIO'&&/^[0-9]{1,2}(\/[A-Z0-9]+)?$/.test(a.channels)?',CHANNELS="'+a.channels+'"':'';
      list.push('#EXT-X-MEDIA:TYPE='+type+',GROUP-ID="'+group+'",NAME="'+name+' '+(i+1)+'",LANGUAGE="'+lang+'",DEFAULT='+(i===(preferred<0&&type==='AUDIO'?0:preferred)?'YES':'NO')+',AUTOSELECT='+(languages.has(lang)?'NO':'YES')+channels+(type==='AUDIO'&&data.native===true&&a.inband===true?'':',URI="'+mediaURL(a.url)+'"'));
      languages.add(lang);
    }
  }
  renditions(audio,'AUDIO','audio');renditions(subtitles,'SUBTITLES','subs');
  const ccGroups=new Map(),videoGroups=new Map();
  for(const v of videos){
   if(!Array.isArray(v.captions)||!v.captions.length)continue;
   const caps=v.captions.filter(a=>/^(CC[1-4]|SERVICE[1-9][0-9]?)$/.test(a.instream));
   if(!caps.length)continue;
   const key=JSON.stringify(caps.map(a=>[a.instream,a.lang,a.name]));
   if(!ccGroups.has(key)){
    const gid='cc'+ccGroups.size;ccGroups.set(key,gid);
    for(const [i,a] of caps.entries()){
      const lang=/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(a.lang)?a.lang:'und';
      const name=String(a.name||lang).replace(/[^a-zA-Z0-9 ._()-]/g,'').slice(0,48)||lang;
      list.push('#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="'+gid+'",NAME="'+name+' '+(i+1)+'",LANGUAGE="'+lang+'",INSTREAM-ID="'+a.instream+'",DEFAULT=NO,AUTOSELECT=YES');
    }
   }
   videoGroups.set(v,ccGroups.get(key));
  }
  for(const v of videos){
    const res=/^\d{2,5}x\d{2,5}$/.test(v.res)?',RESOLUTION='+v.res:'';
    const bw=Number(v.bw);
    const codecs=/^[a-zA-Z0-9.,-]{1,180}$/.test(v.codecs)?',CODECS="'+v.codecs+'"':'';
    const range=/^(SDR|PQ|HLG)$/.test(v.range)?',VIDEO-RANGE='+v.range:'';
    const fps=/^\d{1,3}(\.\d{1,3})?$/.test(v.fps)?',FRAME-RATE='+v.fps:'';
    list.push('#EXT-X-STREAM-INF:BANDWIDTH='+(Number.isInteger(bw)&&bw>0&&bw<1e9?bw:4000000)+res+codecs+range+fps+(audio.length?',AUDIO="audio"':'')+(subtitles.length?',SUBTITLES="subs"':'') +(videoGroups.has(v)?',CLOSED-CAPTIONS="'+videoGroups.get(v)+'"':v.cc==='NONE'?',CLOSED-CAPTIONS=NONE':''),mediaURL(v.url));
  }
  return list.join('\n')+'\n';
}
function renderedStream(stream,mix){
 if(!stream||!mix)return stream;
 const playlist=compose(mix);
 if(memory.size>=512)memory.delete(memory.keys().next().value);
 const key=crypto.randomBytes(24).toString('hex');
 memory.set(key,{playlist,until:Date.now()+14400000});
 return {...stream,url:origin+'/v1/play/'+key+'.m3u8',type:'hls',format:'hls',isHls:true};
}
function handler(req,res,resolve=lookup){
 const route=req.url.split('?')[0];
 function send(status,content,ct='application/json; charset=utf-8'){
   res.writeHead(status,{'Content-Type':ct,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   res.end(content);
 }
 if(!['GET','HEAD'].includes(req.method))return send(405,'{}');
 if(route==='/manifest.json'||route==='/v3/manifest.json'||route==='/v4/manifest.json'||route==='/v5/manifest.json'||route==='/v51/manifest.json'||route==='/v52/manifest.json'||route==='/v53/manifest.json'||route==='/v54/manifest.json')return send(200,JSON.stringify(manifest));
 if(/^\/(?:v(?:[345]|51|52|53|54)\/)?providers\/tekyayin(?:-0(?:21|22|30|40|41|50|51|52|53|54))?\.js$/.test(route))return send(200,code,'application/javascript; charset=utf-8');
 if(route==='/healthz')return send(200,JSON.stringify({ok:pack.ids.length===registry.length,version:manifest.version,...counts,packed:pack.ids.length}));
 if(route==='/providers.json')return send(200,JSON.stringify({version:manifest.version,counts,providers:registry.map(p=>({source:p.source,id:p.id,name:p.name,version:p.version,types:p.types,packed:pack.ids.includes(p.id)}))},null,2));
 // Short long-poll responses avoid one lengthy HTTP request. Tokens are
 // ephemeral and point only to an already running search, never a media URL.
 const poll=/^\/api\/4\/poll\/([a-f0-9]{48})\.json$/.exec(route);
 if(poll){
   const entry=tickets.get(poll[1]);
   if(!entry||entry.until<Date.now())return send(404,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   if(entry.reply)return send(200,JSON.stringify(entry.reply));
   async function pollResult(){
     let timer;
     if(!entry.done&&!(entry.job.latest&&Date.now()-entry.start>=entry.earlyMs)){
       try{await Promise.race([entry.job.final.catch(()=>{}),new Promise(r=>{timer=setTimeout(r,2200)})])}finally{if(timer)clearTimeout(timer)}
     }
     if(entry.reply)return send(200,JSON.stringify(entry.reply));
     if(entry.done){
       if(entry.error)return send(502,'{"streams":[]}');
       let {stream,mix,stats}=entry.value||{};
       stream=renderedStream(stream,mix);
       entry.reply={streams:stream?[stream]:[],scan:stats||undefined};
       console.log('lookup-poll',entry.type,stream?'match':'empty',Date.now()-entry.start);
       return send(200,JSON.stringify(entry.reply));
     }
     if(entry.job.latest&&Date.now()-entry.start>=entry.earlyMs){
       let stream=entry.job.latest;
       try{stream=renderedStream(stream,entry.job.latestProfile)}catch{}
       entry.reply={streams:[stream],scan:{pending:true}};
       console.log('lookup-poll',entry.type,'early-direct',Date.now()-entry.start);
       return send(200,JSON.stringify(entry.reply));
     }
     return send(202,JSON.stringify({ticket:poll[1],pending:true}));
   }
   pollResult().catch(()=>send(502,'{"streams":[]}'));
   return;
 }
 if(route.startsWith('/api/4/')){
   const args=parseRoute(route.replace('/api/4/','/api/3/'));
   if(!args)return send(400,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   try{
     const job=resolve.begin?resolve.begin(args):{final:Promise.resolve().then(()=>resolve(args)),latest:null};
     const token=crypto.randomBytes(24).toString('hex');
     if(tickets.size>=256)tickets.delete(tickets.keys().next().value);
     const entry={job,type:args[1],start:Date.now(),earlyMs:Number(process.env.TY_EARLY_MS||7500),until:Date.now()+90000,done:false,error:false,value:null,reply:null};
     tickets.set(token,entry);
     job.final.then(value=>{
       entry.value=value;entry.done=true;
       const stats=value?.stats;
       if(stats){
        const {providers,inventory,...summary}=stats;
        console.log('scan-poll',JSON.stringify({...summary,matchedProviders:providers?.filter(p=>p.outcome==='match').map(p=>p.id)}));
        if(inventory?.length)console.log('track-inventory',JSON.stringify(inventory).slice(0,5000));
       }
     }).catch(()=>{entry.done=true;entry.error=true});
     return send(202,JSON.stringify({ticket:token,pending:true}));
   }catch(e){return send(e.message==='busy'?503:502,'{"streams":[]}')}
 }
 if(route.startsWith('/api/3/')){
   const args=parseRoute(route);
   if(!args)return send(400,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   const start=Date.now();
   function finalResult({stream,mix,stats}){
     if(stats){
       const {providers,inventory,...summary}=stats;
       console.log('scan',JSON.stringify({...summary,matchedProviders:providers?.filter(p=>p.outcome==='match').map(p=>p.id)}));
       if(inventory?.length)console.log('track-inventory',JSON.stringify(inventory).slice(0,5000));
     }
     stream=renderedStream(stream,mix);
     console.log('lookup',args[1],stream?'match':'empty',Date.now()-start);
     return send(200,JSON.stringify({streams:stream?[stream]:[],scan:stats||undefined}));
   }
   async function respond(){
    if(!resolve.begin||args[1]==='channel')return finalResult(await resolve(args));
    const job=resolve.begin(args);
    let timer;
    const earlyMs=Number(process.env.TY_EARLY_MS||7500);
    let result;
    try{
      result=await Promise.race([job.final.then(value=>({value})),job.first.then(stream=>{
        if(!stream)return job.final.then(value=>({value}));
        return new Promise(resolve=>{timer=setTimeout(()=>resolve({early:job.latest||stream}),Math.max(0,earlyMs-(Date.now()-start)))});
      })]);
    }finally{if(timer)clearTimeout(timer)}
    if(result.value)return finalResult(result.value);
    let initial=result.early;
    try{initial=renderedStream(initial,job.latestProfile)}catch(e){console.log('profile fallback direct')}
    console.log('lookup',args[1],'early-direct',Date.now()-start);
    job.final.then(({stats})=>{
     if(stats){const {providers,inventory,...summary}=stats;console.log('scan-complete',JSON.stringify({...summary,matchedProviders:providers?.filter(p=>p.outcome==='match').map(p=>p.id)}));if(inventory?.length)console.log('track-inventory',JSON.stringify(inventory).slice(0,5000))}
    }).catch(()=>{});
    return send(200,JSON.stringify({streams:[initial],scan:{pending:true}}));
   }
   respond().catch(e=>{console.log('lookup',args[1],'failed',Date.now()-start);send(e.message==='busy'?503:502,'{"streams":[]}')});
   return;
 }
 const session=/^\/v2\/session\/([0-9a-f]{48})\.m3u8$/.exec(route);
 if(session){
   const entry=sessions.get(session[1]);
   if(!entry||entry.until<Date.now())return send(410,'{}');
   if(req.method==='HEAD')return send(200,'','application/vnd.apple.mpegurl');
   if(!entry.play)entry.play=(async()=>{
     let timer,final;
     try{final=await Promise.race([entry.job.final,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),12000)})])}catch{}finally{if(timer)clearTimeout(timer)}
     const key=s=>JSON.stringify(Object.entries(s?.headers||{}).map(([k,v])=>[k.toLowerCase(),v]).sort((a,b)=>a[0].localeCompare(b[0])));
     if(final?.stream&&key(final.stream)===key(entry.initial)){
       if(final.mix)return {playlist:compose(final.mix)};
       if(final.stream.isHls)return {url:mediaURL(final.stream.url)};
     }
     return {url:mediaURL(entry.initial.url)};
   })();
   entry.play.then(plan=>{
      if(plan.playlist){console.log('session playlist');return send(200,plan.playlist,'application/vnd.apple.mpegurl')}
      console.log('session redirect');res.writeHead(307,{'Location':plan.url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();
   }).catch(()=>send(502,'{}'));
   return;
 }
 if(route==='/')return send(200,'Tek Yayın '+manifest.version+'\nNuvio Plugin\n'+origin+'/manifest.json\n','text/plain; charset=utf-8');
 const match=/^\/v1\/play\/([0-9a-f]{48})\.m3u8$/.exec(route);
 if(match){
   const entry=memory.get(match[1]);
   if(entry&&entry.until>Date.now())return send(200,entry.playlist,'application/vnd.apple.mpegurl');
   return send(410,'{}');
 }
 send(404,'{}');
}
if(require.main===module){
  setInterval(()=>{for(const [k,v] of memory)if(v.until<Date.now())memory.delete(k);for(const [k,v] of sessions)if(v.until<Date.now())sessions.delete(k);for(const [k,v] of tickets)if(v.until<Date.now())tickets.delete(k)},60000).unref();
  http.createServer(handler).listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Tek Yayın',manifest.version,counts));
}
module.exports={handler,compose,code,engine};
