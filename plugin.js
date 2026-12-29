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
 var rows=body.split('\n'),video=[],audio=[];
 for(var i=0;i<rows.length;i++){
  var line=rows[i].trim(),a=tyAttrs(line);
  if(line.indexOf('#EXT-X-MEDIA:')===0&&a.TYPE==='AUDIO'&&a.URI)
   audio.push({url:tyAbs(base,a.URI),lang:a.LANGUAGE||'und',name:a.NAME||a.LANGUAGE||'Ses',group:a['GROUP-ID'],preferred:a.DEFAULT==='YES'});
  if(line.indexOf('#EXT-X-STREAM-INF:')===0){
   var next=(rows[i+1]||'').trim();
   if(next&&next[0]!=='#')video.push({url:tyAbs(base,next),bw:+a.BANDWIDTH,res:a.RESOLUTION||'',group:a.AUDIO,sub:a.SUBTITLES});
  }
 }
 return {video:video,audio:audio};
}
function tyTimeline(body){
 if(!/^#EXTM3U/.test(body)||!body.includes('#EXT-X-ENDLIST')||/#EXT-X-(DISCONTINUITY|KEY|SESSION-KEY|GAP)/.test(body))return null;
 var re=/#EXTINF:([\d.]+)/g,match,t=0,points=[];
 while((match=re.exec(body))){t+=Number(match[1]);points.push(t)}
 return points.length&&Number.isFinite(t)?points:null;
}
function tyAligned(a,b){
 if(!a||!b||Math.abs(a.length-b.length)>1)return false;
 if(Math.abs(a[a.length-1]-b[b.length-1])>0.25)return false;
 for(var i=0;i<Math.min(a.length,b.length)-1;i++)if(Math.abs(a[i]-b[i])>0.25)return false;
 return true;
}
async function tyMix(candidates,until){
 var top=candidates[0],headers=tyHeaders(top);
 if(Date.now()>=until||!tyHls(top)||!top.url.startsWith('https://')||!TY_ORIGIN.startsWith('https://'))return null;
 if(Object.keys(headers).some(function(k){return /cookie|authorization|token|key/i.test(k)}))return null;
 var choices=candidates.filter(function(s){
  return tyHls(s)&&s.url.startsWith('https://')&&JSON.stringify(tyHeaders(s))===JSON.stringify(headers);
 });
 choices=tyUnique(choices,function(t){return t._provider}).slice(0,8);
 if(choices.length<2)return null;
 var groups=await tyPool(choices,3,until,async function(s){
  var body=await tyText(s.url,headers);
  if(!body.startsWith('#EXTM3U')||/#EXT-X-SESSION-KEY/.test(body))return null;
  var parsed=tyMaster(s.url,body);
  if(parsed.video.some(function(v){return v.sub}))return null;
  var timeline=tyTimeline(body);
  if(timeline){
   var height=tyHeight(s);
   parsed.video=[{url:s.url,bw:0,res:'',key:height||s.url,timeline:timeline}];
  }
  return {s:s,video:parsed.video,audio:parsed.audio};
 });
 if(!groups.length||groups[0].s!==top||!groups[0].video.length)return null;
 var videos=[],audio=[],first=groups[0].video[0],external=!!first.group;
 for(var g of groups){
  var main=g.video[0];if(!main||!!main.group!==external)continue;
  var validAudio=g.audio.filter(function(a){return a.group===main.group});
  if(external&&!validAudio.length)continue;
  for(var v of g.video)if(v.group===main.group&&v.url.startsWith('https://'))videos.push(v);
  for(var a of validAudio)if(a.url.startsWith('https://'))audio.push(a);
 }
 if(videos[0]!==first)return null;
 audio=tyUnique(audio,function(a){return a.url}).slice(0,16);
 videos=tyUnique(videos,function(v){return v.url}).slice(0,14);
 var tracks=await tyPool([first].concat(audio,videos.slice(1)),4,until,async function(x){
  if(!x.timeline)x.timeline=tyTimeline(await tyText(x.url,headers));
  return x;
 });
 if(!first.timeline)return null;
 var ok=function(x){return tracks.indexOf(x)>=0&&tyAligned(first.timeline,x.timeline)};
 var vv=tyUnique(videos.filter(ok),function(v){return v.res||v.key||v.url});
 var aa=audio.filter(ok).sort(function(a,b){return Number(b.preferred)-Number(a.preferred)});
 if(external&&(!aa.length||!aa.some(function(a){return groups[0].audio.indexOf(a)>=0})))return null;
 if(!vv.length||Date.now()>=until)return null;
 var original=groups[0];
 if(!aa.some(function(a){return original.audio.indexOf(a)<0})&&!vv.some(function(v){return original.video.indexOf(v)<0}))return null;
 var payload={videos:vv.map(function(v){return {url:v.url,bw:v.bw,res:v.res}}),audio:aa.map(function(a){return {url:a.url,name:a.name,lang:a.lang}})};
 var r=await fetch(TY_ORIGIN+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)return null;
 var key=(await r.json()).key;
 if(!/^[a-f0-9]{48}$/.test(key))return null;
 return {url:TY_ORIGIN+'/v1/play/'+key+'.m3u8',audio:aa.length,video:vv.length};
}
async function tyMerge(rows,until){
 if(!rows.length)return [];
 var subs=[];
 for(var s of rows)for(var t of (Array.isArray(s.subtitles)?s.subtitles:[])){
  if(typeof t==='string')t={url:t};
  if(!t||!tyValid(t.url))continue;
  var lang=t.language||t.lang||t.label||'und';
  subs.push({id:'tek-'+subs.length,url:t.url,lang:lang,language:lang,name:t.name||t.label||lang,headers:t.headers});
 }
 subs=tyUnique(subs,function(t){return t.url});
 var list=tyUnique(rows,function(s){return s.url}).sort(function(a,b){
   return (tyHls(b)-tyHls(a))||tyHeight(b)-tyHeight(a);
 });
 var best=list[0],mix=null;
 try{mix=await tyMix(list,until)}catch(e){}
 var label=mix?mix.video+' görüntü'+(mix.audio?' • '+mix.audio+' ses':''):(best.quality||best._provider||'Otomatik');
 return [Object.assign({},best,{_provider:undefined,name:'Tek Yayın',title:'Tek Yayın • '+label+' • '+subs.length+' altyazı',provider:'tek_yayin_nationtata',url:mix?mix.url:best.url,headers:tyHeaders(best),subtitles:subs})];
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
