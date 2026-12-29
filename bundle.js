'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const registry = require('./registry.json');
const target = __dirname + '/prepared.json';
// Keep common resolvers in the installed plugin. No device-side code fetch or
// runtime compilation is needed for these. Third-party files stay out of git.
const preferred = ['imu','anthology_plus','joyboy','hdfilmdelisi','turkdizi','anthology_diziler','filmmodu','sinemacx','ddizi','puhutv','shiki','kalgara','animecix','seicode','sonanime','diziyou','crocodile'];
function verified(p,text) {
 const src=text.replace(/\r\n/g,'\n').trim();
 if(crypto.createHash('sha256').update(src).digest('hex')!==p.sha256)throw Error('hash');
 return src;
}
function wrap(p,src){
 const body=verified(p,src);
 return 'TY_PACKED['+JSON.stringify(p.id)+']=function(module,exports,globalThis,global,window,require,fetch){\n'+body+'\n};\n';
}
function getPack(){
 const packed=fs.existsSync(target)?JSON.parse(fs.readFileSync(target,'utf8')):{};
 const ids=Object.keys(packed);
 const js=ids.map(id=>wrap(registry.find(p=>p.id===id),packed[id])).join('');
 return {ids,js};
}
async function prepare(input=async p=>{
 const r=await fetch(p.url,{signal:AbortSignal.timeout(8500),redirect:'error'});
 if(!r.ok)throw Error('HTTP '+r.status);
 return r.text();
}){
 const packed={},pending=preferred.slice();
 async function worker(){
  while(pending.length){
   const id=pending.shift(),p=registry.find(x=>x.id===id);
   for(let n=0;n<2;n++){
    try{
     const raw=await input(p);
     packed[id]=verified(p,raw);
     break;
    }catch(e){if(n===1)console.log('Unavailable',id,String(e.message).slice(0,45))}
   }
  }
 }
 await Promise.all(Array.from({length:5},worker));
 const ordered=Object.fromEntries(preferred.filter(id=>packed[id]).map(id=>[id,packed[id]]));
 console.log('Verified modules',Object.keys(ordered).join(','));
 if(!ordered.anthology_plus&&!ordered.imu&&!ordered.joyboy)throw Error('Primary modules missing');
 fs.writeFileSync(target,JSON.stringify(ordered));
 return ordered;
}
module.exports={prepare,wrap,getPack};
