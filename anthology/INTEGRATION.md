# TATA 0.2.7 — Embedded Anthology
The Anthology 1.8.45 bundled provider code is copied byte-for-byte from
falsisdev/anthology commit ebed015a1cdd5118b06783977271f891da91ada1
(uploaded anthology-main ZIP verified against the source for representative files).
No Anthology compiled provider source is modified.
The wrapper is at providers/anthology-adapter.js and the existing M3U system is retained.
TV/channel scrapers are excluded from execution.
The separately preserved original manifest may still list TV categories.
The legacy providers/M3U/ListM3u.js archive is preserved but not executed because it also processes channels.

Rollback:
  backup/v0.2.6 → 2d79dda9acdb883866de1969b087df8ee8426800
  feature/anthology-v0.2.7 → candidate only until verified
The initial Anthology response waits up to 25000 ms (ANTHOLOGY_WAIT_MS, max 28000) for all providers.
Provider tasks continue beyond the first response up to ANTHOLOGY_PROVIDER_TIMEOUT_MS (default 90000 ms),
and late results are cached for subsequent Nuvio requests to the same title.
No adapter can guarantee upstream providers will respond, or that Nuvio will re-request after a timeout.
Run `npm run test:anthology-aggregation` for deterministic fast/slow/failure behavior.
External provider/network availability is not guaranteed by static validation.
License: see anthology/LICENSE. Stream redistribution rights are separate from code licensing.

Original source code and compiled modules are included under anthology/src and anthology/providers.
Integrity manifest: anthology/ORIGINAL_SHA.json. Smoke check: npm run test:anthology.
