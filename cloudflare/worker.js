import pkg from "../package.json";

const ORIGIN = "https://tata-d692.onrender.com";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept"
};

function json(data, method = "GET", status = 200) {
  return new Response(method === "HEAD" ? null : JSON.stringify(data), {
    status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function manifest(base, film) {
  const common = { version: pkg.version, name: "TATA", description: "TATA", logo: base + "/tata-badge.png" };
  if (film) return { id: "tata.film", ...common, resources: ["stream", "subtitles"], types: ["movie", "series"], catalogs: [] };
  return {
    id: "tata.live", ...common,
    resources: [
      { name: "catalog", types: ["tv"] },
      { name: "meta", types: ["tv"], idPrefixes: ["tv-"] },
      { name: "stream", types: ["tv", "movie", "series"], idPrefixes: ["tv-", "tmdb:", "tt"] },
      { name: "subtitles", types: ["movie", "series"], idPrefixes: ["tmdb:", "tt"] }
    ],
    types: ["tv", "movie", "series"],
    catalogs: [
      { type: "tv", id: "ulusal", name: "Ulusal" },
      { type: "tv", id: "haber", name: "Haber" },
      { type: "tv", id: "spor", name: "Spor" },
      { type: "tv", id: "belgesel", name: "Belgesel" },
      { type: "tv", id: "cocuk", name: "Çocuk" }
    ]
  };
}

function allowed(path) {
  return /^\/(?:film\/)?(?:stream|catalog|meta|subtitles)\//.test(path)
    || /^\/(?:logos|poster|background|tmdb\/image)\//.test(path)
    || /^\/subtitle-proxy\/[a-f0-9]{36}\.vtt$/.test(path)
    || path === "/tata-badge.png" || path === "/health";
}

export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!["GET", "HEAD"].includes(request.method)) return json({error: "method not allowed"}, request.method, 405);
    if (u.pathname === "/") return Response.redirect(u.origin + "/manifest.json", 302);
    if (u.pathname === "/manifest.json" || u.pathname === "/film/manifest.json")
      return json(manifest(u.origin, u.pathname.startsWith("/film/")), request.method);
    if (u.pathname === "/edge-health") return json({ status: "ok", version: pkg.version, mode: "manifest-pilot", backend: "render" }, request.method);
    if (!allowed(u.pathname)) return json({error: "not found"}, request.method, 404);

    // Fixed upstream, never a caller-controlled URL. Do not cache media or subtitle URLs.
    const target = new URL(ORIGIN);
    target.pathname = u.pathname;
    target.search = u.search;
    try {
      const upstream = await fetch(target, {
        method: request.method, redirect: "manual", cache: "no-store",
        headers: { Accept: request.headers.get("Accept") || "*/*" }
      });
      const headers = new Headers(upstream.headers);
      for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
      headers.set("Cache-Control", "no-store");
      headers.delete("Set-Cookie");
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch {
      return json({error: "backend unavailable"}, request.method, 502);
    }
  }
};
