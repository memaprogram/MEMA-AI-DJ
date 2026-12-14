import { useEffect, useRef, useState } from "react";
import { analyzeTrack, chooseEntryPoint, findWordplayCue, nextPhraseBoundary, type LyricLine, type TrackAnalysis } from "./smartAnalysis";
import { findOnlineLyrics } from "./lyricsLookup";

type Track = { id: string; name: string; file: File; duration: number; buffer?: AudioBuffer; peaks: number[]; analysis?: TrackAnalysis; lyrics?: LyricLine[]; lyricsStatus?: "searching" | "found" | "not-found" | "error"; artistName?: string };
type Deck = { track: Track | null; playing: boolean; position: number; volume: number; low: number; mid: number; high: number; pitch: number };
type Voice = { source: AudioBufferSourceNode; gain: GainNode; low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode; offset: number; startedAt: number };
const empty = (): Deck => ({ track: null, playing: false, position: 0, volume: .85, low: 0, mid: 0, high: 0, pitch: 0 });
const fmt = (v: number) => { const s = Math.max(0, Math.floor(Number.isFinite(v) ? v : 0)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

export default function App() {
  const [tracks, setTracks] = useState<Track[]>([]), [a, setA] = useState<Deck>(empty), [b, setB] = useState<Deck>(empty);
  const [cross, setCross] = useState(50), [master, setMaster] = useState(.85), [seconds, setSeconds] = useState(12), [mode, setMode] = useState<"smart" | "creative">("smart"), [notice, setNotice] = useState("Import local music to start your session."), [busy, setBusy] = useState(false), [search, setSearch] = useState(""), [smartCue, setSmartCue] = useState<{ position: number; note: string } | null>(null), [repeatCount, setRepeatCount] = useState(3), [repeatActive, setRepeatActive] = useState(false);
  const ctx = useRef<AudioContext | null>(null), masterNode = useRef<GainNode | null>(null), voices = useRef<Partial<Record<"A" | "B", Voice>>>({}), decks = useRef({ A: empty(), B: empty() }), crossRef = useRef(50), masterRef = useRef(.85), blendFrame = useRef<number | null>(null), blendTimer = useRef<number | null>(null), repeatSources = useRef<AudioBufferSourceNode[]>([]), repeatToken = useRef(0);
  useEffect(() => { decks.current = { A: a, B: b }; }, [a, b]);
  useEffect(() => { crossRef.current = cross; applyMix(); }, [cross]);
  useEffect(() => { masterRef.current = master; if (masterNode.current && ctx.current) masterNode.current.gain.setTargetAtTime(master, ctx.current.currentTime, .025); }, [master]);
  useEffect(() => { const timer = window.setInterval(() => { for (const id of ["A", "B"] as const) { const v = voices.current[id]; if (v) { const d = decks.current[id]; const pos = Math.min(d.track?.duration || 0, v.offset + (ctx.current!.currentTime - v.startedAt) * (1 + d.pitch / 100)); if (Math.abs(pos - d.position) > .08) (id === "A" ? setA : setB)(old => ({ ...old, position: pos })); } } }, 100); return () => window.clearInterval(timer); }, []);
  useEffect(() => () => { (Object.values(voices.current) as Voice[]).forEach(v => { try { v.source.stop(); } catch {} }); if (blendFrame.current !== null) cancelAnimationFrame(blendFrame.current); if (blendTimer.current !== null) window.clearTimeout(blendTimer.current); if (ctx.current) void ctx.current.close(); }, []);

  function audio() { if (!ctx.current) { ctx.current = new AudioContext(); masterNode.current = ctx.current.createGain(); masterNode.current.gain.value = masterRef.current; masterNode.current.connect(ctx.current.destination); } if (ctx.current.state === "suspended") void ctx.current.resume(); return ctx.current; }
  function applyMix() { const c = ctx.current; if (!c) return; const x = voices.current.A, y = voices.current.B, p = crossRef.current / 100; if (x) x.gain.gain.setTargetAtTime(Math.cos(p * Math.PI / 2) * decks.current.A.volume, c.currentTime, .025); if (y) y.gain.gain.setTargetAtTime(Math.sin(p * Math.PI / 2) * decks.current.B.volume, c.currentTime, .025); }
  function getPosition(id: "A" | "B") { const v = voices.current[id]; if (!v || !ctx.current) return decks.current[id].position; const d = decks.current[id]; return Math.min(d.track?.duration || 0, v.offset + (ctx.current.currentTime - v.startedAt) * (1 + d.pitch / 100)); }
  function halt(id: "A" | "B", keep = true) { if (id === "A") { repeatToken.current++; repeatSources.current.forEach(source => { try { source.stop(); } catch {} }); repeatSources.current = []; setRepeatActive(false); } const v = voices.current[id]; if (v) { const pos = keep ? getPosition(id) : 0; try { v.source.stop(); } catch {} delete voices.current[id]; (id === "A" ? setA : setB)(old => ({ ...old, playing: false, position: pos })); } else if (!keep) (id === "A" ? setA : setB)(old => ({ ...old, playing: false, position: 0 })); }
  function update(id: "A" | "B", patch: Partial<Deck>) { (id === "A" ? setA : setB)(old => ({ ...old, ...patch })); const v = voices.current[id], c = ctx.current; if (!v || !c) return; if (patch.low !== undefined) v.low.gain.setTargetAtTime(patch.low, c.currentTime, .025); if (patch.mid !== undefined) v.mid.gain.setTargetAtTime(patch.mid, c.currentTime, .025); if (patch.high !== undefined) v.high.gain.setTargetAtTime(patch.high, c.currentTime, .025); if (patch.pitch !== undefined) v.source.playbackRate.setTargetAtTime(1 + patch.pitch / 100, c.currentTime, .04); if (patch.volume !== undefined) applyMix(); }
  function start(id: "A" | "B", from?: number, initiallyMuted = false) { const d = decks.current[id], t = d.track; if (!t?.buffer) { setNotice(`Load a decoded audio track on Deck ${id} first.`); return; } halt(id, true); const c = audio(), source = c.createBufferSource(), gain = c.createGain(), low = c.createBiquadFilter(), mid = c.createBiquadFilter(), high = c.createBiquadFilter(); source.buffer = t.buffer; source.playbackRate.value = 1 + d.pitch / 100; low.type = "lowshelf"; low.frequency.value = 250; low.gain.value = d.low; mid.type = "peaking"; mid.frequency.value = 1000; mid.Q.value = .8; mid.gain.value = d.mid; high.type = "highshelf"; high.frequency.value = 4000; high.gain.value = d.high; source.connect(low); low.connect(mid); mid.connect(high); high.connect(gain); gain.connect(masterNode.current!); const p = crossRef.current / 100, side = id === "A" ? Math.cos(p * Math.PI / 2) : Math.sin(p * Math.PI / 2); gain.gain.value = initiallyMuted ? 0 : side * d.volume; const offset = Math.max(0, Math.min(from ?? d.position, Math.max(0, t.duration - .03))); const voice: Voice = { source, gain, low, mid, high, offset, startedAt: c.currentTime }; voices.current[id] = voice; source.onended = () => { if (voices.current[id]?.source === source) { delete voices.current[id]; (id === "A" ? setA : setB)(old => ({ ...old, playing: false, position: 0 })); } }; source.start(0, offset); (id === "A" ? setA : setB)(old => ({ ...old, playing: true, position: offset })); setNotice(`Deck ${id} playing: ${t.name}`); }
  function toggle(id: "A" | "B") { if (voices.current[id]) halt(id, true); else start(id); }
  function seek(id: "A" | "B", pos: number) { const wasPlaying = !!voices.current[id]; if (wasPlaying) halt(id, false); update(id, { position: pos }); if (wasPlaying) start(id, pos); }
  function load(id: "A" | "B", trackId: string) { const t = tracks.find(x => x.id === trackId); if (!t) return; halt(id, false); (id === "A" ? setA : setB)({ ...empty(), track: t }); setNotice(`Loaded ${t.name} on Deck ${id}.`); }
  async function importFiles(files: FileList | null) {
    if (!files?.length) return;
    const accepted = Array.from(files).filter(f => f.type.startsWith("audio/") || /\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(f.name));
    if (!accepted.length) { setNotice("No supported audio files were selected."); return; }
    // A 4 GB machine needs a conservative ceiling: decoded PCM is much larger than MP3 files.
    const maxLibraryBytes = 180 * 1024 * 1024;
    let retainedBytes = tracks.reduce((sum, track) => sum + (track.buffer ? track.buffer.length * track.buffer.numberOfChannels * 4 : 0), 0);
    const c = audio(); let ok = 0, skipped = 0;
    for (const file of accepted) {
      try {
        const buffer = await c.decodeAudioData(await file.arrayBuffer());
        const decodedBytes = buffer.length * buffer.numberOfChannels * 4;
        if (retainedBytes + decodedBytes > maxLibraryBytes) { skipped++; continue; }
        const data = buffer.getChannelData(0), peaks: number[] = [], count = 100, step = Math.max(1, Math.floor(data.length / count));
        for (let i = 0; i < count; i++) { let peak = 0; for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j += 4) peak = Math.max(peak, Math.abs(data[j])); peaks.push(peak); }
        const analysis = analyzeTrack(buffer);
        const trackId = crypto.randomUUID();
        const trackName = file.name.replace(/\.[^.]+$/, "");
        setTracks(old => [...old, { id: trackId, name: trackName, file, duration: buffer.duration, buffer, peaks, analysis, lyricsStatus: "searching" }]);
        // Lookup runs in the background; audio import and playback do not wait for lyrics.
        void lookupLyrics(trackId, file.name, buffer.duration);
        retainedBytes += decodedBytes; ok++;
      } catch { setNotice(`Could not decode ${file.name}. Try MP3 or WAV.`); }
    }
    setNotice(`${ok} track(s) added${skipped ? `; ${skipped} skipped to protect memory (180 MB decoded-audio library limit)` : ""}.`);
  }
  async function lookupLyrics(trackId: string, filename: string, duration: number) {
    setTracks(old => old.map(track => track.id === trackId ? { ...track, lyricsStatus: "searching" } : track));
    try {
      const result = await findOnlineLyrics(filename, duration);
      if (!result) {
        setTracks(old => old.map(track => track.id === trackId ? { ...track, lyricsStatus: "not-found" } : track));
        return;
      }
      setTracks(old => old.map(track => track.id === trackId ? { ...track, lyrics: result.lyrics, artistName: result.artistName, lyricsStatus: "found" } : track));
    } catch (error) {
      const message = error instanceof Error && error.message === "rate-limited" ? "Lyrics service is busy; try again later." : "Could not reach lyrics service.";
      setTracks(old => old.map(track => track.id === trackId ? { ...track, lyricsStatus: "error" } : track));
      setNotice(`${message} Playback is unaffected.`);
    }
  }
  function repeatCurrentVocal() {
    const track = decks.current.A.track;
    if (!track?.buffer || !track.lyrics?.length) { setNotice("Deck A needs synchronized lyrics before MEMA can choose a vocal phrase to repeat."); return; }
    const position = getPosition("A");
    const lineIndex = track.lyrics.findIndex(line => line.time >= Math.max(0, position - 0.35));
    const line = track.lyrics[Math.max(0, lineIndex < 0 ? track.lyrics.length - 1 : lineIndex)];
    const next = track.lyrics.find(item => item.time > line.time + 0.15);
    const end = Math.min(track.duration, next?.time ?? line.time + 4.2, line.time + 5.0);
    const segment = end - line.time;
    if (segment < 0.45) { setNotice("The next lyric line is too close to repeat cleanly. Try again at another phrase."); return; }
    const count = repeatCount;
    halt("A", true);
    const token = ++repeatToken.current;
    const c = audio(), now = c.currentTime + 0.08;
    const deck = decks.current.A;
    const output = c.createGain();
    output.gain.value = Math.cos((crossRef.current / 100) * Math.PI / 2) * deck.volume;
    output.connect(masterNode.current!);
    const sources: AudioBufferSourceNode[] = [];
    for (let i = 0; i < count; i++) {
      const source = c.createBufferSource();
      source.buffer = track.buffer;
      source.playbackRate.value = 1 + deck.pitch / 100;
      source.connect(output);
      source.start(now + i * segment, line.time, segment);
      sources.push(source);
    }
    repeatSources.current = sources;
    setRepeatActive(true);
    setA(old => ({ ...old, playing: true, position: line.time }));
    setNotice(`WORDPLAY LAB: repeating “${line.text}” ${count} times. Deck A will resume after the final repeat.`);
    sources[sources.length - 1].onended = () => {
      if (repeatToken.current !== token) return;
      repeatSources.current = [];
      setRepeatActive(false);
      start("A", end);
      setNotice(`Phrase repeated ${count} times. Deck A resumed at ${fmt(end)}.`);
    };
  }
  const wordplayPreview = a.track && b.track && a.track.lyrics?.length && b.track.lyrics?.length && b.track.analysis
    ? findWordplayCue(a.track.lyrics, b.track.lyrics, getPosition("A"), b.track.analysis)
    : null;
  function auditionWordplayCue() {
    if (!wordplayPreview || !b.track) return;
    halt("B", false);
    update("B", { position: wordplayPreview.position });
    setSmartCue({ position: wordplayPreview.position, note: wordplayPreview.note });
    setNotice(`Wordplay cue loaded on Deck B at ${fmt(wordplayPreview.position)}. Press PLAY on B to audition it.`);
  }
  function stopAll() { halt("A", false); halt("B", false); setBusy(false); if (blendFrame.current !== null) cancelAnimationFrame(blendFrame.current); if (blendTimer.current !== null) window.clearTimeout(blendTimer.current); blendTimer.current = null; }
  function blend() {
    const deckA = decks.current.A, deckB = decks.current.B;
    const trackA = deckA.track, trackB = deckB.track;
    if (!trackA?.buffer || !trackB?.buffer) { setNotice("Load a supported track on both decks before blending."); return; }
    if (blendFrame.current !== null) cancelAnimationFrame(blendFrame.current);
    if (blendTimer.current !== null) window.clearTimeout(blendTimer.current);
    if (!voices.current.A) start("A", deckA.position);

    // Analyze B and choose a musical phrase entry away from the intro/outro.
    const sourcePosition = getPosition("A");
    let choice = trackB.analysis ? chooseEntryPoint(trackB.analysis, trackA.analysis, mode === "creative") : { position: Math.max(0, trackB.duration * 0.35), matchedBpm: null, note: "Fallback cue: 35% into track", section: "Unknown" };
    if (mode === "creative") {
      if (trackA.lyrics?.length && trackB.lyrics?.length && trackB.analysis) {
        const wordplay = findWordplayCue(trackA.lyrics, trackB.lyrics, sourcePosition, trackB.analysis);
        if (wordplay) choice = { ...choice, position: wordplay.position, note: wordplay.note, section: "Wordplay" };
        else choice = { ...choice, note: `No matching lyric phrase found; using energy cue. ${choice.note}` };
      } else choice = { ...choice, note: `Automatic lyric lookup has not found synchronized lyrics for both tracks yet. ${choice.note}` };
    }
    const cue = Math.min(Math.max(0, trackB.duration - 1), choice.position);
    // Deck B must use the newly selected smart cue, even if it was already playing.
    halt("B", false);
    setSmartCue({ position: cue, note: choice.note });

    // Keep A running. Wait for its next 16-beat phrase boundary before introducing B.
    const boundary = nextPhraseBoundary(trackA.analysis, sourcePosition);
    const waitMs = trackA.analysis?.bpm ? Math.min(8000, Math.max(0, boundary - sourcePosition) * 1000) : 0;
    setBusy(true);
    setNotice(`${mode === "creative" ? "CREATIVE DJ" : "SMART BLEND"}: Deck A keeps playing. Deck B cue selected at ${fmt(cue)}. Waiting for Deck A's next phrase…`);
    blendTimer.current = window.setTimeout(() => {
      blendTimer.current = null;
      if (!voices.current.B) start("B", cue, true);
      const currentA = getPosition("A");
      const from = 0;
      // Start the transition with A fully present and B silent, then make a smooth equal-power blend.
      const c = audio();
      if (voices.current.A) voices.current.A.gain.gain.setTargetAtTime(deckA.volume, c.currentTime, 0.04);
      if (voices.current.B) voices.current.B.gain.gain.setValueAtTime(0, c.currentTime);
      setCross(0);
      const begun = performance.now();
      const duration = Math.max(1, seconds * 1000);
      if (trackA.analysis?.bpm && trackB.analysis?.bpm) {
        const rate = trackA.analysis.bpm / trackB.analysis.bpm;
        if (rate >= 0.88 && rate <= 1.12) update("B", { pitch: Math.max(-12, Math.min(12, (rate - 1) * 100)) });
      }
      setNotice(`${mode === "creative" ? "CREATIVE MIX ACTIVE" : "SMART BLEND ACTIVE"}: A continues at ${fmt(currentA)} → B enters at ${fmt(cue)}. ${choice.note}.`);
      const tick = () => {
        const progress = Math.min(1, (performance.now() - begun) / duration);
        setCross(from + (100 - from) * progress);
        if (voices.current.A) {
          voices.current.A.gain.gain.setTargetAtTime(Math.cos(progress * Math.PI / 2) * deckA.volume, c.currentTime, 0.035);
          if (mode === "creative") voices.current.A.low.gain.setTargetAtTime(-12 * Math.max(0, (progress - 0.38) / 0.62), c.currentTime, 0.08);
        }
        if (voices.current.B) {
          voices.current.B.gain.gain.setTargetAtTime(Math.sin(progress * Math.PI / 2) * deckB.volume, c.currentTime, 0.035);
          if (mode === "creative") {
            // Keep B's bass restrained at entry, then exchange low-end ownership with A.
            voices.current.B.low.gain.setTargetAtTime(-12 + 12 * Math.min(1, progress / 0.62), c.currentTime, 0.08);
            voices.current.B.high.gain.setTargetAtTime(1.5 * Math.min(1, progress / 0.45), c.currentTime, 0.08);
          }
        }
        if (progress < 1) blendFrame.current = requestAnimationFrame(tick);
        else {
          blendFrame.current = null; setBusy(false); halt("A", true);
          if (voices.current.B && mode === "creative") {
            voices.current.B.low.gain.setTargetAtTime(deckB.low, c.currentTime, 0.12);
            voices.current.B.high.gain.setTargetAtTime(deckB.high, c.currentTime, 0.12);
          }
          setNotice(`${mode === "creative" ? "Creative mix" : "Smart blend"} complete. Deck B continues from ${fmt(getPosition("B"))}. ${choice.note}.`);
        }
      };
      blendFrame.current = requestAnimationFrame(tick);
    }, waitMs);
  }
  const filtered = tracks.filter(t => t.name.toLowerCase().includes(search.toLowerCase()));
  const deckUI = (id: "A" | "B", d: Deck) => <section className={`deck panel deck-${id.toLowerCase()}`} key={id}>
    <div className="deck-top"><div><span className="eyebrow">CHANNEL {id === "A" ? "01" : "02"} / PLAYER {id}</span><h2>DECK <em>{id}</em></h2></div><span className={d.playing ? "status on" : "status"}>{d.playing ? "● ON AIR" : "○ STANDBY"}</span></div>
    <div className="deck-track"><select value={d.track?.id || ""} onChange={e => load(id, e.target.value)}><option value="">Select a track from library…</option>{tracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select><div className="loaded-name">{d.track?.name || "NO TRACK LOADED"}</div></div>
    <div className="turntable-area"><div className={`vinyl ${d.playing ? "spinning" : ""}`}><div className="groove g1"/><div className="groove g2"/><div className="groove g3"/><div className="label-disc"><b>MEMA</b><small>AI DJ · {id}</small><i/></div><div className="spindle"/></div><div className="platter-meta"><span>33⅓ RPM</span><b>{d.track ? `${(100 + d.pitch).toFixed(0)}%` : "READY"}</b><span>DIRECT DRIVE</span></div></div>
    <div className="wave-wrap"><div className="wave-head"><span>TRACK WAVEFORM</span><span>{fmt(d.position)} / {fmt(d.track?.duration || 0)}</span></div><div className="waveform" onClick={e => { if (!d.track?.duration) return; const r = e.currentTarget.getBoundingClientRect(); seek(id, Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d.track.duration); }}>{(d.track?.peaks.length ? d.track.peaks : Array.from({ length: 100 }, (_, i) => .15 + ((i * 37 + (id === "A" ? 11 : 29)) % 70) / 100)).map((v, i) => <i key={i} className={d.track && i / 100 < d.position / Math.max(1, d.track.duration) ? "passed" : ""} style={{ height: `${Math.max(8, v * 100)}%` }}/>) }<div className="playhead" style={{ left: `${d.track ? d.position / Math.max(1, d.track.duration) * 100 : 0}%` }}/></div><input aria-label={`Seek deck ${id}`} className="seek" type="range" min="0" max={d.track?.duration || 1} step=".05" value={Math.min(d.position, d.track?.duration || 0)} onChange={e => seek(id, +e.target.value)}/></div>
    <div className="transport"><button className="cue" onClick={() => { halt(id, false); update(id, { position: 0 }); }}>CUE</button><button className="play" onClick={() => toggle(id)}>{d.playing ? "Ⅱ PAUSE" : "▶ PLAY"}</button><button onClick={() => halt(id, true)}>■ STOP</button></div>
    <div className="deck-controls"><div className="control-title">3-BAND ISOLATOR <span>±12 dB</span></div><div className="eq-row">{(["low", "mid", "high"] as const).map(k => <label key={k}>{k.toUpperCase()}<input type="range" min="-12" max="12" value={d[k]} onChange={e => update(id, { [k]: +e.target.value })}/><small>{d[k] > 0 ? "+" : ""}{d[k]} dB</small></label>)}</div><div className="fader-row"><label>CHANNEL LEVEL<input type="range" min="0" max="1" step=".01" value={d.volume} onChange={e => update(id, { volume: +e.target.value })}/></label><label>PITCH / TEMPO <b>{d.pitch > 0 ? "+" : ""}{d.pitch.toFixed(1)}%</b><input type="range" min="-12" max="12" step=".1" value={d.pitch} onChange={e => update(id, { pitch: +e.target.value })}/></label></div></div>
  </section>;
  return <main className="app-shell"><header className="topbar"><div className="brand"><div className="brand-mark">M<span>•</span></div><div><strong>MEMA <em>AI DJ</em></strong><small>DESKTOP PERFORMANCE SYSTEM</small></div></div><div className="top-meta"><span><i/> LOCAL SESSION</span><span>{tracks.length.toString().padStart(2, "0")} TRACKS</span></div><label className="import-button">＋ IMPORT MUSIC<input type="file" accept="audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg" multiple onChange={e => void importFiles(e.target.files)}/></label></header>
    <div className="workspace"><div className="page-heading"><div><span className="eyebrow">TWO DECK DIGITAL DJ SYSTEM</span><h1>PERFORMANCE <em>DECKS</em></h1><p>Local playback · Independent transport · Real-time EQ · Automatic online lyric lookup</p></div><div className="session-pill"><i/> OFFLINE SESSION</div></div>
      <div className="decks-grid">{deckUI("A", a)}{deckUI("B", b)}</div>
      <section className="wordplay-lab panel"><div className="lab-heading"><div><span className="eyebrow">CREATIVE PERFORMANCE TOOLS</span><h2>WORDPLAY <em>LAB</em></h2><p>Find a vocal connection, test a repeated phrase, then audition the next track's entry.</p></div><span className="lab-status">{repeatActive ? "● PHRASE LOOPING" : wordplayPreview ? "● MATCH FOUND" : "○ WAITING FOR MATCH"}</span></div><div className="lab-grid"><div className="lab-card"><small>DECK A · VOCAL PHRASE</small><b>{a.track?.lyrics?.length ? (a.track.lyrics.find(line => line.time >= Math.max(0, getPosition("A") - .35))?.text || "No upcoming lyric line") : "Synchronized lyrics not found"}</b><label>REPEAT COUNT<select value={repeatCount} onChange={e => setRepeatCount(+e.target.value)}><option value="2">2 TIMES</option><option value="3">3 TIMES</option><option value="4">4 TIMES</option></select></label><button disabled={!a.track?.lyrics?.length || repeatActive} onClick={repeatCurrentVocal}>{repeatActive ? "REPEATING…" : "↻ REPEAT CURRENT PHRASE"}</button></div><div className="lab-card"><small>DECK B · MATCHING WORDPLAY</small><b>{wordplayPreview ? `Shared word: ${wordplayPreview.sharedWords.join(", ")}` : "No confident lyric match yet"}</b><span>{wordplayPreview ? `A: “${wordplayPreview.sourceText}”` : "MEMA searches upcoming lyric lines when both tracks have synchronized lyrics."}</span><span>{wordplayPreview ? `B: “${wordplayPreview.targetText}” · cue ${fmt(wordplayPreview.position)}` : "You can still use Smart Blend's phrase and energy analysis."}</span><button disabled={!wordplayPreview} onClick={auditionWordplayCue}>LOAD B WORDPLAY CUE</button></div></div><div className="lab-footnote">Phrase repetition uses timestamped lyric-line segments, not isolated individual words. Review the cue by ear before performing a live transition.</div></section>
      <section className="mixer panel"><div className="mixer-head"><div><span className="eyebrow">MASTER CONTROL</span><h2>THE <em>MIXER</em></h2></div><label className="master-control">MASTER OUTPUT <b>{Math.round(master * 100)}%</b><input type="range" min="0" max="1" step=".01" value={master} onChange={e => setMaster(+e.target.value)}/></label></div><div className="mixer-body"><div className="channel-meter"><span>CH A</span><div><i style={{ height: `${a.playing ? 68 : 8}%` }}/></div><small>{a.playing ? "SIGNAL" : "IDLE"}</small></div><div className="crossfader"><div className="cross-label"><span>DECK A</span><b>クロスフェーダー / CROSSFADER</b><span>DECK B</span></div><input type="range" min="0" max="100" value={cross} onChange={e => setCross(+e.target.value)}/><div className="cross-marks"><span>A</span><span>CENTER</span><span>B</span></div></div><div className="channel-meter"><span>CH B</span><div><i style={{ height: `${b.playing ? 68 : 8}%` }}/></div><small>{b.playing ? "SIGNAL" : "IDLE"}</small></div></div><div className="blend-strip"><div><b>{mode === "creative" ? "CREATIVE DJ ENGINE" : "SMART BLEND ENGINE"}</b><small>{mode === "creative" ? "Automatic synced-lyrics lookup · wordplay cue matching · energy-lift fallback · progressive bass swap" : "Offline BPM + energy profile · phrase-aligned B cue · waits for A’s next phrase · tempo-rate matching"}{smartCue ? ` · LAST B CUE ${fmt(smartCue.position)}` : ""}</small></div><label>MODE<select disabled={busy} value={mode} onChange={e => setMode(e.target.value as "smart" | "creative")}><option value="smart">SMART BLEND</option><option value="creative">CREATIVE DJ</option></select></label><label>TIME<select value={seconds} onChange={e => setSeconds(+e.target.value)}><option value="6">6 SEC</option><option value="12">12 SEC</option><option value="20">20 SEC</option><option value="30">30 SEC</option></select></label><button className="blend-button" disabled={busy} onClick={blend}>✦ {busy ? "TRANSITIONING…" : mode === "creative" ? "CREATIVE MIX" : "BLEND NOW"}</button><button className="stop-button" onClick={stopAll}>STOP BOTH</button></div></section>
      <section className="library panel"><div className="library-heading"><div><span className="eyebrow">LOCAL COLLECTION</span><h2>MUSIC <em>LIBRARY</em></h2></div><div className="library-tools"><span>{tracks.length} TRACKS</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search your music…"/></div></div>{!tracks.length ? <div className="empty-library"><div>♫</div><b>Your session is waiting for music.</b><span>Import MP3, WAV, FLAC, M4A, AAC or OGG files. Files stay on this computer.</span></div> : filtered.length ? <div className="track-list">{filtered.map((t, i) => <div className="track-row" key={t.id}><span className="track-index">{String(i + 1).padStart(2, "0")}</span><div className="track-art">♫</div><div className="track-info"><b>{t.name}</b><small>{t.file.name.split(".").pop()?.toUpperCase()} · {fmt(t.duration)} · {t.analysis?.bpm ? `${t.analysis.bpm.toFixed(1)} BPM · ${Math.round((t.analysis.confidence || 0) * 100)}% confidence` : "BPM n/a"} · {t.lyrics?.length ? "LYRICS FOUND" : t.lyricsStatus === "searching" ? "SEARCHING LYRICS…" : t.lyricsStatus === "error" ? "LYRICS SEARCH ERROR" : "LYRICS NOT FOUND"}</small></div><button onClick={() => load("A", t.id)}>LOAD A</button><button onClick={() => load("B", t.id)}>LOAD B</button>{!t.lyrics?.length && t.lyricsStatus !== "searching" && <button title="Search online for synchronized lyrics again" onClick={() => void lookupLyrics(t.id, t.file.name, t.duration)}>FIND LYRICS</button>}</div>)}</div> : <div className="empty-library">No matching tracks.</div>}</section>
      <footer><span>MEMA AI DJ · CREATIVE ENGINE MILESTONE</span><span>{notice}</span><span>LOCAL AUDIO · OPTIONAL FREE LYRICS SEARCH · NO API KEY</span></footer>
    </div></main>;
}
