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
const memory=new Map();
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
      list.push('#EXT-X-MEDIA:TYPE='+type+',GROUP-ID="'+group+'",NAME="'+name+' '+(i+1)+'",LANGUAGE="'+lang+'",DEFAULT='+(i===(preferred<0&&type==='AUDIO'?0:preferred)?'YES':'NO')+',AUTOSELECT='+(languages.has(lang)?'NO':'YES')+channels+',URI="'+mediaURL(a.url)+'"');
      languages.add(lang);
    }
  }
  renditions(audio,'AUDIO','audio');renditions(subtitles,'SUBTITLES','subs');
  for(const v of videos){
    const res=/^\d{2,5}x\d{2,5}$/.test(v.res)?',RESOLUTION='+v.res:'';
    const bw=Number(v.bw);
    const codecs=/^[a-zA-Z0-9.,-]{1,180}$/.test(v.codecs)?',CODECS="'+v.codecs+'"':'';
    const range=/^(SDR|PQ|HLG)$/.test(v.range)?',VIDEO-RANGE='+v.range:'';
    const fps=/^\d{1,3}(\.\d{1,3})?$/.test(v.fps)?',FRAME-RATE='+v.fps:'';
    list.push('#EXT-X-STREAM-INF:BANDWIDTH='+(Number.isInteger(bw)&&bw>0&&bw<1e9?bw:4000000)+res+codecs+range+fps+(audio.length?',AUDIO="audio"':'')+(subtitles.length?',SUBTITLES="subs"':''),mediaURL(v.url));
  }
  return list.join('\n')+'\n';
}
function handler(req,res,resolve=lookup){
 const route=req.url.split('?')[0];
 function send(status,content,ct='application/json; charset=utf-8'){
   res.writeHead(status,{'Content-Type':ct,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   res.end(content);
 }
 if(!['GET','HEAD'].includes(req.method))return send(405,'{}');
 if(route==='/manifest.json'||route==='/v3/manifest.json'||route==='/v4/manifest.json')return send(200,JSON.stringify(manifest));
 if(/^\/(?:v[34]\/)?providers\/tekyayin(?:-0(?:21|22|30|40|41))?\.js$/.test(route))return send(200,code,'application/javascript; charset=utf-8');
 if(route==='/healthz')return send(200,JSON.stringify({ok:pack.ids.length===registry.length,version:manifest.version,...counts,packed:pack.ids.length}));
 if(route==='/providers.json')return send(200,JSON.stringify({version:manifest.version,counts,providers:registry.map(p=>({source:p.source,id:p.id,name:p.name,version:p.version,types:p.types,packed:pack.ids.includes(p.id)}))},null,2));
 if(route.startsWith('/api/3/')){
   const args=parseRoute(route);
   if(!args)return send(400,'{"streams":[]}');
   if(req.method==='HEAD')return send(200,'');
   const start=Date.now();
   resolve(args).then(({stream,mix,stats})=>{
     if(stats)console.log('scan',JSON.stringify(stats));
     if(stream&&mix){
       const playlist=compose(mix);
       if(memory.size>=512)memory.delete(memory.keys().next().value);
       const key=crypto.randomBytes(24).toString('hex');
       memory.set(key,{playlist,until:Date.now()+14400000});
       stream={...stream,url:origin+'/v1/play/'+key+'.m3u8',type:'hls',format:'hls',isHls:true};
     }
     console.log('lookup',args[1],stream?'match':'empty',Date.now()-start);
     return send(200,JSON.stringify({streams:stream?[stream]:[],scan:stats||undefined}));
   }).catch(e=>{console.log('lookup',args[1],'failed',Date.now()-start);send(e.message==='busy'?503:502,'{"streams":[]}')});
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
  setInterval(()=>{for(const [k,v] of memory)if(v.until<Date.now())memory.delete(k)},60000).unref();
  http.createServer(handler).listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Tek Yayın',manifest.version,counts));
}
module.exports={handler,compose,code,engine};
