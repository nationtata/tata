"use strict";
// Izlelan repository provider bridge. The upstream manifest owns source names.
// Remote code is capability-restricted, not a security boundary: Node vm alone is not a sandbox.
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const { AsyncLocalStorage } = require("node:async_hooks");
const cheerio = require("cheerio-without-node-native");

const BASE = "https://izlelan.com/";
const REFRESH_MS = 15 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 8000;
const LOOKUP_TIMEOUT_MS = 7000;
const MAX_CODE_BYTES = 2 * 1024 * 1024;
const MAX_PARALLEL_DOWNLOADS = 4;
const INITIAL_ROSTER = [{"id":"imu","name":"Imu","path":"providers/imu.js","enabled":true,"types":["movie","tv"]},{"id":"joyboy","name":"JoyBoy","path":"providers/joyboy.js","enabled":true,"types":["movie","tv"]},{"id":"enel","name":"Enel","path":"providers/enel.js","enabled":true,"types":["movie","tv"]},{"id":"crocodile","name":"Crocodile","path":"providers/crocodile.js","enabled":true,"types":["tv"]},{"id":"xebec","name":"Xebec","path":"providers/xebec.js","enabled":true,"types":["movie"]},{"id":"shiki","name":"Shiki","path":"providers/shiki.js","enabled":true,"types":["movie","tv"]},{"id":"garp","name":"Garp","path":"providers/garp.js","enabled":true,"types":["movie"]},{"id":"ryuma","name":"Ryuma","path":"providers/ryuma.js","enabled":true,"types":["movie"]},{"id":"turkdizi","name":"TurkDizi","path":"providers/turkdizi.js","enabled":true,"types":["movie","series","tv"]},{"id":"kalgara","name":"Kalgara","path":"providers/kalgara.js","enabled":true,"types":["movie","tv"]},{"id":"garling","name":"Garling","path":"providers/garling.js","enabled":true,"types":["movie","tv"]},{"id":"shanks","name":"Shanks","path":"providers/shanks.js","enabled":true,"types":["movie","tv"]},{"id":"sengoku","name":"Sengoku","path":"providers/sengoku.js","enabled":true,"types":["tv"]},{"id":"katakuri","name":"Katakuri","path":"providers/katakuri.js","enabled":true,"types":["movie","tv"]},{"id":"mihawk","name":"Mihawk","path":"providers/mihawk.js","enabled":true,"types":["movie","tv"]},{"id":"bogard","name":"Bogard","path":"providers/bogard.js","enabled":true,"types":["movie","tv"]},{"id":"saul","name":"Saul","path":"providers/saul.js","enabled":true,"types":["tv"]},{"id":"noland","name":"Noland","path":"providers/noland.js","enabled":true,"types":["movie","tv"]},{"id":"clover","name":"Clover","path":"providers/clover.js","enabled":true,"types":["movie","tv"]},{"id":"doflamingo","name":"Doflamingo","path":"providers/doflamingo.js","enabled":true,"types":["movie","tv"]},{"id":"roger","name":"Roger","path":"providers/roger.js","enabled":true,"types":["movie","tv"]},{"id":"teach","name":"Teach","path":"providers/teach.js","enabled":true,"types":["movie","tv"]},{"id":"kuzan","name":"Kuzan","path":"providers/kuzan.js","enabled":true,"types":["movie"]},{"id":"dragon","name":"Dragon","path":"providers/dragon.js","enabled":true,"types":["movie","tv"]},{"id":"toki","name":"Toki","path":"providers/toki.js","enabled":true,"types":["movie","tv"]},{"id":"fujitora","name":"Fujitora","path":"providers/fujitora.js","enabled":true,"types":["movie","tv"]},{"id":"lili","name":"Lili","path":"providers/lili.js","enabled":true,"types":["movie","tv"]},{"id":"law","name":"Law","path":"providers/law.js","enabled":true,"types":["movie","tv"]},{"id":"kuma","name":"Kuma","path":"providers/kuma.js","enabled":true,"types":["movie","tv"]},{"id":"beckman","name":"Beckman","path":"providers/beckman.js","enabled":true,"types":["movie","tv"]},{"id":"rayleigh","name":"Rayleigh","path":"providers/rayleigh.js","enabled":true,"types":["movie","tv"]},{"id":"gorosei","name":"Gorosei","path":"providers/gorosei.js","enabled":true,"types":["movie","tv"]},{"id":"ace","name":"Ace","path":"providers/ace.js","enabled":true,"types":["movie","tv"]},{"id":"hiriluk","name":"Hiriluk","path":"providers/hiriluk.js","enabled":true,"types":["movie","tv"]},{"id":"urouge","name":"Urouge","path":"providers/urouge.js","enabled":true,"types":["movie","tv"]},{"id":"jinbe","name":"Jinbe","path":"providers/jinbe.js","enabled":true,"types":["movie","tv"]}];
const UPSTREAM_HOSTS = new Set(
  ("izlelan.com www.izlelan.com api.themoviedb.org image.tmdb.org i.ytimg.com www.youtube.com www.google.com " +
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
const EXTRA_ROSTER = [];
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
      (whitelist && !whitelist.has(host))) throw new Error("Izlelan URL rejected");
  if (host === "izlelan.com" && !url.href.startsWith(BASE))
    throw new Error("Izlelan GitHub source rejected");
  return url;
}
function limitFetch(input, options = {}) {
  const url = safeUrl(input, UPSTREAM_HOSTS);
  const scope = requestContext.getStore();
  if (scope) {
    scope.count++;
    if (scope.count > 14) return Promise.reject(new Error("Izlelan request limit"));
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
    warn: (...args) => console.warn("[Izlelan]", id, ...args.slice(0, 1)),
    error: (...args) => console.warn("[Izlelan]", id, ...args.slice(0, 1))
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
  new vm.Script(code, { filename: "izlelan/" + id + ".js" }).runInContext(context, { timeout: 1200 });
  const result = module.exports;
  if (typeof result?.getStreams !== "function" && typeof context.getStreams !== "function") throw new Error("Provider has no getStreams");
  return { getStreams: result.getStreams || context.getStreams, getCatalog: result.getCatalog, sha: createHash("sha256").update(code).digest("hex").slice(0, 12) };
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
    console.info("[TATA Izlelan] ready", id, candidate.sha);
  }).catch(e => {
    state.error = String(e.message || e).slice(0, 160);
    console.warn("[TATA Izlelan] download", id, state.error);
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
      console.warn("[TATA Izlelan] manifest", manifestError);
    }
    // Every updater keeps its last working compiled version on any error.
    await Promise.allSettled([...sourceMap.values()].filter(x => x.enabled).map(x => downloadSource(x.id)));
  })().finally(() => { updating = null; });
  return updating;
}
const refreshTimer = setInterval(refreshAll, REFRESH_MS);
refreshTimer.unref?.();
refreshAll();

function getIzlelanJobs(type) {
  const accepted = type === "movie" ? ["movie"] : ["series","tv","anime"];
  return [...sourceMap.values()].filter(source => source.enabled && 
    source.types.some(t => accepted.includes(t))).map(source => ({ id: source.id, name: source.name }));
}
function getIzlelanName(id) { return sourceMap.get(id)?.name || id; }
async function withTimeLimit(fn, maxMs = LOOKUP_TIMEOUT_MS) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error("Izlelan timeout")); }, maxMs);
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
    return actual.slice(0, 40).map(s => sanitize(s, getIzlelanName(id))).filter(s => {
      if (!s) return false;
      const key = s.url + "|" + s.name + "|" + s.quality;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 12);
  } catch (e) {
    // Provider failures are isolated from the rest of TATA's search result.
    console.warn("[TATA Izlelan] search", id, String(e.message || e).slice(0, 100));
    return [];
  }
}
function getIzlelanSourceStreams(id, type, request) {
  const source = sourceMap.get(id);
  if (!source || !source.enabled) return Promise.resolve([]);
  const args = type === "series"
    ? [request.id, "series", request.season, request.episode]
    : [request.id, "movie"];
  return invoke(id, args);
}
async function getIzlelanTvStreams(channel) { return []; }

function getIzlelanStatus() {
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
  getIzlelanJobs, getIzlelanName, getIzlelanSourceStreams, getIzlelanTvStreams, getIzlelanStatus
};
