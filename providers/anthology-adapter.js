"use strict";
/**
 * TATA 0.2.7 compatibility adapter.
 * The Anthology 1.8.45 provider files under anthology/providers are untouched.
 * Live TV provider modules are intentionally never loaded.
 */
const path = require("path");
const manifest = require("../anthology/manifest.json");

const IDS = [
  "anthology_plus",
  "filmmodu",
  "hdfilmcehennemi",
  "hdfilmdelisi",
  "hdfilmizle",
  "kultfilmler",
  "liderfilmizle",
  "setfilmizle",
  "sinemacx",
  "webteizle",
  "anthology_diziler",
  "ddizi",
  "ddizibox",
  "dizibak",
  "diziboxizle",
  "dizimom",
  "dizipod",
  "diziyou",
  "puhutv",
  "trdiziizle",
  "tvdiziler",
  "yabancidizi",
  "youtube_dizifilm",
  "animecix",
  "animeprax",
  "animom",
  "anizium",
  "anizm",
  "asyaanimeleri",
  "diziwatch",
  "seicode",
  "sonanime",
  "sinewix",
  "vidlink",
  "vidmody",
  "anthology_m3u"
];
const EXTRA_NAMES = {
  sinewix: "Sinewix", vidlink: "Vidlink", vidmody: "Vidmody",
  anthology_m3u: "Anthology M3U"
};
const catalog = new Map(manifest.scrapers.map(item => [item.id, item]));
const providers = IDS.map(id => ({
  id,
  name: catalog.get(id)?.name || EXTRA_NAMES[id] || id,
  path: path.join(__dirname, "../anthology/providers", id + ".js")
}));
const loaded = new Map();
const inFlight = new Map();

function getModule(provider) {
  if (loaded.has(provider.id)) return loaded.get(provider.id);
  let mod = null;
  try {
    mod = require(provider.path);
    if (!mod || typeof mod.getStreams !== "function") {
      console.warn("[Anthology]", provider.id, "getStreams missing");
      mod = null;
    }
  } catch (error) {
    console.warn("[Anthology]", provider.id, "load:", error.message);
  }
  loaded.set(provider.id, mod);
  return mod;
}

function parseId(type, id) {
  if (type !== "movie" && type !== "series") return null;
  const match = /^((?:tmdb:)?[1-9]\d{0,9}|tt\d{5,12})(?::(\d{1,3}):(\d{1,4}))?$/i.exec(String(id || ""));
  if (!match || (type === "series" && !match[2]) || (type === "movie" && match[2])) return null;
  return { id: match[1], type, season: Number(match[2]) || 1, episode: Number(match[3]) || 1 };
}

async function resolveId(query) {
  const raw = query.id.replace(/^tmdb:/i, "");
  if (!raw.startsWith("tt")) return raw;
  if (!process.env.TMDB_API_KEY) return raw;
  try {
    const url = "https://api.themoviedb.org/3/find/" + encodeURIComponent(raw) +
      "?api_key=" + encodeURIComponent(process.env.TMDB_API_KEY) +
      "&external_source=imdb_id";
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!response.ok) return raw;
    const data = await response.json();
    const item = data[query.type === "movie" ? "movie_results" : "tv_results"]?.[0];
    return item?.id ? String(item.id) : raw;
  } catch { return raw; }
}

function mapStream(stream, provider) {
  if (!stream || typeof stream !== "object") return null;
  if (!stream.url && !stream.ytId) return null;
  const name = provider.name;
  return {
    ...stream,
    ...(stream.name && stream.name !== name ? { sourceTitle: stream.name } : {}),
    name,
    ...(stream.headers && !stream.behaviorHints?.proxyHeaders?.request ? {
      behaviorHints: {
        ...(stream.behaviorHints || {}),
        proxyHeaders: {
          ...(stream.behaviorHints?.proxyHeaders || {}),
          request: stream.headers
        }
      }
    } : {})
  };
}

async function search(type, id) {
  const query = parseId(type, id);
  if (!query) return [];
  const resolvedId = await resolveId(query);
  const mediaType = type === "series" ? "tv" : "movie";
  const results = [];
  const tasks = providers.map(async provider => {
    const mod = getModule(provider);
    if (!mod) return;
    try {
      // Call Anthology's native interface verbatim; no scraper changes.
      const output = await mod.getStreams(resolvedId, mediaType, query.season, query.episode);
      const streams = Array.isArray(output) ? output : Array.isArray(output?.streams) ? output.streams : [];
      for (const stream of streams) {
        const mapped = mapStream(stream, provider);
        if (mapped) results.push(mapped);
      }
    } catch (error) {
      console.warn("[Anthology]", provider.id, "search:", error.message);
    }
  });

  const budget = Math.min(30000, Math.max(1000, Number(process.env.ANTHOLOGY_SEARCH_MS) || 6000));
  let timer;
  try {
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise(resolve => { timer = setTimeout(resolve, budget); })
    ]);
  } finally { clearTimeout(timer); }
  // Copy the result: slow tasks may still finish, but cannot mutate this response.
  return results.slice();
}

async function getAnthologyStreams(type, id) {
  const key = type + ":" + id;
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = search(type, id).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

function getAnthologyProviderStatus() {
  return { selected: providers.length, loaded: [...loaded.values()].filter(Boolean).length,
    failed: [...loaded.entries()].filter(([,mod]) => !mod).map(([id]) => id) };
}

module.exports = { getAnthologyStreams, getAnthologyProviderStatus };
