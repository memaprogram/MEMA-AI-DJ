export type TrackAnalysis = {
  bpm: number | null;
  beatOffset: number;
  duration: number;
  energy: number[];
  low: number[];
  mid: number[];
  high: number[];
  confidence: number;
};

const FRAME_SECONDS = 0.025;

/** Lightweight offline analysis. Samples are down-read for low memory/CPU use. */
export function analyzeTrack(buffer: AudioBuffer): TrackAnalysis {
  const sampleRate = buffer.sampleRate;
  const step = Math.max(1, Math.floor(sampleRate * FRAME_SECONDS));
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const energy: number[] = [], low: number[] = [], mid: number[] = [], high: number[] = [];
  const effectiveRate = sampleRate / 4;
  const lowAlpha = 1 - Math.exp((-2 * Math.PI * 180) / effectiveRate);
  const midAlpha = 1 - Math.exp((-2 * Math.PI * 1800) / effectiveRate);
  const lp = new Array(channels.length).fill(0);
  const mp = new Array(channels.length).fill(0);

  for (let start = 0; start < buffer.length; start += step) {
    const end = Math.min(buffer.length, start + step);
    let all = 0, lo = 0, mi = 0, hi = 0, count = 0;
    // Decimate by four: adequate for a coarse musical profile and much cheaper than FFT.
    for (let c = 0; c < channels.length; c++) {
      const data = channels[c];
      for (let i = start; i < end; i += 4) {
        const x = data[i];
        lp[c] += lowAlpha * (x - lp[c]);
        mp[c] += midAlpha * (x - mp[c]);
        const l = lp[c], m = mp[c] - lp[c], h = x - mp[c];
        all += x * x; lo += l * l; mi += m * m; hi += h * h; count++;
      }
    }
    const n = Math.max(1, count);
    energy.push(Math.sqrt(all / n)); low.push(Math.sqrt(lo / n)); mid.push(Math.sqrt(mi / n)); high.push(Math.sqrt(hi / n));
  }

  // Positive spectral-flux-like energy changes emphasize drum attacks over sustained loudness.
  const onset = energy.map((v, i) => {
    const previous = energy[Math.max(0, i - 1)] ?? v;
    return Math.max(0, v - previous) + Math.max(0, (high[i] ?? 0) - (high[i - 1] ?? high[i] ?? 0)) * 0.35;
  });
  const mean = onset.reduce((a, b) => a + b, 0) / Math.max(1, onset.length);
  const centered = onset.map(v => v - mean);
  let bestLag = 0, best = -1, second = -1;
  // 25 ms frames give useful resolution across common DJ tempos.
  for (let bpm = 60; bpm <= 180; bpm += 0.25) {
    const lag = (60 / bpm) / FRAME_SECONDS;
    const whole = Math.floor(lag), frac = lag - whole;
    if (whole < 3 || whole >= centered.length / 2) continue;
    let corr = 0, normA = 0, normB = 0;
    for (let i = whole + 1; i < centered.length; i++) {
      const a = centered[i];
      const b = centered[i - whole] * (1 - frac) + centered[i - whole - 1] * frac;
      corr += a * b; normA += a * a; normB += b * b;
    }
    const score = corr / Math.sqrt(Math.max(1e-12, normA * normB));
    if (score > best) { second = best; best = score; bestLag = lag; } else if (score > second) second = score;
  }
  let bpm = bestLag && best > 0.08 ? Math.round((60 / (bestLag * FRAME_SECONDS)) * 10) / 10 : null;
  // Prefer the double-time DJ grid when the strongest pulse estimate falls below 85 BPM.
  // Half-time and double-time are musically equivalent; this keeps phrase grids useful for dance mixes.
  if (bpm && bpm < 85 && bpm * 2 <= 180) bpm = Math.round(bpm * 2 * 10) / 10;
  const onsetThreshold = mean + Math.max(mean * 0.7, 0.0005);
  const firstOnset = onset.findIndex(v => v > onsetThreshold);
  const beatOffset = Math.max(0, firstOnset) * FRAME_SECONDS;
  return { bpm, beatOffset, duration: buffer.duration, energy, low, mid, high, confidence: Math.max(0, Math.min(1, best - Math.max(0, second) * 0.25)) };
}

export type EntryChoice = { position: number; matchedBpm: number | null; note: string; section: string };

export function chooseEntryPoint(target: TrackAnalysis, source?: TrackAnalysis, creative = false): EntryChoice {
  const duration = target.duration;
  if (!duration) return { position: 0, matchedBpm: null, note: 'No duration data', section: 'Unknown' };
  const beat = target.bpm ? 60 / target.bpm : 0.5;
  const phrase = beat * 16;
  const min = Math.max(phrase, duration * 0.16);
  const max = Math.min(duration * 0.84, duration - 8);
  const candidates: number[] = [];
  if (target.bpm) {
    const first = target.beatOffset + phrase;
    for (let p = first; p <= max; p += phrase) if (p >= min) candidates.push(p);
  }
  if (!candidates.length) for (let p = min; p <= max; p += Math.max(8, phrase)) candidates.push(p);
  if (!candidates.length) candidates.push(Math.max(0, Math.min(duration - 1, duration * 0.35)));
  const avg = target.energy.reduce((a, b) => a + b, 0) / Math.max(1, target.energy.length);
  const at = (series: number[], seconds: number) => series[Math.min(series.length - 1, Math.max(0, Math.floor(seconds / FRAME_SECONDS)))] ?? 0;
  let bestPosition = candidates[0], bestScore = -Infinity;
  for (const p of candidates) {
    const now = at(target.energy, p), before = at(target.energy, Math.max(0, p - 2)), after = at(target.energy, Math.min(duration - 0.1, p + 2));
    const lift = (after - before) / Math.max(0.0001, avg);
    const localLevel = now / Math.max(0.0001, avg);
    const bass = at(target.low, p) / Math.max(0.0001, at(target.energy, p));
    const high = at(target.high, p) / Math.max(0.0001, at(target.energy, p));
    const centerPenalty = Math.abs(p / duration - (creative ? 0.58 : 0.5));
    // Creative mode favors a clear energy lift and a brighter, more articulated entry.
    const score = creative
      ? Math.min(localLevel, 2) * 0.2 + lift * 0.48 + high * 0.12 - centerPenalty * 0.5
      : Math.min(localLevel, 1.8) * 0.32 + lift * 0.22 - centerPenalty * 0.7 + bass * 0.04;
    if (score > bestScore) { bestScore = score; bestPosition = p; }
  }
  let matchedBpm: number | null = null;
  if (target.bpm && source?.bpm) {
    const ratio = source.bpm / target.bpm;
    if (ratio >= 0.88 && ratio <= 1.12) matchedBpm = source.bpm;
  }
  const section = bestPosition / duration < 0.4 ? 'Early body' : bestPosition / duration > 0.68 ? 'Late body' : 'Middle body';
  const note = target.bpm
    ? `${creative ? 'Creative energy-lift' : 'Phrase-aligned'} cue · ${section} · ${target.bpm.toFixed(1)} BPM`
    : `${creative ? 'Creative energy-lift' : 'Energy-based'} cue · ${section} · tempo uncertain`;
  return { position: bestPosition, matchedBpm, note, section };
}

export function nextPhraseBoundary(analysis: TrackAnalysis | undefined, position: number): number {
  if (!analysis?.bpm) return position;
  const phrase = (60 / analysis.bpm) * 16;
  return Math.max(0, analysis.beatOffset + (Math.floor((position - analysis.beatOffset) / phrase) + 1) * phrase);
}

export type LyricLine = { time: number; text: string };
export type WordplayCue = { position: number; sourceText: string; targetText: string; sharedWords: string[]; note: string };

/** Parse timestamped .lrc lyrics. Lines without timestamps are ignored. */
export function parseLrc(contents: string): LyricLine[] {
  const result: LyricLine[] = [];
  for (const raw of contents.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]+\]/g, '').replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();
    if (!text) continue;
    for (const stamp of stamps) {
      const fraction = stamp[3] ? Number(`0.${stamp[3]}`) : 0;
      result.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]) + fraction, text });
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

const STOP_WORDS = new Set(['about','after','again','against','aint','also','been','being','but','can','cant','could','did','does','dont','down','each','even','from','get','got','had','has','have','her','here','him','his','how','into','its','just','like','little','more','most','much','must','never','not','now','off','once','only','other','our','out','over','own','same','say','she','should','some','such','than','that','the','their','them','then','there','these','they','this','those','through','too','under','until','very','was','were','what','when','where','which','while','who','will','with','would','you','your','yeah','ooh','oh','uh','ah','la','na']);
const wordsIn = (text: string) => [...new Set((text.toLowerCase().match(/[a-z0-9']+/g) ?? []).map(w => w.replace(/^'+|'+$/g, '')).filter(w => w.length >= 4 && !STOP_WORDS.has(w)))];

/** Find a timestamped call-and-response word overlap between A's upcoming lyric and B. */
export function findWordplayCue(sourceLyrics: LyricLine[] | undefined, targetLyrics: LyricLine[] | undefined, sourcePosition: number, target: TrackAnalysis): WordplayCue | null {
  if (!sourceLyrics?.length || !targetLyrics?.length) return null;
  const sourceLines = sourceLyrics.filter(line => line.time >= Math.max(0, sourcePosition - 1) && line.time <= sourcePosition + 14);
  if (!sourceLines.length) return null;
  const min = Math.max(target.duration * 0.16, target.bpm ? (60 / target.bpm) * 16 : 8);
  const max = Math.min(target.duration * 0.84, target.duration - 8);
  const phrase = target.bpm ? (60 / target.bpm) * 16 : 0;
  const targetFrequency = new Map<string, number>();
  for (const line of targetLyrics) for (const word of wordsIn(line.text)) targetFrequency.set(word, (targetFrequency.get(word) ?? 0) + 1);
  let best: WordplayCue | null = null, bestScore = -Infinity;
  for (const aLine of sourceLines) {
    const aWords = wordsIn(aLine.text);
    if (!aWords.length) continue;
    for (const bLine of targetLyrics) {
      if (bLine.time < min + 1.5 || bLine.time > max) continue;
      const bWords = wordsIn(bLine.text);
      const sharedWords = aWords.filter(word => bWords.includes(word));
      if (!sharedWords.length) continue;
      const edgeWords = sharedWords.filter(word => aWords.slice(-3).includes(word) && bWords.slice(0, 3).includes(word));
      const orderedShared = [...edgeWords, ...sharedWords.filter(word => !edgeWords.includes(word))];
      // Start B just before its matching lyric, snapped to an estimated 16-beat phrase.
      const desired = Math.max(min, bLine.time - 2.5);
      let cue = desired;
      if (phrase > 0) {
        const grid = target.beatOffset + Math.floor((desired - target.beatOffset) / phrase) * phrase;
        cue = grid >= min ? grid : target.beatOffset + Math.ceil((min - target.beatOffset) / phrase) * phrase;
      }
      if (cue < min || cue > max || cue >= bLine.time) continue;
      const rarity = sharedWords.reduce((sum, word) => sum + 1 / Math.sqrt(targetFrequency.get(word) ?? 1), 0);
      const lead = bLine.time - cue;
      const score = sharedWords.length * 2 + edgeWords.length * 4 + rarity * 0.5 - Math.abs(lead - 5) * 0.12 - Math.abs(aLine.time - sourcePosition - 5) * 0.025;
      if (score > bestScore) {
        bestScore = score;
        best = { position: cue, sourceText: aLine.text, targetText: bLine.text, sharedWords: orderedShared, note: `Wordplay cue · shared ${orderedShared.join(', ')} · B lyric at ${Math.floor(bLine.time / 60)}:${String(Math.floor(bLine.time % 60)).padStart(2, '0')}` };
      }
    }
  }
  return best;
}
