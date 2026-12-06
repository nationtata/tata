"use strict";
// Index the repo-local lists/film-dizi.m3u.gz into TATA's VOD search as FULL.
// No network fetch: file is read from the deployed repository directory.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { Worker, isMainThread, parentPort } = require("node:worker_threads");
const { playlistSubtitles } = require("./m3u-subtitles");
const { titleKey } = require("./playlist");

function safeVideoUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !url.hostname.includes(".") || /^(localhost|.*\.localhost)$/i.test(url.hostname))
    return null;
  const ip = url.hostname.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ip) {
    const [a,b,c] = ip.slice(1).map(Number);
    if (a===0 || a===10 || a===127 || a>=224 || a===169&&b===254 ||
        a===172&&b>=16&&b<=31 || a===192&&(b===168||b===0||b===2) ||
        a===100&&b>=64&&b<=127 || a===198&&(b===18||b===19))
      return null;
  }
  return url;
}

function indexLocalM3U(text) {
  const index = new Map();
  let pending;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) {
      const title = line.replace(/^#EXTINF:(?:"[^"]*"|[^,])*,/, "").trim();
      const group = line.match(/\bgroup-title="([^"]+)"/i)?.[1] || "";
      const tvgId = line.match(/\btvg-id="([^"]+)"/i)?.[1] || "";
      const year = title.match(/\(((?:19|20)\d{2})\)/)?.[1] || "";
      const imdbId = [title,tvgId].join(" ").match(/\btt\d{5,12}\b/i)?.[0]?.toLowerCase();
      const seasonEpisode = title.match(/\bS(\d{1,3})\s*E(\d{1,4})\b/i) ||
        title.match(/\bS(\d{1,3})\s*B(\d{1,4})\b/i) ||
        title.match(/\b(\d{1,3})\s*\.\s*S(?:ezon)?\b.*?\bBölüm\s*(\d{1,4})/iu) ||
        title.match(/\b(\d{1,3})x(\d{1,4})\b/i) ||
        title.match(/(\d{1,3})\s*\.?\s*sezon\s*(\d{1,4})\s*\.?\s*bölüm/iu) ||
        title.match(/\bsezon\s*(\d{1,3})\s*[-–]?\s*bölüm\s*(\d{1,4})\b/iu);
      const cleaned = title
        .replace(/\s*\((?:PixelDrain|ImgSAPI)\)\s*$/iu, "")
        .replace(/\s*[\[(](?:(?:Türkçe\s*)?(?:Dublaj|Altyazı(?:lı)?)|Orijinal)(?:\s*[-–]\s*(?:\d{3,4}p|4K))?[\])]\s*$/iu, "")
        .replace(/\s*[\[(](?:\d{3,4}p|4K)[\])]\s*$/iu, "")
        .replace(/\s*\(((?:19|20)\d{2})\)\s*$/u, "")
        .replace(/\s+\btt\d{5,12}\b/iu, "")
        .trim();
      const seriesTitle = seasonEpisode
        ? cleaned.replace(/\bS\d{1,3}\s*[EB]\d{1,4}\b.*/iu, "")
            .replace(/\s*[-–]?\s*\d{1,3}\s*\.\s*S(?:ezon)?\b.*?\bBölüm\s*\d{1,4}.*/iu, "")
            .replace(/\b\d{1,3}x\d{1,4}\b.*/iu, "")
            .replace(/\b\d{1,3}\s*\.?\s*sezon\s*\d{1,4}\s*\.?\s*bölüm.*/iu, "")
            .trim()
        : "";
      pending = {
        title,
        cleaned: titleKey(cleaned),
        year,
        imdbId,
        group,
        tvgId,
        seriesKey: seriesTitle ? titleKey(seriesTitle) : "",
        season: seasonEpisode ? Number(seasonEpisode[1]) : 0,
        episode: seasonEpisode ? Number(seasonEpisode[2]) : 0,
        headers: {}, subtitleLines: [line]
      };
      continue;
    }
    if (!pending) continue;
    const option = line.match(/^#EXTVLCOPT:http-(user-agent|referrer)=(.+)$/i);
    if (option) {
      pending.headers[option[1].toLowerCase()==="referrer" ? "Referer" : "User-Agent"] = option[2];
      continue;
    }
    if (/^#EXT-X-MEDIA:|^#EXTVLCOPT:sub-file=/i.test(line)) { pending.subtitleLines.push(line); continue; }
    if (!line || line.startsWith("#")) continue;
    const row = pending;
    pending = null;
    const url = safeVideoUrl(line);
    if (!url) continue;
    // Do not mistake arbitrary web pages for video playback URLs.
    const direct = /\.(?:m3u8|mp4|mkv|m4v|ts)(?:$)/i.test(url.pathname) ||
      url.hostname === "pixeldrain.com" && /^\/api\/file\/[\w-]+\/?$/.test(url.pathname) ||
      url.hostname === "imgsapi.pro" ||
      url.hostname === "ha.vixolity.com" && /^\/(?:vs|mm)\/tt\d+(?:\/s\d+\/e\d+)?\/?$/i.test(url.pathname);
    if (!direct) continue;
    row.url = url.href;
    row.subtitles = playlistSubtitles(row.subtitleLines, undefined, row.headers);
    row.isHls = /\.m3u8$/i.test(url.pathname) || url.hostname === "imgsapi.pro" ||
      url.hostname === "ha.vixolity.com";
    if (url.hostname === "ha.vixolity.com") {
      row.headers = { Referer: "https://ha.vixolity.com/", Origin: "https://ha.vixolity.com", ...row.headers };
      row.imdbId ||= url.pathname.match(/tt\d+/i)?.[0]?.toLowerCase();
    }
    if (row.season && row.episode && (row.seriesKey || row.group)) {
      const names = [row.seriesKey, titleKey(row.group)]
        .filter(value => value && !/^(?:dizi|diziler|yabancidizi|yerlidizi|anime|filmler)$/.test(value));
      for (const name of new Set(names)) {
        const key = "episode:" + name + ":" + row.season + ":" + row.episode;
        const list = index.get(key) || [];
        list.push(row); index.set(key,list);
      }
    } else {
      if (row.cleaned) {
        const key = "title:" + row.cleaned;
        const list = index.get(key) || [];
        list.push(row); index.set(key,list);
      }
      if (row.imdbId) {
        const key = "imdb:" + row.imdbId;
        const list = index.get(key) || [];
        list.push(row); index.set(key,list);
      }
    }
  }
  return index;
}


// Maintenance switch for film/dizi only. Keep the playlist and TV sources intact.
const FULL_M3U_ENABLED = false;
const SOURCE_FILE = path.join(__dirname, "..", "lists", "film-dizi.m3u.gz");
const MAX_GZIP_BYTES = 80 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
let current = { index: new Map(), updated: 0, mtime: 0, size: 0, error: "Not loaded" };

function refreshLocalIndex() {
  try {
    const stat = fs.statSync(SOURCE_FILE);
    if (stat.mtimeMs === current.mtime && stat.size === current.size && current.updated) return current;
    if (!stat.size || stat.size > MAX_GZIP_BYTES) throw Error("Empty or oversized local archive");
    const data = fs.readFileSync(SOURCE_FILE);
    if (data.length < 3 || data[0] !== 0x1f || data[1] !== 0x8b || data[2] !== 0x08)
      throw Error("Invalid gzip header (the repository file may be an empty placeholder)");
    const text = zlib.gunzipSync(data, { maxOutputLength: MAX_UNCOMPRESSED_BYTES }).toString("utf8");
    if (!text.trimStart().startsWith("#EXTM3U")) throw Error("Archive does not contain an M3U playlist");
    const index = indexLocalM3U(text);
    if (!index.size) throw Error("Archive has no recognized film or series entries");
    current = { index, updated: Date.now(), mtime: stat.mtimeMs, size: stat.size, error: "" };
    console.info("[TATA FULL] indexed keys:", index.size, "from", stat.size, "bytes");
  } catch (error) {
    current = { ...current, error: String(error.message || error).slice(0,180) };
    console.warn("[TATA FULL] index:", current.error);
  }
  return current;
}

function getFullStreams(type, details, request) {
  const index = current.index;
  if (!details || !index.size || !["movie", "series"].includes(type)) return [];
  const fields = type === "movie"
    ? [details.title, details.original_title, details.englishTitle]
    : [details.name, details.original_name, details.englishTitle];
  const names = [...new Set(fields.map(titleKey).filter(Boolean))];
  const candidates = [];
  if (type === "movie") {
    const imdbId = request.id.startsWith("tt") ? request.id : details.external_ids?.imdb_id || details.imdb_id;
    if (imdbId) candidates.push(...(index.get("imdb:" + imdbId.toLowerCase()) || []));
    for (const name of names) candidates.push(...(index.get("title:" + name) || []));
  } else {
    for (const name of names)
      candidates.push(...(index.get("episode:" + name + ":" + request.season + ":" + request.episode) || []));
  }
  const year = type === "movie" ? details.release_date?.slice(0,4) : null;
  const matching = candidates.filter(row => !year || !row.year || row.year === year);
  const distinct = [...new Map(matching.map(row => [row.url, row])).values()].slice(0, 20);
  return distinct.map(row => ({
    name: "FULL",
    url: row.url,
    sourceTitle: row.title,
    title: row.title,
    isHls: row.isHls,
    headers: row.headers,
    subtitles: row.subtitles
  }));
}

function getFullStatus() {
  return {
    ready: current.index.size > 0,
    keys: current.index.size,
    archiveBytes: current.size,
    updated: current.updated,
    error: current.error
  };
}

// Keep the index and all synchronous gzip/playlist work inside one worker.
// Do not clone the large Map into the HTTP process.
if (!FULL_M3U_ENABLED) {
  module.exports = {
    getFullStreams: async () => [],
    getFullStatus: () => ({ ...getFullStatus(), disabled: true, error: null }),
    startFullIndex: () => undefined
  };
} else if (!isMainThread) {
  function refreshAndReport() {
    const started = Date.now();
    refreshLocalIndex();
    parentPort.postMessage({ kind: "status", status: getFullStatus() });
    console.info("[TATA FULL worker] refresh ms:", Date.now() - started);
  }
  parentPort.on("message", ({ id, type, details, request }) => {
    try {
      parentPort.postMessage({ kind: "result", id, streams: getFullStreams(type, details, request) });
    } catch (error) {
      parentPort.postMessage({ kind: "result", id, error: String(error.message || error) });
    }
  });
  refreshAndReport();
  const timer = setInterval(refreshAndReport, 15 * 60 * 1000);
  timer.unref?.();
} else {
  let worker;
  let sequence = 0;
  let status = { ...getFullStatus(), error: "Index loading" };
  const pending = new Map();

  function startFullIndex() {
    if (worker) return worker;
    status = { ...getFullStatus(), error: "Index loading" };
    const instance = new Worker(__filename);
    worker = instance;
    function failed(error) {
      if (worker !== instance) return;
      worker = undefined;
      status = { ...getFullStatus(), error: String(error.message || error).slice(0, 180) };
      for (const { reject, timer } of pending.values()) {
        clearTimeout(timer);
        reject(error);
      }
      pending.clear();
      console.warn("[TATA FULL worker]", status.error);
    }
    instance.on("message", message => {
      if (worker !== instance) return;
      if (message.kind === "status") {
        status = message.status;
        return;
      }
      const job = pending.get(message.id);
      if (!job) return;
      pending.delete(message.id);
      clearTimeout(job.timer);
      if (message.error) job.reject(new Error(message.error));
      else job.resolve(message.streams);
    });
    instance.on("error", failed);
    instance.on("exit", code => failed(new Error("Index worker exited: " + code)));
    return instance;
  }

  function lookup(type, details, request) {
    return new Promise((resolve, reject) => {
      const instance = startFullIndex();
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Local index lookup timed out"));
      }, 10000);
      timer.unref?.();
      pending.set(id, { resolve, reject, timer });
      try {
        instance.postMessage({ id, type, details, request });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }

  module.exports = { getFullStreams: lookup, getFullStatus: () => status, startFullIndex };
}
