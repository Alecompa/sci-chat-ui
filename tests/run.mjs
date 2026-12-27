// Runs the questions in cases.mjs against a throwaway copy of the app's data, using whichever engine is running.
//   node tests/run.mjs                 all questions, engine on port 8080
//   node tests/run.mjs gamow plot      only these
//   ENGINE_PORT=8081 APP=/path/to/other/app OUT=result.json node tests/run.mjs
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { CASES, FOLDER } from './cases.mjs'; import { execFileSync } from 'node:child_process'; import { existsSync } from 'node:fs';
const APP = process.env.APP || fileURLToPath(new URL('..', import.meta.url)), EP = process.env.ENGINE_PORT || '8080', PORT = process.env.TEST_PORT || '8097', U = `http://127.0.0.1:${PORT}/api`, H = { 'X-Chat': '1', 'Content-Type': 'application/json' };
const only = process.argv.slice(2), list = only.length ? [...CASES, ...FOLDER].filter(c => only.includes(c.id) || (c.folder && only.includes('folder'))) : CASES, dir = mkdtempSync(join(tmpdir(), 'chat-test-'));
const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.mjs'], { cwd: APP, env: { ...process.env, CHAT_PORT: PORT, ENGINE_PORT: EP, CHAT_DATA: dir, ...(process.env.CHAT_CACHE && { CHAT_CACHE: process.env.CHAT_CACHE }) }, stdio: ['ignore', 'ignore', 'inherit'] });
const api = async (p, b) => { const r = await fetch(U + p, { method: b ? 'POST' : 'GET', headers: H, body: b && JSON.stringify(b) }), j = await r.json(); if (!r.ok) throw Error(j.error); return j; }, sleep = ms => new Promise(r => setTimeout(r, ms));
for (const g of ['SIGINT', 'SIGTERM']) process.on(g, () => { app.kill('SIGTERM'); setTimeout(() => { rmSync(dir, { recursive: true, force: true }); process.exit(1); }, 900); });
const results = []; let lab; if (list.some(c => c.folder)) execFileSync(existsSync(APP + '/python/bin/python3') ? APP + '/python/bin/python3' : 'python3', ['-I', fileURLToPath(new URL('./lab-folder.py', import.meta.url)), (lab = join(dir, 'lab'))]);
try {
  let s; for (let i = 0; i < 60; i++) { try { s = await api('/status'); if (s.engine.status === 'ready') break; } catch {} await sleep(250); }
  if (s?.engine.status !== 'ready') throw Error(`No engine on port ${EP}. Start a model first.`);
  const model = s.engine.model; console.log(`${model}, ${list.length} questions`); await sleep(1500);
  for (const c of list) {
    const attached = []; for (const [name, text] of c.docs || []) { const r = await fetch(`${U}/upload?name=${encodeURIComponent(encodeURIComponent(name))}`, { method: 'POST', headers: { 'X-Chat': '1' }, body: text }); attached.push({ id: (await r.json()).id, mode: 'auto' }); }
    const t = Date.now(), { id } = await api('/send', { model, text: c.ask, attached, web: c.web !== false, ...(c.folder && { folder: lab }), ...(process.env.EFFORT && { effort: process.env.EFFORT }) }); let chat;
    do { await sleep(200); chat = await api('/chats/' + id); if (Date.now() - t > (c.folder ? 480000 : 240000)) { await api(`/chats/${id}/stop`, {}); } } while (chat.running);
    const ms = chat.messages, last = ms.at(-1), tools = ms.flatMap(m => (m.tool_calls || []).map(x => x.function.name)), toolText = ms.filter(m => m.role === 'tool').map(m => m.content + ' ' + (m.meta.sources || []).map(x => x.url).join(' ')).join('\n') + c.ask;
    const r = { text: ms.filter(m => m.role === 'assistant').map(m => m.content).join('\n').trim(), tools, toolText, code: ms.flatMap(m => (m.tool_calls || []).map(x => { try { return JSON.parse(x.function.arguments).code || ''; } catch { return ''; } })).join('\n'), files: ms.flatMap(m => (m.meta.charts || []).filter(x => x.file)), kinds: ms.flatMap(m => (m.meta.charts || []).filter(c => !c.file).map(c => (c.table ? 'table' : c.tex ? 'formula' : 'figure'))), plots: ms.filter(m => m.meta.charts?.length).length + (/```html[\s\S]*plot\(/.test(last.content) ? 1 : 0) };
    const st = last.meta.stats || {}, why = last.meta.error || (r.text ? c.check(r) : 'empty reply');
    results.push({ id: c.id, ok: !why, why, first: st.firstMs, total: st.totalMs, out: st.out, think: ms.reduce((n, m) => n + (m.reasoning || '').length, 0), tools, text: r.text, code: r.code, toolText: r.toolText, used: st.used, check: last.meta.check });
    console.log(`${why ? 'FAIL' : 'ok  '} ${c.id.padEnd(14)} ${((st.totalMs || 0) / 1000).toFixed(1).padStart(6)} s  first ${((st.firstMs || 0) / 1000).toFixed(1)} s  ${String(st.out || 0).padStart(5)} tok  ${tools.join(',')}${why ? '\n     ' + why.slice(0, 200) : ''}`);
  }
  const ok = results.filter(r => r.ok).length, sum = k => results.reduce((n, r) => n + (r[k] || 0), 0);
  console.log(`\n${ok} of ${results.length} passed, ${(sum('total') / 1000).toFixed(0)} s in total, ${sum('out')} tokens written`);
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ model, results }, null, 1));
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { app.kill('SIGTERM'); await sleep(600); rmSync(dir, { recursive: true, force: true }); }
