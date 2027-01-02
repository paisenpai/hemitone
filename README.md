<img src="web/icon-192.png" width="64" alt="">

# [Hemitone](https://hemitone.pages.dev)

Record, edit and mix audio in your browser, or [convert and analyze files from the terminal](#command-line). Your files stay on your device.

Drop two recordings onto the timeline, line them up and export one mix. Or open a single file, select a few seconds and save just that part as WAV, FLAC, MP3 or AIFF.

## Quick convert

Choose **Quick convert** on the home screen or **File → Quick Convert** inside a project. Drop up to 100 mono or stereo files, each up to **120 minutes**. Choose a preset under **Apply to all** or set each row’s format, sample rate, channels and lossy bitrate. Available outputs are MP3, WAV, FLAC, AIFF and, on supported browsers, Opus at 48 kHz.

Press **Convert**. Each download button fills red as its file converts. Select a full button to save that file or choose **Download ZIP** for the successful files. Duplicate names get numbered suffixes. Batches approaching 4 GiB require individual downloads.

**Cancel** stops the job and keeps the queue and completed results for retry. **Clear** or closing Quick Convert releases those references. Downloads already saved on your device remain. Browser decoding already in progress may take time to finish.

Files stay out of the editor and library. Quick Convert processes one file at a time and reads standard PCM WAV in chunks. Other formats require browser decoding and enough memory for the decoded file. For long compressed recordings on memory-constrained devices, use the CLI.

Quick Convert also extracts audio from local videos that your browser can decode. Choose MP3 and open **Tags** on a row to set the title, artist, album and a JPEG or PNG cover up to 5 MiB. Source tags are not automatically copied. **Save preset** keeps up to 32 named conversion settings in this browser. It excludes file names, artwork and tags.

## Link imports

Hemitone uses your locally installed yt-dlp and FFmpeg. Import public media you have permission to download. The source provider receives the request. Hemitone keeps processing on your computer and has no hosted download service.

### In the app

On the hosted site, choose **From link** to see setup instructions. Install Node.js 22+, yt-dlp, FFmpeg and ffprobe on your PATH. From this checkout, run `npm ci` and then

```sh
node cli/hemitone.mjs serve
```

An installed CLI can use `hemitone serve`. Open the full private address printed in the terminal on the same computer. Keep the terminal open and press Ctrl+C to stop. The local editor has its own browser storage. Export a project to move it between the hosted and local editors.

Choose **From link** on the home screen or in Quick Convert. Paste a public HTTP(S) link, enable Playlist if needed and select **Preview**. Choose tracks, source quality and the editor or Quick Convert. Quick Convert can request MP3 cover art when available. Import runs one track at a time. Cancel stops the current download. Completed tracks can still be opened after a partial failure. The editor accepts up to 20 minutes per track and Quick Convert up to 120 minutes. A preview lists up to 50 items.

The local companion listens on loopback only. Keep the printed session link private. Source links and temporary media are not sent to Hemitone servers. yt-dlp may contact the provider and its media hosts. Initial links and DNS results are checked for private addresses, but yt-dlp can follow redirects and media URLs independently. Use trusted providers. For stronger isolation, restrict network access for yt-dlp with your operating system firewall. Private or login-protected media and live streams are unsupported. Large sources are limited to 512 MiB, with up to 256 MiB per browser transfer and 512 MiB per queue.

### In the CLI

```sh
hemitone download "$SOURCE_URL" --inspect --playlist --json
hemitone download "$SOURCE_URL" --to mp3 --bitrate 192k --embed-thumbnail -o recording.mp3
hemitone download "$SOURCE_URL" --playlist --quality smallest -d episodes --json
hemitone download "$SOURCE_URL" --transcribe --model ggml-tiny.en-q5_1.bin
```

Quote the URL in your shell. The CLI requires yt-dlp, FFmpeg and ffprobe on PATH. Transcription also requires whisper-cli and a local model. Existing output files are preserved. JSON reports include per-item outcomes. Exit codes are 0 for success, 1 for failure, 2 for invalid arguments and 3 for partial success. Run `hemitone download --help` for conversion options. Thumbnail availability depends on the provider.

## Command line

Install Node.js 22 or newer and put both `ffmpeg` and `ffprobe` on your PATH. The CLI preview is available from this checkout. From the repository root, build the package and install it globally.

```sh
npm pack ./cli
npm install -g ./hemitone-0.4.0.tgz
hemitone --help
hemitone convert input.wav --to mp3
hemitone batch recordings --to mp3 --output-dir listening
hemitone analyze input.wav
```

Already have the archive? Start with the second command in its directory. To try the CLI without installing it, run `node cli/hemitone.mjs analyze input.wav` from the repository. Registry publication is a later release step. Use `npm uninstall -g hemitone` to remove the global command.

Conversion writes `input.mp3` beside `input.wav` and prints its absolute path. Use `-o` or `--output` for another destination. Relative paths start at the current working directory. Quote paths containing spaces. The destination directory must exist and the extension must match `--to`.

```sh
hemitone convert "Field take.wav" --to mp3 --bitrate 192k --sample-rate 44100 --channels 2 -o "Listening copy.mp3"
hemitone convert interview.m4a --to wav --channels 1 --sample-rate 16000
hemitone convert mix.wav --to flac --output archive.flac
```

| Output | Encoding | Sample rates in Hz |
| --- | --- | --- |
| `wav`, `aiff`, `flac` | 16-bit PCM or lossless FLAC | 8000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000, 192000 |
| `mp3`, `m4a`, `aac`, `ogg` | MP3, AAC in M4A, raw AAC, Vorbis | 32000, 44100, 48000 |
| `opus` | Opus | 48000 |

The CLI keeps mono or stereo and downmixes extra channels to stereo. It keeps supported input rates and otherwise uses 48000 Hz. For lossy outputs, `--bitrate` requests a target in kbps. Try `128k` or `192k`. The encoder chooses its default when omitted. Available codecs depend on your local FFmpeg build.

FFprobe identifies the first audio stream. FFmpeg reads local WAV, AIFF, FLAC, MP3, Ogg, Opus, AAC, M4A, MP4, WebM, Matroska and ASF files, decodes the audio, and handles resampling and encoding. For analysis, Node streams decoded samples through Hemitone's bundled WebAssembly peak detector and calculates duration, RMS and full-scale sample count across all channels. No audio is uploaded or added to the editor library.

### Batch jobs

```sh
hemitone batch intro.wav "take 2.flac" --to mp3 --bitrate 192k -d review
hemitone batch downloads --to wav --channels 1 --sample-rate 16000 -d speech
hemitone batch "sessions/**/*.wav" --to flac --name "{index}-{name}" -d archive --json
```

Use `batch` for a consistent result shape, even with one file. `convert` also switches to batch mode for multiple inputs, folders, globs, `--output-dir` or `--name`. Folders include common audio and media extensions at the top level. Quote globs to let Hemitone expand them, using `**` to include subfolders. A literal file such as `session [id].webm` takes priority over pattern matching.

Hemitone resolves the queue before writing. It keeps argument order, sorts each expansion and skips repeated paths. Outputs go beside the inputs unless you specify `-d` or `--output-dir`, which creates the folder if needed. The default stem is `{name}`. Add `{index}` for the one-based queue position, starting at 01. Hemitone supplies the extension and adds ` (2)`, ` (3)` and so on for collisions. Single-file `-o` still refuses an existing destination.

### Presets, editing and analysis

Use `--preset` instead of `--to` for voice (mono MP3 at 128 kbps), music (MP3 at 320 kbps), archive (48 kHz FLAC) or video (48 kHz WAV). Add `--estimate` to inspect approximate output bytes without writing files. Unknown estimates appear as `null`. Agents can read commands, formats, presets, ranges and exit codes with `hemitone --help --json`.

```sh
hemitone batch downloads --preset voice -d speech --estimate --json
hemitone batch downloads --preset voice --denoise 10 -d speech --json
hemitone convert take.wav --tempo 110 --pitch=-2 --to wav -o edited.wav
hemitone spectrum take.wav --json
hemitone spectrogram take.wav -o frequencies.svg
hemitone normalize take.wav --lufs=-16 -o leveled.flac --json
```

Tempo runs from 50 to 200 percent, pitch from −12 to +12 semitones and noise reduction from 1 to 30 dB. In the editor select a passage and use **Effect → Pitch and Tempo** or **Noise Removal and Repair**. The CLI uses FFmpeg filters, so results can differ slightly.

For mono or stereo, use **Analyze → Plot Spectrum** or **Spectrogram** to inspect frequencies and save an SVG. **Effect → Volume and Compression → Loudness Normalization** targets −36 to −9 LUFS with a −1 dBFS sample peak ceiling. It needs at least 400 ms of measurable audio. CLI normalization writes WAV, FLAC or AIFF. Check `achievedLufs` and `limited` when peaks prevent reaching the target.

### Local files from yt-dlp

Use a dedicated folder for recordings you own or have permission to download. After [yt-dlp](https://github.com/yt-dlp/yt-dlp#output-template) finishes, pass that folder or the final local filenames to Hemitone. For example, in a POSIX shell with `SOURCE_URL` set to your recording:

```sh
yt-dlp -f bestaudio -P downloads --print after_move:filepath "$SOURCE_URL" &&
  hemitone batch downloads --to mp3 --bitrate 192k --output-dir converted
```

For direct URL imports, see [Link imports](#link-imports). The handoff above remains available. The CLI reads the first audio stream directly from local WebM, M4A and other supported files. For a single download, quote the printed filename when passing it to `hemitone convert`. Keep the output directory separate so future runs only scan your originals.

### Scripts and coding agents

Use `hemitone batch --help` to discover options. With `--json`, stdout contains one object with counts `succeeded` and `failed` and an ordered `results` array. Each result has `input` and `ok`, plus either `output` and audio metadata or an `error`. Check the exit code before parsing. This example preserves the partial-success status and lists only failed inputs.

```sh
status=0
hemitone batch downloads --to opus -d listening --json > report.json || status=$?
if [ "$status" -ne 2 ]; then
  jq -r '.results[] | select(.ok == false) | [.input, .error] | @tsv' report.json
fi
exit "$status"
```

Pass `--json` for a single JSON object on stdout. For example, in a POSIX shell with `jq`, check for full-scale samples before converting.

```sh
set -eu
report=$(hemitone analyze "$1" --json)
printf '%s\n' "$report" | jq -e '.clippedSamples == 0' >/dev/null
hemitone convert "$1" --to mp3 --bitrate 192k --output "$2" --json
```

An agent can run `hemitone analyze "take.wav" --json`, inspect `durationSeconds`, `sampleRate`, `channels`, `peakDbfs`, `rmsDbfs` and `clippedSamples`, then convert to a fresh path and read `output` from the result. Silence yields `null` for both dBFS values. A full-scale sample has an absolute value of at least 1.

Handled Ctrl+C and termination signals stop the queue and clean up the active staged conversion. Exit codes **130** and **143** indicate interrupt and termination respectively. Completed files remain.

Exit code **0** means all jobs succeeded, **1** means none succeeded, **2** means invalid arguments and **3** means partial success. Usage errors go to stderr. For JSON batches, read individual errors from the report. Hemitone uses a hard link to publish each finished file without overwriting anything. Use a writable local filesystem that supports hard links. Run `npm run test:cli` and `npm run test:batch` for conversion tests.

## First mix

To try Hemitone without a recording, choose **Generate → Tone**, enter three seconds and press **Apply**. Drag across the last second of the waveform, choose **Effect → Fading → Fade out**, then press **Home** and **Space** to hear the result.

After the editor finishes caching, you can reopen it offline in the same browser. Use **Install app** in supported browsers to give Hemitone its own window.

When **Update ready** appears, save your project, close all Hemitone windows and tabs, then reopen the editor. An update can wait while you finish a recording.

## Edit

| To | Do this |
| --- | --- |
| Place a recording | Drag a clip header along the timeline or onto another track. Turn on **Snap** to line it up with a beat or bar. |
| Split a clip | Place the cursor inside the waveform and press **S**. Both clips stay on the same track. |
| Adjust a clip boundary | Drag either waveform edge inward to trim or outward to restore audio. |
| Cut a precise excerpt | Enter **Start** and **End** times, then press **T** to trim. |
| Preview at another speed | Adjust **Speed** to see playback times change. Use **Effect → Pitch and Tempo → Change Speed and Pitch** to change the exported audio. |
| Record a second take | Position the cursor and click the microphone. Click again to finish. |
| Monitor a recording | Connect headphones, start recording and open **Monitor**. Raise the level gradually. This affects headphone volume only and resets after each take. |
| Navigate by touch | Swipe along the ruler to scroll. Tap it to seek, or drag across a waveform to select audio. |
| Fade a clip | Drag a white dot on the waveform. Use **Tracks → Crossfade Overlap** for two overlapping takes on adjacent tracks. |
| Balance tracks | Open **View → Mixer** for live levels, gain, pan, mute and solo. |
| Reuse an effect | Select another passage and press **Ctrl+R** to repeat the last settings. |
| Save an editable copy | Press **Ctrl+S**. Reopen it from **Projects** in the same browser. |

### Silence and markers

Use **Analyze → Find Silence** on the selected clip. Set the peak threshold and minimum duration, then **Scan clip**. Choose a quiet region to select it, or **Trim quiet edges** to remove leading and trailing silence while keeping the clip at its start time. **Edit → Ripple Delete** closes the selected gap on the active track. Other tracks, markers and automation stay at their timeline positions.

In **Tracks → Markers and Labels**, set the time and label, choose **Add or update**, then **Save**. Click a label on the ruler to jump there.

### Mixing

- In **Tracks → Volume Automation**, add time and gain points, then save. Gain ramps linearly between points and holds the nearest value outside them. It multiplies the track fader.
- **Tools → Master Limiter** caps playback and rendered samples at −1 dBFS before encoding. Lossy encoding can change peaks.
- **Preview** in an effect settings dialog auditions up to four seconds from one clip. Amplify adjusts live. Other effects restart the excerpt after a parameter change. Longer passages can yield different results, especially for loudness and noise reduction.

### Offline transcription

Use **Analyze → Transcribe** and choose a trusted local Whisper GGML model up to 160 MiB. We tested [Tiny English Q5_1](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-tiny.en-q5_1.bin). Download the model once yourself. Hemitone runs it in a local worker and does not save a second copy. Search the transcript, click a line to seek, or save SRT or WebVTT before leaving the project. Transcripts are temporary. Review machine-generated captions before using them.

For the CLI, put [whisper-cli from whisper.cpp](https://github.com/ggml-org/whisper.cpp) on PATH alongside FFmpeg. Audio up to two hours is decoded into a temporary local mono WAV. A search filters terminal or JSON results. The subtitle file contains the full transcript.

~~~sh
hemitone transcribe interview.wav --model ggml-tiny.en-q5_1.bin -o interview.vtt
hemitone transcribe interview.wav --model ggml-tiny.en-q5_1.bin --search launch --json
~~~

See the [Whisper runtime notices](web/whisper-license.txt).

## Projects

To move an editable session to another device, choose **File → Export Project**. Drop the downloaded `.hemitone` file onto the editor or choose **File → Open Project** (Ctrl+O). The file includes the timeline, mixer settings, tempo, selection and audio. No original recordings or network connection are needed once the editor is available offline.

**Before sharing**, remember that a project contains full source audio for its clips, including trimmed sections and muted tracks. For just the audible mix, use **Export Audio**. Project audio is stored as uncompressed 32-bit samples, so a project can be larger than the imported files. Clips that share a source store its audio once.

Open **Projects** to search by name, filter by folder or browse starred copies. Use the pencil to rename a saved project or move it to a folder. Enter a new folder name to create one, or clear the field to remove the assignment. The export button beside a saved project downloads that version without changing the open editor. Folders and stars stay on this device.

Opening a project file leaves existing saved copies intact, even with the same name. Press **Ctrl+S** to keep a copy in this browser.

Hemitone autosaves edits in this browser. After a crash, reopen the same site and choose **Restore** to resume the last completed autosave. Clearing site data can erase saved projects and recovery copies.

Canceling an export or a save dialog leaves the imported editor audio intact. Recent imports, saved copies and recovery drafts have separate lifetimes. Remove unwanted entries in **Projects** and discard unwanted recovery copies separately.

**Projects → Audio files** lists up to 100 recent imports. Hemitone keeps up to 24 MiB of original audio in this browser, separate from saved projects and recovery data. If a copy no longer fits, its name and waveform stay in the list. Open a project containing the original audio or use **Locate file** to select a matching backup, even if it was renamed. Removing an entry leaves your projects and disk files alone.

## Convert

Choose **Export** and pick the entire mix, the selected time range or the active track. Choose **Each track (ZIP)** to convert a batch in one download.

| Format | Output |
| --- | --- |
| WAV, AIFF | 16-bit PCM |
| FLAC | Lossless compression of the rendered 16-bit audio |
| MP3 | 128, 192, 256 or 320 kbps |

Every format supports mono or stereo at 32, 44.1 or 48 kHz. Tags and cover art are omitted.

**Input** depends on the browser. Tested in Edge on Windows with WAV, MP3, FLAC, Ogg Vorbis, Opus, M4A and AAC. AIFF export works, but AIFF import failed in Edge.

**Editor limits** are 256 MiB and 20 minutes per input, with up to 512 MiB of decoded source audio per project. All four formats render in 10-second chunks and support up to 60 minutes per file.

## Development

Hemitone uses [Blood](https://github.com/anomalyco/blood) compiled to WebAssembly and the Web Audio API. The compiled engine is included. With Node.js 22 installed, run `npm ci` followed by `npm start` to work on the editor. [MIT licensed](LICENSE).

For static hosting, run `npm ci && npm run build:site` and publish `dist/` over HTTPS. The build includes the MP3 encoder and versions the offline cache.

To rebuild the engine, install [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) and `wasm-ld`, then run `npm run build`. To run the tests, install Edge and put `ffmpeg` and `ffprobe` on your PATH, then run `npm test`.

### Linux and macOS previews

Build on x64 Linux or Apple Silicon macOS with Node 22.12 or later. From the repository root, run `npm ci`, then `npm ci --prefix desktop/electron` and `node desktop/electron/build.mjs`. Each package includes Electron, the offline editor and the WebAssembly engine.

- **Linux** — Extract `desktop/Hemitone-linux-x64.tar.gz` into an empty directory. Run `./Hemitone` from that directory.
- **macOS** — Extract `desktop/Hemitone-macOS-arm64.zip`. This development build is ad hoc signed. It has no Apple notarization and macOS may block downloaded copies.

The desktop previews use separate local storage from the website. The desktop workflow launches each extracted package and tests audio generation, project persistence and MP3 encoding before uploading the archive.

### Compatibility checks

Run `npm run test:projects` for portable files, library organization and cross-profile checks. Run `npm run test:quick-long` for the two-hour conversion boundary. Run `npm test` for the browser suite, including keyboard focus, accessibility tree values and emulated touch gestures. For a transfer between Edge and Firefox, install the Playwright Firefox build and run `npm run test:transfer`. The test closes the source profile, opens its project in Firefox and compares the rendered WAV bytes.

Run `npm run test:resources` to sample the main page’s V8 heap and backing storage across import, zoom, conversion and clearing. It checks worker shutdown, file URL release and canvas allocations in a phone-sized viewport. It excludes native codec memory, GPU allocations, worker heaps and total phone memory. Physical devices and spoken screen reader feedback need separate testing.

Run `npm run test:pwa` with Chrome installed to install a temporary local app, verify an update across standalone launches and uninstall the test app. Run `npm run test:recording` for a simulated ten-second take. With headphones connected, `node tests/recording.mjs --real-mic` uses the default microphone and 2% app monitoring in a disposable Edge profile. It reports timing and peak level without exporting audio. A single short take includes recorder startup and codec padding, so it cannot establish long-term drift. Run `npm run test:drift` to compare 13 synthetic markers over 60 seconds without using the microphone. It checks the decoded take and independently decodes WAV and FLAC exports to measure relative timing after removing fixed startup latency.

### Windows desktop preview

On Windows x64, install the .NET 10 SDK and Microsoft Edge WebView2 Runtime. Run `npm ci` and `npm run build:windows`. Extract `desktop/Hemitone-win-x64.zip` and open `Hemitone.exe`. The ZIP includes the .NET runtime. The preview is unsigned.

The desktop app runs the bundled editor and WebAssembly engine offline. Its project library lives under `%LOCALAPPDATA%\Hemitone\WebView2`, separate from the website. Export audio to move a mix between them. Run `npm run test:windows` to check the ZIP with a temporary profile.

### Native engine checks

The C test host builds the same audio engine for the current OS and checks effects, filters, peaks, PCM, WAV and FLAC. Install Blood 0.0.29 on your PATH or set `BLOOD` to the compiler's absolute path.

| Platform | Toolchain | Command |
| --- | --- | --- |
| Windows x64 | Visual Studio with Desktop development with C++ | `./tests/native.ps1` in PowerShell |
| Linux x64 | Clang 16+ and a C compiler | `npm run test:native` |
| macOS 15+ on Apple Silicon | Xcode Command Line Tools | `npm run test:native` |

The host and library stay under `tests/tmp/native/`. The web build ships separately.

[User guide](https://github.com/paisenpai/hemitone/blob/docs/docs/GUIDE.md) · [Development notes](https://github.com/paisenpai/hemitone/tree/docs/docs) · [Blood license](BLOOD-LICENSE.txt) · [LAME MP3 encoder](https://github.com/shijinyu/lamejs)

## Automate local audio jobs

Use `process` to combine edits in one command. Use `extract` to save the first audio stream of a local video. Both use the same conversion options as `convert`.

```sh
hemitone process interview.wav --denoise 12 --trim-silence --normalize -16 --to mp3
hemitone extract recording.mp4 --to flac
hemitone convert mix.wav --to m4a --title "Take 2" --artist "Field notes" --album "Sessions" --cover art.jpg
```

For MP3, FLAC and M4A, supply any combination of title, artist, album and local JPEG or PNG cover art up to 8 MiB. Hemitone strips the original metadata by default.

### Reuse a pipeline

Save these options as `podcast.json` and reuse them across files and folders.

```json
{
  "to": "mp3",
  "bitrate": "128k",
  "channels": 1,
  "trim-silence": true,
  "denoise": 12,
  "normalize": -16,
  "limiter": -1
}
```

```sh
hemitone batch downloads --pipeline podcast.json -d episodes --json
hemitone process interview.wav --pipeline podcast.json --bitrate 192k -o review.mp3
```

Command-line options override matching keys. Run `hemitone --help --json` for `pipelineKeys` and numeric ranges. Keep paths, including the cover image, on the command line. A pipeline accepts up to 64 KiB of JSON and cannot run commands or arbitrary FFmpeg filters.

Hemitone trims the outer edges at −50 dBFS in a separate scan, keeping internal pauses. Entirely quiet files report an error. It then applies noise reduction, pitch and tempo adjustments, loudness and limiting in that order. The `--normalize` option targets −36 to −9 LUFS using FFmpeg’s single-pass loudness filter. The standalone `normalize` command measures loudness separately. The `--limiter` option sets a sample ceiling from −20 to 0 dBFS before encoding. Lossy encoding can change the final peaks.

### Watch a folder

```sh
hemitone watch incoming -d ready --pipeline podcast.json --once --json
hemitone watch incoming -d ready --pipeline podcast.json --json
```

Use separate input and output directories. Place finished files directly in `incoming`. For a long download, use a temporary extension such as `.part` and rename the file when complete. Hemitone skips links and subfolders, checks for two matching observations a second apart and rechecks the file before publishing. A paused download can still appear stable.

With `--once`, Hemitone scans once and reports empty or changing files as failures. Without it, the watcher waits for stable files and prints one JSON object per batch with `--json`. Press **Ctrl+C** to stop. The watcher remembers unchanged inputs only for the current run. Restarting processes them again and numbers conflicting names to preserve existing outputs.
