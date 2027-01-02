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
function tyHeaders(s){var h=s.headers||(s.behaviorHints&&s.behaviorHints.proxyHeaders&&s.behaviorHints.proxyHeaders.request)||{};return typeof Headers==='function'&&h instanceof Headers?Object.fromEntries(h.entries()):h}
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
function tyLoad(p,src,network,info){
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

 // Record restricted-module requests even if the provider catches them. Do not
 // expose host filesystem, process, network modules or arbitrary require targets.
 var scopedRequire=typeof require==='function'?function(name){
   try{return require(name)}catch(e){
     if(info){var key=['fs','path','axios','crypto-js','cheerio','react-native-cheerio','cheerio-without-node-native'].includes(name)?name:'OTHER';
       info.unavailableModules=info.unavailableModules||{};info.unavailableModules[key]=(info.unavailableModules[key]||0)+1;}
     throw e;
   }
 }:undefined;
 load.call(local,mod,mod.exports,local,local,local,scopedRequire,network||fetch);
 return mod.exports.getStreams||local.getStreams;
}
// The identity contract is the typed provider request. Explicit contradictory
// metadata is rejected; absence of redundant IDs is not a rejection.
function tySameCut(a,b){
 var x=a?.editionId??a?.cutId,y=b?.editionId??b?.cutId;
 return x==null||y==null||String(x)===String(y);
}
function tyCandidateStatus(s,args){
 if(!s||!tyValid(s.url)||!s.url.startsWith('https://'))return 'FORMAT_UNSUPPORTED';
 if(s.drm||s.licenseUrl||s.clearKeys||(s.behaviorHints&&s.behaviorHints.clearKeys))return 'ACCESS_DENIED';
 var tmdb=s.tmdbId??s.tmdb_id,imdb=s.imdbId??s.imdb_id;
 if(tmdb!=null&&!/^tt/.test(args[0])&&String(tmdb)!==String(args[0]))return 'IDENTITY_MISMATCH';
 if(imdb!=null&&TY_GLOBAL.TY_REQUEST_IMDB&&String(imdb)!==TY_GLOBAL.TY_REQUEST_IMDB)return 'IDENTITY_MISMATCH';
 var kind=String(s.mediaType||s.media_type||'').toLowerCase().replace(/^(series|show)$/,'tv');
 if(['movie','tv'].includes(kind)&&kind!==args[1])return 'IDENTITY_MISMATCH';
 if(args[1]==='tv'&&((s.season!=null&&Number(s.season)!==args[2])||(s.episode!=null&&Number(s.episode)!==args[3])))return 'IDENTITY_MISMATCH';
 return 'SUCCESS';
}
function tyNormalizeCandidates(raw,p,args,info){
 var list=Array.isArray(raw)?raw:raw&&Array.isArray(raw.streams)?raw.streams:[];
 info.outputShape=Array.isArray(raw)?'ARRAY':raw&&Array.isArray(raw.streams)?'STREAMS':raw==null?'EMPTY':'UNSUPPORTED';
 info.raw=list.length;info.rejected={};info.contractOnly=0;info.explicitId=0;
 return list.map(function(s){
   if(typeof s==='string')return {url:s};
   if(s&&s.url&&typeof s.url==='object')return Object.assign({},s,{url:s.url.url||s.url.href,headers:s.headers||s.url.headers});
   return s;
 }).filter(function(s){
   var status=tyCandidateStatus(s,args);
   if(status!=='SUCCESS'){info.rejected[status]=(info.rejected[status]||0)+1;return false}
   if((!/^tt/.test(args[0])&&(s.tmdbId!=null||s.tmdb_id!=null))||((s.imdbId!=null||s.imdb_id!=null)&&TY_GLOBAL.TY_REQUEST_IMDB))info.explicitId++;
   else info.contractOnly++;
   return true;
 }).map(function(s){return Object.assign({},s,{_provider:p.source+'/'+p.id})});
}
function tyProviderStatus(info){
 if(info.outcome==='timeout')return 'TIMEOUT';
 if(info.outcome==='match')return 'SUCCESS';
 var n=info.network||{};
 if(info.raw){var reasons=Object.keys(info.rejected||{});return reasons.length===1?reasons[0]:'FILTERED'}
 if(n.denied)return 'ACCESS_DENIED';
 if(n.timeout)return 'TIMEOUT';
 if(n.failed||n.throttled)return 'NETWORK_ERROR';
 if(info.outcome==='error')return 'EXECUTION_ERROR';
 if(info.outputShape==='UNSUPPORTED')return 'FORMAT_UNSUPPORTED';
 return 'NO_RESULT';
}
async function tyRun(p,args,canRun,signal,info){
 info=info||{};var started=Date.now();info.stage='LOAD';
 var src=TY_PACKED[p.id]?'':await tyText(p.url);
 function network(url,opts){
   if(!canRun())return Promise.reject(Error('time budget'));
   return fetch(url,Object.assign({},opts||{},{tyProviderId:p.id},signal?{tyProviderSignal:signal}:{}));
 }
 info.stage='LOAD';var fn=tyLoad(p,src,network,info);
 info.loadMs=Date.now()-started;
 if(typeof fn!=='function')throw Error('provider export');
 info.stage='EXECUTE';started=Date.now();var list=await fn.apply(null,args);info.executionMs=Date.now()-started;
 info.stage='NORMALIZE';started=Date.now();var result=tyNormalizeCandidates(list,p,args,info);info.filterMs=Date.now()-started;info.stage='COMPLETE';
 return result;
}
var TY_ANIME_PRIORITY=['law','anthology_asyaanimeleri','kaido','bogard','loki','perona','bonclay','teach','shiki','kalgara','shanks','mihawk','hawkins','ace'];
function tyProviderId(s){return String(s?._provider||'').split('/').at(-1)}
function tyIsLaw(s){return tyProviderId(s)==='law'}
function tyIsAce(s){return tyProviderId(s)==='ace'}
function tyIsPreferredAnime(s){return ['law','anthology_asyaanimeleri'].includes(tyProviderId(s))}
var TY_ANIME_ACCESS_DENIED={anthology_animeprax:1,anthology_anizium:1,anthology_anizm:1};
function tyPrioritizeAnime(items){
 return items.slice().sort((a,b)=>{
   var x=TY_ANIME_PRIORITY.indexOf(a.id),y=TY_ANIME_PRIORITY.indexOf(b.id);
   return (x<0?99:x)-(y<0?99:y);
 });
}
function tyOrder(type){
 var first=type==='tv'?['shakky','clover','setfilmizle','buggy','dizipod','ace','kalgara','dizibak','loki','mihawk','sinemacx','anthology_diziler','gorosei','sengoku','turkdizi','anthology_plus','imu','kaido','animecix']:['marco','clover','sinemacx','hdfilmcehennemi','shiki','bonclay','setfilmizle','kalgara','teach','shakky','katakuri','buggy','hawkins','ace','gorosei','anthology_plus','imu','kaido','animecix'];
 function score(p){
  if(p.source==='anthology'&&p.group==='ANTHOLOGY_ANIME')return TY_GLOBAL.TY_ANIME===true?100:10000;
  var idx=first.indexOf(p.id);if(idx>=0)return idx;
  if(TY_PACKED[p.id])return 15;
  return 30+TY_LIST.filter(function(t){return t.source===p.source}).indexOf(p)*2+(p.source==='izlelan'?0:1);
 }
 return TY_LIST.filter(function(p){
   if(p.id==='anthology_tv'||p.types.indexOf(type)<0)return false;
   if(p.source==='izlelan')return true;
   return p.source==='anthology'&&p.group==='ANTHOLOGY_ANIME'&&p.anime===true&&!TY_ANIME_ACCESS_DENIED[p.id]&&TY_GLOBAL.TY_ANIME===true;
  }).sort(function(a,b){return score(a)-score(b)});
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
 if(!a||!b||!a.length||!b.length||a.length!==b.length||Math.abs(a[a.length-1]-b[b.length-1])>0.20)return false;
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
 if(!value){var label=String([s.quality,s.title,s.name,TY_GLOBAL.TY_ANIME===true?s.description:''].filter(Boolean).join(' • ')).match(/Ses\s*:\s*([^•\n]+?)(?=\s*Altyaz[ıi]\s*:|\s*•|$)/i);if(label)value=label[1].trim()}

 if(!value)return '';
 if(Array.isArray(value))value=value.map(x=>typeof x==='string'?x:x.language||x.lang||'').sort().join(',');
 if(typeof value!=='string'||!value.trim())return '';
 return value.trim().toLowerCase().slice(0,150);
}
function tyLang(value){
 var x=String(value||'').toLowerCase().trim();
 if(/(?:🇹🇷|(^|[^a-z])(tr|tur|turkish|türkçe|turkce|türk)([^a-z]|$))/.test(x))return 'tr';
 if(/(?:🇬🇧|🇺🇸|(^|[^a-z])(en|eng|english|ingilizce)([^a-z]|$))/.test(x))return 'en';
 if(/(?:🇯🇵|(^|[^a-z])(ja|jpn|japanese|japonca)([^a-z]|$))/.test(x))return 'ja';
 if(/(?:🇰🇷|(^|[^a-z])(ko|kor|korean|korece)([^a-z]|$))/.test(x))return 'ko';
 if(/^(original|orijinal|original audio|orijinal ses)$/.test(x))return 'original';
 // HLS providers use a mix of ISO 639-1, ISO 639-2 and human-readable
 // labels. Canonicalize these before matching tracks against TMDB's
 // original_language (ISO 639-1), so e.g. `swe` cannot be mistaken for an
 // unknown language and then accidentally retained as an English fallback.
 var codes={
  aar:'aa',abk:'ab',afr:'af',amh:'am',ara:'ar',aragonese:'an',arg:'an',asm:'as',ava:'av',ave:'ae',aym:'ay',aze:'az',
  bak:'ba',bam:'bm',bel:'be',ben:'bn',bih:'bh',bis:'bi',bod:'bo',tib:'bo',bos:'bs',bre:'br',bul:'bg',bur:'my',mya:'my',
  cat:'ca',cha:'ch',che:'ce',chu:'cu',chv:'cv',cor:'kw',cos:'co',cre:'cr',cym:'cy',wel:'cy',
  dan:'da',deu:'de',ger:'de',div:'dv',dut:'nl',nld:'nl',dzo:'dz',
  ell:'el',gre:'el',eng:'en',epo:'eo',est:'et',eus:'eu',baq:'eu',ewe:'ee',
  fao:'fo',fas:'fa',per:'fa',fij:'fj',fin:'fi',fra:'fr',fre:'fr',fry:'fy',ful:'ff',
  gla:'gd',gle:'ga',glg:'gl',glv:'gv',grn:'gn',guj:'gu',hat:'ht',hau:'ha',heb:'he',her:'hz',hin:'hi',hmo:'ho',hrv:'hr',hun:'hu',
  hye:'hy',arm:'hy',ibo:'ig',ido:'io',iii:'ii',iku:'iu',ile:'ie',ina:'ia',ind:'id',ipk:'ik',isl:'is',ice:'is',ita:'it',jav:'jv',
  jpn:'ja',japanese:'ja',kal:'kl',kan:'kn',kas:'ks',kat:'ka',geo:'ka',kau:'kr',kaz:'kk',khm:'km',kik:'ki',kin:'rw',kir:'ky',kom:'kv',
  kon:'kg',kor:'ko',korean:'ko',kua:'kj',kur:'ku',lao:'lo',lat:'la',lav:'lv',lim:'li',lin:'ln',lit:'lt',ltz:'lb',lub:'lu',lug:'lg',
  mah:'mh',mal:'ml',mar:'mr',mkd:'mk',mac:'mk',mlg:'mg',mlt:'mt',mon:'mn',mri:'mi',mao:'mi',msa:'ms',may:'ms',mwl:'mw',
  nau:'na',nav:'nv',nbl:'nr',nde:'nd',ndo:'ng',nep:'ne',nno:'nn',nob:'nb',nor:'no',nya:'ny',oci:'oc',oji:'oj',ori:'or',orm:'om',
  oss:'os',pan:'pa',pli:'pi',pol:'pl',por:'pt',pus:'ps',que:'qu',roh:'rm',ron:'ro',rum:'ro',run:'rn',rus:'ru',sag:'sg',san:'sa',
  sin:'si',slk:'sk',slo:'sk',slv:'sl',sme:'se',smo:'sm',sna:'sn',snd:'sd',som:'so',sot:'st',spa:'es',sqi:'sq',alb:'sq',srd:'sc',
  srp:'sr',ssw:'ss',sun:'su',swa:'sw',swe:'sv',swedish:'sv',tah:'ty',tam:'ta',tat:'tt',tel:'te',tgk:'tg',tgl:'tl',tha:'th',
  tir:'ti',ton:'to',tsn:'tn',tso:'ts',tuk:'tk',tur:'tr',twi:'tw',uig:'ug',ukr:'uk',urd:'ur',uzb:'uz',ven:'ve',vie:'vi',vol:'vo',
  wln:'wa',wol:'wo',xho:'xh',yid:'yi',yor:'yo',zha:'za',zho:'zh',chi:'zh',chinese:'zh',zul:'zu',
  french:'fr',german:'de',spanish:'es',italian:'it',russian:'ru',portuguese:'pt',hindi:'hi',arabic:'ar',thai:'th',dutch:'nl',polish:'pl',
  swedish:'sv',finnish:'fi',danish:'da',norwegian:'no',icelandic:'is',greek:'el',hebrew:'he',indonesian:'id',vietnamese:'vi',ukrainian:'uk',
  czech:'cs',ces:'cs',cze:'cs',slovenian:'sl',hungarian:'hu',romanian:'ro',bulgarian:'bg',serbian:'sr',croatian:'hr',bengali:'bn',tamil:'ta',
  telugu:'te',malayalam:'ml',marathi:'mr',urdu:'ur',persian:'fa',farsi:'fa',mandarin:'zh',cantonese:'zh',javanese:'jv',swahili:'sw'
 };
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
 var id=tyProviderId(s);
 if(id==='ace')return 10000;
 if(TY_GLOBAL.TY_ANIME===true){var priority=TY_ANIME_PRIORITY.indexOf(id);if(priority>=0)return priority;}
 var order=TY_GLOBAL.TY_BASE_ORDER||TY_LIST;
 var n=order.findIndex(p=>p.id===id);return n<0?999:n+(TY_GLOBAL.TY_ANIME===true?TY_ANIME_PRIORITY.length:0);
}
function tyAudioScore(s,tracks=[]){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language);
 var declared=tracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean);
 var langs=new Set(declared.length?declared:tyAudioLanguages(s));
 return (langs.has('tr')?100:0)+(original&&langs.has(original)||langs.has('original')?60:0);
}
function tyCompare(a,b){
 var fallback=Number(tyIsAce(a))-Number(tyIsAce(b));
 if(fallback)return fallback;
 if(TY_GLOBAL.TY_ANIME===true)return tyLanguageRank(b)-tyLanguageRank(a)||tyProviderRank(a)-tyProviderRank(b)||tyHeight(b)-tyHeight(a)||a.url.localeCompare(b.url);
 return tyAudioScore(b)-tyAudioScore(a)||tyHeight(b)-tyHeight(a)||tyProviderRank(a)-tyProviderRank(b)||a.url.localeCompare(b.url);
}
function tyAllowedAudio(tracks,original){
 if(!tracks.length)return tracks;
 var wanted=tyLang(original);
 var tagged=tracks.map(t=>({t,lang:tyLang(t.lang)||tyLang(t.name)}));
 // If the original language is unknown, retain only an explicitly marked
 // original track and Turkish. Never infer the original from a random dub.
 if(!wanted){
   var declared=tagged.find(x=>x.lang==='original');
   wanted=declared?'original':null;
 }
 var selected=new Map();
 for(var x of tagged){
   var lang=x.lang==='original'&&wanted?wanted:x.lang;
   if(lang!=='tr'&&(!wanted||lang!==wanted))continue;
   var score=Number(!x.t.metadataOnly)*100+Number(x.t.preferred)*10+(parseInt(x.t.channels,10)||0);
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
function tyLanguageRank(s,tracks=[]){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language);
 var declared=tracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean);
 var langs=new Set(declared.length?declared:tyAudioLanguages(s));
 var tr=langs.has('tr'),orig=langs.has('original')||(original?langs.has(original):TY_GLOBAL.TY_ANIME!==true&&[...langs].some(l=>l!=='tr'));
 if(original==='tr')return tr||orig?5:langs.size?0:3;
 if(TY_GLOBAL.TY_ANIME===true)return tr&&orig?6:orig?5:!langs.size?3:tr?2:0;
 return tr&&orig?6:orig||!langs.size?4:tr?2:0;
}
// Anime evidence is deliberately separated from verified HLS track metadata.
function tyAnimeSubtitleDeclaration(s){
 var fields=[s.subtitleLanguage,s.subtitleLanguages,s.subtitlesLanguage,s.subtitleLang,s.subtitleLangs].flat(Infinity);
 var text=[s.description,s.quality,s.title].filter(Boolean).join(' • ');
 var match=text.match(/Altyaz[ıi]\s*:\s*([^•\n]+)/i);
 if(match)fields.push(match[1]);
 var explicitBurn=[s.burnedInSubtitles,s.hardcodedSubtitles].flat(Infinity);
 var mode=String(s.subtitleMode||s.subtitleType||'').toLowerCase();
 var burned=explicitBurn.some(x=>tyLang(typeof x==='string'?x:x?.lang||x?.language)==='tr')||
  (/^(burned[-_ ]?in|hardcoded|hardsub)$/.test(mode)||s.burnedInSubtitles===true||s.hardcodedSubtitles===true)&&fields.some(x=>tyLang(x)==='tr');
 return {burned,declared:!!(burned||fields.some(x=>tyLang(x)==='tr'))};
}
function tyAnimeSameEdition(a,b){
 if(a.url===b.url&&tyHeaderKey(a)===tyHeaderKey(b))return true;
 var x=a.editionId??a.cutId,y=b.editionId??b.cutId;
 return x!=null&&y!=null&&String(x).trim()!==''&&String(x)===String(y);
}
function tyAnimeRelation(s,r){
 if(r.url===s.url&&tyHeaderKey(r)===tyHeaderKey(s))return 'SAME_SOURCE';
 var x=s.editionId??s.cutId,y=r.editionId??r.cutId;
 if(x==null||y==null||!String(x).trim()||!String(y).trim())return 'EDITION_NOT_VERIFIED';
 if(!tyAnimeSameEdition(r,s))return 'EDITION_MISMATCH';
 var groups=TY_GLOBAL.TY_VERIFIED_GROUPS||[];
 var matching=t=>groups.find(g=>g.s.url===t.url&&tyHeaderKey(g.s)===tyHeaderKey(t)&&!g.encrypted&&!g.variables);
 var donor=matching(r),base=matching(s);
 if(!donor)return 'DONOR_VIDEO_NOT_VERIFIED';
 if(!base)return 'TARGET_VIDEO_NOT_VERIFIED';
 if(!donor.video.some(v=>v.timeline?.length)||!base.video.some(v=>v.timeline?.length))return 'TIMELINE_NOT_VERIFIED';
 return donor.video.some(v=>base.video.some(w=>tyAligned(v.timeline,w.timeline)))?'ALIGNED_EDITION':'TIMELINE_MISMATCH';
}
function tyAnimeRelated(s,rows){
 return rows.filter(r=>['SAME_SOURCE','ALIGNED_EDITION'].includes(tyAnimeRelation(s,r)));
}
function tyAnimeExternalFor(s){
 var related=tyAnimeRelated(s,(TY_GLOBAL.TY_ANIME_ROWS||[]).concat([s])).filter(r=>tyIsAce(s)||!tyIsAce(r));
 return tyUnique(related.sort((a,b)=>Number(tyIsLaw(b))-Number(tyIsLaw(a))||tyProviderRank(a)-tyProviderRank(b)).flatMap(tyAnimeExternalReady),tySubtitleKey);
}
function tyAnimeLawReady(s){
 return tyAnimeRelated(s,(TY_GLOBAL.TY_ANIME_ROWS||[]).concat([s])).some(r=>tyIsLaw(r)&&tyAnimeExternalReady(r).length>0);
}
function tyAnimeSubtitleRank(p){
 var declared=tyAnimeSubtitleDeclaration(p.s);
 return (p.subtitles||0)>0||tyAnimeExternalFor(p.s).length>0?3:declared.burned?2:0;
}
// A wrong-language alternative is not a usable substitute. For all usable
// profiles, Ace comes last, irrespective of resolution or extra tracks.
function tyFallbackTier(p){return (tyLanguageRank(p.s,p.audioTracks||[])===0?2:0)+Number(tyIsAce(p.s))}
function tyCompareProfiles(a,b){
 var fallback=tyFallbackTier(a)-tyFallbackTier(b);if(fallback)return fallback;
 if(TY_GLOBAL.TY_ANIME===true){
   var ar=tyLanguageRank(a.s,a.audioTracks),br=tyLanguageRank(b.s,b.audioTracks);
   function original(r){return r>=5?3:r===3?2:r===2?1:0}
   function law(p){return tyAnimeLawReady(p.s)||tyIsLaw(p.s)&&(p.subtitles||0)>0}
   function verified(p){var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG);return !!original&&(p.audioTracks||[]).some(t=>!t.declaredOnly&&!t.metadataOnly&&[original,'original'].includes(tyLang(t.lang)||tyLang(t.name)))}
   // Preserve the intended original and an actual subtitle before ranking
   // equivalently useful sources. A provider label alone is not a subtitle.
   return original(br)-original(ar)||tyAnimeSubtitleRank(b)-tyAnimeSubtitleRank(a)||
    Number(law(b))-Number(law(a))||Number(verified(b))-Number(verified(a))||tyProviderRank(a.s)-tyProviderRank(b.s)||br-ar||
    tyPictureScore(b.video)-tyPictureScore(a.video)||(b.subtitles||0)-(a.subtitles||0)||tyCompare(a.s,b.s);
 }
 // Fallback resolutions are only eligible when no suitable high tier exists.
 var aHigh=tyHasHigh(a.video)&&tyLanguageRank(a.s,a.audioTracks)>=3;
 var bHigh=tyHasHigh(b.video)&&tyLanguageRank(b.s,b.audioTracks)>=3;
 return Number(bHigh)-Number(aHigh)||tyLanguageRank(b.s,b.audioTracks)-tyLanguageRank(a.s,a.audioTracks)||
  Number((a.audioTracks||[]).some(t=>t.metadataOnly))-Number((b.audioTracks||[]).some(t=>t.metadataOnly))||tyPictureScore(b.video)-tyPictureScore(a.video)||
  (b.subtitles||0)-(a.subtitles||0)||tyAudioScore(b.s,b.audioTracks)-tyAudioScore(a.s,a.audioTracks)||tyCompare(a.s,b.s);
}
async function tyFirstPlayable(items,fn){
 if(!items.length)return null;
 return Promise.any(items.map(async v=>{var result=await fn(v);if(!result)throw Error('not playable');return result})).catch(()=>null);
}
function tyTurkish(a){
 return [a.lang,a.language,a.name,a.label,a.srclang,a.langCode].some(x=>tyLang(x)==='tr');
}
function tyOutputAudio(a,source){
 var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||source?.originalLanguage||source?.original_language);
 var lang=tyLang(a.lang)||tyLang(a.name);
 if(lang==='original'&&original)lang=original;
 var name=lang==='tr'?(original==='tr'?'Orijinal':'Dublaj'):'Orijinal';
 return {url:a.url||undefined,inband:!a.url,lang:lang==='original'?'und':lang||a.lang,name,channels:a.channels,preferred:original?lang===original:a.preferred,...(a.declaredOnly?{declaredOnly:true}:{}),...(a.metadataOnly?{metadataOnly:true}:{})};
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
   var declared=[...new Set(tyAudioLanguages(g.s))];
   if(declared.length===1&&(declared[0]==='original'||declared[0]===original||declared[0]==='tr')){
    audio=[{lang:declared[0],preferred:true,declaredOnly:true}];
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
 if(TY_GLOBAL.TY_ANIME===true&&candidates.some(x=>x.subs.length)){
   // MPV and other clients can lose the selected subtitle when ABR switches
   // into a different group. Preserve a shared selectable group, not a union.
   var lawBearing=candidates.filter(x=>x.subs.some(t=>t._tySubtitleOwner?.endsWith('/law')||tyIsLaw(g.s)));
   if(lawBearing.length)candidates=lawBearing;
   var first=candidates[0].subs;
   var common=first.filter(a=>candidates.every(x=>x.subs.some(t=>t.url===a.url)));
   if(common.length&&(!lawBearing.length||tyIsLaw(g.s)||common.some(t=>t._tySubtitleOwner?.endsWith('/law'))))candidates=candidates.map(x=>({...x,subs:common}));
   else{
     var anchor=candidates.slice().sort((a,b)=>b.subs.length-a.subs.length||tyResolution(b.v)-tyResolution(a.v)||a.v.url.localeCompare(b.v.url))[0];
     var shared=anchor.subs;
     candidates=candidates.filter(x=>shared.every(a=>x.subs.some(t=>t.url===a.url))).map(x=>({...x,subs:shared}));
   }
 }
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
  sg:groupFor(subs.map(a=>({url:a.url,lang:'tr',name:a.name,preferred:a.preferred,...(TY_GLOBAL.TY_ANIME===true?{_tySubtitleOwner:a._tySubtitleOwner||g.s._provider}:{})})),subtitleGroups,keysS,'s'),
  captions:g.captions.filter(a=>a.group===v.cc&&tyTurkish(a))
 }));
 // A plain media playlist with no verified language metadata is not relabelled.
 if(!g.master&&!audioGroups.length)return null;
 return {native:true,nativeGroups:{audio:audioGroups,subtitles:subtitleGroups},videos,
  audio:tyUnique(audioGroups.flatMap(x=>x.tracks),x=>x.lang+'|'+x.name),
  subtitles:tyUnique(subtitleGroups.flatMap(x=>x.tracks),x=>x.url)};
}
function tyAttachedAudio(g){
 return tyUnique(g.video.filter(v=>v.group).flatMap(v=>g.audio.filter(a=>a.group===v.group)),a=>a.group+'|'+a.url+'|'+a.lang+'|'+a.name);
}
function tyPayloadMetadataOnly(p){
 return !!p&&(p.nativeGroups?p.nativeGroups.audio.flatMap(g=>g.tracks):p.audio||[]).some(a=>a.metadataOnly);
}
function tyNativeChoice(g){
 var p=tyNativeProfile(g),attached=tyAttachedAudio(g);
 // Only original native renditions qualify for this narrowly scoped fallback.
 // A supported playlist with explicit HEAD method rejection is not proof of
 // segment access. Never feed these tracks into the cross-source inventory.
 if(TY_GLOBAL.TY_AUDIO_STABILITY===true&&!TY_GLOBAL.TY_CHECKPOINT&&g.master&&g.metadataAudio?.length&&!g.encrypted&&!g.variables){
   var ready=g.video.filter(v=>['HEAD_OK','SIGNED_ACCESS_OK'].includes(TY_PLAYBACK_CHECKS.get(JSON.stringify([g.s._provider||'unknown','video',v.url,tyHeaderKey(g.s)]))?.status));
   var fallback=tyNativeProfile({...g,video:ready,audio:g.audio.concat(g.metadataAudio),subtitles:g.subtitles.filter(a=>!a._tySubtitleOwner||a._tySubtitleOwner===g.s._provider)});
   if(fallback&&tyPayloadMetadataOnly(fallback)&&(!p||tyCompareProfiles({s:g.s,video:fallback.videos,audioTracks:fallback.audio,subtitles:fallback.subtitles.length},{s:g.s,video:p.videos,audioTracks:p.audio,subtitles:p.subtitles.length})<0))p=fallback;
 }
 return {s:g.s,video:p?p.videos.length:tyQualityProfile(g.video).length,variants:p?p.videos:g.video,
  audio:p?p.audio.length:attached.length,subtitles:p?p.subtitles.length:g.subtitles.filter(tyTurkish).length,
  audioTracks:p?p.audio:attached,profile:p};
}
async function tySubmitProfile(payload,base){
 if(!payload)return null;
 payload=tyAnimeStablePayload(payload);
 var r=await fetch(TY_ORIGIN+'/v1/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)return null;
 var key=(await r.json()).key;
 if(!/^[a-f0-9]{48}$/.test(key))return null;
 return {url:TY_ORIGIN+'/v1/play/'+key+'.m3u8',audio:payload.audio.length,video:payload.videos.length,subtitles:payload.subtitles.length,base,variants:payload.videos,audioTracks:payload.audio,payload};
}
// Check whether the first segment of a signed HLS source permits normal media access.
// The network layer reads at most the first received chunk and never downloads video.
function tyFirstSegment(base,body){
 var lines=String(body).split(/\r?\n/);
 for(var i=0;i<lines.length;i++)if(/^#EXTINF:/i.test(lines[i].trim())){
  for(var j=i+1;j<lines.length;j++){
   var line=lines[j].trim();if(!line||line.startsWith('#'))continue;
   var url=tyAbs(base,line);return tyHttps(url)?url:'';
  }
 }
 return '';
}
// Metadata-only checks for previously unchecked unsigned media playlists.
// Explicit denials/missing segments are not playable candidates. Unsupported HEAD
// and network failures are distinct unknown states, not claimed playback success.
var TY_PLAYBACK_CHECKS=new Map(),TY_AUDIO_PENDING=new Map();
function tyPlaybackAudit(){
 var byProvider=new Map();
 for(var item of TY_PLAYBACK_CHECKS.values()){
  var key=item.provider+'|'+item.stage;
  var entry=byProvider.get(key)||{provider:item.provider,stage:item.stage,statuses:{}};
  entry.statuses[item.status]=(entry.statuses[item.status]||0)+1;
  if(item.attempts>1)entry.retries=(entry.retries||0)+item.attempts-1;byProvider.set(key,entry);
 }
 return Array.from(byProvider.values());
}
async function tyPlaybackReachable(base,body,headers,parent,source,stage='video'){
 if(TY_GLOBAL.TY_VERIFY_SEGMENTS!==true)return true;
 var segment=tyFirstSegment(base,body),provider=source?._provider||'unknown';
 var key=JSON.stringify([provider,stage,base,tyHeaderKey({headers})]);
 if(TY_PLAYBACK_CHECKS.has(key))return TY_PLAYBACK_CHECKS.get(key).job;
 var item={provider,stage,status:'PENDING'};TY_PLAYBACK_CHECKS.set(key,item);
 item.job=(async()=>{
   if(!segment){item.status='NO_SEGMENT';return false}
   var signed=/[?&](?:t|token|s|e|exp|expires|sig|signature|auth|policy)=/i.test(segment+' '+base+' '+(parent||''));
   // Keep the existing signed video preflight behavior; new checks only use HEAD.
   var oldSigned=signed&&stage==='video';
   // Only retry identical audio HEAD requests on transient errors.
   var retryable=stage==='audio'&&TY_GLOBAL.TY_HARD_DEADLINE===true;
   for(var attempt=0;attempt<(retryable?2:1);attempt++){
    item.attempts=attempt+1;
    var transient=false;
    try{
     var response=await fetch(segment,{method:oldSigned?'GET':'HEAD',headers:headers||{},...(oldSigned?{tyMediaProbe:true}:{tySegmentMetadata:true})});
     var code=Number(response?.status)||0;
     if(response?.ok){
      var mime=String(response.headers?.get?.('content-type')||'').toLowerCase();
      if(/^(?:text\/html|application\/(?:json|xhtml\+xml))(?:;|$)/.test(mime)){item.status='NOT_MEDIA';return false}
      item.status=oldSigned?'SIGNED_ACCESS_OK':'HEAD_OK';return true;
     }
     if([401,403,451].includes(code)){item.status='ACCESS_DENIED';return false}
     if([404,410].includes(code)){item.status='SEGMENT_MISSING';return false}
     if([405,501].includes(code)){
      var allowed=response.headers?.get?.('allow');
      if(stage==='audio'&&allowed&&!allowed.split(',').some(m=>m.trim().toUpperCase()==='GET')){item.status='METHOD_RESTRICTED';return false}
      item.status='HEAD_UNSUPPORTED';return stage!=='audio'&&!oldSigned
     }
     item.status=code===429?'THROTTLED':code>=500?'UPSTREAM_ERROR':'HTTP_UNVERIFIED';
     transient=[500,502,503,504].includes(code);
    }catch(e){
     item.status='NETWORK_UNVERIFIED';
     transient=/^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ABORT_ERR)$/.test(String(e?.code||''))||e?.name==='TimeoutError';
    }
    if(!retryable||attempt||!transient||Date.now()+350>=Number(TY_GLOBAL.TY_AUDIO_DEADLINE||0))break;
    item.status='PENDING';
    if(typeof setTimeout==='function')await new Promise(r=>setTimeout(r,60));
   }
   return stage!=='audio'&&!oldSigned;
 })();
 return item.job;
}

var TY_PROBES=new Map(),TY_PROBE_OK=new Map(),TY_PROBE_COMPLETE=new Set(),TY_ANIME_SUBS=new Map();
var TY_ANIME_EXTERNAL=new Map(),TY_ANIME_DIRECT=new Map(),TY_ANIME_SEGMENTS=new Map();
function tySubtitleKey(a){return a.url+'|'+tyHeaderKey(a)}
function tySubtitleFormat(a,mime){
 var type=String(mime||'').split(';')[0].trim().toLowerCase();
 if(/^(text\/html|application\/(json|xml|xhtml\+xml))$/.test(type)||/^(audio|video)\//.test(type)||/mpegurl/.test(type))return null;
 if(type==='text/vtt')return 'vtt';
 if(/^(application\/(x-subrip|srt)|text\/srt)$/.test(type))return 'srt';
 if(/^(application\/x-(ass|ssa)|text\/x-(ass|ssa))$/.test(type))return /ssa$/.test(type)?'ssa':'ass';
 var ext=/\.(vtt|srt|ass|ssa)(?:[?#]|$)/i.exec(a.url)?.[1]?.toLowerCase();
 var fmt=String(a.format||'').toLowerCase().replace(/^text\//,'');
 if(!ext&&['vtt','srt','ass','ssa'].includes(fmt))ext=fmt;
 return ext&&['','text/plain','application/octet-stream','binary/octet-stream'].includes(type)?ext:null;
}
function tySubtitleHls(a){return /\.m3u8(?:$|[?#])/i.test(a.url)||/^(hls|m3u8|application\/(?:vnd\.apple\.mpegurl|x-mpegurl))$/i.test(a.format||'')}
function tySubtitleProbeMime(mime){
 var type=String(mime||'').split(';')[0].trim().toLowerCase();
 return !type||/^(text\/(vtt|plain|srt|x-srt|x-ass|x-ssa|ass|ssa)|application\/(x-subrip|srt|x-ass|x-ssa|octet-stream)|binary\/octet-stream)$/.test(type);
}
function tySubtitleTextFormat(a,mime,text){
 if(!tySubtitleProbeMime(mime)||typeof text!=='string'||text.includes('\u0000'))return null;
 // The transport limits the prefix. Do not retain or log any subtitle text.
 var t=text.replace(/^\uFEFF/,'').trimStart();
 if(!t||/^<(?:!DOCTYPE|html|\?xml|script|body)\b/i.test(t)||/^#EXTM3U/.test(t))return null;
 var format=null;
 if(/^WEBVTT(?:[ \t]|\r?\n|$)/.test(t))format='vtt';
 else if(/(?:^|\n)\s*\d{1,3}:\d{2}:\d{2}[,.]\d{3}\s+-->\s+\d{1,3}:\d{2}:\d{2}[,.]\d{3}/.test(t))format='srt';
 else if(/^\[Script Info\]/i.test(t)&&/\[(?:V4\+? Styles|Events)\]/i.test(t))format=/\[V4 Styles\]/i.test(t)&&!/\[V4\+ Styles\]/i.test(t)?'ssa':'ass';
 if(!format)return null;
 var declared=tySubtitleFormat(a,mime);
 // A concrete MIME is evidence; extensions alone can be inaccurate.
 var concrete=String(mime||'').split(';')[0].trim().toLowerCase();
 if(!['','text/plain','application/octet-stream','binary/octet-stream'].includes(concrete)&&declared&&declared!==format)return null;
 return format;
}
function tySubtitleHTTP(r,method,headStatus){
 return {status:[401,403,451].includes(r.status)?'ACCESS_DENIED':'HTTP_'+r.status,method,...(headStatus?{headStatus}:{})};
}
async function tySubtitleHead(a,requireCues=false){
 // Never change provider headers or retry access denials. GET is a normal
 // subtitle request when HEAD is unsupported, not an access-control workaround.
 if(Object.keys(tyHeaders(a)).some(k=>!/^(referer|origin|user-agent|accept|accept-language)$/i.test(k)))return {status:'HEADERS_UNSUPPORTED'};
 var headStatus,probeMethod='HEAD';
 try{
   var r=await fetch(a.url,{method:'HEAD',headers:tyHeaders(a),tySubtitleProbe:true});
   headStatus=r.status;
   var type=r.headers?.get('content-type')||'',len=r.headers?.get('content-length');
   var format=tySubtitleFormat(a,type);
   if(!requireCues&&r.ok&&format&&(!len||Number(len)>0))return {status:'METADATA_OK',format,method:'HEAD'};
   if(!r.ok&&![405,501].includes(r.status))return tySubtitleHTTP(r,'HEAD');
   // If a 405 explicitly excludes GET, respect it. An undefined Allow is
   // common on servers that simply do not implement HEAD.
   var allow=r.headers?.get('allow');
   if(!r.ok&&allow&&!allow.split(',').some(m=>m.trim().toUpperCase()==='GET'))return tySubtitleHTTP(r,'HEAD');
   if(r.ok&&!tySubtitleProbeMime(type))return {status:'FORMAT_UNSUPPORTED',method:'HEAD'};
   // HEAD 405/501, ambiguous text metadata or zero length: inspect a short
   // prefix of the ordinary GET response, not the whole subtitle or video.
   probeMethod='GET';
   var get=await fetch(a.url,{method:'GET',headers:tyHeaders(a),tySubtitleProbe:true});
   if(!get.ok)return tySubtitleHTTP(get,'GET',headStatus);
   var mime=get.headers?.get('content-type')||'';
   if(![200,206].includes(get.status)||!tySubtitleProbeMime(mime))return {status:'FORMAT_UNSUPPORTED',method:'GET',headStatus};
   var body=await get.text(),detected=tySubtitleTextFormat(a,mime,body);
   var cue=false;
   if(requireCues&&detected){
     cue=detected==='ass'||detected==='ssa'?/^Dialogue\s*:\s*.+/mi.test(body):/(?:^|\n)\s*(?:\d{1,3}:)?\d{2}:\d{2}[,.]\d{3}\s+-->\s+(?:\d{1,3}:)?\d{2}:\d{2}[,.]\d{3}[^\r\n]*\r?\n[^\r\n]+/.test(body);
     if(!cue&&requireCues!=='segment')detected=null;
   }
   return detected?{status:'METADATA_OK',format:detected,method:'GET',headStatus,...(requireCues==='segment'?{hasCue:cue}:{})}:{status:'FORMAT_UNSUPPORTED',method:'GET',headStatus};
 }catch{return {status:'NETWORK_ERROR',method:probeMethod,...(headStatus!=null?{headStatus}:{})}}
}
function tyAnimeStartChecks(s,until){
 if(TY_GLOBAL.TY_ANIME!==true||!TY_GLOBAL.TY_VERIFY_CHILD)return;
 for(var a of tyUnique(tySubtitles(s),tySubtitleKey)){
   if(tySubtitleHls(a))continue;
   var key=tySubtitleKey(a);
   if(TY_ANIME_EXTERNAL.has(key)||TY_ANIME_EXTERNAL.size>=(tyIsLaw(s)?40:32))continue;
   let item={status:'PENDING'};TY_ANIME_EXTERNAL.set(key,item);
   item.job=tySubtitleHead(a,true).then(result=>Object.assign(item,result));
 }
 if(!tyHls(s)&&TY_ANIME_DIRECT.size<(tyIsLaw(s)?12:10)){
   tyStartDirectCheck(s,until);
 }
}
function tyAnimeExternalReady(s){
 return tyUnique(tySubtitles(s),tySubtitleKey).flatMap(a=>{
   var check=TY_ANIME_EXTERNAL.get(tySubtitleKey(a));
   return check?.status==='METADATA_OK'?[{...a,format:check.format}]:[];
 });
}
async function tyAnimeHlsSubtitleOK(url,body,headers){
 if(!tyTimeline(body)||/#EXT-X-DEFINE:/.test(body))return false;
 if(!TY_GLOBAL.TY_VERIFY_CHILD)return true;
 // A HEAD 200 may actually point at an HTML/error body. Inspect a few
 // ordinary, bounded text responses. Empty opening segments are valid;
 // require a real timed cue in at least one sampled segment.
 var segments=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>tyAbs(url,x)).filter(tyHttps);
 if(!segments.length)return false;
 var samples=tyUnique([segments[0],segments[Math.floor(segments.length/2)],segments[segments.length-1]],x=>x);
 var checks=await Promise.all(samples.map(async segment=>{
   var track={url:segment,headers,format:'vtt'},key=tySubtitleKey(track);
   if(!TY_ANIME_SEGMENTS.has(key)){
     if(TY_ANIME_SEGMENTS.size>=48)return null;
     let item={status:'PENDING'};TY_ANIME_SEGMENTS.set(key,item);
     item.job=tySubtitleHead(track,'segment').then(result=>Object.assign(item,result));
   }
   var check=TY_ANIME_SEGMENTS.get(key);await check.job;return check;
 }));
 return checks.every(c=>c?.status==='METADATA_OK'&&c.format==='vtt')&&checks.some(c=>c.hasCue===true);
}
async function tyAnimeSubtitleGrace(rows,until){
 if(TY_GLOBAL.TY_ANIME!==true||!TY_GLOBAL.TY_VERIFY_CHILD||TY_GLOBAL.TY_CHECKPOINT||typeof setTimeout!=='function'||!Number.isFinite(until))return;
 var jobs=tyUnique(rows.flatMap(tySubtitles),tySubtitleKey).map(a=>TY_ANIME_EXTERNAL.get(tySubtitleKey(a))).concat([...TY_ANIME_SEGMENTS.values()]).filter(a=>a?.status==='PENDING'&&a.job).map(a=>a.job);
 var lawPending=rows.filter(s=>tyIsLaw(s)&&tyHls(s)&&tyAnimeExternalReady(s).length>0).map(s=>s.url+'|'+tyHeaderKey(s)).filter(k=>!TY_PROBE_OK.has(k)&&TY_PROBES.has(k)).map(k=>TY_PROBES.get(k));
 jobs=jobs.concat(lawPending);
 if(!jobs.length)return;
 var ms=Math.min(650,until-Date.now()-350);
 if(ms<=0)return;
 var timer;
 try{await Promise.race([Promise.allSettled(jobs),new Promise(r=>{timer=setTimeout(r,ms)})])}finally{if(timer)clearTimeout(timer)}
}
function tyAnimeStablePayload(payload){
 if(!payload||TY_GLOBAL.TY_ANIME!==true||!payload.nativeGroups)return payload;
 var groups=payload.nativeGroups.subtitles,byId=new Map(groups.map(g=>[g.id,g]));
 if(!payload.videos.some(v=>byId.has(v.sg)))return payload;
 var tracks=v=>byId.get(v.sg)?.tracks||[];
 var videos=payload.videos;
 var lawVideos=videos.filter(v=>tracks(v).some(t=>t._tySubtitleOwner?.endsWith('/law')));
 if(lawVideos.length)videos=lawVideos;
 var common=tracks(videos[0]).filter(t=>videos.every(v=>tracks(v).some(a=>a.url===t.url)));
 if(!common.length||lawVideos.length&&!common.some(t=>t._tySubtitleOwner?.endsWith('/law'))){
   var anchor=videos.slice().sort((a,b)=>Number(tracks(b).some(t=>t._tySubtitleOwner?.endsWith('/law')))-Number(tracks(a).some(t=>t._tySubtitleOwner?.endsWith('/law')))||tracks(b).length-tracks(a).length||tyResolution(b)-tyResolution(a)||a.url.localeCompare(b.url))[0];
   common=tracks(anchor);videos=videos.filter(v=>common.every(t=>tracks(v).some(a=>a.url===t.url)));
 }
 // Stable group ID and stable list of options across offered qualities.
 var aIds=new Set(videos.map(v=>v.ag));
 var audio=payload.nativeGroups.audio.filter(g=>aIds.has(g.id));
 return {...payload,videos:videos.map(v=>({...v,sg:'s0'})),audio:tyUnique(audio.flatMap(g=>g.tracks),t=>t.lang+'|'+t.name),subtitles:common,nativeGroups:{audio,subtitles:[{id:'s0',tracks:common}]}};
}
function tyAnimeSubtitleView(g){
 if(TY_GLOBAL.TY_ANIME!==true||g.encrypted||g.variables)return g;
 var tracks=TY_ANIME_SUBS.get(g.s.url+'|'+tyHeaderKey(g.s))||[];
 if(!tracks.length)return g;
 var subtitles=g.subtitles.slice(),videos=g.video.map((v,i)=>{
   var extra=tracks.filter(a=>tyAligned(v.timeline,a.timeline));
   if(!extra.length)return v;
   var native=subtitles.filter(a=>a.group===v.sub&&tyTurkish(a));
   var group='ty-anime-sub-'+i;
   for(var a of tyUnique(native.concat(extra),a=>a.url))subtitles.push(Object.assign({},a,{group}));
   return Object.assign({},v,{sub:group});
 });
 return Object.assign({},g,{video:videos,subtitles:subtitles.filter(a=>videos.some(v=>v.sub===a.group))});
}
// Copy verified Law HLS text renditions only if the recipient and donor
// have the same explicit edition, request headers and matching timelines.
// Track URLs are unchanged, and no audio/video is downloaded or repackaged.
function tyAnimeLawHlsView(g,groups){
 if(TY_GLOBAL.TY_ANIME!==true||g.encrypted||g.variables||tyIsLaw(g.s))return g;
 var donors=groups.filter(d=>tyIsLaw(d.s)&&!d.encrypted&&!d.variables&&tyHeaderKey(d.s)===tyHeaderKey(g.s)&&tyAnimeSameEdition(d.s,g.s));
 if(!donors.length)return g;
 var subtitles=g.subtitles.slice(),videos=g.video.map((v,i)=>{
   var extra=donors.flatMap(d=>d.subtitles.filter(a=>tyTurkish(a)&&tyHttps(a.url)&&tyAligned(v.timeline,a.timeline)&&d.video.some(w=>w.sub===a.group&&tyAligned(v.timeline,w.timeline))).map(a=>({...a,_tySubtitleOwner:d.s._provider})));
   if(!extra.length)return v;
   var group='ty-law-sub-'+i;
   var native=subtitles.filter(a=>a.group===v.sub&&tyTurkish(a));
   for(var a of tyUnique(extra.concat(native),a=>a.url))subtitles.push({...a,group});
   return {...v,sub:group};
 });
 return {...g,video:videos,subtitles:subtitles.filter(a=>videos.some(v=>v.sub===a.group))};
}
function tyAnimeProbeSubtitles(s){
 if(TY_GLOBAL.TY_ANIME!==true)return;
 var key=s.url+'|'+tyHeaderKey(s),ready=[];
 if(TY_ANIME_SUBS.has(key))return;
 TY_ANIME_SUBS.set(key,ready);
 // Same-source rendition and same request headers only. Bounded subtitle
 // text inspection on method errors; no credential modification or denial retry.
 var candidates=tyUnique(tySubtitles(s),a=>a.url+'|'+tyHeaderKey(a)).filter(a=>
  (/\.m3u8(?:$|[?#])/i.test(a.url)||/^(hls|m3u8)$/i.test(a.format||''))&&
  tyHeaderKey(a)===tyHeaderKey(s)&&!Object.keys(tyHeaders(a)).some(k=>/cookie|authorization|token|key/i.test(k))).slice(0,6);
 for(let a of candidates)tyText(a.url,tyHeaders(a),true).then(async body=>{
   var timeline=tyTimeline(body);
   if(timeline&&await tyAnimeHlsSubtitleOK(a.url,body,tyHeaders(a)))ready.push(Object.assign({},a,{timeline}));
 }).catch(()=>{});
}
function tyAudioAudit(allLanguages=false){
 var providers=new Map();
 for(var checks of TY_AUDIO_PENDING.values())for(var item of checks){
  if(!allLanguages&&item.lang!=='tr')continue;
  var key=allLanguages?item.provider+'|'+item.lang:item.provider;
  var rec=providers.get(key)||{provider:item.provider,...(allLanguages?{language:item.lang||'und'}:{}),declared:0,verified:0,pending:0,metadataOnly:0,rejected:0};
  rec.declared++;rec[item.pending?'pending':item.verified?'verified':item.metadataOnly?'metadataOnly':'rejected']++;providers.set(key,rec);
 }
 return Array.from(providers.values()).sort((a,b)=>a.provider.localeCompare(b.provider)||String(a.language||'').localeCompare(String(b.language||'')));
}
async function tyAudioGrace(rows,until){
 if(!TY_GLOBAL.TY_HARD_DEADLINE||!TY_GLOBAL.TY_VERIFY_CHILD||TY_GLOBAL.TY_CHECKPOINT||typeof setTimeout!=='function')return;
 var deadline=Math.min(Date.now()+1150,until-550);
 if(deadline<=Date.now())return;
 var candidates=rows.filter(tyHls),keys=new Set(candidates.map(s=>s.url+'|'+tyHeaderKey(s)));
 var jobs=new Set();
 for(var [k,checks] of TY_AUDIO_PENDING)if(keys.has(k))for(var check of checks)if(check.lang==='tr'&&check.pending)jobs.add(check.job);
 for(var s of candidates){
   var k=s.url+'|'+tyHeaderKey(s),pending=TY_AUDIO_PENDING.get(k)||[];
   if((tyAudioLanguages(s).includes('tr')||pending.some(a=>a.lang==='tr'))&&TY_PROBES.has(k)&&!TY_PROBE_COMPLETE.has(k))jobs.add(TY_PROBES.get(k));
 }
 if(!jobs.size)return;
 var started=Date.now(),timer;
 try{await Promise.race([Promise.allSettled([...jobs]),new Promise(r=>{timer=setTimeout(r,Math.max(1,deadline-Date.now()))})])}finally{if(timer)clearTimeout(timer)}
 TY_GLOBAL.TY_AUDIO_GRACE_MS=(TY_GLOBAL.TY_AUDIO_GRACE_MS||0)+Date.now()-started;
}
async function tyProbeHls(s){
 var key=s.url+'|'+tyHeaderKey(s);
 if(TY_PROBES.has(key))return TY_PROBES.get(key);
 tyAnimeStartChecks(s);tyAnimeProbeSubtitles(s);
 var task=(async()=>{
  var response=await fetch(s.url,{headers:tyHeaders(s),tyPlaylist:true});
  if(!response.ok)return null;
  var body=(await response.text()).trim();
  if(!body.startsWith('#EXTM3U'))return null;
  var parsed=tyMaster(response.url||s.url,body),timeline=tyTimeline(body),master=parsed.video.length>0;
  if(!parsed.video.length){
   if(!/#EXTINF:[0-9.]+/.test(body)||!body.split(/\r?\n/).some(x=>x.trim()&&!x.trim().startsWith('#')))return null;
   if(!await tyPlaybackReachable(response.url||s.url,body,tyHeaders(s),s.url,s))return null;
   parsed.video=[{url:s.url,bw:0,res:tyHeightRes(s),timeline}];
  }else if(TY_GLOBAL.TY_VERIFY_CHILD){
   // Inspect child playlist text and bounded access metadata; do not download media bodies.
   var choices=parsed.video.filter(v=>{
    var codec=v.codecs||'';
    return tyHttps(v.url)&&(!codec||/avc|hev|hvc|vp9|vp09|av01|mp4v/i.test(codec))&&(!codec||v.group||/mp4a|ac-3|ec-3|opus|flac|alac|mp3/i.test(codec));
   }).sort((a,b)=>(+b.bw||0)-(+a.bw||0));
   var incremental=TY_GLOBAL.TY_HARD_DEADLINE===true;
   var validAudio=new Set(),metadataAudio=new Set(),checks=new Map(),readyVideos=new Set(),readySubs=new Set(),allAudio=parsed.audio.slice(),allSubs=parsed.subtitles.slice();
   function publishVerified(){
    if(!incremental||!readyVideos.size)return;
    var vv=choices.filter(v=>readyVideos.has(v)),groups=new Set(vv.map(v=>v.sub));
    TY_PROBE_OK.set(key,{s,video:vv,audio:allAudio.filter(a=>validAudio.has(a)),metadataAudio:allAudio.filter(a=>metadataAudio.has(a)),audioLayout:allAudio.map(a=>({group:a.group,external:!!a.url})),subtitles:allSubs.filter(a=>readySubs.has(a)&&groups.has(a.group)),captions:parsed.captions,master,variables:/#EXT-X-DEFINE:/.test(body),encrypted:/#EXT-X-(?:SESSION-KEY|KEY)/.test(body)});
   }
   function firstValid(jobs){
    if(!jobs.length)return Promise.resolve(false);
    return new Promise(resolve=>{var n=jobs.length;for(var job of jobs)Promise.resolve(job).then(ok=>{if(ok)resolve(true);else if(--n===0)resolve(false)},()=>{if(--n===0)resolve(false)})});
   }
   async function verifyAudio(a){
    if(!a.url){validAudio.add(a);publishVerified();return 'verified'}
    if(!checks.has(a.url))checks.set(a.url,tyText(a.url,tyHeaders(s),true).then(async b=>{
     if(!b.startsWith('#EXTM3U')||!/#EXTINF:[0-9.]+/.test(b))return null;
     var timeline=tyTimeline(b);
     if(await tyPlaybackReachable(a.url,b,tyHeaders(s),s.url,s,'audio'))return {timeline,verified:true};
     var status=TY_PLAYBACK_CHECKS.get(JSON.stringify([s._provider||'unknown','audio',a.url,tyHeaderKey(s)]))?.status;
     // Do not change method or retry a 405/501. Preserve only the manifest
     // declaration, not verified access, and never treat denial/429 as unknown.
     if(TY_GLOBAL.TY_AUDIO_STABILITY===true&&status==='HEAD_UNSUPPORTED'&&timeline&&tyFirstSegment(a.url,b)&&!/#EXT-X-(?:SESSION-KEY|KEY|DEFINE)/.test(b))return {timeline,metadataOnly:true};
     return null;
    }).catch(()=>null));
    var evidence=await checks.get(a.url);
    if(!evidence)return false;
    a.timeline=evidence.timeline;
    if(evidence.verified){validAudio.add(a);publishVerified();return 'verified'}
    a.metadataOnly=true;metadataAudio.add(a);publishVerified();return 'metadataOnly';
   }
   var groupChecks=new Map(),audioPending=[];TY_AUDIO_PENDING.set(key,audioPending);
   function verifyGroup(group){
    if(!group)return Promise.resolve(true);
    if(groupChecks.has(group))return groupChecks.get(group);
    var audio=parsed.audio.filter(a=>a.group===group);
    var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language);
    var candidates=audio.slice().sort((a,b)=>{
      function score(x){var l=tyLang(x.lang)||tyLang(x.name);return (l==='tr'?200:l==='original'||l===original?100:0)+Number(x.preferred)*10+(parseInt(x.channels,10)||0)}
      return score(b)-score(a);
    }).slice(0,16);
    // Start every relevant track check in parallel with the picture.
    var jobs=candidates.map(a=>{var item={provider:s._provider||'unknown',lang:tyLang(a.lang)||tyLang(a.name),pending:true,verified:false};item.job=verifyAudio(a).then(status=>{item.verified=status==='verified';item.metadataOnly=status==='metadataOnly';return !!status}).finally(()=>{item.pending=false});audioPending.push(item);return item.job});var check=incremental?firstValid(jobs):Promise.all(jobs).then(valid=>valid.some(Boolean));
    groupChecks.set(group,check);return check;
   }
   async function verifyVideo(v){
    // Initiate picture access independently of the audio group. A slow
    // audio playlist cannot postpone its HEAD/segment proof until the deadline.
    var picture=tyText(v.url,tyHeaders(s),true).then(async child=>{
     if(!child.startsWith('#EXTM3U')||!/#EXTINF:[0-9.]+/.test(child)||!child.split(/\r?\n/).some(x=>x.trim()&&!x.trim().startsWith('#'))||!await tyPlaybackReachable(v.url,child,tyHeaders(s),s.url,s))return false;
     v.timeline=tyTimeline(child);return true;
    });
    var [ready,hasAudio]=await Promise.all([picture,verifyGroup(v.group)]);
    if(!ready||!hasAudio)return null;
    readyVideos.add(v);publishVerified();return v;
   }
   async function checkVideos(list){return (await Promise.all(list.slice(0,16).map(v=>verifyVideo(v).catch(()=>null)))).filter(Boolean)}
   var subChecks=parsed.subtitles.filter(a=>tyTurkish(a)&&tyHttps(a.url)).slice(0,20);
   var checkedSubs=Promise.all(subChecks.map(async a=>{
    try{var text=await tyText(a.url,tyHeaders(s),true);if(!text.startsWith('#EXTM3U')||!/#EXTINF:[0-9.]+/.test(text)||TY_GLOBAL.TY_ANIME===true&&!await tyAnimeHlsSubtitleOK(a.url,text,tyHeaders(s)))return null;a.timeline=tyTimeline(text);readySubs.add(a);publishVerified();return a}catch{return null}
   }));
   var preferred=tyQualityProfile(choices);
   var playable=await checkVideos(preferred);
   if(!playable.length&&preferred.length<choices.length)playable=await checkVideos(choices.filter(v=>!preferred.includes(v)));
   if(!playable.length)return null;
   // Retain the lane while audio is pending; checkpoints can use partial verified pictures.
   if(incremental)await Promise.allSettled(audioPending.map(a=>a.job));
   parsed.video=playable;
   parsed.metadataAudio=allAudio.filter(a=>metadataAudio.has(a));
   parsed.audioLayout=allAudio.map(a=>({group:a.group,external:!!a.url}));
   parsed.audio=parsed.audio.filter(a=>validAudio.has(a));
   var subIds=new Set(playable.map(v=>v.sub));
   parsed.subtitles=(await checkedSubs).filter(a=>a&&subIds.has(a.group));
  }
  return {s,video:parsed.video,audio:parsed.audio,metadataAudio:parsed.metadataAudio,audioLayout:parsed.audioLayout,subtitles:parsed.subtitles,captions:parsed.captions,master,variables:/#EXT-X-DEFINE:/.test(body),encrypted:/#EXT-X-(?:SESSION-KEY|KEY)/.test(body)};
 })().catch(()=>null);
 TY_PROBES.set(key,task);task.then(result=>{TY_PROBE_COMPLETE.add(key);if(result)TY_PROBE_OK.set(key,result)});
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
    var declared=[...new Set(tyAudioLanguages(g.s))];
    if(declared.length!==1||!['original',original,'tr'].includes(declared[0]))continue;
    native=[{lang:declared[0],preferred:true,declaredOnly:true}];
   }
   if(v.group&&!native.length)continue;
   pool.push({g,v,native,hdr,timeline,original});
  }
 }
 var best=null;
 for(var ref of pool){
  var members=pool.filter(x=>x.hdr===ref.hdr&&x.original===ref.original&&tySameCut(x.g.s,ref.g.s)&&(TY_GLOBAL.TY_ANIME!==true||tyAnimeSameEdition(x.g.s,ref.g.s)&&!tyAnimeSubtitleDeclaration(ref.g.s).burned&&!tyAnimeSubtitleDeclaration(x.g.s).burned)&&tyAligned(x.timeline,ref.timeline));
  if(members.length<2||new Set(members.map(x=>x.g.s.url)).size<2)continue;
  var external=tyUnique(members.flatMap(x=>x.native).filter(a=>tyHttps(a.url)&&tyAligned(a.timeline||timelines.get(a.url+'|'+ref.hdr),ref.timeline)),a=>a.url);
  function canonical(a){var l=tyLang(a.lang)||tyLang(a.name);return l==='original'?ref.original:l}
  var sharedSubs=tyUnique(groups.filter(g=>!g.encrypted&&!g.variables&&tyHeaderKey(g.s)===ref.hdr&&tySameCut(g.s,ref.g.s)&&(TY_GLOBAL.TY_ANIME!==true||tyAnimeSameEdition(g.s,ref.g.s))).flatMap(g=>g.subtitles.filter(a=>TY_GLOBAL.TY_ANIME!==true||g.s.url===ref.g.s.url||g.video.some(v=>v.sub===a.group&&tyAligned(v.timeline,ref.timeline))&&tyAligned(a.timeline,ref.timeline)).map(a=>TY_GLOBAL.TY_ANIME===true?{...a,_tySubtitleOwner:a._tySubtitleOwner||g.s._provider}:a)).filter(a=>{
   var t=a.timeline||timelines.get(a.url+'|'+ref.hdr);
   return tyTurkish(a)&&tyHttps(a.url)&&t&&Math.abs(t.at(-1)-ref.timeline.at(-1))<=0.25;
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
  if(options.length<2)continue;
  if(!options.some(x=>x.audio.some(a=>a.inband))){
   // The anime-specific all-separable path must have positive edition
   // identity evidence for every contributing picture, not merely length.
   var edition=ref.g.s.editionId??ref.g.s.cutId;
   if(TY_GLOBAL.TY_ANIME!==true||edition==null||!members.every(x=>String(x.g.s.editionId??x.g.s.cutId)===String(edition)))continue;
  }
  var audioGroups=[],subtitleGroups=[],ak=new Map(),sk=new Map();
  function add(tracks,groups,keys,prefix){
   if(!tracks.length)return undefined;
   var key=JSON.stringify(tracks);
   if(!keys.has(key)){var id=prefix+groups.length;keys.set(key,id);groups.push({id,tracks})}
   return keys.get(key);
  }
  var videos=options.map(({x,audio,subs})=>({url:x.v.url,bw:x.v.bw,res:x.v.res,range:x.v.range,fps:x.v.fps,
   // The original CODECS attribute can be wrong after external audio changes.
   ag:add(audio,audioGroups,ak,'a'),sg:add(subs.map(a=>({url:a.url,lang:'tr',name:a.name,...(TY_GLOBAL.TY_ANIME===true?{_tySubtitleOwner:a._tySubtitleOwner||x.g.s._provider}:{})})),subtitleGroups,sk,'s'),
   cc:x.v.cc,captions:x.g.captions.filter(a=>a.group===x.v.cc&&tyTurkish(a))}));
  var payload={native:true,nativeGroups:{audio:audioGroups,subtitles:subtitleGroups},videos,
   audio:tyUnique(audioGroups.flatMap(x=>x.tracks),a=>a.lang+'|'+a.name),
   subtitles:tyUnique(subtitleGroups.flatMap(x=>x.tracks),a=>a.url)};
  var candidate={payload,base:ref.g.s};
  if(!best||tyCompareProfiles({s:candidate.base,video:payload.videos,audioTracks:payload.audio,subtitles:payload.subtitles.length},{s:best.base,video:best.payload.videos,audioTracks:best.payload.audio,subtitles:best.payload.subtitles.length})<0)best=candidate;
 }
 return best;
}
// A verified, separable anchor audio group can also serve a different
// rendition whose native audio is unsuitable. It is NOT safe to assume a
// muxed or unlabelled media playlist contains video only.
function tyAnimeExtendProfile(groups,timelines){
 TY_GLOBAL.TY_ANIME_EXTENSION_AUDIT=[];
 if(TY_GLOBAL.TY_ANIME!==true&&TY_GLOBAL.TY_AUDIO_STABILITY!==true)return null;
 var best=null,audit=TY_GLOBAL.TY_ANIME_EXTENSION_AUDIT;
 var sorted=groups.slice().sort((a,b)=>tyProviderRank(a.s)-tyProviderRank(b.s)||a.s.url.localeCompare(b.s.url));
 var time=(track,g)=>track.timeline||timelines.get(track.url+'|'+tyHeaderKey(g.s));
 var key=a=>JSON.stringify([a.url,a.lang,a.inband===true]);
 function report(anchor,donor,v,status){
   if(audit.length<36)audit.push({anchor:anchor.s._provider||null,donor:donor.s._provider||null,quality:tyResolution(v)||null,status});
 }
 for(var anchor of sorted){
   if(anchor.encrypted||anchor.variables||tyAnimeSubtitleDeclaration(anchor.s).burned)continue;
   var native=tyNativeProfile(anchor);
   if(!native||!native.nativeGroups.audio.length||!native.videos.length)continue;
   native=tyAnimeStablePayload(native);
   var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||anchor.s.originalLanguage||anchor.s.original_language);
   if(!original)continue;
   var first=native.nativeGroups.audio.find(a=>a.id===native.videos[0].ag);
   if(!first||!first.tracks.length||first.tracks.some(a=>!tyHttps(a.url)||a.inband||a.declaredOnly)||!first.tracks.some(a=>a.lang===original))continue;
    if(TY_GLOBAL.TY_ANIME!==true&&!first.tracks.some(a=>a.lang==='tr'))continue;
   var keys=first.tracks.map(key).sort().join('|');
   if(!native.videos.every(v=>native.nativeGroups.audio.find(g=>g.id===v.ag)?.tracks.map(key).sort().join('|')===keys))continue;
   var baseVideos=native.videos.map(v=>anchor.video.find(w=>w.url===v.url)).filter(Boolean);
   if(baseVideos.length!==native.videos.length||native.videos.some(v=>v.captions?.length))continue;
   var ref=time(baseVideos[0],anchor);
   if(!ref||!baseVideos.every(v=>tyAligned(time(v,anchor),ref)))continue;
   if(!first.tracks.every(a=>anchor.audio.some(x=>x.url===a.url&&tyAligned(time(x,anchor),ref))))continue;
    if(TY_GLOBAL.TY_ANIME!==true&&TY_GLOBAL.TY_VERIFY_SEGMENTS===true&&!baseVideos.every(v=>['HEAD_OK','SIGNED_ACCESS_OK'].includes(TY_PLAYBACK_CHECKS.get(JSON.stringify([anchor.s._provider||'unknown','video',v.url,tyHeaderKey(anchor.s)]))?.status)))continue;
   var subs=native.subtitles||[];
   if(subs.some(a=>!anchor.subtitles.some(x=>x.url===a.url&&tyAligned(time(x,anchor),ref))))continue;
   // Preserve every anchor quality and every selected language/subtitle.
   var seen=new Set(native.videos.map(tyResolution)),extra=[];
   for(var donor of sorted){
     if(donor.s.url===anchor.s.url&&tyHeaderKey(donor.s)===tyHeaderKey(anchor.s))continue;
     for(var v of tyQualityProfile(donor.video)){
       var q=tyResolution(v);
       if(![720,1080,2160].includes(q)||seen.has(q))continue;
       var reason=donor.encrypted||donor.variables?'PLAYLIST_NOT_MIXABLE':
         tyHeaderKey(donor.s)!==tyHeaderKey(anchor.s)?'HEADER_SET_MISMATCH':
         !tyAnimeSameEdition(anchor.s,donor.s)?'EDITION_NOT_VERIFIED':
         !tyAligned(ref,time(v,donor))?'TIMELINE_NOT_ALIGNED':
         tyAnimeSubtitleDeclaration(donor.s).burned?'BURNED_SUBTITLE_CONFLICT':null;
       if(!reason&&TY_GLOBAL.TY_VERIFY_SEGMENTS===true){
         var playbackKey=JSON.stringify([donor.s._provider||'unknown','video',v.url,tyHeaderKey(donor.s)]);
         if(!['HEAD_OK','SIGNED_ACCESS_OK'].includes(TY_PLAYBACK_CHECKS.get(playbackKey)?.status))reason='DONOR_ACCESS_UNVERIFIED';
       }
       var declaredAudio=donor.audio.filter(a=>v.group&&a.group===v.group);
       // A child declared with external-only audio is safely separable;
       // an unknown/in-band audio layout is never treated as video-only.
       var layout=donor.audioLayout?.filter(a=>a.group===v.group);
        if(!reason&&(!donor.master||!v.group||!declaredAudio.length||declaredAudio.some(a=>!tyHttps(a.url))||layout?.some(a=>!a.external)))reason='DONOR_AUDIO_LAYOUT_NOT_SEPARABLE';
       if(reason){report(anchor,donor,v,reason);continue}
       extra.push({g:donor,v,q});report(anchor,donor,v,'COMPATIBLE');
     }
   }
   extra.sort((a,b)=>tyProviderRank(a.g.s)-tyProviderRank(b.g.s)||(+b.v.bw||0)-(+a.v.bw||0)||a.v.url.localeCompare(b.v.url));
   extra=extra.filter(x=>{if(seen.has(x.q))return false;seen.add(x.q);return true});
   if(!extra.length)continue;
   // One stable, identical group for every quality, not unrelated audio
   // URLs with the same language label. Keep the original anchor tracks.
   var audio=first.tracks.map(a=>({...a})),subtitles=subs.map(a=>({...a}));
   var videos=native.videos.concat(extra.map(({v})=>({url:v.url,bw:v.bw,res:v.res,range:v.range,fps:v.fps}))).map(v=>({
     ...v,ag:'a0',sg:subtitles.length?'s0':undefined,codecs:undefined
   }));
   var payload={native:true,nativeGroups:{audio:[{id:'a0',tracks:audio}],subtitles:subtitles.length?[{id:'s0',tracks:subtitles}]:[]},videos,audio,subtitles};
   var candidate={payload,base:anchor.s};
   if(!best||tyCompareProfiles({s:candidate.base,video:payload.videos,audioTracks:audio,subtitles:subtitles.length},{s:best.base,video:best.payload.videos,audioTracks:best.payload.audio,subtitles:best.payload.subtitles.length})<0)best=candidate;
 }
 return best;
}
async function tyMix(candidates,until){
 if(Date.now()>=until||!tyHttps(TY_ORIGIN))return null;
 // All returned HLS URLs are considered, including multiple qualities of one provider.
 // A header partition may be safely combined by the same player request headers.
 var choices=tyUnique(candidates.filter(s=>tyHls(s)&&tyHttps(s.url)&&!Object.keys(tyHeaders(s)).some(k=>/cookie|authorization|token|key/i.test(k))),s=>s.url+'|'+tyHeaderKey(s));
 var probeUntil=TY_GLOBAL.TY_HARD_DEADLINE?until-650:until;
 var readyOnly=TY_GLOBAL.TY_CHECKPOINT||TY_GLOBAL.TY_READY_ONLY&&choices.some(s=>TY_PROBE_OK.has(s.url+'|'+tyHeaderKey(s)));
 // The parallel probe pump has already collected verified picture/audio groups.
 // Do not spend the last delivery window waiting on unrelated slow variants.
 var groups=readyOnly?[]:await tyPool(choices.sort(tyCompare),24,probeUntil,tyProbeHls);
 var verified=choices.map(s=>TY_PROBE_OK.get(s.url+'|'+tyHeaderKey(s))).filter(Boolean);
 groups=tyUnique(TY_GLOBAL.TY_HARD_DEADLINE?verified.concat(groups):groups.concat(verified),g=>g.s.url+'|'+tyHeaderKey(g.s));
 if(TY_GLOBAL.TY_CHECKPOINT)groups=groups.map(g=>({...g,video:g.video.filter(v=>!v.group||g.audio.some(a=>a.group===v.group))})).filter(g=>g.video.length);
 groups=groups.map(tyAnimeSubtitleView);
 if(TY_GLOBAL.TY_ANIME===true)groups=groups.map(g=>tyAnimeLawHlsView(g,groups));
 TY_GLOBAL.TY_VERIFIED_GROUPS=groups;
 TY_GLOBAL.TY_NATIVE_COUNTS=groups.map(tyNativeChoice);
 TY_GLOBAL.TY_VALID_HLS=groups.filter((g,i)=>g.video.length&&(!g.metadataAudio?.length||TY_GLOBAL.TY_NATIVE_COUNTS[i].profile||g.video.some(v=>!v.group||g.audio.some(a=>a.group===v.group)))).map(g=>g.s);
 TY_GLOBAL.TY_HLS_PROBED=groups.length;
 TY_GLOBAL.TY_INVENTORY=groups.map(g=>({provider:g.s._provider,qualities:[...new Set(g.video.map(tyResolution).filter(Boolean))],timelineVerifiedQualities:[...new Set(g.video.filter(v=>Array.isArray(v.timeline)&&v.timeline.length).map(tyResolution).filter(Boolean))],accessVerifiedQualities:[...new Set(g.video.filter(v=>TY_GLOBAL.TY_VERIFY_SEGMENTS!==true||['HEAD_OK','SIGNED_ACCESS_OK'].includes(TY_PLAYBACK_CHECKS.get(JSON.stringify([g.s._provider||'unknown','video',v.url,tyHeaderKey(g.s)]))?.status)).map(tyResolution).filter(Boolean))],audio:[...new Set(tyAttachedAudio(g).map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))],metadataOnlyAudio:[...new Set((g.metadataAudio||[]).map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))],declaredAudio:tyAudioLanguages(g.s),turkishSubtitles:g.subtitles.filter(tyTurkish).length,embeddedAudio:g.audio.some(a=>!a.url)||g.video.some(v=>!v.group),encrypted:!!g.encrypted,playlistVariables:!!g.variables}));
 // Keep the full verified inventory for diagnostics, but do not borrow any
 // Ace renditions if a non-Ace source already has a usable native profile.
 var alternatives=TY_GLOBAL.TY_NATIVE_COUNTS.filter(x=>x.video&&TY_GLOBAL.TY_VALID_HLS.includes(x.s)&&tyFallbackTier(x)===0);
 if(alternatives.length)groups=groups.filter(g=>!tyIsAce(g.s));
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
   var key=tyHeaderKey(g.s)+'|'+Boolean(v.group)+(v.group?'':'|'+muxedGroup)+(TY_GLOBAL.TY_ANIME===true&&tyAnimeSubtitleDeclaration(g.s).burned?'|burned|'+g.s.url:'');
   if(!partitions.has(key))partitions.set(key,[]);
   partitions.get(key).push({g,v,as,ss});
  }
 }
 var options=[];
 var allParts=Array.from(partitions.values());
 var tracks=tyUnique(allParts.flatMap(part=>part.flatMap(x=>[x.v,...x.as,...x.ss].map(track=>({track,headers:tyHeaders(x.g.s),key:track.url+'|'+tyHeaderKey(x.g.s)})))).concat(groups.filter(g=>!g.encrypted&&!g.variables).flatMap(g=>[...g.video,...g.audio,...g.subtitles].filter(x=>tyHttps(x.url)).map(track=>({track,headers:tyHeaders(g.s),key:track.url+'|'+tyHeaderKey(g.s)})))),x=>x.key);
 var trackChecks=await tyPool(readyOnly?tracks.filter(x=>x.track.timeline):tracks,16,until,async x=>{
   var timeline=x.track.timeline||tyTimeline(await tyText(x.track.url,x.headers,true));
   return {key:x.key,timeline};
 });
 var timelines=new Map(trackChecks.map(x=>[x.key,x.timeline]));
 for(var part of allParts){
  var base=part[0],headers=tyHeaders(base.g.s);
  part=part.filter(x=>tySameCut(x.g.s,base.g.s)&&(TY_GLOBAL.TY_ANIME!==true||tyAnimeSameEdition(x.g.s,base.g.s)));
  var videos=tyUnique(part.map(x=>x.v),x=>x.url);
  var audio=tyUnique(part.flatMap(x=>x.as),x=>x.url);
  var subtitles=tyUnique(part.flatMap(x=>x.ss).concat(groups.filter(g=>tyHeaderKey(g.s)===tyHeaderKey(base.g.s)&&tySameCut(g.s,base.g.s)&&(TY_GLOBAL.TY_ANIME!==true||tyAnimeSameEdition(g.s,base.g.s))).flatMap(g=>g.subtitles.filter(x=>tyHttps(x.url)&&(TY_GLOBAL.TY_ANIME!==true||g.s.url===base.g.s.url||g.video.some(v=>v.sub===x.group&&tyAligned(v.timeline,base.v.timeline))&&tyAligned(x.timeline,base.v.timeline))))),x=>x.url);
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
   var ss=subtitles.filter(a=>tyTurkish(a)&&all.includes(a)&&Math.abs(reference.timeline.at(-1)-a.timeline.at(-1))<=0.25);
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
 var payload=best?{videos:best.vv.map(v=>({url:v.url,bw:v.bw,res:v.res,range:v.range,fps:v.fps,cc:v.cc,captions:v.captions})),
  audio:best.aa.map(a=>tyOutputAudio(a,best.chosen.g.s)),
  subtitles:best.ss.map(a=>({url:a.url,name:a.name,lang:'tr',preferred:a.preferred}))}:null;
 var base=best?.chosen.g.s;
 var hybrid=tyHybridProfile(groups,timelines);
 var extension=tyAnimeExtendProfile(groups,timelines);
 if(extension&&(!hybrid||tyCompareProfiles({s:extension.base,video:extension.payload.videos,audioTracks:extension.payload.audio,subtitles:extension.payload.subtitles.length},{s:hybrid.base,video:hybrid.payload.videos,audioTracks:hybrid.payload.audio,subtitles:hybrid.payload.subtitles.length})<=0))hybrid=extension;
 if(hybrid&&(!payload||tyCompareProfiles({s:hybrid.base,video:hybrid.payload.videos,audioTracks:hybrid.payload.audio,subtitles:hybrid.payload.subtitles.length},{s:base,video:payload.videos,audioTracks:payload.audio,subtitles:payload.subtitles.length})<(hybrid===extension?1:0))){
  payload=hybrid.payload;base=hybrid.base;
 }
 return tySubmitProfile(payload,base);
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
function tyStartDirectCheck(s,until){
 var key=tySubtitleKey(s),previous=TY_ANIME_DIRECT.get(key);
 if(previous)return previous;
 var deadline=Math.min(Number(TY_GLOBAL.TY_DIRECT_DEADLINE)||Infinity,Number(until)||Infinity);
 var item={provider:s._provider||null,status:'PENDING',attempts:0};
 TY_ANIME_DIRECT.set(key,item);
 var begun=Date.now();
 item.job=(async()=>{
  for(var attempt=0;attempt<2;attempt++){
   if(Date.now()>=deadline){item.status='DEADLINE';break}
   item.attempts++;var transient=false;delete item.httpStatus;delete item.failureReason;
   try{
    // Direct video metadata has its own bounded transport budget, not the
    // subtitle-probe deadline. No GET fallback or changed request headers.
    var r=await fetch(s.url,{method:'HEAD',headers:tyHeaders(s),tyDirectMetadata:true});
    if(r.status)item.httpStatus=r.status;
    if(r.ok){
     var type=(r.headers.get('content-type')||'').toLowerCase(),length=r.headers.get('content-length');
     var good=(type.startsWith('video/')||type.startsWith('application/octet-stream')&&/\.(mp4|mkv|webm|mov|m4v)(?:[?#]|$)/i.test(s.url))&&(!length||Number(length)>0);
     item.status=good?'METADATA_OK':'FORMAT_UNSUPPORTED';break;
    }
    var code=r.status;
    item.status=[401,403,451].includes(code)?'ACCESS_DENIED':[404,410].includes(code)?'NOT_FOUND':code===429?'THROTTLED':[405,501].includes(code)?'HEAD_UNSUPPORTED':code>=500?'UPSTREAM_ERROR':'HTTP_UNVERIFIED';
    transient=[500,502,503,504].includes(code)&&!r.headers?.get?.('retry-after');
   }catch(e){
    var code=String(e?.code||'');
    var timed=e?.name==='TimeoutError'||e?.cause?.name==='TimeoutError'||code==='ETIMEDOUT';
    transient=/^(ECONNRESET|EAI_AGAIN|ECONNREFUSED)$/.test(code)||timed;
    item.status='NETWORK_UNVERIFIED';
    item.failureReason=code==='EAI_AGAIN'?'DNS_TEMPORARY':code==='ENOTFOUND'?'DNS_NOT_FOUND':timed?'TIMEOUT':/^(ECONNRESET|ECONNREFUSED)$/.test(code)?'CONNECTION':'OTHER';
   }
   // One identical HEAD for recognized transient failures, within the original
   // lookup deadline. Explicit refusals and method errors are terminal.
   if(!transient||attempt||Date.now()+450>=deadline)break;
   item.status='PENDING';
   if(typeof setTimeout==='function')await new Promise(r=>setTimeout(r,60));
  }
  item.ms=Date.now()-begun;
  return item.status==='METADATA_OK';
 })();
 return item;
}
async function tyVerifyDirect(s,until){
 if(tyHls(s))return false;
 return tyStartDirectCheck(s,until).job;
}
function tyDirectAudit(){
 return Array.from(TY_ANIME_DIRECT.values(),a=>({provider:a.provider,status:a.status,attempts:a.attempts,retries:Math.max(0,(a.attempts||0)-1),...(a.httpStatus?{httpStatus:a.httpStatus}:{}),...(a.failureReason?{failureReason:a.failureReason}:{}),...(a.ms!=null?{ms:a.ms}:{})}));
}
function tySelectedParts(best,payload,rows,subs){
 var sources=TY_GLOBAL.TY_VERIFIED_GROUPS||[],out={video:[],audio:[],embeddedSubtitles:[],externalSubtitles:[]};
 function owners(url,kind){
   return [...new Set(sources.flatMap(g=>(g[kind]||[]).filter(a=>a.url===url).map(a=>kind==='subtitles'&&a._tySubtitleOwner||g.s._provider)).filter(Boolean))];
 }
 if(payload){
   for(var v of payload.videos)out.video.push({quality:tyResolution(v),providers:owners(v.url,'video')});
   var allAudio=payload.nativeGroups?tyUnique(payload.nativeGroups.audio.flatMap(g=>g.tracks),a=>(a.url||'inband')+'|'+a.lang):payload.audio;
   for(var a of allAudio)out.audio.push({language:a.lang,providers:a.inband?[...new Set(payload.videos.filter(v=>payload.nativeGroups?.audio.find(g=>g.id===v.ag)?.tracks.some(t=>t.inband&&t.lang===a.lang)).flatMap(v=>owners(v.url,'video')))]:a.metadataOnly?[best._provider].filter(Boolean):owners(a.url,'audio'),...(a.metadataOnly?{evidence:'HEAD_UNSUPPORTED_METADATA_ONLY'}:{})});
   for(var a of payload.subtitles)out.embeddedSubtitles.push({providers:owners(a.url,'subtitles')});
 }else if(best)out.video.push({quality:tyHeight(best)||null,providers:[best._provider].filter(Boolean),unverifiedTrackLayout:true});
 for(var a of subs)out.externalSubtitles.push({providers:[...new Set(rows.filter(s=>tySubtitles(s).some(t=>t.url===a.url&&tyHeaderKey(t)===tyHeaderKey(a))).map(s=>s._provider).filter(Boolean))]});
 return out;
}
function tyDirectProfile(s){return {s,video:[{res:tyHeightRes(s)}],audioTracks:[],subtitles:0}}
function tyDirectEligible(s){
 if(tyLanguageRank(s,[])===0)return false;
 return TY_GLOBAL.TY_ANIME!==true||tyAudioLanguages(s).every(l=>['original','tr',tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||s.originalLanguage||s.original_language)].includes(l));
}
function tyStartAlternativeDirectChecks(rows,until){
 if(!TY_GLOBAL.TY_VERIFY_CHILD||TY_GLOBAL.TY_ANIME===true||!rows.some(tyIsAce))return;
 for(var s of rows.filter(s=>!tyHls(s)&&!tyIsAce(s)&&tyDirectEligible(s)).sort(tyCompare)){
   if(TY_ANIME_DIRECT.size>=8)break;
   tyStartDirectCheck(s,until);
 }
}
async function tyPriorityGrace(rows,until){
 if(!TY_GLOBAL.TY_VERIFY_CHILD||!TY_GLOBAL.TY_HARD_DEADLINE||TY_GLOBAL.TY_CHECKPOINT||typeof setTimeout!=='function'||!Number.isFinite(until))return;
 var hasAce=rows.some(tyIsAce),anime=TY_GLOBAL.TY_ANIME===true;
 var contenders=rows.filter(s=>!tyIsAce(s)&&(hasAce||anime&&tyIsPreferredAnime(s)));
 var jobs=contenders.flatMap(s=>{
   if(tyHls(s)){var k=s.url+'|'+tyHeaderKey(s);return !TY_PROBE_OK.has(k)&&!TY_PROBE_COMPLETE.has(k)&&TY_PROBES.has(k)?[TY_PROBES.get(k)]:[]}
   var check=TY_ANIME_DIRECT.get(tySubtitleKey(s));return check?.status==='PENDING'?[check.job]:[];
 });
 // Already-running preflights only. Never extend the search deadline.
 var ms=Math.min(650,until-Date.now()-700);
 if(!jobs.length||ms<=0)return;
 var timer;
 try{await Promise.race([Promise.allSettled(jobs),new Promise(r=>{timer=setTimeout(r,ms)})])}finally{if(timer)clearTimeout(timer)}
}
async function tyMerge(rows,until){
 if(!rows.length)return [];
 await tyAudioGrace(rows,until);
 if(TY_GLOBAL.TY_ANIME===true){TY_GLOBAL.TY_ANIME_ROWS=rows.slice();rows.slice().sort(tyCompare).forEach(s=>tyAnimeStartChecks(s,until));await tyAnimeSubtitleGrace(rows,until)}
 if(!TY_GLOBAL.TY_CHECKPOINT)tyStartAlternativeDirectChecks(rows,until);
 await tyPriorityGrace(rows,until);
 rows=rows.slice().sort((a,b)=>tyProviderRank(a)-tyProviderRank(b)||a.url.localeCompare(b.url));
 TY_GLOBAL.TY_VERIFIED_GROUPS=[];TY_GLOBAL.TY_ANIME_EXTENSION_AUDIT=[];TY_GLOBAL.TY_SELECTED_PARTS=null;TY_GLOBAL.TY_SUBTITLE_AUDIT=null;
 TY_GLOBAL.TY_VALID_HLS=[];TY_GLOBAL.TY_NATIVE_COUNTS=[];TY_GLOBAL.TY_HLS_PROBED=0;TY_GLOBAL.TY_INVENTORY=[];
 var subs=[];
 for(var s of rows)for(var t of tySubtitles(s)){
  if(typeof t==='string')t={url:t};
  if(!t||!tyHttps(t.url))continue;
  var lang=t.lang||'tr';
  subs.push({id:'tek-'+subs.length,url:t.url,lang:lang,language:'Turkish',name:t.name||t.label||lang,headers:t.headers,format:t.format});
 }
 subs=tyUnique(subs,t=>t.url+'|'+t.lang+'|'+tyHeaderKey(t)).map((t,i)=>Object.assign(t,{id:'tek-'+i,name:'Türkçe'}));
 var list=tyUnique(rows,s=>s.url+'|'+tyHeaderKey(s)).sort((a,b)=>(tyHls(b)-tyHls(a))||tyCompare(a,b));
 TY_GLOBAL.TY_DECLARED_INVENTORY=list.map(s=>({provider:s._provider||null,format:tyHls(s)?'hls':'direct',declaredHeight:tyHeight(s)||null,declaredAudio:tyAudioLanguages(s),externalTurkishSubtitles:tySubtitles(s).length}));
 var best=list[0],mix=null;
 try{mix=await tyMix(list,until)}catch(e){}
 var nativeChoices=TY_GLOBAL.TY_NATIVE_COUNTS.filter(x=>x.video&&TY_GLOBAL.TY_VALID_HLS.includes(x.s));
 // A verified plain media playlist is still a native alternative even
 // without a generated multi-track payload. Do not discard it for Ace.
 if(nativeChoices.some(x=>tyFallbackTier(x)===0))nativeChoices=nativeChoices.filter(x=>tyFallbackTier(x)===0);
 else if(nativeChoices.some(x=>tyFallbackTier(x)===1))nativeChoices=nativeChoices.filter(x=>tyFallbackTier(x)===1);
 if(nativeChoices.some(x=>x.profile))nativeChoices=nativeChoices.filter(x=>x.profile);
 nativeChoices.sort((a,b)=>tyCompareProfiles({s:a.s,video:a.variants,audioTracks:a.audioTracks,subtitles:a.subtitles},{s:b.s,video:b.variants,audioTracks:b.audioTracks,subtitles:b.subtitles}));
 var richest=nativeChoices[0];
 if(mix&&richest&&tyCompareProfiles({s:richest.s,video:richest.variants,audioTracks:richest.audioTracks,subtitles:richest.subtitles},{s:mix.base,video:mix.variants,audioTracks:mix.audioTracks,subtitles:mix.subtitles})<0)mix=null;
 if(mix)best=mix.base;
 else if(richest){
  best=richest.s;
  try{mix=await tySubmitProfile(richest.profile,best)}catch(e){}
 }
 if(TY_GLOBAL.TY_HARD_DEADLINE&&!mix&&TY_GLOBAL.TY_VALID_HLS.length&&!TY_GLOBAL.TY_VALID_HLS.includes(best))best=TY_GLOBAL.TY_VALID_HLS.slice().sort(tyCompare)[0];
 if(TY_GLOBAL.TY_VERIFY_CHILD&&!mix&&!TY_GLOBAL.TY_VALID_HLS.length){
   if(TY_GLOBAL.TY_CHECKPOINT&&!Array.from(TY_ANIME_DIRECT.values()).some(a=>a.status==='METADATA_OK'))return [];
   var direct=list.filter(s=>!tyHls(s)&&tyDirectEligible(s)&&TY_ANIME_DIRECT.get(tySubtitleKey(s))?.status==='METADATA_OK');
   if(!direct.length&&!TY_GLOBAL.TY_CHECKPOINT){
     if(TY_GLOBAL.TY_ANIME===true){
       direct=await tyPool(list.filter(s=>!tyHls(s)&&TY_ANIME_DIRECT.get(tySubtitleKey(s))?.status==='PENDING'),4,Math.min(until,Date.now()+2200),async s=>{await TY_ANIME_DIRECT.get(tySubtitleKey(s))?.job;return TY_ANIME_DIRECT.get(tySubtitleKey(s))?.status==='METADATA_OK'?s:null});
     }else direct=await tyPool(list.filter(s=>!tyHls(s)).slice(0,8),4,Math.min(until,Date.now()+3500),async s=>await tyVerifyDirect(s,until)?s:null);
   }
   if(!direct.length)return [];
   best=direct.sort((a,b)=>tyCompareProfiles(tyDirectProfile(a),tyDirectProfile(b)))[0];
 }
 if(TY_GLOBAL.TY_VERIFY_CHILD&&(TY_GLOBAL.TY_ANIME===true||tyIsAce(best))){
   // Native direct video (including declared hard subtitles) competes with
   // HLS instead of being discarded whenever any HLS result exists.
   var ready=list.filter(s=>!tyHls(s)&&TY_ANIME_DIRECT.get(tySubtitleKey(s))?.status==='METADATA_OK');
   var current=mix?{s:mix.base,video:mix.variants,audioTracks:mix.audioTracks,subtitles:mix.subtitles}:nativeChoices.find(x=>x.s===best);
   if(current&&!mix)current={s:current.s,video:current.variants,audioTracks:current.audioTracks,subtitles:current.subtitles};
   if(!current&&!tyHls(best)&&ready.includes(best))current=tyDirectProfile(best);
   var chosen=ready.filter(tyDirectEligible).map(tyDirectProfile).sort(tyCompareProfiles)[0];
   if(chosen&&(!current||tyCompareProfiles(chosen,current)<0)){best=chosen.s;mix=null;current=chosen;}
   if(TY_GLOBAL.TY_ANIME===true&&current&&tyLanguageRank(current.s,current.audioTracks)===0)return [];
   if(TY_GLOBAL.TY_ANIME===true&&!current&&tyLanguageRank(best,[])===0)return [];
   if(TY_GLOBAL.TY_ANIME===true&&!tyHls(best)&&tyAudioLanguages(best).some(l=>!['original','tr',tyLang(TY_GLOBAL.TY_ORIGINAL_LANG||best.originalLanguage||best.original_language)].includes(l)))return [];
 }
 if(TY_GLOBAL.TY_ANIME===true&&TY_GLOBAL.TY_VERIFY_CHILD){
   // Subtitle preference is independent of the picture provider. Keep Law
   // first when the subtitle belongs to this source or a verified same edition.
   // Never attach a different cut merely because its total duration is close.
   var selected=tyPayloadMetadataOnly(mix?.payload)?tyAnimeExternalReady(best):tyAnimeExternalFor(best);
   var embedded=new Set(mix?.payload?.subtitles?.map(a=>a.url)||[]);
   subs=selected.filter(a=>!embedded.has(a.url)).map((t,i)=>({...t,id:'tek-'+i,name:'Türkçe'}));
   var raw=tyUnique(rows.flatMap(tySubtitles),tySubtitleKey),counts={};
   for(var a of raw){
     var status=tySubtitleHls(a)?(embedded.has(a.url)?'HLS_SELECTED':'HLS_NOT_SELECTED'):TY_ANIME_EXTERNAL.get(tySubtitleKey(a))?.status||'NOT_CHECKED';
     counts[status]=(counts[status]||0)+1;
   }
   var methods={},headFallbacks={},segmentChecks={};
   for(var c of raw.map(a=>TY_ANIME_EXTERNAL.get(tySubtitleKey(a))).filter(Boolean).concat([...TY_ANIME_SEGMENTS.values()])){
     if(c.method)methods[c.method]=(methods[c.method]||0)+1;
     if(c.method==='GET'&&c.headStatus!=null&&c.headStatus!==200)headFallbacks[c.headStatus]=(headFallbacks[c.headStatus]||0)+1;
   }
   for(var c of TY_ANIME_SEGMENTS.values())segmentChecks[c.status]=(segmentChecks[c.status]||0)+1;
   var lawRows=rows.filter(tyIsLaw),lawExternal=tyUnique(lawRows.flatMap(tyAnimeExternalReady),tySubtitleKey);
   var lawSelected=lawExternal.filter(a=>subs.some(t=>tySubtitleKey(t)===tySubtitleKey(a))||embedded.has(a.url)).length;
   var lawHlsSelected=(mix?.payload?.subtitles||[]).filter(a=>TY_GLOBAL.TY_VERIFIED_GROUPS.some(g=>tyIsLaw(g.s)&&g.subtitles.some(t=>t.url===a.url))).length;
   var lawRelations={};
   for(var r of lawRows.filter(r=>tyAnimeExternalReady(r).length)){
     var reason=tyAnimeRelation(best,r);
     lawRelations[reason]=(lawRelations[reason]||0)+1;
   }
   var lawStatus=lawSelected+lawHlsSelected?'SELECTED':lawExternal.length?
     (Object.keys(lawRelations).length===1?Object.keys(lawRelations)[0]:'MULTIPLE_COMPATIBILITY_REASONS'):lawRows.length?'NO_VERIFIED_TURKISH_TRACK':'NO_MATCH';
   if(['SAME_SOURCE','ALIGNED_EDITION'].includes(lawStatus))lawStatus='VERIFIED_COMPATIBLE_NOT_SELECTED';
   TY_GLOBAL.TY_SUBTITLE_AUDIT={law:{matched:lawRows.length,verifiedVideo:lawRows.filter(s=>TY_PROBE_OK.get(s.url+'|'+tyHeaderKey(s))?.video?.length).length,verifiedExternal:lawExternal.length,selected:lawSelected+lawHlsSelected,status:lawStatus,relations:lawRelations},declared:raw.length,externalSelected:subs.length,embeddedSelected:mix?.subtitles||0,
      metadata:counts,methods,headFallbacks,segmentChecks,burnedInDeclared:tyAnimeSubtitleDeclaration(best).burned,turkishSubtitleDeclared:tyAnimeSubtitleDeclaration(best).declared,omittedIncompatible:Math.max(0,raw.filter(a=>TY_ANIME_EXTERNAL.get(tySubtitleKey(a))?.status==='METADATA_OK').length-subs.length)};
 }
 // Do not attach Ace-only external tracks to a non-Ace base.
 if(!tyIsAce(best))subs=subs.filter(a=>rows.some(s=>!tyIsAce(s)&&tySubtitles(s).some(t=>t.url===a.url&&tyHeaderKey(t)===tyHeaderKey(a))));
 TY_GLOBAL.TY_SELECTED_PROVIDER=best._provider||null;
 var native=TY_GLOBAL.TY_NATIVE_COUNTS.find(x=>x.s===best);
 TY_GLOBAL.TY_BASE_COUNTS=native?{video:native.video,audio:native.audio,subtitles:native.subtitles,languages:[...new Set(native.audioTracks.map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))],qualities:[...new Set(tyQualityProfile(native.variants).map(tyResolution).filter(Boolean))]}:null;
 TY_GLOBAL.TY_SELECTED_PAYLOAD=mix?.payload||null;
 if(!native&&!tyHls(best))TY_GLOBAL.TY_BASE_COUNTS={video:1,audio:0,subtitles:0,languages:[],qualities:[tyHeight(best)].filter(Boolean),declaredLanguages:tyAudioLanguages(best)};
 // Do not advertise a verified HLS subtitle twice (in-band and external).
 if(TY_GLOBAL.TY_ANIME===true&&mix?.payload){
   var embedded=new Set(mix.payload.subtitles.map(a=>a.url));
   subs=subs.filter(a=>!embedded.has(a.url));
 }
 TY_GLOBAL.TY_SELECTED_PARTS=tySelectedParts(best,mix?.payload,rows,subs);
 TY_GLOBAL.TY_MIX_STATS=mix?{video:mix.video,audio:mix.audio,subtitles:mix.subtitles,qualities:[...new Set((mix.variants||[]).map(tyResolution).filter(Boolean))],languages:[...new Set((mix.audioTracks||[]).map(a=>tyLang(a.lang)||tyLang(a.name)).filter(Boolean))]}:null;
 return [Object.assign({},best,{_animeProfile:TY_GLOBAL.TY_ANIME===true,_provider:undefined,name:'Tek Yayın',title:'Tek Yayın',provider:'tek_yayin_nationtata',url:mix?mix.url:best.url,headers:tyHeaders(best),subtitles:subs})];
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
 var items=tyOrder(args[1]),rows=[],start=Date.now(),hard=TY_GLOBAL.TY_HARD_DEADLINE===true;
 if(hard){
   var priority=args[1]==='tv'?['marco','clover','perona','loki','shakky','ace','kuma','roger','kalgara','teach','shanks','shiki','sengoku','bonclay','katakuri','vivi','shiryu','lili']:['bogard','marco','bonclay','clover','shakky','perona','loki','teach','kalgara','katakuri','shiki','ryuma','garp','shanks','buggy','koby'];
   if(TY_GLOBAL.TY_ADAPTIVE)priority=args[1]==='tv'?['ace','loki','bonclay','katakuri','perona','bogard','mihawk','marco','kuma','roger','clover','shakky','kalgara','teach','shanks','shiki','sengoku','vivi','shiryu','lili']:['teach','kalgara','marco','pedro','kuzan','enel','loki','perona','bonclay','ace','clover','shiki','katakuri','rayleigh','shanks','bogard','shakky','hawkins','ryuma','garp','buggy','koby'];
   function rank(p){var i=priority.indexOf(p.id);return i<0?priority.length:i}
   items.sort((a,b)=>rank(a)-rank(b));
   var history=TY_GLOBAL.TY_PROVIDER_HISTORY||{};
   function historical(p){var h=history[p.id];return h&&h.samples>=5?Math.max(-4,Math.min(4,Math.round(4*h.successes/h.samples-2-(h.avgMs||0)/3500+2*h.dubs/h.samples))):0}
   var order=items.slice();
   items.sort((a,b)=>{var ia=order.indexOf(a),ib=order.indexOf(b);if(ia<10||ib<10)return ia-ib;return ia-historical(a)-(ib-historical(b))||ia-ib});
    if(TY_GLOBAL.TY_ANIME!==true){var learned=new Set(TY_GLOBAL.TY_VERIFIED_DUB_HISTORY||[]),lead=items.filter(p=>learned.has(p.id)).slice(0,3);items=lead.concat(items.filter(p=>!lead.includes(p)))}
 }
 if(TY_GLOBAL.TY_ANIME===true)items=tyPrioritizeAnime(items);
 else if(hard&&TY_GLOBAL.TY_ADAPTIVE===true&&!TY_GLOBAL.TY_METADATA_KNOWN&&['tv','movie'].includes(args[1])){
   // A cold title can be anime. Start the two existing priority slots immediately
   // rather than waiting for a different provider's metadata response.
   var lead=items.filter(p=>p.source==='izlelan'&&['law','kaido'].includes(p.id));
   lead.sort((a,b)=>['law','kaido'].indexOf(a.id)-['law','kaido'].indexOf(b.id));
   items=lead.concat(items.filter(p=>!lead.includes(p)));
 }
 TY_GLOBAL.TY_BASE_ORDER=items.slice();
 var wait=TY_GLOBAL.TY_SCAN_MS||22000;
 var fast=Number(TY_GLOBAL.TY_FAST_SCAN_MS)||0,fastEnd=start+(Number(TY_GLOBAL.TY_FAST_TOTAL_MS)||9000);
 var stats={eligible:items.length,attempted:0,matched:0,empty:0,timeouts:0,errors:0,anthology:0,izlelan:0,firstMatchMs:null};
 var perProvider=[],cancel=new Set(),activeCount=0,pos=0,finished=false;
 var adaptive=hard&&TY_GLOBAL.TY_ADAPTIVE===true,checkpoint=null,checkpointProfile=null;
 function profileOf(result){
   var info=TY_GLOBAL.TY_MIX_STATS||TY_GLOBAL.TY_BASE_COUNTS||{};
   var original=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG);
   var languages=(info.languages||[]).map(l=>l==='original'?original:l).filter(Boolean);
   var qualities=(info.qualities||[]).filter(Boolean);
   var payload=TY_GLOBAL.TY_SELECTED_PAYLOAD;
   var subtitleCount=new Set([...(result?.subtitles||[]),...(payload?.subtitles||[])].map(x=>x.url).filter(Boolean)).size;
   // Require every requested quality to share the intended audio choices.
   var allQualitiesBilingual=!!payload&&payload.videos.every(v=>{
     var tracks=payload.nativeGroups?payload.nativeGroups.audio.find(g=>g.id===v.ag)?.tracks||[]:payload.audio||[];
     var langs=new Set(tracks.map(t=>tyLang(t.lang)||tyLang(t.name)).map(l=>l==='original'?original:l));
     return !!original&&langs.has(original)&&(original==='tr'||langs.has('tr'));
   });
   var lawSelected=TY_GLOBAL.TY_ANIME===true&&(TY_GLOBAL.TY_SUBTITLE_AUDIT?.law?.selected||0)>0;
   var evidence=payload?payload.audio||[]:[];
   var verifiedOriginal=!!original&&evidence.some(t=>!t.declaredOnly&&!t.metadataOnly&&tyLang(t.lang)===original);
   var declaredOriginal=!!original&&(languages.includes(original)||(info.declaredLanguages||[]).some(l=>l===original||l==='original'));
   var aceFallback=tyIsAce({_provider:TY_GLOBAL.TY_SELECTED_PROVIDER})||Object.values(TY_GLOBAL.TY_SELECTED_PARTS||{}).flat().some(p=>(p.providers||[]).some(id=>tyIsAce({_provider:id})));
   return {aceFallback,lawSelected,verifiedOriginal,declaredOriginal,original:!!original&&languages.includes(original),dub:languages.includes('tr'),originalLanguage:original,qualities,subtitleCount,allQualitiesBilingual,
     score: TY_GLOBAL.TY_ANIME===true?
       (declaredOriginal?3000000:languages.length?1000000:2000000)+(subtitleCount?300000:TY_GLOBAL.TY_SUBTITLE_AUDIT?.burnedInDeclared?200000:0)+(lawSelected?50000:0)+(verifiedOriginal?10000:0)+Math.max(0,20-tyProviderRank({_provider:TY_GLOBAL.TY_SELECTED_PROVIDER}))*2000+(languages.includes('tr')?1000:0)+qualities.filter(q=>[720,1080,2160].includes(q)).length*100+Math.max(0,...qualities)/10+Math.min(100,subtitleCount):
       (original&&languages.includes(original)?100000:0)+(languages.includes('tr')?10000:0)+qualities.filter(q=>[720,1080,2160].includes(q)).length*1000+Math.max(0,...qualities)/10+Math.min(100,subtitleCount)};
 }
 function compareCheckpoints(a,b){return Number(b.aceFallback)-Number(a.aceFallback)||a.score-b.score}
 function completeProfile(p){
   if(p.aceFallback)return false;
   if(TY_GLOBAL.TY_ANIME===true&&(!p.lawSelected||items.some(x=>['law','anthology_asyaanimeleri'].includes(x.id)&&!perProvider.some(r=>r.id===x.id&&r.status!=='PENDING'))))return false;
   return p.allQualitiesBilingual&&p.original&&(p.originalLanguage==='tr'||p.dub)&&[720,1080,2160].every(q=>p.qualities.includes(q))&&p.subtitleCount>=4;
 }
 async function saveCheckpoint(snapshot){
   if(!snapshot.length||!TY_PROBE_OK.size&&!Array.from(TY_ANIME_DIRECT.values()).some(a=>a.status==='METADATA_OK')||Date.now()>=fastEnd-400)return false;
   // Only completed child-playlist checks; never wait for a new network request.
   var previous=TY_GLOBAL.TY_CHECKPOINT,wasAnime=TY_GLOBAL.TY_ANIME===true;TY_GLOBAL.TY_CHECKPOINT=true;
   try{
     var started=Date.now(),result=await tyMerge(snapshot,Math.min(fastEnd-250,Date.now()+350));
     stats.checkpointMs=(stats.checkpointMs||0)+Date.now()-started;
     if(!result.length||wasAnime!==(TY_GLOBAL.TY_ANIME===true))return false;
     if(tyPayloadMetadataOnly(TY_GLOBAL.TY_SELECTED_PAYLOAD))return false;
      var p=profileOf(result[0]);
     if(!checkpointProfile||compareCheckpoints(p,checkpointProfile)>=0){
       checkpoint=result;checkpointProfile=p;
       stats.checkpoints=(stats.checkpoints||0)+1;
       if(typeof TY_GLOBAL.TY_SAVE_CHECKPOINT==='function')TY_GLOBAL.TY_SAVE_CHECKPOINT(result[0],p);
     }
     return completeProfile(p);
   }catch{return false}finally{TY_GLOBAL.TY_CHECKPOINT=previous}
 }
 function coverage(){
   var lang=tyLang(TY_GLOBAL.TY_ORIGINAL_LANG),audio=new Set(),qualities=new Set(),subs=new Set();
   for(var g of TY_PROBE_OK.values()){
     if(!g.video.length)continue;
     for(var v of g.video){var h=tyResolution(v);if(h)qualities.add(h)}
     for(var a of g.audio){var l=tyLang(a.lang)||tyLang(a.name);if(l)audio.add(l==='original'?lang||l:l)}
     if(!g.audio.length&&g.video.some(v=>!v.group))for(var l of tyAudioLanguages(g.s))if(l)audio.add(l==='original'?lang||l:l);
     for(var sub of g.subtitles)if(tyTurkish(sub)&&sub.url)subs.add(sub.url);
   }
   for(var row of rows)for(var sub of tySubtitles(row))subs.add(sub.url);
   var original=!!lang&&audio.has(lang),dub=audio.has('tr'),inventoryComplete=original&&(lang==='tr'||dub)&&[720,1080,2160].every(q=>qualities.has(q))&&subs.size>=4;
   // Mere union of parts is not proof they can actually be combined. Stop
   // adding lanes early only if a verified native profile already qualifies.
   var complete=inventoryComplete&&[...TY_PROBE_OK.values()].some(g=>{
     try{var p=tyNativeProfile(g);if(!p)return false;
       var h=new Set(p.videos.map(tyResolution)),a=new Set(p.audio.map(x=>tyLang(x.lang)||tyLang(x.name)));
       return [720,1080,2160].every(q=>h.has(q))&&a.has(lang)&&(lang==='tr'||a.has('tr'));
     }catch{return false}
   });
   return {original,dub,qualities:[...qualities].sort((a,b)=>b-a),turkishSubtitles:subs.size,inventoryComplete,complete};
 }
 function report(snapshot,phase){
   stats.ms=Date.now()-start;
   stats.urls=new Set(snapshot.map(x=>x.url)).size;
   stats.hls=new Set(snapshot.filter(tyHls).map(x=>x.url)).size;
   stats.providers=perProvider.map(p=>({...p,status:p.status==='PENDING'?'TIMEOUT':p.status,outcome:p.outcome==='pending'?'timeout':p.outcome}));
   stats.rawResults=perProvider.reduce((sum,p)=>sum+(p.raw||0),0);
   stats.acceptedResults=rows.length;
   stats.providerStatuses={};stats.sourceBreakdown={};for(var p of stats.providers){stats.providerStatuses[p.status]=(stats.providerStatuses[p.status]||0)+1;var source=stats.sourceBreakdown[p.source]||(stats.sourceBreakdown[p.source]={providers:0,matched:0,empty:0,timeouts:0,errors:0,rawResults:0,acceptedResults:0,statuses:{},network:{requests:0,ok:0,denied:0,throttled:0,timeout:0,failed:0}});source.providers++;source[p.outcome==='match'?'matched':p.outcome==='timeout'?'timeouts':p.outcome==='error'?'errors':'empty']++;source.rawResults+=p.raw||0;source.acceptedResults+=p.results||0;source.statuses[p.status]=(source.statuses[p.status]||0)+1;for(var k of Object.keys(source.network))source.network[k]+=p.network?.[k]||0;}
   stats.anime=TY_GLOBAL.TY_ANIME===true;stats.eligible=items.length;
   stats.phase=phase;stats.audioGraceMs=TY_GLOBAL.TY_AUDIO_GRACE_MS||0;stats.collected=rows.length;stats.mergeCandidates=snapshot.length;stats.notStarted=items.length-stats.attempted;if(hard)stats.coverage=coverage();
   TY_GLOBAL.TY_STATS=stats;TY_GLOBAL.TY_ROWS=snapshot;
 }
 async function collect(p){
   var active=true,timer,controller=typeof AbortController==='function'?new AbortController():null;
   var info={id:p.id,source:p.source,ms:0,results:0,outcome:'pending',status:'PENDING'};perProvider.push(info);
   stats.attempted++;if(!stats.firstStarted)stats.firstStarted=[];if(stats.firstStarted.length<14)stats.firstStarted.push(p.id);activeCount++;stats.maxConcurrent=Math.max(stats.maxConcurrent||0,activeCount);
   var begun=Date.now(),stop;
   try{
    var job=tyRun(p,args,()=>active,controller?.signal,info);
    var result=typeof setTimeout==='undefined'?await job:await Promise.race([job,new Promise(resolve=>{
     stop=()=>{active=false;resolve(null);controller?.abort()};cancel.add(stop);
     if(adaptive){
       var cutoff=begun+(args[1]==='movie'?4400:4000);
       function consider(){
         var remaining=start+wait-Date.now();
         // Only release a long-running slot once the current verified fallback
         // already covers core features; otherwise preserve the entire scan budget.
         var enough=checkpointProfile&&!checkpointProfile.aceFallback&&checkpointProfile.original&&(checkpointProfile.originalLanguage==='tr'||checkpointProfile.dub)&&checkpointProfile.qualities.filter(q=>[720,1080,2160].includes(q)).length>=2&&checkpointProfile.subtitleCount>=4;
         if(remaining<=0||(Date.now()>=cutoff&&enough&&items.indexOf(p)>=10)){stop();return}
         timer=setTimeout(consider,Math.max(1,Math.min(remaining,Date.now()<cutoff?cutoff-Date.now():350)));
       }
       timer=setTimeout(consider,Math.max(1,Math.min(start+wait-begun,cutoff-begun)));
     }else timer=setTimeout(stop,Math.max(1,start+wait-Date.now()));
    })]);
    if(!result){stats.timeouts++;info.outcome='timeout'}
    else if(result.length){if(stats.firstMatchMs==null)stats.firstMatchMs=Date.now()-start;stats.matched++;stats[p.source]++;info.outcome='match';info.results=result.length;for(var item of result)rows.push(item);if(typeof TY_GLOBAL.TY_PROGRESS==='function')TY_GLOBAL.TY_PROGRESS(rows)}
    else {stats.empty++;info.outcome='empty'}
   }catch(e){stats.errors++;info.outcome='error'}
   finally{active=false;if(timer)clearTimeout(timer);cancel.delete(stop);controller?.abort();info.ms=Date.now()-begun;info.network=typeof TY_GLOBAL.TY_PROVIDER_NETWORK==='function'?TY_GLOBAL.TY_PROVIDER_NETWORK(p.id):{};info.status=tyProviderStatus(info);activeCount--}
 }
 // On real movie/TV lookups launch a bounded number, not all 47 at once.
 // Each slot refills from the ordered list. If the compatible parts are still
 // missing, a second small group joins. Coverage is a scheduling hint only.
 var full,animeOrdered=TY_GLOBAL.TY_ANIME===true;
 stats.animeAtStart=animeOrdered;
 function refreshAnimeOrder(){
   if(TY_GLOBAL.TY_ANIME!==true||animeOrdered)return;
   var lateAnime=tyOrder(args[1]).filter(p=>p.source==='anthology'&&p.group==='ANTHOLOGY_ANIME'&&!items.includes(p));
   var remaining=tyPrioritizeAnime(lateAnime.concat(items.slice(pos)));
   var iz=remaining.filter(p=>p.source!=='anthology'),anth=remaining.filter(p=>p.source==='anthology'),ordered=[];
   // Late discovery uses the same lane budget, but don't leave the entire
   // eligible anime group behind the normal queue. Preserve in-source order.
   while(iz.length||anth.length){ordered.push(...iz.splice(0,2),...anth.splice(0,1))}
   items.splice(pos,items.length-pos,...ordered);
   TY_GLOBAL.TY_BASE_ORDER=items.slice();animeOrdered=true;
   stats.animeDetectedMs=Date.now()-start;
   // A non-anime checkpoint is not a valid fallback after classification.
   checkpoint=null;checkpointProfile=null;
   if(typeof TY_GLOBAL.TY_CLEAR_CHECKPOINT==='function')TY_GLOBAL.TY_CLEAR_CHECKPOINT();
 }
 if(hard&&TY_GLOBAL.TY_PROVIDER_LANES){
   var animeProviders=TY_GLOBAL.TY_ANIME===true?items.filter(p=>p.source==='anthology'&&p.group==='ANTHOLOGY_ANIME'):[];
   var animeIzlelan=TY_GLOBAL.TY_ANIME===true?items.filter(p=>p.source==='izlelan'):[];
   if(animeProviders.length&&animeIzlelan.length){
    // Share the existing total budget: eight İzlelan lanes and two Anthology
    // Anime lanes start together, then two more lanes per source may open.
    var izPos=0,anthPos=0;
    async function sourceLane(source){
     var queue=source==='izlelan'?animeIzlelan:animeProviders;
     while(!finished&&Date.now()<start+wait-Math.min(50,Math.floor(wait/10))&&(adaptive||!coverage().complete)){
      var index=source==='izlelan'?izPos++:anthPos++;
      if(index>=queue.length)return;
      await collect(queue[index]);
     }
    }
    var laneBudget=Math.max(2,Number(TY_GLOBAL.TY_PROVIDER_LANES)||10);
    var anthLanes=Math.min(animeProviders.length,Math.min(2,laneBudget-1));
    var izLanes=Math.min(animeIzlelan.length,Math.max(1,laneBudget-anthLanes));
    var jobs=Array.from({length:izLanes},()=>sourceLane('izlelan')).concat(Array.from({length:anthLanes},()=>sourceLane('anthology')));
    jobs.push((async()=>{
     await new Promise(r=>setTimeout(r,Number(TY_GLOBAL.TY_PROVIDER_EXPAND_MS)||1000));
     if(finished||Date.now()>=start+wait||(!adaptive&&coverage().complete))return;
     return Promise.all(Array.from({length:Math.min(2,Number(TY_GLOBAL.TY_PROVIDER_EXTRA)||4)},()=>sourceLane('izlelan')).concat(Array.from({length:Math.min(2,Number(TY_GLOBAL.TY_PROVIDER_EXTRA)||4)},()=>sourceLane('anthology'))));
    })());
    full=Promise.all(jobs);
   }else{
   async function lane(){
     while(!finished&&Date.now()<start+wait-Math.min(50,Math.floor(wait/10))&&(adaptive||!coverage().complete)){
       refreshAnimeOrder();
       if(pos>=items.length)return;
       var p=items[pos++];await collect(p);
     }
   }
   var lanes=Math.max(1,Math.min(items.length,Number(TY_GLOBAL.TY_PROVIDER_LANES)||8));
   TY_GLOBAL.TY_ON_ANIME=refreshAnimeOrder;
   var jobs=Array.from({length:lanes},()=>lane());
   if(items.length>lanes&&typeof setTimeout==='function')jobs.push((async()=>{
     await new Promise(r=>setTimeout(r,Number(TY_GLOBAL.TY_PROVIDER_EXPAND_MS)||1900));
     if(finished||Date.now()>=start+wait||(!adaptive&&coverage().complete))return;
     await Promise.all(Array.from({length:Math.min(4,Number(TY_GLOBAL.TY_PROVIDER_EXTRA)||4)},()=>lane()));
   })());
   full=Promise.all(jobs);
   }
 }else full=Promise.all(items.map(async(p,i)=>{
   if(typeof setTimeout==='function'){
    if(hard&&i>=16)await new Promise(r=>setTimeout(r,850+Math.floor((i-16)/8)*550));
    else if(!fast&&i>=12)await new Promise(r=>setTimeout(r,250+Math.floor((i-12)/12)*150));
   }
   if(hard&&Date.now()>=start+wait)return;
   return collect(p)
 }));
 if(fast>0&&typeof setTimeout==='function'){
   var timer;
   if(adaptive){
     var allDone=false;full.then(()=>{allDone=true},()=>{allDone=true});
     var next=start+(Number(TY_GLOBAL.TY_CHECKPOINT_START_MS)||3000),step=Number(TY_GLOBAL.TY_CHECKPOINT_STEP_MS)||850;
     while(!allDone&&Date.now()<start+fast){
       var delay=Math.max(1,Math.min(next,start+fast)-Date.now());
       try{await Promise.race([full,new Promise(r=>{timer=setTimeout(r,delay)})])}finally{if(timer)clearTimeout(timer)}
       if(allDone||Date.now()>=start+fast)break;
       if(await saveCheckpoint(rows.slice())){
         finished=true;for(var stop of cancel)stop();stats.collectionMs=Date.now()-start;stats.mergeMs=0;
         TY_GLOBAL.TY_USE_CHECKPOINT=true;report(rows.slice(),'early-complete');return checkpoint;
       }
       next=Date.now()+step;
     }
   }else{
     try{await Promise.race([full,new Promise(r=>{timer=setTimeout(r,fast)})])}finally{if(timer)clearTimeout(timer)}
   }
   // A real, verified result only: merge all candidates collected so far using
   // the unchanged 0.6.0 scoring, track alignment and child-playlist checks.
   // In hard deadline mode a late provider cannot extend the search.
   // Non-hard legacy tests may still use the original fallback window.
   finished=true;var snapshot=rows.slice();stats.collectionMs=Date.now()-start;
   if(snapshot.length&&Date.now()<fastEnd){
     var mergeStart=Date.now();var quick=await tyMerge(snapshot,fastEnd);stats.mergeMs=Date.now()-mergeStart;
     if(quick.length){
       for(var stop of cancel)stop();
       if(!hard)await full;
       if(adaptive&&checkpointProfile&&compareCheckpoints(profileOf(quick[0]),checkpointProfile)<0){
         TY_GLOBAL.TY_USE_CHECKPOINT=true;report(snapshot,'checkpoint-better');return checkpoint;
       }
       report(snapshot,'fast');return quick;
     }
   }
   if(hard){
     for(var stop of cancel)stop();
     if(checkpoint)TY_GLOBAL.TY_USE_CHECKPOINT=true;report(snapshot,checkpoint?'checkpoint-fallback':'deadline-empty');return checkpoint||[];
   }
 }
 await full;
 var snapshot=rows.slice();report(snapshot,fast?'full-fallback':'full');
 return tyMerge(snapshot,Date.now()+7500);
}


