# Automatic Lyrics Lookup

MEMA AI DJ automatically searches LRCLIB for synchronized lyrics after each audio file is imported. You do not need to download or import `.lrc` files.

## How matching works

- MEMA uses the audio filename as its starting title.
- Filenames in `Artist - Track Title.mp3` format provide both artist and title and give the most reliable match.
- MEMA checks the track duration and only accepts synchronized lyric results within 2 seconds of the audio duration.
- If the filename does not include an artist, MEMA searches by title and duration. If the result is ambiguous between artists, it refuses to attach a possibly incorrect lyric file.
- The library displays `SEARCHING LYRICS…`, `LYRICS FOUND`, `LYRICS NOT FOUND`, or `LYRICS SEARCH ERROR`. Use `FIND LYRICS` to retry.

## Internet and privacy

Audio files remain local and are not uploaded. Only the filename-derived title/artist and track duration are sent to LRCLIB to find a match. Lyrics lookup is optional; playback and the basic mixer continue to work offline. A working internet connection is needed for the lookup. LRCLIB is a free community lyrics service with anonymous access and rate limits; availability and catalog coverage are not guaranteed.

## Matching limitations

A filename containing only a generic title may not identify the correct recording. Rename it to `Artist - Track Title.mp3` for better matching. Some tracks have no synchronized lyrics in the service. This version fetches line-synchronized lyrics, not word-level timestamps, and does not yet perform automatic speech recognition or vocal separation.
