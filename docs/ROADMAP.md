# Editor milestones

The multitrack workflow replaces the original queue-first player. FEASIBILITY.md records the initial prototype measurements.

## Verified on Windows Edge
- Build Blood Wasm. Open a dropped file and a multi-file selection. Measure peaks, play, pause, move, select, trim, undo, redo and split.
- Render a selection, apply silence and undo. Decode downloaded WAV, FLAC, MP3 and AIFF independently. Check the muted mix and alignment after dragging. See CODECS.md.
- Reopen a saved project after reload. Reject damaged input without removing tracks. Capture with a fake microphone. Exercise 1366×800, 375×740 and 740×375 viewports.

- Verify timing, panning, mixdown, generators and 21 effects including undo. Check project save and restore, selection snapping and playback speed independent of export.

- Split clips on the same track, trim and restore edges, compare exported samples and reopen mixed legacy and multi-clip projects.
- Move clips between tracks by pointer and keyboard, undo, resize, pan in the mixer and adjust fades. Check track, master and simulated microphone meters.
- Decode ZIP entries and chunked PCM with FFmpeg, cancel export and simulate a storage quota failure. Check 601 seconds of alignment with a split across 60 WAV chunk boundaries.

## Offline and native checks
- Edge passed installability checks. Edge and Firefox reloaded offline, generated audio, metered playback and exported MP3. Windows WebKit loaded the offline shell but lacked Web Audio. Cache cleanup preserved unrelated caches.
- Blood 0.0.29 cross-compiled the Linux x86-64 static library. A relocatable link against tests/native.c resolved all six engine exports. Runtime execution is pending. Windows DLL linking needs MSVC runtime libraries.

## Remaining work
- Check physical touch, microphones, headphone monitoring, Safari audio, screen readers and drift in real recordings.
- Test an actual PWA installation and upgrade with a previous release open. Measure peak memory on mobile and stream compressed formats.
- Run the native host on Linux, build on Windows with the C++ build tools, and verify macOS before packaging.

## Reproduce the Linux host check

From the repository root with Blood 0.0.29, a C compiler and the pinned FLAC package available, run

```sh
mkdir -p tests/tmp
(cd engine && blood build --target x86_64-unknown-linux-gnu --emit staticlib --emit-header ../tests/tmp/hemitone.h -o ../tests/tmp/libhemitone.a --opt 2)
cc -Itests/tmp tests/native.c tests/tmp/libhemitone.a -lm -ldl -pthread -o tests/tmp/host
tests/tmp/host
```
