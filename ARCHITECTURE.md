# Architecture

## Current boundary
1. web/index.html and style.css own the responsive workspace. web/app.js owns one File, its Blob URL and HTMLAudioElement. Replacement pauses playback, revokes the old URL and clears seek state. Imports are transient unless explicitly saved.
2. Export snapshots the source file and locks the picker while allowing queue navigation. OfflineAudioContext decodes at 44,100 Hz. Transfer channel arrays to web/worker.js. Playback retains the separate original Blob.
3. engine/audio.blood owns RIFF layout, frame checks, clipping, quantization and interleaving. Its package declares only hemora_* exports. The worker initializes constructors and allocates 128 KiB aligned scratch. The first half holds 16,384 planar floats, the second holds interleaved i16. Slice arguments pass pointer and element count. Channel indices are u64 BigInts. Header words use Wasm little endian. No allocation inside the processing loop.
4. Transfer the completed buffer to the page. Request a new download and revoke the URL after a grace period. Terminate the job worker on success or failure, releasing all Wasm storage. A download request cannot confirm that the user saved it.

## Growth path
Keep the engine independent of DOM and filesystem. Move queue transitions, edit plans and DSP into Blood. Let a browser adapter manage IndexedDB transactions for library records and preferences, OPFS for opt-in copies, object URLs and Media Session. Keep service worker cache limited to versioned application assets. Never cache selected files implicitly.

For large conversions replace whole-buffer decode with a demuxer and bounded frame pipeline. Carry job IDs, frame counts and cancellation to an output sink. Finalize headers only after success. Native adapters must emit explicit little-endian fields on big-endian targets. Run the same golden samples for Wasm and native builds.

## Foundation update
web/workspace.js now routes six hash views around one media element. Preferences use localStorage. Only Save current file writes a File copy to IndexedDB hemora/files. Remove deletes that copy. Unavailable IndexedDB leaves playback usable. The current list reads every saved File handle on refresh and is intended for small collections.

## Player checkpoint
web/player.js owns an ordered array of File references. A main-thread Wasm instance runs the constant-time transition function from engine/player.blood. A separate worker instance computes 512 waveform peak columns in blocks. Track changes discard stale peak results. Encoding retains its source name even when the queue advances.
