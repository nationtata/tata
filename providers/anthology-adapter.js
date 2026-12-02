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
const searches = new Map();
const MAX_SEARCHES = 80;
const COMPLETED_TTL_MS = 40000;
const RUNNING_TTL_MS = 140000;
const DEFAULT_WAIT_MS = 25000;
const DEFAULT_PROVIDER_TIMEOUT_MS = 90000;
let lastSearch = null;

function boundedEnv(name, fallback, min, max) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

function getModule(provider) {
  if (loaded.has(provider.id)) return loaded.get(provider.id);
  let mod = null;
  try {
    mod = require(provider.path);
    if (!mod || typeof mod.getStreams !== "function") {
      console.warn("[TATA Anthology]", provider.id, "getStreams unavailable");
      mod = null;
    }
  } catch (error) {
    console.warn("[TATA Anthology]", provider.id, "load error:", error.message);
  }
  loaded.set(provider.id, mod);
  return mod;
}

function parseId(type, id) {
  if (type !== "movie" && type !== "series") return null;
  const match = /^((?:tmdb:)?[1-9]\d{0,9}|tt\d{5,12})(?::(\d{1,3}):(\d{1,4}))?$/i.exec(String(id || ""));
  if (!match || (type === "series" && !match[2]) || (type === "movie" && match[2])) return null;
  return {
    id: match[1],
    type,
    season: Number(match[2]) || 1,
    episode: Number(match[3]) || 1
  };
}

async function resolveId(query) {
  const raw = query.id.replace(/^tmdb:/i, "");
  if (!/^tt\d+$/i.test(raw) || !process.env.TMDB_API_KEY) return raw;
  try {
    const url = "https://api.themoviedb.org/3/find/" + encodeURIComponent(raw) +
      "?api_key=" + encodeURIComponent(process.env.TMDB_API_KEY) +
      "&external_source=imdb_id";
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!response.ok) return raw;
    const data = await response.json();
    const item = data[query.type === "movie" ? "movie_results" : "tv_results"]?.[0];
    return item?.id ? String(item.id) : raw;
  } catch {
    return raw;
  }
}

// Preserve every stream supported by the Stremio/Nuvio schema: not just url.
// Keep quality, subtitles, proxy headers, provider metadata and individual links.
function mapStream(item, provider) {
  const stream = typeof item === "string" ? { url: item } : item;
  if (!stream || typeof stream !== "object") return null;
  if (!stream.url && !stream.ytId && !stream.externalUrl && !stream.infoHash) return null;
  return {
    ...stream,
    ...(stream.name && stream.name !== provider.name ? { sourceTitle: stream.sourceTitle || stream.name } : {}),
    name: provider.name,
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

function takeStreams(output) {
  if (Array.isArray(output)) return output;
  if (Array.isArray(output?.streams)) return output.streams;
  if (Array.isArray(output?.data?.streams)) return output.data.streams;
  return [];
}

function limitPromise(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("provider-timeout")), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of searches) {
    const ttl = entry.done ? COMPLETED_TTL_MS : RUNNING_TTL_MS;
    if (now - (entry.completedAt || entry.startedAt) > ttl) searches.delete(key);
  }
  while (searches.size > MAX_SEARCHES) {
    const completed = [...searches].find(([, entry]) => entry.done);
    searches.delete(completed ? completed[0] : searches.keys().next().value);
  }
}

function createSearch(query, key) {
  const entry = {
    key,
    type: query.type,
    startedAt: Date.now(),
    completedAt: 0,
    done: false,
    results: [],
    pending: new Set(providers.map(provider => provider.id)),
    providers: new Map(),
    promise: null
  };
  searches.set(key, entry);
  lastSearch = entry;
  entry.promise = (async () => {
    try {
      const resolvedId = await resolveId(query);
      const mediaType = query.type === "series" ? "tv" : "movie";
      await Promise.allSettled(providers.map(async provider => {
        const started = Date.now();
        let state = "ok";
        let count = 0;
        try {
          const mod = getModule(provider);
          if (!mod) {
            state = "load-failed";
            return;
          }
          const output = await limitPromise(
            Promise.resolve().then(() =>
              mod.getStreams(resolvedId, mediaType, query.season, query.episode)
            ),
            boundedEnv("ANTHOLOGY_PROVIDER_TIMEOUT_MS", DEFAULT_PROVIDER_TIMEOUT_MS, 1000, 120000)
          );
          const streams = takeStreams(output);
          for (const item of streams) {
            const mapped = mapStream(item, provider);
            if (mapped) {
              entry.results.push(mapped);
              count++;
            }
          }
          // Do not deduplicate URLs between providers: each provider gets its own card.
        } catch (error) {
          state = error.message === "provider-timeout" ? "timeout" : "error";
          console.warn("[TATA Anthology]", provider.id, state, error.message);
        } finally {
          entry.pending.delete(provider.id);
          entry.providers.set(provider.id, {
            state, count, ms: Date.now() - started
          });
        }
      }));
    } catch (error) {
      console.warn("[TATA Anthology] request error", error.message);
    } finally {
      entry.done = true;
      entry.completedAt = Date.now();
      const successful = [...entry.providers.values()].filter(item => item.count > 0);
      const errors = [...entry.providers].filter(([, item]) => item.state !== "ok").map(([name]) => name);
      console.info("[TATA Anthology] completed", JSON.stringify({
        type: entry.type,
        total: entry.results.length,
        sourcesWithResults: successful.length,
        failed: errors,
        elapsedMs: entry.completedAt - entry.startedAt
      }));
    }
  })();
  return entry;
}

async function waitForSearch(entry, waitMs) {
  if (entry.done) return;
  let timer;
  try {
    await Promise.race([
      entry.promise,
      new Promise(resolve => { timer = setTimeout(resolve, waitMs); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function getAnthologyStreams(type, id) {
  const query = parseId(type, id);
  if (!query) return [];
  pruneCache();
  const key = type + ":" + id;
  const entry = searches.get(key) || createSearch(query, key);
  // Nuvio reads the stream list only once. Wait long enough for slow providers,
  // while retaining late results for the next request to the same content.
  await waitForSearch(entry,
    boundedEnv("ANTHOLOGY_WAIT_MS", DEFAULT_WAIT_MS, 1000, 28000));
  if (!entry.done) {
    console.info("[TATA Anthology] response-before-complete", JSON.stringify({
      type, sourcesPending: entry.pending.size,
      streams: entry.results.length,
      elapsedMs: Date.now() - entry.startedAt
    }));
  }
  return entry.results.slice();
}

function getAnthologyProviderStatus() {
  return {
    selected: providers.length,
    loaded: [...loaded.values()].filter(Boolean).length,
    failed: [...loaded.entries()].filter(([, mod]) => !mod).map(([id]) => id),
    cachedSearches: searches.size,
    lastSearch: lastSearch && {
      type: lastSearch.type,
      complete: lastSearch.done,
      pending: [...lastSearch.pending],
      streamCount: lastSearch.results.length,
      sources: Object.fromEntries(lastSearch.providers)
    }
  };
}

module.exports = { getAnthologyStreams, getAnthologyProviderStatus };
