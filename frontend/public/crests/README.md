# Crest assets

These are **custom placeholder shields** with invented, neutral names. They are not real club badges and must not be presented as official branding.

## Add or replace a crest
1. Put the image (`.svg`, `.png` or `.webp`) in this folder.
2. Add or edit its entry in `manifest.json` (`id` unique, `name` 2-40 characters, `image` = `/crests/<file>`, `placeholder` true for custom art).
3. Copy the same `manifest.json` to `backend/data/crests/manifest.json`. The backend reads its own copy and a test asserts both files are identical.
4. Keep at least 15 entries (a room uses the first 10-15, as chosen by the host). Order in the manifest is the auction order.

A room freezes its crest list when the host starts the crest auction. Later edits never change a room that already started.
