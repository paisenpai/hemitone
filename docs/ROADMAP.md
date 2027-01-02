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

## Shipped product milestones

All four milestones are implemented. Device verification remains open below. The editor and CLI share local file workflows, including files saved by yt-dlp. CLI help exposes the supported options, and JSON reports support local automation. Direct URL downloads remain a separate product decision.

1. **Audio editing** — Reduce steady background noise, change pitch without changing duration, and change tempo while preserving pitch. Test selections, stereo alignment, timing, undo and batch edits.
2. **Quick Convert** — Add output formats, presets for voice, music, video and archiving, and estimated file sizes before conversion. Keep unsupported codecs out of the browser picker. Support two-hour files, a wider queue with a liquid fill inside each download button, per-file settings and individual or ZIP downloads. Verify the 120-minute boundary with npm run test:quick-long.
3. **Professional tools** — Plot frequency spectra, inspect spectrograms, and normalize perceived loudness. Provide CLI analysis and export options for scripts and agents.
4. **Project management** — Open, drop and export self-contained .hemitone files. Rename, search, star and group local copies in folders. Run `npm run test:projects` for integrity, duplicate names and a round trip between isolated browser profiles without original audio. Verify transfers on physical devices when available.

Confirmation dialogs and ribbon labels are covered by the browser suite.

## Security and resource checks

See [the review](SECURITY-RESOURCES.md) for storage behavior, cancellation tests, memory limits and outstanding verification.

## Automated verification

- [macOS Safari passed](https://github.com/paisenpai/hemitone/actions/runs/53276577511) playback, WAV and MP3 export, partial batch conversion, queue clearing and playback after returning to the editor. On the deployed site, a streamed WAV converted alongside an empty file. The error named the failed file and clearing the queue restored keyboard focus.

- The installed Chrome app retained its active version during editing, upgraded after closing and converted two WAV files offline. The test decodes both MP3 files in the ZIP, accepts unspecified lengths from an FFmpeg pipe and rejects an incomplete PCM frame.
- Edge and Firefox reopened portable projects offline. A separate Edge-to-Firefox transfer produced a byte-identical WAV with no access to the original browser profile. Run `npm run test:transfer`. Windows WebKit loaded the offline shell but lacked Web Audio.
- With touch emulation, `npm run test:resources` exercised two 24-second stereo files, twelve zoom changes and two conversions. The main page’s sampled V8 backing storage reached 32.64 MiB during conversion and returned to 16.37 MiB after collection on both clears. Worker shutdown and file URL release passed. These figures exclude browser-native allocations, workers and GPU memory.
- Keyboard and accessibility tree tests cover the first failed file and its reason, focus after queue removal, cancellation and export retry. Verify the spoken experience separately.
- `npm run test:drift` detected all 13 synthetic markers over one minute through recording and WAV and FLAC export. Maximum relative error in the captured take was under 0.023 ms on the test host. This excludes fixed startup delay and physical audio hardware.

## Local studio milestones

First implementations of all five milestones landed together. Keep audio, jobs and speech models on the device. No paid services, accounts or remote inference. Direct URL imports are now available through the CLI and local companion.

1. **Smart editing** — Detect silence in a clip, trim quiet edges, ripple delete a selection on the active track and navigate labeled markers.
2. **Advanced conversion** — Extract sound from local videos, edit tags and cover art, and reuse conversion presets.
3. **Mixing** — Schedule track volume envelopes, audition effects and limit the master during playback and export.
4. **CLI workflows** — Apply local JSON pipelines, watch folders and report per-file outcomes for automation.
5. **Transcription** — Run a local speech model, search timestamped text and export SRT or WebVTT.

Run `npm run test:studio` for editor, conversion, CLI workflow and transcript checks. For real offline inference, set `HEMITONE_SPEECH_SAMPLE` and `HEMITONE_SPEECH_MODEL` to local speech and a matching Whisper GGML file. Edge and native whisper-cli both recognized the synthetic English sample using Tiny English Q5_1. Model files stay outside the repository.

Current limits include MP3-only tag editing in the app, browser-dependent video decoding and short single-clip effect previews. Physical-device verification and sustained memory tests on long speech recordings remain open.

## Milestone 6 — Media acquisition

Implemented local yt-dlp integration in the CLI and app. The hosted app guides users to the loopback companion. The companion supports public links, previews up to 50 playlist items, downloads with progress and cancellation, and opens completed audio in the editor or Quick Convert. MP3 artwork is optional. The CLI supports JSON, naming, artwork and optional transcription.

Run `npm run test:links` for mocked acquisition, CLI and browser checks. Set `HEMITONE_TEST_YTDLP=1` for the installed yt-dlp synthetic loopback test. The provider receives the source request and may block unsupported or restricted links. Live streams and authenticated media are outside the current scope.

The [link workflow skill](skills/hemitone-links/SKILL.md) records the verification steps. Physical devices and real provider compatibility remain unverified.

## Hardware and accessibility verification

1. Verify audible playback on iPhone Safari with the ringer silenced, after an interruption and after microphone use. Emulated mobile tests verify session selection and samples at the Web Audio destination. Test touch editing and Quick Convert on physical phones. Measure peak memory during import, waveform zoom and batch conversion. Also transfer a project between a phone and a desktop.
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
