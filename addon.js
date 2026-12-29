const { version } = require("./package.json");
const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const { getNetwork } = require("./tmdb");

const {
  getGroups,
  getChannel
} = require("./parse-m3u");

const { getAlternatives } = require("./providers/tata");
const { resolveOfficialLive } = require("./providers/official-live");
const { resolveAnthologyLive, isReplacedAnthologyEntry, insertAnthologyStreams } = require("./providers/anthology-live");
const { getVodStreams } = require("./providers/vod");

const app = express();
const PORT = process.env.PORT || 7000;

/* =========================================================
   MIDDLEWARE
========================================================= */

app.use(cors());
app.use(express.static(path.join(__dirname, "public")));

app.use((req, res, next) => {
  if (req.path.endsWith(".json")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});


/* =========================================================
   HELPERS
========================================================= */

// Only resolve URLs published by these two public broadcaster pages.
const OFFICIAL_LIVE = {
  "https://www.showtv.com.tr/canli-yayin": {
    host: "ciner.daioncdn.net", path: "/showtv/showtv.m3u8",
    fallback: "WxeHEn5N1vk"
  },
  "https://www.nowtv.com.tr/canli-yayin": {
    host: "nowtv.daioncdn.net", path: "/nowtv/nowtv.m3u8"
  },
  "https://www.cnnturk.com/canli-yayin": {
    host: "live.duhnet.tv", path: "//S2/HLS_LIVE/cnnturknp/playlist.m3u8",
    signedRequired: true, fallback: "6N8_r2uwLEc"
  },
  "https://www.bloomberght.com/tv": {
    host: "ciner.daioncdn.net", path: "/bloomberght/bloomberght.m3u8",
    signedRequired: true, fallback: "j7B_zsL11Pw",
    script: true
  }
};

const OFFICIAL_DIRECT_FALLBACKS = {
  "https://cnbc-e-live.ercdn.net/cnbce/cnbce_low.m3u8": { ytId: "aZ3ycSbSYBA", name: "YouTube (Yedek)" },
  "https://trkvz.daioncdn.net/apara/apara.m3u8?app=web": { ytId: "e4aknqwzqPw", name: "YouTube (Yedek)" },
  "https://trkvz.daioncdn.net/ahaber/ahaber.m3u8?app=web": { url: "https://trkvz-live.ercdn.net/ahaberhd/ahaberhd.m3u8", name: "M3U8 (Yedek)" }
};

function extractOfficialLive(page, html, now = Date.now()) {
  const config = OFFICIAL_LIVE[page];
  if (!config) return null;
  const normalized = html.replace(/&amp;/g, "&").replace(/\\u0026/g, "&").replace(/\\\//g, "/");
  const candidates = page.includes("showtv.com.tr")
    ? [...normalized.matchAll(/\bvar\s+STREAM\s*=\s*['"]([^'"]+)['"]/g)].map(m => m[1])
    : [...normalized.matchAll(/https:\/\/[^'"\s<>\\]+?\.m3u8(?:\?[^'"\s<>\\]*)?/g)].map(m => m[0]);
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (url.protocol !== "https:" || url.host !== config.host || url.pathname !== config.path || url.username || url.password) continue;
      const expiry = url.searchParams.get("e") || url.searchParams.get("ex");
      if (config.signedRequired && (!expiry || !url.searchParams.get("st"))) continue;
      if (expiry && (!/^\d+$/.test(expiry) || Number(expiry) * 1000 <= now + 60000)) continue;
      return url.href;
    } catch {}
  }
  return null;
}

async function getOfficialLive(page) {
  const config = OFFICIAL_LIVE[page];
  if (!config) return null;
  try {
    const signal = AbortSignal.timeout(4000);
    const response = await fetch(page, {
      redirect: "error", signal, headers: { accept: "text/html" }
    });
    if (!response.ok) return null;
    const html = await response.text();
    const live = extractOfficialLive(page, html);
    if (live || !config.script) return live;
    // Bloomberg HT publishes the live player configuration in this public script.
    const script = html.match(/https:\/\/www\.bloomberght\.com\/build\/common\/live-stream\.js\?v=\d+/)?.[0];
    if (!script) return null;
    const result = await fetch(script, { redirect: "error", signal });
    return result.ok ? extractOfficialLive(page, await result.text()) : null;
  } catch { return null; }
}

function uniqueStreamLinks(streams) {
  const { mergeStreams } = require("./providers/stream-metadata");
  const positions = new Map();
  const result = [];
  for (const stream of streams) {
    const key = typeof stream.url === "string" && stream.url.length
      ? "url:" + stream.url
      : typeof stream.ytId === "string" && stream.ytId.length ? "youtube:" + stream.ytId : null;
    if (key !== null && positions.has(key)) {
      const index = positions.get(key);
      result[index] = mergeStreams(result[index], stream);
    } else {
      if (key !== null) positions.set(key, result.length);
      result.push(stream);
    }
  }
  return result;
}

function absolute(req, url) {
  if (url.startsWith("https://")) return url;
  return `${req.protocol}://${req.get("host")}${url}`;
}

function assetPaths(name, remoteLogo) {
  const encoded = encodeURIComponent(name);

  if (remoteLogo && /^https:\/\//.test(remoteLogo) && !fs.existsSync(path.join(__dirname, "public", "logos", name + ".png"))) {
    return { poster: remoteLogo, background: remoteLogo, logo: remoteLogo };
  }

  const posterFile = path.join(__dirname, "public", "poster", `${name}.jpg`);
  const backgroundFile = path.join(__dirname, "public", "background", `${name}.jpg`);

  return {
    poster: fs.existsSync(posterFile)
      ? `/poster/${encoded}.jpg`
      : `/logos/${encoded}.png`,

    background: fs.existsSync(backgroundFile)
      ? `/background/${encoded}.jpg`
      : (
          fs.existsSync(posterFile)
            ? `/poster/${encoded}.jpg`
            : `/logos/${encoded}.png`
        ),

    logo: `/logos/${encoded}.png`
  };
}

/* =========================================================
   MANIFEST
========================================================= */

app.get("/manifest.json", (req, res) => {

  res.json({

    id: "tata.live",
    version,
    name: "TATA",
    description: "TATA",
    logo: new URL("/tata-badge.png", process.env.RENDER_EXTERNAL_URL || absolute(req, "/")).href,

    resources: [
      { name: "catalog", types: ["tv"] },
      { name: "meta", types: ["tv"], idPrefixes: ["tv-"] },
      { name: "stream", types: ["tv", "series"], idPrefixes: ["tv-", "tmdb:", "tt"] }
    ],
    types: ["tv", "series"],

    catalogs: [
      { type: "tv", id: "ulusal", name: "Ulusal" },
      { type: "tv", id: "haber", name: "Haber" },
      { type: "tv", id: "spor", name: "Spor" },
      { type: "tv", id: "belgesel", name: "Belgesel" },
      { type: "tv", id: "cocuk", name: "Çocuk" }
    ]

  });

});

/* =========================================================
   CATALOG
========================================================= */

const catalogMap = {
  ulusal: "Ulusal",
  haber: "Haber",
  spor: "Spor",
  belgesel: "Belgesel",
  cocuk: "Çocuk"
};

app.get("/catalog/tv/:id.json", (req, res) => {

  const groupName = catalogMap[req.params.id];
  const groups = getGroups();

  const metas = (groups[groupName] || []).map(channel => {

    const assets = assetPaths(channel.name, channel.logo);

    return {
      id: `tv-${channel.id}`,
      type: "tv",
      name: channel.name,
      poster: absolute(req, assets.poster),
      logo: absolute(req, assets.logo),
      background: absolute(req, assets.background),
      posterShape: "square"
    };

  });

  res.json({ metas });

});

/* =========================================================
   META
========================================================= */

app.get("/meta/tv/:id.json", async (req, res) => {

  const id = req.params.id.replace(/^tv-/, "");
  const channel = getChannel(id);

  if (!channel) {
    return res.status(404).json({ meta: null });
  }

  const assets = assetPaths(channel.name, channel.logo);

  const meta = {
    id: `tv-${channel.id}`,
    type: "tv",
    name: channel.name,
    logo: absolute(req, assets.logo),
    poster: absolute(req, assets.poster),
    background: absolute(req, assets.background),
    genres: [channel.group]
  };

  try {

    const network = await getNetwork(channel.name);

    if (network) {

      meta.description =
        network.headquarters ||
        `${channel.name} televizyon kanalı`;

      meta.website = network.homepage || "";
      meta.releaseInfo = "Türkiye";

    }

  } catch (err) {

    console.error("TMDb:", err.message);

  }

  res.json({ meta });

});

/* =========================================================
   STREAM (Multi-Stream)
========================================================= */

app.get("/film/manifest.json", (req, res) => {
  res.json({ id: "tata.film", version, name: "TATA", description: "TATA", resources: ["stream"], types: ["series"], catalogs: [] });
});
app.get(["/stream/:type(movie|series)/:id.json", "/film/stream/:type(movie|series)/:id.json"], async (req, res) => {
  try { res.json({ streams: await getVodStreams(req.params.type, req.params.id) }); }
  catch { res.json({ streams: [] }); }
});
app.get(["/subtitles/:type(movie|series)/:id.json", "/film/subtitles/:type(movie|series)/:id.json", "/subtitles/:type(movie|series)/:id/:extra.json", "/film/subtitles/:type(movie|series)/:id/:extra.json"], (req, res) => res.json({ subtitles: [] }));

app.get("/stream/tv/:id.json", async (req, res) => {

  const id = req.params.id.replace(/^tv-/, "");
  const channel = getChannel(id);

  if (!channel) {
    return res.json({ streams: [] });
  }

  try {

    const anthology = await resolveAnthologyLive(id);
    const alternatives = getAlternatives(id).filter(alt =>
      !anthology.length || !isReplacedAnthologyEntry(id, alt)
    );
    // Main-list official YouTube broadcasts use the client's native YouTube player.
    // Keep HLS links and all alternative sources in their existing format.
    const streams = await Promise.all(alternatives.map(async alt => {
      const official = alt.name === "Ana" && OFFICIAL_LIVE[alt.url];
      if (official) {
        const url = await getOfficialLive(alt.url);
        const primary = url ? [{ name: alt.name, url }] : [];
        if (official.fallback) primary.push({ name: url ? "YouTube (Yedek)" : alt.name, ytId: official.fallback });
        return primary;
      }
      const youtube = alt.name === "Ana" && typeof alt.url === "string"
        ? alt.url.match(/^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/)
        : null;
      const primary = [youtube ? { name: alt.name, ytId: youtube[1] } : { name: alt.name, url: alt.url }];
      const backup = alt.name === "Ana" && OFFICIAL_DIRECT_FALLBACKS[alt.url];
      if (backup) primary.push(backup);
      return primary;
    }));
    const current = await resolveOfficialLive(id);
    const existing = insertAnthologyStreams(id, streams.flat(), anthology);
    // Resolve an officially published URL at channel-open time. Retain existing
    // sources when the broadcaster is unavailable or does not publish a usable URL.
    if (current) {
      const rest = existing.filter(stream => stream.url !== current).map(stream =>
        stream.name === "Ana" ? { ...stream, name: "Alternatif" } : stream
      );
      return res.json({ streams: uniqueStreamLinks([{ name: "Ana", url: current }, ...rest]) });
    }
    return res.json({ streams: uniqueStreamLinks(existing) });

  } catch (err) {

    console.error(`[STREAM ERROR] ${channel.name}:`, err.message);

    return res.json({ streams: [] });

  }

});

/* =========================================================
   TMDb IMAGE PROXY
========================================================= */

app.get("/tmdb/image/*", async (req, res) => {

  try {

    const imgPath = req.params[0];

    const response = await fetch(
      `https://image.tmdb.org/t/p/original/${imgPath}`
    );

    if (!response.ok) {
      return res.sendStatus(404);
    }

    res.setHeader(
      "Content-Type",
      response.headers.get("content-type") || "image/jpeg"
    );

    const buffer = Buffer.from(await response.arrayBuffer());

    res.send(buffer);

  } catch {

    res.sendStatus(500);

  }

});

/* =========================================================
   HEALTH
========================================================= */

app.get("/health", (req, res) => {

  res.json({

    status: "ok",
    version,
    port: PORT,
    tmdb: !!process.env.TMDB_API_KEY,
    uptime: Math.floor(process.uptime())

  });

});

/* =========================================================
   HOME
========================================================= */

app.get("/", (req, res) => {

  res.redirect("/manifest.json");

});

/* =========================================================
   START
========================================================= */

const server = app.listen(PORT, "0.0.0.0", () => {


  console.log("");
  console.log("================================");
  console.log("      TATA");
  console.log("================================");
  console.log(`Port       : ${PORT}`);
  console.log(
    `TMDb       : ${
      process.env.TMDB_API_KEY
        ? "Connected"
        : "Missing API Key"
    }`
  );
  console.log("Providers  : Live TV + YouTube series");
  console.log("================================");
  console.log("");

});

server.on("error", err => {

  console.error("Server listen error:", err);

});
