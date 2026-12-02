"use strict";
// Deterministic contract tests: no external network traffic or provider changes.
const assert = require("node:assert/strict");
const path = require("node:path");
const integrity = require("../anthology/ORIGINAL_SHA.json");
const ids = Object.keys(integrity.files)
  .filter(file => /^providers\/[^/]+\.js$/.test(file))
  .map(file => path.basename(file, ".js"));
assert.equal(ids.length, 36);
const calls = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
for (const [i, id] of ids.entries()) {
  const filename = require.resolve("../anthology/providers/" + id + ".js");
  require.cache[filename] = {
    id: filename, filename, loaded: true,
    exports: {
      getStreams: async (tmdbId, type, season, episode) => {
        calls.push({ provider: id, tmdbId, type, season, episode });
        if (i === 0) {
          await pause(5);
          return [{ url: "https://example.test/fast.m3u8", name: "Fast", subtitles: [{ url: "https://example.test/tr.vtt", lang: "tr" }] }];
        }
        if (i === 1) {
          await pause(105);
          return [{ url: "https://example.test/late.m3u8", headers: { Referer: "https://example.test/" } }];
        }
        if (i === 2) return { streams: [{ externalUrl: "https://example.test/external" }] };
        if (i === 3) return [{ ytId: "abcdefghijk" }];
        if (i === 4) throw new Error("expected mock failure");
        return [];
      }
    }
  };
}
const { getAnthologyStreams, getAnthologyProviderStatus } =
  require("../providers/anthology-adapter");

async function main() {
  process.env.ANTHOLOGY_WAIT_MS = "40";
  const started = Date.now();
  const early = await getAnthologyStreams("movie", "tmdb:603");
  assert.ok(Date.now() - started < 100, "First response is bounded");
  assert.equal(early.length, 3, "Fast providers included");
  assert.ok(!early.some(x => x.url?.includes("late")), "Slow provider still running");

  await pause(145);
  const late = await getAnthologyStreams("movie", "tmdb:603");
  assert.equal(late.length, 4, "Late results retained for next request");
  assert.ok(late.some(x => x.url === "https://example.test/late.m3u8"), "Late source present");
  assert.ok(late.some(x => x.externalUrl), "External source preserved");
  assert.ok(late.some(x => x.ytId), "YouTube source preserved");
  const fast = late.find(x => x.url?.includes("fast"));
  assert.ok(fast.subtitles?.length, "Subtitles preserved");
  const slow = late.find(x => x.url?.includes("late"));
  assert.equal(slow.behaviorHints.proxyHeaders.request.Referer, "https://example.test/");

  const movieCalls = calls.filter(x => x.tmdbId === "603");
  assert.equal(movieCalls.length, 36, "Providers searched only once for cached content");
  assert.ok(movieCalls.every(x => x.type === "movie"));
  process.env.ANTHOLOGY_WAIT_MS = "170";
  const series = await getAnthologyStreams("series", "tmdb:83121:1:2");
  assert.equal(series.length, 4, "Slow provider included in first response when wait is sufficient");
  const tvCalls = calls.filter(x => x.tmdbId === "83121");
  assert.equal(tvCalls.length, 36, "Every VOD provider invoked for series");
  assert.ok(tvCalls.every(x => x.type === "tv" && x.season === 1 && x.episode === 2));
  const state = getAnthologyProviderStatus();
  assert.equal(state.selected, 36);
  assert.equal(state.lastSearch.complete, true);
  assert.equal(state.lastSearch.pending.length, 0);
  assert.equal(state.lastSearch.streamCount, 4);
  console.log("Anthology aggregation tests passed (complete, delayed, cached, movie/series, external, subtitles, headers).");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
