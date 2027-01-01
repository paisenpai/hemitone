# HEMITONE

A local multitrack audio editor for the web. Sound flows. Formats follow.

## Run
Install Node 22. From the repository root run `npm ci`, then `npm start` and open http://127.0.0.1:4173. The server serves static assets including the separately installed MP3 module. It accepts no uploads. Internet access is unnecessary after installing dependencies. Use localhost or HTTPS for microphone access. Keep the same address and port to access offline assets and project copies. Browser installation is optional.

## Edit
- Import one or many files. Each gets a waveform on its own track. The first drop starts at zero. Drop more files onto the open timeline to place them at the pointer time. The Import button always adds tracks at zero.
- Drag the colored clip header to move it. Use Left or Right to nudge a focused header by 100 ms and Up or Down to move between tracks. A drop snaps to a free gap on the destination. Moving the last clip out removes the empty track. Drag the divider under a track to resize it. Click the waveform to seek or drag across it to select time. Use Space for playback and F to fit. The keyboard icon lists shortcuts.
- Press S to split a clip in place. Drag a waveform edge to trim or reveal source audio. Left and right arrow keys adjust a focused edge by 100 ms or one grid step. Clips stop at their neighbors. Trim retains the selected interval at its timeline position. Delete cuts a gap or removes the active clip when there is no selection. Removing the last clip removes its track. Duplicate creates a simultaneous copy. Effects and analysis target one clip at a time. Undo retains up to 30 steps.
- Drag the white dots inward from the top left or bottom right to adjust fades. Tracks → Crossfade Overlap applies complementary fades to the selected clip and a partially overlapping clip on the adjacent track. The track above has priority. Enable Auto Crossfade applies this on header drops for the current session.
- View → Mixer opens the channel strips. Stereo peak meters show track output before master gain and the combined signal after master gain. Hover for dBFS. Red indicates full scale. Mic capture has a separate input meter and no speaker feedback path.
- Use the microphone button to record at the cursor, then click again to finish. Recording stops automatically after about 19 minutes 55 seconds or earlier if the current project has less space. Browser support varies.
- Use the folder icon to save a named project copy or reopen one. Saves are manual and local to this browser and origin. Clearing site data or eviction can remove them. Older Hemitone saved files on this origin are available here. Project changes leave originals alone.
- Export the mix, a time selection, or the active track. Track-only export omits leading timeline space and ignores mute and solo. Gain and master volume still apply. Each track (ZIP) uses the same rule separately for every track. Cancel stops the job after the current render or terminates an active encoder. See [formats and limits](CODECS.md).

## Development
The compiled web/engine.wasm is included. To rebuild install [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) and wasm-ld. Keep the Blood bin and share directories together. Add bin to PATH and set BLOOD_WASM_LD if the linker is outside PATH. Run `npm run build` with access to the pinned FLAC package or its cache.

Run `npm test` with Edge, FFmpeg and ffprobe available. The browser suite starts its own loopback server on a temporary port and uses a simulated microphone. Run npm run test:long for the 601-second alignment check. Set CROSS_BROWSER=1 for additional Firefox and WebKit checks after installing those Playwright browsers. Set BROWSER=chrome for installed Chrome. Development fixtures and screenshots live in tests/tmp.

See [architecture](ARCHITECTURE.md), [initial feasibility](FEASIBILITY.md), [milestones](ROADMAP.md) and [Blood notice](../BLOOD-LICENSE.txt). The separate [LAME](https://lame.sourceforge.io/) MP3 module has its own license described in CODECS.md.

## Editor menus and effects

Use the Effect menu. Pick a category, then a command. Arrow keys navigate menus, Escape backs out. Ctrl/Cmd+R repeats the last successful effect with the same settings while editing. Ctrl/Cmd+Z restores the prior edit.

The 21 built-in effects work on the active clip or its intersection with a time selection. Echo and reverb end at the selected boundary. Change Speed and Pitch resamples the selected audio, shifting the remainder of that clip and subsequent clips on the same track. Other tracks retain their timeline positions. Pitch and tempo cannot be adjusted independently. Analyze provides peak, RMS and full-scale sample count. Generate adds a 440 Hz tone, a 100 Hz–8 kHz chirp, white noise or silence on a new track.

Projects supports keyboard, wheel and swipe navigation. Use left/right to change collections and up/down to choose a save. Press Enter to open. Ctrl/Cmd+S saves a new copy. Starred references live in localStorage and project data remains in IndexedDB.

## Timeline commands
- Select → All (Ctrl/Cmd+A) spans the whole project in time. Editing still targets the active track. Store and recall a cursor position within the current project, or select between that position and the cursor.
- View changes track height and zoom. Show Clipping highlights waveform bins reaching full scale before track and master gain. It does not predict clipping from summing multiple tracks.
- Transport groups playback, recording, cursor movement and looping. Loop Selection starts playback at the selected interval.
- Tracks can pan the active track left, center or right, align tracks at zero or end to end, and sort by name or start time. Mix renders the audible tracks before master gain, mutes the originals and adds the result as a new mono or stereo track. Undo restores the original mix. Mixdown is limited to ten minutes.

## Timing toolbar

Tempo counts quarter notes per minute. Set the time signature to define the bar length and beat unit. Enable Snap for bar, beat or note subdivisions. Snapping applies to timeline clicks, selections, clip moves, keyboard nudges and drops. At distant zoom levels only some grid lines are drawn. Project copies remember the grid settings.

Type seconds or HH:MM:SS.sss in Start and End for exact positions independent of snapping. Press Enter to commit or Escape to cancel. Speed previews at 0.25× to 2×, changing pitch along with speed. The ruler, playhead clock, track ends and selection fields follow preview speed. Export and mixdown always use the original timeline rate. On smaller screens tap Timing for grid and selection controls.
