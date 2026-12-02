const { playlistSubtitles } = require("./m3u-subtitles");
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
        headers: {}, subtitleLines: [line]
      } : null;
      continue;
    }
    if (!pending) continue;
    const option = line.match(/^#EXTVLCOPT:http-(user-agent|referrer)=(.+)$/i);
    if (option) {
      pending.headers[option[1].toLowerCase() === "referrer" ? "Referer" : "User-Agent"] = option[2];
    } else if (/^#EXT-X-MEDIA:|^#EXTVLCOPT:sub-file=/i.test(line)) {
      pending.subtitleLines.push(line);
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
        subtitles: playlistSubtitles(pending.subtitleLines, undefined, pending.headers),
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

// Refresh and index playlists independently of stream requests.
// The returned loader reads the last successfully indexed snapshot synchronously.
function remotePlaylistIndex(url, index, label) {
  const REFRESH_MS = 15 * 60 * 1000;
  const MAX_BYTES = 30 * 1024 * 1024;
  const tag = label || new URL(url).hostname;
  let cached = null, pending = null, etag, modified, lastSuccess = null;
  const refresh = async () => {
    if (pending) return pending;
    pending = (async () => {
      const headers = {};
      if (cached && etag) headers["If-None-Match"] = etag;
      if (cached && modified) headers["If-Modified-Since"] = modified;
      const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers });
      if (response.status === 304 && cached) {
        lastSuccess = Date.now();
        return cached;
      }
      if (!response.ok) throw Error("Playlist HTTP " + response.status);
      const length = Number(response.headers.get("content-length") || 0);
      if (length > MAX_BYTES) throw Error("Playlist exceeds 30 MB");
      // Bound actual network bytes, not only the Content-Length header.
      const reader = response.body?.getReader();
      let body;
      if (reader) {
        const chunks = [];
        let length = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > MAX_BYTES) throw Error("Playlist exceeds 30 MB");
            chunks.push(value);
          }
        } finally { reader.releaseLock(); }
        body = Buffer.concat(chunks.map(chunk => Buffer.from(chunk)), length).toString("utf8");
      } else {
        body = await response.text();
      }
      if (Buffer.byteLength(body, "utf8") > MAX_BYTES || !/^\uFEFF?\s*#EXTM3U/i.test(body))
        throw Error("Invalid or oversized M3U");
      const next = index(body);
      if (!next.size) throw Error("Playlist has no supported entries");
      cached = next; // Atomically publish a valid snapshot; keep previous on failure.
      etag = response.headers.get("etag") || undefined;
      modified = response.headers.get("last-modified") || undefined;
      lastSuccess = Date.now();
      console.info("[M3U indexed]", tag, "keys:", next.size);
      return cached;
    })().catch(error => {
      console.warn("[M3U refresh]", tag, error.message);
      return cached;
    }).finally(() => { pending = null; });
    return pending;
  };
  // Fetch immediately at startup, then every 15 minutes; no request waits for it.
  setImmediate(() => { void refresh(); });
  const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
  timer.unref?.();
  const read = () => cached || new Map();
  read.refresh = refresh;
  read.status = () => ({ ready: !!cached, keys: cached?.size || 0, lastSuccess });
  return read;
}

const getMetvSeriesIndex = remotePlaylistIndex(
  "https://raw.githubusercontent.com/kimbumuratyavuz/capcanli/refs/heads/main/dizi.m3u",
  text => indexPlaylist(text, true),
  "metv-series"
);

async function getMetvSeriesStreams(details, season, episode) {
  return matchEpisodes(await getMetvSeriesIndex(), details, season, episode).slice(0, 5);
}

function matchEpisodes(episodes, details, season, episode) {
  const titles = [details.name, details.original_name, details.englishTitle].map(titleKey).filter(Boolean);
  return [...new Set(titles)].flatMap(title => episodes.get([title, season, episode].join(":")) ?? []);
}

module.exports = { titleKey, remotePlaylistIndex, getMetvSeriesStreams, metvLanguageVariant };
