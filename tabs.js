/* Imported tabs: reads Guitar Pro files, PDFs and pasted text on this device, and turns bars into scored drills.
   A score is { src, est, meta: [[beats, bpm, label]], tracks: [{ name, open, capo, bars: [string] }] }. A bar string is
   "0:3.7,4.8h|0.5:3.9": beat, then string.fret with marks. est means the rhythm was guessed from text spacing. */
window.Tabs = (() => {
  const OPEN = [40, 45, 50, 55, 59, 64], CDN = 'https://cdn.jsdelivr.net/npm/', r4 = v => Math.round(v * 10000) / 10000;
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, pcOf = n => { const m = /^([A-Ga-g])([#b]?)$/.exec(n); return m ? (PC[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12 : null; };
  const MAX = 180000; // one saved song must stay under the 256 KB document limit

  /* ---------- Guitar Pro 3 to 8, read by alphaTab ---------- */
  let lib = null;
  const loadLib = () => lib = lib || new Promise((ok, no) => {
    if (window.alphaTab) return ok(window.alphaTab); const s = document.createElement('script'); s.src = CDN + '@coderline/alphatab@1.8.4/dist/alphaTab.min.js'; s.integrity = 'sha384-gqEQct7a5Q9FIVJn5YA5grARLrkneus3C4hXWlDkgxq9Yrg+j59ohfs8hxVFYMkF'; s.crossOrigin = 'anonymous';
    s.onload = () => ok(window.alphaTab); s.onerror = () => { lib = null; s.remove(); no(new Error('The Guitar Pro reader could not be downloaded. Check your connection and try again.')); }; document.head.append(s);
  });
  function marksOf(n) { // h p: reached without picking. / \: reached by a slide. b bend, v vibrato, x muted, o harmonic
    const h = n.hammerPullOrigin, s = n.slideOrigin; let m = '';
    if (h) m += h.fret > n.fret ? 'p' : 'h'; else if (s) m += (s.fret > n.fret ? '\\' : '/') + (s.slideOutType === 2 ? 'l' : ''); // l: legato, not picked again
    if (n.isDead) m += 'x'; if (n.hasBend) m += 'b'; if (n.vibrato || n.beat.vibrato) m += 'v'; if (n.harmonicType) m += 'o'; return m;
  }
  // Swing is a mark on the bar, not in the note positions: [length of a pair, where its second note really falls], by alphaTab's TripletFeel
  const FEEL = { 1: [.5, 1 / 3], 2: [1, 2 / 3], 3: [.5, .375], 4: [1, .75], 5: [.5, .125], 6: [1, .25] };
  function swing(hits, feel) { // moves the second note of each even pair. Pairs with any other rhythm in them stay as written.
    const [len, to] = FEEL[feel] || []; if (!len) return hits; const pair = t => Math.floor(t / len + .001), off = t => t - pair(t) * len, near = (a, b) => Math.abs(a - b) < .01, odd = new Set(hits.filter(([t]) => !near(off(t), 0) && !near(off(t), len / 2)).map(([t]) => pair(t)));
    return hits.map(([t, ns]) => [near(off(t), len / 2) && !odd.has(pair(t)) ? r4(pair(t) * len + to) : t, ns]);
  }
  function fromScore(sc, src = 'gp') {
    const meta = []; let bpm = sc.tempo || 100;
    for (const m of sc.masterBars) { const a = m.tempoAutomations?.[0]; if (a?.value) bpm = a.value; meta.push([r4(m.calculateDuration() / 960), Math.round(bpm), String(m.section ? m.section.text || m.section.marker || "" : "").trim().slice(0, 24)]); }
    const tracks = [], skipped = []; let size = 0;
    for (const t of sc.tracks) {
      const st = t.staves[0], name = String(t.name || 'Track').slice(0, 40), tune = st?.stringTuning?.tunings || st?.tuning || [];
      if (!st || st.isPercussion || tune.length !== 6) { skipped.push(name); continue; }
      const open = [...tune].reverse(), capo = st.capo || 0; if (open[0] < 28) { skipped.push(name); continue; } let ring = 0, all = 0; // a six-string bass is an octave down
      const bars = st.bars.map((b, i) => {
        const at = new Map(); for (const v of b.voices) for (const e of v.beats) {
          if (e.graceType || e.isRest) continue; const list = e.notes.filter(n => !n.isTieDestination && n.string >= 1 && n.string <= 6); if (!list.length) continue;
          const k = r4(e.playbackStart / 960), old = at.get(k) || []; for (const n of list) { all++; if (n.isLetRing) ring++; if (!old.some(o => o[0] === n.string - 1)) old.push([n.string - 1, n.isDead ? 0 : Math.max(0, Math.round(n.fret)), marksOf(n)]); } at.set(k, old);
        } return pack(swing([...at].sort((a, b) => a[0] - b[0]), sc.masterBars[i]?.tripletFeel));
      });
      if (!all) { skipped.push(name); continue; } const len = bars.join('').length; if (size + len > MAX) { skipped.push(name); continue; } size += len; tracks.push({ name, open, capo, bars, ...(ring > all * .5 ? { ring: true } : {}) });
    }
    if (!tracks.length) throw new Error('No six-string guitar part was found in that file.');
    return { title: String(sc.title || '').trim().slice(0, 90), artist: String(sc.artist || '').trim().slice(0, 90), skipped, score: { src, est: false, meta, tracks } };
  }

  /* ---------- the compact form ---------- */
  const pack = hits => hits.map(([t, ns]) => t + ':' + ns.map(([s, f, m]) => s + '.' + f + (m || '')).join(',')).join('|');
  const unpack = b => !b ? [] : b.split('|').map(h => { const i = h.indexOf(':'); return [+h.slice(0, i), h.slice(i + 1).split(',').map(n => { const m = /^(\d)\.(\d+)(.*)$/.exec(n); return [+m[1], +m[2], m[3]]; })]; });

  /* ---------- text tab ---------- */
  const LINE = /^\s*(?:([A-Ga-g][#b]?)\s?)?\s*[|:\]]?(.*)$/, BODY = /^[\s\d|\-–—hpbrvxXtTsSmMo~=\/\\().*<>\[\]^:+]+$/;
  const isTab = l => { const m = LINE.exec(l); return !!m && BODY.test(m[2]) && (m[2].match(/[-–—]/g) || []).length >= 4; };
  const CHORD = /^[A-G][#b]?(?:maj|min|m|M|dim|aug|sus|add|\d|[+#b°ø])*(?:\/[A-G][#b]?)?$/;
  function tuningOf(text, names) {
    const near = (pc, ref) => { let d = ((pc - ref) % 12 + 12) % 12; if (d > 6) d -= 12; return ref + d; }; let m = /tun(?:ing|ed)?\s*(?:is|to|:|=|-)?\s*((?:[A-Ga-g][#b]?[\s\-,]*){6})(?![a-z])/i.exec(text);
    if (m) { const a = m[1].match(/[A-Ga-g][#b]?/g); if (a?.length === 6) return a.map((n, i) => near(pcOf(n[0].toUpperCase() + n.slice(1)), OPEN[i])); }
    const HALF = '(?:half|1\\/2)(?:[\\s-]+an?)?', WHOLE = '(?:whole|full|one|1)', says = w => new RegExp(`\\b${w}[\\s-]*steps?[\\s-]*(?:down|lower|flat)|\\b(?:down|lower)\\s+(?:by\\s+)?(?:(?:an?|one)\\s+)?${w}[\\s-]*steps?`, 'i').test(text);
    const std = /\b([B-E][#b]?)\s+standard\b/.exec(text), drop = /\b[Dd]rop(?:ped)?[\s-]*(?:([A-C][#b]?)(?![A-Za-z0-9#])|[Dd]\b)/.exec(text);
    let down = says('(?:one|1)(?:\\s+and\\s+a\\s+half|\\s+1\\/2)') ? 3 : says(HALF) || /\bE\s?(?:b|flat)\s+(?:standard\s+)?tuning\b|\btuning\s*[:=]?\s*E\s?(?:b|flat)\b/i.test(text) ? 1 : says(WHOLE) ? 2 : std ? OPEN[0] - near(pcOf(std[1]), OPEN[0]) : 0;
    if (drop?.[1]) down = OPEN[0] - 2 - near(pcOf(drop[1]), 36); if (down || drop) return OPEN.map((v, i) => v - down - (drop && !i ? 2 : 0));
    if (names.every(n => n)) { const o = names.map((n, i) => near(pcOf(n), OPEN[i])); if (o.every((v, i) => Math.abs(v - OPEN[i]) <= 4)) return o; } return [...OPEN];
  }
  function fromText(raw) {
    const text = String(raw).replace(/\r\n?/g, '\n').replace(/\[\/?(?:tab|ch)\]/gi, '').replace(/\u00a0/g, ' ').slice(0, 200000), lines = text.split('\n'), staves = []; let run = [], other = 0;
    const plain = l => /^[\s\-–—=~*]+$/.test(l), bare = l => [l, l.replace(/^(.*[|\-–—])\s+\S.*$/, '$1'), l.replace(/^(.*\|)[^|]*$/, '$1')].find(isTab); // bare: without words after the last bar line
    const close = () => { 
      if (run.length % 6 && !run.every(plain)) for (let i = 0; i < run.length; i += 6) while (i < run.length && plain(run[i])) run.splice(i, 1); // a dashed divider touching a stave
      if (run.length % 6 === 0) for (let i = 0; i < run.length; i += 6) staves.push(run.slice(i, i + 6)); else if (!run.every(plain)) other++; run = [];
     };
    for (const l of [...lines, '']) { const t = bare(l); if (t) run.push(t); else if (run.length) close(); }
    const by = /^\s*(.+?)\s+(?:(?:guitar|bass|pro|official|acoustic|solo)\s+)?(?:tabs?|chords)\s+by\s+(.+?)\s*$/im.exec(text), title = (by?.[1] || '').slice(0, 90), artist = (by?.[2] || '').replace(/\s*[@|].*$/, '').slice(0, 90), keep = text.trim().slice(0, 40000);
    if (!staves.length) {
      const ch = lines.filter(l => { const w = l.trim().split(/\s+/).filter(Boolean); return w.length && w.every(x => CHORD.test(x) || /^[|%\-x\d]+$/.test(x)) && w.some(x => CHORD.test(x)); }).length;
      if (ch < 2) throw new Error(other ? 'That tab is not for a six-string guitar, so it was not added.' : 'No tab was found in that. The app looks for six lines of dashes and fret numbers.'); return { title, artist, skipped: [], score: null, text: keep };
    }
    const names = LINE.exec(staves[0][0]) && staves[0].map(l => LINE.exec(l)[1] || '').reverse(), open = tuningOf(text, names), cp = /capo\s*[:=]?\s*(?:on|at)?\s*(?:the\s*)?(?:fret\s*)?(\d{1,2})/i.exec(text), tp = /(\d{2,3})\s*bpm|(?:tempo|bpm)\s*[:=]?\s*(\d{2,3})/i.exec(text), bpm = Math.max(40, Math.min(240, +(tp?.[1] || tp?.[2] || 90))), bars = [];
    for (const st of staves) {
      const body = st.map(l => { const m = LINE.exec(l); return m[2].replace(/[–—]/g, '-'); }), W = Math.max(...body.map(b => b.length)), cut = [-1]; for (let c = 0; c < W; c++) if (body.filter(b => b[c] === '|').length >= 4) cut.push(c); cut.push(W);
      for (let i = 0; i + 1 < cut.length; i++) { const a = cut[i] + 1, z = cut[i + 1]; if (z - a < 3 || body.filter(b => (b.slice(a, z).match(/-/g) || []).length >= 2).length < 4) continue; bars.push(pack(barOf(body.map(b => b.slice(a, z)), z - a))); }
    }
    if (!bars.some(b => b)) throw new Error('That tab has no fret numbers the app can read.');
    return { title, artist, skipped: [], lost: other, text: keep, tempo: !!tp, score: { src: 'text', est: true, meta: bars.map(() => [4, bpm, '']), tracks: [{ name: 'Guitar', open, capo: cp ? Math.min(12, +cp[1]) : 0, bars }] } };
  }
  function barOf(rows, W) { // columns become sixteenths, or a finer grid when the bar is crowded
    const got = []; rows.forEach((row, i) => { const s = 5 - i; let prev = null; for (const m of row.matchAll(/\d+|[xX]/g)) {
      const c = m.index, before = row[c - 1] || '', dead = /x/i.test(m[0]); if (/[br]/.test(before) && prev || /[(<]/.test(before) && /[br]/.test(row[c - 2] || '')) continue; // the target of a bend, not a new note
      const parts = !dead && +m[0] > 24 ? [...m[0]] : [m[0]]; parts.forEach((p, k) => { const f = dead ? 0 : +p, after = row[c + m[0].length] || ''; let mk = ''; if (prev) { if (before === 'h' || before === '^') mk = 'h'; else if (before === 'p') mk = 'p'; else if (before === '/' || before === 's') mk = '/'; else if (before === '\\') mk = '\\'; } if (dead) mk += 'x'; if (after === 'b') mk += 'b'; if (after === '~' || after === 'v') mk += 'v'; if (before === '<') mk += 'o'; got.push([c + k, [s, f, mk], c + k + p.length - 1]); prev = f; });
    } });
    got.sort((a, b) => a[0] - b[0]); const cols = []; for (const [c, n, end] of got) { const l = cols[cols.length - 1]; if (l && c <= l[2] && !l[1].some(o => o[0] === n[0])) l[1].push(n); else cols.push([c, [n], end]); } // played together when they overlap, as a 9 under the second digit of a 10 does
    if (!cols.length) return []; const pad = W % 8 === 0 ? 0 : (W - 1) % 8 === 0 ? 1 : Math.min(1, cols[0][0]);
    for (const g of [4, 8, 16]) { const t = cols.map(([c]) => Math.round((c - pad) / (W - pad) * 4 * g) / g); if (t.every((v, i) => v >= 0 && v < 4 && (!i || v > t[i - 1]))) return cols.map(([, n], i) => [t[i], n]); }
    return cols.map(([, n], i) => [r4(i * 4 / cols.length), n]);
  }

  /* ---------- PDF: pull the text out and lay it on a character grid ---------- */
  async function pdfText(buf) {
    let P; try { const base = CDN + 'pdfjs-dist@5.4.624/legacy/build/'; globalThis.pdfjsWorker = globalThis.pdfjsWorker || await import(base + 'pdf.worker.min.mjs'); P = await import(base + 'pdf.min.mjs'); P.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'; } catch { throw new Error('The PDF reader could not be downloaded. Check your connection, or paste the tab as text.'); }
    let doc; try { doc = await P.getDocument({ data: buf, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise; } catch { throw new Error('That PDF could not be opened.'); }
    const out = []; for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
      const page = await doc.getPage(p), items = (await page.getTextContent()).items.filter(i => i.str && i.width > 0).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width / i.str.length, h: Math.abs(i.transform[3]) || 10 })), rows = [];
      for (const i of [...items].sort((a, b) => b.y - a.y)) { const r = rows.find(r => Math.abs(r.y - i.y) < i.h * .35); if (r) r.i.push(i); else rows.push({ y: i.y, i: [i] }); }
      const mid = page.view[2] / 2, dash = items.filter(i => /-{4}/.test(i.s)), two = dash.filter(i => i.x > mid * .95).length > 5 && dash.some(i => i.x < mid * .5) && dash.every(i => i.x >= mid * .95 || i.x + i.w * i.s.length < mid * 1.05); // two printed columns
      for (const half of two ? [i => i.x < mid * .95, i => i.x >= mid * .95] : [() => true]) { const left = Math.min(...items.filter(half).map(i => i.x)); let last = null; for (const r of rows) { const L = r.i.filter(half).sort((a, b) => a.x - b.x); if (!L.length) continue; const d = L.filter(i => /-/.test(i.s)), w = (d[0] || L[0]).w; let line = ''; for (const i of L) { const at = Math.round((i.x - left) / w); line = line.padEnd(Math.min(400, at)) + i.s; } if (last != null && last - r.y > L[0].h * 2.1) out.push(''); last = r.y; out.push(line); } out.push(''); }
    }
    return out.join('\n');
  }

  async function fromFile(file) {
    if (file.size > 12e6) throw new Error('That file is too large to be a tab.'); const buf = new Uint8Array(await file.arrayBuffer()), sig = String.fromCharCode(...buf.slice(0, 40)), name = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 90); let r;
    if (/\.ptb$/i.test(file.name) || sig.startsWith('ptab')) throw new Error('Power Tab files (.ptb) cannot be read here. Look for a Guitar Pro version of the same song.');
    if (sig.startsWith('%PDF')) { const t = await pdfText(buf); if (!t.replace(/\s/g, '')) throw new Error('That PDF is a picture with no text in it. Use the Guitar Pro download, or copy the tab from the web page and paste it.'); try { r = fromText(t); } catch (e) { throw new Error('No text tab was found in that PDF. PDFs of printed notation cannot be read. Use the Guitar Pro download, or paste the tab as text.'); } r.kind = 'PDF'; }
    else if (/^(PK|BCF)/.test(sig) || /FICHIER GUITAR PRO/.test(sig) || /\.gp[345x]?$/i.test(file.name)) { const A = await loadLib(); let sc; try { sc = A.importer.ScoreLoader.loadScoreFromBytes(buf, new A.Settings()); } catch { throw new Error('That does not look like a Guitar Pro file, or it is damaged. Try downloading it again.'); } r = fromScore(sc); r.kind = 'Guitar Pro'; }
    else { if (buf.slice(0, 2000).some(b => b === 0)) throw new Error('That file type cannot be read. Use a Guitar Pro file, a PDF, or plain text.'); r = fromText(new TextDecoder().decode(buf)); r.kind = 'text'; }
    r.title = r.title || name || 'Imported tab'; return r;
  }

  /* ---------- bars into a drill ---------- */
  const shiftOf = open => { const d = OPEN[0] - open[0]; return d && open.every((v, i) => OPEN[i] - v === d) ? d : 0; }; // tuned down evenly, so the same frets work in standard tuning
  function section(score, track, a, b, std) {
    const t = score.tracks[track], open = std && shiftOf(t.open) ? OPEN : t.open, hits = [], cols = [], downs = [], soft = [], notes = []; let at = 0;
    for (let k = a; k <= b; k++) { downs.push(r4(at)); for (const [q, ns] of unpack(t.bars[k])) { const h = r4(at + q); if (hits.length && h - hits[hits.length - 1] < .06) continue; const col = [...ns].sort((x, y) => x[0] - y[0]); if (col.every(n => /[hpl]/.test(n[2]))) soft.push(hits.length); hits.push(h); cols.push(col); notes.push(col.length > 1 || /[xbo]/.test(col[0][2]) ? null : open[col[0][0]] + t.capo + col[0][1]); } at += score.meta[k][0]; }
    const std0 = open.every((v, i) => v === OPEN[i]) && !t.capo; return { cycle: Math.max(1, Math.ceil(at - .001)), hits, cols, downs, soft, notes, tab: cols.map(c => [c[c.length - 1][0], c[c.length - 1][1]]), chordal: cols.some(c => c.length > 1), ...(std0 ? {} : { open: open.map(v => v + t.capo) }), ...(t.ring ? { ring: true } : {}) };
  }
  const barText = n => { const m = n[2] || ''; return (/[hp]/.exec(m)?.[0] || /[\/\\]/.exec(m)?.[0] || '') + (m.includes('x') ? 'x' : m.includes('o') ? '<' + n[1] + '>' : n[1]) + (m.includes('b') ? 'b' : m.includes('v') ? '~' : ''); };
  return { fromFile, fromText, fromScore, section, unpack, shiftOf, barText, loadLib };
})();
