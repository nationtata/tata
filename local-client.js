// Tek Yayın 0.7.1 -- experimental native-provider execution.
// No provider metadata credentials or settings are sent to the composer.
(function(){
 var nativeGet=module.exports.getStreams;
 TY_GLOBAL.TY_LOCAL=true;
 TY_GLOBAL.TY_VERIFY_CHILD=true;
 TY_GLOBAL.TY_SCAN_MS=26000;
 async function localGet(id,type,season,episode){
   if(type==='channel'||id&&typeof id==='object'&&id.type==='channel')return TY_LEGACY_CHANNEL(id,type,season,episode);
   var args=tyParse(id,type,season,episode);
   if(!args)return [];
   TY_GLOBAL.TY_ORIGINAL_LANG='';
   TY_PROBES.clear();TY_PROBE_OK.clear();
   var identity=TY_LOCAL_IDENTITY(args);
   TY_GLOBAL.TY_IDENTITY_CHECK=(provider,s)=>{
     try{s._tyIdentityRank=identity.classify(provider,s).status==='verified'?2:1;return identity.verify(provider,s)}
     catch(e){console.log('Tek Yayın: candidate validation error');return false}
   };
   TY_GLOBAL.TY_IDENTITY_PRECHECK=(provider,s)=>{try{return identity.accepts(provider,s)}catch(e){return false}};
   TY_GLOBAL.TY_LOCAL_RECORD=async(provider,url,opts,response)=>{
     if(!response?.ok)return;
     var target;try{target=new URL(String(response.url||url))}catch{return}
     var ct=String(response.headers?.get?.('content-type')||'');
     if(target.hostname!=='api.themoviedb.org'&&!/json|html|m3u8|mpegurl|xml/i.test(ct))return;
     var copy=typeof response.clone==='function'?response.clone():response;
     var body=await copy.text();if(typeof body!=='string'||body.length>350000)return;
     identity.record(provider,String(url),String(response.url||url),{length:body.length,toString:()=>body},response.status||200,typeof opts.body==='string'?opts.body:undefined);
     if(target.hostname==='api.themoviedb.org'){
       try{
         var m=JSON.parse(body),p=target.pathname.split('/').filter(Boolean);
         if(p[0]==='3'&&p[1]===args[1]&&String(p[2])===identity.target.tmdb&&p.length===3&&String(m.id)===identity.target.tmdb&&/^[a-z]{2}$/.test(m.original_language))TY_GLOBAL.TY_ORIGINAL_LANG=m.original_language;
         if(p[1]==='find'&&identity.target.tmdb){
           var hit=(args[1]==='tv'?m.tv_results:m.movie_results)?.find(x=>String(x.id)===identity.target.tmdb);
           if(hit&&/^[a-z]{2}$/.test(hit.original_language))TY_GLOBAL.TY_ORIGINAL_LANG=hit.original_language;
         }
       }catch{}
     }
   };
   // Start metadata-only HLS inspections during collection. The final
   // inventory, not the first response, determines the profile.
   var attempted=new Set(),running=new Set(),latest=[];
   function pump(){
     var options=tyUnique(latest.filter(tyHls),s=>s.url+'|'+tyHeaderKey(s)).sort(tyCompare);
     for(var s of options){
       if(running.size>=6)break;
       var key=s.url+'|'+tyHeaderKey(s);
       if(attempted.has(key))continue;
       attempted.add(key);running.add(key);
       let k=key;
       tyProbeHls(s).catch(()=>{}).finally(()=>{running.delete(k);pump()});
     }
   }
   TY_GLOBAL.TY_PROGRESS=rows=>{latest=rows.slice();pump()};
   try{
     var rows=await nativeGet.apply(null,args);
     return rows.slice(0,1).map(s=>({
       name:'Tek Yayın',title:'Tek Yayın',provider:'tek_yayin_nationtata',url:s.url,
       headers:tyHeaders(s),type:tyHls(s)?'hls':undefined,
       subtitles:(s.subtitles||[]).map(t=>({url:t.url,language:'tr',name:t.name||'Türkçe',headers:t.headers||{}}))
     }));
   }finally{
     latest=[];TY_GLOBAL.TY_PROGRESS=undefined;TY_GLOBAL.TY_LOCAL_RECORD=undefined;
   }
 }
 module.exports.getStreams=localGet;
 TY_GLOBAL.getStreams=localGet;
})();
