/* Sound in and out: metronome, backing tracks, recording from a mic or audio interface, file decoding. */
window.Sound = (() => {
  let ctx = null, input = null, clockId = 0; const E = Ear;
  const ac = async () => { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: { normal: 'balanced', large: .06, largest: .15 }[read('gp-buffer', 'normal')] || 'balanced' }); if (ctx.state !== 'running') await ctx.resume(); return ctx; };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }; // false when the browser's storage is full

  /* ---------- input ---------- */
  const why = e => e && e.name === 'NotFoundError' ? 'No microphone or audio interface was found. Plug it in and try again.'
    : e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') || !navigator.mediaDevices ? 'Live listening is not available here. If you just allowed the microphone, try once more. The Claude phone and tablet apps do not give pages a microphone, so open this page in Safari or Chrome, or score a recording instead.'
      : 'The input could not be opened' + (e && e.name === 'NotReadableError' ? '. Another program may be using it.' : '.');
  async function open() {
    await ac(); const id = read('gp-device', ''), raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    if (input && input.id === id && input.stream.active) return input; close(); let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { ...raw, deviceId: { exact: id } } : raw }); }
    catch (e) { if (id && e.name === 'OverconstrainedError') { write('gp-device', ''); return open(); } const x = new Error(why(e)); x.denied = true; throw x; }
    const track = stream.getAudioTracks()[0], src = ctx.createMediaStreamSource(stream), label = track.label || 'Default input', set = track.getSettings ? track.getSettings() : {};
    const me = { id, stream, label, src, sink: new Set(), level: 0, power: [0, 0], ring: [new Float32Array(16384), new Float32Array(16384)], processed: !!(set.echoCancellation || set.noiseSuppression || set.autoGainControl) };
    const block = (ch, frame) => { me.level = 0;
      ch.forEach((c, i) => { let s = 0, p = 0; for (let k = 0; k < c.length; k++) { s += c[k] * c[k]; const a = Math.abs(c[k]); if (a > p) p = a; } me.power[i] = me.power[i] * .97 + s / c.length * .03; me.level = Math.max(me.level, p); const r = me.ring[i]; r.copyWithin(0, c.length); r.set(c, r.length - c.length); });
      for (const f of me.sink) f(ch, frame); };
    if (await loadWorklet()) { me.node = new AudioWorkletNode(ctx, 'capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'discrete' }); me.node.port.onmessage = e => block([e.data[1], e.data[2]], e.data[0]); me.how = 'audio thread'; }
    else { // older browsers: a big buffer, and trust the block count because the reported time jitters
      me.node = ctx.createScriptProcessor(8192, 2, 1); let at = null; me.node.onaudioprocess = ev => { if (at == null) at = Math.round(ev.playbackTime * ctx.sampleRate); block([ev.inputBuffer.getChannelData(0).slice(), ev.inputBuffer.getChannelData(1).slice()], at); at += 8192; }; me.how = 'page thread'; }
    src.connect(me.node); me.node.connect(ctx.destination); input = me; return me;
  }
  let loaded = null;
  function loadWorklet() { return loaded = loaded || (async () => { if (!ctx.audioWorklet) return false; try { await ctx.audioWorklet.addModule('capture.worklet.js'); return true; } catch { } try { const t = await (await fetch('capture.worklet.js')).text(), u = URL.createObjectURL(new Blob([t], { type: 'text/javascript' })); await ctx.audioWorklet.addModule(u); return true; } catch { return false; } })(); }
  async function setBuffer(v) { write('gp-buffer', v); stop(); close(); if (ctx) { await ctx.close().catch(() => { }); ctx = null; loaded = null; noise = null; } }
  function close() { if (!input) return; input.stream.getTracks().forEach(t => t.stop()); input.src.disconnect(); input.node.disconnect(); if (input.node.port) input.node.port.onmessage = null; else input.node.onaudioprocess = null; input = null; }
  const latest = n => { const r = input.ring[input.power[1] > input.power[0] * 1.5 ? 1 : 0]; return r.subarray(r.length - n); }; // an interface puts the guitar on one side: use the louder one
  function record() { // every block is placed by its sample position, so nothing is stretched, shifted or padded
    const got = [], me = input, sr = ctx.sampleRate, f = (ch, frame) => got.push([frame, ch]); me.sink.add(f);
    return () => { me.sink.delete(f); if (!got.length) return { x: new Float32Array(0), sr, t0: ctx.currentTime, clipped: false, breaks: 0 }; const f0 = got[0][0], last = got[got.length - 1], n = last[0] - f0 + last[1][0].length, out = [0, 1].map(i => { const x = new Float32Array(n); for (const [at, ch] of got) x.set(ch[i], at - f0); return x; }), x = E.rmsOf(out[1]) > E.rmsOf(out[0]) * 1.25 ? out[1] : out[0]; return { x, sr, t0: f0 / sr, clipped: E.isClipped(x), breaks: E.breaksIn(x, sr) }; };
  }
  const devices = async () => { try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId); } catch { return []; } };
  const latency = () => input ? read('gp-lat2:' + input.label, null) : null, setLatency = v => write('gp-lat2:' + input.label, v);

  /* ---------- output ---------- */
  function click(t, accent, vol = 1) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 5500; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime((accent ? .9 : .4) * vol, t + .001); g.gain.exponentialRampToValueAtTime(.001, t + (accent ? .03 : .018)); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .04); live.push(o);
    if (accent) { const d = ctx.createOscillator(), h = ctx.createGain(); d.frequency.value = 4200; h.gain.setValueAtTime(0, t); h.gain.linearRampToValueAtTime(.45 * vol, t + .003); h.gain.exponentialRampToValueAtTime(.001, t + .13); d.connect(h).connect(ctx.destination); d.start(t); d.stop(t + .14); live.push(d); } } // beat one rings; both tones sit above the band the note detector uses
  function play(x, t) { const b = ctx.createBuffer(1, x.length, ctx.sampleRate), s = ctx.createBufferSource(); b.copyToChannel(x, 0); s.buffer = b; s.connect(ctx.destination); s.start(t); live.push(s); }
  let live = [], stopFns = [];
  const stop = () => { clearInterval(clockId); clockId = 0; live.forEach(o => { try { o.stop(); } catch { } }); live = []; stopFns.forEach(f => f()); stopFns = []; };
  /* calls at(step, time) a little ahead of each step; stepLen may change between steps */
  function clock(stepLen, at, start) { let k = 0, t = start; const go = () => { while (t < ctx.currentTime + .18) { if (at(k, t) === false) { clearInterval(clockId); clockId = 0; return; } t += stepLen(k); k++; } if (live.length > 400) live.splice(0, 200); }; clearInterval(clockId); clockId = setInterval(go, 30); go(); }
  async function metronome({ bpm, beats = 4, sub = 1, gap = 0, onBeat = () => {} }) { // bpm is a function, so tempo can move while it runs
    await ac(); stop(); let step = 0; clock(() => 60 / bpm() / sub(), (k, t) => { const s = sub(), beat = Math.floor(step / s), bar = Math.floor(beat / beats()), quiet = gap() && bar % (gap() * 2) >= gap(); if (!quiet) click(t, step % (beats() * s) === 0, step % s ? .35 : 1); if (step % s === 0) setTimeout(onBeat, (t - ctx.currentTime) * 1000, beat % beats(), bar); step++; }, ctx.currentTime + .1);
  }
  const tone = (t, midi, dur, type, vol, cut = 1800) => { const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = type; o.frequency.value = 440 * 2 ** ((midi - 69) / 12); f.type = 'lowpass'; f.frequency.value = cut; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.setValueAtTime(vol, t + Math.max(.02, dur - .08)); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(f).connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + .02); live.push(o); };
  function pluck(t, midi, dur, vol) { // guide note: a soft plucked tone that dies away before the next one
    const f = 440 * 2 ** ((midi - 69) / 12), g = ctx.createGain(), lp = ctx.createBiquadFilter(), end = t + Math.max(.12, dur); lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(6000, f * 8), t); lp.frequency.exponentialRampToValueAtTime(f * 2, end); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .004); g.gain.exponentialRampToValueAtTime(vol * .3, t + (end - t) * .8); g.gain.linearRampToValueAtTime(0, end); lp.connect(g).connect(ctx.destination);
    for (const [type, m, v] of [['triangle', 1, 1], ['sawtooth', 1, .25]]) { const o = ctx.createOscillator(), q = ctx.createGain(); o.type = type; o.frequency.value = f * m; q.gain.value = v; o.connect(q).connect(lp); o.start(t); o.stop(end + .02); live.push(o); }
  }
  let noise; const hiss = (t, len, vol, hp) => { if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate * .3, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter(); s.buffer = noise; f.type = 'highpass'; f.frequency.value = hp; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(f).connect(g).connect(ctx.destination); s.start(t); s.stop(t + len); live.push(s); };
  const kick = t => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + .12); g.gain.setValueAtTime(.7, t); g.gain.exponentialRampToValueAtTime(.001, t + .25); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .26); live.push(o); };
  async function backing(track, { bpm = track.bpm, rounds = 0, onBar = () => {}, onEnd = () => {} }) { // returns the time of bar 0
    await ac(); stop(); const b = 60 / bpm, t0 = ctx.currentTime + .15, start = t0 + 4 * b, off = track.swing ? 2 / 3 : .5;
    clock(() => b, (k, t) => {
      if (k < 4) { click(t, k === 0); return; } const q = (k - 4) % 4, bar = Math.floor((k - 4) / 4); if (rounds && bar >= rounds * track.bars.length) { setTimeout(onEnd, (t - ctx.currentTime) * 1000 + 700); return false; }
      const c = DATA.chord(track.bars[bar % track.bars.length]), next = DATA.chord(track.bars[(bar + 1) % track.bars.length]), low = 33 + ((c.root - 9 + 12) % 12), up = n => 52 + ((n - 4 + 12) % 12);
      if (q === 0) { setTimeout(onBar, Math.max(0, t - ctx.currentTime) * 1000, bar); c.tones.forEach(n => tone(t, up(n), b * (track.swing ? 1.6 : 3.8), 'triangle', .07)); }
      if (track.swing && q === 2) c.tones.forEach(n => tone(t + off * b, up(n), b * .5, 'triangle', .06));
      const walk = [low, low + c.tones.map(n => (n - c.root + 12) % 12)[1], low + 7, 33 + ((next.root - 9 + 12) % 12) + 1][q]; if (track.swing || q % 2 === 0) tone(t, track.swing ? walk : q ? low + 7 : low, b * .9 * (track.swing ? 1 : 1.9), 'triangle', .32, 500);
      if (q % 2 === 0) kick(t); else hiss(t, .16, .3, 1500); hiss(t, .05, .12, 7000); hiss(t + off * b, .04, .07, 7000);
    }, t0); return start;
  }

  /* ---------- files ---------- */
  async function decode(file, sr = 48000) {
    const O = window.OfflineAudioContext || window.webkitOfflineAudioContext, buf = await file.arrayBuffer(); let a;
    try { a = await new O(1, 1, sr).decodeAudioData(buf); } catch { throw new Error('That file could not be read as audio. Protected Apple Music downloads will not open; an MP3, WAV, M4A or a phone recording will.'); }
    const x = new Float32Array(a.length); for (let c = 0; c < a.numberOfChannels; c++) { const d = a.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / a.numberOfChannels; } return { x, sr: a.sampleRate };
  }
  /* mixes a click into a finished take, on the exact beat positions the scoring used */
  function withClicks({ x, sr, grid }) {
    const y = new Float32Array(x), top = E.peakOf(x) || 1; for (let k = grid.live ? -4 : 0; k <= Math.floor(grid.end + .01); k++) { const s = Math.round((grid.t0 + k * grid.beat) * sr), hi = grid.downs && k >= 0 ? grid.downs.some(d => Math.abs(k % grid.cycle - d) < .01) : ((k % 4) + 4) % 4 === 0, f = hi ? 2600 : 1300, n = Math.round((hi ? .14 : .03) * sr); if (s < 0) continue; for (let i = 0; i < n && s + i < y.length; i++) y[s + i] += top * (hi ? .55 : .35) * Math.sin(2 * Math.PI * f * i / sr) * Math.exp(-i / sr * (hi ? 32 : 140)); } return { x: y, sr };
  }
  function wav({ x, sr }) { const b = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))), g = .9 / (E.peakOf(x) || 1); s(0, 'RIFF'); b.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, x.length * 2, true); for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i] * g)) * 32767, true); return new Blob([b], { type: 'audio/wav' }); }

  return { ac, setBuffer, open, close, latest, record, devices, latency, setLatency, read, write, click, pluck, play, clock, stop, metronome, backing, decode, wav, withClicks, onStop: f => stopFns.push(f), get ctx() { return ctx; }, get input() { return input; } };
})();
