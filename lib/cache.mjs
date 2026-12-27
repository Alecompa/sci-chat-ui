// Instant reopening: after the engine has read the instructions, or instructions plus documents, its state is saved to disk.
// The next time a chat starts with exactly the same text, the state is loaded back in well under a second instead of being read again.
import { readdirSync, statSync, utimesSync, rmSync, existsSync, statfsSync } from 'node:fs'; import { createHash } from 'node:crypto';
import * as engine from './engine.mjs'; import { settings } from './store.mjs'; import { config } from './profiles.mjs';
const { CACHE, URL_ } = engine, MARK = '@@CUT-HERE@@', MIN = 300;
export const limit = () => settings.get('cacheGB', config.savedReadingGB) * 1e9;
const files = () => { try { return readdirSync(CACHE).filter(f => f.endsWith('.kv')).map(f => { const s = statSync(`${CACHE}/${f}`); return { f, size: s.size, at: s.mtimeMs }; }); } catch { return []; } };
export const usage = () => files().reduce((n, x) => n + x.size, 0);
export const clear = () => files().forEach(x => rmSync(`${CACHE}/${x.f}`, { force: true }));
const trim = keep => { let l = files().sort((a, b) => a.at - b.at), n = l.reduce((s, x) => s + x.size, 0); for (const x of l) { if (n <= limit()) break; if (x.f === keep) continue; rmSync(`${CACHE}/${x.f}`, { force: true }); n -= x.size; } };
const post = (path, body, signal) => fetch(URL_ + path, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const usable = () => limit() > 0 && !engine.other(engine.state().model) && (engine.state().ours || !!process.env.CHAT_CACHE);
const room = () => { try { const d = statfsSync(CACHE); return d.bavail * d.bsize > 15e9; } catch { return false; } }; // never fill the disk
// The exact text the engine will see up to the end of `head` (documents) or, without documents, up to where the user's message begins.
async function prefix(system, head, extra, signal) {
  const r = await post('/apply-template', { messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: head + MARK }], ...extra }, signal); if (!r.ok) return null;
  const p = (await r.json()).prompt, i = p?.lastIndexOf(MARK); return i > 0 ? p.slice(0, i) : null;
}
// The exact length of the instructions with the tool list, as the engine sees them, and of any other text. Null when the engine cannot say.
export async function count(text) { if (!text) return 0; try { const r = await post('/tokenize', { content: text }, AbortSignal.timeout(4000)); return r.ok ? (await r.json()).tokens.length : null; } catch { return null; } }
const lengths = new Map();
export async function systemLength(system, extra) {
  const k = `${engine.state().model}\n${system}\n${JSON.stringify(extra.tools || '')}`; if (lengths.has(k)) return lengths.get(k);
  const p = await prefix(system, '', extra, AbortSignal.timeout(4000)).catch(() => null), n = p && (await count(p)); if (n) lengths.set(k, n); return n || null;
}
let now = null; // what the engine holds at the moment: { key, pid, at }
export const touched = () => { now = null; };
const name = (model, p) => createHash('sha256').update(`${model}\n${p}`).digest('hex').slice(0, 24) + '.kv';
async function restore(key, signal) {
  const at = `${CACHE}/${key}`; if (!existsSync(at)) return false;
  const r = await post('/slots/0?action=restore', { filename: key }, signal);
  if (r.ok && (await r.json()).n_restored > 0) { const t = new Date(); utimesSync(at, t, t); return true; }
  rmSync(at, { force: true }); return false; // written by another build of the engine, or damaged
}
// Lets the engine read a text without answering, then saves the result.
async function read(p, key, signal, progress) {
  const r = await post('/completion', { prompt: p, n_predict: 0, cache_prompt: true, stream: true, return_progress: true }, signal); if (!r.ok) return false;
  let buf = '', n = 0; const dec = new TextDecoder();
  for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data: ') || l === 'data: [DONE]') continue; const j = JSON.parse(l.slice(6)); if (j.error) return false; if (j.prompt_progress) { n = j.prompt_progress.total; progress?.(j.prompt_progress); } if (j.tokens_evaluated) n = j.tokens_evaluated; } }
  if (n >= MIN && room()) { const w = await post('/slots/0?action=save', { filename: key }, signal).catch(() => null); if (w?.ok) trim(key); else rmSync(`${CACHE}/${key}`, { force: true }); }
  return true;
}
// Lets the engine take in the pictures of a message that is still being written, exactly up to where the typed text will begin, so that
// only the question is left to read afterwards. (Sent as a normal chat request, the engine would go back to before the picture.)
export async function look(messages, extra, signal) {
  const last = messages.at(-1), list = [...messages.slice(0, -1), { ...last, content: last.content.map(p => (p.type === 'text' ? { ...p, text: p.text.trimEnd() + MARK } : p)) }];
  const [t, props] = await Promise.all([post('/apply-template', { messages: list, ...extra }, signal), fetch(URL_ + '/props', { signal })]); if (!t.ok || !props.ok) return false;
  const p = (await t.json()).prompt, own = (await props.json()).media_marker, i = p?.lastIndexOf(MARK); if (!(i > 0) || !own) return false;
  const pics = messages.flatMap(m => (Array.isArray(m.content) ? m.content.filter(x => x.type === 'image_url').map(x => x.image_url.url.split(',')[1]) : []));
  now = null; const r = await post('/completion', { prompt: { prompt_string: p.slice(0, i).replace(/<__media_\w+__>/g, own), multimodal_data: pics }, n_predict: 0, cache_prompt: true }, signal); return r.ok && !(await r.json()).error;
}
// Makes sure the engine holds this beginning. Returns how it got there: 'ready', 'restored', 'read' or null when saving is not possible.
export async function prime(system, head, extra, { signal, progress } = {}) {
  if (!usable()) return null; const s = engine.state(), p = await prefix(system, head, extra, signal); if (!p) return null;
  const key = name(s.model, p), done = how => { now = { key, pid: s.pid, at: Date.now() }; return how; };
  if (now?.key === key && now.pid === s.pid && Date.now() - now.at < 15000) return 'ready';
  now = null; if (await restore(key, signal)) return done('restored');
  // New documents: load or read the instructions by themselves first, so that only the documents are left to read, now and next time.
  if (head) { const base = await prefix(system, '', extra, signal), k = base && p.startsWith(base) && name(s.model, base); if (k && !(await restore(k, signal))) await read(base, k, signal, progress); }
  return (await read(p, key, signal, progress)) ? done('read') : null;
}
