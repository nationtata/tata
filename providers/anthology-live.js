"use strict";

// Consume only the public, documented Stremio stream descriptors at channel-open
// time. Never resolve redirect/token URLs into a persisted playlist or fetch media.
const BASES = [
  "https://falsisdev.github.io/anthology/stremio/stream/tv/",
  "https://raw.githubusercontent.com/falsisdev/anthology/main/stremio/stream/tv/"
];
const TARGETS = Object.freeze({
  "discovery-channel": ["discoverychannel.tr", true],
  "national-geographic": ["nationalgeographic.tr", true],
  "nickelodeon": ["nickelodeon.tr", true],
  "bein-sports-1": ["beINSports1.tr", false],
  "bein-sports-2": ["beINSports2.tr", false],
  "bein-sports-3": ["beINSports3.tr", false],
  "s-sport": ["SSport.tr", false],
  "s-sport-2": ["SSport2.tr", false],
  "spor-smart": ["SmartSpor1.tr", false],
  "spor-smart-2": ["SmartSpor2.tr", false],
  "tivibu-spor-1": ["TivibuSpor1.tr", false],
  "tivibu-spor-2": ["TivibuSpor2.tr", false],
  "eurosport-1": ["EuroSport1.tr", false],
  "eurosport-2": ["EuroSport2.tr", false]
});
const targetFor = id => Object.hasOwn(TARGETS, id) ? TARGETS[id] : null;
const SAFE_HEADERS = /^(user-agent|accept|accept-language)$/i;
const AUTH_PARAM = /^(username|user|password|passwd|login|authorization|apikey|api_key)$/i;

function safeLiveUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return false;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password ||
        !/\.m3u8$/i.test(u.pathname) || u.hash) return false;
    for (const key of u.searchParams.keys()) if (AUTH_PARAM.test(key)) return false;
    const host = u.hostname.toLowerCase();
    return !(host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.startsWith("[") || /^(?:0|10|127)\./.test(host) || /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) || /^172\.(?:1[6-9]|2\d|3[01])\./.test(host));
  } catch { return false; }
}

function normalizeStreams(data, primary) {
  if (!Array.isArray(data?.streams)) return [];
  const seen = new Set(), results = [];
  for (const item of data.streams.slice(0, 24)) {
    if (!safeLiveUrl(item?.url) || seen.has(item.url)) continue;
    seen.add(item.url);
    const headers = {};
    for (const [name, value] of Object.entries({ ...(item.headers || {}), ...(item.behaviorHints?.proxyHeaders?.request || {}) })) {
      if (SAFE_HEADERS.test(name) && typeof value === "string" && value.length <= 512 && !/[\r\n]/.test(value))
        headers[name] = value;
    }
    const title = typeof item.title === "string" ? item.title.slice(0, 180) : "Canlı TV";
    const hasHeaders = Object.keys(headers).length > 0;
    results.push({ name: primary && results.length === 0 ? "Ana" : "Alternatif", title, url: item.url,
      ...(hasHeaders ? { headers } : {}),
      behaviorHints: { isLive: true, ...(hasHeaders ? { proxyHeaders: { request: headers } } : {}) }
    });
  }
  return results;
}

async function resolveAnthologyLive(id, fetchImpl = globalThis.fetch) {
  const target = targetFor(id);
  if (!target || typeof fetchImpl !== "function") return [];
  const [externalId, primary] = target;
  const path = encodeURIComponent("tv:" + externalId) + ".json?v=" + Math.floor(Date.now() / 60000);
  for (const base of BASES) {
    try {
      const response = await fetchImpl(base + path, { headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(1500) });
      if (!response.ok) continue;
      const streams = normalizeStreams(await response.json(), primary);
      if (streams.length) return streams;
    } catch { /* fallback to the other public catalog host */ }
  }
  return [];
}

function isReplacedAnthologyEntry(id, entry) {
  const target = targetFor(id);
  return !!target && (target[1] ? entry.name === "Ana" : entry.anthology === true);
}
function insertAnthologyStreams(id, existing, fresh) {
  const target = targetFor(id);
  if (!target || !fresh.length) return existing;
  if (target[1]) return [...fresh, ...existing];
  const firstAlternative = existing.findIndex(stream => stream.name !== "Ana");
  const index = firstAlternative < 0 ? existing.length : firstAlternative;
  return [...existing.slice(0, index), ...fresh, ...existing.slice(index)];
}
module.exports = { resolveAnthologyLive, isReplacedAnthologyEntry, insertAnthologyStreams, normalizeStreams, TARGETS };
