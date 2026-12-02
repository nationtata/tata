"use strict";
const vm = require("node:vm");
const crypto = require("node:crypto");

const REMOTE_URL = "https://raw.githubusercontent.com/falsisdev/anthology/main/providers/anthology_m3u.js";
const REFRESH_MS = 15 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 8000;
const MAX_BYTES = 512 * 1024;
const CALL_TIMEOUT_MS = 15000;
const allowedPrefix = "https://raw.githubusercontent.com/falsisdev/anthology/main/";
const allowedHosts = new Set(["raw.githubusercontent.com", "api.themoviedb.org", "ha.vixolity.com", "pl.vixolity.com"]);
let active = null;
let etag = "";
let modified = "";
let refreshing = null;
let lastChecked = 0;
let lastError = "";
let lastUpdated = 0;

function safeTarget(input) {
  const url = new URL(String(input));
  if (url.protocol !== "https:" || url.username || url.password || url.port || !allowedHosts.has(url.hostname)) throw new Error("Anthology remote host blocked");
  if (url.hostname === "raw.githubusercontent.com" && !url.href.startsWith(allowedPrefix)) throw new Error("Anthology raw URL blocked");
  return url;
}
function limitedFetch(input, options = {}) {
  const target = safeTarget(input);
  const opts = { ...options, redirect: "error" };
  const timeout = AbortSignal.timeout(7000);
  const existing = opts.signal;
  if (existing) opts.signal = AbortSignal.any([existing, timeout]);
  else opts.signal = timeout;
  return fetch(target.href, opts);
}
function candidate(code) {
  const sandbox = {
    module: { exports: {} },
    exports: {},
    fetch: limitedFetch,
    AbortSignal,
    AbortController,
    URL,
    URLSearchParams,
    console: { warn: (...args) => console.warn("[Anthology sandbox]", ...args.slice(0, 2)) },
    setTimeout, clearTimeout, Promise,
    process: { env: { TMDB_API_KEY: process.env.TMDB_API_KEY || "" } }
  };
  const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  const helpers = {
    "../shared/quality": { sortStreamsByQuality: streams => Array.isArray(streams) ? streams.slice() : [] },
    "../shared/config": { loadConfig: async () => ({}), val: () => undefined, wrapAll: (exports, ready) => {
      const result = {};
      for (const [key, fn] of Object.entries(exports)) result[key] = typeof fn === "function"
        ? (...args) => Promise.resolve().then(ready).then(() => fn(...args)) : fn;
      return result;
    }},
    "../shared/http": { timeoutSignal: ms => AbortSignal.timeout(Math.min(7000, Math.max(100, Number(ms) || 7000))) }
  };
  sandbox.require = key => {
    if (!Object.prototype.hasOwnProperty.call(helpers, key)) throw new Error("Unexpected Anthology dependency: " + key);
    return helpers[key];
  };
  new vm.Script(code, { filename: "anthology-remote.js" }).runInContext(context, { timeout: 500 });
  const exported = sandbox.module.exports;
  if (typeof exported.getStreams !== "function") throw new Error("Missing getStreams");
  return { context, getStreams: exported.getStreams };
}
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    lastChecked = Date.now();
    const headers = {};
    if (etag) headers["If-None-Match"] = etag;
    if (modified) headers["If-Modified-Since"] = modified;
    const response = await fetch(REMOTE_URL, { headers, redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (response.status === 304 && active) { lastError = ""; return; }
    if (!response.ok) throw new Error("GitHub HTTP " + response.status);
    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_BYTES) throw new Error("Module too large");
    const code = await response.text();
    if (Buffer.byteLength(code, "utf8") > MAX_BYTES) throw new Error("Module too large");
    const next = candidate(code);
    active = next;
    etag = response.headers.get("etag") || "";
    modified = response.headers.get("last-modified") || "";
    lastUpdated = Date.now();
    lastError = "";
    console.info("[TATA Anthology] loaded", crypto.createHash("sha256").update(code).digest("hex").slice(0, 12));
  })().catch(error => {
    lastError = String(error.message || error).slice(0, 180);
    console.warn("[TATA Anthology] refresh", lastError);
  }).finally(() => { refreshing = null; });
  return refreshing;
}
const timer = setInterval(refresh, REFRESH_MS);
timer.unref?.();
refresh();

async function getAnthologyStreams(type, request) {
  if (type !== "movie" && type !== "series") return [];
  if (!active) {
    await Promise.race([refresh(), new Promise(resolve => setTimeout(resolve, 1000))]);
  }
  const instance = active;
  if (!instance) return [];
  try {
    const id = request.id;
    const args = type === "series" ? [id, "series", request.season, request.episode] : [id, "movie"];
    const response = await Promise.race([
      Promise.resolve().then(() => instance.getStreams(...args)),
      new Promise((_, reject) => { const t = setTimeout(() => reject(new Error("Search timeout")), CALL_TIMEOUT_MS); t.unref?.(); })
    ]);
    if (!Array.isArray(response)) return [];
    return response.filter(stream => {
      if (!stream || typeof stream.url !== "string") return false;
      try { const u = safeTarget(stream.url); return u.hostname === "ha.vixolity.com"; } catch { return false; }
    }).slice(0, 12).map(stream => ({
      url: stream.url,
      name: "Anthology",
      format: stream.format || "hls",
      isHls: true,
      headers: stream.headers,
      behaviorHints: stream.behaviorHints,
      subtitles: stream.subtitles
    }));
  } catch (error) {
    console.warn("[TATA Anthology] lookup", String(error.message || error).slice(0, 140));
    return [];
  }
}
function getAnthologyStatus() {
  return { ready: !!active, lastChecked, lastUpdated, lastError };
}
module.exports = { getAnthologyStreams, getAnthologyStatus };
