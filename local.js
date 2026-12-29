/* Saves to server.js when the page is served by it. Offers the same few database calls app.js makes on claude.ai.
   Takes and songs the server has not confirmed wait in this browser, each under its own key so that two tabs cannot
   overwrite each other's. The rest (tempos, routine, drills) is one record, merged when two places changed it. */
window.LocalStore = (() => {
  const { read, write } = Sound, WAIT = 'gp-unsent:', EMPTY = { sk: {}, dr: {}, log: {}, day: null, custom: {}, coach: null, taste: '', since: 0, mins: 30, picks: [], form: {}, formAt: {} };
  const ls = (() => { try { return window.localStorage; } catch { return null; } })() || { length: 0, getItem: () => null, removeItem() { }, setItem() { throw new Error('No storage'); } };
  let data, wrote = null, base = null, sent = null, changed = false, leaving = false; // base is { id, rev, state }: the server copy this page's state grew from
  addEventListener('pagehide', () => leaving = true); addEventListener('pageshow', () => leaving = false);
  async function call(method, path, body, headers = {}) { // keepalive lets the last save outlive the page. Browsers allow only 64 KB of it at once.
    const r = await fetch('api/' + path, { method, body, headers: body == null ? headers : { 'Content-Type': 'application/json', ...headers }, keepalive: leaving && typeof body === 'string' && body.length < 20000 });
    if (!r.ok && r.status !== 409) throw Object.assign(new Error('The server answered ' + r.status), { status: r.status }); return r;
  }

  /* ---------- merging ---------- */
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), isMap = o => !!o && typeof o === 'object' && !Array.isArray(o);
  // Whoever changed a value since "was" wins. If both did, the later practice wins, then this page. Without "was" (first meeting), then the server.
  function merge(was, mine, now) {
    if (!now) return mine; if (!mine) return now; const met = !!was, out = {}; was = was || EMPTY;
    const pick = (b, m, n) => {
      if (same(m, n) || same(m, b)) return n; if (same(n, b)) return m; if (m == null) return n; if (n == null) return m;
      const a = m.t ?? m.date, z = n.t ?? n.date; return a !== z && a != null && z != null ? (a > z ? m : n) : met ? m : n;
    };
    const minutes = (b, m, n) => met ? Math.max(0, Math.round(((m || 0) + (n || 0) - (b || 0)) * 10) / 10) : Math.max(m || 0, n || 0);
    for (const k of new Set([...Object.keys(now), ...Object.keys(mine)])) {
      if (!isMap(EMPTY[k])) { out[k] = pick(was[k], mine[k], now[k]); continue; }
      const b = was[k] || {}, m = mine[k] || {}, n = now[k] || {}; out[k] = {};
      for (const i of new Set([...Object.keys(n), ...Object.keys(m)])) { const v = (k === 'log' ? minutes : pick)(b[i], m[i], n[i]); if (v !== undefined) out[k][i] = v; }
    }
    return JSON.parse(JSON.stringify(out)); // a copy, so later edits do not change the server copy kept in base
  }

  /* ---------- the state record: one request at a time ---------- */
  let lane = Promise.resolve(); const inLane = f => { const p = lane.then(f); lane = p.catch(() => { }); return p; };
  const mark = () => { if (ls.getItem('gp-state') === wrote) write('gp-base', base); }; // the two stay a pair, also when another tab saved in between
  function keep(S) { // store the state in this browser. If another tab left changes there that never reached the server, take them along.
    const raw = ls.getItem('gp-state'), b = read('gp-base', null);
    if (raw && raw !== wrote && b?.id === base.id) { const o = JSON.parse(raw); if (!same(o, b.state)) S = merge(base.state, S, merge(b.state, o, base.state)); }
    wrote = JSON.stringify(S); write('gp-state', S); mark(); return S;
  }
  function take(j) { // move to a newer server copy, but only once the app has merged it in
    const old = base, was = j.id !== old.id ? null : sent && same(j.state, sent) ? sent : old.state; base = { id: j.id, rev: j.rev, state: j.state };
    if (!api.adopt(was, j.state)) { base = old; return false; } sent = null; return true;
  }
  const putState = v => inLane(async () => {
    sent = v; const r = await call('PUT', 'state', JSON.stringify(v), { 'If-Match': `"${base.id}.${base.rev}"` }), j = await r.json();
    if (r.status === 409) { if (!take(j)) throw new Error('Busy. Try again later.'); return; }
    base = { id: base.id, rev: j.rev, state: v }; sent = null; mark();
  });
  // Another browser may have saved since this page was last in front.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && base) inLane(async () => { const j = await (await call('GET', 'state')).json(); if ((j.rev !== base.rev || j.id !== base.id) && j.state) take(j); }).catch(() => { }); });

  /* ---------- takes and songs waiting to be sent, by "attempts/<id>" or "songs/<id>"; { v: null } is a removal ---------- */
  const spill = new Map(); // used only when the browser's storage is full or blocked
  const hold = (key, v) => { const raw = JSON.stringify({ v }); try { ls.setItem(WAIT + key, raw); spill.delete(key); } catch { ls.removeItem(WAIT + key); spill.set(key, raw); } };
  const waiting = () => { const m = new Map(spill); for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k.startsWith(WAIT)) m.set(k.slice(WAIT.length), ls.getItem(k)); } return m; };
  const rawOf = key => ls.getItem(WAIT + key) ?? spill.get(key);
  let sending = null, timer;
  function sync() { return sending = sending || pass().finally(() => { sending = null; }); }
  async function pass() { // one at a time, until nothing new is waiting. Resolves to the number still unsent.
    clearTimeout(timer); const failed = new Map(); let again = false;
    for (let go = true; go;) {
      go = false;
      for (const key of waiting().keys()) {
        const raw = rawOf(key); if (raw == null || failed.get(key) === raw) continue; const { v } = JSON.parse(raw);
        try { await call(v === null ? 'DELETE' : 'PUT', key, v === null ? undefined : JSON.stringify(v)); go = true; if (rawOf(key) === raw) { ls.removeItem(WAIT + key); spill.delete(key); } }
        catch (e) { failed.set(key, raw); if (!(e.status < 500)) again = true; if (!e.status) { go = false; break; } }
      }
    }
    if (again) timer = setTimeout(sync, 20000); return waiting().size;
  }
  const push = (key, v) => { hold(key, v); sync(); };
  const overlay = d => { for (const [key, raw] of waiting()) { const [list, id] = key.split('/'), { v } = JSON.parse(raw); d[list] = d[list].filter(x => x.id !== id); if (v) d[list].push(v); } return d; };

  /* ---------- the calls app.js makes ---------- */
  const keyOf = p => p.split('/lists/')[1], snap = (id, v) => ({ id, exists: v != null, data: () => v });
  const doc = p => ({ get: async () => snap('state', data.state), set: async v => p.endsWith('/state') ? putState(v) : push(keyOf(p), v), delete: async () => push(keyOf(p), null), onSnapshot() { } });
  function collection(p) {
    const list = keyOf(p); let rows = () => data[list];
    const q = { doc: id => doc(p + '/' + id), orderBy(k) { const was = rows; rows = () => [...was()].sort((a, b) => b[k] - a[k]); return q; }, limit(n) { const was = rows; rows = () => was().slice(0, n); return q; }, get: async () => ({ docs: rows().map(v => snap(v.id, v)) }) }; return q;
  }
  async function connect() {
    try { const r = await fetch('api/data'); data = r.ok ? await r.json() : null; } catch { data = null; } if (data?.app !== 'guitar-practice-coach') return null;
    // Hand over what this browser holds and the server lacks, such as takes made as plain web files. Skip what was removed elsewhere.
    const gone = new Set(data.gone), queued = waiting();
    for (const list of ['attempts', 'songs']) { const has = new Map(data[list].map(x => [x.id, x])); read('gp-' + list, []).forEach(x => { const key = list + '/' + x.id, y = has.get(x.id); if (!queued.has(key) && !gone.has(key) && (!y || list === 'songs' && x.t > y.t)) hold(key, x); }); }
    const old = read('gp-base', null), known = old && old.id === data.id && old.rev <= data.rev, merged = merge(known ? old.state : null, read('gp-state', null), data.state);
    base = { id: data.id, rev: data.rev, state: data.state }; wrote = ls.getItem('gp-state'); changed = !!merged && !same(merged, data.state); data.state = merged; overlay(data); sync();
    const db = { doc, collection }, user = { id: async () => 'local' }; return { use: async k => ({ db, user })[k] || null };
  }
  const api = {
    connect, merge, keep, sync, adopt: () => false, changed: () => changed,
    dropped: key => { if (read('gp-base', null)) hold(key, null); }, // removed while no server was there: tell it next time
    all: async () => overlay(await (await call('GET', 'data')).json()), hasAudio: id => data.audio.includes(id),
    putAudio: async (id, f) => { await call('PUT', 'audio/' + id, f, { 'Content-Type': f.type || 'application/octet-stream' }); data.audio.push(id); }, getAudio: async id => (await call('GET', 'audio/' + id)).blob()
  };
  return api;
})();
