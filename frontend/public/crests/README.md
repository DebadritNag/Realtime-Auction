# Crest assets
The Crest Auction inventory is exactly these 10 real club crests (PNG, transparent). Sources and licence notes: `CREDITS.md`.

`manifest.json` is the inventory. Order is the auction order. Ids are stable (`barcelona`, `real-madrid`, `bayern-munich`, `chelsea`, `arsenal`, `manchester-city`, `inter-milan`, `ac-milan`, `liverpool`, `psg`).

The backend reads its own copy at `backend/data/crests/manifest.json`; a test asserts both files are identical. The backend rejects a manifest that does not have exactly 10 entries or that marks an entry `placeholder: true`, so generated crests cannot be added silently. The host cannot add or replace crests from the UI.

A room freezes its crest list when the host starts the crest auction. Rooms created before this change keep their old frozen lots; their missing images render the crest name instead of crashing.
