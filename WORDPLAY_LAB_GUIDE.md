# MEMA AI DJ 0.4.0 — Wordplay Lab

## New in this build
- Automatic LRCLIB synchronized-lyrics lookup after importing tracks; no manual LRC upload required.
- Wordplay Lab compares upcoming timestamped lyric lines from Deck A and Deck B.
- Load a suggested Deck B cue for audition.
- Repeat the current Deck A lyric-line segment 2, 3, or 4 times; Deck A resumes after the repeats.
- Existing two-deck player, tempo/energy analysis, phrase cue selection, EQ, and crossfader remain.

## Try it
1. Import two tracks. Name files `Artist - Track Title.mp3` for better lyric matching.
2. Wait for both library rows to show `LYRICS FOUND`.
3. Load one track on A and one on B; start A.
4. In Wordplay Lab, choose 2–4 repeats and press `REPEAT CURRENT PHRASE` to test the upcoming lyric segment.
5. If a shared word is found, press `LOAD B WORDPLAY CUE`, then PLAY on B to audition the suggested entry.
6. Select CREATIVE DJ and use CREATIVE MIX when ready.

## Important limitations
- Lyrics lookup uses the free LRCLIB service and requires internet. Coverage, matching, availability, and rate limits are not guaranteed. Only filename-derived title/artist and duration are sent; audio stays local.
- LRC data is line-synchronized, not word-level. The repeat tool repeats a short lyric-line segment, not a surgically isolated spoken word.
- This build does not yet include automatic speech recognition, vocal/instrumental stem separation, semantic lyric understanding, or pitch-preserving time stretch.
- Repeated phrase playback is a cue experimentation tool. Listen before using it live; line timestamps can be approximate.
- Core local playback remains available without internet.
