# TATA 0.2.9 — Nuvio native source repository

Reference-based integration of published plugin manifests: Anthology 1.8.45 (33 entries), İzlelan 1.14.646 (38 entries).

Install in Nuvio's **Plugins > Add repository**, not the Stremio-protocol Addons screen:

https://tata-d692.onrender.com/nuvio-sources/manifest.json

Original provider IDs, names, metadata and publisher-hosted JavaScript URLs are preserved; relative script paths become absolute URLs. No scripts are copied or executed on Render. Publishers remain responsible for availability, content permissions and licensing. This is a versioned manifest snapshot, not a claim that every provider plays successfully. Use only with applicable authorization.

The existing unified addon and unified plugin are unchanged. The native repository does not impose a global five-second deadline, top-three result cap, common stream name, or cross-source audio/subtitle merging. Names are deliberately preserved for diagnosis. These aggregation features require a compatible client runtime or reviewed authorized server adapters and actual playback tests.

Sources: https://github.com/falsisdev/anthology and https://izlelan.com/manifest.json.
