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
 const counts={anthology:0,izlelan:0},output=[];
 const ctx=vm.createContext({module:{exports:{}},require:k=>{
   if(['cheerio','cheerio-without-node-native','react-native-cheerio'].includes(k))return {load(){throw Error('HTML adapter requires Nuvio')}};
   throw Error('Module unavailable');
 },fetch:safeFetch,URL,URLSearchParams,encodeURIComponent,TextEncoder,TextDecoder,atob,btoa,AbortController,AbortSignal,setTimeout,clearTimeout,console:{log(){},warn(){},error(){}}},{codeGeneration:{strings:false,wasm:false}});
 vm.runInContext(code,ctx,{timeout:1800});
 const args=ctx.tyParse(id,kind,s,e);
 if(!args)return;
 const p=ctx.tyOrder(kind).filter(p=>ctx.TY_PACKED[p.id]&&['imu','joyboy','anthology_plus','hdfilmdelisi','sinemacx','shiki','diziyou','kalgara'].includes(p.id));
 let n=0,until=Date.now()+11000;
 async function run(){
  while(n<p.length&&Date.now()<until){
   const x=p[n++];
   try{
    const items=await ctx.tyRun(x,args,()=>Date.now()<until);
    counts[x.source]+=items.length;
    output.push(...items);
   }catch{}
  }
 }
 await Promise.all([run(),run(),run()]);
 const merged=await ctx.tyMerge(output,0);
 let check='none';
 if(merged.length){
   try{
    const r=await safeFetch(merged[0].url,{headers:{...ctx.tyHeaders(merged[0]),Range:'bytes=0-511'}});
    check='HTTP'+r.status;
    if(r.ok&&r.body){
     const reader=r.body.getReader();
     const first=await reader.read();
     await reader.cancel();
     if(ctx.tyHls(merged[0]))check+=Buffer.from(first.value||[]).toString('utf8',0,50).trim().startsWith('#EXTM3U')?'-HLS':'-other';
    }
   }catch{check='unverified'}
 }
 console.log('Sample',index+1,'Anthology',counts.anthology,'Izlelan',counts.izlelan,'merged',merged.length,check);
}
(async()=>{
 const examples=(process.env.TY_SAMPLE_IDS||'').split(',').filter(Boolean).slice(0,4);
 for(let i=0;i<examples.length;i+=2)await Promise.all(examples.slice(i,i+2).map((v,k)=>probe(v,i+k)));
 process.exit(0);
})().catch(()=>{console.log('Sample unavailable');process.exit(1)});
