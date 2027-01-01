# Editor milestones

The multitrack workflow replaces the original queue-first player. FEASIBILITY.md records the initial prototype measurements.

## Verified on Windows Edge
- Build Blood Wasm. Open a dropped file and a multi-file selection. Measure peaks, play, pause, move, select, trim, undo, redo and split.
- Render a selection, apply silence and undo. Decode downloaded WAV, FLAC, MP3 and AIFF independently. Check the muted mix and alignment after dragging. See CODECS.md.
- Reopen a saved project after reload. Reject damaged input without removing tracks. Capture with a fake microphone. Exercise 1366×800, 375×740 and 740×375 viewports.

- Verify timing, panning, mixdown, generators and 21 effects including undo. Check project save and restore, selection snapping and playback speed independent of export.

- Split clips on the same track, trim and restore edges, compare exported samples and reopen mixed legacy and multi-clip projects.

## Remaining work
- Validate physical touch, microphones, headphone monitoring, keyboard accessibility, Firefox, Safari and storage quota failures.
- Consider moving clips between tracks, metering and additional DSP. Verify synchronization across long recordings.
- Bound memory per project. Add cancellable streaming and batch output with independent format checks.
- Test installation, offline reload, cache upgrades and native Blood host integration before packaging.
