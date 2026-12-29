'use strict';
// Only fixed, hash-checked modules are executed. The HTTP client can pass
// metadata identifiers, never a destination URL, headers, or provider code.
const vm=require('node:vm'),https=require('node:https'),dns=require('node:dns').promises;
const net=require('node:net'),zlib=require('node:zlib');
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
async function safeFetch(url,options={}){
 const u=web(String(url));
 const method=String(options.method||'GET').toUpperCase();
 if(!['GET','HEAD','POST'].includes(method))throw Error('method');
 const headers={};
 for(const [k,v] of new Headers(options.headers||{})){
   if(!/^(host|connection|proxy-.*|x-forwarded-.*|forwarded|transfer-encoding|content-length|upgrade|authorization|accept-encoding)$/i.test(k))headers[k]=v;
 }
 headers['accept-encoding']='identity';
 if(!headers['user-agent'])headers['user-agent']='node';
 const ips=await dns.lookup(u.hostname,{family:4,all:true});
 if(!ips.length||ips.some(x=>blocks.check(x.address)))throw Error('network');
 const body=options.body==null?null:Buffer.from(typeof options.body==='string'?options.body:String(options.body));
 if(body&&body.length>262144)throw Error('request too large');
 return new Promise((resolve,reject)=>{
   const sig=AbortSignal.timeout(5000);
   const req=https.request(u,{method,headers,agent:false,signal:sig,family:4,
     lookup:(host,opts,cb)=>cb(null,ips[0].address,4)},res=>{
     const status=res.statusCode;
     if(status>=300&&status<400){res.destroy();reject(Error('redirect'));return}
     const chunks=[];let size=0;
     res.on('error',reject);
     res.on('data',part=>{
       size+=part.length;
       if(size>2500000){res.destroy();reject(Error('response too large'));return}
       chunks.push(part);
     });
     res.on('end',()=>{
       try{
         let bytes=Buffer.concat(chunks);
         const decompress={gzip:zlib.gunzipSync,br:zlib.brotliDecompressSync,deflate:zlib.inflateSync}[res.headers['content-encoding']];
         if(decompress)bytes=decompress(bytes,{maxOutputLength:4000000});
         const r=new Response([204,205,304].includes(status)?null:bytes,{status,headers:res.headers});
         Object.defineProperty(r,'url',{value:u.href});
         resolve(r);
       }catch(e){reject(e)}
     });
   });
   req.on('error',reject);req.end(body);
 });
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
 for(const [k,v] of Object.entries(h||{})){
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
     subtitles.push({url,language,lang:language,name:String(sub.name||language).slice(0,90),headers:cleanHeaders(sub.headers)});
   }catch{}
   if(subtitles.length===1000)break;
 }
 const result={name:'Tek Yayın',title:String(s.title||'Tek Yayın').slice(0,220),provider:'tek_yayin_nationtata',
   url:web(s.url).href,headers:cleanHeaders(s.headers),subtitles};
 if(typeof s.quality==='string')result.quality=s.quality.slice(0,64);
 if(s.type==='hls'||s.isHls||/\.m3u8($|\?)/i.test(result.url)){result.type='hls';result.isHls=true;result.format='hls'}
 return result;
}
async function resolveOne(args){
 const {engine,compose}=require('./server');
 const id=await mapId(args[0],args[1]);
 let mix=null,budget=640;
 const memo=new Map();
 let memoBytes=0;
 const registry=require('./registry.json');
 const moduleURLs=new Set(registry.map(x=>x.url));
 async function network(url,opts){
   if(--budget<0)throw Error('limit');
   if(url==='https://local.example/v1/mix'){
     const obj=JSON.parse(opts.body);compose(obj);mix=obj;
     return {ok:true,json:async()=>({key:'0'.repeat(48)})};
   }
   if(moduleURLs.has(url))throw Error('not bundled');
   if(opts?.body||opts?.method&&opts.method.toUpperCase()!=='GET')return safeFetch(url,opts);
   const key=JSON.stringify([url,opts?.headers]);
   if(!memo.has(key)){
     memo.set(key,safeFetch(url,opts).then(async r=>{
       const b=Buffer.from(await r.arrayBuffer());
       if(b.length>300000||memoBytes+b.length>5000000)memo.delete(key);
       else memoBytes+=b.length;
       return {b,status:r.status,headers:r.headers,url:r.url};
     }).catch(e=>{memo.delete(key);throw e}));
   }
   const {b,status,headers,url:href}=await memo.get(key);
   const r=new Response([204,205,304].includes(status)?null:b,{status,headers});
   Object.defineProperty(r,'url',{value:href});return r;
 }
 const ctx=vm.createContext({module:{exports:{}},require:k=>{
    if(['cheerio','react-native-cheerio','cheerio-without-node-native'].includes(k))return require('cheerio');
    throw Error('Unavailable module');
 },fetch:network,URL,URLSearchParams,TextEncoder,TextDecoder,atob,btoa,AbortController,AbortSignal,setTimeout,clearTimeout,console:{log(){},warn(){},error(){}}},
 {codeGeneration:{strings:false,wasm:false}});
 vm.runInContext(engine,ctx,{timeout:4500});
 ctx.TY_SCAN=true;ctx.TY_ORIGIN='https://local.example';
 ctx.TY_LIST=ctx.TY_LIST.filter(p=>Object.hasOwn(ctx.TY_PACKED,p.id));
 let rows;
 if(args[1]==='channel'){
    const tv=ctx.tyLoad(ctx.TY_LIST.find(p=>p.id==='anthology_tv'),'',network);
    const items=await tv({type:'channel',id});
    rows=await ctx.tyMerge((Array.isArray(items)?items:[]).filter(x=>x&&ctx.tyValid(x.url)&&x.url.startsWith('https://')&&!x.drm),0);
 }else rows=await ctx.module.exports.getStreams(id,args[1],args[2],args[3]);
 const stream=rows[0]?normalize(rows[0]):null;
 let stats=ctx.TY_STATS;
 if(stats){
   const rows=ctx.tyUnique(ctx.TY_ROWS,s=>s.url);
   stats.calls=640-budget;
   stats.merged=ctx.TY_MIX_STATS;
   stats.subtitles=stream?.subtitles?.length||0;
 }
 return {stats,stream,mix:stream?.url.startsWith('https://local.example/')?mix:null};
}
if(require.main===module){
 process.once('message',args=>resolveOne(args).then(result=>process.send(result,()=>process.exit(0))).catch(()=>process.exit(1)));
}
function runChild(args){
 return new Promise((resolve,reject)=>{
  const proc=fork(__filename,[],{env:{NODE_ENV:'production',TY_SCAN:process.env.TY_SCAN||''},silent:true,execArgv:['--max-old-space-size=128','--disable-proto=throw']});
  proc.stdout.resume();proc.stderr.resume();
  const timer=setTimeout(()=>proc.kill('SIGKILL'),38000);
  proc.once('message',value=>{clearTimeout(timer);resolve(value)});
  proc.once('error',e=>{clearTimeout(timer);reject(e)});
  proc.once('exit',()=>{clearTimeout(timer);reject(Error('worker'))});
  proc.send(args);
 });
}
function createLookup(run=runChild){
 const inflight=new Map(),cache=new Map();
 let window=Date.now(),calls=0;
 return async function lookup(args){
  const key=JSON.stringify(args),now=Date.now();
  const hit=cache.get(key);
  if(hit&&hit.until>now)return hit.value;
  if(inflight.has(key))return inflight.get(key);
  if(now-window>=60000){window=now;calls=0}
  if(inflight.size>=2||calls>=36)throw Error('busy');
  calls++;
  const job=run(args).then(value=>{
    if(value.stream){
     if(cache.size>=64)cache.delete(cache.keys().next().value);
     cache.set(key,{value,until:Date.now()+45000});
    }
    return value;
  }).finally(()=>inflight.delete(key));
  inflight.set(key,job);
  return job;
 };
}
module.exports={web,mapId,parseRoute,createLookup,normalize,safeFetch};
