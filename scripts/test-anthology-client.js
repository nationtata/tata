"use strict";
/**
 * Contract test for the Nuvio-side Anthology source distribution.
 * Uses a local HTTP server. No external streaming sites are contacted.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");
const original = require("../anthology/manifest.json");
const originalHash = require("../anthology/ORIGINAL_SHA.json");

const root = path.resolve(__dirname, "..");
const expected = original.scrapers.filter(x => x.id !== "anthology_tv" && x.enabled !== false);
const expectedIds = new Set(expected.map(x => x.id));
assert.equal(expected.length, 32, "Original Anthology should contain 32 non-TV Nuvio providers");

function getPort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  const port = await getPort();
  const origin = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, ["addon.js"], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", chunk => { logs = (logs + String(chunk)).slice(-7000); });
  }
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error("TATA exited: " + logs);
      try {
        const response = await fetch(origin + "/manifest.json", { signal: AbortSignal.timeout(1000) });
        if (response.ok) { ready = true; break; }
      } catch {}
      await delay(100);
    }
    assert.ok(ready, "TATA HTTP server did not start: " + logs);

    const nativeResponse = await fetch(origin + "/anthology/manifest.json");
    assert.equal(nativeResponse.status, 200);
    const native = await nativeResponse.json();
    assert.equal(native.scrapers.length, 32);
    assert.deepEqual(new Set(native.scrapers.map(x => x.id)), expectedIds);
    assert.ok(!native.scrapers.some(x => x.id === "anthology_tv"));
    assert.ok(native.scrapers.every(x => x.filename === "providers/" + x.id + ".js"));

    const combinedResponse = await fetch(origin + "/manifest.json");
    assert.equal(combinedResponse.status, 200);
    const combined = await combinedResponse.json();
    assert.ok(combined.resources.some(x => x.name === "stream"));
    assert.ok(combined.types.includes("movie") && combined.types.includes("series"));
    assert.equal(combined.scrapers.length, 32);
    assert.deepEqual(new Set(combined.scrapers.map(x => x.id)), expectedIds);
    assert.ok(combined.scrapers.every(x => x.filename === "anthology/providers/" + x.id + ".js"));

    for (const provider of expected) {
      const url = origin + "/" + combined.scrapers.find(x => x.id === provider.id).filename;
      const response = await fetch(url);
      assert.equal(response.status, 200, "Provider script missing: " + provider.id);
      assert.match(response.headers.get("content-type") || "", /javascript/);
      const buffer = Buffer.from(await response.arrayBuffer());
      const actualSha = crypto.createHash("sha1")
        .update("blob " + buffer.length + "\0")
        .update(buffer)
        .digest("hex");
      assert.equal(actualSha, originalHash.files[provider.filename],
        "Server modified Anthology provider: " + provider.id);
    }

    const tv = await fetch(origin + "/anthology/providers/anthology_tv.js");
    assert.equal(tv.status, 404, "Live TV provider must not be served");
    const unknown = await fetch(origin + "/anthology/providers/not-a-real-provider.js");
    assert.equal(unknown.status, 404, "Unexpected provider must not be served");
    const config = await fetch(origin + "/anthology/config.json");
    assert.equal(config.status, 200);
    assert.ok((await config.json()).urls);

    console.log("Native Nuvio distribution passed: 32 original provider scripts, exact SHA, both manifests, no live TV; TATA stream resource retained.");
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", resolve);
      setTimeout(resolve, 2000).unref();
    });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
