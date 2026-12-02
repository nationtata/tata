"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const assert = require("assert/strict");
const data = require("../anthology/ORIGINAL_SHA.json");
const root = path.resolve(__dirname, "../anthology");
let verified = 0;
for (const [name, expected] of Object.entries(data.files)) {
  const content = fs.readFileSync(path.resolve(root, name));
  const actual = crypto.createHash("sha1")
    .update("blob " + content.length + "\0")
    .update(content).digest("hex");
  assert.equal(actual, expected, "Original Anthology modified: " + name);
  verified++;
}
const sourceModules = Object.keys(data.files).filter(p => /^providers\/[^/]+\.js$/.test(p));
assert.equal(sourceModules.length, 36, "VOD/anime module count");
for (const p of sourceModules) {
  const mod = require(path.join(root, p));
  assert.equal(typeof mod.getStreams, "function", "No getStreams: " + p);
}
const version = require("../package.json").version;
assert.equal(version, "0.2.7");
console.log("Anthology original Git blobs OK:", verified);
console.log("VOD/anime getStreams exports OK:", sourceModules.length);
console.log("No live-TV source modules loaded.");
