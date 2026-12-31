# Codec evidence

Windows Edge 159.0.4402.78, FFmpeg-generated stereo 440 Hz test tones. Playback used HTMLAudioElement. Decode used OfflineAudioContext separately. Export checked downloaded RIFF fields, length and frequency. Encoder probes use WebCodecs AudioEncoder with 100 ms stereo silence at 48 kHz and 128 kb/s. Unsupported means that configuration failed. It makes no claim about other platforms.

| Input | Play | Decode | Input to WAV | Encoder for input format |
|---|---|---|---|---|
| MP3 | yes | yes | yes | mp3 unsupported |
| WAV PCM16 | yes | yes | yes | Blood verified, pcm-s16 probe unsupported |
| FLAC | yes | yes | yes | flac unsupported, Blood package untested |
| Ogg Vorbis | yes | yes | yes | vorbis unsupported |
| Ogg Opus | yes | yes | yes | opus emitted 18 bytes, no muxer |
| M4A AAC-LC | yes | yes | yes | mp4a.40.2 emitted 1,021 bytes, no MP4 muxer |
| ADTS AAC | yes | yes | yes | same AAC probe, no ADTS writer |
| AIFF PCM | no | no | no | no AIFF writer or container probe |

Only WAV files can be exported. Raw packets do not establish container support. Output is mono or stereo PCM16 at 44.1 kHz without tags or artwork. The displayed MIME type comes from the browser and is not a codec identification.

## Dependencies and distribution
No external codec binary is shipped. Blood is MIT. Browser/OS implementations vary. FFmpeg is an external fixture generator only, with [build-dependent terms](https://ffmpeg.org/legal.html). Playwright Core 1.66.1 is Apache-2.0 and test-only.

Before adding codecs, check the exact revision and its dependencies. Candidates include MIT Blood flac, [Xiph libraries](https://www.xiph.org/licenses/) for Vorbis and Opus and [LAME](https://lame.sourceforge.io/) for MP3 under LGPL with relinking obligations to assess for Wasm. Review AAC patent and distribution terms separately before shipping an encoder. AIFF needs big-endian PCM and container handling. No candidate library is approved for redistribution by this experiment.
