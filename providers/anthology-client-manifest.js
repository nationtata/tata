"use strict";
/**
 * Exposes the original Anthology 1.8.45 Nuvio provider definitions to Nuvio.
 * Unlike the Render adapter, these providers run in Nuvio's native runtime.
 * The compiled scripts are served without modifying a byte of source code.
 */
const original = require("../anthology/manifest.json");
const path = require("node:path");

const CLIENT_PROVIDERS = Object.freeze(
  original.scrapers.filter(provider =>
    provider.id !== "anthology_tv" &&
    provider.enabled !== false &&
    /^providers\/[a-z0-9_-]+\.js$/i.test(provider.filename) &&
    Array.isArray(provider.supportedTypes) &&
    provider.supportedTypes.some(type => ["movie", "series", "tv", "anime"].includes(type))
  )
);
const IDS = new Set(CLIENT_PROVIDERS.map(provider => provider.id));
const PROVIDERS_DIR = path.join(__dirname, "../anthology/providers");

function clientScrapers(base = "") {
  return CLIENT_PROVIDERS.map(provider => ({
    ...provider,
    filename: base + provider.filename
  }));
}

function clientManifest() {
  return {
    name: "TATA Anthology Kaynakları",
    version: "0.2.7",
    author: "TATA / Anthology",
    description: "Anthology 1.8.45 film, dizi ve anime sağlayıcıları; canlı TV hariç.",
    scrapers: clientScrapers()
  };
}

function clientProviderFile(id) {
  if (!IDS.has(id)) return null;
  return path.join(PROVIDERS_DIR, id + ".js");
}

module.exports = { clientScrapers, clientManifest, clientProviderFile, clientCount: IDS.size };
