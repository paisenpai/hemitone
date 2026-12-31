# Milestones

1. **Technical validation — passed on Windows Edge.** Build Blood, import audio, play, pause, seek, inspect duration and size, convert MP3 to WAV, verify downloaded samples, reject damaged input, check narrow screens and unexpected requests. See CODECS.md for failed formats.
2. **Foundation.** Introduce Blood state transitions and the responsive navigation shell. Verify keyboard focus, portrait and landscape, IndexedDB round trips, quota failure and private-session fallback.
3. **Player.** Add persistent transport, volume, speed, repeat, shuffle, queues, playlists, metadata, artwork, waveform, shortcuts and Media Session. Verify track transitions while navigating, revoked files, background behavior and gap measurements.
4. **Conversion.** Add bounded decoding and output, configurable formats, rates, depth, channels, quality and bitrate where meaningful. Test cancel, progress, isolation of failed jobs, history, destination selection, tags, batch export and independent decoder round trips. Gate each format separately on compatibility and licensing.
5. **Tools.** Inspect actual stream properties. Test tags, cover edits, sample-accurate trim, fades, gain, peak normalization and silence intervals against golden audio. Hash originals before and after.
6. **Distribution.** Install from HTTPS and relaunch offline. Validate cache upgrades, memory, sustained conversion alongside playback, mobile Safari and Android Chrome. Compare native Blood output on Windows, macOS and Linux before selecting a desktop shell.

### Foundation checkpoint
Edge passed navigation during playback, saved-file reload and removal, speed persistence, a simulated missing IndexedDB API and 740×375 landscape layout. Actual quota exhaustion, physical touch and assistive technology remain unverified. The shell currently uses JavaScript routing. Move playback decisions into Blood next.

### Player checkpoint — partial
Blood transition tests cover empty queues, end, repeat and shuffle. Edge passed multi-selection, peak rendering, previous and next, and changing tracks during WAV export without renaming the download. Media Session handlers are registered where available. Physical media controls, background playback, persistent playlists, embedded tags, artwork, gapless playback and a mobile full-screen view remain open.
