"use strict";
// Existing curated official catalog; no extraction of YouTube video files.
const { getCuratedYouTube } = require("./vod");
async function lookup(type,id,signal) {
  if (signal.aborted) return [];
  const rows=await getCuratedYouTube(type,id);
  return signal.aborted ? [] : rows.filter(x=>/^[A-Za-z0-9_-]{11}$/.test(x.ytId||"")).map(x=>({kind:"youtube",ytId:x.ytId}));
}
module.exports={lookup};
