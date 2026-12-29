// Tek Yayın • Nuvio JS. Only load versioned code that matches the reviewed registry.
var TY_ORIGIN='__ORIGIN__', TY_LIST=/*REGISTRY*/[];
var TY_PACKED=Object.create(null);
/*PACKED*/
var TY_GLOBAL=typeof globalThis!=='undefined'?globalThis:{};
function tyParse(id,type,season,episode){
 if(id&&typeof id==='object'){
  var arg=id; id=arg.id||arg.tmdbId||arg.imdbId; type=arg.type||arg.mediaType||type;
  season=arg.season!=null?arg.season:season;episode=arg.episode!=null?arg.episode:episode;
 }
 type=String(type||'').toLowerCase();
 var p=String(id||'').trim().toLowerCase().replace(/^(tmdb|imdb):/,'').split(':');
 if(/^(movie|series|tv)$/.test(p[0]))type=p.shift();
 if(p.length===3){type='tv';season=p[1];episode=p[2]}else if(p.length!==1)return null;
 if(type==='series'||type==='show'||type==='anime')type='tv';
 if(!type)type=episode!=null?'tv':'movie';
 if(!/^(tt)?\d+$/.test(p[0])||!['tv','movie'].includes(type))return null;
 if(type==='tv'&&(!/^\d+$/.test(String(season))||!/^\d+$/.test(String(episode))||+episode<1))return null;
 return [p[0],type,type==='tv'?+season:undefined,type==='tv'?+episode:undefined];
}
function tyValid(s){return typeof s==='string'&&/^https?:\/\/[^\s"<>]+$/i.test(s)}
function tyAbs(base,p){
 if(!p)return '';
 if(tyValid(p))return p;
 var m=/^(https?:)\/\/([^/]+)(\/[^?#]*)?/i.exec(base);
 if(!m||/^[a-z][a-z0-9+.-]*:/i.test(p))return '';
 if(p.indexOf('//')===0)return m[1]+p;
 var path=p[0]==='/'?p:(m[3]||'/').replace(/[^/]*$/,'')+p;
 var parts=[];path.split('/').forEach(function(x){if(x==='..')parts.pop();else if(x!=='.')parts.push(x)});
 return m[1]+'//'+m[2]+parts.join('/');
}
function tyHeaders(s){return s.headers||(s.behaviorHints&&s.behaviorHints.proxyHeaders&&s.behaviorHints.proxyHeaders.request)||{}}
function tyHls(s){return /\.m3u8(?:$|[?#])/i.test(s.url)||s.isHls===true||/^(hls|m3u8)$/i.test(s.type||s.format||'')}
function tyHeight(s){
 var m=String([s.quality,s.title,s.url].join(' ')).match(/(?:^|\D)(2160|1440|1080|720|576|540|480|360|240)(?:p|\D|$)/i);
 return m?Number(m[1]):/\b(4k|uhd)\b/i.test(s.quality||'')?2160:0;
}
function tyUnique(list,key){
 var seen=Object.create(null);return list.filter(function(x){var k=key(x);if(!k||seen[k])return false;seen[k]=1;return true});
}
async function tyText(url,headers){
 var r=await fetch(url,{headers:headers||{}});
 if(!r.ok)throw Error('HTTP '+r.status);
 return (await r.text()).replace(/\r\n/g,'\n').trim();
}
function tyLoad(p,src,network){
 var load=TY_PACKED[p.id];
 if(!load){
 var lib=TY_GLOBAL.CryptoJS;
 if(!lib&&typeof require==='function')lib=require('crypto-js');
 if(!lib||!lib.SHA256||lib.SHA256(src).toString()!==p.sha256)throw Error('Kaynak doğrulanamadı');
 load=new Function('module','exports','globalThis','global','window','require','fetch',src+'\n');
 }
 var local=Object.create(TY_GLOBAL);
 local.__NUVIO_DISABLE_AVAIL_REPORT__=true;
 var mod={exports:{}};
 // Namespacing avoids plugins overwriting each other's exported functions.

 load.call(local,mod,mod.exports,local,local,local,typeof require==='function'?require:undefined,network||fetch);
 return mod.exports.getStreams||local.getStreams;
}
async function tyRun(p,args,canRun){
 var src=TY_PACKED[p.id]?'':await tyText(p.url);
 function network(url,opts){
   if(!canRun())return Promise.reject(Error('time budget'));
   return fetch(url,opts);
 }
 var fn=tyLoad(p,src,network);
 if(typeof fn!=='function')return [];
 var list=await fn.apply(null,args);
 if(list&&!Array.isArray(list))list=list.streams;
 return (Array.isArray(list)?list:[]).map(function(s){
   if(typeof s==='string')return {url:s};
   if(s&&s.url&&typeof s.url==='object')return Object.assign({},s,{url:s.url.url});
   return s;
 }).filter(function(s){return s&&tyValid(s.url)&&s.url.startsWith('https://')&&!s.drm&&!s.licenseUrl&&!s.clearKeys&&!(s.behaviorHints&&s.behaviorHints.clearKeys)}).map(function(s){
  return Object.assign({},s,{_provider:p.source+'/'+p.id});
 });
}
function tyOrder(type){
 var first=type==='tv'?['buggy','dizipod','ace','kalgara','gorosei','sengoku','dizibak','loki','turkdizi','anthology_diziler','anthology_plus','imu','kaido','animecix']:['setfilmizle','bonclay','katakuri','buggy','shakky','hawkins','ace','gorosei','anthology_plus','imu','kaido','animecix'];
 function score(p){
  var idx=first.indexOf(p.id);if(idx>=0)return idx;
  if(TY_PACKED[p.id])return 15;
  return 30+TY_LIST.filter(function(t){return t.source===p.source}).indexOf(p)*2+(p.source==='izlelan'?0:1);
 }
 return TY_LIST.filter(function(p){return p.id!=='anthology_tv'&&p.types.indexOf(type)>=0}).sort(function(a,b){return score(a)-score(b)});
}
async function tyPool(items,n,until,fn){
 var pos=0,out=[];
 async function worker(){
  while(pos<items.length&&Date.now()<until){
   var idx=pos++;try{out[idx]=await fn(items[idx],idx)}catch(e){out[idx]=null}
  }
 }
 var jobs=[];for(var i=0;i<Math.min(items.length,n);i++)jobs.push(worker());
 await Promise.all(jobs);return out.filter(Boolean);
}
function tyAttrs(line){
 var out={},re=/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g,m;
 while((m=re.exec(line)))out[m[1]]=m[2].replace(/^"|"$/g,'');
 return out;
}
function tyMaster(base,body){
 var rows=body.split('\n'),video=[],audio=[],subtitles=[];
 for(var i=0;i<rows.length;i++){
  var line=rows[i].trim(),a=tyAttrs(line);
  if(line.indexOf('#EXT-X-MEDIA:')===0){
   var track={url:a.URI?tyAbs(base,a.URI):'',lang:a.LANGUAGE||'und',name:a.NAME||a.LANGUAGE||'',group:a['GROUP-ID'],preferred:a.DEFAULT==='YES',channels:a.CHANNELS};
   if(a.TYPE==='AUDIO')audio.push(track);
   else if(a.TYPE==='SUBTITLES'&&track.url)subtitles.push(track);
  }
  if(line.indexOf('#EXT-X-STREAM-INF:')===0){
   var next=(rows[i+1]||'').trim();
   if(next&&next[0]!=='#')video.push({url:tyAbs(base,next),bw:+a.BANDWIDTH,res:a.RESOLUTION||'',group:a.AUDIO,sub:a.SUBTITLES,codecs:a.CODECS,range:a['VIDEO-RANGE'],fps:a['FRAME-RATE']});
  }
 }
 return {video,audio,subtitles};
}
function tyTimeline(body){
 if(!/^#EXTM3U/.test(body)||!body.includes('#EXT-X-ENDLIST')||/#EXT-X-(DISCONTINUITY|KEY|SESSION-KEY|GAP)/.test(body))return null;
 var re=/#EXTINF:([\d.]+)/g,match,t=0,points=[];
 while((match=re.exec(body))){t+=Number(match[1]);points.push(t)}
 if(!points.length||!Number.isFinite(t))return null;
 return points;
}
function tyAligned(a,b){
 if(!a||!b||a.length!==b.length||Math.abs(a[a.length-1]-b[b.length-1])>0.20)return false;
 for(var i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>0.20)return false;
 return true;
}
function tyHeaderKey(s){
 return JSON.stringify(Object.entries(tyHeaders(s)).map(([k,v])=>[k.toLowerCase(),v]).sort((a,b)=>a[0].localeCompare(b[0])));
}
function tyHttps(x){return typeof x==='string'&&/^https:\/\//i.test(x)}
function tyHeightRes(s){
 var h=tyHeight(s);return h?Math.round(h*16/9/2)*2+'x'+h:'';
}
async function tyMix(candidates,until){
 if(Date.now()>=until||!tyHttps(TY_ORIGIN))return null;
 // All returned HLS URLs are considered, including multiple qualities of one provider.
 // A header partition may be safely combined by the same player request headers.
 var choices=tyUnique(candidates.filter(s=>tyHls(s)&&tyHttps(s.url)&&!Object.keys(tyHeaders(s)).some(k=>/cookie|authorization|token|key/i.test(k))),s=>s.url+'|'+tyHeaderKey(s));
 var groups=await tyPool(choices,10,until,async function(s){
  var body=await tyText(s.url,tyHeaders(s));
  if(!body.startsWith('#EXTM3U')||/#EXT-X-SESSION-KEY/.test(body))return null;
  var parsed=tyMaster(s.url,body),timeline=tyTimeline(body);
  if(timeline)parsed.video=[{url:s.url,bw:0,res:tyHeightRes(s),timeline}];
  return {s,video:parsed.video,audio:parsed.audio,subtitles:parsed.subtitles};
 });
 TY_GLOBAL.TY_VALID_HLS=groups.filter(g=>g.video.length).map(g=>g.s);
 var partitions=new Map();
 for(var g of groups){
  for(var v of g.video){
   if(!tyHttps(v.url))continue;
   var as=g.audio.filter(a=>a.group===v.group);
   // Missing URI means muxed audio, so leave that native master intact.
   if(v.group&&(!as.length||as.some(a=>!tyHttps(a.url))))continue;
   var ss=g.subtitles.filter(a=>a.group===v.sub&&tyHttps(a.url));
   if(v.sub&&!ss.length)continue;
   // When audio is embedded, switching to another source could change the
   // dub and track layout with picture quality. Preserve a native master.
   var key=tyHeaderKey(g.s)+'|'+Boolean(v.group)+(v.group?'':'|'+g.s.url);
   if(!partitions.has(key))partitions.set(key,[]);
   partitions.get(key).push({g,v,as,ss});
  }
 }
 var options=[];
 for(var part of partitions.values()){
  if(Date.now()>=until)break;
  var base=part[0],headers=tyHeaders(base.g.s);
  var videos=tyUnique(part.map(x=>x.v),x=>x.url);
  var audio=tyUnique(part.flatMap(x=>x.as),x=>x.url);
  var subtitles=tyUnique(part.flatMap(x=>x.ss),x=>x.url);
  if(videos.length+audio.length+subtitles.length<2)continue;
  var checked=await tyPool([...videos,...audio,...subtitles],10,until,async function(x){
   if(!x.timeline)x.timeline=tyTimeline(await tyText(x.url,headers));
   return x;
  });
  var all=checked.filter(x=>x.timeline);
  // Segment timelines are a compatibility check, not proof of matching edits.
  // For audio renditions from one native master, preserve the declared group.
  for(var reference of videos){
   if(!reference.timeline)continue;
   var vv=tyUnique(videos.filter(v=>all.includes(v)&&tyAligned(reference.timeline,v.timeline)),v=>(v.res||v.url)+'|'+(v.codecs||'')+'|'+(v.range||''));
   var aa=audio.filter(a=>all.includes(a)&&tyAligned(reference.timeline,a.timeline));
   var ss=subtitles.filter(a=>all.includes(a)&&tyAligned(reference.timeline,a.timeline));
   var chosen=part.find(x=>x.v===reference);
   if(!vv.length||reference.group&&!aa.some(a=>chosen.as.includes(a)))continue;
   if(chosen.ss.length&&!ss.some(a=>chosen.ss.includes(a)))continue;
   // Do not replace an original master with a smaller subset of its native tracks.
   if(chosen.g.video.some(v=>v.group===reference.group&&!vv.some(x=>x.url===v.url)))continue;
   if(chosen.as.some(a=>!aa.some(x=>x.url===a.url)))continue;
   if(chosen.ss.some(a=>!ss.some(x=>x.url===a.url)))continue;
   var score=vv.length*3+aa.length*4+ss.length;
   var initial=chosen.g.video.length*3+chosen.as.length*4+chosen.ss.length;
   if(score<=initial)continue;
   options.push({score,vv,aa,ss,chosen});
  }
 }
 options.sort((a,b)=>b.score-a.score);
 var best=options[0];if(!best)return null;
 var payload={videos:best.vv.map(v=>({url:v.url,bw:v.bw,res:v.res,codecs:v.codecs,range:v.range,fps:v.fps})),
  audio:best.aa.map(a=>({url:a.url,name:a.name,lang:a.lang,channels:a.channels,preferred:a.preferred})),
  subtitles:best.ss.map(a=>({url:a.url,name:a.name,lang:a.lang,preferred:a.preferred}))};
 var r=await fetch(TY_ORIGIN+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)return null;
 var key=(await r.json()).key;
 if(!/^[a-f0-9]{48}$/.test(key))return null;
 return {url:TY_ORIGIN+'/v1/play/'+key+'.m3u8',audio:payload.audio.length,video:payload.videos.length,subtitles:payload.subtitles.length,base:best.chosen.g.s};
}
async function tyMerge(rows,until){
 if(!rows.length)return [];
 TY_GLOBAL.TY_VALID_HLS=[];
 var subs=[];
 for(var s of rows)for(var t of (Array.isArray(s.subtitles)?s.subtitles:[])){
  if(typeof t==='string')t={url:t};
  if(!t||!tyHttps(t.url))continue;
  var lang=t.language||t.lang||t.label||'und';
  subs.push({id:'tek-'+subs.length,url:t.url,lang:lang,language:lang,name:t.name||t.label||lang,headers:t.headers});
 }
 subs=tyUnique(subs,t=>t.url+'|'+t.lang+'|'+JSON.stringify(t.headers||{}));
 var list=tyUnique(rows,s=>s.url+'|'+tyHeaderKey(s)).sort((a,b)=>(tyHls(b)-tyHls(a))||tyHeight(b)-tyHeight(a));
 var best=list[0],mix=null;
 try{mix=await tyMix(list,until)}catch(e){}
 if(mix)best=mix.base;
 else if(TY_GLOBAL.TY_VALID_HLS?.length)best=TY_GLOBAL.TY_VALID_HLS[0];
 var label=mix?mix.video+' görüntü'+(mix.audio?' • '+mix.audio+' ses':''):(best.quality||best._provider||'Otomatik');
 TY_GLOBAL.TY_MIX_STATS=mix?{video:mix.video,audio:mix.audio,subtitles:mix.subtitles}:null;
 return [Object.assign({},best,{_provider:undefined,name:'Tek Yayın',title:'Tek Yayın • '+label+' • '+(subs.length+(mix?.subtitles||0))+' altyazı',provider:'tek_yayin_nationtata',url:mix?mix.url:best.url,headers:tyHeaders(best),subtitles:subs})];
}
async function getStreams(id,type,season,episode){
 var args=tyParse(id,type,season,episode);if(!args)return [];
 if(/^tt/.test(args[0])&&TY_GLOBAL.TMDB_API_KEY){
   try{
    var found=await fetch('https://api.themoviedb.org/3/find/'+args[0]+'?external_source=imdb_id&api_key='+encodeURIComponent(TY_GLOBAL.TMDB_API_KEY));
    if(found.ok){
      var data=await found.json(),hits=args[1]==='tv'?data.tv_results:data.movie_results;
      if(hits&&hits[0]&&hits[0].id)args[0]=String(hits[0].id);
    }
   }catch(e){}
 }
 if(TY_GLOBAL.TY_SCAN!==false)return tyAll(args);
 var start=Date.now(),rows=[],deadline=start+14500,errors=0;
 var pending=tyOrder(args[1]),next=0,stopped=false;
 function canRun(){return !stopped&&Date.now()<deadline}
 async function worker(){
   while(next<pending.length&&canRun()){
     var p=pending[next++];
     try{
       var streams=await tyRun(p,args,canRun);
       if(streams.length&& !stopped){
         rows.push.apply(rows,streams);
         deadline=Math.min(deadline,Date.now()+1800);
       }
     }catch(e){errors++;if(errors<=3&&typeof console!=='undefined')console.log('TekYayin: '+p.id+' failed')}
   }
 }
 var workers=Promise.all([worker(),worker(),worker(),worker()]);
 // QuickJS can wait for cancelled native timers. Never start a long timer.
 if(typeof setTimeout==='function'&&!TY_GLOBAL.__NUVIO_FAKE_SETTIMEOUT__){
    var done=false;workers.then(function(){done=true},function(){done=true});
    while(!done&&canRun()){
       var before=Date.now();
       await new Promise(function(resolve){setTimeout(resolve,150)});
       if(Date.now()-before<10){await workers;break}
    }
 }else await workers;
 stopped=true;
 if(typeof console!=='undefined')console.log('TekYayin 0.3.0: tried='+next+' failed='+errors+' candidates='+rows.length);
 return tyMerge(rows.slice(),Date.now()+4000);
}
if(typeof module!=='undefined')module.exports={getStreams:getStreams};
TY_GLOBAL.getStreams=getStreams;

// Every eligible module receives one call. A slow module yields its slot.
async function tyAll(args){
 var items=tyOrder(args[1]),rows=[],i=0,start=Date.now();
 var stats={eligible:items.length,attempted:0,matched:0,timeouts:0,errors:0,anthology:0,izlelan:0};
 async function worker(){
  while(i<items.length){
   let p=items[i++],active=true,timer;
   stats.attempted++;
   try{
    var job=tyRun(p,args,()=>active);
    var result=typeof setTimeout==='undefined'?await job:await Promise.race([job,new Promise(resolve=>{
     timer=setTimeout(()=>resolve(null),4000);
    })]);
    if(!result)stats.timeouts++;
    else if(result.length){stats.matched++;stats[p.source]++;for(var item of result)rows.push(item)}
   }catch(e){stats.errors++}
   finally{active=false;if(timer)clearTimeout(timer)}
  }
 }
 await Promise.all(Array.from({length:Math.min(items.length,20)},worker));
 stats.ms=Date.now()-start;
 stats.urls=new Set(rows.map(x=>x.url)).size;
 stats.hls=new Set(rows.filter(tyHls).map(x=>x.url)).size;
 TY_GLOBAL.TY_STATS=stats;
 TY_GLOBAL.TY_ROWS=rows;
 return tyMerge(rows,Date.now()+5000);
}
