'use strict';
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto');
const registry=require('./registry.json'),manifest=require('./manifest.json');
const manifest070=require('./manifest-v70.json');
const manifest071=require('./manifest-v71.json');
const manifest072=require('./manifest-v72.json');
const manifest073=require('./manifest-v73.json');
const manifest074=require('./manifest-v74.json');
const manifest075=require('./manifest-v75.json');
const manifest076=require('./manifest-v76.json');
const manifest077=require('./manifest-v77.json');
const manifest078=require('./manifest-v78.json');
const manifest079=require('./manifest-v79.json');
const manifest080=require('./manifest-v80.json');
const manifest081=require('./manifest-v81.json');
const manifest082=require('./manifest-v82.json');
const manifest083=require('./manifest-v83.json');
const manifest084=require('./manifest-v84.json');
const manifest085=require('./manifest-v85.json');
const manifest086=require('./manifest-v86.json');
const template=fs.readFileSync(__dirname+'/plugin.js','utf8');
const origin=process.env.RENDER_EXTERNAL_URL || 'http://127.0.0.1:'+(process.env.PORT||10000);
const bundle=require('./bundle'),pack=bundle.getPack();
const anthologyIds=new Set(registry.filter(x=>x.source==='anthology'&&x.group==='ANTHOLOGY_ANIME').map(x=>x.id));
const anthologyJs=pack.ids.filter(id=>anthologyIds.has(id)).map(id=>bundle.wrap(registry.find(p=>p.id===id),pack.sources[id])).join('');
const generalJs=pack.ids.filter(id=>!anthologyIds.has(id)).map(id=>bundle.wrap(registry.find(p=>p.id===id),pack.sources[id])).join('');
const code=fs.readFileSync(__dirname+'/client.js','utf8').replace('__ORIGIN__',origin);
const code070=fs.readFileSync(__dirname+'/client-v70.js','utf8').replace('__ORIGIN__',origin);
const code071=fs.readFileSync(__dirname+'/client-v71.js','utf8').replace('__ORIGIN__',origin);
const code072=fs.readFileSync(__dirname+'/client-v72.js','utf8').replace('__ORIGIN__',origin);
const code073=fs.readFileSync(__dirname+'/client-v73.js','utf8').replace('__ORIGIN__',origin);
const code074=fs.readFileSync(__dirname+'/client-v74.js','utf8').replace('__ORIGIN__',origin);
const code075=fs.readFileSync(__dirname+'/client-v75.js','utf8').replace('__ORIGIN__',origin);
const code076=fs.readFileSync(__dirname+'/client-v76.js','utf8').replace('__ORIGIN__',origin);
const code077=fs.readFileSync(__dirname+'/client-v77.js','utf8').replace('__ORIGIN__',origin);
const code078=fs.readFileSync(__dirname+'/client-v78.js','utf8').replace('__ORIGIN__',origin);
const code079=fs.readFileSync(__dirname+'/client-v79.js','utf8').replace('__ORIGIN__',origin);
const code080=fs.readFileSync(__dirname+'/client-v80.js','utf8').replace('__ORIGIN__',origin);
const code081=fs.readFileSync(__dirname+'/client-v81.js','utf8').replace('__ORIGIN__',origin);
const code082=fs.readFileSync(__dirname+'/client-v82.js','utf8').replace('__ORIGIN__',origin);
const code083=fs.readFileSync(__dirname+'/client-v83.js','utf8').replace('__ORIGIN__',origin);
const code084=fs.readFileSync(__dirname+'/client-v84.js','utf8').replace('__ORIGIN__',origin);
const code085=fs.readFileSync(__dirname+'/client-v85.js','utf8').replace('__ORIGIN__',origin);
const code086=fs.readFileSync(__dirname+'/client-v86.js','utf8').replace('__ORIGIN__',origin);
const {parseRoute,createLookup,activeProviders,warmPool,workerStatus}=require('./resolver');
const lookup=createLookup();
const engine=template.replace('/*PACKED*/',()=>generalJs).replace('/*REGISTRY*/[]',()=>JSON.stringify(registry)).replace('__ORIGIN__',origin);
const counts={anthology:registry.filter(x=>x.source==='anthology').length,anthologyAnime:registry.filter(x=>x.source==='anthology'&&x.group==='ANTHOLOGY_ANIME').length,izlelan:registry.filter(x=>x.source==='izlelan').length};
const active={movie:activeProviders(registry,'movie').length,tv:activeProviders(registry,'tv').length,anime:activeProviders(registry,'tv',true).length,channel:activeProviders(registry,'channel').length};
const mixKeys=new WeakMap(),jobTickets=new WeakMap(),directJobs=new WeakMap();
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
    const languages=new Set(),names=new Set();
    if(type==='AUDIO'){
      // Keep display roles canonical at the final manifest boundary as well
      // as in the engine. One real rendition per role, original first.
      const original=tracks.some(a=>a.name==='Orijinal'&&a.lang==='tr');
      const role=a=>a.name==='Dublaj'&&a.lang==='tr'&&!original?'Dublaj':a.lang==='tr'&&!original&&(tracks.some(t=>t.lang!=='tr')||a.name==='Dublaj')?'Dublaj':'Orijinal';
      const slots=new Map();
      for(const a of tracks){
        const name=role(a);if(original&&name==='Orijinal'&&a.lang!=='tr')continue;
        const old=slots.get(name),rank=x=>Number(!x.metadataOnly)*100+Number(!!x.preferred)*10+(parseInt(x.channels,10)||0);
        if(!old||rank(a)>rank(old))slots.set(name,{...a,name});
      }
      tracks=['Orijinal','Dublaj'].map(k=>slots.get(k)).filter(Boolean);
    }
    const preferred=tracks.findIndex(a=>a.preferred);
    for(const [i,a] of tracks.entries()){
      const lang=/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(a.lang)?a.lang:'und';
      let name=String(type==='SUBTITLES'&&lang==='tr'?'Türkçe':a.name||lang).replace(/[^a-zA-Z0-9 ._()çÇğĞİıöÖşŞüÜ-]/g,'').slice(0,48)||lang;
      if(type==='SUBTITLES'){
        const base=name;let n=0;
        while(names.has(name)){n++;name=base+' ('+(n<=26?String.fromCharCode(64+n):String.fromCharCode(65+Math.floor((n-27)/26))+String.fromCharCode(65+(n-27)%26))+')'}
        names.add(name);
      }
      const channels=type==='AUDIO'&&/^[0-9]{1,2}(\/[A-Z0-9]+)?$/.test(a.channels)?',CHANNELS="'+a.channels+'"':'';
      list.push('#EXT-X-MEDIA:TYPE='+type+',GROUP-ID="'+group+'",NAME="'+name+'",LANGUAGE="'+lang+'",DEFAULT='+(i===(preferred<0&&type==='AUDIO'?0:preferred)?'YES':'NO')+',AUTOSELECT='+(languages.has(lang)?'NO':'YES')+channels+(type==='AUDIO'&&data.native===true&&a.inband===true?'':',URI="'+mediaURL(a.url)+'"'));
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
      const name=lang==='tr'?'Türkçe':String(a.name||lang).replace(/[^a-zA-Z0-9 ._()-]/g,'').slice(0,48)||lang;
      list.push('#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="'+gid+'",NAME="'+name+(caps.length>1&&i>0?' ('+a.instream+')':'')+'",LANGUAGE="'+lang+'",INSTREAM-ID="'+a.instream+'",DEFAULT=NO,AUTOSELECT=YES');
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
   if(res.destroyed||res.writableEnded)return;
   res.writeHead(status,{'Content-Type':ct,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   res.end(content);
 }
 if(!['GET','HEAD'].includes(req.method))return send(405,'{}');
 if(route==='/v70/manifest.json')return send(200,JSON.stringify(manifest070));
 if(route==='/v71/manifest.json')return send(200,JSON.stringify(manifest071));
 if(route==='/v72/manifest.json')return send(200,JSON.stringify(manifest072));
 if(route==='/v73/manifest.json')return send(200,JSON.stringify(manifest073));
 if(route==='/v74/manifest.json')return send(200,JSON.stringify(manifest074));
 if(route==='/v75/manifest.json')return send(200,JSON.stringify(manifest075));
 if(route==='/v76/manifest.json')return send(200,JSON.stringify(manifest076));
 if(route==='/v77/manifest.json')return send(200,JSON.stringify(manifest077));
 if(route==='/v78/manifest.json')return send(200,JSON.stringify(manifest078));
 if(route==='/v79/manifest.json')return send(200,JSON.stringify(manifest079));
 if(route==='/v80/manifest.json')return send(200,JSON.stringify(manifest080));
 if(route==='/v81/manifest.json')return send(200,JSON.stringify(manifest081));
 if(route==='/v82/manifest.json')return send(200,JSON.stringify(manifest082));
 if(route==='/v83/manifest.json')return send(200,JSON.stringify(manifest083));
 if(route==='/v84/manifest.json')return send(200,JSON.stringify(manifest084));
 if(route==='/v85/manifest.json')return send(200,JSON.stringify(manifest085));
 if(route==='/v86/manifest.json')return send(200,JSON.stringify(manifest086));
 if(route==='/v87/manifest.json')return send(200,JSON.stringify(manifest));
 if(route==='/manifest.json'||route==='/v3/manifest.json'||route==='/v4/manifest.json'||route==='/v5/manifest.json'||route==='/v51/manifest.json'||route==='/v52/manifest.json'||route==='/v53/manifest.json'||route==='/v54/manifest.json'||route==='/v55/manifest.json'||route==='/v60/manifest.json'||route==='/v63/manifest.json'||route==='/v64/manifest.json'||route==='/v65/manifest.json'||route==='/v66/manifest.json'||route==='/v67/manifest.json'||route==='/v68/manifest.json'||route==='/v69/manifest.json'||route==='/v74/manifest.json')return send(200,JSON.stringify(manifest));
 if(route==='/v70/providers/tekyayin-070.js')return send(200,code070,'application/javascript; charset=utf-8');
 if(route==='/v71/providers/tekyayin-071.js')return send(200,code071,'application/javascript; charset=utf-8');
 if(route==='/v72/providers/tekyayin-072.js')return send(200,code072,'application/javascript; charset=utf-8');
 if(route==='/v73/providers/tekyayin-073.js')return send(200,code073,'application/javascript; charset=utf-8');
 if(route==='/v74/providers/tekyayin-074.js')return send(200,code074,'application/javascript; charset=utf-8');
 if(route==='/v75/providers/tekyayin-075.js')return send(200,code075,'application/javascript; charset=utf-8');
 if(route==='/v76/providers/tekyayin-076.js')return send(200,code076,'application/javascript; charset=utf-8');
 if(route==='/v77/providers/tekyayin-077.js')return send(200,code077,'application/javascript; charset=utf-8');
 if(route==='/v78/providers/tekyayin-078.js')return send(200,code078,'application/javascript; charset=utf-8');
 if(route==='/v79/providers/tekyayin-079.js')return send(200,code079,'application/javascript; charset=utf-8');
 if(route==='/v80/providers/tekyayin-080.js')return send(200,code080,'application/javascript; charset=utf-8');
 if(route==='/v81/providers/tekyayin-081.js')return send(200,code081,'application/javascript; charset=utf-8');
 if(route==='/v82/providers/tekyayin-082.js')return send(200,code082,'application/javascript; charset=utf-8');
 if(route==='/v83/providers/tekyayin-083.js')return send(200,code083,'application/javascript; charset=utf-8');
 if(route==='/v84/providers/tekyayin-084.js')return send(200,code084,'application/javascript; charset=utf-8');
 if(route==='/v85/providers/tekyayin-085.js')return send(200,code085,'application/javascript; charset=utf-8');
 if(route==='/v86/providers/tekyayin-086.js')return send(200,code086,'application/javascript; charset=utf-8');
 if(/^\/(?:v(?:[345]|51|52|53|54|55|60|63|64|65|66|67|68|69|74|75|76|77|78|79|80|81|82|83|84|85|86|87)\/)?providers\/tekyayin(?:-0(?:21|22|30|40|41|50|51|52|53|54|55|60|63|64|65|66|67|68|69|74|75|76|77|78|79|80|81|82|83|84|85|86|87))?\.js$/.test(route))return send(200,code,'application/javascript; charset=utf-8');
 if(route==='/healthz')return send(200,JSON.stringify({ok:pack.ids.length===registry.length,version:manifest.version,...counts,packed:pack.ids.length,active,workers:workerStatus(),initialLanes:10,maxLanes:14,mode:"izlelan+anthology-anime-adaptive"}));
 if(route==='/providers.json')return send(200,JSON.stringify({version:manifest.version,counts,active,workers:workerStatus(),initialLanes:10,maxLanes:14,mode:"izlelan+anthology-anime-adaptive",providers:registry.map(p=>({source:p.source,group:p.group||null,id:p.id,name:p.name,version:p.version,types:p.types,sourceTypes:p.sourceTypes||p.types,anime:p.anime===true,packed:pack.ids.includes(p.id),activeTypes:p.types.filter(type=>activeProviders([p],type).length>0),activeAnime:activeProviders([p],'tv',true).length>0}))},null,2));
 // API 10: one HTTP request waits for a final bounded lookup. A closed
 // client socket does not cancel the shared job or poison its cache.
 if(route.startsWith('/api/10/')){
   const args=parseRoute(route.replace('/api/10/','/api/3/'));
   if(!args||args[1]==='channel')return send(400,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   const query=new URL(req.url,'http://local').searchParams;
   if(query.get('anime')==='1')args.push(true);
   const start=Date.now();
   async function deliver(){
     const job=resolve.begin?resolve.begin(args):{final:Promise.resolve().then(()=>resolve(args))};
     let entry=directJobs.get(job);
     if(!entry){
       entry={id:crypto.randomBytes(6).toString('hex'),start};
       directJobs.set(job,entry);
       if(!job.cached){
         console.log('lookup-start-direct',args[1],JSON.stringify({id:args[0],season:args[2],episode:args[3],anime:args[4]===true,job:entry.id}));
         job.final.then(value=>{
           const stats=value?.stats;
           console.log('lookup-complete-direct',args[1],entry.id,Date.now()-entry.start,value?.stream?'match':'empty');
           if(stats){
             const {providers,inventory,...summary}=stats;
             console.log('scan-direct',entry.id,JSON.stringify({...summary,matchedProviders:providers?.filter(p=>p.outcome==='match').map(p=>p.id)}));
             if(inventory?.length)console.log('track-inventory',entry.id,JSON.stringify(inventory).slice(0,8000));
             if(providers?.length)console.log('provider-timing',entry.id,JSON.stringify(providers));
           }
         }).catch(()=>console.log('lookup-worker-ended-direct',entry.id,Date.now()-entry.start));
       }
     }
     res.once('finish',()=>console.log('lookup-delivery-direct',entry.id,Date.now()-start,'ms',job.cached?'cache':'search'));
     res.once('close',()=>{if(!res.writableFinished)console.log('lookup-disconnect-direct',entry.id,Date.now()-start)});
     const {stream,mix,stats}=await job.final;
     // Diagnostics are opt-in; the Nuvio bridge receives only its stream contract.
     return send(200,JSON.stringify({streams:stream?[renderedStream(stream,mix)]:[],...(query.get('diagnostics')==='1'?{scan:stats}: {})}));
   }
   deliver().catch(e=>send(e.message==='busy'?503:502,'{"streams":[]}'));
   return;
 }
 // Short long-poll responses avoid one lengthy HTTP request. Tokens are
 // ephemeral and point only to an already running search, never a media URL.
 const poll=/^\/api\/([456789])\/poll\/([a-f0-9]{48})\.json$/.exec(route);
 if(poll){
   const entry=tickets.get(poll[2]);
   if(!entry||entry.until<Date.now())return send(404,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   entry.polls++;entry.lastPoll=Date.now();
   if(entry.reply)return send(200,JSON.stringify(entry.reply));
   async function pollResult(){
     let timer;
     if(!entry.done){
       try{await Promise.race([entry.job.final.catch(()=>{}),new Promise(r=>{timer=setTimeout(r,(poll[1]==='6'||poll[1]==='7'||poll[1]==='8'||poll[1]==='9')?3200:poll[1]==='5'?1250:2200)})])}finally{if(timer)clearTimeout(timer)}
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
     return send(poll[1]!=='4'?200:202,JSON.stringify({ticket:poll[2],pending:true}));
   }
   pollResult().catch(()=>send(502,'{"streams":[]}'));
   return;
 }
 async function initialResult(entry,token,ver){
   if(ver==='6'||ver==='7'||ver==='8'||ver==='9'){
     const hard=(ver==='7'||ver==='8')&&entry.type!=='channel';
     let timer;
     try{if(!entry.done)await Promise.race([entry.job.final.catch(()=>{}),new Promise(r=>{timer=setTimeout(r,ver==='9'?Math.max(1,5000-(Date.now()-entry.start)):hard?Math.max(1,9000-(Date.now()-entry.start)):9000)})])}finally{if(timer)clearTimeout(timer)}
     if(entry.reply)return send(200,JSON.stringify(entry.reply));
     if(entry.done&&!entry.error){
       const {stream,mix,stats}=entry.value||{};
       entry.reply={streams:stream?[renderedStream(stream,mix)]:[],scan:stats||undefined};
       console.log('lookup-first-response',entry.type,stream?'match':'empty',Date.now()-entry.start);
       return send(200,JSON.stringify(entry.reply));
     }
     if(hard&&entry.job.checkpoint?.stream){
       const {stream,mix,stats}=entry.job.pinCheckpoint?.()||entry.job.checkpoint;
       entry.reply={streams:[renderedStream(stream,mix)],scan:{...stats,phase:'http-checkpoint'}};
       console.log('lookup-checkpoint-response',entry.type,Date.now()-entry.start);return send(200,JSON.stringify(entry.reply));
     }
     if(hard){console.log('lookup-deadline',entry.type,Date.now()-entry.start,entry.error?'worker-ended':'not-ready');return send(200,'{"streams":[]}')}
     if(entry.done&&entry.error)return send(502,'{"streams":[]}');
   }
   return send(ver!=='4'?200:202,JSON.stringify({ticket:token,pending:true}));
 }
 const search=/^\/api\/([456789])\//.exec(route);
 if(search){
   const args=parseRoute(route.replace('/api/'+search[1]+'/','/api/3/'));
   if(!args)return send(400,'{"streams":[]}');
   if(search[1]==='9'&&args[1]!=='channel'&&new URL(req.url,'http://local').searchParams.get('anime')==='1')args.push(true);
   if(req.method==='HEAD')return send(200,'');
   try{
     const job=resolve.begin?resolve.begin(args):{final:Promise.resolve().then(()=>resolve(args)),latest:null};
     if(job.cached){
      const {stream,mix,stats}=job.value;
      console.log('lookup-cache',args[1],'hit');
      return send(200,JSON.stringify({streams:stream?[renderedStream(stream,mix)]:[],scan:stats||undefined}));
     }
     const existing=jobTickets.get(job);
     if(existing&&tickets.has(existing)&&tickets.get(existing).until>Date.now()){
      const old=tickets.get(existing);
      console.log('lookup-resume',args[1]);
      if(old.reply)return send(200,JSON.stringify(old.reply));
      initialResult(old,existing,search[1]).catch(()=>send(502,'{\"streams\":[]}'));return;
     }
     const token=crypto.randomBytes(24).toString('hex');
     if(tickets.size>=256)tickets.delete(tickets.keys().next().value);
     const entry={job,type:args[1],start:Date.now(),until:Date.now()+120000,done:false,error:false,value:null,reply:null,polls:0,lastPoll:0};
     tickets.set(token,entry);jobTickets.set(job,token);
     console.log('lookup-start',entry.type,'v'+search[1],JSON.stringify({id:args[0],season:args[2],episode:args[3],anime:args[4]===true,job:entry.jobId=crypto.randomBytes(6).toString('hex')}));
     job.final.then(value=>{
       entry.value=value;entry.done=true;
       const stats=value?.stats;
       console.log('lookup-complete',entry.type,entry.jobId,'elapsed',Date.now()-entry.start,'polls',entry.polls,'lastPollMs',entry.lastPoll?entry.lastPoll-entry.start:-1);
       if(stats){
        const {providers,inventory,...summary}=stats;
        console.log('scan-poll',JSON.stringify({...summary,matchedProviders:providers?.filter(p=>p.outcome==='match').map(p=>p.id)}));
        if(inventory?.length)console.log('track-inventory',JSON.stringify(inventory).slice(0,5000));
        if(providers?.length)console.log('provider-timing',entry.jobId,JSON.stringify(providers));
       }
     }).catch(()=>{entry.done=true;entry.error=true;console.log('lookup-worker-ended',entry.type,Date.now()-entry.start)});
     initialResult(entry,token,search[1]).catch(()=>send(502,'{\"streams\":[]}'));return;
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
   async function respond(){return finalResult(await resolve(args))}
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
  warmPool().then(()=>{
    console.log('warm-worker-ready',JSON.stringify(workerStatus()));
    http.createServer(handler).listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Tek Yayın',manifest.version,counts));
  }).catch(()=>{console.error('warm-worker-init-failed');process.exit(1)});
}
module.exports={handler,compose,code,engine,anthologyJs};


