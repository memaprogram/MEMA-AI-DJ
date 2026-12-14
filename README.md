# MEMA AI DJ 0.4.0 — Creative Wordplay Lab

This milestone adds automatic synchronized-lyrics lookup, lyric-line wordplay matching, a manual B cue audition, and controlled 2–4 repeat phrase experimentation on Deck A. See `WORDPLAY_LAB_GUIDE.md` for use and limitations.

# MEMA AI DJ — Creative Engine Milestone 0.3.0

Offline-first Windows desktop DJ workstation using Tauri 2, React, TypeScript and the Web Audio API. Local files are analyzed on the computer. No account, paid API, cloud upload, or API key is required.

## What's included

### Smart Blend
- Deck A is not intentionally restarted when a blend is triggered; an already-playing A deck continues from its live playhead.
- Deck B receives a phrase-based cue selected from its analyzed energy profile, away from the opening and final portions when the track length permits.
- The engine estimates tempo and waits for the next estimated 16-beat phrase boundary on A (with an eight-second maximum wait).
- If tempo estimates are compatible, B's playback rate is adjusted within a conservative range. This changes pitch as well as tempo; pitch-preserving time-stretch is not implemented yet.
- The transition uses an equal-power gain curve.

### Creative DJ — first wordplay foundation
- Supports timestamped `.lrc` lyric files. Import the audio tracks first, then import matching `.lrc` files. The lyric filename must match the audio filename (for example `Track One.mp3` and `Track One.lrc`).
- In Creative DJ mode, MEMA checks A's upcoming timestamped lyric lines against B's lyrics for shared, meaningful words.
- If it finds a match, it selects a phrase-aligned entry cue shortly before B's matching lyric and displays the shared word(s) in the transition status.
- If no suitable lyric match exists, Creative DJ falls back to the energy-lift cue.
- Creative DJ also adds a progressive bass handoff: B enters with reduced bass while A remains present, then B's bass comes up as A's bass is reduced. A subtle high-frequency lift is applied to B during the transition.

This is a real timestamped-lyric matching feature, but it is not semantic AI: it matches exact meaningful words, not concepts or synonyms. Lyric timing and transcription accuracy depend on the `.lrc` file supplied. It does not yet recognize lyrics directly from audio or isolate vocals.

## Lightweight offline analysis

- 25 ms energy frames and low/mid/high frequency-band energy estimates.
- A lightweight onset/energy autocorrelation tempo estimate, with a confidence score.
- Phrase-boundary and entry-point estimates.
- Analysis is local and does not require a GPU or online service.

## Memory protection

Decoded audio takes substantially more memory than compressed MP3 files. The session library enforces a 180 MB decoded-PCM ceiling to reduce the chance of exhausting RAM on low-memory computers. Tracks that exceed the remaining budget are skipped with a notice. This is a safeguard, not true streaming playback.

## What is not implemented yet

- Automatic speech recognition / lyric transcription from the audio itself.
- Vocal/instrumental separation or isolated vocal stems.
- Semantic wordplay (synonyms, meaning, rhyme/cadence intelligence beyond exact shared words).
- Reliable musical-key detection or harmonic mixing.
- Pitch-preserving time-stretch.
- Full phrase/downbeat detection; beat and phrase grids are estimates.
- A Rust real-time streaming audio engine; playback still uses Web Audio inside the Tauri webview.
- Persistent library storage; imported tracks and lyrics are session-only.

## Hardware notes

A GTX 970 with 4 GB VRAM is not a guarantee that modern vocal-separation models will run well. The current analysis is CPU-based and lightweight. With 4 GB system RAM, do not run large separation models or load a large collection of long decoded tracks at once. An 8 GB RAM upgrade would make later local audio-analysis stages more practical; 16 GB is preferable but not required for this milestone.

## Build on Windows

Requirements: Node.js 20+, Rust stable, Microsoft C++ Build Tools, and WebView2.

```powershell
npm install
npm run tauri -- dev
npm run tauri -- build
```

GitHub Actions builds the Windows installers. Preserve the `.github` folder when replacing project files in the repository.


## Automatic synced lyrics

After importing a song, MEMA automatically searches LRCLIB for matching synchronized lyrics in the background. No `.lrc` upload is required. For best results, name files `Artist - Track Title.mp3`; MEMA checks the recording duration before accepting a match and avoids ambiguous matches. Only filename-derived song metadata and duration are sent to LRCLIB; audio stays on your computer. Internet is needed for lyric lookup, but not for local playback. See `LYRICS_GUIDE.md`.
