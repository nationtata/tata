"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { titleKey, remotePlaylistIndex } = require("./playlist");
const { playlistSubtitles } = require("./m3u-subtitles");

// Public sources are fetched on the server and indexed in memory.
const configs = {
  jetfilm: {
    url: "https://raw.githubusercontent.com/patr0nq/flmS/refs/heads/main/jetfilm_tum.m3u"
  },
  filmmodu: {
    url: "https://raw.githubusercontent.com/patr0nq/flmS/refs/heads/main/filmmodu_tum.m3u"
  },
  ksunal: { url: "https://raw.githubusercontent.com/Adnan4161/ksunal/refs/heads/main/%40Kargo1975_Kemal_Sunal_txt.m3u" },
  netFilm: { url: "https://raw.githubusercontent.com/Adnan4161/NetFilm/refs/heads/main/1.m3u" },
  netDizi: { url: "https://raw.githubusercontent.com/Adnan4161/NetDizi/refs/heads/main/Net%20Dizi.m3u" },
  aksacliDizi: { url: "https://raw.githubusercontent.com/Adnan4161/aksacli-stream-api-dizi/refs/heads/main/yayinlar.m3u" },
  netDizi2: { url: "https://raw.githubusercontent.com/Adnan4161/netdizi3/refs/heads/main/netdizi3" },
  tvDizi: { url: "https://raw.githubusercontent.com/Adnan4161/TvDizi/refs/heads/main/Tv%20Dizi.m3u" },
  powerAlt: { url: "https://raw.githubusercontent.com/Adnan4161/powercinema/refs/heads/main/powerboard%20cinema.m3u" },
  driveSeries: { url: "https://drive.google.com/uc?export=download&id=1GVvE2e0bkeFBwtVEDjr01PCWMhSkQWmw" },
  recDizi: { url: "https://drive.google.com/uc?export=download&id=1GVvE2e0bkeFBwtVEDjr01PCWMhSkQWmw" },
  driveFilms: { url: "https://drive.google.com/uc?export=download&id=1sRgSkbfTSDfPZHluLnanSynWeQA0ru7k" },
  recFilm: { url: "https://drive.google.com/uc?export=download&id=1sRgSkbfTSDfPZHluLnanSynWeQA0ru7k" }
};
// Search each uploaded TATA playlist before accessing the corresponding remote list.
const localFiles = Object.freeze({
  aksacliDizi: "Aksaçlı.m3u",
  filmmodu: "FilmModu.m3u",
  jetfilm: "JetFilm.m3u",
  ksunal: "Kemal Sunal.m3u",
  dizi1: "METV Dizi.m3u",
  film8: "METV Film.m3u",
  netDizi2: "NET Dizi 2.m3u",
  netDizi: "NET Dizi.m3u",
  netFilm: "NET Film.m3u",
  film7: "Power.m3u",
  powerAlt: "Power.m3u",
  recDizi: "Rec Dizi.m3u",
  recFilm: "Rec Film.m3u",
  tvDizi: "TV Dizi.m3u"
});
const localIndexes = new Map();
const loaders = new Map();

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

function indexRemoteM3U(text) {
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

function loaderFor(source) {
  if (!configs[source]?.url) return null;
  if (!loaders.has(source)) {
    const url = configs[source].url;
    if (!safeVideoUrl(url)) return null;
    loaders.set(source,remotePlaylistIndex(url,indexRemoteM3U,source));
  }
  return loaders.get(source);
}

function localIndexFor(source) {
  const file = localFiles[source];
  if (!file) return null;
  const root = path.join(__dirname, "..", "lists");
  const candidates = [
    path.join(root, "uploads", file),
    path.join(root, file),
    path.join(root, "uploads", file + ".gz"),
    path.join(root, file + ".gz")
  ];
  const found = candidates.find(candidate => fs.existsSync(candidate));
  if (!found) {
    localIndexes.delete(source);
    return null;
  }
  try {
    const stat = fs.statSync(found);
    const current = localIndexes.get(source);
    if (current && current.path === found && current.size === stat.size && current.mtime === stat.mtimeMs)
      return current.index;
    if (stat.size > 35 * 1024 * 1024) throw Error("playlist exceeds 35 MB");
    const buffer = fs.readFileSync(found);
    const contents = found.endsWith(".gz") ? zlib.gunzipSync(buffer).toString("utf8") : buffer.toString("utf8");
    if (!/^\uFEFF?\s*#EXTM3U/i.test(contents)) throw Error("invalid M3U header");
    const index = indexRemoteM3U(contents);
    localIndexes.set(source, { path: found, size: stat.size, mtime: stat.mtimeMs, index });
    console.info("[TATA M3U local]", source, "keys:", index.size);
    return index;
  } catch (error) {
    console.warn("[TATA M3U local]", source, error.message);
    return null;
  }
}

function matchIndex(index, type, details, request) {
  if (!index || !details) return [];
  const names = [...new Set((type === "movie"
    ? [details.title,details.original_title,details.englishTitle]
    : [details.name,details.original_name,details.englishTitle])
    .map(titleKey).filter(Boolean))];
  const imdbId = type === "movie" &&
    (request.id.startsWith("tt") ? request.id : details.external_ids?.imdb_id || details.imdb_id);
  const matches = [];
  if (type === "movie") {
    if (imdbId) matches.push(...(index.get("imdb:" + imdbId.toLowerCase()) || []));
    for (const name of names) matches.push(...(index.get("title:" + name) || []));
  } else {
    for (const name of names) matches.push(...(index.get("episode:" + name + ":" +
      request.season + ":" + request.episode) || []));
  }
  const year = details.release_date?.slice(0,4);
  const filtered = matches.filter(row => type !== "movie" || !row.year || !year || row.year === year);
  const unique = [...new Map(filtered.map(row => [row.url,row])).values()].slice(0,5);
  return unique.map(row => ({
    url: row.url,
    sourceTitle: row.title,
    title: row.title,
    isHls: row.isHls,
    headers: row.headers,
    subtitles: row.subtitles
  }));
}

function getLocalM3UStreams(source, type, details, request) {
  return matchIndex(localIndexFor(source), type, details, request);
}

async function getRemoteM3UStreams(source, type, details, request) {
  const local = getLocalM3UStreams(source, type, details, request);
  if (local.length) return local;
  const loader = loaderFor(source);
  if (!loader) return [];
  try {
    return matchIndex(await loader(), type, details, request);
  } catch (error) {
    console.warn("[TATA M3U remote]", source, error.message);
    return [];
  }
}

// Warm indexes sequentially, without making playback depend on warm-up.
setImmediate(async () => {
  for (const name of Object.keys(configs)) {
    const loader = loaderFor(name);
    if (!loader) continue;
    try { await loader(); }
    catch (error) { console.warn("[M3U warmup]",name,error.message); }
    await new Promise(resolve => setImmediate(resolve));
  }
});

module.exports = { getRemoteM3UStreams, getLocalM3UStreams, indexRemoteM3U };
