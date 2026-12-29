"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveAnthologyLive, normalizeStreams, isReplacedAnthologyEntry, insertAnthologyStreams, TARGETS } = require("../providers/anthology-live");
const urls = [{ url: "https://example.com/a.m3u8", title: "Current HD", headers: { "User-Agent": "test", "Authorization": "not-relayed" } }, { url: "https://example.com/b.m3u8" }];
const response = streams => ({ ok: true, json: async () => ({ streams }) });
test("only 14 targets; excluded channels never fetch", async () => {
  assert.equal(Object.keys(TARGETS).length, 14);
  for (const id of ["bbc-earth", "love-nature", "bbc-news", "trt-1"]) {
    let calls = 0;
    assert.deepEqual(await resolveAnthologyLive(id, async () => { calls++; }), []);
    assert.equal(calls, 0);
  }
});
test("first channel request retrieves published descriptor; no account credentials forwarded", async () => {
  const calls = [];
  const streams = await resolveAnthologyLive("discovery-channel", async (url, options) => {
    calls.push([url, options]); return response(urls);
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /\/stream\/tv\/tv%3Adiscoverychannel\.tr\.json\?v=\d+$/);
  assert.equal(calls[0][1].cache, "no-store");
  assert.deepEqual(streams.map(s => s.name), ["Ana", "Alternatif"]);
  assert.deepEqual(streams[0].headers, { "User-Agent": "test" });
  assert.equal(streams[0].behaviorHints.isLive, true);
});
test("no stream-url cache; next opening gets a new descriptor", async () => {
  let calls = 0;
  const fetcher = async () => response([{ url: "https://example.com/" + (++calls) + ".m3u8" }]);
  const first = await resolveAnthologyLive("nickelodeon", fetcher);
  const second = await resolveAnthologyLive("nickelodeon", fetcher);
  assert.equal(calls, 2);
  assert.notEqual(first[0].url, second[0].url);
});
test("invalid, duplicate, insecure, private and account-authenticated URLs excluded", () => {
  const result = normalizeStreams({streams: [...urls, urls[0], {url:"http://example.com/c.m3u8"}, {url:"https://127.0.0.1/c.m3u8"}, {url:"https://example.com/c.m3u8?username=x&password=y"}, {url:"https://x:y@example.com/c.m3u8"}, {url:"https://example.com/c.mp4"}]}, false);
  assert.equal(result.length, 2);
  assert.ok(result.every(s => s.name === "Alternatif"));
});
test("raw catalog fallback on first request if Pages unavailable", async () => {
  const calls = [];
  const results = await resolveAnthologyLive("tivibu-spor-1", async url => {
    calls.push(url);
    if (calls.length === 1) return {ok:false,status:410};
    return response(urls);
  });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /^https:\/\/raw\.githubusercontent\.com\//);
  assert.equal(results.length, 2);
  assert.ok(results.every(s => s.name === "Alternatif"));
});
test("unavailable catalog preserves existing records, no exception", async () => {
  assert.deepEqual(await resolveAnthologyLive("national-geographic", async () => { throw new Error("offline"); }), []);
  const existing = [{name:"Ana",url:"https://example.com/old.m3u8"}];
  assert.equal(insertAnthologyStreams("national-geographic", existing, []), existing);
});
test("only targeted existing entries replaced; sports main and unmarked alternatives preserved", () => {
  assert.equal(isReplacedAnthologyEntry("discovery-channel", {name:"Ana"}), true);
  assert.equal(isReplacedAnthologyEntry("discovery-channel", {name:"Alternatif"}), false);
  assert.equal(isReplacedAnthologyEntry("bein-sports-1",{name:"Ana"}), false);
  assert.equal(isReplacedAnthologyEntry("bein-sports-1",{name:"Alternatif",anthology:true}), true);
  assert.equal(isReplacedAnthologyEntry("bein-sports-1",{name:"Alternatif"}), false);
  assert.equal(isReplacedAnthologyEntry("bbc-earth",{name:"Ana",anthology:true}), false);
  const existing = [{name:"Ana"},{name:"Alternatif",title:"existing"}];
  const fresh = [{name:"Alternatif",title:"Fresh"}];
  assert.deepEqual(insertAnthologyStreams("bein-sports-1", existing, fresh), [existing[0],fresh[0],existing[1]]);
});
