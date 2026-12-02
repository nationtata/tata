"use strict";
// Anthology repository provider bridge. The upstream manifest owns source names.
// Remote code is capability-restricted, not a security boundary: Node vm alone is not a sandbox.
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const { AsyncLocalStorage } = require("node:async_hooks");
const cheerio = require("cheerio-without-node-native");

const BASE = "https://raw.githubusercontent.com/falsisdev/anthology/main/";
const REFRESH_MS = 15 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 8000;
const LOOKUP_TIMEOUT_MS = 7000;
const MAX_CODE_BYTES = 768 * 1024;
const MAX_PARALLEL_DOWNLOADS = 6;
const INITIAL_ROSTER = [{"id":"anthology_tv","name":"Anthology Canlı TV","path":"providers/anthology_tv.js","enabled":true,"types":["tv","channel"]},{"id":"anthology_plus","name":"Anthology+","path":"providers/anthology_plus.js","enabled":true,"types":["movie","tv","series","anime"]},{"id":"filmmodu","name":"FilmModu","path":"providers/filmmodu.js","enabled":true,"types":["movie","tv"]},{"id":"hdfilmcehennemi","name":"HDFilmCehennemi","path":"providers/hdfilmcehennemi.js","enabled":true,"types":["movie","tv"]},{"id":"hdfilmdelisi","name":"HDFilmDelisi","path":"providers/hdfilmdelisi.js","enabled":true,"types":["movie","tv"]},{"id":"hdfilmizle","name":"HDFilmİzle","path":"providers/hdfilmizle.js","enabled":true,"types":["movie","tv"]},{"id":"kultfilmler","name":"KultFilmler","path":"providers/kultfilmler.js","enabled":true,"types":["movie","tv"]},{"id":"liderfilmizle","name":"LiderFilm","path":"providers/liderfilmizle.js","enabled":true,"types":["movie","tv","series"]},{"id":"setfilmizle","name":"SetFilmİzle","path":"providers/setfilmizle.js","enabled":true,"types":["movie","tv"]},{"id":"sinemacx","name":"SinemaCX","path":"providers/sinemacx.js","enabled":true,"types":["movie","tv"]},{"id":"webteizle","name":"Webteİzle","path":"providers/webteizle.js","enabled":true,"types":["movie","tv"]},{"id":"anthology_diziler","name":"Anthology Diziler (Ulusal Ağlar)","path":"providers/anthology_diziler.js","enabled":true,"types":["movie","tv"]},{"id":"ddizi","name":"DDizi","path":"providers/ddizi.js","enabled":true,"types":["movie","tv"]},{"id":"ddizibox","name":"DDiziBox","path":"providers/ddizibox.js","enabled":true,"types":["movie","tv","series"]},{"id":"dizibak","name":"DiziBak","path":"providers/dizibak.js","enabled":true,"types":["movie","tv"]},{"id":"diziboxizle","name":"DiziBoxİzle","path":"providers/diziboxizle.js","enabled":true,"types":["movie","tv"]},{"id":"dizimom","name":"DiziMom","path":"providers/dizimom.js","enabled":true,"types":["movie","tv"]},{"id":"dizipod","name":"DiziPod","path":"providers/dizipod.js","enabled":true,"types":["tv","movie"]},{"id":"diziyou","name":"DiziYou","path":"providers/diziyou.js","enabled":true,"types":["movie","tv"]},{"id":"puhutv","name":"PuhuTV","path":"providers/puhutv.js","enabled":true,"types":["tv","movie"]},{"id":"trdiziizle","name":"TrDiziİzle","path":"providers/trdiziizle.js","enabled":true,"types":["movie","tv"]},{"id":"tvdiziler","name":"TvDiziler","path":"providers/tvdiziler.js","enabled":true,"types":["movie","tv"]},{"id":"yabancidizi","name":"YabancıDizi","path":"providers/yabancidizi.js","enabled":true,"types":["movie","tv"]},{"id":"youtube_dizifilm","name":"YouTube Dizi & Film","path":"providers/youtube_dizifilm.js","enabled":true,"types":["movie","tv","series"]},{"id":"animecix","name":"AnimeciX","path":"providers/animecix.js","enabled":true,"types":["tv","movie"]},{"id":"animeprax","name":"AnimePraX","path":"providers/animeprax.js","enabled":true,"types":["tv","movie","anime"]},{"id":"animom","name":"AniMOM","path":"providers/animom.js","enabled":true,"types":["tv","movie","anime"]},{"id":"anizium","name":"Anizium","path":"providers/anizium.js","enabled":true,"types":["tv","movie","anime"]},{"id":"anizm","name":"Anizm","path":"providers/anizm.js","enabled":true,"types":["tv","movie","anime"]},{"id":"asyaanimeleri","name":"AsyaAnimeleri","path":"providers/asyaanimeleri.js","enabled":true,"types":["tv","movie"]},{"id":"diziwatch","name":"DiziWatch","path":"providers/diziwatch.js","enabled":true,"types":["movie","tv","series","anime"]},{"id":"seicode","name":"SeiCode","path":"providers/seicode.js","enabled":true,"types":["tv","movie","anime"]},{"id":"sonanime","name":"SonAnime","path":"providers/sonanime.js","enabled":true,"types":["tv","movie"]}];
const UPSTREAM_HOSTS = new Set(
  ("raw.githubusercontent.com api.themoviedb.org image.tmdb.org i.ytimg.com www.youtube.com www.google.com " +
   "ha.vixolity.com pl.vixolity.com bysezoxexe.com vidmoly.biz ok.ru video.sibnet.ru play2.pilavyerplay.top my.mail.ru " +
   "hdfilmdelisi1.com vidmody.com player.vidmody.com sinemacc.com player.filmizle.in animecix.tv tau-video.xyz " +
   "seicode.net next.seicode.net www.mp4upload.com sonanime.com api.sonanime.com " +
   "www.filmmodu.one filmmodu.live www.hdfilmcehennemi.land hdfilmcehennemi.mobi " +
   "www.hdfilmizle.live www.hdfilmizle.to www.hdfilmizle.ink www.hdfilmizle.vip vidmoxy.net vidrame.pro " +
   "kultfilmler.net vidpapi.xyz liderfilmizle.vip play.liderfilm.cc www.setfilmizle.ltd fastplay.mom webteizle.info " +
   "www.nowtv.com.tr www.showtv.com.tr www.kanald.com.tr www.atv.com.tr www.startv.com.tr www.trt1.com.tr www.tv2.com.tr " +
   "dygvideo.dygdigital.com videojs.tmgrup.com.tr tv2vod.duhnet.tv www.ddizi.tel www.ciner.com.tr " +
   "yadi.sk twitter.com www.tabii.com www.dailymotion.com api.dailymotion.com invidious.f5.si inv.nadeko.net invidious.nerdvpn.de " +
   "ddizibox.click dizibak.net diziboxizle.com ddizimom.biz ddizimom.net pilavyerplay.top " +
   "dizipod.com player.dizipod.com diziyou.net storage.diziyou.one ksdpictures.site puhutv.com " +
   "www.trdiziizle.tv tvdiziler.tv yabancidizi.news animeprax.com diziwatch.org anizmplayer.com " +
   "animom.org hdplayersystem.com www.vidcache.net api.anizium.co anizium.co api.ani.zip kitsu.io graphql.anilist.co " +
   "cdn.anizm.net asyaanimeleri.top rumble.com ydfvfdizipanel.ru enc-dec.app vidlink.pro " +
   "kool.ws taraftarium24-246.top teletv15.top selcuksporkral4.cc alemdarsport.cfd mahsunsports63.xyz www.papazsports1040.pro " +
   "andro.evrenesoglu255.click tv-trtspor1.medya.trt.com.tr tv-trtspor2.medya.trt.com.tr " +
   "tv-trt1.medya.trt.com.tr trkvz-live.ercdn.net 1hskrdto.rocketcdn.com tv8.daioncdn.net"
  ).split(/\s+/).filter(Boolean)
);
const contexts = new Map();
const EXTRA_ROSTER = [
  { id: "sinewix", name: "SineWix", path: "providers/sinewix.js", enabled: true, types: ["movie","tv"] },
  { id: "vidlink", name: "VidLink", path: "providers/vidlink.js", enabled: true, types: ["movie","tv","series"] },
  { id: "vidmody", name: "VidMody", path: "providers/vidmody.js", enabled: true, types: ["movie","tv","series"] },
  { id: "anthology_ulusal", name: "Anthology Ulusal", path: "providers/anthology_ulusal.js", enabled: true, types: ["channel"] },
  { id: "anthology_haber", name: "Anthology Haber", path: "providers/anthology_haber.js", enabled: true, types: ["channel"] },
  { id: "anthology_spor", name: "Anthology Spor", path: "providers/anthology_spor.js", enabled: true, types: ["channel"] },
  { id: "anthology_muzik", name: "Anthology Müzik", path: "providers/anthology_muzik.js", enabled: true, types: ["channel"] },
  { id: "anthology_sinema", name: "Anthology Sinema", path: "providers/anthology_sinema.js", enabled: true, types: ["channel"] },
  { id: "anthology_belgesel_cocuk", name: "Anthology Belgesel & Çocuk", path: "providers/anthology_belgesel_cocuk.js", enabled: true, types: ["channel"] }
];
const sourceMap = new Map([...INITIAL_ROSTER, ...EXTRA_ROSTER].map(s => [s.id, s]));
const requestContext = new AsyncLocalStorage();
let updating = null;
let currentManifestAt = 0;
let manifestError = "";
let downloadCount = 0;
const downloadQueue = [];
const agentVersion = "1";

function safeUrl(value, whitelist) {
  const url = new URL(String(value));
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ||
      host.includes("..") || host.endsWith(".localhost") ||
      host.endsWith(".internal") || host.endsWith(".local") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":") ||
      (whitelist && !whitelist.has(host))) throw new Error("Anthology URL rejected");
  if (host === "raw.githubusercontent.com" && !url.href.startsWith(BASE))
    throw new Error("Anthology GitHub source rejected");
  return url;
}
function limitFetch(input, options = {}) {
  const url = safeUrl(input, UPSTREAM_HOSTS);
  const scope = requestContext.getStore();
  if (scope) {
    scope.count++;
    if (scope.count > 14) return Promise.reject(new Error("Anthology request limit"));
  }
  const signals = [AbortSignal.timeout(3500)];
  if (options.signal) signals.push(options.signal);
  if (scope?.signal) signals.push(scope.signal);
  return fetch(url.href, { ...options, redirect: "error", signal: signals.length === 1 ? signals[0] : AbortSignal.any(signals) });
}
function availableSlot(work) {
  return new Promise((resolve, reject) => {
    const execute = () => {
      downloadCount++;
      Promise.resolve().then(work).then(resolve,reject).finally(() => {
        downloadCount--;
        downloadQueue.shift()?.();
      });
    };
    if (downloadCount < MAX_PARALLEL_DOWNLOADS) execute();
    else downloadQueue.push(execute);
  });
}
function getState(id) {
  if (!contexts.has(id)) contexts.set(id, { instance: null, loading: null, etag: "", modified: "", updated: 0, checked: 0, error: "" });
  return contexts.get(id);
}
function compile(code, id) {
  const module = { exports: {} };
  const quietConsole = {
    log: () => {},
    info: () => {},
    debug: () => {},
    warn: (...args) => console.warn("[Anthology]", id, ...args.slice(0, 1)),
    error: (...args) => console.warn("[Anthology]", id, ...args.slice(0, 1))
  };
  const sandbox = {
    module, exports: module.exports,
    console: quietConsole,
    fetch: limitFetch,
    AbortController, AbortSignal, URL, URLSearchParams,
    TextDecoder, TextEncoder,
    setTimeout, clearTimeout, setInterval, clearInterval,
    atob: input => Buffer.from(String(input), "base64").toString("binary"),
    btoa: input => Buffer.from(String(input), "binary").toString("base64"),
    Buffer: Object.freeze({ from: (...args) => Buffer.from(...args), isBuffer: value => Buffer.isBuffer(value) }),
    Promise
  };
  const allowedRequire = { "cheerio-without-node-native": cheerio, "cheerio": cheerio };
  sandbox.require = moduleName => {
    if (!Object.prototype.hasOwnProperty.call(allowedRequire, moduleName)) throw new Error("External require blocked");
    return allowedRequire[moduleName];
  };
  const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  new vm.Script(code, { filename: "anthology/" + id + ".js" }).runInContext(context, { timeout: 1200 });
  const result = module.exports;
  if (typeof result?.getStreams !== "function") throw new Error("Provider has no getStreams");
  return { getStreams: result.getStreams, getCatalog: result.getCatalog, sha: createHash("sha256").update(code).digest("hex").slice(0, 12) };
}
async function downloadSource(id) {
  const source = sourceMap.get(id);
  if (!source || !/^providers\/[a-z0-9_]+\.js$/.test(source.path)) return;
  const state = getState(id);
  if (state.loading) return state.loading;
  state.loading = availableSlot(async () => {
    state.checked = Date.now();
    const headers = {};
    if (state.etag) headers["If-None-Match"] = state.etag;
    if (state.modified) headers["If-Modified-Since"] = state.modified;
    const response = await fetch(BASE + source.path, {
      headers, redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    });
    if (response.status === 304 && state.instance) { state.error = ""; return; }
    if (!response.ok) throw new Error("Module HTTP " + response.status);
    if (Number(response.headers.get("content-length") || 0) > MAX_CODE_BYTES) throw new Error("Module too big");
    const code = await response.text();
    if (Buffer.byteLength(code, "utf8") > MAX_CODE_BYTES) throw new Error("Module too big");
    const candidate = compile(code, id);
    state.instance = candidate;
    state.updated = Date.now();
    state.error = "";
    state.etag = response.headers.get("etag") || "";
    state.modified = response.headers.get("last-modified") || "";
    console.info("[TATA Anthology] ready", id, candidate.sha);
  }).catch(e => {
    state.error = String(e.message || e).slice(0, 160);
    console.warn("[TATA Anthology] download", id, state.error);
  }).finally(() => { state.loading = null; });
  return state.loading;
}
function validSource(item) {
  return item && item.enabled === true &&
    /^[a-z0-9_]+$/.test(item.id) &&
    /^providers\/[a-z0-9_]+\.js$/.test(item.filename) &&
    typeof item.name === "string" && item.name.length <= 90 &&
    Array.isArray(item.supportedTypes);
}
async function refreshAll() {
  if (updating) return updating;
  updating = (async () => {
    try {
      const response = await fetch(BASE + "manifest.json", { redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok) throw new Error("Manifest HTTP " + response.status);
      const manifest = await response.json();
      if (!Array.isArray(manifest.scrapers) || manifest.scrapers.length === 0 || manifest.scrapers.length > 100)
        throw new Error("Manifest format");
      const next = manifest.scrapers.filter(validSource);
      if (!next.length) throw new Error("Manifest has no compatible sources");
      for (const source of next) sourceMap.set(source.id, {
        id: source.id, name: source.name, path: source.filename, enabled: source.enabled, types: source.supportedTypes
      });
      currentManifestAt = Date.now();
      manifestError = "";
    } catch (error) {
      manifestError = String(error.message || error).slice(0, 160);
      console.warn("[TATA Anthology] manifest", manifestError);
    }
    // Every updater keeps its last working compiled version on any error.
    await Promise.allSettled([...sourceMap.values()].filter(x => x.enabled).map(x => downloadSource(x.id)));
  })().finally(() => { updating = null; });
  return updating;
}
const refreshTimer = setInterval(refreshAll, REFRESH_MS);
refreshTimer.unref?.();
refreshAll();

function getAnthologyJobs(type) {
  const accepted = type === "movie" ? ["movie"] : ["series","tv","anime"];
  return [...sourceMap.values()].filter(source => source.enabled && source.id !== "anthology_tv" &&
    source.types.some(t => accepted.includes(t))).map(source => ({ id: source.id, name: source.name }));
}
function getAnthologyName(id) { return sourceMap.get(id)?.name || id; }
async function withTimeLimit(fn, maxMs = LOOKUP_TIMEOUT_MS) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error("Anthology timeout")); }, maxMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([
      requestContext.run({ signal: controller.signal, count: 0 }, fn),
      timeout
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
function outputURL(url) {
  try { return safeUrl(url, null).href; } catch { return null; }
}
function sanitize(stream, name) {
  if (!stream || typeof stream !== "object") return null;
  const url = outputURL(stream.url);
  if (!url) return null;
  const rawHeaders = stream.behaviorHints?.proxyHeaders?.request || stream.headers;
  const headers = {};
  for (const [k,v] of Object.entries(rawHeaders && typeof rawHeaders === "object" ? rawHeaders : {})) {
    if (/^(?:referer|origin|user-agent|accept)$/i.test(k) && typeof v === "string" && v.length <= 400) headers[k] = v;
  }
  const subtitles = Array.isArray(stream.subtitles) ? stream.subtitles.slice(0, 16).filter(s =>
    s && typeof s.url === "string" && outputURL(s.url)).map(s => ({
      url: s.url, lang: String(s.lang || s.language || "und").slice(0,24)
    })) : [];
  return {
    name,
    url,
    description: String(stream.description || "").slice(0, 160),
    quality: String(stream.quality || "").slice(0, 80),
    title: String(stream.title || "").slice(0, 160),
    format: String(stream.format || stream.type || "").slice(0, 20),
    isHls: stream.isHls === true || /\.(m3u8)(?:$|[?#])/i.test(url),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(subtitles.length ? { subtitles } : {})
  };
}
async function invoke(id, args, maxMs = LOOKUP_TIMEOUT_MS) {
  const state = getState(id);
  if (!state.instance) await downloadSource(id);
  if (!state.instance) return [];
  try {
    const values = await withTimeLimit(() => state.instance.getStreams(...args), maxMs);
    const actual = Array.isArray(values) ? values : Array.isArray(values?.streams) ? values.streams : [];
    const seen = new Set();
    return actual.slice(0, 40).map(s => sanitize(s, getAnthologyName(id))).filter(s => {
      if (!s) return false;
      const key = s.url + "|" + s.name + "|" + s.quality;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 12);
  } catch (e) {
    // Provider failures are isolated from the rest of TATA's search result.
    console.warn("[TATA Anthology] search", id, String(e.message || e).slice(0, 100));
    return [];
  }
}
function getAnthologySourceStreams(id, type, request) {
  const source = sourceMap.get(id);
  if (!source || !source.enabled || id === "anthology_tv") return Promise.resolve([]);
  const args = type === "series"
    ? [request.id, "series", request.season, request.episode]
    : [request.id, "movie"];
  return invoke(id, args);
}
async function getAnthologyTvStreams(channel) {
  if (!channel?.name) return [];
  const sources = [...sourceMap.values()].filter(source => source.enabled &&
    (source.id === "anthology_tv" || source.types.includes("channel")));
  const matches = await Promise.allSettled(sources.map(source => invoke(source.id,
    [{ id: "tv:" + channel.name, name: channel.name, type: "tv" }], 6000)));
  return matches.flatMap(result => result.status === "fulfilled" ? result.value : []);
}
function getAnthologyStatus() {
  const states = [...sourceMap.values()].map(s => {
    const state = getState(s.id);
    return { id: s.id, name: s.name, ready: !!state.instance, updated: state.updated, error: state.error };
  });
  return {
    manifestUpdated: currentManifestAt, manifestError, total: states.length,
    ready: states.filter(s => s.ready).length, sources: states
  };
}
module.exports = {
  getAnthologyJobs, getAnthologyName, getAnthologySourceStreams, getAnthologyTvStreams, getAnthologyStatus
};
