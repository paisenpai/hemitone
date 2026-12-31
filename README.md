# HEMORA
Sound flows. Formats follow.

A local player and WAV converter. Open one audio file or drop it into the workspace. Play, pause, seek and export a separate 16-bit PCM WAV. Originals stay untouched. The red lines are decoration.

## Run locally
Use Node 22 and a recent browser with Wasm SIMD. From the repository root run `npm start` and open http://127.0.0.1:4173. The checked-in Wasm needs no npm install. The loopback server serves static assets only. Avoid file URLs because workers and Wasm use HTTP. No network connection to the internet is needed.

## Rebuild
Install [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) after checking SHA256SUMS.txt. Keep bin and share together and add bin to PATH. Install LLVM wasm-ld or set BLOOD_WASM_LD to its absolute path. Run `npm run build`. On this Windows checkout the equivalent PowerShell setup for the locally unpacked tools is

```powershell
$env:PATH = "$PWD\.git\bin;$env:PATH"
$env:BLOOD_WASM_LD = (Get-ChildItem ~/.rustup -Recurse -Filter wasm-ld.exe | Select-Object -First 1).FullName
npm run build
```

## Test
Stop the local server first. Install Edge, FFmpeg with libmp3lame, libvorbis, libopus and AAC, and Node 22. Run `npm ci` then `npm test`. Set BROWSER=chrome to try installed Chrome. The suite uses test tones, writes temporary fixtures and screenshots under tests/tmp and prints the browser codec matrix. Browser dependencies are development-only. Rebuild and repeat before committing changes to engine/.

See [feasibility](FEASIBILITY.md), [architecture](ARCHITECTURE.md), [codec evidence](CODECS.md) and [milestones](ROADMAP.md). MIT. See [Blood notice](BLOOD-LICENSE.txt).

## Library and settings
Use Library to save a copy explicitly or remove it. Browser site-data clearing or eviction may remove all saved copies. Settings remembers volume, speed and reduced graphics locally. Tools shows file properties including the browser-reported modification time. Installed offline mode is pending.

## Player
Select multiple files together to replace the session queue. Player offers previous, next, repeat, shuffle, removal of queued items and a measured waveform for clips within the export limits. Outside interactive controls press Space for playback or the arrow keys to seek five seconds. The artwork in the import area stays decorative.
