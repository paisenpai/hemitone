# Editor codec support

The Windows Edge 159 browser suite imported FFmpeg-generated WAV, MP3, FLAC, Ogg Vorbis, Ogg Opus, M4A AAC and ADTS AAC. Input decoding is browser-dependent. AIFF input failed the original Edge probe. AIFF output works independently.

| Output | Implementation | Verified results |
|---|---|---|
| WAV | Blood PCM16 little endian | 48 kHz mono, 44.1 kHz stereo selection |
| FLAC | Blood flac 0.1.0 over PCM16 | 48 kHz mono, 44.1 kHz stereo mix with leading silence |
| AIFF | Worker PCM16 big endian | 48 kHz mono |
| MP3 | LAME JavaScript encoder | 48 kHz mono at 192 kbps, 3.024 s for a 3 s source |

FFprobe checked stream properties and FFmpeg independently decoded downloaded files. The tone check counts zero crossings. The UI offers 32, 44.1 and 48 kHz, mono or stereo, and 128/192/256/320 kbps for MP3. The suite samples the matrix. It does not verify every combination. MP3 can include encoder delay and padding.

Editing uses 44.1 kHz float samples. Exporting at a higher rate cannot recover lost frequencies. FLAC encodes the rendered 16-bit signal losslessly. Decoding, mixing, clipping and quantization can change the original. No tag or artwork passthrough. AAC, Opus and Vorbis export are unavailable.

Inputs may contain up to 20 minutes of mono or stereo audio and up to 256 MiB. Unique decoded project sources are capped at 512 MiB. WAV and AIFF render ten seconds at a time for up to 60 minutes. MP3 and FLAC use one render up to ten minutes. The ZIP batch limit is 1 GiB of encoded audio. Browser decoding and temporary allocations can exhaust memory before these limits.

## Dependencies
- [Blood and flac](https://github.com/anomalyco/blood/tree/v0.0.29/pkg/flac) MIT, pinned in engine/package.lock. See BLOOD-LICENSE.txt.
- [LAME](https://lame.sourceforge.io/) through [@breezystack/lamejs](https://github.com/shijinyu/lamejs) 1.2.7, declared LGPL-3.0. The npm module is installed separately, served unmodified and replaceable. Retain its license and provide corresponding source if redistributing it. Review distribution obligations before packaging.
- Playwright Core 1.66.1 is Apache-2.0, test only. FFmpeg and ffprobe are external test utilities with [build-dependent terms](https://ffmpeg.org/legal.html).
