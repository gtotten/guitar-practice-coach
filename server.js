/* Serves the practice coach and saves your progress as files. No packages needed: node server.js
   PORT           port to listen on (8000)
   HOST           address to listen on (127.0.0.1, so only this computer can connect)
   DATA_DIR       folder for your progress (./data)
   ALLOWED_HOSTS  extra host names, comma separated, for use behind an HTTPS proxy */
'use strict';
const http = require('node:http'), fs = require('node:fs'), fsp = fs.promises, path = require('node:path'), crypto = require('node:crypto');
const PORT = +(process.env.PORT || 8000), HOST = process.env.HOST || '127.0.0.1', DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')), AUDIO = path.join(DATA, 'audio');
const HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.ALLOWED_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)]);
const MB = 1024 * 1024, MAX_JSON = 20 * MB, MAX_AUDIO = 300 * MB;

// Only these files are served, so the data folder is never reachable as a page.
const JS = 'text/javascript; charset=utf-8', FILES = { 'index.html': 'text/html; charset=utf-8', 'app.js': JS, 'audio.js': JS, 'capture.worklet.js': JS, 'data.js': JS, 'engine.js': JS, 'guides.js': JS, 'local.js': JS, 'tabs.js': JS, 'transcribe.js': JS, 'pitch-model.json': 'application/json' };
const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', webm: 'audio/webm', mp4: 'video/mp4', mov: 'video/quicktime', bin: 'application/octet-stream' };
const extOf = type => ({ 'audio/x-m4a': 'm4a', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/vnd.wave': 'wav', 'audio/x-flac': 'flac', 'audio/mp3': 'mp3', 'audio/x-aac': 'aac', 'video/webm': 'webm' })[type] || Object.keys(TYPES).find(k => TYPES[k] === type) || 'bin';

/* ---------- storage: one JSON file each for state, attempts, songs and the ids of removed ones, plus the audio files ---------- */
const fileOf = name => path.join(DATA, name + '.json');
function load(name, empty) {
  let text; try { text = fs.readFileSync(fileOf(name), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return empty; throw e; }
  try { return JSON.parse(text); } catch { throw new Error(`${fileOf(name)} is not valid JSON. Fix it or move it away, then start again. Nothing was changed.`); }
}
let store, audio;
const chain = {};
// Write to a temporary file, then rename, so a crash cannot leave half a file. Writes to one file run in order.
function persist(name) {
  const run = async () => { const f = fileOf(name), t = f + '.tmp', h = await fsp.open(t, 'w'); try { await h.writeFile(JSON.stringify(store[name], null, 1)); await h.sync(); } finally { await h.close(); } await fsp.rename(t, f); };
  return chain[name] = (chain[name] || Promise.resolve()).catch(() => { }).then(run);
}
const dropAudio = async (id, keep) => { for (const f of await fsp.readdir(AUDIO)) if (f !== keep && f.slice(0, f.lastIndexOf('.')) === id) await fsp.rm(path.join(AUDIO, f), { force: true }); };

/* ---------- requests ---------- */
class Refuse extends Error { constructor(code, text) { super(text); this.code = code; } }
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
async function readJson(req) {
  const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > MAX_JSON) throw new Refuse(413, 'Too large'); parts.push(c); }
  let v; try { v = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Refuse(400, 'Not valid JSON'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Refuse(400, 'Expected a JSON object'); return v;
}
async function api(req, res, [kind, id, ...rest]) {
  const m = req.method; if (rest.length || id != null && !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Refuse(404, 'Not found');
  if (kind === 'data' && id == null && m === 'GET') return send(res, 200, { app: 'guitar-practice-coach', id: store.state.id, gone: Object.keys(store.gone), rev: store.state.rev, state: store.state.data, attempts: Object.values(store.attempts), songs: Object.values(store.songs), audio: [...audio.keys()] });
  if (kind === 'state' && id == null && m === 'GET') return send(res, 200, { id: store.state.id, rev: store.state.rev, state: store.state.data });
  if (kind === 'state' && id == null && m === 'PUT') {
    const data = await readJson(req), from = req.headers['if-match'], { id } = store.state; // If-Match names the data folder and revision the change was based on
    if (from != null && from !== `"${id}.${store.state.rev}"`) return send(res, 409, { id, rev: store.state.rev, state: store.state.data });
    const rev = store.state.rev + 1; store.state = { id, rev, data }; await persist('state'); return send(res, 200, { rev });
  }
  if ((kind === 'attempts' || kind === 'songs') && id && m === 'PUT') { const v = await readJson(req); if (v.id !== id) throw new Refuse(400, 'The id does not match'); store[kind][id] = v; await persist(kind); if (store.gone[kind + '/' + id]) { delete store.gone[kind + '/' + id]; await persist('gone'); } return send(res, 200, {}); }
  if ((kind === 'attempts' || kind === 'songs') && id && m === 'DELETE') { store.gone[kind + '/' + id] = Date.now(); delete store[kind][id]; await persist('gone'); await persist(kind); if (kind === 'songs') { audio.delete(id); await dropAudio(id); } return send(res, 200, {}); }
  if (kind === 'audio' && id && m === 'GET') { const f = audio.get(id); if (!f) throw new Refuse(404, 'Not found'); return stream(res, path.join(AUDIO, f), TYPES[path.extname(f).slice(1)] || TYPES.bin); }
  if (kind === 'audio' && id && m === 'PUT') {
    const name = id + '.' + extOf((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()), tmp = path.join(AUDIO, `.${id}.${process.hrtime.bigint()}.tmp`);
    const h = await fsp.open(tmp, 'w'); let n = 0;
    try { for await (const c of req) { n += c.length; if (n > MAX_AUDIO) throw new Refuse(413, 'Too large'); await h.writeFile(c); } await h.sync(); await h.close(); await fsp.rename(tmp, path.join(AUDIO, name)); }
    catch (e) { await h.close().catch(() => { }); await fsp.rm(tmp, { force: true }); throw e; }
    audio.set(id, name); await dropAudio(id, name); return send(res, 200, {});
  }
  throw new Refuse(404, 'Not found');
}
async function stream(res, file, type) {
  const h = await fsp.open(file), { size } = await h.stat(); res.writeHead(200, { 'Content-Type': type, 'Content-Length': size });
  if (res.req.method === 'HEAD') { await h.close(); return res.end(); } h.createReadStream().on('error', () => res.destroy()).pipe(res);
}
const nameOf = host => (host || '').toLowerCase().replace(/:\d+$/, '');
async function handle(req, res) {
  res.setHeader('Cache-Control', 'no-cache'); res.setHeader('X-Content-Type-Options', 'nosniff');
  // There is no login. These two checks stop other web sites in your browser from reading or changing your progress.
  if (!HOSTS.has(nameOf(req.headers.host))) throw new Refuse(403, 'This host name is not allowed. Add it to ALLOWED_HOSTS.');
  if (req.headers.origin && req.method !== 'GET' && req.method !== 'HEAD') { let o = ''; try { o = new URL(req.headers.origin).host; } catch { } if (o.toLowerCase() !== req.headers.host.toLowerCase()) throw new Refuse(403, 'Requests from other sites are not allowed'); }
  const p = req.url.split('?')[0].slice(1); if (p.startsWith('api/')) return api(req, res, p.slice(4).split('/'));
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refuse(405, 'Not allowed');
  const f = p || 'index.html'; if (!Object.hasOwn(FILES, f)) throw new Refuse(404, 'Not found'); return stream(res, path.join(__dirname, f), FILES[f]);
}

try {
  fs.mkdirSync(AUDIO, { recursive: true }); fs.accessSync(DATA, fs.constants.W_OK); fs.accessSync(AUDIO, fs.constants.W_OK);
  store = { state: load('state', { rev: 0, data: null }), attempts: load('attempts', {}), songs: load('songs', {}), gone: load('gone', {}) };
  if (!store.state.id) { store.state.id = crypto.randomUUID(); fs.writeFileSync(fileOf('state') + '.tmp', JSON.stringify(store.state)); fs.renameSync(fileOf('state') + '.tmp', fileOf('state')); } // tells browsers a new data folder from this one
  audio = new Map(fs.readdirSync(AUDIO).filter(f => !f.startsWith('.')).map(f => [f.slice(0, f.lastIndexOf('.')), f]));
} catch (e) { console.error(`Cannot use the data folder ${DATA}: ${e.message}`); process.exit(1); }
const server = http.createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof Refuse)) console.error(e); if (res.headersSent) return res.destroy();
  if (e.code === 413) res.setHeader('Connection', 'close'); send(res, e instanceof Refuse ? e.code : 500, { error: e instanceof Refuse ? e.message : 'The server could not save or read that' });
}));
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another one.` : e.message); process.exit(1); });
server.listen(PORT, HOST, () => console.log(`Guitar practice coach: http://localhost:${PORT}\nProgress is saved in ${DATA}`));
const stop = () => { server.close(async () => { await Promise.allSettled(Object.values(chain)); process.exit(0); }); server.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
