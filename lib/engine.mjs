// Starts, stops and watches the engine. Two kinds: llama.cpp, started through the profile's start.sh and with all features, and any other
// server with an OpenAI-style address ("type": "openai"), which may be started by a script or already be running somewhere.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync } from 'node:fs';
import { settings, DATA } from './store.mjs';
import { MODELS, DEFAULT, DIR, config } from './profiles.mjs';
export { MODELS };
const sh = promisify(execFile), sleep = ms => new Promise(r => setTimeout(r, ms));
export const PORT = +(process.env.ENGINE_PORT || 8080), URL_ = `http://127.0.0.1:${PORT}`;
// Where the engine keeps what it has read (see cache.mjs). An engine started outside the app cannot use it unless CHAT_CACHE says where.
export const CACHE = process.env.CHAT_CACHE || DATA + '/cache';
export const SIZES = config.contextSizes;
const s = { status: 'off', model: null, ctx: 0, pid: 0, ours: false, loadMs: 0, startedAt: 0, error: null, mem: 0, free: 0, vision: false };
let asked = null; // whether the running engine was started to see pictures; null when it was started elsewhere
let child = null, log = [], onReady = () => {}, job = Promise.resolve();
export const whenReady = f => (onReady = f);
export const state = () => ({ ...s, log: s.status === 'error' ? log.slice(-12) : undefined });
export const chosen = () => { const m = settings.get('model'); return MODELS[m] ? m : DEFAULT; };
export const context = () => settings.get('ctx', config.context);
export const pictures = () => settings.get('pictures', false); // the switch in the engine menu
export const other = m => MODELS[m]?.engine.type === 'openai'; // not llama.cpp: no saved reading, no exact token counts
export const chatUrl = m => (other(m) ? MODELS[m].engine.url : URL_ + '/v1') + '/chat/completions';
// The key for a paid or shared server stays in an environment variable (for example in local.env); the profile only names it.
export const auth = m => { const k = process.env[MODELS[m]?.engine.keyEnv || '']; return k ? { Authorization: 'Bearer ' + k } : {}; };
const answers = async m => { try { return (await fetch(MODELS[m].engine.url + '/models', { headers: auth(m), signal: AbortSignal.timeout(3000) })).ok; } catch { return false; } };

async function probe() {
  try {
    const r = await fetch(URL_ + '/props', { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const j = await r.json();
    return { model: j.model_alias, ctx: j.default_generation_settings?.n_ctx || 0, vision: !!j.modalities?.vision };
  } catch { return null; }
}
async function portPid() {
  try {
    const pid = +(await sh('/usr/sbin/lsof', ['-nP', `-iTCP:${PORT}`, '-sTCP:LISTEN', '-t'])).stdout.trim().split('\n')[0];
    const cmd = (await sh('/bin/ps', ['-o', 'comm=', '-p', String(pid)])).stdout;
    return /llama-server/.test(cmd) ? pid : -1;
  } catch { return 0; }
}
export async function watch() {
  try { s.free = +(await sh('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_level'])).stdout; } catch {}
  if (s.pid) try { s.mem = +(await sh('/bin/ps', ['-o', 'rss=', '-p', String(s.pid)])).stdout * 1024; } catch { s.mem = 0; }
  if (s.status === 'starting' || s.status === 'stopping') return;
  if (s.status === 'ready' && other(s.model)) { const m = s.model; if (!(await answers(m)) && !(await answers(m)) && s.model === m && s.status === 'ready') Object.assign(s, { status: 'off', pid: 0, mem: 0, model: null }); return; }
  const p = await probe();
  if (s.status === 'starting' || s.status === 'stopping') return;
  if (p && s.status !== 'ready') { // an engine started from the terminal
    const pid = await portPid();
    if (pid > 0) { Object.assign(s, { status: 'ready', ...p, pid, ours: false, error: null, loadMs: 0 }); asked = null; onReady(); }
  } else if (!p && s.status === 'ready' && !(s.pid && alive(s.pid))) Object.assign(s, { status: 'off', pid: 0, mem: 0, model: null });
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const queue = f => (job = job.catch(() => {}).then(f));

async function halt() {
  if (!s.pid) { Object.assign(s, { status: 'off', model: null }); return; }
  s.status = 'stopping';
  const pid = s.pid;
  try { process.kill(pid, 'SIGTERM'); } catch {}
  for (let i = 0; i < 60 && alive(pid); i++) await sleep(150);
  if (alive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch {} await sleep(400); }
  child = null; Object.assign(s, { status: 'off', pid: 0, mem: 0, model: null, ours: false, vision: false });
}
export const stop = () => queue(halt);
// remember: false leaves the chat's own model and context size as they were.
export const start = (model, ctx, remember = true) => queue(async () => {
  if (!MODELS[model]) throw Error('Unknown model');
  ctx = SIZES.includes(ctx) ? ctx : context(); const own = MODELS[model].engine, far = other(model), size = (far && own.context) || ctx, v = MODELS[model].vision, see = !!v && (far || (pictures() && size <= (v.maxContext || Infinity)));
  if (remember) { settings.set('model', model); settings.set('ctx', ctx); }
  if (s.status === 'ready' && s.model === model && s.ctx === size && (asked ?? s.vision) === see) return;
  await halt(); asked = see; s.vision = far && see;
  if (far && !own.start) { // a server that somebody else runs
    Object.assign(s, { status: 'starting', model, ctx: size, error: null, ours: false, startedAt: Date.now() });
    if (await answers(model)) { Object.assign(s, { status: 'ready', loadMs: 0, pid: 0 }); onReady(); return; }
    log = []; Object.assign(s, { status: 'error', error: `Nothing answers at ${own.url}. Start that server first.` }); throw Error(s.error);
  }
  const taken = !far && (await portPid());
  if (taken) { Object.assign(s, { status: 'error', error: `Port ${PORT} is in use by another program.` }); throw Error(s.error); }
  mkdirSync(CACHE, { recursive: true, mode: 0o700 }); log = []; const t = Date.now();
  Object.assign(s, { status: 'starting', model, ctx: size, error: null, ours: true, startedAt: t });
  const c = (child = spawn(`${DIR}${model}/${own.start}`, far ? [] : ['--slot-save-path', CACHE + '/'], { cwd: `${DIR}${model}`, env: { ...process.env, CTX: String(size), PORT: String(PORT), VISION: see ? '1' : '' }, stdio: ['ignore', 'pipe', 'pipe'] }));
  s.pid = c.pid || 0;
  let dead = false;
  const keep = d => { log.push(...String(d).split('\n').filter(Boolean)); if (log.length > 200) log = log.slice(-200); };
  c.stdout.on('data', keep); c.stderr.on('data', keep); c.on('error', e => { dead = true; keep(e.message); });
  c.on('exit', code => { dead = true; if (child === c && s.status !== 'stopping') Object.assign(s, { status: 'error', pid: 0, mem: 0, error: `The engine stopped unexpectedly (exit ${code ?? 'signal'}).` }); });
  while (!dead && Date.now() - t < 240000) {
    await sleep(250);
    if (far) { if (await answers(model)) { Object.assign(s, { status: 'ready', loadMs: Date.now() - t }); onReady(); return; } continue; }
    try { if ((await fetch(URL_ + '/health', { signal: AbortSignal.timeout(1500) })).ok) { const p = await probe(); Object.assign(s, { status: 'ready', loadMs: Date.now() - t, ctx: p?.ctx || ctx, vision: !!p?.vision }); onReady(); return; } } catch {}
  }
  if (!dead) await halt();
  Object.assign(s, { status: 'error', error: s.error || 'The engine did not become ready within 4 minutes.' });
  throw Error(s.error);
});
export const stopOwn = async () => { if (s.ours && s.pid) await halt(); };
