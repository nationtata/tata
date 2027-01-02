'use strict';
// Only fixed, hash-checked modules are executed. The HTTP client can pass
// metadata identifiers, never a destination URL, headers, or provider code.
const vm=require('node:vm'),https=require('node:https'),dns=require('node:dns').promises;
const net=require('node:net'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {fork}=require('node:child_process');
const blocks=new net.BlockList();
for(const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']){
 const [ip,len]=cidr.split('/');blocks.addSubnet(ip,Number(len));
}
function web(s){
 if(typeof s!=='string'||s.length>8192||/[\u0000-\u0020"<>\\]/.test(s))throw Error('URL');
 const u=new URL(s);
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/^(?:[\da-z_-]+\.)+[a-z]{2,}$/.test(u.hostname)||/\.(local|internal|localhost|lan|arpa|home)$/.test(u.hostname))throw Error('destination');
 return u;
}
// Pool public HTTPS connections, and revalidate every redirect destination.
const agent=new https.Agent({keepAlive:true,maxSockets:8,maxTotalSockets:64,maxFreeSockets:12,timeout:12000});
const playlistAgent=new https.Agent({keepAlive:true,maxSockets:6,maxTotalSockets:32,maxFreeSockets:8,timeout:10000});
const preflightAgent=new https.Agent({keepAlive:true,maxSockets:4,maxTotalSockets:16,maxFreeSockets:6,timeout:10000});
const directAgent=new https.Agent({keepAlive:true,maxSockets:2,maxTotalSockets:8,maxFreeSockets:4,timeout:10000});
const dnsMemo=new Map();
async function publicIP(host){
 const hit=dnsMemo.get(host);
 if(hit&&hit.until>Date.now())return hit.job;
 const job=dns.lookup(host,{family:4,all:true}).then(ips=>{
  if(!ips.length||ips.some(x=>blocks.check(x.address)))throw Error('network');
  return ips[0].address;
 }).catch(e=>{dnsMemo.delete(host);throw e});
 if(dnsMemo.size>=400)dnsMemo.delete(dnsMemo.keys().next().value);
 dnsMemo.set(host,{until:Date.now()+30000,job});
 return job;
}
function abortable(p,signal){
 if(!signal)return p;
 if(signal.aborted){p.catch(()=>{});return Promise.reject(Error('deadline'))}
 return new Promise((resolve,reject)=>{
   const stop=()=>reject(Error('deadline'));
   signal.addEventListener('abort',stop,{once:true});
   p.then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
 });
}
function probeTimeout(options={}){return options.tyDirectMetadata?3500:options.tySegmentMetadata?1000:options.tyMediaProbe?2400:options.tySubtitleProbe?2200:options.tyPlaylist?6500:10000}
async function safeFetch(url,options={},redirects=0,overallSignal){
 const u=web(String(url));
 const method=String(options.method||'GET').toUpperCase();
 const subtitleGet=options.tySubtitleProbe===true&&method==='GET';
 if(subtitleGet&&options.tyMediaProbe||options.tyDirectMetadata&&(method!=='HEAD'||options.tyMediaProbe||options.tySubtitleProbe||options.tySegmentMetadata||options.tyPlaylist))throw Error('probe conflict');
 if(!['GET','HEAD','POST'].includes(method))throw Error('method');
 if(method!=='HEAD'&&!options.tyMediaProbe&&/\.(?:mp4|mkv|webm|mov|m4v|mp3|aac|m4a|wav|flac|ts|m4s|ac3|eac3)(?:$|[?#])/i.test(u.href))throw Error('media body unsupported');
 const signal=overallSignal||AbortSignal.timeout(probeTimeout(options));
 const headers={};
 for(const [k,v] of new Headers(options.headers||{})){
   if(!/^(host|connection|proxy-.*|x-forwarded-.*|forwarded|transfer-encoding|content-length|upgrade|authorization|accept-encoding)$/i.test(k))headers[k]=v;
 }
 headers['accept-encoding']='identity';
  // A strictly bounded, permission-respecting first-byte check; never retrieve media bodies.
  if(options.tyMediaProbe){if(method!=='GET')throw Error('media probe method');headers.range='bytes=0-0';}
 if(!headers['user-agent'])headers['user-agent']='node';
 const ip=await abortable(publicIP(u.hostname),signal);
 const body=options.body==null?null:Buffer.from(typeof options.body==='string'?options.body:String(options.body));
 if(body&&body.length>262144)throw Error('request too large');
 return new Promise((resolve,reject)=>{
   const req=https.request(u,{method,headers,agent:options.tyDirectMetadata?directAgent:options.tySegmentMetadata||options.tyMediaProbe?preflightAgent:options.tyPlaylist?playlistAgent:agent,signal,family:4,
     lookup:(host,opts,cb)=>opts.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4)},res=>{
     const status=res.statusCode;
     if(status>=300&&status<400&&res.headers.location){
       res.resume();
       if(options.redirect==='error')return reject(Error('redirect'));
       if(options.redirect==='manual'){
         const r=new Response(null,{status,headers:res.headers});Object.defineProperty(r,'url',{value:u.href});return resolve(r);
       }
       if(redirects>=3||!['GET','HEAD'].includes(method))return reject(Error('redirect'));
       let dest;try{dest=web(new URL(res.headers.location,u).href)}catch(e){return reject(e)}
       const forwarded={...headers};
       // Never forward cookies to another origin.
       if(dest.origin!==u.origin)delete forwarded.cookie;
       return safeFetch(dest.href,{...options,headers:forwarded},redirects+1,signal).then(resolve,reject);
     }
     if(method!=='HEAD'&&status>=400){
       res.destroy();const r=new Response(null,{status,headers:res.headers});Object.defineProperty(r,'url',{value:u.href});return resolve(r);
     }
     if(method!=='HEAD'&&!options.tyMediaProbe&&/^(audio|video)\//i.test(res.headers['content-type']||'')&&!/mpegurl/i.test(res.headers['content-type']||'')){
       res.destroy();return reject(Error('media body unsupported'));
     }
     if(subtitleGet){
       // Inspect at most a short subtitle text prefix, never proxy/store media.
       // Client gets the original provider URL; normal HTTPS/DNS/redirect policy applies.
       const mime=String(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
       const encoding=String(res.headers['content-encoding']||'identity').toLowerCase();
       const allowed=/^(text\/(vtt|plain|srt|x-srt|x-ass|x-ssa|ass|ssa)|application\/(x-subrip|srt|x-ass|x-ssa|octet-stream)|binary\/octet-stream)$/.test(mime)||!mime;
       if(!allowed||encoding!=='identity'||![200,206].includes(status)){
         res.destroy();
         const r=new Response(null,{status,headers:res.headers});Object.defineProperty(r,'url',{value:u.href});return resolve(r);
       }
       const cap=16384,chunks=[];let size=0,done=false;
       const finish=()=>{
         if(done)return;done=true;
         const r=new Response(Buffer.concat(chunks,size),{status,headers:res.headers});
         Object.defineProperty(r,'url',{value:u.href});resolve(r);res.destroy();
       };
       res.on('error',e=>{if(!done)reject(e)});
       res.on('data',part=>{
         if(done)return;
         const n=Math.min(part.length,cap-size);
         if(n>0){chunks.push(Buffer.from(part.subarray(0,n)));size+=n}
         if(size>=cap)finish();
       });
       res.on('end',finish);return;
     }
     if(options.tyMediaProbe){
        // Resolve on the first received byte, then close the transport. 403 is handled above.
        // This is an access check, not a downloader or an access-control workaround.
        let settled=false;
        const finish=()=>{if(settled)return;settled=true;resolve(new Response(null,{status,headers:res.headers}));res.destroy()};
        res.on('data',finish);res.on('end',finish);res.on('error',reject);return;
      }
      const chunks=[];let size=0,prefixChecked=false;
     res.on('error',reject);
     res.on('data',part=>{
       size+=part.length;
       if(size>2500000){res.destroy();reject(Error('response too large'));return}
       chunks.push(part);
       // A playlist inspection reads text only. A binary media response is rejected.
       if(options.tyPlaylist&&!prefixChecked&&size>=16&&!res.headers['content-encoding']){
         prefixChecked=true;
         if(!Buffer.concat(chunks).subarray(0,32).toString('utf8').trimStart().startsWith('#EXTM3U')){res.destroy();reject(Error('not a playlist'))}
       }
     });
     res.on('end',()=>{
       try{
         let bytes=Buffer.concat(chunks);
         const decompress={gzip:zlib.gunzipSync,br:zlib.brotliDecompressSync,deflate:zlib.inflateSync}[res.headers['content-encoding']];
         if(decompress)bytes=decompress(bytes,{maxOutputLength:4000000});
         if(options.tyPlaylist&&!bytes.toString('utf8').trimStart().startsWith('#EXTM3U'))throw Error('not a playlist');
         const r=new Response([204,205,304].includes(status)||method==='HEAD'?null:bytes,{status,headers:res.headers});
         Object.defineProperty(r,'url',{value:u.href});
         resolve(r);
       }catch(e){reject(e)}
     });
   });
   req.on('error',reject);req.end(body);
 });
}

function isDiscoveryRead(url,opts={}){
 if(!opts?.tyProviderId||String(opts.method||'GET').toUpperCase()!=='GET'||opts.body!=null||opts.tyPlaylist||opts.tyMediaProbe||opts.tySubtitleProbe||opts.tySegmentMetadata||opts.tyDirectMetadata)return false;
 try{
   const u=web(String(url));
   if(/\.(?:m3u8|mp4|mkv|webm|mov|m4v|mp3|aac|m4a|wav|flac|ts|m4s|ac3|eac3)(?:$|[?#])/i.test(u.href))return false;
   if([...u.searchParams.keys()].some(k=>/^(?:t|s|e|key|api[_-]?key|token|access[_-]?token|auth|signature|sig|policy|expire[s]?|exp|x-amz-.*)$/i.test(k)))return false;
   return ![...new Headers(opts.headers||{}).keys()].some(k=>/cookie|authorization|token|key|range/i.test(k));
 }catch{return false}
}
function discoveryTransient(response,error){
 if(error)return ['EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT'].includes(error.code)?error.code:(error.name==='TimeoutError'||error.cause?.name==='TimeoutError')?'TIMEOUT':null;
 if(!response||response.headers?.get('retry-after'))return null;
 return [500,502,503,504].includes(response.status)?'HTTP_'+response.status:null;
}
async function retryDiscoveryRead(read,{eligible,deadline,signal,takeRetry,onRetry=()=>{},delay=()=>new Promise(r=>setTimeout(r,60))}){
 let response,error;
 try{response=await read()}catch(e){error=e}
 const reason=eligible?discoveryTransient(response,error):null;
 if(!reason||signal?.aborted||Date.now()+450>=deadline||!takeRetry()){
   if(error)throw error;return response;
 }
 await delay();
 if(signal?.aborted||Date.now()+350>=deadline){if(error)throw error;return response}
 onRetry(reason);
 // A bounded second GET only; no repeated retry, no access-control workaround.
 return read(AbortSignal.timeout(Math.max(1,Math.min(1400,deadline-Date.now()))));
}
function parseRoute(path){
 const live=/^\/api\/3\/channel\/([a-z0-9_.-]{1,110})\.json$/i.exec(path);
 if(live && /^[a-z0-9]/i.test(live[1]))return ['tv:'+live[1],'channel',null,null];
 const m=/^\/api\/3\/(movie|tv)\/((?:tt)?\d{1,12})(?:\/(\d{1,4})\/(\d{1,6}))?\.json$/.exec(path);
 if(!m||(m[1]==='tv'?!m[3]||!Number(m[4]):!!m[3]))return null;
 return [m[2],m[1],m[3]==null?null:+m[3],m[4]==null?null:+m[4]];
}
async function mapId(id,type,get=safeFetch){
 if(!id.startsWith('tt'))return id;
 const resp=await get('https://v3-cinemeta.strem.io/meta/'+(type==='movie'?'movie':'series')+'/'+id+'.json');
 const meta=(await resp.json()).meta;
 if(!resp.ok||!meta||meta.imdb_id!==id&&meta.id!==id||!/^\d+$/.test(meta.moviedb_id))throw Error('metadata');
 return String(meta.moviedb_id);
}
function cleanHeaders(h){
 const result={};
 for(const [k,v] of (h instanceof Headers?h.entries():Object.entries(h||{}))){
   if(/^(referer|origin|user-agent|accept|accept-language|range)$/i.test(k)&&typeof v==='string'&&v.length<4096&&!/[\r\n]/.test(v))result[k]=v;
 }
 return result;
}
function normalize(s){
 const subtitles=[];
 for(const sub of Array.isArray(s.subtitles)?s.subtitles:[]){
   try{
     const url=web(sub.url).href;
     const language=String(sub.language||sub.lang||'und').slice(0,64);
     const raw=String(sub.lang||language).toLowerCase().trim();
     const aliases={'turkish':'tr','tur':'tr','türkçe':'tr','turkce':'tr','english':'en','eng':'en','ingilizce':'en','korean':'ko','kor':'ko','korece':'ko'};
     const lang=aliases[raw]||raw;
     const headers=cleanHeaders(sub.headers),name=lang==='tr'?'Türkçe':String(sub.name||language).slice(0,90);
     const anime=s._animeProfile===true;
     if(anime&&(lang!=='tr'||!['vtt','srt','ass','ssa'].includes(sub.format)))continue;
     const id=anime?'tek-'+crypto.createHash('sha256').update(JSON.stringify([url,Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]).sort()])).digest('hex').slice(0,20):'tek-'+subtitles.length;
     if(subtitles.some(x=>x.id===id))continue;
     subtitles.push({id,url,language,lang,name,label:name,headers,format:typeof sub.format==='string'?sub.format:undefined,...(anime?{langCode:'tur',title:name}:lang==='tr'?{title:name}:{})});
   }catch{}
   if(subtitles.length===1000)break;
 }
 const result={name:'Tek Yayın',title:'Tek Yayın',provider:'tek_yayin_nationtata',
   url:web(s.url).href,headers:cleanHeaders(s.headers),subtitles};
 if(s.type==='hls'||s.isHls||/\.m3u8($|\?)/i.test(result.url)){result.type='hls';result.isHls=true;result.format='hls'}
 return result;
}
// A/B speed trial: only İzlelan movie/series modules are eligible.
// Retain the packed Anthology registry for rollback and the existing live-TV path.
function activeProviders(list,type,anime=false){
 if(type==='channel')return list.filter(p=>p.id==='anthology_tv');
 const anthologyAnimeEnabled=process.env.TY_ANTHOLOGY_ANIME!=='false';
 const animeAccessDenied=new Set(['anthology_animeprax','anthology_anizium','anthology_anizm']);
 return list.filter(p=>p.source==='izlelan'&&p.types.includes(type)||anthologyAnimeEnabled&&anime===true&&p.source==='anthology'&&p.group==='ANTHOLOGY_ANIME'&&p.anime===true&&!animeAccessDenied.has(p.id)&&p.types.includes(type));
}
let compiledEngine,compiledAnthologySource,compiledAnthology,composeMix;
const providerHistory=new Map(),verifiedDubHistory=new Map();
function rememberedDubProviders(type,id,now=Date.now()){
 const rec=verifiedDubHistory.get(JSON.stringify([type,id]));
 return rec&&rec.until>now?rec.providers.slice():[];
}
function rememberDubProviders(type,id,inventory,now=Date.now()){
 const key=JSON.stringify([type,id]),old=rememberedDubProviders(type,id,now);
 const fresh=[...new Set(inventory.filter(x=>x.audio?.includes('tr')&&x.provider).map(x=>x.provider.split('/').at(-1)))].sort();
 if(!fresh.length)return;
 if(verifiedDubHistory.size>=128&&!verifiedDubHistory.has(key))verifiedDubHistory.delete(verifiedDubHistory.keys().next().value);
 verifiedDubHistory.set(key,{providers:[...new Set(fresh.concat(old))].slice(0,8),until:now+3600000});
}
// Keep learning across recycled/cold workers. Only typed IDs and registry
// provider IDs are persisted; no stream URLs, headers, tokens or subtitle data.
function createDubHistoryStore(file,now=Date.now){
 const fs=require('node:fs'),known=new Set(require('./registry.json').map(p=>p.id)),entries=new Map();
 function key(type,id){return ['tv','movie'].includes(type)&&/^(tt)?[0-9]{1,12}$/.test(String(id))?type+':'+id:null}
 function clean(record){
   if(!record||!Number.isFinite(record.until)||record.until<=now()||record.until>now()+3601000)return null;
   const providers=[...new Set(Array.isArray(record.providers)?record.providers.filter(p=>known.has(p)):[])].slice(0,8);
   const meta=record.meta&&/^[a-z]{2}$/.test(record.meta.language)&&typeof record.meta.anime==='boolean'?{language:record.meta.language,anime:record.meta.anime}:null;
   return {providers,meta,until:record.until};
 }
 try{if(file&&fs.statSync(file).size<=96000){for(const [id,record] of Object.entries(JSON.parse(fs.readFileSync(file,'utf8'))).slice(0,128)){
   const m=/^(tv|movie):((?:tt)?[0-9]{1,12})$/.exec(id),valid=clean(record);if(m&&valid)entries.set(id,valid);
 }}}catch{}
 function read(type,id){const k=key(type,id),v=clean(entries.get(k));if(!v)entries.delete(k);return v||{providers:[],meta:null}}
 function record(type,id,providers,meta){
   const k=key(type,id);if(!k)return;
   const old=read(type,id),next=clean({providers:[...new Set([...(providers||[]),...old.providers])],meta:meta||old.meta,until:now()+3600000});
   if(!next||!next.providers.length&&!next.meta)return;
   entries.delete(k);entries.set(k,next);
   for(const [id,v] of entries)if(!clean(v))entries.delete(id);
   while(entries.size>128)entries.delete(entries.keys().next().value);
   if(file)try{const temp=file+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(Object.fromEntries(entries)),{mode:0o600});fs.renameSync(temp,file)}catch{}
 }
 return {read,record};
}
let sharedDubHistory;
function parentHistory(){
 if(!sharedDubHistory)sharedDubHistory=createDubHistoryStore(process.env.TY_HISTORY_FILE||require('node:path').join(require('node:os').tmpdir(),'tek-yayin-dub-history-v1.json'));
 return sharedDubHistory;
}
// Only verified title metadata, not stream URLs or credentials, survives a job.
// Movie and TV IDs have separate namespaces; episodes reuse their parent metadata.
const titleMetadataCache=new Map();
function verifiedTitleMetadata(meta,id){
 if(!meta||String(meta.id)!==String(id)||!/^[a-z]{2}$/.test(meta.original_language))return null;
 const animation=Array.isArray(meta.genres)&&meta.genres.some(g=>g?.id===16);
 const japanese=meta.original_language==='ja'||(Array.isArray(meta.origin_country)&&meta.origin_country.includes('JP'))||(Array.isArray(meta.production_countries)&&meta.production_countries.some(c=>c?.iso_3166_1==='JP'));
 return {language:meta.original_language,anime:animation&&japanese};
}
function titleMetadataKey(type,id){return type+':'+String(id)}
function rememberTitleMetadata(type,id,meta,now=Date.now()){
 if(!['tv','movie'].includes(type))return null;
 const value=verifiedTitleMetadata(meta,id);if(!value)return null;
 if(titleMetadataCache.size>=512)titleMetadataCache.delete(titleMetadataCache.keys().next().value);
 titleMetadataCache.set(titleMetadataKey(type,id),{value,until:now+3600000});return value;
}
function cachedTitleMetadata(type,id,now=Date.now()){
 const key=titleMetadataKey(type,id),entry=titleMetadataCache.get(key);
 if(!entry)return null;if(entry.until<=now){titleMetadataCache.delete(key);return null}
 return entry.value;
}
const anthologyConfigCache=new Map();
const anthologyConfigMain='https://raw.githubusercontent.com/falsisdev/anthology/main/config.json';
const anthologyConfigPinned='https://raw.githubusercontent.com/falsisdev/anthology/239c30acaf3f7a2beaba9769dcd4bab9299ef263/config.json';
function prepareWorker(){
 if(!compiledEngine){
   const {engine,anthologyJs,compose}=require('./server');
   compiledEngine=new vm.Script(engine,{filename:'tek-yayin-packed.js'});composeMix=compose;
   compiledAnthologySource=anthologyJs;
   try{require('cheerio')}catch{} // warm the installed HTML adapter, if present
 }
 return compiledEngine;
}
async function resolveOne(args,state={},publish=()=>{},hardDeadline=0){
 const controller=new AbortController(),timers=new Set();
 function schedule(fn,ms,...rest){if(controller.signal.aborted)return null;const timer=setTimeout(()=>{timers.delete(timer);fn(...rest)},ms);timers.add(timer);return timer}
 function unschedule(timer){clearTimeout(timer);timers.delete(timer)}
 try{return await resolveOneInner(args,state,publish,hardDeadline,controller.signal,schedule,unschedule)}
 finally{controller.abort();for(const timer of timers)clearTimeout(timer);timers.clear()}
}
async function resolveOneInner(args,state,publish,hardDeadline,jobSignal,schedule,unschedule){
 const start=Date.now(),script=prepareWorker();
 // Shared DNS/TLS pools are warm, but each lookup owns a new sandbox, memo,
 // deadline and abort controller. No provider or media result leaks across jobs.
 const get=(url,opts={},retrySignal)=>{
   const requested=String(url),config=requested===anthologyConfigMain;
   const target=config?anthologyConfigPinned:requested;
   if(config&&(!opts.method||String(opts.method).toUpperCase()==='GET')){
     const hit=anthologyConfigCache.get(target);
     if(hit&&hit.until>Date.now()){
       const cached=new Response(hit.body,{status:hit.status,headers:hit.headers});
       Object.defineProperty(cached,'url',{value:target});return Promise.resolve(cached);
     }
   }
   return safeFetch(target,opts,0,AbortSignal.any([jobSignal,AbortSignal.timeout(probeTimeout(opts)),...(retrySignal?[retrySignal]:[])])).then(async response=>{
     if(config&&response.ok){
       const body=await response.text();
       if(body.length<512000){
         if(anthologyConfigCache.size>=4)anthologyConfigCache.delete(anthologyConfigCache.keys().next().value);
         anthologyConfigCache.set(target,{body,status:response.status,headers:[...response.headers],until:Date.now()+600000});
       }
       const cached=new Response(body,{status:response.status,headers:response.headers});
       Object.defineProperty(cached,'url',{value:response.url||target});return cached;
     }
     return response;
   });
 };
 const id=await mapId(args[0],args[1],get);const metadataMs=Date.now()-start;
 let mix=null,checkpoint=null,budget=1200,anthologyLoaded=false;
 const rememberedMetadata=cachedTitleMetadata(args[1],id)||state.sharedHistory?.meta||null;
 let originalLanguage=rememberedMetadata?.language||'';
 const memo=new Map();
 let memoBytes=0;
 const registry=require('./registry.json');
 const moduleURLs=new Set(registry.map(x=>x.url));
 const networkStats=new Map();let discoveryRetries=0;const discoveryRetryReasons={},retriedDiscoveryKeys=new Set();
 async function network(url,opts){
   const provider=typeof opts?.tyProviderId==='string'?opts.tyProviderId:null;
   if(!provider)return networkInner(url,opts);
   const diag=networkStats.get(provider)||{requests:0,ok:0,denied:0,throttled:0,timeout:0,failed:0,http:{}};
   networkStats.set(provider,diag);diag.requests++;
   try{
     const r=await networkInner(url,opts);
     diag.http[r.status]=(diag.http[r.status]||0)+1;
     if(r.ok)diag.ok++;
     else if([401,403,451].includes(r.status))diag.denied++;
     else if(r.status===429)diag.throttled++;
     else if(r.status>=500)diag.failed++;
     return r;
   }catch(e){
     if(opts?.tyProviderSignal?.aborted||/abort|time budget|deadline|timeout/i.test(e?.message||''))diag.timeout++;
     else{
       diag.failed++;
       const code=String(e?.code||''),message=String(e?.message||'');
       const reason=/^(ENOTFOUND|EAI_AGAIN)$/.test(code)?'DNS':/^(ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH)$/.test(code)?'CONNECTION':/CERT|TLS|SSL/.test(code)?'TLS':/media body unsupported/.test(message)?'MEDIA_BODY_UNSUPPORTED':/destination|network/.test(message)?'DESTINATION_POLICY':/response too large|request too large|limit/.test(message)?'LIMIT':/not a playlist/.test(message)?'FORMAT':/redirect/.test(message)?'REDIRECT_POLICY':'OTHER';
       diag.failureReasons??={};diag.failureReasons[reason]=(diag.failureReasons[reason]||0)+1;
     }
     throw e;
   }
 }
 async function networkInner(url,opts){
   opts=opts||{};
   if(jobSignal.aborted)throw Error('deadline');
   if(--budget<0)throw Error('limit');
   if(url==='https://local.example/v1/mix'){
     const obj=JSON.parse(opts.body);composeMix(obj);mix=obj;
     return {ok:true,json:async()=>({key:'0'.repeat(48)})};
   }
   if(moduleURLs.has(url))throw Error('not bundled');
   const signal=opts?.tyProviderSignal;
   if(signal?.aborted)throw Error('deadline');
   if(opts?.tySubtitleProbe||opts?.tySegmentMetadata||opts?.tyDirectMetadata||opts?.body||opts?.method&&opts.method.toUpperCase()!=='GET')return abortable(get(url,opts),signal);
   const key=JSON.stringify([url,[...new Headers(opts?.headers||{}).entries()],!!opts?.tyPlaylist,!!opts?.tyMediaProbe,opts?.redirect||'follow']);
   if(!memo.has(key)){
     const canRetry=args[1]!=='channel'&&isDiscoveryRead(url,opts);
     const read=retrySignal=>get(url,opts,retrySignal);
     const retryDeadline=hardDeadline?hardDeadline-2000:start+6200;
     memo.set(key,retryDiscoveryRead(read,{eligible:canRetry,deadline:retryDeadline,signal:jobSignal,
       takeRetry:()=>{if(discoveryRetries>=6||retriedDiscoveryKeys.has(key)||signal?.aborted||budget<=0)return false;retriedDiscoveryKeys.add(key);discoveryRetries++;budget--;return true},
       onRetry:reason=>{discoveryRetryReasons[reason]=(discoveryRetryReasons[reason]||0)+1;
         const diag=networkStats.get(opts?.tyProviderId);if(diag){diag.retries=(diag.retries||0)+1;diag.retryReasons??={};diag.retryReasons[reason]=(diag.retryReasons[reason]||0)+1;}}
     }).then(async r=>{
       const b=Buffer.from(await r.arrayBuffer());
       if(b.length>300000||memoBytes+b.length>5000000)memo.delete(key);
       else memoBytes+=b.length;
       return {b,status:r.status,headers:r.headers,url:r.url};
     }).catch(e=>{memo.delete(key);throw e}));
   }
   const {b,status,headers,url:href}=await abortable(memo.get(key),signal);
   // Learn the title's original language only from metadata already requested by providers.
   try{
     const u=new URL(href);
     if(u.hostname==='api.themoviedb.org'&&new RegExp('^/3/'+(args[1]==='tv'?'tv':'movie')+'/'+id+'/?$').test(u.pathname)){
       const meta=status===200?rememberTitleMetadata(args[1],id,JSON.parse(b.toString('utf8'))):null;
       if(meta){
         originalLanguage=meta.language;ctx.TY_ORIGINAL_LANG=originalLanguage;
         if(meta.anime){
           const newlyDetected=ctx.TY_ANIME!==true;ctx.TY_ANIME=true;loadAnthology();
           if(newlyDetected){ctx.TY_ON_ANIME?.();pump()}
         }
       }
     }
   }catch{}
   const r=new Response([204,205,304].includes(status)?null:b,{status,headers});
   Object.defineProperty(r,'url',{value:href});return r;
 }
 const ctx=vm.createContext({module:{exports:{}},require:k=>{
    if(['cheerio','react-native-cheerio','cheerio-without-node-native'].includes(k))return require('cheerio');
    throw Error('Unavailable module');
 },fetch:network,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,btoa,AbortController,AbortSignal,setTimeout:schedule,clearTimeout:unschedule,console:{log(){},warn(){},error(){}}},
 {codeGeneration:{strings:false,wasm:false}});
 function loadAnthology(){
   if(process.env.TY_ANTHOLOGY_ANIME==='false'||anthologyLoaded||!compiledAnthologySource)return;
   if(!compiledAnthology)compiledAnthology=new vm.Script(compiledAnthologySource,{filename:'tek-yayin-anthology-anime-1.8.45.js'});
   compiledAnthology.runInContext(ctx);anthologyLoaded=true;
 }
 const vmStart=Date.now();script.runInContext(ctx,{timeout:4500});const vmMs=Date.now()-vmStart;
 ctx.TY_PROVIDER_HISTORY=Object.fromEntries(providerHistory.get(args[1])||[]);ctx.TY_ANIME=args[4]===true||rememberedMetadata?.anime===true;ctx.TY_ORIGINAL_LANG=originalLanguage;ctx.TY_METADATA_KNOWN=!!rememberedMetadata;ctx.TY_REQUEST_IMDB=/^tt/.test(args[0])?args[0]:null;ctx.TY_PROVIDER_NETWORK=id=>structuredClone(networkStats.get(id)||{});
 ctx.TY_SCAN=true;ctx.TY_FAST_SCAN_MS=6200;ctx.TY_FAST_TOTAL_MS=8900;ctx.TY_ORIGIN='https://local.example';
 if(ctx.TY_ANIME===true)loadAnthology();
 if(hardDeadline&&args[1]!=='channel'){
   const remaining=hardDeadline-Date.now();
   if(remaining<400)return {stream:null,mix:null,stats:{phase:'metadata-deadline'}};
   ctx.TY_HARD_DEADLINE=true;ctx.TY_ADAPTIVE=true;ctx.TY_PROVIDER_LANES=10;ctx.TY_PROVIDER_EXTRA=4;ctx.TY_PROVIDER_EXPAND_MS=1000;
   ctx.TY_FAST_TOTAL_MS=remaining;ctx.TY_DIRECT_DEADLINE=hardDeadline-350;ctx.TY_AUDIO_STABILITY=true;ctx.TY_AUDIO_DEADLINE=hardDeadline-650;ctx.TY_VERIFIED_DUB_HISTORY=[...new Set([...(state.sharedHistory?.providers||[]),...rememberedDubProviders(args[1],id)])].slice(0,8);
   ctx.TY_FAST_SCAN_MS=Math.max(1,Math.min(7100,remaining-1800));
   ctx.TY_SCAN_MS=ctx.TY_FAST_SCAN_MS;
   ctx.TY_READY_ONLY=true;
 }
 ctx.TY_VERIFY_CHILD=args[1]!=='channel';
  ctx.TY_VERIFY_SEGMENTS=args[1]!=='channel'&&process.env.TY_VERIFY_SEGMENTS!=='false';
 state.pin=()=>{};
 const checked=new Map(),running=new Set(),attempted=new Set();
 let latestRows=[];
 function pump(){
   if(jobSignal.aborted)return;
   if(ctx.TY_ANIME===true)latestRows.slice().sort(ctx.tyCompare).forEach(s=>ctx.tyAnimeStartChecks(s));
   else ctx.tyStartAlternativeDirectChecks(latestRows,hardDeadline||undefined);
   const options=ctx.tyUnique(latestRows.filter(s=>ctx.tyHls(s)),s=>s.url+'|'+ctx.tyHeaderKey(s)).sort((a,b)=>ctx.TY_ANIME===true?ctx.tyProviderRank(a)-ctx.tyProviderRank(b)||ctx.tyCompare(a,b):ctx.tyCompare(a,b));
   for(const candidate of options){
     const cap=hardDeadline?16:8;
     const priority=ctx.TY_ANIME===true&&ctx.tyProviderRank(candidate)<4||ctx.TY_ANIME!==true&&ctx.tyAudioLanguages(candidate).includes('tr');
     if(running.size>=cap)break;
     if(hardDeadline&&(ctx.TY_ANIME===true||!originalLanguage||options.some(s=>ctx.tyAudioLanguages(s).includes('tr')&&!attempted.has(s.url+'|'+ctx.tyHeaderKey(s))))&&!priority&&running.size>=cap-2)continue;
     const k=candidate.url+'|'+ctx.tyHeaderKey(candidate);
     if(attempted.has(k))continue;
     attempted.add(k);running.add(k);
     ctx.tyProbeHls(candidate).then(g=>{if(g)checked.set(k,g)}).catch(()=>{}).finally(()=>{running.delete(k);pump()});
   }
 }
 ctx.TY_PROGRESS=rows=>{latestRows=rows.slice();pump()};
 ctx.TY_CLEAR_CHECKPOINT=()=>{checkpoint=null;publish({clearCheckpoint:true})};
 ctx.TY_SAVE_CHECKPOINT=(raw,profile)=>{
   const stream=normalize(raw);
   const snapshot={stream,mix:stream.url.startsWith('https://local.example/')?structuredClone(mix):null,stats:{phase:'verified-checkpoint',profile:structuredClone(profile),originalLanguage,selectedProvider:ctx.TY_SELECTED_PROVIDER||null,merged:structuredClone(ctx.TY_MIX_STATS),parts:structuredClone(ctx.TY_SELECTED_PARTS),subtitleAudit:structuredClone(ctx.TY_SUBTITLE_AUDIT),ms:Date.now()-start}};
   // This is an internal, fully verified fallback, not a provisional user result.
   checkpoint=snapshot;publish({checkpoint:snapshot});
 };
 // Keep anime module descriptors available so trusted metadata discovered in
 // an early İzlelan request can route the same job into Anthology Anime. The
 // engine never loads or runs these modules unless TY_ANIME becomes true.
 ctx.TY_LIST=activeProviders(ctx.TY_LIST,args[1],true);
 let rows;
 if(args[1]==='channel'){
    const tv=ctx.tyLoad(ctx.TY_LIST.find(p=>p.id==='anthology_tv'),'',network);
    const items=await tv({type:'channel',id});
    rows=await ctx.tyMerge((Array.isArray(items)?items:[]).filter(x=>x&&ctx.tyValid(x.url)&&x.url.startsWith('https://')&&!x.drm),0);
 }else rows=await ctx.module.exports.getStreams(id,args[1],args[2],args[3]);
 const usedCheckpoint=ctx.TY_USE_CHECKPOINT&&checkpoint;
 const stream=usedCheckpoint?checkpoint.stream:rows[0]?normalize(rows[0]):null;
 let stats=ctx.TY_STATS;
 if(stats){
   const rows=ctx.tyUnique(ctx.TY_ROWS,s=>s.url);
   stats.calls=1200-budget;stats.metadataMs=metadataMs;stats.vmMs=vmMs;
   stats.discoveryRetry={reserved:discoveryRetries,reasons:discoveryRetryReasons};stats.directPreflight=ctx.tyDirectAudit?.()||[];
   stats.discoveryRuntime={mode:'render-vm',anthologyConfigRevision:'239c30acaf3f',headersAPI:true,unavailableModuleProviders:(stats.providers||[]).filter(p=>Object.keys(p.unavailableModules||{}).length).length};
   stats.originalLanguage=originalLanguage||null;stats.titleMetadataCacheHit=!!rememberedMetadata;stats.playbackPreflight=ctx.tyPlaybackAudit?.()||[];stats.animeExtension=ctx.TY_ANIME_EXTENSION_AUDIT||[];
   stats.playableManifests=ctx.TY_PROBE_OK?.size||checked.size;stats.audioGraceMs=ctx.TY_AUDIO_GRACE_MS||0;stats.audioValidation=ctx.tyAudioAudit?.()||[];stats.audioRenditionAudit=ctx.tyAudioAudit?.(true)||[];
   stats.native=ctx.TY_BASE_COUNTS;
   stats.manifests=ctx.TY_HLS_PROBED;
   stats.inventory=ctx.TY_INVENTORY||[];
   stats.finalCandidate=usedCheckpoint?ctx.TY_MIX_STATS:undefined;
   stats.merged=usedCheckpoint?checkpoint.stats.merged:ctx.TY_MIX_STATS;
   stats.subtitles=stream?.subtitles?.length||0;
   stats.subtitleAudit=usedCheckpoint?checkpoint.stats.subtitleAudit:ctx.TY_SUBTITLE_AUDIT;
   stats.selectedProvider=usedCheckpoint?checkpoint.stats.selectedProvider:ctx.TY_SELECTED_PROVIDER||null;
   stats.selectionPolicy={aceFallback:String(stats.selectedProvider||'').split('/').at(-1)==='ace',animePriority:['law','anthology_asyaanimeleri'],policy:'ACE_LAST_USABLE'};
   stats.selectedParts=usedCheckpoint?checkpoint.stats.parts:ctx.TY_SELECTED_PARTS;
   stats.declaredInventory=ctx.TY_DECLARED_INVENTORY||[];
   const selected=usedCheckpoint?checkpoint.stats.profile:stats.merged||stats.native||{};
   const selectedQualities=selected?.qualities||[];
   const manifestQualities=[...new Set(stats.inventory.flatMap(i=>i.qualities))];
   const verifiedQualities=[...new Set(stats.inventory.flatMap(i=>i.accessVerifiedQualities||i.qualities))];
   stats.omittedManifestQualities=manifestQualities.filter(q=>!selectedQualities.includes(q));
   stats.mergeStatus=stream?(usedCheckpoint?'CHECKPOINT':stats.merged?'MERGED':'FALLBACK'):'NOT_PLAYABLE';
   stats.omittedVerifiedQualities=verifiedQualities.filter(q=>!selectedQualities.includes(q));
   stats.omittedQualityDetails=stats.omittedManifestQualities.map(quality=>{
     const candidates=stats.inventory.filter(i=>i.qualities.includes(quality)).map(i=>({provider:i.provider,timelineVerified:(i.timelineVerifiedQualities||[]).includes(quality),accessVerified:(i.accessVerifiedQualities||[]).includes(quality),metadataOnlyAudio:i.metadataOnlyAudio||[],embeddedAudio:i.embeddedAudio===true,encrypted:i.encrypted===true,playlistVariables:i.playlistVariables===true}));
     const reason=candidates.length&&candidates.every(i=>i.encrypted)?'ENCRYPTED_PLAYLIST':candidates.length&&candidates.every(i=>!i.accessVerified)?'VIDEO_ACCESS_NOT_VERIFIED':candidates.length&&candidates.every(i=>!i.timelineVerified)?'TIMELINE_NOT_VERIFIED':candidates.length&&candidates.every(i=>i.embeddedAudio)?'INBAND_AUDIO_OR_COMPATIBILITY_NOT_VERIFIED':'NOT_SELECTED_AFTER_COMPATIBILITY_AND_PROFILE_RANKING';
     return {quality,candidates,reason};
   });
   if(stats.anime){
     const declared=stats.native?.declaredLanguages||[];
     const tracks=usedCheckpoint?(checkpoint.mix?.audio||[]):ctx.TY_SELECTED_PAYLOAD?.audio||[];
     const original=originalLanguage;
     stats.originalAudioEvidence=!stream?'NOT_SELECTED':tracks.some(t=>t.lang===original&&t.metadataOnly)?'HEAD_UNSUPPORTED_METADATA_ONLY':tracks.some(t=>!t.declaredOnly&&t.lang===original)?'PLAYLIST_TRACK_METADATA':tracks.some(t=>t.lang===original)||declared.some(l=>l===original||l==='original')?'PROVIDER_DECLARATION_ONLY':'UNVERIFIED';
   }
   stats.dubDeclared=stats.declaredInventory.some(i=>i.declaredAudio.includes('tr'))||stats.audioValidation.some(i=>i.declared>0);
   stats.dubVerified=stats.inventory.some(i=>i.audio.includes('tr'));
   stats.dubSelected=usedCheckpoint?!!selected?.dub:!!selected?.languages?.includes('tr');
   const selectedPayload=usedCheckpoint?checkpoint.mix:ctx.TY_SELECTED_PAYLOAD;
   stats.metadataOnlyAudioSelected=!!ctx.tyPayloadMetadataOnly(selectedPayload);
   stats.dubMetadataOnlySelected=!!(selectedPayload?.nativeGroups?selectedPayload.nativeGroups.audio.flatMap(g=>g.tracks):selectedPayload?.audio||[]).some(a=>a.lang==='tr'&&a.metadataOnly);
   stats.anthologyContribution={providerMatches:stats.sourceBreakdown?.anthology?.matched||0,declaredResults:stats.declaredInventory.filter(i=>String(i.provider||'').startsWith('anthology/')).length,verifiedGroups:stats.inventory.filter(i=>String(i.provider||'').startsWith('anthology/')).length,selectedBase:String(stats.selectedProvider||'').startsWith('anthology/')};
   stats.featureStatus=stats.dubMetadataOnlySelected?'TURKISH_AUDIO_METADATA_ONLY':stats.dubVerified&&!stats.dubSelected?'TURKISH_AUDIO_NOT_SELECTED':stats.dubDeclared&&!stats.dubVerified?'TURKISH_AUDIO_UNVERIFIED':stats.omittedVerifiedQualities.length?'VERIFIED_QUALITY_NOT_SELECTED':stats.omittedManifestQualities.length?'MANIFEST_QUALITY_NOT_SELECTED':'NO_CONFIRMED_OMISSION';
   stats.checkpointProfile=usedCheckpoint?checkpoint.stats.profile:undefined;
   if(args[1]!=='channel'){
     const map=providerHistory.get(args[1])||new Map();
     for(const p of stats.providers||[]){
       if(p.status==='PENDING'||p.status==='TIMEOUT')continue;
       const h=map.get(p.id)||{samples:0,successes:0,dubs:0,avgMs:0};
       h.samples++;h.successes+=Number(p.status==='SUCCESS');h.avgMs=h.avgMs?0.8*h.avgMs+0.2*p.ms:p.ms;
       h.dubs+=Number(stats.inventory.some(x=>x.provider?.endsWith('/'+p.id)&&x.audio.includes('tr')));
       map.set(p.id,h);
     }
     providerHistory.set(args[1],map);
     // A successful independent audio check can guide future verification,
     // even if its picture has not finished; current playback still revalidates.
     const audioEvidence=stats.audioValidation.filter(i=>i.verified>0).map(i=>({provider:i.provider,audio:['tr']}));
     rememberDubProviders(args[1],id,stats.inventory.concat(audioEvidence));
     stats.learnedDubProviders=rememberedDubProviders(args[1],id);
     stats.learnedTitleMetadata=cachedTitleMetadata(args[1],id)||rememberedMetadata||null;
   }
 }
 return {stats,stream,mix:usedCheckpoint?checkpoint.mix:stream?.url.startsWith('https://local.example/')?mix:null};
}
// A precompiled warm child handles one isolated lookup at a time. Recycle
// after 32 jobs, on error or hard timeout; never share a VM context.
if(require.main===module){
 let active=false,state={};
 process.on('disconnect',()=>process.exit(0));
 process.on('message',message=>{
   if(Array.isArray(message?.args)&&!active){
     active=true;state={sharedHistory:message.sharedHistory};
     resolveOne(message.args,state,value=>process.send({kind:'progress',value}),message.hardDeadline||0).then(value=>{
       active=false;process.send({kind:'result',value});
     }).catch(()=>{active=false;process.send({kind:'error'})});
   }else if(typeof message?.pin==='string')state.pin?.(message.pin);
 });
 process.nextTick(()=>{try{const started=Date.now();prepareWorker();process.send({kind:'ready',initMs:Date.now()-started})}catch{process.exit(1)}});
}
const workers=new Set();let keepWarm=false;
function workerStatus(){return {total:workers.size,ready:[...workers].filter(w=>w.ready).length,idle:[...workers].filter(w=>w.ready&&!w.task).length,busy:[...workers].filter(w=>w.task).length}}
function spawnWorker(){
 const proc=fork(__filename,[],{env:{NODE_ENV:'production',...(process.env.TY_ANTHOLOGY_ANIME==='false'?{TY_ANTHOLOGY_ANIME:'false'}:{})},silent:true,execArgv:['--max-old-space-size=128','--disable-proto=throw']});
 proc.stdout.resume();proc.stderr.resume();
 const w={proc,ready:false,task:null,jobs:0,dead:false,initMs:0};workers.add(w);
 let readyResolve,readyReject;
 w.readyPromise=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject});w.readyPromise.catch(()=>{});
 const startup=setTimeout(()=>proc.kill(),15000);
 function finish(error,value){
   const task=w.task;if(!task)return;
   clearTimeout(task.timer);w.task=null;
   if(error&&task.checkpoint){
     value=task.checkpoint;value.stats={...value.stats,phase:'worker-checkpoint',workerWarm:task.wasReady,workerWaitMs:(task.sentAt||Date.now())-task.start,workerInitMs:w.initMs};task.resolve(value);
   }else if(error)task.reject(error);else{
     w.jobs++;
     if(value?.stats){
       if(task.args[1]!=='channel')parentHistory().record(task.args[1],task.args[0],value.stats.learnedDubProviders,value.stats.learnedTitleMetadata);
       value.stats.workerWarm=task.wasReady;value.stats.workerWaitMs=(task.sentAt||Date.now())-task.start;value.stats.workerInitMs=w.initMs;}
     task.resolve(value);
   }
   if(error||w.jobs>=32){w.dead=true;workers.delete(w);proc.kill();if(keepWarm&&!workers.size)setTimeout(()=>warmPool().catch(()=>{}),120).unref();}
 }
 proc.on('message',m=>{
   if(m.kind==='ready'){clearTimeout(startup);w.ready=true;w.initMs=m.initMs||0;readyResolve(w)}
   else if(m.kind==='progress'&&w.task){const value=m.value;
     if(value.clearCheckpoint){w.task.checkpoint=null;w.task.onProgress(null,null,null,{clear:true})}
     else if(value.checkpoint){w.task.checkpoint=value.checkpoint;w.task.onProgress(null,null,null,value.checkpoint)}
     else w.task.onProgress(value.stream,()=>{if(proc.connected)proc.send({pin:value.pin},()=>{})},value.profile)}
   else if(m.kind==='result')finish(null,m.value);
   else if(m.kind==='error')finish(Error('worker'));
 });
 function detach(error){
   if(w.dead)return;w.dead=true;clearTimeout(startup);workers.delete(w);if(!w.ready)readyReject(error);finish(error);
   if(keepWarm&&!workers.size)setTimeout(()=>warmPool().catch(()=>{}),150).unref();
 }
 proc.once('error',detach);proc.once('exit',()=>detach(Error('worker exit')));
 return w;
}
function warmPool(){keepWarm=true;const w=[...workers].find(x=>!x.dead)||spawnWorker();return w.readyPromise;}
function shutdownWorkers(){keepWarm=false;for(const w of workers)w.proc.kill();}
function runChild(args,onProgress=()=>{}){
 const start=Date.now(),hardDeadline=args[1]==='channel'?0:start+9500;
 const w=[...workers].find(x=>!x.dead&&!x.task&&x.ready)||[...workers].find(x=>!x.dead&&!x.task)||spawnWorker();
 return new Promise((resolve,reject)=>{
   const task={resolve,reject,onProgress,start,wasReady:w.ready,sentAt:0,timer:null,args};w.task=task;
   task.timer=setTimeout(()=>w.proc.kill('SIGKILL'),hardDeadline?Math.max(1,hardDeadline-Date.now()+250):44000);
   w.readyPromise.then(()=>{
     if(w.task!==task||w.dead)return;
     task.sentAt=Date.now();w.proc.send({args,hardDeadline,sharedHistory:args[1]==='channel'?null:parentHistory().read(args[1],args[0])},e=>{if(e)w.proc.kill()});
   }).catch(()=>{if(w.task===task&&!w.dead)w.proc.kill()});
 });
}
function cacheTTL(value,now=Date.now()){
 const candidates=[value.stream?.url,...(value.mix?.videos||[]).map(a=>a.url),...(value.mix?.audio||[]).map(a=>a.url),...(value.mix?.subtitles||[]).map(a=>a.url),...(value.mix?.nativeGroups?.audio||[]).flatMap(g=>g.tracks.map(a=>a.url)),...(value.mix?.nativeGroups?.subtitles||[]).flatMap(g=>g.tracks.map(a=>a.url)),...(value.stream?.subtitles||[]).map(a=>a.url)].filter(Boolean);
 let ttl=600000;
 if(String(value.stats?.selectedProvider||'').split('/').at(-1)==='ace'||value.stats?.profile?.aceFallback||Object.values(value.stats?.selectedParts||{}).flat().some(p=>(p.providers||[]).some(id=>String(id).split('/').at(-1)==='ace')))return 0;
  // Don't pin a known incomplete result for minutes. A refresh may retry
  // a transiently unavailable rendition; verified complete profiles keep normal expiry.
  if(value.stats?.dubDeclared&&!value.stats?.dubSelected||value.stats?.metadataOnlyAudioSelected)ttl=0;
  else if(value.stats?.omittedVerifiedQualities?.length||value.stats?.omittedManifestQualities?.length)ttl=Math.min(ttl,15000);
 for(const raw of candidates){
  try{
   const u=new URL(raw);
   if(u.search)ttl=Math.min(ttl,180000);
    // Provider-signed, device-sensitive playlists must not be reused for minutes.
    if([...u.searchParams.keys()].some(k=>/^(t|token|signature|sig|auth|s|policy|key-pair-id)$/i.test(k)))ttl=Math.min(ttl,45000);
    // Some signed URLs use s=Unix issuance time plus e=validity duration (seconds).
    const issued=u.searchParams.get('s'),duration=u.searchParams.get('e');
    if(/^\d{10}$/.test(issued||'')&&/^\d{1,7}$/.test(duration||''))ttl=Math.min(ttl,Math.max(0,(Number(issued)+Number(duration))*1000-now-30000));
   for(const [k,v] of u.searchParams){
    if(!/^(exp|expires|expiry|expiration|expire|e)$/i.test(k)||!/^\d{10,13}$/.test(v))continue;
    const expires=Number(v)*(v.length<=10?1000:1);
    ttl=Math.min(ttl,Math.max(0,expires-now-30000));
   }
  }catch{}
 }
 return ttl;
}
function createLookup(run=runChild){
 const inflight=new Map(),cache=new Map();
 let window=Date.now(),calls=0;
 function begin(args){
  const key=JSON.stringify(['0.8.7','izlelan-1.14.678','anthology-1.8.45','discovery-profile-v11',...args]),now=Date.now();
  const hit=cache.get(key);
  if(hit&&hit.until>now)return {cached:true,value:hit.value,final:Promise.resolve(hit.value),first:Promise.resolve(null),latest:null,pinFirst(){}};
  if(inflight.has(key))return inflight.get(key);
  if(now-window>=60000){window=now;calls=0}
  if(inflight.size>=2||calls>=36)throw Error('busy');
  calls++;
  let notify,pin,settled=false,pinned=false;
  const job={latest:null,latestProfile:null,checkpoint:null,pinnedCheckpoint:null,pinCheckpoint(){this.pinnedCheckpoint=this.checkpoint;return this.pinnedCheckpoint},first:new Promise(resolve=>{notify=resolve}),pinFirst(){pinned=true;pin?.()}};
  job.final=run(args,(stream,lock,profile,checkpoint)=>{
    if(checkpoint?.clear){job.checkpoint=null;return}
    if(checkpoint){job.checkpoint=checkpoint;return}
    if(!stream||pinned)return;
    job.latest=stream;job.latestProfile=profile;pin=lock;
    if(!settled){settled=true;notify(stream)}
  }).then(value=>{
    value=job.pinnedCheckpoint||value;
    if(value.stream){
     if(cache.size>=64)cache.delete(cache.keys().next().value);
     const ttl=cacheTTL(value);if(ttl>0)cache.set(key,{value,until:Date.now()+ttl});
    }
    return value;
  }).finally(()=>{if(!settled){settled=true;notify(null)}inflight.delete(key)});
  job.final.catch(()=>{});
  inflight.set(key,job);
  return job;
 }
 async function lookup(args){return begin(args).final}
 lookup.begin=begin;
 return lookup;
}
module.exports={web,probeTimeout,isDiscoveryRead,discoveryTransient,retryDiscoveryRead,mapId,parseRoute,createLookup,normalize,safeFetch,cacheTTL,activeProviders,warmPool,shutdownWorkers,workerStatus,verifiedTitleMetadata,rememberTitleMetadata,cachedTitleMetadata,rememberedDubProviders,rememberDubProviders,createDubHistoryStore};


