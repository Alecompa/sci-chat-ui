// Read-only folders: finds the readable files in a folder, keeps their text in the app's own search index, and never writes to the folder.
import { readdir, stat, readFile, realpath } from 'node:fs/promises'; import { join, extname, relative, isAbsolute } from 'node:path'; import { homedir } from 'node:os';
import { docs } from './store.mjs'; import { ingest, dropFiles } from './docs.mjs'; import { runPython } from './python.mjs'; import { prompt } from './profiles.mjs';
const KINDS = new Set('.pdf .docx .doc .rtf .odt .html .htm .ipynb .xlsx .xlsm .txt .md .tex .bib .csv .tsv .dat .asc .out .log .py .c .cc .cpp .cxx .h .hh .hpp .f .f90 .for .jl .m .r .js .ts .sh .zsh .json .yaml .yml .toml .ini .cfg .mac .azr .rst .org .eml'.split(' '));
// Data files that only calculations read. Tables in text files join them when they are too large for the search index.
const DATA = /\.(root|h5|hdf5|hdf|npy|npz)$/i, TABLE = /\.(csv|tsv|dat|asc|tab|out|xy|txt)$/i, XLS = /\.xls[xm]$/i;
export const STEPS = 12;
const SKIP = /^(node_modules|cmakefiles|__pycache__|build|dist|target|venv|site-packages|library|.*\.(app|photoslibrary))$/i, SECRET = /^(id_[a-z0-9]+|.*\.(pem|key|p12|pfx|kdbx)|.*(password|credential|secret|token).*)$/i;
export const MAX = { files: 1500, bytes: 25e6, text: 1.5e6, data: 4e9, brief: 80 };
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
      if (e.isDirectory()) todo.push(p); else if (e.isFile() && (DATA.test(e.name) || KINDS.has(extname(e.name).toLowerCase()))) { if (SECRET.test(e.name)) { skipped++; continue; } const s = await stat(p).catch(() => null); const data = DATA.test(e.name) || (TABLE.test(e.name) && s?.size > MAX.bytes); if (!s || !s.size || s.size > (data ? MAX.data : MAX.bytes)) { skipped++; continue; } if (out.length < MAX.files) out.push({ path: p, name: relative(root, p), mtime: Math.round(s.mtimeMs), size: s.size, data }); else skipped++; }
    }
  }
  return { files: out, skipped, cut: out.length >= MAX.files };
}
export const status = f => (f ? { folder: f, ...((({ job, stop, files, briefs, ...s } = {}) => (s.status ? s : null))(state.get(f)) || { status: 'unknown', total: docs.inFolder(f).length, done: docs.inFolder(f).length, skipped: 0 }) } : null);
// Brings the index up to date. New and changed files are read in the background; the promise resolves when all are done.
export function index(folder) {
  const now = state.get(folder); if (now?.job) return now.job; if (now?.at > Date.now() - 20000) return Promise.resolve();
  const s = { status: 'indexing', total: 0, done: 0, skipped: 0 }; state.set(folder, s);
  s.job = (async () => {
    const { files, skipped, cut } = await walk(folder), old = new Map(docs.inFolder(folder).map(d => [d.path, d])); Object.assign(s, { total: files.length, skipped, cut, files, briefs: outline(folder, files) });
    for (const f of files) { const d = old.get(f.path); if (f.data) { f.ready = true; s.done++; } else if (d?.mtime === f.mtime) { f.ready = true; old.delete(f.path); s.done++; } }
    for (const d of old.values()) { dropFiles({ ...docs.get(d.id) }); docs.remove(d.id); }
    const todo = files.filter(f => !f.ready).sort((a, b) => a.size - b.size), work = async () => { for (let f; (f = todo.shift()) && !s.stop; ) { try { const buf = await readFile(f.path); if (/\.(csv|tsv|dat|asc|out|log|txt|json)$/i.test(f.name) && buf.length > MAX.text) await ingest(f.name, buf.subarray(0, MAX.text), { folder, path: f.path, mtime: f.mtime }); else await ingest(f.name, buf, { folder, path: f.path, mtime: f.mtime }); } catch { s.skipped++; } s.done++; await new Promise(r => setImmediate(r)); } };
    await Promise.all([work(), work(), work(), s.briefs]);
  })().catch(e => { s.error = e.message; }).finally(() => { s.status = 'ready'; s.job = null; s.at = Date.now(); });
  return s.job;
}
export function forget(folder) { const s = state.get(folder); if (s) s.stop = true; for (const d of docs.inFolder(folder)) { dropFiles(docs.get(d.id)); docs.remove(d.id); } state.delete(folder); }
// Waits until a folder that was just chosen has been listed, but not longer than a few seconds.
export const ready = (f, ms = 8000) => Promise.race([index(f), new Promise(z => setTimeout(z, ms))]);

// --- what the model is told about the files ---
// One line on each data file (columns and rows, trees, datasets), read by the locked-in Python and remembered until the file changes.
const known = new Map(), idOf = f => `${f.path}|${f.mtime}`;
async function outline(folder, files) {
  const need = files.filter(f => (f.data || TABLE.test(f.name)) && !known.has(idOf(f))).sort((a, b) => !!a.data - !!b.data).slice(0, MAX.brief); if (!need.length) return;
  const r = await runPython(`import look, json, os\nfor i, p in enumerate(json.loads(${JSON.stringify(JSON.stringify(need.map(f => f.name)))})): print(f'{i}\\t' + ' '.join(look.brief(os.path.join(FOLDER, p), load).split())[:300], flush=True)`, { folder, seconds: 25, limit: 40000 }).catch(() => null);
  for (const l of (r?.text || '').split('\n')) { const m = l.match(/^(\d+)\t(.+)$/); if (m && need[+m[1]]) known.set(idOf(need[+m[1]]), m[2]); }
}
const size = b => (b < 1e3 ? `${b} B` : b < 1e6 ? `${Math.round(b / 1e3)} kB` : b < 1e9 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e9).toFixed(1)} GB`), line1 = t => t.split('\n').map(l => l.replace(/[#*_=]+/g, ' ').trim()).find(l => l.length > 3)?.slice(0, 90) || '';
const facts = (f, d) => ((k, prose) => (prose && d ? '' : k))(known.get(idOf(f)), known.get(idOf(f))?.startsWith('text, ')) || (d?.tables ? `sheets ${d.tables.join(', ')}` : d?.unit === 'page' ? `${d.npages} page${d.npages > 1 ? 's' : ''}, begins "${line1(docs.get(d.id).pages[0])}"` : d ? `text, begins "${line1(docs.get(d.id).pages[0])}"` : '');
export function list(folder) { const by = new Map(docs.inFolder(folder).map(d => [d.path, d])); return (state.get(folder)?.files || [...by.values()].map(d => ({ name: d.name, path: d.path, mtime: d.mtime, size: 0 }))).map(f => ({ name: f.name, size: f.size, doc: by.get(f.path)?.id, about: facts(f, by.get(f.path)) })); }
// Files that differ only in their numbers and hold the same columns share one line: "run_01.csv … run_24.csv (24 files)".
const spread = g => { const n = g.map(f => +(f.about.match(/^([\d,]+) rows/)?.[1] || '').replace(/,/g, '')), odd = g.filter((f, i) => n[i] !== n[0]).slice(0, 5); return n[0] && odd.length ? `; other lengths: ${odd.map(f => `${f.name.split('/').pop()} ${f.about.split(':')[0]}`).join(', ')}` : ''; };
export function lines(files, max = Infinity) {
  const groups = new Map(); for (const f of files) { const k = f.name.replace(/\d+/g, '#') + '|' + f.about.replace(/\d[\d,.]*/g, '#'); groups.set(k, [...(groups.get(k) || []), f]); }
  const out = [...groups.values()].flatMap(g => (g.length > 3 ? [`- ${g[0].name} … ${g.at(-1).name} (${g.length} files, ${size(g.reduce((n, f) => n + f.size, 0))}); the first: ${g[0].about}${spread(g)}`] : g.map(f => `- ${f.name}${f.size ? ` (${size(f.size)})` : ''}${f.about ? ': ' + f.about : ''}`)));
  let n = 0, i = 0; while (i < out.length && (n += out[i].length) < max) i++; return out.slice(0, i).join('\n') + (i < out.length ? `\n- … and ${out.length - i} more; look_at_files with "*" lists all` : '');
}
// A short view of many files: those at the top in full, a subfolder in full only if it holds a few data files or documents, else in one line.
const CODE = /\.(c|cc|cpp|cxx|h|hh|hpp|f|f90|for|jl|m|r|py|js|ts|sh|zsh|mac|cfg|ini|json|ya?ml|toml|html?|cmake)$|(^|\/)(CMake|Makefile)[^/]*$/i;
const kinds = l => { const n = {}; for (const f of l) { const k = extname(f.name).toLowerCase(); n[k] = (n[k] || 0) + 1; } return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, c]) => `${c} ${k}`).join(', '); };
export function overview(files, max = Infinity, base = '') {
  const top = files.filter(f => !f.name.slice(base.length).includes('/')), subs = new Map(); let left = max, out = [];
  for (const f of files) { const r = f.name.slice(base.length), i = r.indexOf('/'); if (i > 0) { const d = r.slice(0, i); subs.set(d, [...(subs.get(d) || []), f]); } }
  if (top.length) { const t = lines(top, max * 0.7); out.push(t); left -= t.length; }
  for (const [d, l] of subs) {
    const main = l.filter(f => !CODE.test(f.name)), all = lines(main), many = l.length - main.length; let t;
    if (main.length && many < 20 && all.length < Math.min(left, 1600) && all.split('\n').length <= 12) t = all + (many ? `\n- ${base}${d}/: also ${many} code file${many > 1 ? 's' : ''} (${kinds(l.filter(f => !main.includes(f)))})` : '');
    else { const data = l.filter(f => DATA.test(f.name) || /\.(csv|tsv|xls[xm]?)$/i.test(f.name)), inner = [...new Set(l.map(f => f.name.slice((base + d).length + 1)).filter(n => n.includes('/')).map(n => n.split('/')[0] + '/'))]; t = `- ${base}${d}/: ${l.length} file${l.length > 1 ? 's' : ''} (${kinds(l)}), ${size(l.reduce((n, f) => n + f.size, 0))}${inner.length ? `; subfolders ${inner.slice(0, 5).join(', ')}${inner.length > 5 ? ' …' : ''}` : ''}${data.length ? `; data: ${data.slice(0, 5).map(f => f.name).join(', ')}${data.length > 5 ? ` and ${data.length - 5} more` : ''}` : ''}; list it with look_at_files "${base}${d}/"`; }
    if (t.length > left && out.length) { out.push(`- … and more subfolders: ${[...subs.keys()].slice([...subs.keys()].indexOf(d)).slice(0, 20).join('/, ')}/`); break; } out.push(t); left -= t.length;
  }
  return out.join('\n');
}
// Goes with the first message that uses the folder: what it holds, and how to work with it.
export function describe(folder, eyes = false, bare = false) { const l = list(folder); if (bare) return l.length ? `[Files in the folder of this chat, read-only:\n${overview(l, 3000)}]` : ''; return l.length ? `[This chat has a folder with ${l.length} file${l.length > 1 ? 's' : ''}, read-only:\n${overview(l, 3000)}\n${prompt('folder').replace('{steps}', STEPS)}${eyes ? '\n- You can see. Run a figure that has labelled points, more than three curves or several panels with look set to true, so that you check it before the user gets it.' : ''}]` : ''; }
// The files a name or a pattern stands for: "scan.csv", "runs/", "*.root".
export function match(folder, want) {
  const l = list(folder), w = String(want || '').trim().replace(/^\.?\/+|\/+$/g, '').toLowerCase(); if (!w || w === '.' || w === '*') return l;
  if (/[*?]/.test(w)) { const r = new RegExp('^' + w.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.') + '$'); return l.filter(f => r.test(f.name.toLowerCase()) || r.test(f.name.toLowerCase().split('/').pop())); }
  const exact = l.filter(f => f.name.toLowerCase() === w); if (exact.length) return exact; const inside = l.filter(f => f.name.toLowerCase().startsWith(w + '/')); if (inside.length) return inside;
  const base = l.filter(f => f.name.toLowerCase().split('/').pop() === w.split('/').pop()); return base.length ? base : l.filter(f => f.name.toLowerCase().includes(w));
}
