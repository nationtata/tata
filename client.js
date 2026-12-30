// Tek Yayın 0.6.2 • Nuvio Full. Bounded polling, no local provider evaluation.
var TY_API = '__ORIGIN__/api/5/';
async function getStreams(id,type,season,episode) {
  if (id && typeof id==='object') {
    var x=id;
    id=x.tmdbId||x.rawTmdbId||x.imdbId||x.id||x.videoId;
    type=x.type||x.mediaType||type;
    if(x.season!=null)season=x.season;
    if(x.episode!=null)episode=x.episode;
  }
  type=String(type||'').trim().toLowerCase();
  if(/^(series|show|anime|other)$/.test(type))type='tv';
  var raw=String(id||'').trim();
  if((type==='channel'||type==='tv'&&/^tv:[a-z0-9_.-]+[.]tr$/i.test(raw))&&/^(tv:)?[a-z0-9_.-]{1,110}$/i.test(raw)){
    var channel=raw.replace(/^tv:/i,'');
    return readResult('channel/'+channel);
  }
  var parts=String(id||'').trim().toLowerCase().replace(/%3a/g,':').split(':');
  while(parts.length && /^(tmdb|imdb|movie|tv|series|show)$/.test(parts[0])){
    var prefix=parts.shift();
    if(prefix!=='tmdb'&&prefix!=='imdb'){var normalized=/^(series|show)$/.test(prefix)?'tv':prefix;if(type&&type!==normalized)return [];type=normalized;}
  }
  if(parts.length===3){if(type==='movie'||season!=null&&Number(season)!==Number(parts[1])||episode!=null&&Number(episode)!==Number(parts[2]))return [];type='tv';season=parts[1];episode=parts[2]}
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
async function readJSON(url){
  for(var attempt=0;attempt<2;attempt++){
    try{
      var r=await fetch(url,{headers:{Accept:'application/json'}});
      if(r.ok||r.status===200||r.status===202)return await r.json();
      if(![429,502,503,504].includes(r.status))return null;
    }catch(e){}
  }
  return null;
}
async function readResult(route){
  try{
    var deadline=Date.now()+54000;
    var data=await readJSON(TY_API+route+'.json'),lost=0,restarted=false;
    for(var polls=0;polls<80&&Date.now()<deadline&&data&&data.pending&&/^[a-f0-9]{48}$/.test(data.ticket||'');polls++){
      var next=await readJSON(TY_API+'poll/'+data.ticket+'.json');
      if(next){data=next;lost=0}
      else if(++lost>=2){
        if(restarted)break;
        restarted=true;lost=0;
        data=await readJSON(TY_API+route+'.json');
      }
    }
    var s=data&&data.streams&&data.streams[0];
    if(!s||typeof s.url!=='string'||!/^https:\/\//i.test(s.url))return [];
    return [s];
  }catch(e){console.log('Tek Yayin 0.6.2 network error');return []}
}
if(typeof module!=='undefined')module.exports={getStreams:getStreams};
if(typeof globalThis!=='undefined')globalThis.getStreams=getStreams;
