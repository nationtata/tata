// Tek Yayın 0.6.7 (0.6.0 tabanı) • Nuvio Full. Bounded polling, no local provider evaluation.
var TY_API = '__ORIGIN__/api/7/';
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
// A bridge may expose status without a boolean ok. Pending HTTP 200
// remains distinct from a completed empty result.
async function readJSON(url){
  try{
    var r=await fetch(url,{headers:{Accept:'application/json'}});
    if(r.ok||r.status===200||r.status===202)return await r.json();
  }catch(e){}
  return null;
}
async function tyWait(ms){
  if(typeof setTimeout==='function')await new Promise(resolve=>setTimeout(resolve,ms));
}
async function readResult(route){
  try{
    // Movie/TV searches use a single bounded server request. Channels retain
    // the legacy polling behavior and remain outside this timing experiment.
    if(TY_API.indexOf('/api/7/')>=0&&route.indexOf('channel/')!==0){
      var request=readJSON(TY_API+route+'.json'),timer,result;
      if(typeof setTimeout==='function'&&typeof clearTimeout==='function'&&!(typeof globalThis!=='undefined'&&globalThis.__NUVIO_FAKE_SETTIMEOUT__)){
        try{result=await Promise.race([request,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),9500)})])}finally{if(timer)clearTimeout(timer)}
      }else result=await request;
      var stream=result&&result.streams&&result.streams[0];
      return stream&&typeof stream.url==='string'&&/^https:\/\//i.test(stream.url)?[stream]:[];
    }
    var deadline=Date.now()+54000;
    var data=null,misses=0,attempts=0;
    // Keep the initial request and poll loop within the same Nuvio search.
    // Recover a lost response by rejoining the same server job.
    while(Date.now()<deadline&&attempts++<120){
      if(!data){
        data=await readJSON(TY_API+route+'.json');
        if(!data){misses++;await tyWait(Math.min(1250,200*misses));continue}
        misses=0;
      }
      if(!data.pending){
        var s=data.streams&&data.streams[0];
        if(!s||typeof s.url!=='string'||!/^https:\/\//i.test(s.url))return [];
        return [s];
      }
      if(!/^[a-f0-9]{48}$/.test(data.ticket||'')){data=null;await tyWait(150);continue}
      var pollStart=Date.now();
      var next=await readJSON(TY_API+'poll/'+data.ticket+'.json');
      if(next){data=next;misses=0;if(data.pending&&Date.now()-pollStart<550)await tyWait(550-(Date.now()-pollStart))}
      else {
        misses++;
        if(misses>=2){data=null;misses=0}
        await tyWait(500);
      }
    }
    var final=data&&!data.pending&&data.streams&&data.streams[0];
    return final&&typeof final.url==='string'&&/^https:\/\//i.test(final.url)?[final]:[];
  }catch(e){console.log('Tek Yayin 0.6.7 network error');return []}
}
if(typeof module!=='undefined')module.exports={getStreams:getStreams};
if(typeof globalThis!=='undefined')globalThis.getStreams=getStreams;
