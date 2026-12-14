# MEMA AI DJ — Desktop Milestone 2

A Windows desktop DJ-workstation prototype built with Tauri 2, React, TypeScript and the Web Audio API. The app is designed for local music files and does not upload selected audio.

## Milestone 2 changes

- Rebuilt the workspace around two separate turntable-style decks.
- Added independent deck track selection, transport, cue-to-start, pause/resume and stop.
- Added seek controls that reposition playback, including while a deck is playing.
- Added actual waveform peak previews generated from decoded local audio.
- Added spinning vinyl platter visuals while a deck is playing.
- Added per-deck 3-band EQ, channel level and playback-rate pitch/tempo adjustment.
- Added master output, channel activity indicators and a manual crossfader.
- Added searchable local-session music library with Load A / Load B actions.
- Retained the Rust stereo DSP mixer module and its unit tests from the mixer milestone archive.

## Important implementation status

The current audible playback path is Web Audio in the Tauri webview. The Rust DSP module is included as a separate, hardware-independent stereo-processing component; it is **not connected** to the Web Audio output path or a WASAPI/CPAL audio callback yet.

`BLEND NOW` is intentionally labeled as a timed equal-power crossfade. It is not yet an AI transition planner and does not currently beatmatch, detect musical phrases, perform key matching, or preserve pitch during tempo changes. The pitch/tempo slider changes playback rate, so pitch changes with speed.

The music library currently lives in memory for the active app session. It is not yet a persistent SQLite library. Audio decoding depends on the browser/WebView audio decoder; MP3 and WAV are the safest formats to test first. FLAC, M4A, AAC and OGG support depends on the Windows WebView decoder.

## Build on Windows

Requirements: Node.js 20+, Rust stable, Microsoft C++ Build Tools, and WebView2.

```powershell
npm install
npm run tauri -- dev
npm run tauri -- build
```

GitHub Actions builds Windows NSIS and MSI installers and runs the Rust mixer unit tests. Download the `mema-ai-dj-windows-installers` artifact from the Actions run.

## Next engineering milestones

1. Verify the desktop playback path on the target Windows machine and fix any WebView-specific decoder/audio issues.
2. Add persistent library and track metadata storage.
3. Add BPM/key/beat-grid analysis and beat-aligned cue scheduling.
4. Add pitch-preserving time-stretch and phrase-aware transition planning.
5. Connect the Rust DSP to a real audio callback only after device/output architecture is selected and tested.
