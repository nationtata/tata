'use strict';
// One-off regression checks at build time. No endpoint can trigger these.
// Output only counts, never titles, links, headers or content.
const vm=require('node:vm'),net=require('node:net'),dns=require('node:dns').promises;
const {code}=require('./server');
async function safeFetch(url,opts={}){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.port||u.username||u.password||net.isIP(u.hostname)||!u.hostname.includes('.')||/\.(local|internal|localhost)$/.test(u.hostname))throw Error('url');
 const ips=await dns.lookup(u.hostname,{all:true});
 if(!ips.length||ips.some(x=>x.family===4?/^(0\.|127\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(x.address):!/^2|^3/.test(x.address)))throw Error('address');
 return fetch(u,{...opts,redirect:'error',signal:AbortSignal.timeout(4600)});
}
async function probe(entry,index){
 const [kind,id,s,e]=entry.split(':');
 if(!/^(movie|tv)$/.test(kind)||!/^\d+$/.test(id))return;
 const started=Date.now();
 let mix=null;
 async function clientFetch(url,opts){
   if(String(url).endsWith('/v1/mix')&&opts?.method==='POST'){
     mix=require('./server').compose(JSON.parse(opts.body));
     return {ok:true,json:async()=>({key:'1'.repeat(48)})};
   }
   return safeFetch(url,opts);
 }
 const ctx=vm.createContext({module:{exports:{}},require:k=>{
   if(['cheerio','cheerio-without-node-native','react-native-cheerio'].includes(k))return {load(){throw Error('HTML adapter requires Nuvio')}};
   throw Error('Module unavailable');
 },fetch:clientFetch,URL,URLSearchParams,encodeURIComponent,TextEncoder,TextDecoder,atob,btoa,AbortController,AbortSignal,setTimeout,clearTimeout,console:{log(){},warn(){},error(){}}},{codeGeneration:{strings:false,wasm:false}});
 vm.runInContext('var module={exports:{}}; var exports=module.exports; (function(){\n'+code+'\n})();',ctx,{timeout:2000});
 const merged=JSON.parse(JSON.stringify(await ctx.module.exports.getStreams(id,kind,s?+s:undefined,e?+e:undefined)));
 const elapsed=Date.now()-started;
 let check='empty',segment='none';
 if(merged.length){
   try{
    let url=merged[0].url,headers=merged[0].headers||{};
    for(let level=0;level<4;level++){
     let body='';
     if(mix&&url.endsWith('/'+'1'.repeat(48)+'.m3u8')){
      body=mix;check='combined';
     }else{
      const r=await safeFetch(url,{headers});
      check='HTTP'+r.status;
      if(!r.ok)break;
      const reader=r.body.getReader();
      const data=await reader.read();
      body=Buffer.from(data.value||[]).toString('utf8');
      if(!body.trim().startsWith('#EXTM3U')){await reader.cancel();break}
      while(body.length<12000){
        const x=await reader.read();if(x.done)break;
        body+=Buffer.from(x.value).toString('utf8');
      }
      await reader.cancel();
      check+='-HLS';
     }
     const line=body.split(/\r?\n/).map(x=>x.trim()).find(x=>x&&!x.startsWith('#'));
     if(!line||body.includes('#EXT-X-KEY:'))break;
     url=new URL(line,url).href;
     if(body.includes('#EXT-X-STREAM-INF:'))continue;
     const seg=await safeFetch(url,{headers:{...headers,Range:'bytes=0-511'}});
     segment='HTTP'+seg.status;
     const rd=seg.body.getReader(),first=await rd.read();await rd.cancel();
     if(seg.ok&&first.value?.length&&!(seg.headers.get('content-type')||'').includes('text/html'))segment+='-bytes';
     break;
    }
   }catch{check+='-unverified'}
 }
 console.log('Sample',index+1,'ms',elapsed,'results',merged.length,'subs',merged[0]?.subtitles?.length||0,check,'segment',segment);
}
(async()=>{
 const examples=(process.env.TY_SAMPLE_IDS||'').split(',').filter(Boolean).slice(0,4);
 for(let i=0;i<examples.length;i+=2)await Promise.all(examples.slice(i,i+2).map((v,k)=>probe(v,i+k)));
 process.exit(0);
})().catch(()=>{console.log('Sample unavailable');process.exit(1)});
