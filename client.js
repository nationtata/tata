// Tek Yayın 0.5.4 • Nuvio Full. Bounded polling, no local provider evaluation.
var TY_API = '__ORIGIN__/api/4/';
async function getStreams(id,type,season,episode) {
  if (id && typeof id==='object') {
    var x=id;
    id=x.id||x.tmdbId||x.imdbId||x.videoId||x.rawTmdbId;
    type=x.type||x.mediaType||type;
    if(x.season!=null)season=x.season;
    if(x.episode!=null)episode=x.episode;
  }
  type=String(type||'').trim().toLowerCase();
  var raw=String(id||'').trim();
  if((type==='channel'||type==='tv'&&/^tv:[a-z0-9_.-]+[.]tr$/i.test(raw))&&/^(tv:)?[a-z0-9_.-]{1,110}$/i.test(raw)){
    var channel=raw.replace(/^tv:/i,'');
    return readResult('channel/'+channel);
  }
  var parts=String(id||'').trim().toLowerCase().replace(/%3a/g,':').split(':');
  while(parts.length && /^(tmdb|imdb|movie|tv|series|show)$/.test(parts[0])){
    var prefix=parts.shift();
    if(prefix!=='tmdb'&&prefix!=='imdb')type=prefix;
  }
  if(parts.length===3){type='tv';season=parts[1];episode=parts[2]}
  else if(parts.length!==1)return [];
  if(!/^(tt)?[0-9]{1,12}$/.test(parts[0]))return [];
  if(type==='series'||type==='show'||type==='anime'||type==='other')type='tv';
  if(!type)type=episode!=null?'tv':'movie';
  if(type!=='movie'&&type!=='tv')return [];
  var route=type+'/'+parts[0];
  if(type==='tv'){
    if(!/^\d{1,4}$/.test(String(season))||!/^\d{1,6}$/.test(String(episode))||+episode<1)return [];
    route+='/'+Number(season)+'/'+Number(episode);
  }
  return readResult(route);
}
async function readResult(route){
  try{
    var r=await fetch(TY_API+route+'.json',{headers:{Accept:'application/json'}});
    if(!r.ok){console.log('Tek Yayin 0.5.4 HTTP '+r.status);return []}
    var data=await r.json();
    for(var i=0;i<16&&data&&data.pending&&/^[a-f0-9]{48}$/.test(data.ticket||'');i++){
      r=await fetch(TY_API+'poll/'+data.ticket+'.json',{headers:{Accept:'application/json'}});
      if(!r.ok)return [];
      data=await r.json();
    }
    var s=data&&data.streams&&data.streams[0];
    if(!s||typeof s.url!=='string'||!/^https:\/\//i.test(s.url))return [];
    return [s];
  }catch(e){console.log('Tek Yayin 0.5.4 network error');return []}
}
if(typeof module!=='undefined')module.exports={getStreams:getStreams};
if(typeof globalThis!=='undefined')globalThis.getStreams=getStreams;
