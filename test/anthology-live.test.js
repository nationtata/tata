"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveAnthologyLive, normalizeStreams, isReplacedAnthologyEntry, insertAnthologyStreams, TARGETS } = require("../providers/anthology-live");
const paused = ["discovery-channel", "national-geographic", "nickelodeon",
  "bein-sports-1", "bein-sports-2", "bein-sports-3", "s-sport", "s-sport-2",
  "spor-smart", "spor-smart-2", "tivibu-spor-1", "tivibu-spor-2", "eurosport-1", "eurosport-2"];
test("paused live channels never request Anthology or return dynamic alternatives", async () => {
  assert.equal(Object.keys(TARGETS).length, 0);
  let calls = 0;
  for (const id of [...paused, "trt-1", "bbc-earth", "love-nature", "bbc-news"]) {
    assert.deepEqual(await resolveAnthologyLive(id, async () => { calls++; }), []);
  }
  assert.equal(calls, 0);
});
test("manual main and alternative streams remain unchanged for all paused channels", () => {
  const existing = [{name:"Ana",url:"https://example.com/main.m3u8"},
    {name:"Alternatif",url:"https://example.com/manual.m3u8"}];
  const fresh = [{name:"Alternatif",url:"https://example.com/dynamic.m3u8"}];
  for (const id of paused) {
    assert.equal(insertAnthologyStreams(id, existing, fresh), existing);
    for (const entry of existing) assert.equal(isReplacedAnthologyEntry(id, entry), false);
  }
});
test("normalization still excludes invalid and account-authenticated URLs", () => {
  const a = { url:"https://example.com/a.m3u8", headers: {"User-Agent":"test","Authorization":"not-relayed"} };
  const results = normalizeStreams({ streams: [a,a,{url:"https://example.com/b.m3u8"},
    {url:"http://example.com/c.m3u8"},{url:"https://127.0.0.1/c.m3u8"},
    {url:"https://example.com/c.m3u8?username=x&password=y"},{url:"https://x:y@example.com/c.m3u8"},
    {url:"https://example.com/c.mp4"}] }, false);
  assert.equal(results.length,2);
  assert.ok(results.every(s=>s.name==="Alternatif"));
  assert.deepEqual(results[0].headers,{"User-Agent":"test"});
});
