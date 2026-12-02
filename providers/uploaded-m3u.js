"use strict";

// TATA local VOD M3U provider. Upload lists/user-vod.m3u.gz to enable it.
// The archive is read and indexed once per process, never for each request.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const playlist = path.join(__dirname, "..", "lists", "user-vod.m3u.gz");
const movies = new Map();
const episodes = new Map();
let status = { loaded: false, records: 0, movies: 0, episodes: 0 };

function key(value) {
  return String(value || "").toLocaleLowerCase("tr")
    .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
    .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

function add(map, id, row) {
  if (!id) return;
  const previous = map.get(id) || [];
  previous.push(row);
  map.set(id, previous);
}

function parseEntry(ext, urlString) {
  let url;
  try { url = new URL(urlString); } catch { return; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".")) return;
  // Keep user supplied links as playback URLs, never request them server-side.
  const title = ext.slice(ext.indexOf(",") + 1).trim();
  const group = ext.match(/\bgroup-title="([^"]+)"/i)?.[1] || "";
  const imdb = (ext + " " + url.pathname).match(/\btt\d{5,12}\b/i)?.[0]?.toLowerCase();
  const seasonPart = title.match(/\bS(\d{1,3})\s*[EB](\d{1,4})\b/i) ||
    title.match(/\b(\d{1,3})\s*\.\s*S(?:ezon)?(?:\s*(?:Dublaj|Altyazı))?\s*[-–]?\s*Bölüm\s*(\d{1,4})/iu) ||
    title.match(/\b(\d{1,3})\s*\.\s*Sezon\b.*?\bBölüm\s*(\d{1,4})/iu) ||
    title.match(/\b(\d{1,3})x(\d{1,4})\b/i);
  const video = {
    url: url.href,
    isHls: /\.m3u8$/i.test(url.pathname) || url.hostname === "ha.vixolity.com" || url.hostname === "imgsapi.pro",
    title,
    ...(imdb && { imdb }),
    year: title.match(/\b((?:19|20)\d{2})\b/)?.[1] || "",
    description: /(?:türkçe\s*)?dublaj|dubbed/iu.test(title) ? "Ses: 🇹🇷" :
      /(?:türkçe\s*)?altyazı|subtitle/iu.test(title) ? "Altyazı: 🇹🇷" : "",
    headers: url.hostname === "ha.vixolity.com"
      ? { Referer: "https://ha.vixolity.com/", Origin: "https://ha.vixolity.com" } : undefined
  };
  if (seasonPart) {
    const prefix = title.slice(0, seasonPart.index)
      .replace(/\s*[-–]\s*$/, "").trim();
    const groupTitle = group.replace(/\s+(?:Dizisi|Dizi)$/iu, "").trim();
    const season = Number(seasonPart[1]), episode = Number(seasonPart[2]);
    if (!season || !episode) return;
    for (const name of new Set([prefix, groupTitle])) {
      const normalized = key(name);
      if (normalized) add(episodes, normalized + ":" + season + ":" + episode, video);
    }
  } else {
    const base = title.replace(/\s*\((?:19|20)\d{2}\).*$/u, "")
      .replace(/\s*\((?:Türkçe\s*)?(?:Dublaj|Altyazı(?:lı)?|Orijinal).*$/iu, "")
      .replace(/\s*[-–]\s*(?:Dublaj|Altyazı(?:lı)?|Orijinal).*$/iu, "")
      .replace(/\s*[-–]\s*(?:480p|720p|1080p|4K).*$/iu, "").trim();
    if (imdb) add(movies, "imdb:" + imdb, video);
    if (key(base)) add(movies, "title:" + key(base), video);
  }
}

function load() {
  if (!fs.existsSync(playlist)) {
    console.info("[TATA M3U] lists/user-vod.m3u.gz not installed");
    return;
  }
  const body = zlib.gunzipSync(fs.readFileSync(playlist)).toString("utf8");
  let pending = "";
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) { pending = line; continue; }
    if (pending && /^https?:\/\//i.test(line)) {
      parseEntry(pending, line);
      status.records++;
      pending = "";
    }
  }
  status = { loaded: true, records: status.records, movies: movies.size, episodes: episodes.size };
  console.info("[TATA M3U] indexed", JSON.stringify(status));
}

load();

async function metadata(type, id) {
  if (!process.env.TMDB_API_KEY) return null;
  const movie = type === "movie";
  const isImdb = /^tt\d+$/i.test(id);
  const resource = isImdb ? "find/" + id : (movie ? "movie/" : "tv/") + id.replace(/^tmdb:/, "");
  const query = new URLSearchParams({ api_key: process.env.TMDB_API_KEY, language: "tr-TR" });
  if (isImdb) query.set("external_source", "imdb_id");
  else if (movie) query.set("append_to_response", "external_ids");
  try {
    const response = await fetch("https://api.themoviedb.org/3/" + resource + "?" + query,
      { signal: AbortSignal.timeout(2200) });
    if (!response.ok) return null;
    const data = await response.json();
    return isImdb ? data[movie ? "movie_results" : "tv_results"]?.[0] : data;
  } catch { return null; }
}

async function getUploadedM3UStreams(type, id) {
  if (!status.loaded) return [];
  const idRoot = String(id || "").split(":");
  const requestId = id.startsWith("tmdb:") ? idRoot.slice(0, 2).join(":") : idRoot[0];
  const direct = type === "movie" && /^tt\d+$/i.test(requestId) ? movies.get("imdb:" + requestId.toLowerCase()) || [] : [];
  const info = await metadata(type, requestId);
  const names = type === "movie"
    ? [info?.title, info?.original_title]
    : [info?.name, info?.original_name];
  const results = [...direct];
  if (type === "movie") {
    const imdbId = info?.external_ids?.imdb_id || info?.imdb_id;
    if (imdbId) results.push(...(movies.get("imdb:" + imdbId.toLowerCase()) || []));
    for (const name of names) if (name) results.push(...(movies.get("title:" + key(name)) || []));
  } else {
    const season = Number(idRoot[idRoot.length - 2]);
    const episode = Number(idRoot[idRoot.length - 1]);
    if (!season || !episode) return [];
    for (const name of names) if (name)
      results.push(...(episodes.get(key(name) + ":" + season + ":" + episode) || []));
  }
  const year = (type === "movie" ? info?.release_date : info?.first_air_date)?.slice(0, 4);
  const selected = results.filter(row => type !== "movie" || !row.year || !year || row.year === year);
  return [...new Map(selected.map(row => [row.url, row])).values()].slice(0, 8).map(row => ({
    name: "M3U",
    url: row.url,
    title: row.title,
    ...(row.description && { description: row.description }),
    ...(row.isHls && { isHls: true }),
    ...(row.headers && { headers: row.headers })
  }));
}

module.exports = { getUploadedM3UStreams, getUploadedM3UStatus: () => ({ ...status }) };
