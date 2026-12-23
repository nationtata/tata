"use strict";

// Only URLs explicitly published by these broadcaster pages are eligible.
// No token generation, cookies, access-control workarounds, or stream proxying.
const CHANNELS = {
  "atv": { page: "https://www.atv.com.tr/canli-yayin", origins: {
    "trkvz.daioncdn.net": /^\/atv\/atv(?:_1080p|_720p|_480p|_360p)?\.m3u8$/
  }},
  "now": { page: "https://www.nowtv.com.tr/canli-yayin", origins: {
    "nowtv.daioncdn.net": /^\/nowtv\/nowtv(?:_1080p|_720p|_480p|_360p)?\.m3u8$/,
    "nowtv-live-ad.ercdn.net": /^\/nowtv\/(?:playlist|nowtv(?:_1080p|_720p|_480p|_360p)?)\.m3u8$/
  }},
  "show": { page: "https://www.showtv.com.tr/canli-yayin", origins: {
    "ciner.daioncdn.net": /^\/showtv\/showtv(?:_1080p|_720p|_480p|_360p)?\.m3u8$/,
    "ciner-erstreamer-live.ercdn.net": /^\/hls\/showtv\/index\.m3u8$/
  }},
  "beyaz": { page: "https://m.beyaztv.com.tr/canli-yayin/", origins: {
    "beyaztv.daioncdn.net": /^\/beyaztv\/beyaztv(?:_1080p|_720p|_480p|_360p)?\.m3u8$/,
    "beyaztv-live.daioncdn.net": /^\/beyaztv\/beyaztv(?:_1080p|_720p|_480p|_360p)?\.m3u8$/
  }},
  "minika-go": { page: "https://www.minikago.com.tr/webtv/canli-yayin", origins: {
    "trkvz.daioncdn.net": /^\/minikago\/minikago(?:_1080p|_720p|_480p|_360p)?\.m3u8$/
  }},
  "minika-cocuk": { page: "https://www.minikacocuk.com.tr/webtv/canli-yayin", origins: {
    "trkvz.daioncdn.net": /^\/minikago_cocuk\/minikago_cocuk(?:_1080p|_720p|_480p|_360p)?\.m3u8$/
  }},
  "tlc": { page: "https://www.tlctv.com.tr/canli-izle", origins: {
    "dogus.daioncdn.net": /^\/tlc\/tlc(?:_1080p|_720p|_480p|_360p)?\.m3u8$/
  }},
  "dmax": { page: "https://www.dmax.com.tr/canli-izle", origins: {
    "dogus.daioncdn.net": /^\/dmax\/dmax(?:_1080p|_720p|_480p|_360p)?\.m3u8$/
  }}
};

function extractCandidates(id, html, now = Date.now()) {
  const config = CHANNELS[id];
  if (!config || typeof html !== "string") return [];
  const normalized = html.replace(/&amp;/g, "&")
    .replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
  const urls = [...normalized.matchAll(/https:\/\/[^'"\s<>\\]+?\.m3u8(?:\?[^'"\s<>\\]*)?/gi)].map(m => m[0]);
  const result = new Set();
  for (const candidate of urls) {
    try {
      const url = new URL(candidate);
      const allowed = config.origins[url.host];
      if (!(allowed instanceof RegExp) || url.protocol !== "https:" ||
          url.username || url.password || url.hash || !allowed.test(url.pathname)) continue;
      if (url.searchParams.has("ip")) continue;
      const expiry = url.searchParams.get("e") || url.searchParams.get("ex");
      if (expiry && (!/^\d+$/.test(expiry) || Number(expiry) * 1000 <= now + 60000)) continue;
      if (url.searchParams.has("st") && !expiry) continue;
      result.add(url.href);
    } catch {}
  }
  return [...result];
}

async function boundedText(response, maxBytes) {
  if (!response.ok) return null;
  const len = Number(response.headers?.get("content-length"));
  if (Number.isFinite(len) && len > maxBytes) return null;
  if (!response.body?.getReader) {
    const text = await response.text();
    return Buffer.byteLength(text) <= maxBytes ? text : null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel(); return null; }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { reader.releaseLock(); }
}

async function resolveOfficialLive(id, { fetchImpl = globalThis.fetch, now = Date.now(), timeoutMs = 15000 } = {}) {
  const config = CHANNELS[id];
  if (!config) return null;
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const page = await fetchImpl(config.page, { redirect: "error", signal, headers: { accept: "text/html" } });
    const html = await boundedText(page, 2500000);
    if (!html) return null;
    const candidates = extractCandidates(id, html, now).slice(0, 4);
    for (const url of candidates) {
      try {
        const response = await fetchImpl(url, { redirect: "error", signal, headers: { accept: "application/vnd.apple.mpegurl, application/x-mpegURL, */*" } });
        const manifest = await boundedText(response, 1000000);
        if (!manifest || !manifest.trimStart().startsWith("#EXTM3U") ||
            /#EXT-X-(?:SESSION-)?KEY:[^\r\n]*METHOD=(?!NONE(?:,|$))/i.test(manifest) ||
            /#EXT-X-ENDLIST\b/.test(manifest) ||
            !/^[^#\s][^\r\n]*$/m.test(manifest)) continue;
        // Return the exact published HLS URL, never proxy media or synthesize a token.
        return url;
      } catch {
        if (signal.aborted) break;
      }
    }
  } catch {}
  return null;
}

module.exports = { extractCandidates, resolveOfficialLive };
