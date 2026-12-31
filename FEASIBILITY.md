# Feasibility decision

Proceed with Blood for deterministic sample processing. Keep browser interfaces in JavaScript. The prototype proves the engine path. JavaScript currently accounts for more application code because the UI, playback and file adapters dominate this small slice. Whole-application Blood primacy remains open.

## Reproduction and evidence
* Verified the Windows x86-64 [release](https://github.com/anomalyco/blood/releases/tag/v0.0.29) against its SHA256SUMS. Compiler 0.0.29 #1d5852f2 plus rustup's bundled wasm-ld built a 2,897-byte wasm32-unknown-unknown cdylib. Node inspected zero imports. Edge 159.0.4402.78 instantiated it in a worker and produced playable-format PCM data checked by sample analysis.
* Used blood guide std, the shipped [FFI guide](https://github.com/anomalyco/blood/blob/v0.0.29/docs/guide/ffi.md), blood pkg search audio and blood pkg show flac. std.bytes offers endian writers and byte slices. The [audio package](https://github.com/anomalyco/blood/tree/v0.0.29/pkg/audio) targets synthesis. The early [flac package](https://github.com/anomalyco/blood/tree/v0.0.29/pkg/flac) exposes decode_into, Decoder.decode_frame_into and Encoder.new. Test malformed frames, seeking and memory before adoption. Evaluate ui.web for moving presentation state into Blood.
* Reviewed [Groove](https://github.com/OneNoted/blood-groove/tree/028c9f62e507dbaa78f8b328c79196a9de65fd4c) including viewer/exports.blood, site/viewer.js, sound and mise.toml. It shares FLAC/WAV logic across CLI and browser and passes slices through Wasm. No root license was evident in that checkout. No Groove code is included.
* Edge on Windows passed file selection, playback clock advance, pause, seek, local downloads and corrupt-file recovery at desktop and narrow browser sizes. Tests check unexpected requests. No physical phone, hearing test, WebKit, Gecko, native packaging or offline installation was verified.

## Constraints
[decodeAudioData](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData) consumes complete files and resamples. Three minutes at 44.1 kHz stereo use about 61 MiB of float PCM and 30 MiB of output plus decoder, source and Blob allocations. A misleading duration or high channel count can exceed that before post-decode checks. Limit conversion to short trusted clips pending bounded demux/decode. Playback uses a Blob URL independently. No throughput or peak RSS guarantee.

Pin the toolchain. Re-run ABI, sample and browser tests on every upgrade. The browser target is single-threaded per instance. A worker isolates encoding. For native Windows, Linux and macOS validate the same package with platform linkers and a host file/audio adapter before committing to desktop distribution.
