/* Saves to server.js when the page is served by it. Offers the same few database calls app.js makes on claude.ai.
   Changes the server has not confirmed are remembered in this browser and sent the next time the page opens. */
window.LocalStore = (() => {
  const { read, write } = Sound; let L, data, watcher = null;
  const keep = () => write('gp-server', L);
  async function call(method, path, body, type = 'application/json') {
    const r = await fetch('api/' + path, { method, body, headers: body == null ? {} : { 'Content-Type': type }, keepalive: typeof body === 'string' && body.length < 20000 });
    if (!r.ok) throw new Error('The server answered ' + r.status); return r;
  }
  async function push(key, v) { // key is "state", "attempts/<id>" or "songs/<id>"; v is null to delete
    const mark = L.unsent[key] = key === 'state' ? (L.n = (L.n || 0) + 1) : v; keep();
    const r = await call(v === null ? 'DELETE' : 'PUT', key, v === null ? undefined : JSON.stringify(v)); if (key === 'state') L.rev = (await r.json()).rev;
    if (L.unsent[key] === mark) delete L.unsent[key]; keep();
  }
  const keyOf = p => p.endsWith('/state') ? 'state' : p.split('/lists/')[1];
  const snap = (id, v) => ({ id, exists: v != null, data: () => v });
  const doc = p => ({
    get: async () => snap('state', data.state), set: v => push(keyOf(p), v), delete: () => push(keyOf(p), null),
    onSnapshot(f) { watcher = f; }
  });
  function collection(p) {
    const list = p.split('/lists/')[1]; let rows = () => data[list];
    const q = { doc: id => doc(p + '/' + id), orderBy(k) { const was = rows; rows = () => [...was()].sort((a, b) => b[k] - a[k]); return q; }, limit(n) { const was = rows; rows = () => was().slice(0, n); return q; }, get: async () => ({ docs: rows().map(v => snap(v.id, v)) }) }; return q;
  }
  // Another browser may have saved since this page was last in front.
  document.addEventListener('visibilitychange', async () => { if (document.hidden || !watcher || L.unsent.state) return; try { const j = await (await call('GET', 'state')).json(); if (j.rev !== L.rev && !L.unsent.state) { L.rev = j.rev; keep(); watcher(snap('state', j.state)); } } catch { } });

  async function connect() {
    try { const r = await fetch('api/data'); data = r.ok ? await r.json() : null; } catch { data = null; } if (data?.app !== 'guitar-practice-coach') return null;
    const had = read('gp-server', null); L = had || { rev: 0, unsent: {} };
    if (!had || !data.state) { // first visit from this browser, or an empty data folder: hand over what the browser holds
      for (const list of ['attempts', 'songs']) { const ids = new Set(data[list].map(x => x.id)); read('gp-' + list, []).forEach(x => { if (!ids.has(x.id) && !(list + '/' + x.id in L.unsent)) L.unsent[list + '/' + x.id] = x; }); }
      if (!data.state && read('gp-state', null)) L.unsent.state = 1; else delete L.unsent.state;
    } else if (L.unsent.state && L.rev !== data.rev) delete L.unsent.state; // someone saved later than we did
    if (!L.unsent.state) L.rev = data.rev; keep();
    for (const [key, v] of Object.entries(L.unsent)) {
      if (key === 'state') data.state = read('gp-state', null); else { const [list, id] = key.split('/'); data[list] = data[list].filter(x => x.id !== id); if (v) data[list].push(v); }
      const val = key === 'state' ? data.state : v; push(key, val).catch(() => { });
    }
    const db = { doc, collection }, user = { id: async () => 'local' }; return { use: async k => ({ db, user })[k] || null };
  }
  return {
    connect, all: async () => (await call('GET', 'data')).json(), hasAudio: id => data.audio.includes(id),
    putAudio: async (id, f) => { await call('PUT', 'audio/' + id, f, f.type || 'application/octet-stream'); data.audio.push(id); }, getAudio: async id => (await call('GET', 'audio/' + id)).blob()
  };
})();
