'use strict';
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto');
const registry=require('./registry.json'),manifest=require('./manifest.json');
const template=fs.readFileSync(__dirname+'/plugin.js','utf8');
const origin=process.env.RENDER_EXTERNAL_URL || 'http://127.0.0.1:'+(process.env.PORT||10000);
const pack=require('./bundle').getPack();
const code=template.replace('/*PACKED*/',()=>pack.js).replace('/*REGISTRY*/[]',()=>JSON.stringify(registry)).replace('__ORIGIN__',origin);
const counts={anthology:registry.filter(x=>x.source==='anthology').length,izlelan:registry.filter(x=>x.source==='izlelan').length};
const memory=new Map();
function mediaURL(s){
  if(typeof s!=='string'||s.length>4096||/[\s"\\<>\u0000-\u001f]/.test(s))throw Error();
  const u=new URL(s);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!/^([a-z\d-]+\.)+[a-z]{2,}$/.test(u.hostname)||/\.(local|internal|localhost|arpa|lan|home)$/.test(u.hostname))throw Error();
  return u.href;
}
function compose(data){
  const {videos,audio}=data;
  if(!Array.isArray(videos)||!Array.isArray(audio)||!videos.length||videos.length>14||audio.length>20)throw Error();
  const list=['#EXTM3U','#EXT-X-VERSION:6'];
  const languages=new Set();
  for(const [i,a] of audio.entries()){
    const lang=/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(a.lang)?a.lang:'und';
    const name=String(a.name||lang).replace(/[^a-zA-Z0-9 ._()çÇğĞİıöÖşŞüÜ-]/g,'').slice(0,48)||lang;
    list.push('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="'+name+' '+(i+1)+'",LANGUAGE="'+lang+'",DEFAULT='+(i===0?'YES':'NO')+',AUTOSELECT='+(languages.has(lang)?'NO':'YES')+',URI="'+mediaURL(a.url)+'"');
    languages.add(lang);
  }
  for(const v of videos){
    const res=/^\d{2,5}x\d{2,5}$/.test(v.res)?',RESOLUTION='+v.res:'';
    const bw=Number(v.bw);
    list.push('#EXT-X-STREAM-INF:BANDWIDTH='+(Number.isInteger(bw)&&bw>0&&bw<1e9?bw:4000000)+res+(audio.length?',AUDIO="audio"':''),mediaURL(v.url));
  }
  return list.join('\n')+'\n';
}
function handler(req,res){
 const route=req.url.split('?')[0];
 function send(status,content,ct='application/json; charset=utf-8'){
   res.writeHead(status,{'Content-Type':ct,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   res.end(content);
 }
 if(req.method==='POST'&&route==='/v1/mix'){
   if(!/^application\/json\b/i.test(req.headers['content-type']||''))return send(415,'{}');
   let body='',bytes=0;req.setEncoding('utf8');
   req.on('data',part=>{bytes+=Buffer.byteLength(part);if(bytes<=48000)body+=part});
   req.on('end',()=>{
    if(bytes>48000)return send(413,'{}');
    try{
      const playlist=compose(JSON.parse(body));
      if(memory.size>=512)return send(503,'{}');
      const key=crypto.randomBytes(24).toString('hex');
      memory.set(key,{playlist,until:Date.now()+14400000});
      send(201,JSON.stringify({key}));
    }catch{send(400,'{}')}
   });
   return;
 }
 if(!['GET','HEAD'].includes(req.method))return send(405,'{}');
 if(route==='/manifest.json')return send(200,JSON.stringify(manifest));
 if(route==='/providers/tekyayin-021.js'||route==='/providers/tekyayin.js'||route==='/providers/tekyayin-022.js')return send(200,code,'application/javascript; charset=utf-8');
 if(route==='/healthz')return send(200,JSON.stringify({ok:true,version:manifest.version,...counts,packed:pack.ids.length}));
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
module.exports={handler,compose,code};
