# Editor architecture

## Timeline
web/app.js manages the timeline and controls. A track owns gain, pan, mute, solo and an ordered array of non-overlapping clips. Each clip has a source AudioBuffer, 8,192 peak bins, timeline start, source offset and length. Track bounds span the first through last clip, including gaps. Track times are seconds. The editing rate is 44.1 kHz. Drawing bins are independent of the rendering source. Zooming does not decode again.

Move, trim, split and duplicate change references. Undo snapshots share immutable source audio. Effects copy just the active clip and produce a new buffer. Project storage in web/projects.js uses IndexedDB hemitone version 2. The projects store indexes snapshots by timestamp and name, storing each shared source once per save. The older files store remains readable. Project copies include source material outside trimmed ranges. Export a rendered file to share only the audible edit.

## Playback and export
web/audio.js schedules the same clip intersections, gain and mute/solo policy on a live AudioContext or OfflineAudioContext. A rendered mix transfers its channels into a dedicated module worker. Recording uses getUserMedia and MediaRecorder only after a button press. It decodes the captured file when stopped. No monitoring or latency correction is implemented.

web/worker.js instantiates the checked-in Blood Wasm and allocates 128 KiB scratch for blocks of 16,384 frames. engine/player.blood aggregates peaks. engine/effects.blood applies linear gain envelopes using selection-relative offsets. JavaScript scans normalization peaks and reverses samples. engine/audio.blood clips, quantizes, interleaves PCM16 and writes WAV headers. engine/convert.blood wraps the pinned FLAC package. AIFF uses big-endian fields in the worker. MP3 dynamically imports a local LAME module. Each job terminates its worker to release linear memory.

## Boundaries
Browser UI, capture, decoding, scheduling and persistence currently account for more code than Blood. The Blood package is independent of the DOM. Full source buffers, undo history, worker copies and the FLAC encoder can consume substantial memory. The active project retains up to 512 MiB of distinct decoded sources. History is trimmed above 640 MiB including the active project. These limits exclude browser decoding and working memory. WAV and AIFF render in ten-second chunks and assemble a Blob before download. The service worker caches only the application assets and codecs. The local server hashes those assets to version the cache. Project saves and audio never leave the browser through this application.

## Effects and commands
web/menus.js binds the menubar and toolbar to the same command definitions. web/app.js captures one selected clip, processes a copy and commits it through the existing undo history. web/worker.js computes channel coefficients at the actual sample rate and resets the state for every channel. Blood processes successive blocks with persistent state for feedback delays, one-pole EQ, envelope followers, tremolo, distortion and a second-order notch. Reverb sums four feedback lines. Speed uses an offline Web Audio render. Analysis runs in a worker without committing an edit.

tests/effects.mjs exercises all 21 commands in Edge on generated audio and compares undo exports with the input. The tests establish execution and regression coverage, not sonic equivalence to another editor.
