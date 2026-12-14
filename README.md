# MEMA AI DJ 0.5.0 — Performance Pads & Persistent Library

Offline-first Windows desktop DJ workstation using Tauri 2, React, TypeScript and the Web Audio API.

## New in 0.5.0

- **Persistent local music library:** imported audio files and analysis metadata are stored in the app's IndexedDB database. The library is restored after the app closes and reopens.
- **More than two library tracks:** there is no longer a fixed 180 MB decoded-audio library cap. Audio files remain compressed in local storage; MEMA decodes tracks when they are loaded onto Deck A or Deck B. This is still subject to available disk space and WebView storage quota.
- **Lower RAM use:** only the two active decks need decoded PCM audio. Import analysis decodes one file at a time and releases the temporary buffer afterward.
- **Session restore:** MEMA remembers the selected track on each deck, approximate playhead positions, crossfader and master level.
- **Performance pads:** each deck has 1-, 2-, 4- and 8-beat loop-roll pads. A tap repeats the selected beat segment four times, then resumes the original track at its expected continuation point. Pads require a playing deck and an estimated BPM grid.

## Existing features

- Two independent playback decks with waveform, transport, EQ, pitch and crossfader.
- Local BPM/energy analysis and phrase-based cue suggestions.
- Optional automatic LRCLIB synchronized-lyrics lookup; audio itself is never uploaded.
- Timestamped lyric wordplay matching and phrase repetition experiments.

## Important limitations

- Loop-roll timing uses the estimated BPM and beat offset. Beat grids are approximate and should be checked by ear.
- The current pads are software loop-roll triggers, not hardware MIDI/HID controller integration.
- The current playback engine remains Web Audio in the Tauri webview, not a dedicated Rust low-latency streaming engine.
- No vocal isolation, word-level vocal slicing, semantic lyric understanding, or pitch-preserving time-stretch is implemented.
- Session restore remembers deck selection and approximate playhead position; it does not restore active playback, a live loop, or the exact audio-clock state.
- Browser/WebView IndexedDB storage can be cleared by the user or operating system, and available capacity depends on disk/storage quotas. Keep backups of original music files.

## Online vs offline

Normal playback, local analysis, EQ, loop rolls, and saved-library access work locally without internet. Internet is used only for optional LRCLIB lyric lookup. If offline, lyrics lookup may fail, but local DJ functions remain available.

## Hardware notes

The current approach avoids keeping the whole music library decoded in RAM, which is better suited to a 4 GB system. Only the active two deck buffers are decoded. Very long or high-resolution tracks can still consume substantial memory when loaded. A RAM upgrade to 8 GB or more is recommended for smoother use.

## Build on Windows

Requirements: Node.js 20+, Rust stable, Microsoft C++ Build Tools, and WebView2.

```powershell
npm install
npm run tauri -- dev
npm run tauri -- build
```

GitHub Actions builds the Windows installers. Preserve the `.github` folder when replacing project files in the repository.
