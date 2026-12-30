'use strict';
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto');
const registry=require('./registry.json'),manifest=require('./manifest.json');
const template=fs.readFileSync(__dirname+'/plugin.js','utf8');
const origin=process.env.RENDER_EXTERNAL_URL || 'http://127.0.0.1:'+(process.env.PORT||10000);
const pack=require('./bundle').getPack();
const localManifest=require('./manifest-local.json');
const code=fs.readFileSync(__dirname+'/client.js','utf8').replace('__ORIGIN__',origin);
const {parseRoute,createLookup}=require('./resolver');
const lookup=createLookup();
const buildEngine=packed=>template.replace('/*PACKED*/',()=>packed.js).replace('/*REGISTRY*/[]',()=>JSON.stringify(registry)).replace('__ORIGIN__',origin);
const engine=buildEngine(pack);
// Bundle immutable upstream code directly into the experimental plugin. The
// Nuvio runtime executes it, not the Render resolver.
const buildLocalCode=(packed=pack)=>[
 'var TY_LEGACY_CHANNEL=(function(){var module={exports:{}};var globalThis={};\n'+code+'\n;return module.exports.getStreams;})();',
 'var TY_LOCAL_IDENTITY=(function(){var module={exports:{}};\n'+fs.readFileSync(__dirname+'/identity.js','utf8')+'\n;return module.exports.createIdentity;})();',
 buildEngine(packed),fs.readFileSync(__dirname+'/local-client.js','utf8')
].join('\n');
const localCode=buildLocalCode();
const counts={anthology:registry.filter(x=>x.source==='anthology').length,izlelan:registry.filter(x=>x.source==='izlelan').length};
const mixKeys=new WeakMap(),jobTickets=new WeakMap();
const memory=new Map(),tickets=new Map();
let composeWindow=0,composeCalls=0;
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
      const name=String(type==='SUBTITLES'&&lang==='tr'?'Türkçe':a.name||lang).replace(/[^a-zA-Z0-9 ._()çÇğĞİıöÖşŞüÜ-]/g,'').slice(0,48)||lang;
      const channels=type==='AUDIO'&&/^[0-9]{1,2}(\/[A-Z0-9]+)?$/.test(a.channels)?',CHANNELS="'+a.channels+'"':'';
      list.push('#EXT-X-MEDIA:TYPE='+type+',GROUP-ID="'+group+'",NAME="'+name+(type==='AUDIO'?'':' '+(i+1))+'",LANGUAGE="'+lang+'",DEFAULT='+(i===(preferred<0&&type==='AUDIO'?0:preferred)?'YES':'NO')+',AUTOSELECT='+(languages.has(lang)?'NO':'YES')+channels+(type==='AUDIO'&&data.native===true&&a.inband===true?'':',URI="'+mediaURL(a.url)+'"'));
      languages.add(lang);
    }
  }
  const groupMode=data.native===true&&data.nativeGroups;
  const aIds=new Set(),sIds=new Set();
  if(groupMode){
    for(const [kind,type,ids] of [['audio','AUDIO',aIds],['subtitles','SUBTITLES',sIds]]){
      if(!Array.isArray(groupMode[kind])||groupMode[kind].length>100)throw Error('groups');
      for(const g of groupMode[kind]){
        if(!/^[as][0-9]{1,3}$/.test(g.id)||ids.has(g.id)||!Array.isArray(g.tracks)||!g.tracks.length||g.tracks.length>100)throw Error('group');
        ids.add(g.id);renditions(g.tracks,type,g.id);
      }
    }
  }else{renditions(audio,'AUDIO','audio');renditions(subtitles,'SUBTITLES','subs')}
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
    list.push('#EXT-X-STREAM-INF:BANDWIDTH='+(Number.isInteger(bw)&&bw>0&&bw<1e9?bw:4000000)+res+codecs+range+fps+(groupMode?(aIds.has(v.ag)?',AUDIO="'+v.ag+'"':''):(audio.length?',AUDIO="audio"':''))+(groupMode?(sIds.has(v.sg)?',SUBTITLES="'+v.sg+'"':''):(subtitles.length?',SUBTITLES="subs"':'')) +(videoGroups.has(v)?',CLOSED-CAPTIONS="'+videoGroups.get(v)+'"':v.cc==='NONE'?',CLOSED-CAPTIONS=NONE':''),mediaURL(v.url));
  }
  return list.join('\n')+'\n';
}
function renderedStream(stream,mix){
 if(!stream||!mix)return stream;
 const playlist=compose(mix);
 const key=mixKeys.get(mix)||crypto.randomBytes(24).toString('hex');
 if(memory.size>=512&&!memory.has(key))memory.delete(memory.keys().next().value);
 mixKeys.set(mix,key);
 memory.set(key,{playlist,until:Date.now()+14400000});
 return {...stream,url:origin+'/v1/play/'+key+'.m3u8',type:'hls',format:'hls',isHls:true};
}
function handler(req,res,resolve=lookup){
 const route=req.url.split('?')[0];
 function send(status,content,ct='application/json; charset=utf-8'){
   res.writeHead(status,{'Content-Type':ct,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   res.end(content);
 }
 // Compose metadata only. No external request, proxy, or media download.
 if(route==='/v1/mix'&&req.method==='POST'){
   const now=Date.now();if(now-composeWindow>=60000){composeWindow=now;composeCalls=0}
   if(++composeCalls>100)return send(429,'{}');
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(415,'{}');
   if(+req.headers['content-length']>160000)return send(413,'{}');
   let bytes=0,chunks=[],ended=false;
   req.on('data',part=>{
     if(ended)return;
     bytes+=part.length;
     if(bytes>160000){ended=true;chunks=[];return send(413,'{}')}
     chunks.push(part);
   });
   req.on('end',()=>{
     if(ended)return;
     try{
       const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));
       const playlist=compose(obj),key=crypto.randomBytes(24).toString('hex');
       if(memory.size>=512)memory.delete(memory.keys().next().value);
       memory.set(key,{playlist,until:Date.now()+14400000});
       send(200,JSON.stringify({key}));
     }catch{return send(400,'{}')}
   });
   req.on('error',()=>{if(!res.headersSent)send(400,'{}')});
   return;
 }
 if(!['GET','HEAD'].includes(req.method))return send(405,'{}');
 if(route==='/v70/manifest.json'||route==='/v71/manifest.json')return send(200,JSON.stringify(localManifest));
 if(route==='/v70/providers/tekyayin-070.js'||route==='/v70/providers/tekyayin-071.js'||route==='/v71/providers/tekyayin-071.js')return send(200,localCode,'application/javascript; charset=utf-8');
 if(route==='/manifest.json'||route==='/v3/manifest.json'||route==='/v4/manifest.json'||route==='/v5/manifest.json'||route==='/v51/manifest.json'||route==='/v52/manifest.json'||route==='/v53/manifest.json'||route==='/v54/manifest.json'||route==='/v55/manifest.json'||route==='/v60/manifest.json'||route==='/v61/manifest.json'||route==='/v62/manifest.json')return send(200,JSON.stringify(manifest));
 if(/^\/(?:v(?:[345]|51|52|53|54|55|60|61|62)\/)?providers\/tekyayin(?:-0(?:21|22|30|40|41|50|51|52|53|54|55|60|61|62))?\.js$/.test(route))return send(200,code,'application/javascript; charset=utf-8');
 if(route==='/healthz')return send(200,JSON.stringify({ok:pack.ids.length===registry.length,version:manifest.version,localVersion:localManifest.version,...counts,packed:pack.ids.length}));
 if(route==='/providers.json')return send(200,JSON.stringify({version:manifest.version,counts,providers:registry.map(p=>({source:p.source,id:p.id,name:p.name,version:p.version,types:p.types,packed:pack.ids.includes(p.id)}))},null,2));
 // Short long-poll responses avoid one lengthy HTTP request. Tokens are
 // ephemeral and point only to an already running search, never a media URL.
 const poll=/^\/api\/([45])\/poll\/([a-f0-9]{48})\.json$/.exec(route);
 if(poll){
   const entry=tickets.get(poll[2]);
   if(!entry||entry.until<Date.now())return send(404,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   entry.polls++;entry.lastPoll=Date.now();
   if(entry.reply)return send(200,JSON.stringify(entry.reply));
   async function pollResult(){
     let timer;
     if(!entry.done){
       try{await Promise.race([entry.job.final.catch(()=>{}),new Promise(r=>{timer=setTimeout(r,poll[1]==='5'?1250:2200)})])}finally{if(timer)clearTimeout(timer)}
     }
     if(entry.reply)return send(200,JSON.stringify(entry.reply));
     if(entry.done){
       if(entry.error)return send(502,'{"streams":[]}');
       let {stream,mix,stats}=entry.value||{};
       stream=renderedStream(stream,mix);
       entry.reply={streams:stream?[stream]:[],scan:stats||undefined};
       console.log('lookup-poll',entry.type,stream?'match':'empty',Date.now()-entry.start,'polls',entry.polls);
       return send(200,JSON.stringify(entry.reply));
     }
     return send(poll[1]==='5'?200:202,JSON.stringify({ticket:poll[2],pending:true}));
   }
   pollResult().catch(()=>send(502,'{"streams":[]}'));
   return;
 }
 const search=/^\/api\/([45])\//.exec(route);
 if(search){
   const args=parseRoute(route.replace('/api/'+search[1]+'/','/api/3/'));
   if(!args)return send(400,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   try{
     const job=resolve.begin?resolve.begin(args):{final:Promise.resolve().then(()=>resolve(args)),latest:null};
     if(job.cached){
      console.log('lookup-cache',args[1],'hit');
      const {stream,mix,stats}=job.value;
      return send(200,JSON.stringify({streams:stream?[renderedStream(stream,mix)]:[],scan:stats||undefined}));
     }
     const existing=jobTickets.get(job);
     if(existing&&tickets.has(existing)){
       console.log('lookup-resume',args[1]);
       const old=tickets.get(existing);
       if(old.reply)return send(200,JSON.stringify(old.reply));
       return send(search[1]==='5'?200:202,JSON.stringify({ticket:existing,pending:true}));
     }
     const token=crypto.randomBytes(24).toString('hex');
     if(tickets.size>=256)tickets.delete(tickets.keys().next().value);
     const entry={job,type:args[1],start:Date.now(),until:Date.now()+120000,done:false,error:false,value:null,reply:null,polls:0,lastPoll:0};
     tickets.set(token,entry);jobTickets.set(job,token);
     console.log('lookup-start',entry.type,'v'+search[1]);
     job.final.then(value=>{
       entry.value=value;entry.done=true;
       const stats=value?.stats;
       console.log('lookup-complete',entry.type,'elapsed',Date.now()-entry.start,'polls',entry.polls,'lastPollMs',entry.lastPoll?entry.lastPoll-entry.start:-1);
       if(stats){
        const {providers,inventory,...summary}=stats;
        console.log('scan-poll',JSON.stringify({...summary,matchedProviders:providers?.filter(p=>p.outcome==='match').map(p=>p.id)}));
        if(inventory?.length)console.log('track-inventory',JSON.stringify(inventory).slice(0,5000));
       }
     }).catch(()=>{entry.done=true;entry.error=true;console.log('lookup-worker-error',entry.type,'elapsed',Date.now()-entry.start)});
     return send(search[1]==='5'?200:202,JSON.stringify({ticket:token,pending:true}));
   }catch(e){console.log('lookup-start-error',args[1],e.message==='busy'?'busy':'failed');return send(e.message==='busy'?503:502,'{"streams":[]}')}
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
   async function respond(){return finalResult(await resolve(args))}
   respond().catch(e=>{console.log('lookup',args[1],'failed',Date.now()-start);send(e.message==='busy'?503:502,'{"streams":[]}')});
   return;
 }
 if(/^\/v2\/session\/[0-9a-f]{48}\.m3u8$/.test(route))return send(410,'{}');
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
  setInterval(()=>{for(const [k,v] of memory)if(v.until<Date.now())memory.delete(k);for(const [k,v] of tickets)if(v.until<Date.now())tickets.delete(k)},60000).unref();
  http.createServer(handler).listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Tek Yayın',manifest.version,counts));
}
module.exports={handler,compose,code,engine,localCode,buildLocalCode};
