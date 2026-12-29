/* Polyphonic note transcription in the browser.
   Uses Spotify's Basic Pitch model (Apache License 2.0, Copyright 2022 Spotify AB; github.com/spotify/basic-pitch-ts),
   repacked unmodified as pitch-model.json. The note-tracking step below is a compact rewrite of theirs. */
window.Transcribe = (() => {
  const SR = 22050, HOP = 256, FPS = SR / HOP, WIN = 2 * SR - HOP, PAD = 15, STEP = WIN - 30 * HOP; let ready = null;
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('The transcription library could not be loaded.')); document.head.append(s); });
  async function load() {
    if (!window.tf) await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@3.21.0/dist/tf.min.js');
    const j = await (await fetch('pitch-model.json')).json(), bin = atob(j.data), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return tf.loadGraphModel({ load: async () => ({ modelTopology: j.topology, signature: j.signature, weightSpecs: j.specs, weightData: buf.buffer, format: 'graph-model' }) });
  }
  async function run(x, onProgress = () => {}, { onset = .5, frame = .3, min = 38, max = 88 } = {}) {
    ready = ready || load().catch(e => { ready = null; throw e; }); const model = await ready;
    const padded = new Float32Array(x.length + PAD * HOP); padded.set(x, PAD * HOP);
    const F = [], O = [], want = Math.floor(x.length / HOP);
    for (let at = 0; F.length < want && at < padded.length; at += STEP) {
      const w = new Float32Array(WIN); w.set(padded.subarray(at, at + WIN));
      const [f, o] = tf.tidy(() => model.execute(tf.tensor3d(w, [1, WIN, 1]), ['Identity_1', 'Identity_2']).map(t => t.squeeze([0])));
      const fd = await f.data(), od = await o.data(), n = f.shape[0]; f.dispose(); o.dispose();
      for (let i = PAD; i < n - PAD; i++) { F.push(fd.slice(i * 88, i * 88 + 88)); O.push(od.slice(i * 88, i * 88 + 88)); }
      onProgress(Math.min(1, F.length / want)); await new Promise(r => setTimeout(r));
    }
    F.length = O.length = Math.min(want, F.length); return track(F, O, onset, frame, min - 21, max - 21);
  }
  // frame index -> seconds: windows overlap, and each contributes 142 frames for 142 hops of audio
  const time = i => i / FPS;
  function track(F, O, onT, frT, lo, hi) {
    const N = F.length, notes = []; if (N < 4) return notes; let om = 0, dm = 0; const D = F.map((r, i) => { const d = new Float32Array(88); for (let p = lo; p <= hi; p++) { om = Math.max(om, O[i][p]); if (i > 1) { d[p] = Math.max(0, Math.min(r[p] - F[i - 1][p], r[p] - F[i - 2][p])); dm = Math.max(dm, d[p]); } } return d; });
    const S = O.map((r, i) => r.map((v, p) => Math.max(v, dm ? D[i][p] * om / dm : 0))), left = F.map(r => Float32Array.from(r));
    const wipe = (i, p) => { left[i][p] = 0; if (p) left[i][p - 1] = 0; if (p < 87) left[i][p + 1] = 0; };
    for (let i = N - 2; i > 0; i--) for (let p = hi; p >= lo; p--) {
      const v = S[i][p]; if (v < onT || v <= S[i - 1][p] || v < S[i + 1][p]) continue;
      let e = i + 1, k = 0; while (e < N - 1 && k < 11) { k = left[e][p] < frT ? k + 1 : 0; e++; } e -= k; if (e - i <= 5) continue;
      let a = 0; for (let j = i; j < e; j++) { a += F[j][p]; wipe(j, p); } let on = 0; for (let j = Math.max(0, i - 2); j <= Math.min(N - 1, i + 2); j++) on = Math.max(on, O[j][p]); notes.push({ t: time(i), d: (e - i) / FPS, m: p + 21, a: a / (e - i), on });
    }
    return tidy(notes.sort((a, b) => a.t - b.t || a.m - b.m));
  }
  // a string that keeps ringing is not a new note, and a faint octave above a strong note is usually its overtone
  function tidy(n) {
    const near = a => n.filter(b => Math.abs(b.t - a.t) < .06), real = n.filter(a => a.on > .42 && a.a > .27 && a.on >= .72 * Math.max(...near(a).map(b => b.on)) && (a.on > .8 || !n.some(b => b !== a && b.m === a.m && b.t < a.t && b.t + b.d > a.t - .09)));
    return real.filter(a => !near(a).some(b => real.includes(b) && [12, 19, 24, 28].includes(a.m - b.m) && a.a < .5 && b.a > a.a * .95));
  }
  return { run, SR };
})();
