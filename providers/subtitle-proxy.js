"use strict";

// Source-scoped subtitle gateway: only opaque IDs registered by a Law stream
// can be fetched. Clients cannot supply an arbitrary upstream URL.
const { randomBytes } = require("node:crypto");
const { requestMedia } = require("./stream-metadata");

const records = new Map();
const MAX_RECORDS = 1024;
const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SUBTITLE_BYTES = 1024 * 1024;

function prune() {
  const now = Date.now();
  for (const [id, item] of records) {
    if (item.expires <= now) records.delete(id);
  }
  while (records.size >= MAX_RECORDS) {
    records.delete(records.keys().next().value);
  }
}

function subtitleBase() {
  try {
    const external = new URL(process.env.RENDER_EXTERNAL_URL || "https://tata-d692.onrender.com");
    if (external.protocol === "https:" && !external.username && !external.password)
      return external.origin;
  } catch {}
  return "https://tata-d692.onrender.com";
}

function register(track, inheritedHeaders) {
  if (!track || typeof track.url !== "string" || !/^https?:\/\//i.test(track.url)) return track;
  const id = randomBytes(18).toString("hex");
  const headers = { ...(inheritedHeaders || {}), ...(track.headers || {}) };
  prune();
  records.set(id, { url: track.url, headers, type: track.type, expires: Date.now() + TTL_MS });
  // Keep the original subtitle URL and headers server-side; Nuvio only needs
  // the HTTPS WebVTT URL, language, and track ID.
  const rewritten = { ...track, url: subtitleBase() + "/subtitle-proxy/" + id + ".vtt", type: "vtt" };
  delete rewritten.headers;
  return rewritten;
}

function sharedTracks(streams) {
  const tracks = [];
  const seen = new Set();
  for (const stream of streams) {
    for (const track of stream.subtitles || []) {
      if (!track?.url || !/^https?:\/\//i.test(track.url)) continue;
      const headers = {...(stream.behaviorHints?.proxyHeaders?.request || {}), ...(track.headers || {})};
      const lang = String(track.lang || track.language || "und");
      const key = JSON.stringify([track.url, lang, headers]);
      if (seen.has(key)) continue;
      seen.add(key);
      const provider = String(stream.name || "TATA");
      tracks.push(register({...track, lang, id: provider + ":" + tracks.length, headers}, {}));
    }
  }
  return tracks;
}
function proxyLawStream(stream) {
  return {...stream, subtitles: sharedTracks([stream])};
}
function proxyLawResourceTracks(tracks) {
  return tracks.map(track => register(track, {}));
}

function asWebVtt(buffer) {
  if (!buffer || !buffer.length || buffer.length >= MAX_SUBTITLE_BYTES) return null;
  const body = buffer.toString("utf8").replace(/^\uFEFF/, "").trimStart();
  if (body.includes("\u0000") || /^\s*</.test(body)) return null;
  if (/^WEBVTT(?:[ \t][^\r\n]*)?(?:\r?\n|$)/.test(body)) return body;
  // SubRip timestamps are converted to WebVTT, keeping all cues and text.
  if (/\d{2}:\d{2}:\d{2},\d{3}\s*-->/.test(body)) {
    return "WEBVTT\n\n" + body.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  }
  return null;
}


async function hlsToVtt(url,headers,deadline) {
  // Segment-based HLS subtitles are aggregated into one playable VTT document.
  const manifest=await requestMedia(url,headers,{maxBytes:262144,deadline});
  if(manifest.status!=="valid")return null;
  const body=manifest.buffer.toString("utf8");
  if(!/^\s*#EXTM3U/.test(body))return null;
  const base=manifest.finalUrl||url,lines=body.split(/\r?\n/);
  const urls=[];let encrypted=false;
  for(const line of lines){
    if(/^#EXT-X-KEY:/i.test(line)&&!/METHOD=NONE(?:,|$)/i.test(line))encrypted=true;
    if(!line||line.startsWith("#"))continue;
    try{const part=new URL(line.trim(),base);if(part.protocol==="https:"&&/\.vtt(?:[?#]|$)/i.test(part.href))urls.push(part.href);}catch{}
  }
  if(encrypted||!urls.length||urls.length>60)return null;
  // Live and oversized playlists cannot be safely exposed as a static track.
  const chunks=[];let total=0;
  for(const part of urls){
    if(Date.now()>=deadline)return null;
    const res=await requestMedia(part,headers,{maxBytes:65536,deadline});
    if(res.status!=="valid")return null;
    const vtt=asWebVtt(res.buffer);
    if(!vtt)return null;
    total+=vtt.length;
    if(total>MAX_SUBTITLE_BYTES)return null;
    chunks.push(vtt.replace(/^WEBVTT[^\r\n]*(?:\r?\n)+/,"").trim());
  }
  // Discontinuities and timestamp offsets need a dedicated timeline mapper.
  if(/#EXT-X-DISCONTINUITY|#EXT-X-MAP:|#EXT-X-PROGRAM-DATE-TIME:/i.test(body))return null;
  return "WEBVTT\n\n"+chunks.join("\n\n");
}

async function serveSubtitle(req, res) {
  const entry = records.get(req.params.id);
  if (!entry || entry.expires <= Date.now()) return res.sendStatus(404);
  try {
    // requestMedia pins public DNS addresses, rejects credentials/private hosts,
    // bounds redirects, read size and timeout, and uses safe provider headers.
    const deadline = Date.now() + 5500;
    const response = entry.type === "hls-vtt" ? null : await requestMedia(entry.url, entry.headers, {
      maxBytes: MAX_SUBTITLE_BYTES, deadline
    });
    if (entry.type !== "hls-vtt" && response.status !== "valid") {
      console.warn("[TATA subtitle gateway] upstream-unavailable", response.status);
      return res.sendStatus(502);
    }
    const vtt = entry.type === "hls-vtt" ? await hlsToVtt(entry.url,entry.headers,deadline) : asWebVtt(response.buffer);
    if (!vtt) {
      console.warn("[TATA subtitle gateway] unsupported-or-truncated-subtitle");
      return res.sendStatus(502);
    }
    res.setHeader("Content-Type", "text/vtt; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=120");
    return res.send(vtt);
  } catch {
    console.warn("[TATA subtitle gateway] fetch-error");
    return res.sendStatus(502);
  }
}

module.exports = { sharedTracks, proxyLawStream, proxyLawResourceTracks, serveSubtitle, asWebVtt };
