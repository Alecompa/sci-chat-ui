// Read-only folders: finds the readable files in a folder, keeps their text in the app's own search index, and never writes to the folder.
import { readdir, stat, readFile, realpath } from 'node:fs/promises'; import { join, extname, relative, isAbsolute } from 'node:path'; import { homedir } from 'node:os';
import { docs } from './store.mjs'; import { ingest, dropFiles } from './docs.mjs';
const KINDS = new Set('.pdf .docx .doc .rtf .odt .html .htm .ipynb .xlsx .xlsm .txt .md .tex .bib .csv .tsv .dat .asc .out .log .py .c .cc .cpp .cxx .h .hh .hpp .f .f90 .for .jl .m .r .js .ts .sh .zsh .json .yaml .yml .toml .ini .cfg .mac .azr .rst .org .eml'.split(' '));
const SKIP = /^(node_modules|__pycache__|build|dist|target|venv|site-packages|library|.*\.(app|photoslibrary))$/i, SECRET = /^(id_[a-z0-9]+|.*\.(pem|key|p12|pfx|kdbx)|.*(password|credential|secret|token).*)$/i;
export const MAX = { files: 1500, bytes: 25e6, text: 1.5e6 };
const state = new Map(); // folder → { status, total, done, skipped, at }
export const expand = p => String(p || '').trim().replace(/^~(?=\/|$)/, homedir()).replace(/(.)\/+$/, '$1');
export async function check(p) {
  const dir = expand(p); let ok = false; try { ok = isAbsolute(dir) && (await stat(dir)).isDirectory(); } catch {}
  if (!ok || /[\x00-\x1f]/.test(dir)) throw Object.assign(Error('That folder does not exist. Use a full path, or one that starts with ~/'), { status: 400 });
  const real = await realpath(dir); if (real === '/' || real === homedir() || real === '/Users') throw Object.assign(Error('That folder is too broad. Choose a project folder inside it.'), { status: 400 });
  return real;
}
async function walk(root) {
  const out = [], todo = [root]; let skipped = 0;
  while (todo.length && out.length < MAX.files) {
    const dir = todo.shift(); let l = []; try { l = await readdir(dir, { withFileTypes: true }); } catch { skipped++; }
    for (const e of l.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || SKIP.test(e.name)) continue; const p = join(dir, e.name);
      if (e.isDirectory()) todo.push(p); else if (e.isFile() && KINDS.has(extname(e.name).toLowerCase())) { if (SECRET.test(e.name)) { skipped++; continue; } const s = await stat(p).catch(() => null); if (!s || !s.size || s.size > MAX.bytes) { skipped++; continue; } if (out.length < MAX.files) out.push({ path: p, name: relative(root, p), mtime: Math.round(s.mtimeMs), size: s.size }); else skipped++; }
    }
  }
  return { files: out, skipped, cut: out.length >= MAX.files };
}
export const status = f => (f ? { folder: f, ...((({ job, stop, ...s } = {}) => (s.status ? s : null))(state.get(f)) || { status: 'unknown', total: docs.inFolder(f).length, done: docs.inFolder(f).length, skipped: 0 }) } : null);
// Brings the index up to date. New and changed files are read in the background; the promise resolves when all are done.
export function index(folder) {
  const now = state.get(folder); if (now?.job) return now.job; if (now?.at > Date.now() - 20000) return Promise.resolve();
  const s = { status: 'indexing', total: 0, done: 0, skipped: 0 }; state.set(folder, s);
  s.job = (async () => {
    const { files, skipped, cut } = await walk(folder), old = new Map(docs.inFolder(folder).map(d => [d.path, d])); Object.assign(s, { total: files.length, skipped, cut });
    for (const f of files) { const d = old.get(f.path); if (d?.mtime === f.mtime) { f.ready = true; old.delete(f.path); s.done++; } }
    for (const d of old.values()) { dropFiles({ ...docs.get(d.id) }); docs.remove(d.id); }
    const todo = files.filter(f => !f.ready).sort((a, b) => a.size - b.size), work = async () => { for (let f; (f = todo.shift()) && !s.stop; ) { try { const buf = await readFile(f.path); if (/\.(csv|tsv|dat|asc|out|log|txt|json)$/i.test(f.name) && buf.length > MAX.text) await ingest(f.name, buf.subarray(0, MAX.text), { folder, path: f.path, mtime: f.mtime }); else await ingest(f.name, buf, { folder, path: f.path, mtime: f.mtime }); } catch { s.skipped++; } s.done++; await new Promise(r => setImmediate(r)); } };
    await Promise.all([work(), work(), work()]);
  })().catch(e => { s.error = e.message; }).finally(() => { s.status = 'ready'; s.job = null; s.at = Date.now(); });
  return s.job;
}
export function forget(folder) { const s = state.get(folder); if (s) s.stop = true; for (const d of docs.inFolder(folder)) { dropFiles(docs.get(d.id)); docs.remove(d.id); } state.delete(folder); }
// One line for the model: what the folder holds and how to look inside.
export function describe(folder) {
  const l = docs.inFolder(folder); if (!l.length) return '';
  const names = l.map(d => d.name).slice(0, 40).join(', ');
  return `[A folder with ${l.length} files is available, read-only: ${names}${l.length > 40 ? ', …' : ''}. Look inside with search_documents and read_document; run_python can load() its data files.]`;
}
