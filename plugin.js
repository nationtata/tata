// Tek Yayın • Nuvio JS. Only load versioned code that matches the reviewed registry.
var TY_ORIGIN='__ORIGIN__', TY_LIST=/*REGISTRY*/[];
var TY_PACKED=Object.create(null);
/*PACKED*/
var TY_GLOBAL=typeof globalThis!=='undefined'?globalThis:{};
function tyParse(id,type,season,episode){
 if(id&&typeof id==='object'){
  var arg=id; id=arg.tmdbId||arg.rawTmdbId||arg.imdbId||arg.id; type=arg.type||arg.mediaType||type;
  season=arg.season!=null?arg.season:season;episode=arg.episode!=null?arg.episode:episode;
 }
 type=String(type||'').toLowerCase();
 var p=String(id||'').trim().toLowerCase().replace(/^(tmdb|imdb):/,'').split(':');
 if(/^(series|show|anime|other)$/.test(type))type='tv';
 if(/^(movie|series|tv)$/.test(p[0])){var prefix=p.shift();prefix=prefix==='series'?'tv':prefix;if(type&&type!==prefix)return null;type=prefix;}
 if(p.length===3){if(type==='movie'||season!=null&&Number(season)!==Number(p[1])||episode!=null&&Number(episode)!==Number(p[2]))return null;type='tv';season=p[1];episode=p[2]}else if(p.length!==1)return null;
 if(type==='series'||type==='show'||type==='anime')type='tv';
 if(!type)type=episode!=null?'tv':'movie';
 if(!/^(tt)?\d+$/.test(p[0])||!['tv','movie'].includes(type))return null;
 if(type==='tv'&&(!/^\d+$/.test(String(season))||!/^\d+$/.test(String(episode))||+episode<1))return null;
 if(TY_GLOBAL.TY_LOCAL&&type==='movie'&&(season!=null||episode!=null))return null;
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
 if(TY_GLOBAL.TY_LOCAL){
   local.SCRAPER_ID=p.id;
   // The host exposes only this plugin's settings, not another installed plugin's.
   local.SCRAPER_SETTINGS={};
   local.fetch=network||fetch;
 }
 var mod={exports:{}};
 // Namespacing avoids plugins overwriting each other's exported functions.

 load.call(local,mod,mod.exports,local,local,local,typeof require==='function'?require:undefined,network||fetch);
 return mod.exports.getStreams||(Object.prototype.hasOwnProperty.call(local,'getStreams')?local.getStreams:undefined);
}
async function tyRun(p,args,canRun,signal){
 var src=TY_PACKED[p.id]?'':await tyText(p.url);
 function network(url,opts){
   if(!canRun())return Promise.reject(Error('time budget'));
   var result=fetch(url,Object.assign({},opts||{},signal?{tyProviderSignal:signal}:{},{tyProviderId:p.id}));
   if(typeof TY_GLOBAL.TY_LOCAL_RECORD==='function')return result.then(async response=>{
     try{await TY_GLOBAL.TY_LOCAL_RECORD(p.id,url,opts||{},response)}catch(e){}
     return response;
   });
   return result;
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
 var first=type==='tv'?['shakky','clover','setfilmizle','buggy','dizipod','ace','kalgara','dizibak','loki','mihawk','sinemacx','anthology_diziler','gorosei','sengoku','turkdizi','anthology_plus','imu','kaido','animecix']:['marco','clover','sinemacx','hdfilmcehennemi','shiki','bonclay','setfilmizle','kalgara','teach','shakky','katakuri','buggy','hawkins','ace','gorosei','anthology_plus','imu','kaido','animecix'];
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
 if(!value){var label=String([s.quality,s.title,s.name,s.description].filter(Boolean).join(' • ')).match(/Ses\s*:\s*([^•\n]+?)(?=\s*Altyaz[ıi]\s*:|\s*•|$)/i);if(label)value=label[1].trim()}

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
 return (b._tyIdentityRank||0)-(a._tyIdentityRank||0)||tyAudioScore(b)-tyAudioScore(a)||tyHeight(b)-tyHeight(a)||tyProviderRank(a)-tyProviderRank(b)||a.url.localeCompare(b.url);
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
 var m=/^(\d+)x(\d+)$/i.exec(v.res||'');
 if(!m)return tyHeight(v);
 var w=+m[1],h=+m[2],nominal={3840:2160,1920:1080,1280:720,854:480,640:360}[w];
 // Cinema crops retain their real dimensions in the master; use nominal
 // width only to rank their picture tier, never advertise invented pixels.
 return ![720,1080,2160,480,360].includes(h)&&nominal&&w/h>=1.9&&w/h<=2.8&&h<nominal?nominal:h;
}
function tyQualityProfile(videos){
 var high=videos.filter(v=>[720,1080,2160].includes(tyResolution(v)));
 if(high.length)return high;
 var low=videos.filter(v=>[480,360].includes(tyResolution(v)));
 return low.length?low:videos;
}
function tyHasHigh(video){return (video||[]).some(v=>[720,1080,2160].includes(tyResolution(v)))}
function tyPictureScore(video){
 var h=[...new Set(tyQualityProfile(video||[]).map(tyResolution).filter(Boolean))];
 var preferred=h.filter(x=>[720,1080,2160].includes(x));
 return (preferred.length?1000+preferred.length*100:0)+Math.max(0,...h)/100;
}
function tyLanguageEvidence(s,tracks=[]){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language);
 var declared=tracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean);
 var raw=declared.length?declared:tyAudioLanguages(s);
 var langs=new Set(raw.map(l=>l==='original'&&original?original:l));
 var tr=langs.has('tr'),orig=langs.has('original')||(original?langs.has(original):false);
 return {original,langs,tr,orig,unknown:!langs.size};
}
function tyLanguageRank(s,tracks=[]){
 var x=tyLanguageEvidence(s,tracks);
 if(x.original==='tr')return x.orig?6:x.unknown?2:0;
 if(x.original)return x.orig&&x.tr?6:x.orig?5:x.tr?3:x.unknown?2:0;
 // No title-language metadata: do not invent an original language.
 return x.orig&&x.tr?6:x.orig?5:x.langs.size?3:2;
}
function tyCompareProfiles(a,b){
 var ar=tyLanguageRank(a.s,a.audioTracks),br=tyLanguageRank(b.s,b.audioTracks);
 // An unknown or incorrect soundtrack never beats a verified original.
 var ae=ar>=5,be=br>=5;
 var aHigh=tyHasHigh(a.video)&&ae,bHigh=tyHasHigh(b.video)&&be;
 return (b.s._tyIdentityRank||0)-(a.s._tyIdentityRank||0)||Number(be)-Number(ae)||Number(bHigh)-Number(aHigh)||br-ar||
  tyPictureScore(b.video)-tyPictureScore(a.video)||
  (b.subtitles||0)-(a.subtitles||0)||tyAudioScore(b.s,b.audioTracks)-tyAudioScore(a.s,a.audioTracks)||tyCompare(a.s,b.s);
}
async function tyFirstPlayable(items,fn){
 if(!items.length)return null;
 return Promise.any(items.map(async v=>{var result=await fn(v);if(!result)throw Error('not playable');return result})).catch(()=>null);
}
function tyTurkish(a){
 return [a.lang,a.language,a.name,a.label,a.srclang,a.languageCode,a.locale].some(x=>tyLang(x)==='tr');
}
function tyOutputAudio(a,source){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||source?.originalLanguage||source?.original_language);
 var lang=tyLang(a.lang)||tyLang(a.name);
 if(lang==='original'&&original)lang=original;
 var display={en:'İngilizce',ko:'Korece',ja:'Japonca',zh:'Çince',fr:'Fransızca',de:'Almanca',es:'İspanyolca',it:'İtalyanca',ru:'Rusça',pt:'Portekizce',ar:'Arapça',hi:'Hintçe',th:'Tayca',tr:'Türkçe'};
 var language=display[lang];
 if(!language&&lang&&lang!=='original')try{language=new Intl.DisplayNames(['tr'],{type:'language'}).of(lang)}catch{}
 var name=lang==='tr'?(original==='tr'?'Türkçe (Orijinal)':original?'Türkçe Dublaj':'Türkçe'):lang==='original'||original===lang?'Orijinal'+(language?' ('+language+')':''):language||a.name;
 return {url:a.url||undefined,inband:!a.url,lang:lang==='original'?'und':lang||a.lang,name,channels:a.channels,preferred:original?lang===original:a.preferred};
}
function tyAudioProfile(tracks,original){
 return tyAllowedAudio(tracks,original);
}
function tyNativeProfile(g){
 if(!g||g.encrypted||g.variables)return null;
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||g.s.originalLanguage||g.s.original_language);
 var candidates=[];
 for(var v of tyQualityProfile(g.video)){
  if(!tyHttps(v.url))continue;
  var raw=g.audio.filter(a=>a.group===v.group);
  var audio=tyAudioProfile(raw,original);
  if(v.group&&(!raw.length||!audio.length))continue;
  if(!v.group&&!raw.length){
   // Only describe in-band audio when the provider explicitly identifies a single language.
   var declared=[...new Set(tyAudioLanguages({...g.s,audioTracks:undefined,audioRenditions:undefined,separateAudio:undefined}))];
   if(declared.length===1&&(declared[0]==='original'||declared[0]===original||declared[0]==='tr')){
    audio=[{lang:declared[0],preferred:true}];
   }
  }
  var subs=g.subtitles.filter(a=>a.group===v.sub&&tyTurkish(a)&&tyHttps(a.url));
  if(audio.some(a=>a.url&&!tyHttps(a.url)))continue;
  candidates.push({v,audio,subs,rank:tyLanguageRank(g.s,audio)});
 }
 if(!candidates.length)return null;
 // A quality switch must not silently replace the selected language with another one.
 var max=Math.max(...candidates.map(x=>x.rank));
 candidates=candidates.filter(x=>x.rank===max);
 var audioGroups=[],subtitleGroups=[],keysA=new Map(),keysS=new Map();
 function groupFor(tracks,groups,keys,prefix){
  if(!tracks.length)return undefined;
  var key=JSON.stringify(tracks);
  if(!keys.has(key)){var id=prefix+groups.length;keys.set(key,id);groups.push({id,tracks})}
  return keys.get(key);
 }
 var videos=candidates.map(({v,audio,subs})=>({
  url:v.url,bw:v.bw,res:v.res,codecs:v.codecs,range:v.range,fps:v.fps,cc:v.cc,
  ag:groupFor(audio.map(a=>tyOutputAudio(a,g.s)),audioGroups,keysA,'a'),
  sg:groupFor(subs.map(a=>({url:a.url,lang:'tr',name:a.name,preferred:a.preferred})),subtitleGroups,keysS,'s'),
  captions:g.captions.filter(a=>a.group===v.cc&&tyTurkish(a))
 }));
 // A plain media playlist with no verified language metadata is not relabelled.
 if(!g.master&&!audioGroups.length)return null;
 return {native:true,nativeGroups:{audio:audioGroups,subtitles:subtitleGroups},videos,
  audio:tyUnique(audioGroups.flatMap(x=>x.tracks),x=>x.lang+'|'+x.name),
  subtitles:tyUnique(subtitleGroups.flatMap(x=>x.tracks),x=>x.url)};
}
function tyNativeChoice(g){
 var p=tyNativeProfile(g);
 return {s:g.s,video:p?p.videos.length:tyQualityProfile(g.video).length,variants:p?p.videos:g.video,
  audio:p?p.audio.length:g.audio.length,subtitles:p?p.subtitles.length:g.subtitles.filter(tyTurkish).length,
  audioTracks:p?p.audio:g.audio,profile:p};
}
async function tySubmitProfile(payload,base){
 if(!payload)return null;
 var r=await fetch(TY_ORIGIN+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)return null;
 var key=(await r.json()).key;
 if(!/^[a-f0-9]{48}$/.test(key))return null;
 return {url:TY_ORIGIN+'/v1/play/'+key+'.m3u8',audio:payload.audio.length,video:payload.videos.length,subtitles:payload.subtitles.length,base,variants:payload.videos,audioTracks:payload.audio,mode:payload.mode||'native',sourceCount:payload.sourceCount||1};
}
var TY_PROBES=new Map(),TY_PROBE_OK=new Map();
function tySupplementalAudio(s){
 var rows=[s.audioTracks,s.audioRenditions,s.separateAudio].flatMap(x=>Array.isArray(x)?x:[]);
 return tyUnique(rows.filter(x=>x&&typeof x==='object').map(x=>{
  var url=x.url||x.file||x.src||x.href;
  if(url&&typeof url==='object')url=url.url||url.href;
  var lang=tyLang(x.lang||x.language||x.languageCode)||tyLang(x.name||x.label);
  if(!tyHttps(url)||!lang||!tyHls({url,type:x.type,format:x.format,isHls:x.isHls}))return null;
  if(x.headers&&tyHeaderKey({headers:x.headers})!==tyHeaderKey(s))return null;
  return {url,lang,name:x.name||x.label||lang,preferred:!!x.default,channels:x.channels};
 }).filter(Boolean),x=>x.url+'|'+x.lang);
}
async function tyProbeHls(s){
 var key=s.url+'|'+tyHeaderKey(s);
 if(TY_PROBES.has(key))return TY_PROBES.get(key);
 var task=(async()=>{
  var response=await fetch(s.url,{headers:tyHeaders(s),tyPlaylist:true});
  if(!response.ok)return null;
  var body=(await response.text()).trim();
  if(!body.startsWith('#EXTM3U'))return null;
  var parsed=tyMaster(response.url||s.url,body),timeline=tyTimeline(body),master=parsed.video.length>0;
  var rawSubtitles=TY_GLOBAL.TY_LOCAL?parsed.subtitles.filter(a=>tyTurkish(a)&&tyHttps(a.url)&&/\.(?:vtt|srt|ass|ssa)(?:$|[?#])/i.test(a.url)):[];
  if(!parsed.video.length){
   if(!/#EXTINF:[0-9.]+/.test(body)||!body.split(/\r?\n/).some(x=>x.trim()&&!x.trim().startsWith('#')))return null;
   parsed.video=[{url:s.url,bw:0,res:tyHeightRes(s),timeline}];
  }else if(TY_GLOBAL.TY_VERIFY_CHILD){
   // Inspect only child playlist text, never media segments.
   var choices=parsed.video.filter(v=>{
    var codec=v.codecs||'';
    return tyHttps(v.url)&&(!codec||/avc|hev|hvc|vp9|vp09|av01|mp4v/i.test(codec))&&(!codec||v.group||/mp4a|ac-3|ec-3|opus|flac|alac|mp3/i.test(codec));
   }).sort((a,b)=>(+b.bw||0)-(+a.bw||0));
   var validAudio=new Set(),checks=new Map();
   async function verifyAudio(a){
    if(!a.url){validAudio.add(a);return true}
    if(!checks.has(a.url))checks.set(a.url,tyText(a.url,tyHeaders(s),true).then(b=>b.startsWith('#EXTM3U')&&/#EXTINF:[0-9.]+/.test(b)?{timeline:tyTimeline(b)}:false).catch(()=>false));
    var verified=await checks.get(a.url);if(verified){a.timeline=verified.timeline;validAudio.add(a);return true}return false;
   }
   var groupChecks=new Map();
   function verifyGroup(group){
    if(!group)return Promise.resolve(true);
    if(groupChecks.has(group))return groupChecks.get(group);
    var audio=parsed.audio.filter(a=>a.group===group);
    var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language);
    var candidates=audio.slice().sort((a,b)=>{
      function score(x){var l=tyLang(x.lang)||tyLang(x.name);return (l==='tr'||l==='original'||l===original?100:0)+Number(x.preferred)*10+(parseInt(x.channels,10)||0)}
      return score(b)-score(a);
    }).slice(0,16);
    // Start every relevant track check in parallel with the picture.
    var check=Promise.all(candidates.map(verifyAudio)).then(valid=>valid.some(Boolean));
    groupChecks.set(group,check);return check;
   }
   async function verifyVideo(v){
    var [child,hasAudio]=await Promise.all([tyText(v.url,tyHeaders(s),true),verifyGroup(v.group)]);
    if(!hasAudio||!child.startsWith('#EXTM3U')||!/#EXTINF:[0-9.]+/.test(child)||!child.split(/\r?\n/).some(x=>x.trim()&&!x.trim().startsWith('#')))return null;
    v.timeline=tyTimeline(child);return v;
   }
   async function checkVideos(list){return (await Promise.all(list.slice(0,16).map(v=>verifyVideo(v).catch(()=>null)))).filter(Boolean)}
   var subChecks=parsed.subtitles.filter(a=>tyTurkish(a)&&tyHttps(a.url)&&!rawSubtitles.includes(a)).slice(0,20);
   var checkedSubs=Promise.all(subChecks.map(async a=>{
    try{var text=await tyText(a.url,tyHeaders(s),true);if(!text.startsWith('#EXTM3U')||!/#EXTINF:[0-9.]+/.test(text))return null;a.timeline=tyTimeline(text);return a}catch{return null}
   }));
   var preferred=tyQualityProfile(choices);
   var playable=await checkVideos(preferred);
   if(!playable.length&&preferred.length<choices.length)playable=await checkVideos(choices.filter(v=>!preferred.includes(v)));
   if(!playable.length)return null;
   parsed.video=playable;
   parsed.audio=parsed.audio.filter(a=>validAudio.has(a));
   var subIds=new Set(playable.map(v=>v.sub));
   parsed.subtitles=(await checkedSubs).filter(a=>a&&subIds.has(a.group));
  }
  return {s,video:parsed.video,audio:parsed.audio,extraAudio:tySupplementalAudio(s),subtitles:parsed.subtitles,rawSubtitles,captions:parsed.captions,master,variables:/#EXT-X-DEFINE:/.test(body),encrypted:/#EXT-X-(?:SESSION-KEY|KEY)/.test(body)};
 })().catch(()=>null);
 TY_PROBES.set(key,task);task.then(result=>{if(result)TY_PROBE_OK.set(key,result)});
 return task;
}
// Build a single master across separate and explicitly identified in-band
// original tracks. This is metadata-only: never downloads media segments.
// Different request-header sets, unknown muxed language, DRM/keys, and
// mismatching VOD timelines are not eligible for this composition.
function tyHybridProfile(groups,timelines){
 var pool=[];
 for(var g of groups){
  if(g.encrypted||g.variables)continue;
  var hdr=tyHeaderKey(g.s);
  for(var v of g.video){
   var timeline=v.timeline||timelines.get(v.url+'|'+hdr);
   if(!timeline||!tyHttps(v.url))continue;
   var native=g.audio.filter(a=>a.group===v.group);
   var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||g.s.originalLanguage||g.s.original_language);
   if(!original)continue;
   if(!v.group){
    var declared=[...new Set(tyAudioLanguages({...g.s,audioTracks:undefined,audioRenditions:undefined,separateAudio:undefined}))];
    if(declared.length!==1||!['original',original,'tr'].includes(declared[0]))continue;
    native=[{lang:declared[0],preferred:true}];
   }
   if(v.group&&!native.length)continue;
   pool.push({g,v,native,hdr,timeline,original});
  }
 }
 var best=null;
 for(var ref of pool){
  var members=pool.filter(x=>x.hdr===ref.hdr&&x.original===ref.original&&tyAligned(x.timeline,ref.timeline));
  var supplemental=groups.filter(g=>!g.encrypted&&!g.variables&&tyHeaderKey(g.s)===ref.hdr).flatMap(g=>g.extraAudio||[]);
  if(members.length<2&&!supplemental.length)continue;
  var external=tyUnique(members.flatMap(x=>x.native).concat(supplemental).filter(a=>tyHttps(a.url)&&tyAligned(a.timeline||timelines.get(a.url+'|'+ref.hdr),ref.timeline)),a=>a.url);
  function canonical(a){var l=tyLang(a.lang)||tyLang(a.name);return l==='original'?ref.original:l}
  var sharedSubs=tyUnique(groups.filter(g=>!g.encrypted&&!g.variables&&tyHeaderKey(g.s)===ref.hdr).flatMap(g=>g.subtitles).filter(a=>{
   var t=a.timeline||timelines.get(a.url+'|'+ref.hdr);
   return tyTurkish(a)&&tyHttps(a.url)&&t&&tySubtitleAligned(groups,{...a,timeline:t},ref.v,ref.g);
  }),a=>a.url);
  var options=[];
  for(var x of members){
   var local=x.native.filter(a=>!a.url||tyHttps(a.url)&&tyAligned(a.timeline||timelines.get(a.url+'|'+ref.hdr),ref.timeline));
   var own=tyAllowedAudio(local,ref.original);
   var combined=tyAllowedAudio(tyUnique(own.concat(external),canonical),ref.original);
   if(!combined.length||!own.length)continue;
   // An embedded track is kept in its own rendition group, not
   // incorrectly reused as a standalone audio URL.
   if(local.some(a=>!a.url)&&!combined.some(a=>!a.url))continue;
   var audio=combined.map(a=>tyOutputAudio(a,x.g.s));
   if(audio.some(a=>a.url&&!tyHttps(a.url)))continue;
   var subs=tyUnique(x.g.subtitles.filter(a=>a.group===x.v.sub&&tyTurkish(a)&&tyHttps(a.url)).concat(sharedSubs),a=>a.url);
   options.push({x,audio,subs,rank:tyLanguageRank(x.g.s,audio)});
  }
  if(!options.length)continue;
  var rank=Math.max(...options.map(x=>x.rank));
  options=options.filter(x=>x.rank===rank);
  var preferred=tyQualityProfile(options.map(x=>x.x.v));
  options=options.filter(x=>preferred.includes(x.x.v));
  // One deterministic rendition per resolution, with native subtitle
  // count and bitrate used as tie-breakers.
  options.sort((a,b)=>b.subs.length-a.subs.length||(+b.x.v.bw||0)-(+a.x.v.bw||0)||tyProviderRank(a.x.g.s)-tyProviderRank(b.x.g.s)||a.x.v.url.localeCompare(b.x.v.url));
  options=tyUnique(options,x=>String(tyResolution(x.x.v)||x.x.v.url)+'|'+(x.x.v.range||''));
  if(!options.length||!options.some(x=>x.audio.some(a=>a.inband))&&!supplemental.length)continue;
  if(options.length<2&&!supplemental.length)continue;
  var audioGroups=[],subtitleGroups=[],ak=new Map(),sk=new Map();
  function add(tracks,groups,keys,prefix){
   if(!tracks.length)return undefined;
   var key=JSON.stringify(tracks);
   if(!keys.has(key)){var id=prefix+groups.length;keys.set(key,id);groups.push({id,tracks})}
   return keys.get(key);
  }
  var videos=options.map(({x,audio,subs})=>({url:x.v.url,bw:x.v.bw,res:x.v.res,range:x.v.range,fps:x.v.fps,
   // The original CODECS attribute can be wrong after external audio changes.
   ag:add(audio,audioGroups,ak,'a'),sg:add(subs.map(a=>({url:a.url,lang:'tr',name:a.name})),subtitleGroups,sk,'s'),
   cc:x.v.cc,captions:x.g.captions.filter(a=>a.group===x.v.cc&&tyTurkish(a))}));
  var payload={native:true,mode:'hybrid',sourceCount:new Set(options.map(o=>o.x.g.s.url).concat(groups.filter(g=>(g.extraAudio||[]).some(a=>options.some(o=>o.audio.some(t=>t.url===a.url)))).map(g=>g.s.url))).size,nativeGroups:{audio:audioGroups,subtitles:subtitleGroups},videos,
   audio:tyUnique(audioGroups.flatMap(x=>x.tracks),a=>a.lang+'|'+a.name),
   subtitles:tyUnique(subtitleGroups.flatMap(x=>x.tracks),a=>a.url)};
  var candidate={payload,base:ref.g.s};
  if(!best||tyCompareProfiles({s:candidate.base,video:payload.videos,audioTracks:payload.audio,subtitles:payload.subtitles.length},{s:best.base,video:best.payload.videos,audioTracks:best.payload.audio,subtitles:best.payload.subtitles.length})<0)best=candidate;
 }
 return best;
}
function tySubtitleAligned(groups,a,reference,base){
 if(!a.timeline||!reference.timeline)return false;
 var delta=Math.abs(reference.timeline.at(-1)-a.timeline.at(-1));
 if(delta<=0.25)return true;
 if(!TY_GLOBAL.TY_LOCAL||delta>Math.min(20,reference.timeline.at(-1)*0.025))return false;
 var g=groups.find(x=>x.subtitles.some(t=>t.url===a.url));
 return !!g&&(g===base||g.video.some(v=>tyAligned(v.timeline,reference.timeline)));
}
async function tyMix(candidates,until){
 if(Date.now()>=until||!tyHttps(TY_ORIGIN))return null;
 // All returned HLS URLs are considered, including multiple qualities of one provider.
 // A header partition may be safely combined by the same player request headers.
 var choices=tyUnique(candidates.filter(s=>tyHls(s)&&tyHttps(s.url)&&!Object.keys(tyHeaders(s)).some(k=>/cookie|authorization|token|key/i.test(k))),s=>s.url+'|'+tyHeaderKey(s));
 var groups=await tyPool(choices.sort(tyCompare),24,until,tyProbeHls);
 groups=tyUnique(groups.concat(choices.map(s=>TY_PROBE_OK.get(s.url+'|'+tyHeaderKey(s))).filter(Boolean)),g=>g.s.url+'|'+tyHeaderKey(g.s));
 TY_GLOBAL.TY_VALID_HLS=groups.filter(g=>g.video.length).map(g=>g.s);
 TY_GLOBAL.TY_GROUPS=groups;
 TY_GLOBAL.TY_NATIVE_COUNTS=groups.map(tyNativeChoice);
 TY_GLOBAL.TY_HLS_PROBED=groups.length;
 TY_GLOBAL.TY_INVENTORY=groups.map(g=>({provider:g.s._provider,qualities:[...new Set(g.video.map(tyResolution).filter(Boolean))],audio:[...new Set([...g.audio,...(g.extraAudio||[])].map(a=>tyLang(a.lang)||tyLang(a.name)).concat(tyAudioLanguages(g.s)).filter(Boolean))],turkishSubtitles:g.subtitles.filter(tyTurkish).length,embeddedAudio:g.audio.some(a=>!a.url)||!g.audio.length}));
 var partitions=new Map();
 for(var g of groups){
  if(g.encrypted||g.variables)continue;
  for(var v of g.video){
   if(!tyHttps(v.url))continue;
   var as=g.audio.filter(a=>a.group===v.group);
   // Missing URI means muxed audio, so leave that native master intact.
   if(v.group&&(!as.length||as.some(a=>!tyHttps(a.url))))continue;
   var ss=g.subtitles.filter(a=>a.group===v.sub&&tyHttps(a.url));
   v.captions=g.captions.filter(a=>v.cc&&a.group===v.cc&&tyTurkish(a));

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
 var tracks=tyUnique(allParts.flatMap(part=>part.flatMap(x=>[x.v,...x.as,...x.ss].map(track=>({track,headers:tyHeaders(x.g.s),key:track.url+'|'+tyHeaderKey(x.g.s)})))).concat(groups.filter(g=>!g.encrypted&&!g.variables).flatMap(g=>[...g.video,...g.audio,...(g.extraAudio||[]),...g.subtitles].filter(x=>tyHttps(x.url)).map(track=>({track,headers:tyHeaders(g.s),key:track.url+'|'+tyHeaderKey(g.s)})))),x=>x.key);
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
   var chosen=part.find(x=>x.v===reference);
   var original=TY_GLOBAL.TY_ORIGINAL_LANG||chosen.g.s.originalLanguage||chosen.g.s.original_language;
   var compatible=audio.filter(a=>all.includes(a)&&tyAligned(reference.timeline,a.timeline));
   // Keep the chosen group's known original/dub first; a duplicate language
   // from a second provider must not veto a valid quality addition.
   var nativeAudio=tyAllowedAudio(chosen.as,original);
   var languageKey=a=>{var l=tyLang(a.lang)||tyLang(a.name);return l==='original'?tyLang(original)||l:l};
   var aa=tyAllowedAudio(tyUnique(nativeAudio.filter(a=>compatible.includes(a)).concat(compatible),languageKey),original);
   var ss=subtitles.filter(a=>tyTurkish(a)&&all.includes(a)&&tySubtitleAligned(groups,a,reference,chosen.g));
   if(!vv.length||reference.group&&!aa.some(a=>chosen.as.includes(a)))continue;
   if(chosen.ss.some(tyTurkish)&&!ss.some(a=>chosen.ss.includes(a)))continue;
   // Do not replace an original master with a smaller subset of its native tracks.
   if(tyQualityProfile(chosen.g.video).some(v=>v.group===reference.group&&tyQualityProfile(videos).includes(v)&&!vv.some(x=>tyResolution(x)===tyResolution(v))))continue;
   if(tyAllowedAudio(chosen.as,TY_GLOBAL.TY_ORIGINAL_LANG||chosen.g.s.originalLanguage||chosen.g.s.original_language).some(a=>!aa.some(x=>x.url===a.url)))continue;
   if(chosen.ss.filter(tyTurkish).some(a=>!ss.some(x=>x.url===a.url)))continue;
   var score=vv.length*3+aa.length*4+ss.length+tyAudioScore(chosen.g.s,aa);
   var initial=tyQualityProfile(chosen.g.video).length*3+tyAudioProfile(chosen.as,TY_GLOBAL.TY_ORIGINAL_LANG).length*4+chosen.ss.filter(tyTurkish).length+tyAudioScore(chosen.g.s,chosen.as);
   if(score<=initial)continue;
   options.push({score,vv,aa,ss,chosen});
  }
 }
 options.sort((a,b)=>tyCompareProfiles({s:a.chosen.g.s,video:a.vv,audioTracks:a.aa,subtitles:a.ss.length},{s:b.chosen.g.s,video:b.vv,audioTracks:b.aa,subtitles:b.ss.length})||b.score-a.score);
 var best=options[0];
 var payload=best?{mode:'compatible',sourceCount:new Set(groups.filter(g=>g.video.some(v=>best.vv.includes(v))||g.audio.some(a=>best.aa.includes(a))||g.subtitles.some(a=>best.ss.includes(a))).map(g=>g.s.url)).size,videos:best.vv.map(v=>({url:v.url,bw:v.bw,res:v.res,range:v.range,fps:v.fps,cc:v.cc,captions:v.captions})),
  audio:best.aa.map(a=>tyOutputAudio(a,best.chosen.g.s)),
  subtitles:best.ss.map(a=>({url:a.url,name:a.name,lang:'tr',preferred:a.preferred}))}:null;
 var base=best?.chosen.g.s;
 var hybrid=tyHybridProfile(groups,timelines);
 if(hybrid&&(!payload||tyCompareProfiles({s:hybrid.base,video:hybrid.payload.videos,audioTracks:hybrid.payload.audio,subtitles:hybrid.payload.subtitles.length},{s:base,video:payload.videos,audioTracks:payload.audio,subtitles:payload.subtitles.length})<0)){
  payload=hybrid.payload;base=hybrid.base;
 }
 return tySubmitProfile(payload,base);
}
function tySubtitles(s){
 var list=[];
 for(var v of [s.subtitles,s.subtitleTracks,s.captions,s.tracks,s.behaviorHints?.subtitles,s.subtitle]){
  if(v&&typeof v==='object'&&!Array.isArray(v)){
   v=Object.entries(v).flatMap(([lang,items])=>[].concat(items||[]).map(t=>typeof t==='string'?{url:t,lang}:Object.assign({lang},t)));
  }
  if(!Array.isArray(v))continue;
  for(var t of v){
   if(!t)continue;
   if(typeof t==='string')t={url:t};
   if(/^(audio|video|thumbnail[s]?|chapter[s]?|metadata)$/i.test(t.kind||t.type||''))continue;
   if(v===s.tracks&&!/^(captions|subtitles?|text|vtt|srt|ass|ssa|hls|m3u8|text\/vtt|application\/x-subrip)$/i.test(t.kind||t.type||''))continue;
   var url=t.url||t.file||t.src||t.href||t.source;
   if(url&&typeof url==='object')url=url.url||url.href;
   if(!tyHttps(url))continue;
   if(!tyTurkish(t))continue;
   list.push({url,lang:'tr',language:'Turkish',name:t.name||t.label||'Türkçe',headers:t.headers||s.subtitleHeaders||{},format:t.format||t.type});
  }
 }
 return list;
}
async function tyVerifyDirect(s){
 try{
  if(tyHls(s))return false;
  var r=await fetch(s.url,{method:'HEAD',headers:tyHeaders(s)});
  if(!r.ok)return false;
  var type=(r.headers.get('content-type')||'').toLowerCase(),length=r.headers.get('content-length');
  return (type.startsWith('video/')||type.startsWith('application/octet-stream')&&/\.(mp4|mkv|webm|mov|m4v)(?:[?#]|$)/i.test(s.url))&&(!length||Number(length)>0);
 }catch{return false}
}
async function tyMerge(rows,until){
 if(!rows.length)return [];
 rows=rows.slice().sort((a,b)=>tyProviderRank(a)-tyProviderRank(b)||a.url.localeCompare(b.url));
 TY_GLOBAL.TY_VALID_HLS=[];TY_GLOBAL.TY_GROUPS=[];TY_GLOBAL.TY_NATIVE_COUNTS=[];TY_GLOBAL.TY_HLS_PROBED=0;TY_GLOBAL.TY_INVENTORY=[];
 var subs=[];
 for(var s of rows)for(var t of tySubtitles(s)){
  if(typeof t==='string')t={url:t};
  if(!t||!tyHttps(t.url))continue;
  var lang=t.lang||'tr';
  subs.push({id:'tek-'+subs.length,url:t.url,lang:lang,language:'Turkish',name:t.name||t.label||lang,headers:t.headers,format:t.format});
 }
 subs=tyUnique(subs,t=>t.url+'|'+t.lang+'|'+JSON.stringify(t.headers||{})).map((t,i)=>Object.assign(t,{id:'tek-'+i,name:'Türkçe '+(i+1)}));
 var list=tyUnique(rows,s=>s.url+'|'+tyHeaderKey(s)).sort((a,b)=>(tyHls(b)-tyHls(a))||tyCompare(a,b));
 var best=list[0],mix=null;
 try{mix=await tyMix(list,until)}catch(e){}
 var nativeChoices=TY_GLOBAL.TY_NATIVE_COUNTS.filter(x=>x.video&&tyLanguageRank(x.s,x.audioTracks)>0);
 nativeChoices.sort((a,b)=>tyCompareProfiles({s:a.s,video:a.variants,audioTracks:a.audioTracks,subtitles:a.subtitles},{s:b.s,video:b.variants,audioTracks:b.audioTracks,subtitles:b.subtitles}));
 var richest=nativeChoices[0];
 if(mix&&tyLanguageRank(mix.base,mix.audioTracks)===0)mix=null;
 if(mix&&richest&&tyCompareProfiles({s:richest.s,video:richest.variants,audioTracks:richest.audioTracks,subtitles:richest.subtitles},{s:mix.base,video:mix.variants,audioTracks:mix.audioTracks,subtitles:mix.subtitles})<0)mix=null;
 if(mix)best=mix.base;
 else if(richest){
  best=richest.s;
  try{mix=await tySubmitProfile(richest.profile,best)}catch(e){}
 }
 if(TY_GLOBAL.TY_VERIFY_CHILD&&!mix&&!richest){
   var direct=await tyPool(list.filter(s=>!tyHls(s)&&tyLanguageRank(s)>0).slice(0,8),4,Math.min(until,Date.now()+3500),async s=>await tyVerifyDirect(s)?s:null);
   if(!direct.length)return [];
   best=direct.sort(tyCompare)[0];
 }
 if(TY_GLOBAL.TY_LOCAL){
  // Direct subtitle files advertised by native masters remain usable as
  // external captions, including those from an aligned picture rendition.
  var groups=TY_GLOBAL.TY_GROUPS||[];
  var anchor=groups.find(g=>g.s===best||g.s.url===best.url);
  if(anchor){
   var extra=groups.filter(g=>g===anchor||g.video.some(v=>anchor.video.some(w=>tyAligned(v.timeline,w.timeline)))).flatMap(g=>(g.rawSubtitles||[]).map(a=>({url:a.url,lang:'tr',language:'Turkish',name:'Türkçe',headers:tyHeaders(g.s)})));
   subs=tyUnique(subs.concat(extra),t=>t.url+'|'+t.lang+'|'+JSON.stringify(t.headers||{})).map((t,i)=>Object.assign(t,{id:'tek-'+i,name:'Türkçe '+(i+1)}));
  }
 }
 TY_GLOBAL.TY_SELECTED_PROVIDER=best._provider||null;
 var native=TY_GLOBAL.TY_NATIVE_COUNTS.find(x=>x.s===best);
 TY_GLOBAL.TY_BASE_COUNTS=native?{video:native.video,audio:native.audio,subtitles:native.subtitles,languages:[...new Set(native.audioTracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))],qualities:[...new Set(tyQualityProfile(native.variants).map(tyResolution).filter(Boolean))]}:null;
 TY_GLOBAL.TY_MIX_STATS=mix?{mode:mix.mode,sourceCount:mix.sourceCount,video:mix.video,audio:mix.audio,subtitles:mix.subtitles,qualities:[...new Set((mix.variants||[]).map(tyResolution).filter(Boolean))],languages:[...new Set((mix.audioTracks||[]).map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))]}:null;
 var actual=tyLanguageEvidence(best,mix?.audioTracks||native?.audioTracks||[]);
 var inventory=TY_GLOBAL.TY_INVENTORY||[];
 var available=[...new Set(inventory.flatMap(x=>x.qualities))].sort((a,b)=>a-b);
 var used=mix?mix.variants:native?.variants||[];
 var usedQuality=[...new Set(tyQualityProfile(used).map(tyResolution).filter(Boolean))].sort((a,b)=>a-b);
 TY_GLOBAL.TY_COVERAGE={mode:mix?.mode||(native?'native-direct':'direct'),sources:mix?.sourceCount||1,originalLanguage:actual.original||null,originalVerified:actual.orig,turkishAudio:actual.tr,unknownAudio:actual.unknown,availableQualities:available,selectedQualities:usedQuality,unmergedQualities:available.filter(x=>[720,1080,2160].includes(x)&&!usedQuality.includes(x)),integratedTurkishSubtitles:mix?.subtitles||native?.subtitles||0,externalTurkishSubtitles:subs.length};
 return [Object.assign({},best,{_provider:undefined,name:'Tek Yayın',title:'Tek Yayın',provider:'tek_yayin_nationtata',url:mix?mix.url:best.url,headers:tyHeaders(best),subtitles:subs})];
}
async function getStreams(id,type,season,episode){
 var args=tyParse(id,type,season,episode);if(!args)return [];
 if(!TY_GLOBAL.TY_LOCAL&&/^tt/.test(args[0])&&TY_GLOBAL.TMDB_API_KEY){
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
    else if(result.length){stats.matched++;stats[p.source]++;info.outcome='match';info.results=result.length;for(var item of result)rows.push(item);if(typeof TY_GLOBAL.TY_PROGRESS==='function')TY_GLOBAL.TY_PROGRESS(typeof TY_GLOBAL.TY_IDENTITY_PRECHECK==='function'?rows.filter(x=>TY_GLOBAL.TY_IDENTITY_PRECHECK(String(x._provider||'').split('/').at(-1),x)):rows)}
    else stats.empty++;
   }catch(e){stats.errors++;info.outcome='error'}
   finally{active=false;if(timer)clearTimeout(timer);controller?.abort();info.ms=Date.now()-begun;perProvider.push(info)}
 }
 await Promise.all(items.map(async(p,i)=>{if(i>=12&&typeof setTimeout==='function')await new Promise(r=>setTimeout(r,50+Math.floor((i-12)/12)*50));return collect(p)}));
 stats.ms=Date.now()-start;
 if(typeof TY_GLOBAL.TY_IDENTITY_CHECK==='function'){
  stats.rawMatchedUrls=new Set(rows.map(x=>x.url)).size;
  rows=rows.filter(x=>TY_GLOBAL.TY_IDENTITY_CHECK(String(x._provider||'').split('/').at(-1),x));
  stats.identityMatchedProviders=new Set(rows.map(x=>x._provider)).size;
 }
 stats.urls=new Set(rows.map(x=>x.url)).size;
 stats.hls=new Set(rows.filter(tyHls).map(x=>x.url)).size;
 stats.providers=perProvider;
 TY_GLOBAL.TY_STATS=stats;
 TY_GLOBAL.TY_ROWS=rows;
 return tyMerge(rows,Date.now()+7500);
}
