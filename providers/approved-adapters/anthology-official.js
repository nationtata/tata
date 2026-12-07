"use strict";
// Based on the official broadcaster discovery approach of Anthology 1.8.45.
// Only public Show TV episode HTML and its directly embedded public HLS are used.
// No private API keys, unofficial intermediaries, authentication or access overrides.
const BASE="https://www.showtv.com.tr";
function canonicalListing(html,show) {
 if(!/^[a-z0-9-]+$/.test(show))return null;
 return html.match(new RegExp("/dizi/tanitim/"+show+"/\\d+","i"))?.[0]||null;
}
function slug(value) {
  return String(value||"").toLocaleLowerCase("tr").replace(/ı/g,"i").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
}
function findEpisode(listing,show,season,episode) {
  if(!/^[a-z0-9-]+$/.test(show))return null;
  const re=new RegExp("/dizi/tum_bolumler/"+show+"(?:-sezon-(\\d+))?-bolum-(\\d+)-izle/\\d+","gi");
  for(const m of listing.matchAll(re)) if(Number(m[1]||1)===season&&Number(m[2])===episode)return m[0];
  return null;
}
function embeddedHls(html) {
  // Parse the broadcaster's own player data, not arbitrary links in the page.
  const match=html.match(/data-hope-video=(["'])([\s\S]*?)\1/i);
  if(!match)return [];
  try {
    const data=JSON.parse(match[2].replace(/&quot;/g,'"').replace(/&#34;/g,'"').replace(/&amp;/g,"&"));
    const media=data?.media?.m3u8;
    if(!Array.isArray(media))return [];
    return [...new Set(media.map(x=>typeof x==="string"?x:x?.src).filter(x=>{
      try{const u=new URL(x);return u.protocol==="https:"&&!u.username&&!u.password&&u.hostname==="vmcdn.ciner.com.tr"&&/\.m3u8$/i.test(u.pathname);}catch{return false;}
    }))];
  }catch{return [];}
}
async function getStreams(id,type,season,episode) {
  if(type!=="tv"||!process.env.TMDB_API_KEY||!Number.isInteger(season)||season<1||!Number.isInteger(episode)||episode<1)return [];
  // Only use the service owner's own TMDB credentials.
  const deadline=Date.now()+3800;
  const get=async url=>{
    const remaining=deadline-Date.now();
    if(remaining<=0)return null;
    const r=await fetch(url,{signal:AbortSignal.timeout(remaining),redirect:"error"});
    return r.ok?r:null;
  };
  try{
    let numeric=String(id);
    const key=encodeURIComponent(process.env.TMDB_API_KEY);
    if(/^tt\d+$/.test(numeric)){
      const found=await get("https://api.themoviedb.org/3/find/"+numeric+"?external_source=imdb_id&api_key="+key);
      numeric=String((await found?.json())?.tv_results?.[0]?.id||"");
    }
    if(!/^[1-9]\d{0,9}$/.test(numeric))return [];
    const meta=await get("https://api.themoviedb.org/3/tv/"+numeric+"?api_key="+key+"&language=tr-TR");
    const info=await meta?.json();
    if(info?.original_language!=="tr"||!info.networks?.some(x=>/^\s*show\s*tv\s*$/i.test(x.name)))return [];
    const show=slug(info.original_name||info.name);
    if(!show)return [];
    // Current broadcaster pages require a canonical numeric show identifier.
    const home=await get(BASE+"/");
    const listing=canonicalListing((await home?.text())||"",show);
    const paths=[...(listing?[listing]:[]),"/dizi/tanitim/"+show,"/kanal/dizi/tum_bolumler/"+show];
    const listings=await Promise.allSettled(paths.map(async path=>(await get(BASE+path))?.text()));
    const path=listings.filter(x=>x.status==="fulfilled"&&typeof x.value==="string").map(x=>findEpisode(x.value,show,season,episode)).find(Boolean);
    if(!path)return [];
    const page=await get(BASE+path);
    const body=await page?.text();
    return body?embeddedHls(body).map(url=>({url,format:"hls"})):[];
  }catch{return [];}
}
module.exports={getStreams,slug,findEpisode,embeddedHls,canonicalListing};
