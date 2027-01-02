# Hemitone security and resource review

This review covers editor and converter code, storage, portable projects, offline distribution, the CLI, native and desktop boundaries, packaging dependencies and CI configuration. It combines source inspection, dependency audits and functional tests on Windows. It does not certify the security of the operating system, browser, codecs, build infrastructure or hosting account.

## What stays on the device

| Operation | What remains | How to release it |
| --- | --- | --- |
| Cancel the file chooser | No new selection reaches Hemitone | No action needed |
| Cancel Quick Convert | Queue and finished results remain available for retry. No project, recent import or recovery record is created. | Clear the queue or close the dialog. A running native decode can finish first. |
| Import into the editor | Up to 100 recent entries with names, waveform previews and file fingerprints. Original blobs for recent imports share a 24 MiB budget. Older explicitly saved files are separate. | Remove the entry in Projects → Audio files. Undo history may still reference open audio. |
| Cancel an editor save or export | The open timeline, existing library entries and autosave are unaffected | Remove unwanted copies individually. Discard a recovery entry from the home screen when it is no longer needed. |
| Save or recover a project | IndexedDB can store decoded source audio separately from the library. Display names, folders and stars use local storage. | Delete saved projects and discard recovery copies separately. Clearing site data removes local projects and offline assets. Back up wanted work first. |
| Export a project | The downloaded .hemitone file includes muted and trimmed source material. Integrity checks detect damage but provide no confidentiality or authorship guarantee. | Share a rendered mix when only audible content is intended. Manage downloaded copies outside the app. |

The installed shell caches only known app resources. Browser memory, temporary files and disk reclamation are controlled by the browser and OS. Cancel is not a secure erase operation. Download object URLs are revoked after a short grace period. No application route for uploading user audio was found. Normal requests for the site and updates still reach the host.

## Findings and changes

- Quick Convert now aborts source reads and checks cancellation around browser decoding. Closing while active clears the queue. A test interrupted an actual read, retried it, cleared the queue and closed an active job. It found zero IndexedDB records and no audio in Cache Storage.
- The editor checks reported duration on larger imports before reading the entire file. Spectrum views copy the selection directly. At redraw, the aggregate waveform pixel budget is 32 MiB for coarse pointers and 96 MiB otherwise, assuming four bytes per pixel. These figures exclude GPU copies, the timeline, decoded sources, worker buffers and browser overhead.
- Hosting adds frame restrictions, same-origin connections, MIME sniffing protection and a no-referrer policy. Camera and geolocation are disabled. Microphone use remains available to the same origin. The editor requests microphone access on record, starts monitoring muted, mutes on device or visibility changes and stops stream tracks on completion or setup failure.
- Portable imports check version, manifest and block digests, sizes, references, channel counts, sample values and timeline ranges before replacement. Local fingerprints are omitted and waveforms regenerated. File names enter the editor as text.
- CLI commands invoke local FFmpeg tools with argument arrays, file-only inputs and an explicit demuxer list. FFprobe output is capped at 1 MiB. Conversions stage beside the destination and link completed files without overwriting. Handled interrupts stop the child and queue and clean partial conversion output. Forced termination or power loss can still leave temporary files. Keep the local FFmpeg installation updated.
- Electron runs the editor with sandboxing and context isolation, without Node integration. The protocol handler serves an asset allowlist. WebView2 limits navigation and disables host objects. Native builds use pinned compiler archive checksums. CI jobs use read-only repository permissions. Pin third-party action references to reviewed commit IDs in a future CI update.
- The Electron packaging dependency tree included a flagged glob release. A scoped override for @electron/asar uses glob 15.0.14. Root and desktop npm audits returned zero reported advisories after the change. The staged archive round trip was checked separately. These checks do not cover the separately fetched Electron runtime, system FFmpeg or WebView2.

## Remaining resource risks

The 512 MiB decoded project budget excludes transient copies and up to 128 MiB of additional history. Projects and recovery drafts can exceed the recent library budget and are subject to browser quota and eviction. Portable files store uncompressed samples. Many saved versions can consume substantial disk space.

Quick Convert reads supported PCM WAV in bounded chunks. Other inputs can require the entire compressed file and decoded PCM at once. Whole-file inputs of 2 GiB or more are directed to the CLI. At 48 kHz, two hours of stereo Float32 PCM alone require about 2.57 GiB. Browser metadata may be absent or inaccurate. Use the streaming CLI for large compressed files. Batch results stay live until removed, cleared or closed. Very broad CLI globs also consume memory during discovery.

## Verification

Run npm test, npm run test:quick-long, npm audit and npm audit --prefix desktop/electron. Key tests include library, recovery, portable, project-files, organization, touch, export, offline, upgrade, cli and batch. Test cancellation, corrupt files, duplicate names, quota errors and interrupted jobs again after changes to storage or encoding.

Physical phone memory, iPhone speaker routing, long real recording sessions and native Linux and macOS application launches still need device testing for this revision. Use `npm run test:resources` to sample main-page V8 memory and estimate canvas allocations in mobile emulation. This omits worker heaps, native codecs, GPU memory and total process memory.

## References

- [Browser storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [Web Audio decoding](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData)
- [Frame restrictions](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors)
- [Cloudflare Pages headers](https://developers.cloudflare.com/pages/configuration/headers/)
- [Glob advisory GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq) and [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3)
