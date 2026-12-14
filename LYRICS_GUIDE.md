# MEMA AI DJ — Timestamped lyric setup

Creative DJ can look for exact shared words between the upcoming lyric in Deck A and a later lyric in Deck B. To use this feature, supply timestamped `.lrc` files.

## 1. Match each filename

Keep the audio and lyric filenames identical except for the extension:

```text
My Song A.mp3
My Song A.lrc
My Song B.wav
My Song B.lrc
```

## 2. Use timestamped LRC lines

Example:

```text
[ar:Artist]
[ti:My Song A]
[00:10.00]I keep running through the night
[00:18.50]We can make it right
[00:26.00]Nothing's gonna stop us now
```

Timestamps use `[minutes:seconds.hundredths]`. Standard `.lrc` files are supported; lines without timestamps are ignored.

## 3. Load in MEMA

1. Import the audio tracks.
2. Click **IMPORT LRC** and select the matching `.lrc` files.
3. Confirm the track list says **LRC LINKED**.
4. Load one track on Deck A and another on Deck B.
5. Select **CREATIVE DJ**, then press **CREATIVE MIX**.

MEMA checks A's upcoming lyric lines for meaningful words also present in B. It prefers a match near the end of A's line and beginning of B's line, then places B's cue before the matching lyric on an estimated phrase grid.

## Important

This is exact-word matching, not semantic understanding. It does not transcribe songs, identify vocal stems, or guarantee that a lyric is audible at the expected timestamp. Check the cue and audition the transition before using it in a performance. If no matching lyric is found, MEMA uses its energy-based Creative DJ cue instead.
