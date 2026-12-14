import { parseLrc, type LyricLine } from "./smartAnalysis";

export type LyricsLookupResult = {
  lyrics: LyricLine[];
  artistName?: string;
  matchedTitle?: string;
  source: "LRCLIB";
};

type LrclibRecord = {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
};

function splitFilename(filename: string) {
  const base = filename.replace(/\.[^.]+$/, "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  // Common DJ library convention: "Artist - Track Title".
  const parts = base.split(/\s+[–—-]\s+/);
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(" - ").trim() };
  return { artist: "", title: base };
}

function normalized(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

let requestQueue: Promise<unknown> = Promise.resolve();
function requestJson<T>(url: string): Promise<T> {
  const task = requestQueue.then(async () => {
    // LRCLIB asks clients to serialize requests and leave a short gap between them.
    await new Promise(resolve => setTimeout(resolve, 350));
    const response = await fetch(url, { headers: { "X-User-Agent": "MEMA-AI-DJ/0.3.1 (https://github.com/memaprogram/MEMA-AI-DJ)" } });
    if (response.status === 404) throw new Error("not-found");
    if (response.status === 429) throw new Error("rate-limited");
    if (!response.ok) throw new Error(`lyrics-service-${response.status}`);
    return response.json() as Promise<T>;
  });
  requestQueue = task.then(() => undefined, () => undefined);
  return task;
}

/** Automatically look up synchronized lyrics; never accepts a loose, ambiguous title match. */
export async function findOnlineLyrics(filename: string, duration: number): Promise<LyricsLookupResult | null> {
  const { artist, title } = splitFilename(filename);
  if (!title || !Number.isFinite(duration) || duration <= 0) return null;

  if (artist) {
    const params = new URLSearchParams({ track_name: title, artist_name: artist, duration: String(Math.round(duration)) });
    try {
      const record = await requestJson<LrclibRecord>(`https://lrclib.net/api/get?${params}`);
      if (record.syncedLyrics && Math.abs((record.duration ?? duration) - duration) <= 2) {
        const lyrics = parseLrc(record.syncedLyrics);
        if (lyrics.length) return { lyrics, artistName: record.artistName || artist, matchedTitle: record.trackName || title, source: "LRCLIB" };
      }
    } catch (error) {
      if (error instanceof Error && error.message === "rate-limited") throw error;
      // Try the conservative search fallback below.
    }
  }

  const params = new URLSearchParams({ q: artist ? `${artist} ${title}` : title });
  const records = await requestJson<LrclibRecord[]>(`https://lrclib.net/api/search?${params}`);
  const wantedTitle = normalized(title);
  const wantedArtist = normalized(artist);
  const candidates = records
    .filter(record => record.syncedLyrics && record.trackName && normalized(record.trackName) === wantedTitle)
    .filter(record => Math.abs((record.duration ?? 0) - duration) <= 2)
    .filter(record => !wantedArtist || normalized(record.artistName || "") === wantedArtist)
    .sort((a, b) => Math.abs((a.duration ?? 0) - duration) - Math.abs((b.duration ?? 0) - duration));
  // If a filename has no artist and several artists have an identical title/duration,
  // do not attach potentially incorrect lyrics automatically.
  const distinctArtists = new Set(candidates.map(record => normalized(record.artistName || "")));
  if (!artist && distinctArtists.size > 1) return null;
  const match = candidates[0];
  if (!match?.syncedLyrics) return null;
  const lyrics = parseLrc(match.syncedLyrics);
  if (!lyrics.length) return null;
  return { lyrics, artistName: match.artistName, matchedTitle: match.trackName, source: "LRCLIB" };
}
