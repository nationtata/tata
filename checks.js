// Real plugin entry -> loopback HTTP -> production worker. No URLs or IDs logged.
const vm=require('node:vm'),http=require('node:http');
const {handler,code}=require('./server');
const {safeFetch}=require('./resolver');
const server=http.createServer(handler);
async function probe(entry,index){
 const [kind,id,s,e]=entry.split(':');
 const ctx=vm.createContext({module:{exports:{}},fetch,console:{log(){}}},{codeGeneration:{strings:false,wasm:false}});
 const endpoint='http://127.0.0.1:'+server.address().port;
 const js=code.replace(/https?:\/\/[^'"]+\/api\/3\//,endpoint+'/api/3/');
 vm.runInContext('var module={exports:{}}; var exports=module.exports; (function(){\n'+js+'\n})();',ctx,{timeout:1200});
 const start=Date.now();
 const rows=await ctx.module.exports.getStreams(id,kind,s?+s:undefined,e?+e:undefined);
 let ms=Date.now()-start,playlist='empty',segment='none';
 if(rows.length){
  let u=rows[0].url,headers=rows[0].headers;
  try{
   for(let depth=0;depth<4;depth++){
    const r=u.startsWith(process.env.RENDER_EXTERNAL_URL+'/v1/play/')?await fetch(endpoint+new URL(u).pathname):await safeFetch(u,{headers});
    playlist='HTTP'+r.status;
    if(!r.ok)break;
    const body=(await r.text()).trim();
    if(!body.startsWith('#EXTM3U'))break;
    playlist+='-HLS';
    if(body.includes('#EXT-X-KEY:'))break;
    const next=body.split(/\r?\n/).map(x=>x.trim()).find(x=>x&&!x.startsWith('#'));
    if(!next)break;
    u=new URL(next,u).href;
    if(body.includes('#EXT-X-STREAM-INF:'))continue;
    const seg=await safeFetch(u,{headers:{...headers,Range:'bytes=0-511'}});
    segment='HTTP'+seg.status;
    if(seg.ok&&!(seg.headers.get('content-type')||'').includes('text/html')&&(await seg.arrayBuffer()).byteLength>0)segment+='-bytes';
    break;
   }
  }catch{segment='unverified'}
 }
 console.log('Sample',index+1,'ms',ms,'results',rows.length,'subs',rows[0]?.subtitles?.length||0,playlist,segment);
}
server.listen(0,'127.0.0.1',async()=>{
 const items=process.env.TY_SAMPLE_IDS.split(',').filter(Boolean).slice(0,6);
 for(let i=0;i<items.length;i+=2)await Promise.all(items.slice(i,i+2).map((v,k)=>probe(v,i+k)));
 server.close();process.exit(0);
});
