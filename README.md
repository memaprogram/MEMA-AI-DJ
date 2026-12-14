# MEMA AI DJ — Desktop Milestone 1

This is the first desktop-shell milestone for the offline-first Windows app.

## Included now
- Tauri 2 Windows desktop application shell.
- Local audio file import; no account, API key, or cloud upload.
- Two independent playback decks.
- Play, pause, stop, cue-to-start, and seek controls.
- Three-band EQ per deck (low, mid, high).
- Deck levels, master level, and equal-power crossfader.
- Timed equal-power **BLEND NOW** transition.
- GitHub Actions workflow to build Windows NSIS `.exe` and MSI installers.

## Not yet implemented
The current BLEND NOW is a basic timed equal-power volume blend. It is **not** the planned AI DJ transition engine. BPM/key/beat-grid/phrase/vocal/drop analysis, beatmatching, pitch-preserving time stretch, audio-derived waveforms, persistent library, queue, Auto DJ and transition explanations are not connected yet. Those are the next development stages.

The interface uses optional Google Fonts; if offline, system fonts are used instead. Audio is processed locally by the desktop Web Audio engine. Actual file format support depends on the Windows WebView2 audio decoder; unsupported files will report a decode error.

## Run on Windows 10/11
Install Node.js 20+, Rust stable (MSVC toolchain), Microsoft C++ Build Tools, and WebView2 Runtime.

```powershell
npm install
npm run tauri -- dev
```

Build installers:

```powershell
npm run tauri -- build
```

Or push the files to GitHub and open **Actions**. Download `mema-ai-dj-windows-installers` from a successful workflow run.

## How to merge with the existing MEMA repository
Extract this ZIP into the root of your existing `mema-dj` repository and allow these new files/folders to be added. Keep your existing `proto/`, `crates/dj-core/`, and root `Cargo.toml` unchanged. The Tauri app has its own Cargo workspace so it does not replace the existing Rust analysis project.
