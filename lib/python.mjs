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
export async function runPython(code, { files = {}, folder = null, signal, seconds = 30 } = {}) {
  const py = await python; if (!py) return { text: 'No Python with NumPy was found on this Mac.', failed: true, charts: [] };
  await fonts;
  // Each run gets a folder of its own with links to the attached files, so that open('scan.csv'), np.loadtxt or Path all find them.
  const here = folder || mkdtempSync(join(realpathSync(tmpdir()), 'chat-run-')), tidy = () => { if (!folder) rmSync(here, { recursive: true, force: true }); };
  if (!folder) for (const [n, f] of Object.entries(files)) for (const [k, at] of typeof f === 'string' ? [[n, f]] : Object.entries(f).map(([s, x]) => [`${n}.${s}.csv`, x])) try { symlinkSync(at, join(here, basename(k))); } catch {}
  const leaves = Object.values(files).flatMap(f => (typeof f === 'string' ? [f] : Object.values(f))), trees = [...py.roots, here, FONTS, realpathSync(FONTS), ...[PY, realpathSync(PY)].map(d => d.replace(/\/$/, '')), ...(folder ? [folder, realpathSync(folder)] : [])], one = [...leaves.flatMap(f => [f, realpathSync(f)]), RUN];
  const up = [...new Set([...trees, ...one].flatMap(parents))], defs = [], ref = (v, i, k) => { defs.push('-D', `${k}${i}=${v}`); return `(param "${k}${i}")`; };
  const profile = `(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (literal "/dev/null"))(deny process-fork)(deny process-exec*)(allow process-exec* ${[py.exe, ...py.roots].map((v, i) => `(subpath ${ref(v, i, 'X')})`).join(' ')})(deny mach-lookup)(deny appleevent-send)(deny signal)(allow signal (target self))
(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders") (subpath "/Network"))
(allow file-read* ${[...trees.map((v, i) => `(subpath ${ref(v, i, 'T')})`), ...one.map((v, i) => `(literal ${ref(v, i, 'F')})`)].join(' ')})
(allow file-read-metadata ${up.map((v, i) => `(literal ${ref(v, i, 'P')})`).join(' ')})`;
  return new Promise(done => {
    const c = spawn('/usr/bin/sandbox-exec', [...defs, '-p', profile, py.exe, '-I', '-B', RUN], { cwd: here, env: { ...plots, HOME: FONTS, LANG: 'en_GB.UTF-8', OPENBLAS_NUM_THREADS: '2', VECLIB_MAXIMUM_THREADS: '2' }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    let out = '', raw = '', why = null; const add = d => { if (out.length < 30000) out += d; }, kill = w => { why ??= w; c.kill('SIGKILL'); };
    const t = setTimeout(() => kill(`Stopped after ${seconds} seconds.`), seconds * 1000), ab = () => kill('Stopped.');
    const mem = setInterval(async () => { try { if (+(await sh('/bin/ps', ['-o', 'rss=', '-p', String(c.pid)])).stdout > 2.5e6) kill('Stopped: it used more than 2.5 GB of memory.'); } catch {} }, 700);
    signal?.addEventListener('abort', ab, { once: true });
    c.stdout.on('data', add); c.stderr.on('data', add); c.stdio[3].on('data', d => { if (raw.length < 12e6) raw += d; }); c.stdin.on('error', () => {}); c.on('error', e => add(e.message));
    c.on('close', code => {
      clearTimeout(t); clearInterval(mem); tidy(); signal?.removeEventListener('abort', ab);
      const charts = raw.split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }).slice(0, 6), bad = !!code || !!why, n = bad ? 0 : charts.length; // a run that failed shows no half-finished charts
      const said = out.trim().slice(0, 4000) + (out.trim().length > 4000 ? '\n[…]' : ''), kinds = new Set(charts.map(c => (c.table ? 'table' : c.tex ? 'formula' : 'chart'))), kind = kinds.size === 1 ? [...kinds][0] : 'result', note = n ? `[${n > 1 ? `${n} ${kind}s are` : `The ${kind} is`} ${kind === 'table' ? `already on the user's screen. Your answer: one short sentence, no table.]` : `now shown to the user. Do not ${kind === 'chart' ? 'draw' : 'write'} ${n > 1 ? 'them' : 'it'} again.${kind === 'chart' ? ' The user can open the code that made it, so write no code in your answer. Describe only what that code did.' : ''}]`}` : charts.length ? `[No ${kind} was shown because the run failed.]` : '';
      done({ text: [said, why, note].filter(Boolean).join('\n') || '(no output; use print)', failed: bad, charts: bad ? [] : charts });
    });
    c.stdin.end(JSON.stringify({ code: String(code), files, folder, phys: PHYS }));
  });
}
