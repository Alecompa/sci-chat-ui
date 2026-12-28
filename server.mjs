// Local chat server: http://127.0.0.1:8090. No dependencies beyond Node itself.
import { fileURLToPath } from 'node:url';
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, normalize } from 'node:path';
import { chats, messages, docs, settings, projects } from './lib/store.mjs'; import { clean, defaults } from './lib/custom.mjs';
import * as engine from './lib/engine.mjs'; import * as chat from './lib/chat.mjs'; import { ingest, dropFiles, imageFile, catchUp } from './lib/docs.mjs'; import * as pi from './lib/pi.mjs';
import * as jobs from './lib/jobs.mjs'; import * as folders from './lib/folders.mjs'; import * as cache from './lib/cache.mjs'; import { bibtex } from './lib/bibtex.mjs'; import { labels } from './lib/tools.mjs';
import { execFile } from 'node:child_process';
const VERSION = 5;
const PORT = +(process.env.CHAT_PORT || 8090), PUB = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
// The app page may only talk to this server; remote images and frames are blocked, so replies cannot leak data through them.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
// Snippets run in their own sandboxed page with no network at all.
const FRAME = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'";
const oops = (m, status = 400) => Object.assign(Error(m), { status });
const body = (req, max = 2e6) => new Promise((ok, no) => { const b = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(oops('Too large', 413)); req.destroy(); } else b.push(d); }).on('end', () => ok(Buffer.concat(b))).on('error', no); });
const view = m => ({ ...m, meta: { ...m.meta, pictures: undefined, figure: undefined, ...(m.meta.name === 'look_at_page' && m.meta.pictures && { shot: m.seq }) }, sent: undefined, content: m.role === 'tool' ? m.content.slice(0, 6000) : m.content });
const full = id => { const c = chats.get(id); if (!c) throw oops('That chat does not exist', 404); return { ...c, messages: messages.list(id).map(view), docs: chat.chatDocs(id).map(d => brief(docs.get(d))), split: chat.split(id), folderInfo: folders.status(c.folder), running: !!chat.getRun(id) }; };
const brief = d => d && { id: d.id, name: d.name, unit: d.unit, npages: d.npages, tokens: d.tokens, ...(d.image && { image: d.image }) };
const prefs = () => ({ about: settings.get('about', ''), exaKey: !!settings.get('exaKey'), model: engine.chosen(), ctx: engine.context(), pictures: engine.pictures(), agentCtx: pi.CTX, piFolder: pi.folder(), cacheGB: cache.limit() / 1e9, cacheUsed: cache.usage() });
const status = () => ({ engine: engine.state(), running: chat.running(), jobs: jobs.state(), sys: chat.systemTokens() });
const proj = p => p && ({ ...p, docs: p.docs.map(d => brief(docs.get(d))).filter(Boolean), folderInfo: folders.status(p.folder) });
// Removes the index of folders that no chat or project uses any more.
const tidyFolders = () => { const used = new Set([...projects.list().map(p => p.folder), ...chats.list().map(c => chats.get(c.id)?.folder)]); for (const f of docs.folders()) if (!used.has(f)) folders.forget(f); };
const useFolder = async p => { if (!p) return null; const f = await folders.check(p); folders.index(f); return f; };
const title = t => { t = t.replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 60).replace(/\s\S*$/, '') + '…' : t || 'New chat'; };

const routes = {
  'GET /api/boot': () => ({ version: VERSION, tools: labels, projects: projects.list().map(proj), models: engine.MODELS, sizes: engine.SIZES, prefs: prefs(), ...status(), chats: chats.list() }),
  'GET /api/status': status,
  'GET /api/chats': (_, u) => chats.list(u.searchParams.get('q') || ''),
  'GET /api/docs': () => docs.recent(),
  'POST /api/engine/start': b => { pi.cancel(); engine.start(b.model, b.ctx).catch(e => console.error('engine:', e.message)); return status(); },
  'POST /api/engine/stop': () => { pi.cancel(); for (const id of chat.running()) chat.stop(id); engine.stop(); return status(); },
  'POST /api/pi': b => { pi.open(b.model, b.folder).catch(e => console.error('pi:', e.message)); return { ...status(), prefs: prefs() }; },
  'POST /api/prefs': b => { if (typeof b.about === 'string') settings.set('about', b.about.slice(0, 4000)); if (typeof b.exaKey === 'string') settings.set('exaKey', b.exaKey.trim()); if (engine.MODELS[b.model]) settings.set('model', b.model); if (b.cacheGB >= 0 && b.cacheGB <= 100) settings.set('cacheGB', +b.cacheGB); if (typeof b.pictures === 'boolean') settings.set('pictures', b.pictures); if (b.clearCache) cache.clear(); return prefs(); },
  'POST /api/bibtex': b => bibtex((b.urls || []).map(String)),
  'GET /api/custom': (_, u) => defaults(engine.MODELS[u.searchParams.get('model')] ? u.searchParams.get('model') : engine.chosen()),
  'GET /api/projects': () => projects.list().map(proj),
  'POST /api/projects': async b => { const name = String(b.name || '').trim().slice(0, 80); if (!name) throw oops('Give the project a name'); const p = projects.save({ id: projects.get(b.id)?.id, name, instructions: String(b.instructions || '').trim().slice(0, 4000), folder: await useFolder(b.folder), docs: (b.docs || []).filter(d => docs.get(d)), custom: 'custom' in b ? (b.custom?.on ? clean(b.custom) : null) : projects.get(b.id)?.custom }); tidyFolders(); return proj(p); },
  'POST /api/projects/delete': b => { projects.remove(b.id); tidyFolders(); return {}; },
  // macOS's own folder window, so that nobody has to type a path
  'POST /api/pick-folder': () => new Promise(ok => execFile('osascript', ['-e', 'tell current application to activate', '-e', 'POSIX path of (choose folder with prompt "Choose a folder")'], { timeout: 180000 }, (e, out) => ok({ folder: e ? null : out.trim().replace(/(.)\/$/, '$1') }))),
  'POST /api/use-folder': async b => folders.status(await useFolder(b.folder)) || {},
  'GET /api/folder/files': (_, u) => folders.list(u.searchParams.get('path')).map(({ name, size }) => ({ name, size })),
  'GET /api/folder': (_, u) => folders.status(u.searchParams.get('path')) || {},
  'POST /api/jobs': b => { jobs.add({ prompt: b.prompt, model: b.model, effort: b.effort, web: b.web, docs: b.docs, each: b.each !== false, project: projects.get(b.project)?.id }); return status(); },
  'POST /api/jobs/start': () => { jobs.start(); return status(); },
  'POST /api/jobs/pause': () => { jobs.pause(); return status(); },
  'POST /api/jobs/remove': b => { if (b.finished) for (const j of jobs.state().list) { if (['done', 'failed'].includes(j.status)) jobs.remove(j.id); } else jobs.remove(+b.id); return status(); },
  'POST /api/ahead': b => { chat.readAhead(b).catch(() => {}); return {}; },
  'POST /api/send': async b => {
    const text = String(b.text || '').trim(), attached = (b.attached || []).map(d => ({ id: String(d.id), mode: d.mode })).filter(d => docs.get(d.id));
    if (!text && !attached.length && !b.redo) throw oops('Write a message first');
    let id = b.chat; if (id && !chats.get(id)) throw oops('That chat does not exist', 404);
    if (id && chat.getRun(id)) throw oops('A reply is already being written in this chat.', 409);
    const model = engine.MODELS[b.model] ? b.model : engine.chosen(); if (id && jobs.running()?.chat === id) throw oops('This chat belongs to a job that is still running.', 409); jobs.giveWay();
    if (id && 'folder' in b) { const f = await useFolder(b.folder); chats.set(id, { folder: f }); if (f) await folders.ready(f); }
    if (b.redo) messages.cutFrom(id, b.redo); // write the last reply again
    else {
      const q = text || (attached.every(d => docs.get(d.id).image) ? (attached.length > 1 ? 'Describe these pictures.' : 'Describe this picture.') : 'Summarise this document.');
      if (!id) { const p = projects.get(b.project); id = chats.create(title(text || docs.get(attached[0].id).name), { project: p?.id, folder: await useFolder('folder' in b ? b.folder : p?.folder), custom: clean(b.custom) }); const f = chats.get(id).folder; if (f) await folders.ready(f); }
      if (b.edit) { const first = messages.list(id)[0]; messages.cutFrom(id, b.edit); if (first?.seq === b.edit && chats.get(id).title === title(first.content)) chats.set(id, { title: title(q) }); }
      chat.addMessage(id, q, attached, model, b.web !== false, brief);
    }
    chat.reply(id, { model, effort: b.effort, web: b.web !== false });
    return full(id);
  },
};
const byChat = {
  GET: full,
  PATCH: (id, b) => { if ('custom' in b && chat.getRun(id)) throw oops('Wait until the answer is finished.', 409); chats.set(id, { ...('custom' in b && { custom: clean(b.custom) }), ...(typeof b.title === 'string' && { title: title(b.title) }), ...('pinned' in b && { pinned: +!!b.pinned }), ...('project' in b && { project: projects.get(b.project)?.id ?? null }) }); return {}; },
  DELETE: id => { chat.stop(id); chats.remove(id); tidyFolders(); return {}; },
  review: (id, b) => { if (!chats.get(id)) throw oops('That chat does not exist', 404); if (!engine.MODELS[b.model]) throw oops('Unknown model'); if (b.model === messages.list(id).find(m => m.seq === +b.seq)?.meta.stats?.model) throw oops('Choose another model than the one that wrote the answer'); jobs.giveWay(); chat.reply(id, { review: true, model: b.model, seq: +b.seq, back: b.back }); return full(id); },
  stop: id => { chat.stop(id); return {}; },
  steer: (id, b) => { chat.steer(id, { text: String(b.text || '').slice(0, 50000), now: !!b.now }); return {}; },
  summarise: id => { chat.summarise(id); return {}; },
};
function events(id, req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  const off = chat.subscribe(id, (t, d) => { res.write(`event: ${t}\ndata: ${JSON.stringify(d)}\n\n`); if (t === 'done' || t === 'idle') res.end(); });
  req.on('close', off);
}
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const server = http.createServer(async (req, res) => {
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  try {
    if (!HOSTS.has(req.headers.host)) throw oops('Unknown host', 403); // stops other sites from reaching this server by DNS tricks
    const from = req.headers.origin; if (from && !HOSTS.has(from.replace(/^http:\/\//, ''))) throw oops('Not allowed', 403);
    const site = req.headers['sec-fetch-site']; if (site && !['same-origin', 'none'].includes(site) && req.url.startsWith('/api/')) throw oops('Not allowed', 403);
    const u = new URL(req.url, 'http://x'), path = u.pathname;
    if (path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.headers['x-chat'] !== '1') throw oops('Not allowed', 403);
      if (path === '/api/upload' && req.method === 'POST') return json(brief(await ingest(decodeURIComponent(u.searchParams.get('name') || 'document'), await body(req, 80e6))));
      const pic = path.match(/^\/api\/docs\/([\w-]+)\/picture$/); if (pic && req.method === 'GET') { const jpg = docs.get(pic[1])?.image && (await readFile(imageFile(pic[1])).catch(() => null)); if (!jpg) throw oops('Not found', 404); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Cache-Control': 'private, max-age=86400' }); return res.end(jpg); }
      const shot = path.match(/^\/api\/chats\/([\w-]+)\/page\/(\d+)$/); if (shot && req.method === 'GET') { const p = messages.list(shot[1]).find(m => m.seq === +shot[2] && m.meta.name === 'look_at_page')?.meta.pictures?.[0]; if (!p?.jpg) throw oops('Not found', 404); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Cache-Control': 'private, max-age=86400' }); return res.end(Buffer.from(p.jpg, 'base64')); }
      const d = path.match(/^\/api\/docs\/([\w-]+)$/); if (d && req.method === 'DELETE') { const x = docs.get(d[1]); if (x) { docs.remove(x.id); dropFiles(x); } return json({}); }
      const m = path.match(/^\/api\/chats\/([\w-]+)(?:\/(\w+))?$/);
      if (m && m[2] === 'events') { if (!chats.get(m[1])) throw oops('That chat does not exist', 404); return events(m[1], req, res); }
      const f = m ? byChat[m[2] || req.method] : routes[`${req.method} ${path}`];
      if (!f || (m?.[2] && req.method !== 'POST')) throw oops('Not found', 404);
      const raw = req.method === 'GET' ? null : await body(req), b = raw?.length ? JSON.parse(raw) : {};
      return json(await (m ? f(m[1], b) : f(b, u)));
    }
    const file = normalize(path === '/' ? '/index.html' : path); if (file.includes('..')) throw oops('Not found', 404);
    const data = await readFile(PUB + file).catch(() => { throw oops('Not found', 404); });
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Security-Policy': file === '/frame.html' ? FRAME : CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': file.startsWith('/vendor/') ? 'max-age=604800' : 'no-cache' });
    res.end(data);
  } catch (e) { if (!res.headersSent) json({ error: e.message }, e.status || 500); else res.end(); if (!e.status) console.error(e); }
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the chat already running? Open http://127.0.0.1:${PORT}` : e); process.exit(1); });
jobs.setup(brief); catchUp().catch(e => console.error('pictures:', e.message));
server.listen(PORT, '127.0.0.1', () => console.log(`Chat is running at http://127.0.0.1:${PORT}   (Ctrl+C stops it and the engine)`));
// As soon as an engine is up, let it read the system prompt so the first message starts fast.
engine.whenReady(() => chat.readAhead({}).catch(() => {}));
engine.watch(); setInterval(engine.watch, 3000).unref();
let closing = false;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, async () => { if (closing) return; closing = true; console.log('\nStopping…'); await engine.stopOwn(); process.exit(0); });
