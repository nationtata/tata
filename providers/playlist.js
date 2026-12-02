const { readFile } = require("node:fs/promises");
const { createDecipheriv } = require("node:crypto");
const { gunzipSync } = require("node:zlib");
const { join } = require("node:path");

async function readPlaylist(path, key) {
  if (path) return readFile(path, "utf8");
  return readEncryptedPlaylist("series.m3u.gz.enc", key);
}

async function readEncryptedPlaylist(filename, key) {
  const data = await readFile(join(__dirname, "..", "assets", filename));
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return gunzipSync(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()])).toString("utf8");
}

const titleKey = value => String(value ?? "").normalize("NFKD").toLowerCase()
  .replace(/ı/g, "i").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]/gu, "");

function metvLanguageVariant(title) {
  const label = title.match(/\s+-\s+(Dublaj|Altyazı(?:lı)?)\s*$/iu)?.[1];
  if (!label) return undefined;
  return /^dublaj$/i.test(label) ? "dubbed" : "subtitled";
}

function indexPlaylist(text, remote = false) {
  const episodes = new Map();
  let pending;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) {
      const group = line.match(/\bgroup-title="([^"]+)"/i)?.[1];
      const name = line.replace(/^#EXTINF:(?:"[^"]*"|[^,])*,/, "");
      const numbers = name.replace(/ı/g, "i").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
      const season = numbers.match(/(?:\bsezon\s*(\d+)|\b(\d+)\.\s*s(?:ezon)?\b)/);
      const episode = numbers.match(/(?:\bbolum\s*(\d+)|\b(\d+)\.\s*bolum\b)/);
      pending = group && season && episode ? {
        key: [titleKey(group), Number(season[1] || season[2]), Number(episode[1] || episode[2])].join(":"),
        dubbed: /\bdublaj\b/.test(numbers),
        sourceTitle: name,
        ...(remote && { metvVariant: metvLanguageVariant(name) }),
        headers: {}
      } : null;
      continue;
    }
    if (!pending) continue;
    const option = line.match(/^#EXTVLCOPT:http-(user-agent|referrer)=(.+)$/i);
    if (option) {
      pending.headers[option[1].toLowerCase() === "referrer" ? "Referer" : "User-Agent"] = option[2];
    } else if (/^https?:\/\//i.test(line)) {
      if (remote && !/^https:\/\/[^/@\s]+\/[^\s]*\.(?:m3u8|mp4|mkv|m4v)(?:[?#][^\s]*)?$/i.test(line)) {
        pending = null;
        continue;
      }
      const rows = episodes.get(pending.key) ?? [];
      rows.push({
        url: line,
        title: pending.sourceTitle,
        headers: pending.headers,
        ...(pending.metvVariant && { metvVariant: pending.metvVariant }),
        ...(remote && /\.m3u8(?:[?#]|$)/i.test(line) && { isHls: true }),
        ...(pending.dubbed && { audio: "Türkçe Dublaj" })
      });
      episodes.set(pending.key, rows);
      pending = null;
    } else if (line && !line.startsWith("#")) {
      pending = null;
    }
  }
  return episodes;
}

function remotePlaylistIndex(url, index, bundledFile, label) {
  const REFRESH_MS = 6 * 60 * 60 * 1000;
  let cached, pending, bundled, expiresAt = 0, etag, modified;
  const tag = label || bundledFile || new URL(url).hostname;

  const load = async () => {
    if (cached && Date.now() < expiresAt) return cached;
    if (!pending) {
      pending = (async () => {
        const headers = {};
        if (cached && etag) headers["If-None-Match"] = etag;
        if (cached && modified) headers["If-Modified-Since"] = modified;
        const response = await fetch(url, {
          signal: AbortSignal.timeout(20000),
          headers
        });
        if (response.status === 304 && cached) {
          expiresAt = Date.now() + REFRESH_MS;
          return cached;
        }
        if (!response.ok) throw new Error("Playlist HTTP " + response.status);
        const length = Number(response.headers.get("content-length") || 0);
        if (length > 30 * 1024 * 1024) throw new Error("Playlist exceeds 30 MB");
        const body = await response.text();
        if (body.length > 30 * 1024 * 1024 || !/^\uFEFF?\s*#EXTM3U/i.test(body))
          throw new Error("Invalid or oversized M3U");
        const next = index(body);
        if (!next.size) throw new Error("Playlist has no supported entries");
        cached = next;
        etag = response.headers.get("etag") || undefined;
        modified = response.headers.get("last-modified") || undefined;
        expiresAt = Date.now() + REFRESH_MS;
        return cached;
      })().catch(error => {
        expiresAt = Date.now() + 60000;
        if (!cached) throw error;
        console.warn("[M3U refresh]", tag, error.message);
        return cached;
      }).finally(() => { pending = undefined; });
    }
    if (cached) return cached;
    if (!bundledFile) return pending;
    if (!bundled) {
      bundled = readFile(join(__dirname, "..", "assets", bundledFile))
        .then(data => index(gunzipSync(data).toString("utf8")))
        .then(snapshot => {
          if (!snapshot.size) throw new Error("Empty bundled playlist");
          return snapshot;
        }).catch(error => { bundled = undefined; throw error; });
    }
    return Promise.any([pending, bundled]).then(snapshot => {
      if (!cached) { cached = snapshot; expiresAt = Date.now() + 60000; }
      return cached;
    });
  };

  const refresh = () => load().catch(error =>
    console.warn("[M3U warmup]", tag, error.message));
  setImmediate(refresh);
  const timer = setInterval(refresh, 60 * 60 * 1000);
  timer.unref();
  return load;
}

const getMetvSeriesIndex = remotePlaylistIndex(
  "https://raw.githubusercontent.com/kimbumuratyavuz/capcanli/refs/heads/main/dizi.m3u",
  text => indexPlaylist(text, true),
  "metv-series.m3u.gz"
);

let indexed;
function warmSeriesPlaylist() {
  return getPlaylistStreams({}, 0, 0).catch(error => console.warn("[M3U warmup] series", error.message));
}
setImmediate(warmSeriesPlaylist);

async function getPlaylistStreams(details, season, episode) {
  const path = process.env.TATA_SERIES_M3U_PATH;
  const key = process.env.TATA_SERIES_M3U_KEY;
  if (!path && !key) return [];
  indexed ??= readPlaylist(path, key).then(indexPlaylist).catch(error => {
    indexed = undefined;
    throw error;
  });
  const episodes = await indexed;
  return matchEpisodes(episodes, details, season, episode);
}

async function getMetvSeriesStreams(details, season, episode) {
  return matchEpisodes(await getMetvSeriesIndex(), details, season, episode).slice(0, 5);
}

function matchEpisodes(episodes, details, season, episode) {
  const titles = [details.name, details.original_name, details.englishTitle].map(titleKey).filter(Boolean);
  return [...new Set(titles)].flatMap(title => episodes.get([title, season, episode].join(":")) ?? []);
}

module.exports = { getPlaylistStreams, readEncryptedPlaylist, titleKey, remotePlaylistIndex, getMetvSeriesStreams, metvLanguageVariant };
