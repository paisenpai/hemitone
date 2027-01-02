# Editor milestones

The multitrack workflow replaces the original queue-first player. FEASIBILITY.md records the initial prototype measurements.

## Verified on Windows Edge
- Build Blood Wasm. Open a dropped file and a multi-file selection. Measure peaks, play, pause, move, select, trim, undo, redo and split.
- Render a selection, apply silence and undo. Decode downloaded WAV, FLAC, MP3 and AIFF independently. Check the muted mix and alignment after dragging. See CODECS.md.
- Reopen a saved project after reload. Reject damaged input without removing tracks. Capture with a fake microphone. Exercise 1366×800, 375×740 and 740×375 viewports.

- Verify timing, panning, mixdown, generators and 25 effects including undo. Check project save and restore, selection snapping and playback speed independent of export.

- Split clips on the same track, trim and restore edges, compare exported samples and reopen mixed legacy and multi-clip projects.
- Move clips between tracks by pointer and keyboard, undo, resize, pan in the mixer and adjust fades. Check track, master and simulated microphone meters.
- Decode ZIP entries and chunked PCM with FFmpeg, cancel export and simulate a storage quota failure. Check 601 seconds of alignment with a split across 60 WAV chunk boundaries.

## Hemitone command-line tool

- Preview in development. Pack the private Node.js CLI with `npm pack ./cli` and install the archive globally. Run `hemitone convert input.wav --to mp3` or `hemitone analyze input.wav --json`.
- Use local FFprobe and FFmpeg for stream discovery, decoding, resampling and conversion. Reuse the WebAssembly peak detector for streamed analysis.
- Verify all eight output formats, lossless round trips, levels, invalid files, destination collisions and cleanup with `npm run test:cli`. Check the packed command from outside the checkout.

## Quick batch conversion in the app and CLI

- Open Quick convert from the home screen or File menu. Choose or drop multiple files, set format and quality, then download successful results together without opening tracks or retaining imports.
- Accept paths, folders and quoted globs in the local CLI. Support output folders, filename templates, duplicate handling, per-file errors, JSON results and distinct partial-success exit codes.
- Run `npm run test:batch` for mixed inputs, duplicate names, invalid audio, partial failures, original file preservation and ZIP contents. Include local WebM recordings with yt-dlp style filenames.
- Separate decision for a later milestone: whether to support direct URL downloading. The current workflow hands local files from yt-dlp to Hemitone. No media hosting is required.

## Offline and native checks
- [Safari audio checks](https://github.com/paisenpai/hemitone/actions/runs/53179844104) passed. The installed Chrome PWA upgraded and prepared a two-file ZIP offline.
- Edge passed installability checks. Edge and Firefox reloaded offline, generated audio, metered playback and exported MP3. Windows WebKit loaded the offline shell but lacked Web Audio. Cache cleanup preserved unrelated caches.
- The Blood 0.0.29 engine and C host [passed on Linux x64, Windows x64 and macOS ARM64](https://github.com/paisenpai/hemitone/actions/runs/53177384426).

## Product roadmap

Work on the first three milestones runs in parallel. The editor and CLI share local file workflows, including files saved by yt-dlp. CLI commands should expose options through help, provide machine-readable results and preserve originals.

1. **Audio editing** — Reduce steady background noise, change pitch without changing duration, and change tempo while preserving pitch. Test selections, stereo alignment, timing, undo and batch edits.
2. **Quick Convert** — Add output formats, presets for voice, music, video and archiving, and estimated file sizes before conversion. Keep unsupported codecs out of the browser picker. Support two-hour files, a wider queue with a liquid fill inside each download button, per-file settings and individual or ZIP downloads. Verify the 120-minute boundary with npm run test:quick-long.
3. **Professional tools** — Plot frequency spectra, inspect spectrograms, and normalize perceived loudness. Provide CLI analysis and export options for scripts and agents.
4. **Project management** — Open, drop and export self-contained .hemitone files. Rename, search, star and group local copies in folders. Run `npm run test:projects` for integrity, duplicate names and a round trip between isolated browser profiles without original audio. Verify transfers on physical devices when available.

Use Hemitone dialogs for confirmations, keep ribbon labels free of trailing dots and distinguish local processing from any future URL download feature.

## Security and resource checks

See [the review](SECURITY-RESOURCES.md) for storage behavior, cancellation tests, memory limits and outstanding verification.

## Hardware and accessibility verification

1. Verify audible playback on iPhone Safari with the ringer silenced, after an interruption and after microphone use. Emulated mobile tests verify session selection and samples at the Web Audio destination. Test touch editing and Quick Convert on physical phones. Measure peak memory during import, waveform zoom and batch conversion. Current tests use emulated touch and estimate canvas storage.
2. Verify spoken screen reader feedback for menus, clip timing, dialogs and conversion errors. Keyboard and accessibility tree tests passed.
3. Measure long-duration microphone drift with real hardware and headphone monitoring. A short microphone test and synthetic timing checks passed.

## Lowest priority — packaging and release

- Rebuild Windows, Linux and macOS desktop previews with Quick Convert. Earlier previews passed launch tests on Windows, [Linux and macOS](https://github.com/paisenpai/hemitone/actions/runs/53179844161).
- Verify CLI installation on Windows, Linux and macOS and confirm the package name before publishing to npm.

## Reproduce the Linux host check

From the repository root with Blood 0.0.29, a C compiler and the pinned FLAC package available, run

```sh
mkdir -p tests/tmp
(cd engine && blood build --target x86_64-unknown-linux-gnu --emit staticlib --emit-header ../tests/tmp/hemitone.h -o ../tests/tmp/libhemitone.a --opt 2)
cc -Itests/tmp tests/native.c tests/tmp/libhemitone.a -lm -ldl -pthread -o tests/tmp/host
tests/tmp/host
```
