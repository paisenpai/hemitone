# hemora

Record, edit and mix audio in your browser. Your files stay on your device.

Drop two recordings onto the timeline, line them up and export one mix. Or open a single file, select a few seconds and save just that part as WAV, FLAC, MP3 or AIFF.

Hemora uses [Blood](https://github.com/anomalyco/blood) compiled to WebAssembly for audio processing and Web Audio for playback and mixing. [MIT licensed](LICENSE).

## Run locally

Install [Node.js 22](https://nodejs.org/), then run

```sh
git clone https://github.com/paisenpai/hemora.git
cd hemora
npm ci
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The compiled engine is included. Once the dependencies are installed, you can work offline with the local server running.

**Try it without a file.** Choose **Generate → Tone**, enter three seconds and press **Apply**. Drag across the last second of the waveform, choose **Effect → Fading → Fade out**, then press **Home** and **Space** to hear the result.

## Edit

| To | Do this |
| --- | --- |
| Place a recording | Drag the clip header. Turn on **Snap** to line it up with a beat or bar. |
| Split a clip | Place the cursor inside the waveform and press **S**. Both clips stay on the same track. |
| Adjust a clip boundary | Drag either waveform edge inward to trim or outward to restore audio. |
| Cut a precise excerpt | Enter **Start** and **End** times, then press **T** to trim. |
| Record a second take | Position the cursor and click the microphone. Click again to finish. |
| Balance tracks | Adjust gain, mute or solo. Use **Tracks → Pan** to place a track left or right. |
| Reuse an effect | Select another passage and press **Ctrl+R** to repeat the last settings. |
| Save an editable copy | Press **Ctrl+S**. Reopen it from **Projects** in the same browser. |

Project copies live in browser storage. Clearing site data can erase them. Export a file to keep a playable copy outside the browser.

## Convert

Choose **Export** and pick the entire mix, the selected time range or the active track. Originals stay unchanged.

| Format | Output |
| --- | --- |
| WAV, AIFF | 16-bit PCM |
| FLAC | Lossless compression of the rendered 16-bit audio |
| MP3 | 128, 192, 256 or 320 kbps |

Every format supports mono or stereo at 32, 44.1 or 48 kHz. Tags and cover art are omitted.

**Input** depends on the browser. Tested in Edge on Windows with WAV, MP3, FLAC, Ogg Vorbis, Opus, M4A and AAC. AIFF export works, but AIFF import failed in Edge.

**Limits** are 128 MiB and 10 minutes per input, mono or stereo. Each export can be up to 10 minutes.

## Build and test

To rebuild the engine, install [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) and `wasm-ld`, then run `npm run build`. To run the tests, install Edge and put `ffmpeg` and `ffprobe` on your PATH, then run `npm test`.

[User guide](https://github.com/paisenpai/hemora/blob/dev/docs/GUIDE.md) · [Development notes](https://github.com/paisenpai/hemora/tree/dev/docs) · [Blood license](BLOOD-LICENSE.txt) · [LAME MP3 encoder](https://github.com/shijinyu/lamejs)
