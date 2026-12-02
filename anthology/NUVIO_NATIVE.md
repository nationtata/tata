# TATA 0.2.7 — native Nuvio providers

**Problem:** The previous version executes Anthology's bundled provider code on
Render (Node.js), whereas the original Anthology manifest lists provider scripts
for execution by Nuvio on the user's device. Thus equal source files alone cannot
guarantee equal results, especially when an upstream site treats mobile/home IPs
and server IPs differently.

**Fix:** The unchanged Anthology 1.8.45 provider scripts are served from the
TATA domain, and TATA's Stremio manifest now advertises the 32 original,
enabled, non-TV Nuvio scrapers in a `scrapers` array. It still advertises the
existing stream resource for TATA's M3U and server-side fallback. The original
runtime-specific metadata, idPrefixes, resource definitions and filenames are
kept for all 32 providers, with only a relative filename prefix applied to the
combined manifest.

Installable Nuvio-specific manifest, if Nuvio ignores the additional
`scrapers` field in a combined Stremio manifest:
`https://tata-d692.onrender.com/anthology/manifest.json`

This dedicated manifest has exactly the same schema as Anthology's original
manifest. The unchanged JS bundles live at
`https://tata-d692.onrender.com/anthology/providers/<provider>.js`.
The config is served at `/anthology/config.json`. TV/channel scraper files
cannot be fetched through these routes.

The existing TATA root manifest remains at `/manifest.json`, and M3U
search/stream endpoints are unchanged. We deliberately keep the previous
Render provider adapter temporarily for compatibility. If Nuvio runs both
native and server providers simultaneously, duplicate cards might appear;
this should be reviewed after an on-device Nuvio test before disabling the
server fallback.

Test: `npm run test:anthology-client` launches TATA locally, checks both
manifests, retrieves every JS file, compares the HTTP response bytes with
the original Anthology Git blob SHA, verifies TV exclusion, and checks that
the stream resource was preserved. The test does not access streaming sites.

**Limits:** Nuvio's recognition of mixed Stremio + native scraper manifests
cannot be confirmed in GitHub Actions. A device test is still necessary. Any
upstream website's accessibility or authorization remains independent of the
code integration. The existing `backup/v0.2.6` rollback branch remains intact.
