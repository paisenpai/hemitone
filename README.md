# HEMORA

A local multitrack audio editor for the web. Sound flows. Formats follow.

## Run
Install Node 22. From the repository root run `npm ci`, then `npm start` and open http://127.0.0.1:4173. The server serves static assets including the separately installed MP3 module. It accepts no uploads. Internet access is unnecessary after installing dependencies. Use localhost or HTTPS for microphone access.

## Edit
- Import one or many files. Each gets a waveform on its own track. The first drop starts at zero. Drop more files onto the open timeline to place them at the pointer time. The Import button always adds tracks at zero.
- Drag the colored clip header to move it. Focus the header and press an arrow key to nudge by 100 ms. Click the waveform to seek or drag across it to select time. Use Space for playback and F to fit. The keyboard icon lists shortcuts.
- Split creates another track. Trim retains the selected interval at its timeline position. Delete cuts a gap or removes the active track when there is no selection. Duplicate creates a simultaneous copy. Effects apply to the selection on the active track or the entire clip. Undo retains up to 30 steps.
- Use the microphone button to record at the cursor, then click again to finish. Recording stops automatically after about 9 minutes 55 seconds. Browser support varies.
- Use the folder icon to save a named project copy or reopen one. Saves are manual and local to this browser and origin. Clearing site data or eviction can remove them. Older Hemora saved files on this origin are available here. Project changes leave originals alone.
- Export the mix, a time selection, or the active clip. Track-only export omits leading timeline space and ignores mute and solo. Gain and master volume still apply. See [formats and limits](CODECS.md).

## Development
The compiled web/engine.wasm is included. To rebuild install [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) and wasm-ld. Keep the Blood bin and share directories together. Add bin to PATH and set BLOOD_WASM_LD if the linker is outside PATH. Run `npm run build` with access to the pinned FLAC package or its cache.

Run `npm test` with Edge, FFmpeg and ffprobe available. The browser suite starts its own loopback server on a temporary port and uses a simulated microphone. Set BROWSER=chrome for installed Chrome. Development fixtures and screenshots live in tests/tmp.

See [architecture](ARCHITECTURE.md), [initial feasibility](FEASIBILITY.md), [milestones](ROADMAP.md) and [Blood notice](BLOOD-LICENSE.txt). The separate [LAME](https://lame.sourceforge.io/) MP3 module has its own license described in CODECS.md.
