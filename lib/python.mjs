// Calculations in Python with the libraries in requirements.txt, in a locked-down process: no network, no writing, no other programs,
// and it can read only the attached files and the folder chosen for the chat.
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, realpathSync, existsSync, readdirSync, mkdtempSync, symlinkSync, rmSync } from 'node:fs'; import { homedir, tmpdir } from 'node:os'; import { dirname, basename, join } from 'node:path';
import { promisify } from 'node:util';
import { DATA } from './store.mjs';
const sh = promisify(execFile), HOME = homedir(), PY = fileURLToPath(new URL('./py/', import.meta.url)), RUN = PY + 'run.py', FONTS = DATA + '/matplotlib';
export const PHYS = JSON.parse(readFileSync(new URL('../public/phys.js', import.meta.url), 'utf8').match(/\/\*json\*\/([\s\S]*)\/\*end\*\//)[1]);
const OWN = fileURLToPath(new URL('../python/bin/python3', import.meta.url)), MEMO = DATA + '/python.json';
const PROBE = `import sys,json
o=[]
for m in ("numpy","scipy.optimize","pandas"):
  try: __import__(m); o.append(m.split(".")[0])
  except Exception: pass
print(json.dumps([sys.executable,sys.prefix,sys.base_prefix]+o))`;
const VALUE = { numpy: 1, scipy: 2, pandas: 1 };
async function probe(p) {
  try { const [, a, b, ...mods] = JSON.parse((await sh(p, ['-I', '-B', '-c', PROBE], { timeout: 40000 })).stdout.trim().split('\n').pop()); return { exe: p, roots: [...new Set([a, b, realpathSync(a), realpathSync(b), dirname(realpathSync(p))])], mods }; } catch { return null; }
}
// The app's own Python (app/python) if there is one, else the most complete one found on this Mac. The libraries are really loaded, since an
// installed SciPy can be broken by a system update. The choice is remembered, because the first test takes a few seconds.
export const python = (async () => {
  if (process.env.CHAT_PYTHON) return probe(process.env.CHAT_PYTHON);
  try { const m = JSON.parse(readFileSync(MEMO, 'utf8')); if (existsSync(m.exe) && (m.exe === OWN || !existsSync(OWN)) && Date.now() - m.at < 7 * 864e5) return m; } catch {}
  const dirs = d => { try { return readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => `${d}/${x.name}`); } catch { return []; } };
  const places = [OWN, ...dirs(HOME + '/.pyenv/versions').reverse().map(d => d + '/bin/python'), ...dirs(HOME).flatMap(d => ['bin', 'python/bin', 'venv/bin', '.venv/bin'].map(b => `${d}/${b}/python`)), '/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].filter(existsSync);
  let best = null; for (const p of places) { const x = await probe(p), v = y => (y?.mods || []).reduce((n, m) => n + VALUE[m], 0); if (x?.mods.includes('numpy') && v(x) > v(best)) best = x; if (v(best) === 4) break; }
  if (best) writeFileSync(MEMO, JSON.stringify({ ...best, at: Date.now() })); return best;
})();
// matplotlib keeps a list of the fonts on this Mac. Making it takes some seconds and needs to write, so it is made here, outside the locked-down process.
const plots = { MPLCONFIGDIR: FONTS, MATPLOTLIBRC: PY + 'matplotlibrc' };
const fonts = python.then(async p => { if (!p) return; mkdirSync(FONTS, { recursive: true }); if (!readdirSync(FONTS).some(f => f.startsWith('fontlist'))) await sh(p.exe, ['-I', '-B', '-c', 'import matplotlib.font_manager'], { env: { ...process.env, ...plots, MPLBACKEND: 'agg' }, timeout: 90000 }); }).catch(() => {}); // no matplotlib: the chat draws simple charts itself
const parents = p => { const o = []; for (let d = dirname(p); d !== '/'; d = dirname(d)) o.push(d); return o; };
// Hidden files and files that look like keys or passwords stay closed to the code, too, wherever they are in the folder.
const any = w => [...w].map(c => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c)).join(''), closed = f => { const at = `^${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(.*/)?`; return [`${at}\\.[^/]`, `${at}[^/]*(${['password', 'credential', 'secret', 'token'].map(any).join('|')})[^/]*$`, `${at}[^/]*\\.(${['pem', 'key', 'p12', 'pfx', 'kdbx'].map(any).join('|')})$`, `${at}${any('id_')}[a-zA-Z0-9]+$`].map(r => `(regex #"${r.replace(/"/g, '.')}")`).join(' '); };
// Starts the locked-in Python. Nothing it does can reach the network, change a file or start a program.
async function launch(files, folder) {
  const py = await python; if (!py) return null;
  await fonts;
  // Each run gets a folder of its own with links to the attached files, so that open('scan.csv'), np.loadtxt or Path all find them.
  const here = folder || mkdtempSync(join(realpathSync(tmpdir()), 'chat-run-')), tidy = () => { if (!folder) rmSync(here, { recursive: true, force: true }); };
  if (!folder) for (const [n, f] of Object.entries(files)) for (const [k, at] of typeof f === 'string' ? [[n, f]] : Object.entries(f).map(([s, x]) => [`${n}.${s}.csv`, x])) try { symlinkSync(at, join(here, basename(k))); } catch {}
  const leaves = Object.values(files).flatMap(f => (typeof f === 'string' ? [f] : Object.values(f))), trees = [...py.roots, here, FONTS, realpathSync(FONTS), ...[PY, realpathSync(PY)].map(d => d.replace(/\/$/, '')), ...(folder ? [folder, realpathSync(folder)] : [])], one = [...leaves.flatMap(f => [f, realpathSync(f)]), RUN];
  const up = [...new Set([...trees, ...one].flatMap(parents))], defs = [], ref = (v, i, k) => { defs.push('-D', `${k}${i}=${v}`); return `(param "${k}${i}")`; };
  const profile = `(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (literal "/dev/null"))(deny process-fork)(deny process-exec*)(allow process-exec* ${[py.exe, ...py.roots].map((v, i) => `(subpath ${ref(v, i, 'X')})`).join(' ')})(deny mach-lookup)(deny appleevent-send)(deny signal)(allow signal (target self))
(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders") (subpath "/Network"))
(allow file-read* ${[...trees.map((v, i) => `(subpath ${ref(v, i, 'T')})`), ...one.map((v, i) => `(literal ${ref(v, i, 'F')})`)].join(' ')})
(allow file-read-metadata ${up.map((v, i) => `(literal ${ref(v, i, 'P')})`).join(' ')})${folder ? `\n(deny file-read* ${[...new Set([folder, realpathSync(folder)])].map(closed).join(' ')})\n(allow file-read* ${py.roots.map((v, i) => `(subpath ${ref(v, i, 'R')})`).join(' ')})` : ''}`;
  const c = spawn('/usr/bin/sandbox-exec', [...defs, '-p', profile, py.exe, '-I', '-B', RUN], { cwd: here, env: { ...plots, HOME: FONTS, LANG: 'en_GB.UTF-8', OPENBLAS_NUM_THREADS: '2', VECLIB_MAXIMUM_THREADS: '2' }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
  c.stdin.on('error', () => {}); c.on('error', () => {}); c.once('close', tidy); return c;
}
// Collects what one run prints and shows, and stops it when it takes too long or too much memory. Resolves with { out, raw, why, good }.
const listen = (c, { seconds, signal, id = null }) => new Promise(done => {
  let out = '', raw = '', why = null, over = false; const add = d => { if (out.length < 40000 || id) out += d; look(); }, kill = w => { why ??= w; c.kill('SIGKILL'); };
  const t = setTimeout(() => kill(`Stopped after ${seconds} seconds.`), seconds * 1000), ab = () => kill('Stopped.');
  const mem = setInterval(async () => { try { if (+(await sh('/bin/ps', ['-o', 'rss=', '-p', String(c.pid)])).stdout > 2.5e6) kill('Stopped: it used more than 2.5 GB of memory.'); } catch {} }, 700);
  const finish = good => { if (over) return; over = true; clearTimeout(t); clearInterval(mem); signal?.removeEventListener('abort', ab); c.stdout.off('data', add); c.stderr.off('data', add); c.stdio[3].off('data', more); c.off('close', closed); c.off('error', fail); done({ out, raw, why, good }); };
  // In a session the end of a run is announced on both channels.
  const look = () => { if (!id) return; const m = out.match(new RegExp(`\\x1e${id} ([01])\\n`)); if (m && raw.includes(`{"end": "${id}"}`)) { out = out.replace(m[0], ''); finish(m[1] === '1'); } };
  const more = d => { if (raw.length < 12e6 || id) raw += d; look(); }, closed = code => { if (id) why ??= 'Python stopped.'; finish(!code && !why); };
  const fail = e => add(e.message); signal?.addEventListener('abort', ab, { once: true }); if (signal?.aborted) ab();
  for (const s of [c.stdout, c.stderr, c.stdio[3]]) s.setEncoding('utf8'); c.stdout.on('data', add); c.stderr.on('data', add); c.stdio[3].on('data', more); c.on('error', fail); c.on('close', closed);
});
// What the model reads about a run, and what the page shows.
const LOOK = "[Above is your figure. The user has not seen it yet. Draw it once more, with look and replace set to true, if any labels overlap, if a third or more of it is empty, or if something is cut off or missing; also when that seems minor. Otherwise go on: it is shown with your answer.]";
function report({ out, raw, why, good }, steps, limit, draft) {
  const all = raw.split('\n').filter(Boolean).flatMap(l => { try { const x = JSON.parse(l); return x.end ? [] : [x]; } catch { return []; } }), saved = [...new Map(all.filter(c => c.file).map(c => [c.file, c])).values()].slice(0, 6), charts = all.filter(c => !c.file).slice(0, 6), pictures = good ? charts.flatMap(({ seen, alt }) => (seen ? [{ ...seen, alt }] : [])).slice(-2) : [], see = draft && pictures.length > 0, bad = !good, n = bad ? 0 : charts.length; // a run that failed shows no half-finished charts
  const said = out.trim().slice(0, limit) + (out.trim().length > limit ? '\n[…]' : ''), kinds = new Set(charts.map(c => (c.table ? 'table' : c.tex ? 'formula' : 'chart'))), kind = kinds.size === 1 ? [...kinds][0] : 'result', note = see ? LOOK : n ? `[${n > 1 ? `${n} ${kind}s are` : `The ${kind} is`} ${kind === 'table' ? `already on the user's screen. ${steps ? 'Do not write the table again' : 'Your answer: one short sentence, no table'}.]` : `now shown to the user. Do not ${kind === 'chart' ? 'draw' : 'write'} ${n > 1 ? 'them' : 'it'} again.${kind === 'chart' ? ' The user can open the code that made it, so write no code in your answer. Describe only what that code did.' : ''}]`}` : charts.length ? `[No ${kind} was shown because the run failed.]` : '';
  const files = saved.length ? (bad ? '[No file was saved because the run failed.]' : `[The user can now download ${saved.map(c => c.file).join(', ')} from the chat.]`) : '';
  return { text: [said, why, note, files].filter(Boolean).join('\n') || '(no output; use print)', failed: bad, charts: bad ? [] : [...charts.map(({ seen, ...c }) => c), ...saved], ...(pictures.length && { pictures }), ...(see && { draft: true }) };
}
// Work in a folder keeps one Python per answer, so that a step can use the variables of the step before. It ends with the answer.
const sessions = new Map(); let count = 0;
export function endSession(id) { const s = sessions.get(id); sessions.delete(id); s?.then(x => x.c?.kill('SIGKILL')).catch(() => {}); }
async function inSession(id, code, { files, folder, signal, seconds, pictures }) {
  const last = await sessions.get(id)?.catch(() => null), key = JSON.stringify(files), again = last && last.key === key && last.c.exitCode == null && !last.c.signalCode; if (last && !again) last.c.kill('SIGKILL');
  const c = again ? last.c : await launch(files, folder); if (!c) return null; const n = String(++count) + 'x', heard = listen(c, { seconds, signal, id: n });
  c.stdin.write(JSON.stringify({ code: String(code), id: n, session: true, pictures, ...(!again && { files, folder, phys: PHYS }) }) + '\n'); const r = await heard;
  return { c, key, r: r.why ? { ...r, why: r.why + ' Its variables are gone: load the data again.' } : r };
}
export async function runPython(code, { files = {}, folder = null, signal, seconds = 30, steps = false, limit = 4000, session = null, pictures = false, draft = false } = {}) {
  const none = { text: 'No Python with NumPy was found on this Mac.', failed: true, charts: [] };
  if (session) { const s = inSession(session, code, { files, folder, signal, seconds, pictures }); sessions.set(session, s); const x = await s; return x ? report(x.r, steps, limit, draft) : none; }
  const c = await launch(files, folder); if (!c) return none; const heard = listen(c, { seconds, signal });
  c.stdin.end(JSON.stringify({ code: String(code), files, folder, phys: PHYS, pictures }) + '\n'); return report(await heard, steps, limit, draft);
}
