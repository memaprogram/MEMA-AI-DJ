import { useEffect, useRef, useState } from "react";

type Track = { id: string; name: string; file: File; duration: number; buffer?: AudioBuffer; peaks: number[] };
type Deck = { track: Track | null; playing: boolean; position: number; volume: number; low: number; mid: number; high: number; pitch: number };
type Voice = { source: AudioBufferSourceNode; gain: GainNode; low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode; offset: number; startedAt: number };
const empty = (): Deck => ({ track: null, playing: false, position: 0, volume: .85, low: 0, mid: 0, high: 0, pitch: 0 });
const fmt = (v: number) => { const s = Math.max(0, Math.floor(Number.isFinite(v) ? v : 0)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

export default function App() {
  const [tracks, setTracks] = useState<Track[]>([]), [a, setA] = useState<Deck>(empty), [b, setB] = useState<Deck>(empty);
  const [cross, setCross] = useState(50), [master, setMaster] = useState(.85), [seconds, setSeconds] = useState(12), [notice, setNotice] = useState("Import local music to start your session."), [busy, setBusy] = useState(false), [search, setSearch] = useState("");
  const ctx = useRef<AudioContext | null>(null), masterNode = useRef<GainNode | null>(null), voices = useRef<Partial<Record<"A" | "B", Voice>>>({}), decks = useRef({ A: empty(), B: empty() }), crossRef = useRef(50), masterRef = useRef(.85), blendFrame = useRef<number | null>(null);
  useEffect(() => { decks.current = { A: a, B: b }; }, [a, b]);
  useEffect(() => { crossRef.current = cross; applyMix(); }, [cross]);
  useEffect(() => { masterRef.current = master; if (masterNode.current && ctx.current) masterNode.current.gain.setTargetAtTime(master, ctx.current.currentTime, .025); }, [master]);
  useEffect(() => { const timer = window.setInterval(() => { for (const id of ["A", "B"] as const) { const v = voices.current[id]; if (v) { const d = decks.current[id]; const pos = Math.min(d.track?.duration || 0, v.offset + (ctx.current!.currentTime - v.startedAt) * (1 + d.pitch / 100)); if (Math.abs(pos - d.position) > .08) (id === "A" ? setA : setB)(old => ({ ...old, position: pos })); } } }, 100); return () => window.clearInterval(timer); }, []);
  useEffect(() => () => { (Object.values(voices.current) as Voice[]).forEach(v => { try { v.source.stop(); } catch {} }); if (blendFrame.current !== null) cancelAnimationFrame(blendFrame.current); if (ctx.current) void ctx.current.close(); }, []);

  function audio() { if (!ctx.current) { ctx.current = new AudioContext(); masterNode.current = ctx.current.createGain(); masterNode.current.gain.value = masterRef.current; masterNode.current.connect(ctx.current.destination); } if (ctx.current.state === "suspended") void ctx.current.resume(); return ctx.current; }
  function applyMix() { const c = ctx.current; if (!c) return; const x = voices.current.A, y = voices.current.B, p = crossRef.current / 100; if (x) x.gain.gain.setTargetAtTime(Math.cos(p * Math.PI / 2) * decks.current.A.volume, c.currentTime, .025); if (y) y.gain.gain.setTargetAtTime(Math.sin(p * Math.PI / 2) * decks.current.B.volume, c.currentTime, .025); }
  function getPosition(id: "A" | "B") { const v = voices.current[id]; if (!v || !ctx.current) return decks.current[id].position; const d = decks.current[id]; return Math.min(d.track?.duration || 0, v.offset + (ctx.current.currentTime - v.startedAt) * (1 + d.pitch / 100)); }
  function halt(id: "A" | "B", keep = true) { const v = voices.current[id]; if (v) { const pos = keep ? getPosition(id) : 0; try { v.source.stop(); } catch {} delete voices.current[id]; (id === "A" ? setA : setB)(old => ({ ...old, playing: false, position: pos })); } else if (!keep) (id === "A" ? setA : setB)(old => ({ ...old, playing: false, position: 0 })); }
  function update(id: "A" | "B", patch: Partial<Deck>) { (id === "A" ? setA : setB)(old => ({ ...old, ...patch })); const v = voices.current[id], c = ctx.current; if (!v || !c) return; if (patch.low !== undefined) v.low.gain.setTargetAtTime(patch.low, c.currentTime, .025); if (patch.mid !== undefined) v.mid.gain.setTargetAtTime(patch.mid, c.currentTime, .025); if (patch.high !== undefined) v.high.gain.setTargetAtTime(patch.high, c.currentTime, .025); if (patch.pitch !== undefined) v.source.playbackRate.setTargetAtTime(1 + patch.pitch / 100, c.currentTime, .04); if (patch.volume !== undefined) applyMix(); }
  function start(id: "A" | "B", from?: number) { const d = decks.current[id], t = d.track; if (!t?.buffer) { setNotice(`Load a decoded audio track on Deck ${id} first.`); return; } halt(id, true); const c = audio(), source = c.createBufferSource(), gain = c.createGain(), low = c.createBiquadFilter(), mid = c.createBiquadFilter(), high = c.createBiquadFilter(); source.buffer = t.buffer; source.playbackRate.value = 1 + d.pitch / 100; low.type = "lowshelf"; low.frequency.value = 250; low.gain.value = d.low; mid.type = "peaking"; mid.frequency.value = 1000; mid.Q.value = .8; mid.gain.value = d.mid; high.type = "highshelf"; high.frequency.value = 4000; high.gain.value = d.high; source.connect(low); low.connect(mid); mid.connect(high); high.connect(gain); gain.connect(masterNode.current!); const p = crossRef.current / 100, side = id === "A" ? Math.cos(p * Math.PI / 2) : Math.sin(p * Math.PI / 2); gain.gain.value = side * d.volume; const offset = Math.max(0, Math.min(from ?? d.position, Math.max(0, t.duration - .03))); const voice: Voice = { source, gain, low, mid, high, offset, startedAt: c.currentTime }; voices.current[id] = voice; source.onended = () => { if (voices.current[id]?.source === source) { delete voices.current[id]; (id === "A" ? setA : setB)(old => ({ ...old, playing: false, position: 0 })); } }; source.start(0, offset); (id === "A" ? setA : setB)(old => ({ ...old, playing: true, position: offset })); setNotice(`Deck ${id} playing: ${t.name}`); }
  function toggle(id: "A" | "B") { if (voices.current[id]) halt(id, true); else start(id); }
  function seek(id: "A" | "B", pos: number) { const wasPlaying = !!voices.current[id]; if (wasPlaying) halt(id, false); update(id, { position: pos }); if (wasPlaying) start(id, pos); }
  function load(id: "A" | "B", trackId: string) { const t = tracks.find(x => x.id === trackId); if (!t) return; halt(id, false); (id === "A" ? setA : setB)({ ...empty(), track: t }); setNotice(`Loaded ${t.name} on Deck ${id}.`); }
  async function importFiles(files: FileList | null) { if (!files?.length) return; const accepted = Array.from(files).filter(f => f.type.startsWith("audio/") || /\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(f.name)); if (!accepted.length) { setNotice("No supported audio files were selected."); return; } const c = audio(); let ok = 0; for (const file of accepted) { try { const buffer = await c.decodeAudioData(await file.arrayBuffer()); const data = buffer.getChannelData(0), peaks: number[] = [], count = 100, step = Math.max(1, Math.floor(data.length / count)); for (let i = 0; i < count; i++) { let peak = 0; for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j += 4) peak = Math.max(peak, Math.abs(data[j])); peaks.push(peak); } setTracks(old => [...old, { id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ""), file, duration: buffer.duration, buffer, peaks }]); ok++; } catch { setNotice(`Could not decode ${file.name}. Try MP3 or WAV.`); } } setNotice(`${ok} track(s) decoded and added to this session's local library.`); }
  function stopAll() { halt("A", false); halt("B", false); setBusy(false); if (blendFrame.current !== null) cancelAnimationFrame(blendFrame.current); }
  function blend() {
    const deckA = decks.current.A;
    const deckB = decks.current.B;
    if (!deckA.track?.buffer || !deckB.track?.buffer) {
      setNotice("Load a supported track on both decks before blending.");
      return;
    }
    if (blendFrame.current !== null) cancelAnimationFrame(blendFrame.current);

    // Never stop/restart a deck that is already playing. Keep its exact live position.
    // If a deck is stopped, resume it from its saved playhead/cue position, not 00:00.
    if (!voices.current.A) start("A", deckA.position);
    if (!voices.current.B) start("B", deckB.position);

    const from = crossRef.current;
    const to = 100;
    const begun = performance.now();
    const duration = Math.max(1, seconds * 1000);
    setBusy(true);
    setNotice(`Transition running: Deck A continues from ${fmt(getPosition("A"))}; Deck B enters from its cue at ${fmt(getPosition("B"))}.`);

    const tick = () => {
      const progress = Math.min(1, (performance.now() - begun) / duration);
      setCross(from + (to - from) * progress);
      if (progress < 1) {
        blendFrame.current = requestAnimationFrame(tick);
      } else {
        blendFrame.current = null;
        setBusy(false);
        // Stop A at its current position; leave B playing continuously.
        halt("A", true);
        setNotice("Transition complete. Deck B is playing. For a non-intro entry, cue or seek Deck B to the desired section before blending. Automatic BPM/phrase detection is not yet implemented.");
      }
    };
    blendFrame.current = requestAnimationFrame(tick);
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
    <div className="workspace"><div className="page-heading"><div><span className="eyebrow">TWO DECK DIGITAL DJ SYSTEM</span><h1>PERFORMANCE <em>DECKS</em></h1><p>Local playback · Independent transport · Real-time EQ · Manual mixing</p></div><div className="session-pill"><i/> OFFLINE SESSION</div></div>
      <div className="decks-grid">{deckUI("A", a)}{deckUI("B", b)}</div>
      <section className="mixer panel"><div className="mixer-head"><div><span className="eyebrow">MASTER CONTROL</span><h2>THE <em>MIXER</em></h2></div><label className="master-control">MASTER OUTPUT <b>{Math.round(master * 100)}%</b><input type="range" min="0" max="1" step=".01" value={master} onChange={e => setMaster(+e.target.value)}/></label></div><div className="mixer-body"><div className="channel-meter"><span>CH A</span><div><i style={{ height: `${a.playing ? 68 : 8}%` }}/></div><small>{a.playing ? "SIGNAL" : "IDLE"}</small></div><div className="crossfader"><div className="cross-label"><span>DECK A</span><b>クロスフェーダー / CROSSFADER</b><span>DECK B</span></div><input type="range" min="0" max="100" value={cross} onChange={e => setCross(+e.target.value)}/><div className="cross-marks"><span>A</span><span>CENTER</span><span>B</span></div></div><div className="channel-meter"><span>CH B</span><div><i style={{ height: `${b.playing ? 68 : 8}%` }}/></div><small>{b.playing ? "SIGNAL" : "IDLE"}</small></div></div><div className="blend-strip"><div><b>QUICK TRANSITION</b><small>Cue-based crossfade. Decks keep their current playheads; automatic BPM / phrase detection is not active yet.</small></div><label>TIME<select value={seconds} onChange={e => setSeconds(+e.target.value)}><option value="6">6 SEC</option><option value="12">12 SEC</option><option value="20">20 SEC</option><option value="30">30 SEC</option></select></label><button className="blend-button" disabled={busy} onClick={blend}>✦ {busy ? "TRANSITIONING…" : "BLEND NOW"}</button><button className="stop-button" onClick={stopAll}>STOP BOTH</button></div></section>
      <section className="library panel"><div className="library-heading"><div><span className="eyebrow">LOCAL COLLECTION</span><h2>MUSIC <em>LIBRARY</em></h2></div><div className="library-tools"><span>{tracks.length} TRACKS</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search your music…"/></div></div>{!tracks.length ? <div className="empty-library"><div>♫</div><b>Your session is waiting for music.</b><span>Import MP3, WAV, FLAC, M4A, AAC or OGG files. Files stay on this computer.</span></div> : filtered.length ? <div className="track-list">{filtered.map((t, i) => <div className="track-row" key={t.id}><span className="track-index">{String(i + 1).padStart(2, "0")}</span><div className="track-art">♫</div><div className="track-info"><b>{t.name}</b><small>{t.file.name.split(".").pop()?.toUpperCase()} · {fmt(t.duration)}</small></div><button onClick={() => load("A", t.id)}>LOAD A</button><button onClick={() => load("B", t.id)}>LOAD B</button></div>)}</div> : <div className="empty-library">No matching tracks.</div>}</section>
      <footer><span>MEMA AI DJ · DESKTOP MILESTONE 2</span><span>{notice}</span><span>LOCAL AUDIO · NO ACCOUNT · NO API KEY</span></footer>
    </div></main>;
}
