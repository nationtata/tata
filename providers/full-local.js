"use strict";
// Index the repo-local lists/film-dizi.m3u.gz into TATA's VOD search as FULL.
// No network fetch: file is read from the deployed repository directory.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { indexRemoteM3U } = require("./remote-m3u");
const { titleKey } = require("./playlist");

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
    const index = indexRemoteM3U(text);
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

refreshLocalIndex();
const timer = setInterval(refreshLocalIndex, 15 * 60 * 1000);
timer.unref?.();
module.exports = { getFullStreams, getFullStatus, refreshLocalIndex };
