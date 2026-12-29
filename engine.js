/* Listening engine: pure functions, no DOM. Works in the page and in Node (for tests).
   Times are seconds, pitches are MIDI numbers (float), audio is mono Float32Array. */
(function (root) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const pct = (a, p) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[clamp(Math.round((b.length - 1) * p), 0, b.length - 1)]; };
  const median = a => pct(a, .5);
  const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) * (v - m)))); };
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const nameOf = m => NAMES[((Math.round(m) % 12) + 12) % 12];
  const hzToMidi = f => 69 + 12 * Math.log2(f / 440);

  /* ---------- FFT ---------- */
  function makeFFT(n, plain) {
    const rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    const win = new Float64Array(n); for (let i = 0; i < n; i++) win[i] = plain ? 1 : .5 - .5 * Math.cos(2 * Math.PI * i / n);
    const re = new Float64Array(n), im = new Float64Array(n), mag = new Float64Array(n / 2);
    return (x, at) => {
      for (let i = 0; i < n; i++) { const j = at + i; re[rev[i]] = j >= 0 && j < x.length ? x[j] * win[i] : 0; im[i] = 0; }
      for (let len = 2; len <= n; len <<= 1) {
        const h = len >> 1, st = n / len;
        for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
          const c = cos[k * st], s = sin[k * st], a = i + k, b = a + h;
          const tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
      for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]) * 2 / n;
      return mag;
    };
  }
  const peakOf = x => { let p = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; } return p; };
  const rmsOf = (x, a = 0, b = x.length) => { let s = 0; a = Math.max(0, a | 0); b = Math.min(x.length, b | 0); for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };

  /* ---------- note attacks ----------
     Only 80-3500 Hz counts, so the 5.5 kHz metronome click is not mistaken for a pick attack. */
  function fluxOf(x, sr, hop, n, from = 80, to = 3500) {
    const fft = makeFFT(n), lo = Math.max(1, Math.floor(from * n / sr)), hi = Math.min(n / 2 - 1, Math.floor(to * n / sr));
    const g = 1 / (peakOf(x) || 1), frames = Math.floor(x.length / hop), flux = new Float32Array(frames), level = new Float32Array(frames);
    const hist = [new Float32Array(hi + 1), new Float32Array(hi + 1)];
    for (let f = 0; f < frames; f++) {
      const m = fft(x, f * hop - n / 2), old = hist[f % 2]; let s = 0, e = 0;
      for (let k = lo; k <= hi; k++) { const v = Math.log1p(300 * m[k] * g), d = v - old[k]; if (d > 0) s += d; e += m[k] * m[k]; old[k] = v; }
      flux[f] = f < 2 ? 0 : s / (hi - lo + 1); level[f] = Math.sqrt(e) * g;
    }
    return { flux, level, fps: sr / hop };
  }
  function onsets(x, sr) {
    if (peakOf(x) < .002) return [];
    const hop = sr > 30000 ? 256 : 128, n = hop * 4, { flux, level, fps } = fluxOf(x, sr, hop, n), out = [];
    const top = pct(Array.from(flux), .98), W = Math.round(.12 * fps), P = Math.round(.028 * fps);
    for (let f = 2; f < flux.length - 2; f++) {
      const v = flux[f]; let isMax = true;
      for (let k = Math.max(0, f - P); k <= Math.min(flux.length - 1, f + P); k++) if (flux[k] > v || (flux[k] === v && k < f)) { isMax = false; break; }
      if (!isMax) continue;
      const near = Array.from(flux.subarray(Math.max(0, f - W), Math.min(flux.length, f + W)));
      let after = 0; for (let k = f; k < Math.min(level.length, f + 6); k++) after = Math.max(after, level[k]);
      if (v < median(near) * 1.6 + top * .16 || after < .012 || after < 1.05 * level[Math.max(0, f - 3)]) continue; // releases and muting make noise but no new energy
      const a = flux[f - 1], b = flux[f + 1], den = a - 2 * v + b, off = den ? clamp(.5 * (a - b) / den, -.5, .5) : 0;
      const t = (f + off - .4) / fps; // offset measured on plucks with known attack times
      if (out.length && t - out[out.length - 1].t < .05) { if (v > out[out.length - 1].v) out[out.length - 1] = { t, v, level: after }; continue; }
      out.push({ t, v, level: after });
    }
    const ref = pct(out.map(o => o.level), .7); return out.filter(o => o.level > ref * .07);
  }

  /* ---------- is the recording itself sound? ----------
     Dropped audio leaves either a run of exact zeros or a one-sample jump. Neither comes from a guitar. */
  function breaksIn(x, sr) {
    const marks = []; let run = 0; const add = i => { if (!marks.length || i - marks[marks.length - 1] > sr * .01) marks.push(i); };
    const live = i => { let p = 0; for (let k = Math.max(0, i - 400); k < Math.min(x.length, i + 400); k++) p = Math.max(p, Math.abs(x[k])); return p > .004; };
    for (let i = 0; i < x.length; i++) { if (x[i] === 0) run++; else { if (run >= 48 && run < sr * .3 && i > run + 400 && live(i - run - 200) && live(i + 200)) add(i - run); run = 0; } }
    const d = i => Math.abs(x[i + 1] - 2 * x[i] + x[i - 1]);
    for (let i = 60; i < x.length - 60; i++) { const v = d(i); if (v < .012) continue; let m = 0; for (let k = 4; k <= 48; k += 2) m = Math.max(m, d(i - k), d(i + k)); if (v > 7 * m) add(i); }
    return marks.length;
  }
  function isClipped(x) { let flat = 0, hits = 0; const p = peakOf(x); if (p < .5) return false; for (let i = 1; i < x.length; i++) { if (Math.abs(x[i]) > p * .995 && Math.abs(x[i] - x[i - 1]) < 1e-4) { if (++flat === 3) hits++; } else flat = 0; } return hits > 3 || p >= .999; }

  /* ---------- pitch (YIN) ---------- */
  function halve(x) { const y = new Float32Array(x.length >> 1); for (let i = 0; i < y.length; i++) y[i] = .5 * (x[2 * i] + x[2 * i + 1]); return y; }
  function lowRate(x, sr) { while (sr > 30000) { x = halve(x); sr /= 2; } return { x, sr }; }
  function yin(x, at, sr, W = Math.round(sr * .036), fmin = 70, fmax = 1400) {
    const tmax = Math.floor(sr / fmin), tmin = Math.max(2, Math.floor(sr / fmax));
    if (at < 0 || at + W + tmax + 1 >= x.length) return null;
    const d = new Float32Array(tmax + 2); let run = 0, best = -1; d[0] = 1;
    for (let t = 1; t <= tmax + 1; t++) {
      let s = 0; for (let i = 0; i < W; i++) { const q = x[at + i] - x[at + i + t]; s += q * q; }
      run += s; d[t] = run ? s * t / run : 1;
    }
    for (let t = tmin; t <= tmax; t++) if (d[t] < .14) { while (t < tmax && d[t + 1] < d[t]) t++; best = t; break; }
    if (best < 0) { let m = 1; for (let t = tmin; t <= tmax; t++) if (d[t] < m) { m = d[t]; best = t; } if (m > .3) return null; }
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a - 2 * b + c, tau = best + (den ? clamp(.5 * (a - c) / den, -.5, .5) : 0);
    return { midi: hzToMidi(sr / tau), clarity: 1 - b };
  }
  function pitchTrack(x0, sr0, hopSec = .01) {
    const { x, sr } = lowRate(x0, sr0), hop = Math.round(sr * hopSec), g = peakOf(x) * .02, out = [];
    const half = Math.round(sr * .025);
    for (let c = half; c + sr * .03 < x.length; c += hop) {
      const loud = rmsOf(x, c - half, c + half), p = loud > Math.max(g, .0008) ? yin(x, c - half, sr) : null;
      out.push({ t: c / sr, m: p && p.clarity > .75 ? p.midi : null, l: loud });
    }
    return out;
  }
  function pitchAt(low, sr, t, len) { // median pitch just after an attack
    const got = []; const end = Math.max(.05, Math.min(.16, len));
    for (let d = .022; d <= end; d += .012) { const p = yin(low, Math.round((t + d) * sr), sr, Math.round(sr * .028)); if (p && p.clarity > .72) got.push(p.midi); }
    return got.length ? median(got) : null;
  }

  /* When strings ring together (arpeggios), ask which nearby pitch gained the most energy at the attack. */
  function ringCheck(low, sr, t, want, len) {
    const n = 4096, span = Math.min(n, Math.round(sr * Math.max(.12, len)));
    const spec = at => { const y = new Float32Array(n); for (let i = 0; i < span; i++) { const j = at + i; y[i] = j >= 0 && j < low.length ? low[j] * (.5 - .5 * Math.cos(2 * Math.PI * i / span)) : 0; } return Float64Array.from(rawMag(y, n)); };
    const a = spec(Math.round((t + .012) * sr)), b = spec(Math.round((t - .02) * sr) - span); let best = -1, at = 0;
    for (let c = -3; c <= 3; c++) { let s = 0; for (let h = 1; h <= 3; h++) { const f = 440 * 2 ** ((want + c - 69) / 12) * h, k = Math.round(f * n / sr); let g = 0; for (let q = k - 1; q <= k + 1; q++) g = Math.max(g, a[q] - .9 * b[q]); s += Math.max(0, g) / h; } if (s > best) { best = s; at = c; } }
    return best > 0 ? want + at : null;
  }
  const flat = {}; function rawMag(y, n) { const f = flat[n] || (flat[n] = makeFFT(n, true)); return f(y, 0); }

  /* ---------- the metronome click, heard back in the recording ---------- */
  function clickLag(x, sr, times) {
    if (!times.length || sr < 16000) return null;
    const hop = Math.round(sr * .002), w = Math.round(sr * .006), env = [], t0 = Math.max(0, times[0] - .1), t1 = times[times.length - 1] + .45;
    const k = 2 * Math.cos(2 * Math.PI * 5500 / sr);
    for (let a = Math.round(t0 * sr); a < t1 * sr && a + w < x.length; a += hop) {
      let s1 = 0, s2 = 0; for (let i = 0; i < w; i++) { const s = x[a + i] + k * s1 - s2; s2 = s1; s1 = s; }
      env.push(Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / w);
    }
    const lags = []; const base = median(env) + 1e-7;
    for (const t of times) {
      let best = 0, at = -1; const i0 = Math.round((t - t0) / .002);
      for (let i = Math.max(0, i0 - 5); i < Math.min(env.length, i0 + 175); i++) if (env[i] > best) { best = env[i]; at = i; }
      if (best > base * 12 && best > 2e-5) { let i = at; while (i > 0 && env[i - 1] > best * .5) i--; lags.push(t0 + i * .002 + .003 - t); }
    }
    if (lags.length < Math.max(3, times.length - 1)) return null;
    const m = median(lags); return lags.filter(l => Math.abs(l - m) < .008).length >= lags.length - 1 ? m : null;
  }

  /* ---------- score a take against a pattern ----------
     pattern: {cycle: beats, hits: [beat offsets], notes?: [midi, or null where the pitch is not judged], soft?: [indexes of hammered or pulled notes, which are not counted as missed when unheard]}.
     Live: start = when slot 0 was due. Uploaded: start = null and the grid is fitted to the playing. */
  function scoreTake({ x, sr, bpm, pattern, cycles, start = null, latency = null, checkNotes = true, ring = false, tune = 0 }) {
    const { cycle, hits } = pattern, notes = checkNotes ? pattern.notes : null, on = onsets(x, sr).filter(o => start == null || o.t > start - .12);
    if (on.length < 4) return { ok: false, why: on.length ? 'Only ' + on.length + ' notes were heard. Check the input level and play the whole pattern.' : 'No notes were heard. Check the input and its level.' };
    const softs = new Set(pattern.soft || []), slotBeat = k => Math.floor(k / hits.length) * cycle + hits[k % hits.length];
    let beat = 60 / bpm, origin = start, total = cycles ? cycles * hits.length : 0, fitted = null;
    const grid = (b, o, n) => { let s = 0; const sig = .022; let j = 0; for (let k = 0; k < n; k++) { const t = o + slotBeat(k) * b; while (j < on.length - 1 && Math.abs(on[j + 1].t - t) <= Math.abs(on[j].t - t)) j++; const d = (on[j].t - t) / sig; s += Math.exp(-d * d / 2); } return s / n; };
    const minGap = Math.min(...hits.map((h, i) => (i + 1 < hits.length ? hits[i + 1] : cycle + hits[0]) - h).filter(v => v > 0));
    let center = 0, known = latency != null;
    if (start == null) {
      let best = -1;
      for (let i = 0; i < Math.min(3, on.length - 3); i++) for (let r = .8; r <= 1.2; r += .0025) {
        const b = beat * r, span = (on[on.length - 1].t - on[i].t) / b, n = Math.max(4, Math.min(24, Math.floor(span * hits.length / cycle)));
        for (let p = -.03; p <= .03; p += .01) { const o = on[i].t - hits[0] * b + p, s = grid(b, o, n) - Math.abs(r - 1) * .15 - i * .1; if (s > best) { best = s; fitted = { b, o }; } }
      }
      beat = fitted.b; origin = fitted.o;
      for (let pass = 0; pass < 4; pass++) { // follow slow tempo drift out to the end of the take
        const reach = [on.length * .4, on.length * .7, on.length, on.length][pass], pts = [];
        for (let k = 0; k < reach * 1.3; k++) { const t = origin + slotBeat(k) * beat; const o = on.reduce((a, c) => Math.abs(c.t - t) < Math.abs(a.t - t) ? c : a); if (Math.abs(o.t - t) < minGap * beat * .4) pts.push([slotBeat(k), o.t]); }
        if (pts.length > 3) { const mx = mean(pts.map(p => p[0])), my = mean(pts.map(p => p[1])); let a = 0, c = 0; for (const [u, v] of pts) { a += (u - mx) * (v - my); c += (u - mx) * (u - mx); } if (c) { beat = a / c; origin = my - beat * mx; } }
      }
      total = 0; while (origin + slotBeat(total) * beat < on[on.length - 1].t + minGap * beat * .4) total++;
      known = false;
    } else if (known) origin += latency;
    else { // unknown delay: find the shift that best explains the take, preferring small ones
      let best = -1, lag = 0; for (let l = -.04; l <= .26; l += .005) { const s = grid(beat, start + l, Math.min(total, 48)) - Math.abs(l - .04) * .25; if (s > best) { best = s; lag = l; } }
      origin += lag;
    }
    const lim = Math.min(.14, minGap * beat * .46), low = lowRate(x, sr), used = new Set(), slots = [];
    for (let k = 0; k < total; k++) {
      const t = origin + slotBeat(k) * beat; let bi = -1, bd = lim;
      for (let i = 0; i < on.length; i++) { const d = Math.abs(on[i].t - t); if (d < bd && !used.has(i)) { bd = d; bi = i; } }
      const s = { k, i: k % hits.length, dev: null, want: notes ? notes[k % notes.length] : null };
      if (bi >= 0) {
        used.add(bi); s.dev = (on[bi].t - t) * 1000; s.level = on[bi].level;
        if (notes && s.want != null) { const p = ring ? ringCheck(low.x, low.sr, on[bi].t, s.want, minGap * beat * .85) : pitchAt(low.x, low.sr, on[bi].t, minGap * beat * .9); s.got = p == null ? null : p - tune; if (s.got != null) { let d = s.got - s.want; const oct = Math.round(d / 12); if (Math.abs(oct) === 1 && Math.abs(d - 12 * oct) < .6) d -= 12 * oct; s.cents = d * 100; s.right = Math.abs(d) < .6; } }
      }
      slots.push(s);
    }
    if (start == null && notes) { // the first plucks may be a warm-up sound or missed, so let the pitches settle where the pattern starts
      const n = notes.length, agree = sh => slots.filter(s => s.got != null && Math.abs(s.got - notes[(((s.k + sh) % n) + n) % n]) < .6).length, base = agree(0); let bs = 0, bv = base + Math.max(2, total * .1);
      for (const sh of [-1, 1, -2, 2, -3, 3]) if (agree(sh) > bv) { bv = agree(sh); bs = sh; }
      if (bs) for (const s of slots) { s.i = (((s.k + bs) % n) + n) % n; s.want = notes[s.i]; if (s.want == null) { s.right = s.cents = undefined; } else if (s.got != null) { s.cents = (s.got - s.want) * 100; s.right = Math.abs(s.cents) < 60; } }
    }
    const hit = slots.filter(s => s.dev != null); if (hit.length < 4) return { ok: false, why: 'The playing did not line up with this pattern. Try a slower tempo, or check that the tempo setting matches your recording.' };
    if (!known) center = median(hit.map(s => s.dev)); hit.forEach(s => s.dev -= center);
    slots.forEach(s => s.at = origin + center / 1000 + slotBeat(s.k) * beat); const devs = hit.map(s => s.dev), extras = on.filter((o, i) => !used.has(i) && o.t > origin - .05 && o.t < origin + slotBeat(total - 1) * beat + .05).length;
    const rms = Math.sqrt(mean(devs.map(d => d * d))), judged = hit.filter(s => s.right != null), noteAcc = judged.length >= hit.length * .4 ? judged.filter(s => s.right).length / judged.length : null;
    const quiet = slots.filter(s => s.dev == null && softs.has(s.i)); quiet.forEach(s => s.soft = true); const hitRate = hit.length / Math.max(1, total - quiet.length), timing = clamp(1 - (rms - 10) / 55, 0, 1), clean = clamp(1 - extras / total * .8, .5, 1);
    const per = hits.map((_, i) => { const a = slots.filter(s => s.i === i && !s.soft), h = a.filter(s => s.dev != null), j = h.filter(s => s.right != null); return { mean: mean(h.map(s => s.dev)), abs: mean(h.map(s => Math.abs(s.dev))), miss: a.length - h.length, wrong: j.filter(s => !s.right).length, n: a.length }; });
    const cents = judged.filter(s => s.right).map(s => s.cents);
    return {
      ok: true, score: Math.round(100 * hitRate * clean * (noteAcc == null ? timing : .6 * timing + .4 * noteAcc)),
      hitRate, extras, sd: sd(devs), rms, mean: known ? mean(devs) : null, tight: devs.filter(d => Math.abs(d) <= 25).length / devs.length,
      noteAcc, cents: cents.length ? mean(cents.map(Math.abs)) : null, centsBias: cents.length ? mean(cents) : null, per, slots, total,
      grid: { t0: origin + center / 1000, beat, end: slotBeat(total - 1), live: start != null }, // where the beat sits inside this recording, for replay
      bpm: 60 / beat, asked: bpm, latency: known ? latency : null, lagSeen: start != null && !known ? origin - start + center / 1000 : null,
      dyn: sd(hit.map(s => 20 * Math.log10(s.level + 1e-4)))
    };
  }

  /* ---------- bends and vibrato ---------- */
  function vibratoOf(pts) { // pts: [{t,m}] on a steady note
    if (pts.length < 35) return null; const k = 12, f = pts.map((p, i) => { const a = Math.max(0, i - k), b = Math.min(pts.length, i + k + 1); return p.m - mean(pts.slice(a, b).map(q => q.m)); });
    const amp = (pct(f, .93) - pct(f, .07)) * 100; const cross = []; let side = 0;
    f.forEach((v, i) => { const s = v > amp / 600 ? 1 : v < -amp / 600 ? -1 : side; if (side && s !== side) cross.push(pts[i].t); side = s; });
    if (amp < 12 || cross.length < 4) return { rate: 0, width: amp, even: 0 };
    const gaps = cross.slice(1).map((t, i) => t - cross[i]); return { rate: 1 / (2 * median(gaps)), width: amp, even: clamp(1 - sd(gaps) / mean(gaps), 0, 1) };
  }
  function segments(track, minLen = .15) {
    const out = []; let cur = [], gap = 0;
    for (const p of track) {
      const last = cur[cur.length - 1];
      if (p.m != null && (!last || Math.abs(p.m - last.m) < 1.3)) { cur.push(p); gap = 0; }
      else if (++gap > 6) { if (cur.length && cur[cur.length - 1].t - cur[0].t >= minLen) out.push(cur); cur = p.m != null ? [p] : []; gap = 0; }
    }
    if (cur.length && cur[cur.length - 1].t - cur[0].t >= minLen) out.push(cur); return out;
  }
  function scoreBends(track, target, from) {
    const tries = [];
    const parts = segments(track, .25).flatMap(s => { // the target note running straight into the lower one is two notes, not one
      const cuts = [0]; for (let i = 1; i < s.length; i++) if (s[i].m < from + .35 && i - cuts[cuts.length - 1] > 6 && s.slice(i - 6, i).some(p => p.m > target - .35)) cuts.push(i);
      return cuts.map((c, k) => s.slice(c, cuts[k + 1])).filter(q => q.length > 20);
    });
    for (const s of parts) {
      const head = median(s.slice(0, 5).map(p => p.m)), top = pct(s.map(p => p.m), .95);
      if (head > target - .6 || head < from - 1 || top < target - 1.1 || top < from + .4) continue; // a fretted reference note, or not this bend
      const hi = s.filter(p => p.m > top - .55 && p.m > from + .6), settle = median(hi.map(p => p.m)), i0 = s.findIndex(p => p.m > from + .3), i1 = s.findIndex(p => p.m > settle - .2);
      tries.push({ cents: (settle - target) * 100, hold: hi.length * .01, rise: i0 >= 0 && i1 > i0 ? s[i1].t - s[i0].t : null, vib: vibratoOf(hi), t: s[0].t });
    }
    if (!tries.length) return { ok: false, why: 'No bend up to the target was heard. Pick the lower note, then bend and hold it.' };
    const abs = tries.map(t => Math.abs(t.cents)); return { ok: true, tries, cents: mean(abs), bias: mean(tries.map(t => t.cents)), spread: sd(tries.map(t => t.cents)), hold: mean(tries.map(t => t.hold)), score: Math.round(mean(abs.map(c => clamp(106 - c * 1.7, 0, 100)))) };
  }
  function scoreVibrato(track) {
    const v = segments(track, .6).map(s => ({ ...vibratoOf(s.slice(12)), len: s.length * .01 })).filter(v => v.rate > 0);
    if (!v.length) return { ok: false, why: 'No steady vibrato was heard. Hold one note for at least two seconds.' };
    const even = mean(v.map(a => a.even)), rate = mean(v.map(a => a.rate)), width = mean(v.map(a => a.width));
    return { ok: true, tries: v, rate, width, even, score: Math.round(100 * clamp(.25 + .75 * even, 0, 1) * clamp(width / 35, .3, 1) * (rate > 7.5 || rate < 2.5 ? .75 : 1)) };
  }

  /* ---------- a plucked string for demos ----------
     Karplus-Strong: a burst of noise circles a delay line whose length follows the pitch, so bends and vibrato move like a real string.
     pitch(s) gives the midi note s seconds into the phrase, or null for silence; plucks are the times the pick strikes. */
  function pluckString(sr, secs, plucks, pitch) {
    const n = Math.ceil(secs * sr), out = new Float32Array(n), line = new Float32Array(4096), M = 4095; let w = 0, next = 0, burst = 0, lp = 0, body = 0, gain = 0, seed = 7;
    for (let i = 0; i < n; i++) {
      const s = i / sr, m = pitch(s), D = m == null ? sr / 200 : sr / (440 * 2 ** ((m - 69) / 12)) - .5; // the averaging below adds half a sample
      if (next < plucks.length && s >= plucks[next]) { next++; line.fill(0); burst = Math.round(D); lp = 0; }
      const r = w - D, k = Math.floor(r), f = r - k, a = line[k & M] * (1 - f) + line[(k + 1) & M] * f, b = line[(k - 1) & M] * (1 - f) + line[k & M] * f; let v = .9998 * .5 * (a + b);
      if (burst > 0) { burst--; seed = (seed * 16807) % 2147483647; lp += .45 * (seed / 1073741823.5 - 1 - lp); v += lp; }
      line[w & M] = v; w++; gain += ((m == null ? 0 : 1) - gain) * .004; body += .35 * (Math.tanh(2.2 * v) - body); out[i] = body * gain;
    }
    const p = peakOf(out) || 1; for (let i = 0; i < n; i++) out[i] *= .5 / p; return out;
  }

  /* ---------- any playing at all ---------- */
  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function keyOf(ch) {
    const corr = (p, r) => { const a = ch.map((_, i) => ch[(i + r) % 12]), ma = mean(a), mp = mean(p); let n = 0, u = 0, v = 0; for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (p[i] - mp); u += (a[i] - ma) ** 2; v += (p[i] - mp) ** 2; } return n / (Math.sqrt(u * v) || 1); };
    let b = { c: -2 }; for (let r = 0; r < 12; r++) { const M = corr(MAJ, r), m = corr(MIN, r); if (M > b.c) b = { c: M, root: r, minor: false }; if (m > b.c) b = { c: m, root: r, minor: true }; }
    return { name: NAMES[b.root] + (b.minor ? ' minor' : ' major'), ...b };
  }
  function tempoOf(flux, fps) {
    const m = mean(Array.from(flux)), f = Array.from(flux, v => v - m); let best = 0, bpm = 100;
    const ac = l => { const i = Math.floor(l), w = l - i; let s = 0; for (let k = 0; k + i + 1 < f.length; k++) s += f[k] * (f[k + i] * (1 - w) + f[k + i + 1] * w); return s / (f.length - i); };
    for (let b = 50; b <= 200; b += .5) { const l = 60 / b * fps, v = (ac(l) + .5 * ac(2 * l) + .25 * ac(4 * l)) * Math.exp(-.5 * (Math.log2(b / 105) / .75) ** 2); if (v > best) { best = v; bpm = b; } }
    return bpm;
  }
  function freeTake(x, sr) {
    const on = onsets(x, sr); if (on.length < 6) return { ok: false, why: 'Only ' + on.length + ' notes were heard. Play for at least ten seconds, louder or closer.' };
    const low = lowRate(x, sr), ch = Array(12).fill(0), ms = [], cents = [];
    on.forEach((o, i) => { const len = (on[i + 1] ? on[i + 1].t : o.t + .3) - o.t, p = pitchAt(low.x, low.sr, o.t, len * .9); if (p != null) { const r = Math.round(p); ch[((r % 12) + 12) % 12] += Math.min(1, len); ms.push(r); cents.push((p - r) * 100); } });
    const { flux, fps } = fluxOf(low.x, low.sr, 256, 1024), bpm = tempoOf(flux, fps), b = 60 / bpm; let best = null;
    for (const div of [2, 3, 4]) { const st = b / div; for (let p = 0; p < st; p += st / 16) { const d = on.map(o => { const q = (o.t - p) / st; return (q - Math.round(q)) * st; }), r = Math.sqrt(mean(d.map(v => v * v))) * Math.pow(div, .85); if (!best || r < best.r) best = { r, div, d }; } }
    const lv = on.map(o => 20 * Math.log10(o.level + 1e-4)), offs = median(cents);
    return { ok: true, notes: on.length, secs: x.length / sr, bpm: Math.round(bpm), feel: { 2: 'eighths', 3: 'triplets', 4: 'sixteenths' }[best.div], sd: sd(best.d) * 1000, key: ms.length > 5 ? keyOf(ch).name : null, used: ch, low: ms.length ? Math.min(...ms) : null, high: ms.length ? Math.max(...ms) : null, tune: offs, intonation: mean(cents.map(c => Math.abs(c - offs))), dyn: pct(lv, .9) - pct(lv, .1), pitched: ms.length / on.length };
  }

  /* ---------- songs: beats, key, chords (22050 Hz mono in) ---------- */
  async function analyzeSong(x, sr, tick = async () => {}) {
    const { flux, fps } = fluxOf(x, sr, 256, 1024); await tick(.25);
    const bpm0 = tempoOf(flux.length > fps * 90 ? flux.slice(Math.floor(fps * 20), Math.floor(fps * 90)) : flux, fps), per = 60 / bpm0 * fps, nrm = sd(Array.from(flux)) || 1;
    const sm = new Float32Array(flux.length); for (let i = 1; i < sm.length - 1; i++) sm[i] = (flux[i - 1] + 2 * flux[i] + flux[i + 1]) / 4 / nrm;
    const cum = new Float32Array(sm.length), back = new Int32Array(sm.length).fill(-1);
    for (let i = 0; i < sm.length; i++) { let b = 0, at = -1; for (let l = Math.round(per / 2); l <= Math.round(per * 2); l++) { const j = i - l; if (j < 0) break; const v = cum[j] - 100 * Math.log(l / per) ** 2; if (at < 0 || v > b) { b = v; at = j; } } if (at >= 0 && b > 0) { cum[i] = sm[i] + b; back[i] = at; } else cum[i] = sm[i]; }
    let e = cum.length - 1; for (let i = cum.length - 1; i > Math.max(0, cum.length - per * 1.5); i--) if (cum[i] > cum[e]) e = i;
    const beats = []; for (let i = e; i >= 0; i = back[i]) beats.unshift(i / fps);
    const step = median(beats.slice(1).map((b, i) => b - beats[i])) || 60 / bpm0;
    const bass = fluxOf(x, sr, 256, 1024, 40, 190).flux, thump = off => mean(beats.map(b => { let m = 0; const c = Math.round((b + off) * fps); for (let i = Math.max(0, c - 4); i <= Math.min(bass.length - 1, c + 4); i++) m = Math.max(m, bass[i]); return m; }));
    if (thump(step / 2) > thump(0) * 1.3) for (let i = 0; i < beats.length; i++) beats[i] += step / 2; // low notes and kick drum mark the beat, not the "and"
    while (beats[0] > step * .75) beats.unshift(beats[0] - step); await tick(.4);
    const n = 8192, hop = 2048, fft = makeFFT(n), F = Math.floor(x.length / hop), spec = [], bins = []; let sx = 0, sy = 0;
    for (let k = Math.ceil(60 * n / sr); k < 2100 * n / sr; k++) bins.push(k);
    for (let f = 0; f < F; f++) {
      const m = fft(x, f * hop - n / 2), pk = []; for (const k of bins) if (m[k] > m[k - 1] && m[k] >= m[k + 1]) { const a = Math.log(m[k - 1] + 1e-9), b = Math.log(m[k] + 1e-9), c = Math.log(m[k + 1] + 1e-9), q = k + .5 * (a - c) / (a - 2 * b + c || 1); pk.push([hzToMidi(q * sr / n), m[k]]); }
      pk.sort((a, b) => b[1] - a[1]); const keep = pk.slice(0, 30); spec.push(keep);
      for (const [p, v] of keep.slice(0, 8)) if (p > 45) { const th = 2 * Math.PI * (p - Math.round(p)); sx += v * Math.cos(th); sy += v * Math.sin(th); }
      if (f % 60 === 0) await tick(.4 + .5 * f / F);
    }
    const tune = Math.atan2(sy, sx) / (2 * Math.PI), total = Array(12).fill(0), ch = beats.map(() => ({ c: Array(12).fill(0), b: Array(12).fill(0) }));
    let bi = 0; for (let f = 0; f < F; f++) { const t = f * hop / sr; while (bi < beats.length - 1 && beats[bi + 1] <= t) bi++; for (const [p, v] of spec[f]) { const q = p - tune, r = Math.round(q), w = Math.sqrt(v) * Math.max(0, 1 - 2.2 * Math.abs(q - r)), i = ((r % 12) + 12) % 12; ch[bi].c[i] += w * (r > 76 ? .5 : 1); if (r < 53) ch[bi].b[i] += w; total[i] += w; } }
    const norm = a => { const m = Math.max(...a) || 1; return a.map(v => v / m); }, labels = [], T = [];
    for (let r = 0; r < 12; r++) for (const [q, iv] of [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]]]) { labels.push(NAMES[r] + q); const t = Array(12).fill(-.22); iv.forEach((i, j) => t[(r + i) % 12] = j === 3 ? .55 : 1); T.push({ t, r, q }); }
    const key = keyOf(total), scale = (key.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(v => (v + key.root) % 12);
    const em = ch.map(({ c, b }) => { const C = norm(c), B = norm(b); return T.map(({ t, r, q }) => { let s = 0, w = 0; for (let i = 0; i < 12; i++) { s += t[i] * C[i]; w += t[i] > 0 ? t[i] : 0; } return s / w + .28 * B[r] + (scale.includes(r) ? .04 : 0) - (q === '7' ? .035 : 0); }); });
    const L = T.length, stay = .22; let V = em[0].slice(); const bp = []; for (let i = 1; i < em.length; i++) { const top = V.indexOf(Math.max(...V)), row = [], nv = []; for (let k = 0; k < L; k++) { const s = V[k] + stay > V[top]; row.push(s ? k : top); nv.push((s ? V[k] + stay : V[top]) + em[i][k]); } bp.push(row); V = nv; }
    const path = Array(em.length); path[em.length - 1] = V.indexOf(Math.max(...V)); for (let i = em.length - 1; i > 0; i--) path[i - 1] = bp[i - 1][path[i]];
    const quiet = ch.map(c => c.c.reduce((a, b) => a + b, 0)), qm = median(quiet), chords = path.map((p, i) => quiet[i] < qm * .08 ? 'N' : labels[p]);
    let best = -1, bar = 0; for (let o = 0; o < 4; o++) { let s = 0; for (let i = o; i < chords.length; i += 4) { if (i && chords[i] !== chords[i - 1]) s += 1; s += .15 * Math.max(...norm(ch[i].b)) * (ch[i].b.reduce((a, b) => a + b, 0) / (qm + 1e-9)); } if (s > best) { best = s; bar = o; } }
    await tick(1); return { bpm: Math.round(600 / step) / 10, beats: beats.map(b => Math.round(b * 1000) / 1000), chords, bar, key: key.name, tune: Math.round(tune * 100) };
  }

  /* ---------- notes to tab ---------- */
  const TUNINGS = { 'Standard': [40, 45, 50, 55, 59, 64], 'Half-step down': [39, 44, 49, 54, 58, 63], 'Drop D': [38, 45, 50, 55, 59, 64], 'Open E': [40, 47, 52, 56, 59, 64], 'Open D': [38, 45, 50, 54, 57, 62], 'Open G': [38, 43, 50, 55, 59, 62], 'Whole step down': [38, 43, 48, 53, 57, 62] };
  function toTab(notes, tuning = TUNINGS.Standard, maxFret = 20) {
    const ev = []; for (const n of [...notes].sort((a, b) => a.t - b.t || a.m - b.m)) { const l = ev[ev.length - 1]; if (l && n.t - l.t < .045) { if (!l.n.some(q => q.m === n.m)) l.n.push(n); } else ev.push({ t: n.t, n: [n] }); }
    const options = list => { const res = [], ns = [...list].sort((a, b) => a.m - b.m); const go = (i, s0, acc) => { if (res.length > 240) return; if (i === ns.length) { const fr = acc.map(a => a.f).filter(f => f > 0), lo = fr.length ? Math.min(...fr) : null, hi = fr.length ? Math.max(...fr) : null; if (fr.length && hi - lo > 4) return; res.push({ set: acc, pos: lo, cost: (fr.length ? (hi - lo) * .5 : 0) + (lo > 12 ? (lo - 12) * .25 : 0) }); return; } for (let s = s0; s < 6; s++) { const f = ns[i].m - tuning[s]; if (f >= 0 && f <= maxFret) go(i + 1, s + 1, [...acc, { s, f, n: ns[i] }]); } }; go(0, 0, []); return res; };
    let prev = null; const layers = [];
    for (const e of ev) { let l = [...e.n], o = options(l); while (!o.length && l.length > 1) { l.sort((a, b) => b.a - a.a); l.pop(); o = options(l); } if (!o.length) continue; o.forEach(c => { let b = 0, from = -1, bv = Infinity; if (prev) prev.o.forEach((p, i) => { const mv = c.pos == null || p.hand == null ? .3 : Math.abs(c.pos - p.hand), v = p.tot + (mv <= 3 ? mv * .3 : mv * 1.1); if (v < bv) { bv = v; from = i; } }); b = prev ? bv : (c.pos || 0) * .05; c.tot = b + c.cost; c.from = from; c.hand = c.pos ?? (prev ? prev.o[from].hand : null); }); prev = { t: e.t, o }; layers.push(prev); }
    if (!layers.length) return []; let i = layers[layers.length - 1].o.reduce((b, c, k, a) => c.tot < a[b].tot ? k : b, 0); const out = []; for (let k = layers.length - 1; k >= 0; k--) { const c = layers[k].o[i]; out.unshift({ t: layers[k].t, set: c.set.map(({ s, f }) => [s, f]) }); i = c.from; } return out;
  }

  /* ---------- timing while you play ----------
     Hears each attack a moment after it happens and places it on the same grid scoreTake uses. Times are seconds on the audio clock. */
  function liveTracker({ sr, secs, beat, pattern, start, total, latency }) {
    const N = Math.ceil(secs * sr), buf = [new Float32Array(N), new Float32Array(N)], pow = [0, 0], used = new Set(), { cycle, hits } = pattern; let f0 = null, n = 0, last = -1, top = 0, lat = latency;
    const gap = Math.min(...hits.map((h, i) => (i + 1 < hits.length ? hits[i + 1] : cycle + hits[0]) - h).filter(v => v > 0)), lim = Math.min(.14, gap * beat * .46);
    const pick = () => buf[pow[1] > pow[0] * 1.56 ? 1 : 0];
    return {
      push(ch, frame) { if (f0 == null) f0 = frame; const at = frame - f0; if (at < 0 || at + ch[0].length > N) return; ch.forEach((c, i) => { buf[i].set(c, at); for (let k = 0; k < c.length; k += 4) pow[i] += c[k] * c[k]; }); n = at + ch[0].length; },
      heardClicks(times) { const l = f0 == null ? null : clickLag(pick().subarray(0, n), sr, times.map(t => t - f0 / sr)); if (l != null) lat = l; return l; },
      poll() {
        if (f0 == null) return []; const x = pick(), a = Math.max(0, n - Math.round(1.2 * sr)), t0 = (f0 + a) / sr, end = (f0 + n) / sr, out = [];
        for (const o of onsets(x.subarray(a, n), sr)) {
          const t = t0 + o.t; if (t > end - .07 || t < last + .05 || t < start + lat - .12) continue; last = t;
          const i = Math.max(0, Math.round((t - f0 / sr) * sr)), p = peakOf(x.subarray(i, Math.min(n, i + Math.round(.05 * sr)))); top = Math.max(top, p); if (p < top * .06) continue;
          const at = (t - lat - start) / beat, c = Math.floor(at / cycle); let k = -1, dev = lim;
          for (let q = Math.max(0, c - 1); q <= c + 1; q++) hits.forEach((h, j) => { const s = q * hits.length + j, e = (at - q * cycle - h) * beat; if (s < total && Math.abs(e) < Math.abs(dev) && !used.has(s)) { dev = e; k = s; } });
          if (k >= 0) { used.add(k); out.push({ k, dev: dev * 1000 }); }
        }
        return out;
      }
    };
  }
  /* which way a take leaned, and whether that moved: dev in ms, minus = early */
  function trendOf(slots) {
    const h = slots.filter(s => s.dev != null); if (h.length < 8) return null;
    const smooth = h.map((s, i) => ({ at: s.at, v: mean(h.slice(Math.max(0, i - 4), i + 5).map(q => q.dev)) })), mx = mean(h.map(s => s.at)), my = mean(h.map(s => s.dev)); let a = 0, b = 0;
    h.forEach(s => { a += (s.at - mx) * (s.dev - my); b += (s.at - mx) ** 2; }); let side = 0, turns = 0; smooth.forEach(({ v }) => { const n = v < -8 ? -1 : v > 8 ? 1 : 0; if (n && n !== side) { if (side) turns++; side = n; } });
    return { h, smooth, drift: b ? a / b * (h[h.length - 1].at - h[0].at) : 0, turns, early: h.filter(s => s.dev < -8).length / h.length, late: h.filter(s => s.dev > 8).length / h.length };
  }

  root.Ear = { pluckString, liveTracker, trendOf, breaksIn, isClipped, clamp, mean, median, pct, sd, NAMES, nameOf, hzToMidi, onsets, yin, lowRate, pitchTrack, clickLag, scoreTake, scoreBends, scoreVibrato, freeTake, analyzeSong, toTab, TUNINGS, peakOf, rmsOf, halve, fluxOf, tempoOf, keyOf };
  if (typeof module !== 'undefined') module.exports = root.Ear;
})(typeof window !== 'undefined' ? window : globalThis);
