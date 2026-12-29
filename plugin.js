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
 try{if(typeof URL==='function'){var u=new URL(p,base);return /^https?:$/.test(u.protocol)?u.href:''}}catch(e){}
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
async function tyText(url,headers,playlist){
 var r=await fetch(url,{headers:headers||{},tyPlaylist:!!playlist});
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
async function tyRun(p,args,canRun,signal){
 var src=TY_PACKED[p.id]?'':await tyText(p.url);
 function network(url,opts){
   if(!canRun())return Promise.reject(Error('time budget'));
   return fetch(url,Object.assign({},opts||{},signal?{tyProviderSignal:signal}:{}));
 } 
 var fn=tyLoad(p,src,network);
 if(typeof fn!=='function')return [];
 var list=await fn.apply(null,args);
 if(list&&!Array.isArray(list))list=list.streams;
 return (Array.isArray(list)?list:[]).map(function(s){
   if(typeof s==='string')return {url:s};
   if(s&&s.url&&typeof s.url==='object')return Object.assign({},s,{url:s.url.url||s.url.href,headers:s.headers||s.url.headers});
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
   var idx=pos++,timer;try{
    var task=fn(items[idx],idx);
    out[idx]=typeof setTimeout==='function'&&Number.isFinite(until)?await Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),Math.max(1,until-Date.now()))})]):await task;
   }catch(e){out[idx]=null}finally{if(timer)clearTimeout(timer)}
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
 var rows=body.split('\n'),video=[],audio=[],subtitles=[],captions=[];
 for(var i=0;i<rows.length;i++){
  var line=rows[i].trim(),a=tyAttrs(line);
  if(line.indexOf('#EXT-X-MEDIA:')===0){
   var track={url:a.URI?tyAbs(base,a.URI):'',lang:a.LANGUAGE||'und',name:a.NAME||a.LANGUAGE||'',group:a['GROUP-ID'],preferred:a.DEFAULT==='YES',channels:a.CHANNELS};
   if(a.TYPE==='AUDIO')audio.push(track);
   else if(a.TYPE==='SUBTITLES'&&track.url)subtitles.push(track);
   else if(a.TYPE==='CLOSED-CAPTIONS'&&a['INSTREAM-ID'])captions.push({...track,instream:a['INSTREAM-ID']});
  }
  if(line.indexOf('#EXT-X-STREAM-INF:')===0){
   var next=(rows[i+1]||'').trim();
   if(next&&next[0]!=='#')video.push({url:tyAbs(base,next),bw:+a.BANDWIDTH,res:a.RESOLUTION||'',group:a.AUDIO,sub:a.SUBTITLES,cc:a['CLOSED-CAPTIONS'],codecs:a.CODECS,range:a['VIDEO-RANGE'],fps:a['FRAME-RATE']});
  }
 }
 return {video,audio,subtitles,captions};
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
function tyAudioIdentity(s){
 // Explicit audio metadata only. A subtitle language does not identify the audio.
 var value=s.audioLanguage||s.audioLanguages||s.audioTracks;
 if(!value){var label=String([s.quality,s.title,s.name].filter(Boolean).join(' • ')).match(/Ses\s*:\s*([^•\n]+?)(?=\s*Altyaz[ıi]\s*:|\s*•|$)/i);if(label)value=label[1].trim()}

 if(!value)return '';
 if(Array.isArray(value))value=value.map(x=>typeof x==='string'?x:x.language||x.lang||'').sort().join(',');
 if(typeof value!=='string'||!value.trim())return '';
 return value.trim().toLowerCase().slice(0,150);
}
function tyLang(value){
 var x=String(value||'').toLowerCase().trim();
 if(/(?:🇹🇷|(^|[^a-z])(tr|tur|turkish|türkçe|turkce|türk)([^a-z]|$))/.test(x))return 'tr';
 if(/(?:🇬🇧|🇺🇸|(^|[^a-z])(en|eng|english|ingilizce)([^a-z]|$))/.test(x))return 'en';
 if(/(?:🇰🇷|(^|[^a-z])(ko|kor|korean|korece)([^a-z]|$))/.test(x))return 'ko';
 if(/^(original|orijinal|original audio|orijinal ses)$/.test(x))return 'original';
 var codes={jpn:'ja',japanese:'ja',chi:'zh',zho:'zh',chinese:'zh',fre:'fr',fra:'fr',french:'fr',ger:'de',deu:'de',german:'de',spa:'es',spanish:'es',ita:'it',italian:'it',rus:'ru',russian:'ru',por:'pt',portuguese:'pt',hin:'hi',hindi:'hi',ara:'ar',arabic:'ar',tha:'th',thai:'th'};
 if(codes[x])return codes[x];
 if(/^[a-z]{2}(-[a-z]{2,8})?$/.test(x))return x.split('-')[0];
 return '';
}
function tyAudioLanguages(s){
 return [s.audioLanguage,s.audioLanguages,s.audioTracks,tyAudioIdentity(s)].flat(Infinity)
  .flatMap(v=>typeof v==='string'?v.split(/[,/|]+/):v?[v.language||v.lang||v.name]:[])
  .map(tyLang).filter(Boolean);
}
function tyProviderRank(s){
 var id=String(s._provider||'').split('/').at(-1);
 var order=TY_GLOBAL.TY_BASE_ORDER||TY_LIST;
 var n=order.findIndex(p=>p.id===id);return n<0?999:n;
}
function tyAudioScore(s,tracks=[]){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language);
 var declared=tracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean);
 var langs=new Set(declared.length?declared:tyAudioLanguages(s));
 return (langs.has('tr')?100:0)+(original&&langs.has(original)||langs.has('original')?60:0);
}
function tyCompare(a,b){
 return tyAudioScore(b)-tyAudioScore(a)||tyHeight(b)-tyHeight(a)||tyProviderRank(a)-tyProviderRank(b)||a.url.localeCompare(b.url);
}
function tyAllowedAudio(tracks,original){
 if(!tracks.length)return tracks;
 var wanted=tyLang(original);
 var tagged=tracks.map(t=>({t,lang:tyLang(t.lang)||tyLang(t.name)}));
 // If the original language is unknown, use an explicitly original track
 // or the single/default declared non-Turkish language, without inventing one.
 if(!wanted){
   var declared=tagged.find(x=>x.lang==='original');
   var others=tagged.filter(x=>x.lang&&x.lang!=='tr');
   wanted=declared?'original':new Set(others.map(x=>x.lang)).size===1?others[0]?.lang:others.find(x=>x.t.preferred)?.lang;
 }
 var selected=new Map();
 for(var x of tagged){
   var lang=x.lang==='original'&&wanted?wanted:x.lang;
   if(lang!=='tr'&&(!wanted||lang!==wanted))continue;
   var score=Number(x.t.preferred)*10+(parseInt(x.t.channels,10)||0);
   if(!selected.has(lang)||score>selected.get(lang).score)selected.set(lang,{t:x.t,score});
 }
 return Array.from(selected.values(),x=>x.t);
}
function tyResolution(v){
 var m=/x(\d+)$/i.exec(v.res||'');return m?+m[1]:tyHeight(v);
}
function tyQualityProfile(videos){
 var high=videos.filter(v=>[720,1080,2160].includes(tyResolution(v)));
 if(high.length)return high;
 var low=videos.filter(v=>[480,360].includes(tyResolution(v)));
 return low.length?low:videos;
}
function tyPictureScore(video){
 var h=[...new Set(tyQualityProfile(video||[]).map(tyResolution).filter(Boolean))];
 var preferred=h.filter(x=>[720,1080,2160].includes(x));
 return (preferred.length?1000+preferred.length*100:0)+Math.max(0,...h)/100;
}
function tyCompareProfiles(a,b){
 return tyAudioScore(b.s,b.audioTracks)-tyAudioScore(a.s,a.audioTracks)||
  tyPictureScore(b.video)-tyPictureScore(a.video)||
  (b.subtitles||0)-(a.subtitles||0)||tyCompare(a.s,b.s);
}
async function tyFirstPlayable(items,fn){
 if(!items.length)return null;
 return Promise.any(items.map(async v=>{var result=await fn(v);if(!result)throw Error('not playable');return result})).catch(()=>null);
}
function tyTurkish(a){
 return [a.lang,a.language,a.name,a.label,a.srclang].some(x=>tyLang(x)==='tr');
}
function tyOutputAudio(a,source){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||source?.originalLanguage||source?.original_language);
 var lang=tyLang(a.lang)||tyLang(a.name);
 if(lang==='original'&&original)lang=original;
 var name=lang==='tr'?(original==='tr'?'Türkçe (Orijinal)':'Türkçe Dublaj'):original&&lang===original?'Orijinal':a.name;
 return {url:a.url||undefined,inband:!a.url,lang:lang||a.lang,name,channels:a.channels,preferred:original?lang===original:a.preferred};
}
function tyAudioProfile(tracks,original){
 return tyAllowedAudio(tracks,original);
}
function tyNativeProfile(g){
 if(!g||!g.master||g.encrypted||g.variables)return null;
 var videos=tyQualityProfile(g.video);
 if(!videos.length)return null;
 var audioGroups=new Set(videos.map(v=>v.group||''));
 var subGroups=new Set(videos.map(v=>v.sub||''));
 // A single native group can be preserved without changing the association
 // of a video rendition with its audio and subtitle tracks.
 if(audioGroups.size!==1||subGroups.size!==1)return null;
 var group=videos[0].group,sub=videos[0].sub;
 var audio=g.audio.filter(a=>a.group===group);
 var subs=g.subtitles.filter(a=>a.group===sub);
 var filteredAudio=tyAudioProfile(audio,TY_GLOBAL.TY_ORIGINAL_LANG||g.s.originalLanguage||g.s.original_language);
 var filteredSubs=subs.filter(tyTurkish);
 if(group&&(!audio.length||!filteredAudio.length))return null;
 if(filteredAudio.some(a=>a.url&&!tyHttps(a.url))||filteredSubs.some(a=>!tyHttps(a.url))||videos.some(v=>!tyHttps(v.url)))return null;
 var capsChanged=videos.some(v=>g.captions.some(a=>a.group===v.cc&&!tyTurkish(a)));
 if(videos.length===g.video.length&&audio.length===filteredAudio.length&&subs.length===filteredSubs.length&&!capsChanged)return null;
 return {native:true,
   videos:videos.map(v=>({url:v.url,bw:v.bw,res:v.res,codecs:v.codecs,range:v.range,fps:v.fps,cc:v.cc,captions:g.captions.filter(a=>a.group===v.cc&&tyTurkish(a))})),
   audio:filteredAudio.map(a=>tyOutputAudio(a,g.s)),
   subtitles:filteredSubs.map(a=>({url:a.url,lang:'tr',name:a.name,preferred:a.preferred}))
 };
}
async function tySubmitProfile(payload,base){
 if(!payload)return null;
 var r=await fetch(TY_ORIGIN+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)return null;
 var key=(await r.json()).key;
 if(!/^[a-f0-9]{48}$/.test(key))return null;
 return {url:TY_ORIGIN+'/v1/play/'+key+'.m3u8',audio:payload.audio.length,video:payload.videos.length,subtitles:payload.subtitles.length,base,variants:payload.videos,audioTracks:payload.audio};
}
var TY_PROBES=new Map(),TY_PROBE_OK=new Map();
async function tyProbeHls(s){
 var key=s.url+'|'+tyHeaderKey(s);
 if(TY_PROBES.has(key))return TY_PROBES.get(key);
 var task=(async()=>{
  var response=await fetch(s.url,{headers:tyHeaders(s),tyPlaylist:true});
  if(!response.ok)return null;
  var body=(await response.text()).trim();
  if(!body.startsWith('#EXTM3U'))return null;
  var parsed=tyMaster(response.url||s.url,body),timeline=tyTimeline(body),master=parsed.video.length>0;
  if(!parsed.video.length){
   if(!/#EXTINF:[0-9.]+/.test(body)||!body.split(/\r?\n/).some(x=>x.trim()&&!x.trim().startsWith('#')))return null;
   parsed.video=[{url:s.url,bw:0,res:tyHeightRes(s),timeline}];
  }else if(TY_GLOBAL.TY_VERIFY_CHILD){
   // Inspect only child playlist text, never media segments.
   var choices=parsed.video.filter(v=>{
    var codec=v.codecs||'';
    return tyHttps(v.url)&&(!codec||/avc|hev|hvc|vp9|vp09|av01|mp4v/i.test(codec))&&(!codec||v.group||/mp4a|ac-3|ec-3|opus|flac|alac|mp3/i.test(codec));
   }).sort((a,b)=>(+b.bw||0)-(+a.bw||0));
   var playable=await tyFirstPlayable(choices.slice(0,4),async v=>{
    var child=await tyText(v.url,tyHeaders(s),true);
    if(!child.startsWith('#EXTM3U')||!/#EXTINF:[0-9.]+/.test(child)||!child.split(/\r?\n/).some(x=>x.trim()&&!x.trim().startsWith('#')))return null;
    if(v.group){
     var audio=parsed.audio.filter(a=>a.group===v.group);
     if(!audio.length)return null;
     if(audio.every(a=>a.url)){
       var candidates=audio.slice().sort((a,b)=>Number(tyLang(b.lang)==='tr')-Number(tyLang(a.lang)==='tr')||Number(b.preferred)-Number(a.preferred));
       var valid=await tyFirstPlayable(candidates.slice(0,3),async a=>{
        var b=await tyText(a.url,tyHeaders(s),true);return b.startsWith('#EXTM3U')&&/#EXTINF:[0-9.]+/.test(b)?a:null;
       });
       if(!valid)return null;
     }
    }
    return v;
   });
   if(!playable)return null;
  }
  return {s,video:parsed.video,audio:parsed.audio,subtitles:parsed.subtitles,captions:parsed.captions,master,variables:/#EXT-X-DEFINE:/.test(body),encrypted:/#EXT-X-(?:SESSION-KEY|KEY)/.test(body)};
 })().catch(()=>null);
 TY_PROBES.set(key,task);task.then(result=>{if(result)TY_PROBE_OK.set(key,result)});
 return task;
}
async function tyMix(candidates,until){
 if(Date.now()>=until||!tyHttps(TY_ORIGIN))return null;
 // All returned HLS URLs are considered, including multiple qualities of one provider.
 // A header partition may be safely combined by the same player request headers.
 var choices=tyUnique(candidates.filter(s=>tyHls(s)&&tyHttps(s.url)&&!Object.keys(tyHeaders(s)).some(k=>/cookie|authorization|token|key/i.test(k))),s=>s.url+'|'+tyHeaderKey(s));
 var groups=await tyPool(choices.sort(tyCompare),24,until,tyProbeHls);
 groups=tyUnique(groups.concat(choices.map(s=>TY_PROBE_OK.get(s.url+'|'+tyHeaderKey(s))).filter(Boolean)),g=>g.s.url+'|'+tyHeaderKey(g.s));
 TY_GLOBAL.TY_VALID_HLS=groups.filter(g=>g.video.length).map(g=>g.s);
 TY_GLOBAL.TY_NATIVE_COUNTS=groups.map(g=>({s:g.s,video:tyQualityProfile(g.video).length,variants:g.video,audio:g.audio.length,subtitles:g.subtitles.filter(tyTurkish).length,audioTracks:g.audio}));
 TY_GLOBAL.TY_HLS_PROBED=groups.length;
 TY_GLOBAL.TY_INVENTORY=groups.map(g=>({provider:g.s._provider,qualities:[...new Set(g.video.map(tyResolution).filter(Boolean))],audio:[...new Set(g.audio.map(a=>tyLang(a.lang)||tyLang(a.name)).concat(tyAudioLanguages(g.s)).filter(Boolean))],turkishSubtitles:g.subtitles.filter(tyTurkish).length,embeddedAudio:g.audio.some(a=>!a.url)||!g.audio.length}));
 var partitions=new Map();
 for(var g of groups){
  if(g.encrypted)continue;
  for(var v of g.video){
   if(!tyHttps(v.url))continue;
   var as=g.audio.filter(a=>a.group===v.group);
   // Missing URI means muxed audio, so leave that native master intact.
   if(v.group&&(!as.length||as.some(a=>!tyHttps(a.url))))continue;
   var ss=g.subtitles.filter(a=>a.group===v.sub&&tyHttps(a.url));
   v.captions=g.captions.filter(a=>v.cc&&a.group===v.cc&&tyTurkish(a));
   if(v.sub&&!ss.length)continue;
   // When audio is embedded, switching to another source could change the
   // dub and track layout with picture quality. Preserve a native master.
   var identity=tyAudioIdentity(g.s);
   var muxedGroup=identity&&g.s._provider?g.s._provider+'|'+identity:g.s.url;
   var key=tyHeaderKey(g.s)+'|'+Boolean(v.group)+(v.group?'':'|'+muxedGroup);
   if(!partitions.has(key))partitions.set(key,[]);
   partitions.get(key).push({g,v,as,ss});
  }
 }
 var options=[];
 var allParts=Array.from(partitions.values());
 var tracks=tyUnique(allParts.flatMap(part=>part.flatMap(x=>[x.v,...x.as,...x.ss].map(track=>({track,headers:tyHeaders(x.g.s),key:track.url+'|'+tyHeaderKey(x.g.s)})))).concat(groups.flatMap(g=>g.subtitles.filter(x=>tyHttps(x.url)).map(track=>({track,headers:tyHeaders(g.s),key:track.url+'|'+tyHeaderKey(g.s)})))),x=>x.key);
 var trackChecks=await tyPool(tracks,16,until,async x=>{
   var timeline=x.track.timeline||tyTimeline(await tyText(x.track.url,x.headers,true));
   return {key:x.key,timeline};
 });
 var timelines=new Map(trackChecks.map(x=>[x.key,x.timeline]));
 for(var part of allParts){
  var base=part[0],headers=tyHeaders(base.g.s);
  var videos=tyUnique(part.map(x=>x.v),x=>x.url);
  var audio=tyUnique(part.flatMap(x=>x.as),x=>x.url);
  var subtitles=tyUnique(part.flatMap(x=>x.ss).concat(groups.filter(g=>tyHeaderKey(g.s)===tyHeaderKey(base.g.s)).flatMap(g=>g.subtitles.filter(x=>tyHttps(x.url)))),x=>x.url);
  if(videos.length+audio.length+subtitles.length<2)continue;
  var all=[...videos,...audio,...subtitles].filter(x=>{
   x.timeline=x.timeline||timelines.get(x.url+'|'+tyHeaderKey(base.g.s));
   return x.timeline;
  });
  // Segment timelines are a compatibility check, not proof of matching edits.
  // For audio renditions from one native master, preserve the declared group.
  for(var reference of videos){
   if(!reference.timeline)continue;
   var vv=tyQualityProfile(tyUnique(videos.filter(v=>all.includes(v)&&tyAligned(reference.timeline,v.timeline)),v=>(v.res||v.url)+'|'+(v.codecs||'')+'|'+(v.range||'')));
   var aa=tyAllowedAudio(audio.filter(a=>all.includes(a)&&tyAligned(reference.timeline,a.timeline)),TY_GLOBAL.TY_ORIGINAL_LANG||part[0].g.s.originalLanguage||part[0].g.s.original_language);
   var ss=subtitles.filter(a=>tyTurkish(a)&&all.includes(a)&&Math.abs(reference.timeline.at(-1)-a.timeline.at(-1))<=0.25);
   var chosen=part.find(x=>x.v===reference);
   if(!vv.length||reference.group&&!aa.some(a=>chosen.as.includes(a)))continue;
   if(chosen.ss.some(tyTurkish)&&!ss.some(a=>chosen.ss.includes(a)))continue;
   // Do not replace an original master with a smaller subset of its native tracks.
   if(tyQualityProfile(chosen.g.video).some(v=>v.group===reference.group&&tyQualityProfile(videos).includes(v)&&!vv.some(x=>x.url===v.url)))continue;
   if(tyAllowedAudio(chosen.as,TY_GLOBAL.TY_ORIGINAL_LANG||chosen.g.s.originalLanguage||chosen.g.s.original_language).some(a=>!aa.some(x=>x.url===a.url)))continue;
   if(chosen.ss.filter(tyTurkish).some(a=>!ss.some(x=>x.url===a.url)))continue;
   var score=vv.length*3+aa.length*4+ss.length+tyAudioScore(chosen.g.s,aa);
   var initial=tyQualityProfile(chosen.g.video).length*3+tyAudioProfile(chosen.as,TY_GLOBAL.TY_ORIGINAL_LANG).length*4+chosen.ss.filter(tyTurkish).length+tyAudioScore(chosen.g.s,chosen.as);
   if(score<=initial)continue;
   options.push({score,vv,aa,ss,chosen});
  }
 }
 options.sort((a,b)=>b.score-a.score);
 var best=options[0];if(!best)return null;
 var payload={videos:best.vv.map(v=>({url:v.url,bw:v.bw,res:v.res,codecs:v.codecs,range:v.range,fps:v.fps,cc:v.cc,captions:v.captions})),
  audio:best.aa.map(a=>tyOutputAudio(a,best.chosen.g.s)),
  subtitles:best.ss.map(a=>({url:a.url,name:a.name,lang:'tr',preferred:a.preferred}))};
 var r=await fetch(TY_ORIGIN+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)return null;
 var key=(await r.json()).key;
 if(!/^[a-f0-9]{48}$/.test(key))return null;
 return {url:TY_ORIGIN+'/v1/play/'+key+'.m3u8',audio:payload.audio.length,video:payload.videos.length,subtitles:payload.subtitles.length,base:best.chosen.g.s,variants:payload.videos,audioTracks:payload.audio};
}
function tySubtitles(s){
 var list=[];
 for(var v of [s.subtitles,s.subtitleTracks,s.captions,s.tracks]){
  if(!Array.isArray(v))continue;
  for(var t of v){
   if(!t)continue;
   if(typeof t==='string')t={url:t};
   if(/^(audio|video|thumbnail[s]?|chapter[s]?|metadata)$/i.test(t.kind||t.type||''))continue;
   if(v===s.tracks&&!/^(captions|subtitles?|text|vtt|srt|ass|ssa|hls|m3u8|text\/vtt|application\/x-subrip)$/i.test(t.kind||t.type||''))continue;
   var url=t.url||t.file||t.src||t.href;
   if(url&&typeof url==='object')url=url.url||url.href;
   if(!tyHttps(url))continue;
   if(!tyTurkish(t))continue;
   list.push({url,lang:'tr',language:'Turkish',name:t.name||t.label||'Türkçe',headers:t.headers||s.subtitleHeaders||{},format:t.format||t.type});
  }
 }
 return list;
}
async function tyMerge(rows,until){
 if(!rows.length)return [];
 TY_GLOBAL.TY_VALID_HLS=[];TY_GLOBAL.TY_NATIVE_COUNTS=[];TY_GLOBAL.TY_HLS_PROBED=0;TY_GLOBAL.TY_INVENTORY=[];
 var subs=[];
 for(var s of rows)for(var t of tySubtitles(s)){
  if(typeof t==='string')t={url:t};
  if(!t||!tyHttps(t.url))continue;
  var lang=t.lang||'tr';
  subs.push({id:'tek-'+subs.length,url:t.url,lang:lang,language:'Turkish',name:t.name||t.label||lang,headers:t.headers,format:t.format});
 }
 subs=tyUnique(subs,t=>t.url+'|'+t.lang+'|'+JSON.stringify(t.headers||{}));
 var list=tyUnique(rows,s=>s.url+'|'+tyHeaderKey(s)).sort((a,b)=>(tyHls(b)-tyHls(a))||tyCompare(a,b));
 var best=list[0],mix=null;
 try{mix=await tyMix(list,until)}catch(e){}
 var nativeChoices=TY_GLOBAL.TY_NATIVE_COUNTS.filter(x=>x.video);
 nativeChoices.sort((a,b)=>tyCompareProfiles({s:a.s,video:a.variants,audioTracks:a.audioTracks,subtitles:a.subtitles},{s:b.s,video:b.variants,audioTracks:b.audioTracks,subtitles:b.subtitles}));
 var richest=nativeChoices[0];
 if(mix&&richest&&tyCompareProfiles({s:richest.s,video:richest.variants,audioTracks:richest.audioTracks,subtitles:richest.subtitles},{s:mix.base,video:mix.variants,audioTracks:mix.audioTracks,subtitles:mix.subtitles})<0)mix=null;
 if(mix)best=mix.base;
 else if(richest){
  best=richest.s;
  try{mix=await tySubmitProfile(tyNativeProfile(TY_PROBE_OK.get(best.url+'|'+tyHeaderKey(best))),best)}catch(e){}
 }
 if(TY_GLOBAL.TY_VERIFY_CHILD&&!mix&&!TY_GLOBAL.TY_VALID_HLS.length&&tyHls(best)){
   var direct=list.find(s=>!tyHls(s));
   if(!direct)return [];
   best=direct;
 }
 TY_GLOBAL.TY_SELECTED_PROVIDER=best._provider||null;
 var native=TY_GLOBAL.TY_NATIVE_COUNTS.find(x=>x.s===best);
 TY_GLOBAL.TY_BASE_COUNTS=native?{video:native.video,audio:native.audio,subtitles:native.subtitles,languages:[...new Set(native.audioTracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))],qualities:[...new Set(tyQualityProfile(native.variants).map(tyResolution).filter(Boolean))]}:null;
 TY_GLOBAL.TY_MIX_STATS=mix?{video:mix.video,audio:mix.audio,subtitles:mix.subtitles,qualities:[...new Set((mix.variants||[]).map(tyResolution).filter(Boolean))],languages:[...new Set((mix.audioTracks||[]).map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))]}:null;
 return [Object.assign({},best,{_provider:undefined,name:'Tek Yayın',title:'Tek Yayın',provider:'tek_yayin_nationtata',url:mix?mix.url:best.url,headers:tyHeaders(best),subtitles:subs})];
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

// All eligible providers share one bounded collection window. Socket concurrency is
// limited in the server transport, so slow providers do not block the next batch.
async function tyAll(args){
 var items=tyOrder(args[1]),rows=[],start=Date.now();
 TY_GLOBAL.TY_BASE_ORDER=items;
 var wait=TY_GLOBAL.TY_SCAN_MS||22000;
 var stats={eligible:items.length,attempted:0,matched:0,empty:0,timeouts:0,errors:0,anthology:0,izlelan:0};
 var perProvider=[];
 async function collect(p){
   var active=true,timer,controller=typeof AbortController==='function'?new AbortController():null;
   var info={id:p.id,source:p.source,ms:0,results:0,outcome:'empty'};
   stats.attempted++;
   var begun=Date.now();
   try{
    var job=tyRun(p,args,()=>active,controller?.signal);
    var result=typeof setTimeout==='undefined'?await job:await Promise.race([job,new Promise(resolve=>{
     timer=setTimeout(()=>resolve(null),Math.max(1,start+wait-Date.now()));
    })]);
    if(!result){stats.timeouts++;info.outcome='timeout'}
    else if(result.length){stats.matched++;stats[p.source]++;info.outcome='match';info.results=result.length;for(var item of result)rows.push(item);if(typeof TY_GLOBAL.TY_PROGRESS==='function')TY_GLOBAL.TY_PROGRESS(rows)}
    else stats.empty++;
   }catch(e){stats.errors++;info.outcome='error'}
   finally{active=false;if(timer)clearTimeout(timer);controller?.abort();info.ms=Date.now()-begun;perProvider.push(info)}
 }
 await Promise.all(items.map(async(p,i)=>{if(i>=12&&typeof setTimeout==='function')await new Promise(r=>setTimeout(r,250+Math.floor((i-12)/12)*150));return collect(p)}));
 stats.ms=Date.now()-start;
 stats.urls=new Set(rows.map(x=>x.url)).size;
 stats.hls=new Set(rows.filter(tyHls).map(x=>x.url)).size;
 stats.providers=perProvider;
 TY_GLOBAL.TY_STATS=stats;
 TY_GLOBAL.TY_ROWS=rows;
 return tyMerge(rows,Date.now()+7500);
}
