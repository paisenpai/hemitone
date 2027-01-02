---
name: hemitone-links
description: Verify Hemitone's local yt-dlp link imports, CLI downloads, companion security and user journeys when changing acquisition workflows.
---

# Hemitone link imports

Read the existing Hemitone workflow and testing skills. Keep media processing local and use public links only when the user authorizes the source. Prefer synthetic fixtures and mocked providers for routine tests.

- Trace the hosted setup screen, private loopback session, preview, selection, editor and Quick Convert handoff. Verify keyboard dismissal, cancellation, retry, partial success and cleanup.
- Run `npm run test:links` for URL validation, subprocess mocks, CLI outcomes and browser authorization. Run `npm test` for regression coverage.
- For a real installed yt-dlp check against the synthetic loopback fixture, set `HEMITONE_TEST_YTDLP=1` and run `node tests/media.mjs`. This requires yt-dlp and FFmpeg on PATH.
- Check packaged companion assets with `npm pack ./cli` in a temporary directory. Never publish a package as part of testing.
- Keep session tokens out of logs. Verify origin, host and bearer checks, bounded transfers and temporary file removal. Record any unverified provider or physical-device behavior.
