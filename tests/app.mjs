// Tests the app itself (queue, folders, projects, checks, saved reading, second opinion) with a stand-in engine. Takes under a minute: node tests/app.mjs
// Add KEEP=1 to leave the test app running at the end, to look at it in a browser.
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync, readFileSync, cpSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const APP = fileURLToPath(new URL('..', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'chat-app-')), PORT = process.env.TEST_PORT || '8096', EP = '8086', U = `http://127.0.0.1:${PORT}/api`, H = { 'X-Chat': '1', 'Content-Type': 'application/json' }, Q = 'qwen4-35b-a3b', M = 'muse-glimmer-1.5-30b';
// The real profiles with a stand-in start script, plus one model on a server that is not llama.cpp.
const P = dir + '/profiles'; cpSync(APP + 'profiles', P, { recursive: true });
for (const m of [Q, M]) writeFileSync(`${P}/${m}/start.sh`, `#!/bin/zsh\nFAKE_MODEL=${m} exec "${process.execPath}" "${APP}tests/fake-engine.mjs" "$@"\n`, { mode: 0o755 });
mkdirSync(P + '/remote'); writeFileSync(P + '/remote/profile.json', JSON.stringify({ name: 'Remote model', order: 9, engine: { type: 'openai', url: 'http://127.0.0.1:8087/v1', model: 'big-model', context: 20000 }, request: { top_k: 5 } }));
cpSync(APP + 'tools', dir + '/tools', { recursive: true }); cpSync(APP + 'tools/_example-decay.mjs', dir + '/tools/decay.mjs');
const far = spawn(process.execPath, [APP + 'tests/fake-engine.mjs'], { env: { ...process.env, PORT: '8087', FAKE_PLAIN: '1', FAKE_MODEL: 'remote' }, stdio: 'inherit' });
const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.mjs'], { cwd: APP, env: { ...process.env, CHAT_PORT: PORT, ENGINE_PORT: EP, CHAT_DATA: dir + '/data', CHAT_PROFILES: P + '/', CHAT_TOOLS: dir + '/tools/', CHAT_ZOTERO: '/nonexistent', CHAT_QUEUE_WAIT: '2000' }, stdio: ['ignore', 'ignore', 'inherit'] });
for (const g of ['SIGINT', 'SIGTERM']) process.on(g, () => { app.kill('SIGTERM'); far.kill(); setTimeout(() => { rmSync(dir, { recursive: true, force: true }); process.exit(1); }, 900); });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok   ' : 'FAIL ', n, v ? '' : x); };
const api = async (p, b, method) => { const r = await fetch(U + p, { method: method || (b ? 'POST' : 'GET'), headers: H, body: b && JSON.stringify(b) }), j = await r.json(); if (!r.ok) throw Object.assign(Error(j.error), { status: r.status }); return j; };
const until = async (f, ms = 15000) => { const t = Date.now(); for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await sleep(60); } }, done = id => until(async () => { const c = await api('/chats/' + id); return c.running ? null : c; }), up = async (n, t) => (await (await fetch(`${U}/upload?name=${encodeURIComponent(encodeURIComponent(n))}`, { method: 'POST', headers: { 'X-Chat': '1' }, body: t })).json()), ask = async (text, o = {}) => done((await api('/send', { text, model: Q, web: false, ...o })).id), dbq = f => f;
try {
  await until(() => api('/status')); const boot = await api('/boot'); ok('starts', boot.version === 4 && Array.isArray(boot.projects));
  let c = await ask('Hello there'); ok('plain reply', c.messages.at(-1).content.includes('Hello there') && /Today is/.test(c.messages.at(-1).content), c.messages.at(-1).content);
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0); ok('context shares add up', c.split.system > 200 && c.split.user > 0 && c.split.model > 0 && Math.abs(sum(c.split) - c.used) <= 3, JSON.stringify([c.split, c.used]));
  const kv = () => { try { return readdirSync(dir + '/data/cache').filter(f => f.endsWith('.kv')).length; } catch { return 0; } }; ok('reading of the instructions saved', kv() === 1, kv());
  const d = await up('notes.txt', 'The tantalum backing holds 40 ug/cm2 at 670 keV. '.repeat(20)); let e = await ask('First', { attached: [{ id: d.id, mode: 'full' }] }); ok('reading of a document saved', kv() === 2, kv());
  await ask('Other chat'); e = await ask('Second', { attached: [{ id: d.id, mode: 'full' }] }); ok('document reopened from disk', e.messages.at(-1).meta.stats.reopened === true && kv() === 2, JSON.stringify(e.messages.at(-1).meta.stats));
  ok('documents counted in the context', e.split.docs > 100 && e.split.docs > e.split.user, JSON.stringify(e.split));
  c = await ask('CHART'); const t = c.messages.find(m => m.role === 'tool'); ok('calculation with chart and units', (t.meta.charts?.[0].data || t.meta.charts?.[0].series)?.length === 2 && /2000/.test(t.content), t.content);
  c = await ask('Translate into Italian:\n\nBeam at 670 keV for 3 hours, 1.66 keV b, 12 runs.'); ok('number check', JSON.stringify(c.messages.at(-1).meta.check.numbers?.changed) === '["670 keV → 670 MeV"]' && c.messages.at(-1).meta.check.numbers.missing.length === 2, JSON.stringify(c.messages.at(-1).meta.check));
  c = await ask('DECAY'); ok('own tool', /10\.00 kBq/.test(c.messages.at(-1).content) && boot.tools.decay?.done === 'Worked out the decay' && c.split.tools > 0, c.messages.at(-1).content);
  c = await ask('LINKS from https://arxiv.org/abs/2103.14079'); ok('link check', JSON.stringify(c.messages.at(-1).meta.check.links) === '["https://arxiv.org/abs/2999.99999"]', JSON.stringify(c.messages.at(-1).meta.check));
  c = await ask('SHOW'); const sh = c.messages.find(m => m.role === 'tool'), k = sh.meta.charts || []; ok('table, formula and saved figure shown', k.length === 3 && k[0].table?.rows[1][1] === '448.5' && /pi/.test(k[1].tex) && /^<svg/.test(k[2].svg) && k[2].map, sh.content);
  c = await ask('UNITS'); ok('wrong unit conversion caught, right ones left alone', JSON.stringify(c.messages.at(-1).meta.check.units) === '["13.1 meV = 13 100 eV"]', JSON.stringify(c.messages.at(-1).meta.check));
  // pictures: read as text only, then seen after the switch is turned on, and never sent to a model that cannot see
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAUklEQVR42u3PQQ0AAAgEILV/5zOFHzdoQCepz6aeExAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBC4twNSAV9lwvmtAAAAAElFTkSuQmCC', 'base64');
  const pic = await up('photo.png', png); ok('picture without text accepted', pic.image?.w === 64 && pic.image.h === 48, JSON.stringify(pic)); const jpg = await fetch(`${U}/docs/${pic.id}/picture`); ok('picture shown in the page', jpg.headers.get('content-type') === 'image/jpeg' && (await jpg.arrayBuffer()).byteLength > 200);
  c = await ask('PIC one', { attached: [{ id: pic.id }] }); ok('without the switch: the model is told it cannot see', /You cannot see it/.test(c.messages.at(-1).content) && !/seen\}/.test(c.messages.at(-1).content), c.messages.at(-1).content);
  await api('/prefs', { pictures: true }); await api('/engine/start', { model: Q }); ok('switch reloads the engine', await until(async () => { const s = await api('/status'); return s.engine.vision && s.engine.status === 'ready'; }));
  c = await ask('PIC two', { attached: [{ id: pic.id }] }); ok('with the switch: the picture is sent', /\{1 seen\}/.test(c.messages.at(-1).content) && /"photo\.png"/.test(c.messages.at(-1).content) && c.split.docs > 0, c.messages.at(-1).content + JSON.stringify(c.split));
  c = await ask('PIC three', { chat: c.id }); ok('chat with a picture goes on', c.messages.length === 4 && !c.messages.at(-1).meta.error, JSON.stringify(c.messages.at(-1)));
  c = await ask('PIC four', { model: M, attached: [{ id: pic.id }] }); ok('other model is told it cannot see', /You cannot see it/.test(c.messages.at(-1).content), c.messages.at(-1).content);
  await api('/prefs', { pictures: false }); await api('/engine/start', { model: Q }); ok('switch off again', await until(async () => { const s = await api('/status'); return s.engine.model === Q && !s.engine.vision && s.engine.status === 'ready'; }));
  // folder
  const F = dir + '/proj'; mkdirSync(F + '/sub', { recursive: true }); mkdirSync(F + '/.git'); writeFileSync(F + '/a.md', 'Order two tantalum backing foils.'); writeFileSync(F + '/sub/data.csv', 'E,n\n1,2\n'); writeFileSync(F + '/.git/x.txt', 'hidden'); writeFileSync(F + '/api_token.txt', 'secret');
  c = await ask('FOLDER', { folder: F }); const ft = c.messages.find(m => m.role === 'tool'); ok('folder searched, secrets skipped', /a\.md/.test(ft.content) && c.folderInfo.total === 2, ft.content + JSON.stringify(c.folderInfo));
  ok('folder unchanged', readdirSync(F).length === 4 && readFileSync(F + '/a.md', 'utf8').startsWith('Order')); ok('home folder refused', (await api('/use-folder', { folder: '~' }).catch(x => x.status)) === 400);
  // project
  const p = await api('/projects', { name: 'Test run', instructions: 'Always answer in SI units.', folder: F, docs: [d.id] }); c = await ask('Hi', { project: p.id }); ok('project instructions, folder and chat', c.project === p.id && /SI units/.test(c.messages.at(-1).content) && c.folder, c.messages.at(-1).content);
  c = await ask('Again', { chat: c.id, folder: c.folder }); ok('notes sent only once', !/SI units|Today is|A folder with/.test(c.messages.at(-1).content), c.messages.at(-1).content);
  await api('/projects/delete', { id: p.id }); ok('project deleted, chat kept', (await api('/chats/' + c.id)).project === null);
  // second opinion
  const n = c.messages.at(-1); await api(`/chats/${c.id}/review`, { model: M, seq: n.seq, back: Q }); c = await done(c.id); ok('second opinion', c.messages.at(-1).role === 'review' && c.messages.at(-1).meta.by === M, JSON.stringify(c.messages.at(-1)));
  ok('first model loaded again', await until(async () => { const s = await api('/status'); return s.engine.model === Q && s.engine.status === 'ready'; }));
  c = await ask('After', { chat: c.id, folder: c.folder }); ok('chat goes on after a review', c.messages.at(-1).content.includes('After'));
  // another engine
  ok('profiles in order, examples left out', Object.keys(boot.models).join() === [Q, M, 'remote'].join(), Object.keys(boot.models)); await api('/engine/start', { model: 'remote' }); await until(async () => (await api('/status')).engine.status === 'ready');
  c = await ask('Hello', { model: 'remote' }); n.r = c.messages.at(-1); ok('engine that is not llama.cpp', n.r.content === 'Plain answer from big-model' && c.used === 704 && Math.abs(sum(c.split) - 704) <= 3, JSON.stringify([n.r.content, c.used, c.split])); ok('its context size', (await api('/status')).engine.ctx === 20000);
  await api('/engine/start', { model: Q }); ok('back to llama.cpp', await until(async () => { const s = await api('/status'); return s.engine.model === Q && s.engine.status === 'ready'; }));
  // queue
  await api('/jobs', { prompt: 'LONG one', model: Q, docs: [d.id], web: false }); await until(async () => (await api('/status')).jobs.list[0]?.status === 'running' && (await api('/status')).running.length); await sleep(400);
  const t0 = Date.now(); c = await ask('Quick question'); ok('own message goes before a job', c.messages.at(-1).content.includes('Quick') && Date.now() - t0 < 4000, Date.now() - t0); let s = await api('/status'); ok('job back in the queue', s.jobs.list[0].status === 'waiting' && s.jobs.on, JSON.stringify(s.jobs));
  s = await until(async () => { const x = await api('/status'); return x.jobs.list[0].status === 'done' && x; }, 30000); const jc = s && (await api('/chats/' + s.jobs.list[0].chat)); ok('job finishes later, once', jc?.messages.filter(m => m.role === 'assistant').length === 1 && !jc.messages.at(-1).meta.stopped, JSON.stringify(s?.jobs)); ok('queue stops when empty', (await api('/status')).jobs.on === false);
  await api('/jobs/remove', { finished: true }); ok('finished jobs cleared', (await api('/status')).jobs.list.length === 0);
  ok('bad job refused', (await api('/jobs', { prompt: '', model: Q }).catch(x => x.status)) === 400); await api('/prefs', { clearCache: true }); ok('saved reading cleared', kv() === 0, kv());
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); if (process.env.KEEP) { console.log(`Open http://127.0.0.1:${PORT}`); await new Promise(() => {}); }
} catch (e) { console.error(e); bad++; } finally { app.kill('SIGTERM'); far.kill(); await sleep(900); rmSync(dir, { recursive: true, force: true }); process.exitCode = bad ? 1 : 0; }
