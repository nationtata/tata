const { titleKey, remotePlaylistIndex, metvLanguageVariant } = require("./playlist");
const { playlistSubtitles } = require("./m3u-subtitles");

const getMetvFilmIndex = remotePlaylistIndex(
  "https://raw.githubusercontent.com/kimbumuratyavuz/capcanli/refs/heads/main/filmuygulama.m3u",
  text => indexFilms(text, "metvCinema").titles,
  "metv-films"
);
const getPowerCinemaIndex = remotePlaylistIndex(
  "https://raw.githubusercontent.com/GitLatte/patr0n/refs/heads/site/lists/power-sinema.m3u",
  text => indexFilms(text, "powerCinema").imdb,
  "power-cinema"
);


function add(index, key, row) {
  if (!key) return;
  const rows = index.get(key) ?? [];
  rows.push(row);
  index.set(key, rows);
}

function indexFilms(text, source) {
  const direct = source === "metvCinema";
  const imdb = new Map();
  const titles = new Map();
  let pending;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) {
      let name = line.replace(/^#EXTINF:(?:"[^"]*"|[^,])*,/, "").trim();
      const sourceTitle = name;
      const metvVariant = source === "metvCinema" ? metvLanguageVariant(name) : undefined;
      if (direct) name = name.replace(/\s*\[(?:Türkçe\s+)?(?:Dublaj(?:\s*&\s*Altyazı)?|Altyazı(?:lı)?|Orijinal)\]/giu, "")
        .replace(/\s+-\s+(?:Dublaj|Altyazı(?:lı)?|Orijinal)$/iu, "")
        .replace(/\s+\((?:PixelDrain|(?:Türkçe\s+)?(?:Dublaj|Altyazı(?:lı)?|Orijinal)\s+-\s+(?:\d{3,4}p|4K))\)$/iu, "")
        .trim();
      const year = name.match(/\s*\(((?:19|20)\d{2})\)/);
      const baseTitle = year ? name.slice(0, year.index) : name;
      const aliases = direct ? baseTitle.split(/\s+-\s+/).map(titleKey).filter(Boolean) : [];
      pending = { title: titleKey(baseTitle), aliases, year: year?.[1], sourceTitle, headers: {}, subtitleLines: [line], ...(metvVariant && { metvVariant }) };
      continue;
    }
    if (!pending) continue;
    const option = line.match(/^#EXTVLCOPT:http-(user-agent|referrer)=(.+)$/i);
    if (option) {
      pending.headers[option[1].toLowerCase() === "referrer" ? "Referer" : "User-Agent"] = option[2];
      continue;
    }
    if (/^#EXT-X-MEDIA:|^#EXTVLCOPT:sub-file=/i.test(line)) { pending.subtitleLines.push(line); continue; }
    if (!line || line.startsWith("#")) continue;
    const record = pending;
    pending = null;
    let url;
    try { url = new URL(line); } catch { continue; }
    if (url.protocol !== "https:" || url.username || url.password || url.port) continue;
    const row = { ...record, url: url.href, host: url.hostname, subtitles: playlistSubtitles(record.subtitleLines, undefined, record.headers) };
    if (direct) {
      if (!/\.(?:m3u8|mp4)$/i.test(url.pathname)) continue;
      row.direct = true;
      row.isHls = /\.m3u8$/i.test(url.pathname);
    } else if (source === "powerCinema") {
      const id = url.hostname === "ha.vixolity.com" && url.pathname.match(/^\/(?:vs|mm)\/+(tt\d+)\/{0,2}$/i)?.[1];
      if (!id) continue;
      url.pathname = url.pathname.replace(/\/+$/, "");
      row.url = url.href;

      row.imdbId = id.toLowerCase();
      add(imdb, row.imdbId, row);
      continue;
    } else continue;
    for (const title of new Set([row.title, ...row.aliases])) add(titles, title, row);
  }
  return { imdb, titles };
}

async function resolveFilm(row) {
  if (row.direct) return { url: row.url, isHls: row.isHls, headers: row.headers, subtitles: row.subtitles, title: row.sourceTitle, ...(row.metvVariant && { metvVariant: row.metvVariant }) };
  if (row.host === "ha.vixolity.com") return {
    url: row.url,
    title: row.sourceTitle,
    isHls: true,
    headers: { Referer: "https://ha.vixolity.com/", Origin: "https://ha.vixolity.com", ...row.headers }, subtitles: row.subtitles
  };
  return null;
}

async function getFilmPlaylistStreams(source, details, requestId) {
  if (source === "powerCinema") {
    const id = requestId.startsWith("tt") ? requestId : details.external_ids?.imdb_id ?? details.imdb_id;
    if (!id) return [];
    const imdb = await getPowerCinemaIndex();
    const matches = [...new Map((imdb.get(id) ?? []).map(row => [row.url, row])).values()];
    return Promise.all(matches.slice(0, 5).map(resolveFilm));
  }
  if (source !== "metvCinema") return [];
  const titles = await getMetvFilmIndex();
  const year = details.release_date?.slice(0, 4);
  const names = [...new Set([details.title, details.original_title, details.englishTitle].map(titleKey).filter(Boolean))];
  let matches = names.flatMap(name => titles.get(name) ?? []).filter(row => !row.year || row.year === year);
  {
    const exact = matches.filter(row => names.includes(row.title));
    if (exact.length) matches = exact;
    if (new Set(matches.map(row => row.title)).size > 1) return [];
  }
  const distinct = [...new Map(matches.map(row => [row.url, row])).values()].slice(0, 5);
  const resolved = await Promise.allSettled(distinct.map(resolveFilm));
  return resolved.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
}

module.exports = { getFilmPlaylistStreams };
