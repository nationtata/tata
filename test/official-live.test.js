"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { extractCandidates, resolveOfficialLive } = require("../providers/official-live");
const now = Date.parse("2026-12-23T10:00:00Z");
const fresh = "https://nowtv.daioncdn.net/nowtv/nowtv.m3u8?e=1798085654&st=example";
const body = "#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nsegment.ts\n";
test("accepts only matching broadcaster host/path and preserves published query", () => {
  const html = '<script>const a="' + fresh.replace("&", "&amp;") +
    '";const b="https://example.org/nowtv/nowtv.m3u8";const c="https://nowtv.daioncdn.net/other/other.m3u8";</script>';
  assert.deepEqual(extractCandidates("now", html, now), [fresh]);
});
test("rejects expired, malformed, IP-bound and incomplete signed URLs", () => {
  const html = [
    fresh.replace("1798085654", "1"), fresh.replace("1798085654", "abc"),
    fresh + "&ip=127.0.0.1", fresh.replace(/e=\d+&/, "")
  ].join(" ");
  assert.deepEqual(extractCandidates("now", html, now), []);
});
test("fetches public page and usable manifest, without extra credentials", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.cookie, undefined);
    return new Response(url === fresh ? body : '"' + fresh + '"');
  };
  assert.equal(await resolveOfficialLive("now", { fetchImpl, now }), fresh);
  assert.deepEqual(calls, ["https://www.nowtv.com.tr/canli-yayin", fresh]);
});
test("fails closed on denied manifest, encrypted manifest or no eligible URL", async () => {
  for (const response of [
    () => new Response("denied", { status: 403 }),
    () => new Response("#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"key\"\nseg.ts"),
    () => new Response("<html>invalid manifest</html>")
  ]) {
    const fetchImpl = async url => url === fresh ? response() : new Response('"' + fresh + '"');
    assert.equal(await resolveOfficialLive("now", { fetchImpl, now }), null);
  }
  assert.equal(await resolveOfficialLive("unlisted", { fetchImpl: () => { throw Error("unexpected fetch"); }, now }), null);
});
test("TLC accepts opaque token only from its own listed public player host", () => {
  const url = "https://dogus.daioncdn.net/tlc/tlc.m3u8?app=web&token=example";
  assert.deepEqual(extractCandidates("tlc", url, now), [url]);
  assert.deepEqual(extractCandidates("dmax", url, now), []);
});
