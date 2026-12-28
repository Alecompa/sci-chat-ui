// The tools the model can call. Each returns { text } for the model and { label, sources } for the interface.
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs'; import { pathToFileURL } from 'node:url';
import { ROOT, MODELS } from './profiles.mjs';
import { docs, settings } from './store.mjs';
import { page, UA, decode } from './net.mjs';
import { fullText, dataFiles, isPdf, pagePicture, PARTS } from './docs.mjs';
import { runPython } from './python.mjs'; import * as folders from './folders.mjs';
import { searchZotero } from './zotero.mjs';

// Built-in tools are described in tools/builtin.json: change the wording there, or take an entry out to switch that tool off.
// Your own tools are the other .mjs files in tools/ (names beginning with _ are ignored); see tools/_example-decay.mjs.
const OWN = new Map(), BUILTIN = ['web_search', 'search_papers', 'open_page', 'search_documents', 'read_document', 'run_python', 'look_at_page', 'look_at_files'], here = process.env.CHAT_TOOLS || ROOT + 'tools/';
const spec = ({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } });
for (const f of readdirSync(here).filter(f => f.endsWith('.mjs') && !/^[_.]/.test(f)).sort()) try {
  const t = (await import(pathToFileURL(here + f).href)).default; if (!/^[a-z][a-z0-9_]{1,40}$/.test(t?.name) || !t.description || typeof t.run !== 'function') throw Error('it needs a name (small letters, digits and _), a description and a run function');
  if (BUILTIN.includes(t.name) || OWN.has(t.name)) throw Error(`there is already a tool called ${t.name}`); OWN.set(t.name, { parameters: { type: 'object', properties: {} }, ...t });
} catch (e) { console.error(`tools/${f} was left out: ${e.message}`); }
export const TOOLS = [...JSON.parse(readFileSync(here + 'builtin.json', 'utf8')).filter(t => BUILTIN.includes(t.name)), ...OWN.values()].map(spec);
// look_at_files comes last and only in chats with a folder, so that other chats do not have to read about it.
// look_at_page is offered only to a model that can see.
// A model that can see may ask for a draft of its figure; the two extra settings for that are in tools/builtin.json, too.
const EYES = JSON.parse(readFileSync(here + 'builtin.json', 'utf8')).find(t => t.name === 'run_python')?.pictures;
const seeing = t => (t.function.name !== 'run_python' || !EYES ? t : { ...t, function: { ...t.function, parameters: { ...t.function.parameters, properties: { ...t.function.parameters.properties, ...EYES } } } });
export const toolsFor = (model, folder = null, eyes = false) => { const only = MODELS[model]?.tools; const look = t => t.function.name === 'look_at_files'; return [...TOOLS.filter(t => !look(t) && (eyes || t.function.name !== 'look_at_page') && (!only || only.includes(t.function.name))).map(t => (eyes ? seeing(t) : t)), ...(folder ? TOOLS.filter(look) : [])]; };
export const labels = Object.fromEntries([...OWN.values()].map(t => [t.name, { done: t.done || 'Used ' + t.name, doing: t.doing || 'Using ' + t.name }]));
const clip = (s, tokens) => { const n = Math.round(tokens * 3.6); return s.length > n ? s.slice(0, n).trimEnd() + ' […]' : s; };
const wait = (signal, ms) => AbortSignal.any([signal, AbortSignal.timeout(ms)].filter(Boolean));

async function mcp(url, name, args, headers, signal) {
  const r = await fetch(url, { method: 'POST', signal: wait(signal, 15000), headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': UA, ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const t = await r.text();
  if (!r.ok) throw Error('HTTP ' + r.status);
  const line = t.trimStart().startsWith('{') ? t : (t.split('\n').filter(l => l.startsWith('data:')).pop() || '').slice(5);
  const res = JSON.parse(line).result;
  if (!res || res.isError) throw Error(res?._meta?.['ai.exa/rateLimited'] ? 'free limit reached' : 'search failed');
  return res.content.map(c => c.text || '').join('\n');
}
const engines = {
  async exa(query, signal) {
    const key = settings.get('exaKey');
    const t = await mcp('https://mcp.exa.ai/mcp', 'web_search_exa', { query, objective: query, numResults: 6 }, key ? { 'x-api-key': key } : {}, signal);
    return t.split(/\n---\n/).map(b => ({ title: b.match(/Title: (.*)/)?.[1], url: b.match(/URL: (\S+)/)?.[1], date: b.match(/Published: (\d{4}-\d\d-\d\d)/)?.[1], text: (b.split(/Highlights:|Text:/)[1] || '').trim() }));
  },
  async parallel(query, signal) {
    const t = await mcp('https://search.parallel.ai/mcp', 'web_search', { objective: query, search_queries: [query] }, {}, signal);
    return JSON.parse(t).results.map(r => ({ title: r.title, url: r.url, date: r.publish_date, text: (r.excerpts || []).join(' ') }));
  },
  async wikipedia(query, signal) {
    const r = await fetch('https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=5&srsearch=' + encodeURIComponent(query), { signal: wait(signal, 8000), headers: { 'User-Agent': UA } });
    return (await r.json()).query.search.map(h => ({ title: h.title + ' (Wikipedia)', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(h.title.replace(/ /g, '_')), date: h.timestamp?.slice(0, 10), text: decode(h.snippet.replace(/<[^>]+>/g, '')) }));
  },
};
async function web(query, budget, signal) {
  for (const name of ['exa', 'parallel', 'wikipedia']) {
    try {
      const hits = (await engines[name](query, signal)).filter(h => /^https?:/.test(h.url || '')).slice(0, 6);
      if (hits.length) return { via: name, text: list(hits, budget), sources: hits.map(h => ({ title: h.title || h.url, url: h.url })) };
    } catch (e) { if (signal?.aborted) throw e; }
  }
  return { text: 'Web search is not reachable right now. Tell the user, and answer from your own knowledge only if you say so.', failed: true };
}
const list = (hits, budget) => hits.map((h, i) => `${i + 1}. ${h.title || h.url}${h.date ? ` (${h.date})` : ''}${h.info ? '\n' + h.info : ''}\n${h.url}\n${clip((h.text || '').replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1').replace(/\s+/g, ' '), budget / hits.length - 40)}`).join('\n\n');

// Words of a title or query in one common form, so that "$^{12}$C(α, γ)$^{16}$O", "12C(alpha,gamma)16O" and "C-12" can be compared.
const plain = t => String(t || '').replace(/\\(alpha|beta|gamma)/g, '$1').replace(/<[^>]+>/g, '').replace(/[$^{}_\\]/g, '').replace(/α/g, 'alpha').replace(/β/g, 'beta').replace(/γ/g, 'gamma').replace(/[⁰¹²³⁴-⁹]/g, c => '0123456789'['⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)]).toLowerCase().replace(/alphagamma/g, 'alpha gamma').replace(/\b([a-z]{1,2})[- ]?(\d{1,3})\b/g, '$2$1');
const bag = t => new Set(plain(t).match(/[a-z0-9]+/g) || []), FILLER = new Set('a an the of in on for and or to at with by from recent latest new newest paper papers article articles study studies review reaction reactions'.split(' '));
const SYNTAX = /(^|\s)(a|t|au|ti|j|k|doi|eprint|find|refersto|citedby|date|topcite)(\s*:|\s+\S.*\band\b|\s+[A-Z])/;
async function inspire(q, signal) {
  const r = await fetch(`https://inspirehep.net/api/literature?size=6&fields=titles,authors.full_name,author_count,publication_info,abstracts,arxiv_eprints,dois,citation_count,earliest_date&q=${encodeURIComponent(q)}`, { signal: wait(signal, 5000), headers: { 'User-Agent': UA } });
  return (await r.json()).hits.hits.map(({ id, metadata: m }) => {
    const a = (m.authors || []).map(x => x.full_name), pub = m.publication_info?.[0] || {}, ax = m.arxiv_eprints?.[0]?.value, doi = m.dois?.[0]?.value;
    return { doi, title: m.titles?.[0]?.title, date: m.earliest_date, url: ax ? `https://arxiv.org/abs/${ax}` : doi ? `https://doi.org/${doi}` : `https://inspirehep.net/literature/${id}`,
      info: [a.length > 3 ? a[0] + ' et al.' : a.join('; '), [pub.journal_title, pub.journal_volume, pub.artid || pub.page_start, pub.year && `(${pub.year})`].filter(Boolean).join(' '), doi && 'doi:' + doi, `${m.citation_count || 0} citations`].filter(Boolean).join(' | '), text: m.abstracts?.[0]?.value?.replace(/<[^>]+>/g, '') };
  });
}
async function openalex(q, since, signal) {
  const r = await fetch(`https://api.openalex.org/works?per-page=8&search=${encodeURIComponent(plain(q).replace(/[^a-z0-9 -]/g, ' '))}&filter=type:article|preprint|review${since ? `,from_publication_date:${since}-01-01` : ''}&select=title,publication_date,doi,abstract_inverted_index,authorships,primary_location,biblio,cited_by_count,id`, { signal: wait(signal, 6000), headers: { 'User-Agent': UA } });
  return ((await r.json()).results || []).map(w => {
    const a = (w.authorships || []).map(x => x.author?.display_name).filter(Boolean), b = w.biblio || {}, t = []; for (const [k, at] of Object.entries(w.abstract_inverted_index || {})) for (const n of at) t[n] = k;
    return { doi: w.doi?.replace('https://doi.org/', ''), title: w.title?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' '), date: w.publication_date, url: w.doi || w.primary_location?.landing_page_url || w.id, info: [a.length > 3 ? a[0] + ' et al.' : a.join('; '), [w.primary_location?.source?.display_name, b.volume, b.first_page].filter(Boolean).join(' '), w.doi && 'doi:' + w.doi.replace('https://doi.org/', ''), `${w.cited_by_count || 0} citations`].filter(Boolean).join(' | '), text: t.join(' ').slice(0, 3000) };
  });
}
async function papers(query, newest, budget, signal) {
  const since = newest ? new Date().getFullYear() - 3 : 0, coded = SYNTAX.test(query), want = [...bag(query)].filter(w => !FILLER.has(w)), quiet = p => p.catch(e => { if (signal?.aborted) throw e; return []; });
  const free = coded ? query.replace(/(^|\s)(a|t|au|ti|j|k|and|find)(?=\s)/g, ' ').replace(/\b(date|topcite|refersto|citedby)\S*\s*\S*/g, ' ') : query;
  let [a, b] = await Promise.all([quiet(inspire(query + (newest && !/\bdate\b/.test(query) ? ` and date > ${since - 1}` : ''), signal)), quiet(openalex(free, since, signal))]);
  // Best match first: how many of the words asked for are in the title (counted twice) and the abstract. Among equals, the newer paper when asked for new ones.
  const seen = new Set(), score = h => { const t = bag(h.title), x = bag(h.text); return want.length ? want.reduce((n, w) => n + (t.has(w) ? 2 : 0) + (x.has(w) ? 1 : 0), 0) / (3 * want.length) : 0; };
  let hits = [...a, ...b].filter(h => { const k = h.doi?.toLowerCase() || plain(h.title); return h.title && !seen.has(k) && !seen.has(plain(h.title)) && seen.add(k) && seen.add(plain(h.title)); }).map((h, i) => ({ ...h, s: score(h) + (coded && a.includes(h) ? 1 : 0), i }));
  hits.sort((x, y) => (newest ? Math.round((y.s - x.s) * 4) || String(y.date).localeCompare(String(x.date)) : y.s - x.s || x.i - y.i)); hits = hits.slice(0, 6);
  if (!hits.length) try {
    const words = query.replace(/[^\p{L}\p{N} -]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 8).map(w => 'all:' + w).join(' AND ');
    const x = await (await fetch(`https://export.arxiv.org/api/query?max_results=6&sortBy=${newest ? 'submittedDate' : 'relevance'}&search_query=${encodeURIComponent(words)}`, { signal: wait(signal, 12000), headers: { 'User-Agent': UA } })).text();
    hits = [...x.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => { const g = t => decode((e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] || '').replace(/\s+/g, ' ').trim()); return { title: g('title'), url: g('id').replace('http:', 'https:').replace(/v\d+$/, ''), date: g('published').slice(0, 10), info: [...e.matchAll(/<name>(.*?)<\/name>/g)].map(m => m[1]).slice(0, 3).join('; '), text: g('summary') }; });
  } catch (e) { if (signal?.aborted) throw e; }
  // The best three with (nearly) whole abstracts, so that no page has to be opened; the others by title.
  const top = hits.slice(0, 3), more = hits.slice(3).map((h, i) => `${i + 4}. ${h.title}${h.date ? ` (${h.date})` : ''}\n${h.url}`).join('\n');
  return hits.length ? { text: list(top, Math.max(1000, budget * 0.9)) + (more ? '\n\nAlso found:\n' + more : ''), sources: hits.map(h => ({ title: h.title, url: h.url })) } : { text: 'No papers found. Try fewer or different key words.' };
}

async function library(query, newest, { web: on, budget, signal }) {
  const own = searchZotero(query).filter(h => !newest || +String(h.date).match(/\d{4}/)?.[0] >= new Date().getFullYear() - 3), seen = new Set(own.map(h => h.url));
  if (!on) return own.length ? { text: list(own, budget), sources: own.map(h => ({ title: h.title, url: h.url })).filter(h => h.url), via: 'zotero' } : { text: "Nothing in the user's Zotero library, and web access is off for this message.", off: true };
  const r = await papers(query, newest, own.length ? budget * 0.7 : budget, signal); if (!own.length) return r;
  return { ...r, text: `From the user's Zotero library:\n${list(own, budget * 0.3)}\n\nFrom OpenAlex, INSPIRE or arXiv:\n${r.text}`, sources: [...own.map(h => ({ title: h.title, url: h.url })).filter(h => h.url), ...(r.sources || []).filter(x => !seen.has(x.url))] };
}
// Only links the user or a search already produced, or well-known reference sites, can be opened,
// so a page or document cannot trick the model into sending private text out inside a made-up link.
const KNOWN = /(^|\.)(arxiv\.org|doi\.org|wikipedia\.org|inspirehep\.net|ncbi\.nlm\.nih\.gov|iaea\.org|nndc\.bnl\.gov)$/;
async function open({ url, find = '' }, { seen, budget, signal }) {
  url = String(url || '').trim();
  let host; try { host = new URL(url).hostname; } catch { return { text: 'That is not a full link.' }; }
  if (!KNOWN.test(host) && !seen(url)) return { text: 'That link did not come from a search or from the user, so it was not opened. Search first, then use a link from the results.' };
  try {
    const p = await page(url, wait(signal, 25000));
    return { text: `${p.title}\n${p.url}\n\n${best(p.text, find, budget)}`, sources: [{ title: p.title && p.title !== 'PDF' ? p.title : url, url: p.url }] };
  } catch (e) { if (signal?.aborted) throw e; return { text: 'Could not read the page: ' + e.message, failed: true }; }
}
function best(text, find, budget) {
  const max = budget * 3.6;
  if (text.length <= max) return text;
  const words = [...new Set((find.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []))], parts = [];
  for (let i = 0; i < text.length; i += 900) parts.push(text.slice(i, i + 1000));
  const low = parts.map(t => t.toLowerCase()), idf = words.map(w => Math.log(1 + parts.length / (1 + low.filter(t => t.includes(w)).length)));
  const score = low.map((t, i) => words.reduce((s, w, k) => s + (t.includes(w) ? idf[k] * (1 + Math.min(3, t.split(w).length - 2) * 0.2) : 0), 0) + (i === 0 ? 0.6 : 0));
  const keep = score.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, Math.max(1, Math.floor(max / 1000))).map(x => x[1]).sort((a, b) => a - b);
  return keep.map((i, k) => (k && keep[k - 1] !== i - 1 ? '\n[…]\n' : '') + parts[i].slice(0, keep[k + 1] === i + 1 ? 900 : 1000)).join('') + `\n\n(Selected passages; the full page is ${text.length} characters.)`;
}
export const passages = (ids, query, budget, folder = null) => {
  const names = {}; let left = budget * 3.6; const out = [];
  for (const h of docs.search(ids, query, 12, folder)) { if (h.text.length > left) break; left -= h.text.length; const d = (names[h.doc] ??= docs.get(h.doc)); out.push(`[${d.name}, ${d.unit} ${h.page}]\n${h.text}`); }
  return out.join('\n\n');
};
function findDoc(document, { docIds, folder }, fits = () => true) {
  const all = docIds.map(docs.get).filter(d => d && fits(d)), want = String(document || '').toLowerCase(), near = folder && want ? docs.named(folder, String(document)) : null;
  const d = all.find(x => x.name.toLowerCase() === want) || all.find(x => want && (x.name.toLowerCase().includes(want) || want.includes(x.name.toLowerCase()))) || (near && fits(near) ? near : null) || (all.length === 1 && !folder ? all[0] : null);
  if (!d && folder) return { none: 'No file with that name. Files: ' + [...all.map(x => x.name), ...docs.inFolder(folder).filter(fits).map(x => x.name)].slice(0, 80).join(', ') };
  return d ? { d } : { none: all.length ? 'No document with that name. Attached: ' + all.map(x => x.name).join(', ') : 'No documents are attached to this chat.' };
}
// Lets a model that can see look at a page of a PDF: the text of a PDF says nothing about its figures. "views" counts down over one answer.
async function lookAtPage({ document, page = 1, part }, ctx) {
  if (!ctx.eyes) return { text: 'You cannot see pictures. You have only the text of the document: say that you cannot see its figures.', label: String(document || ''), failed: true };
  const { d, none } = findDoc(document, ctx, isPdf); if (!d) return { text: none.replace('No documents are', 'No PDF is'), label: String(document || ''), failed: true };
  const n = parseInt(String(page).match(/\d+/)?.[0] ?? 1); if (!(n >= 1 && n <= d.npages)) return { text: `${d.name} has ${d.npages} pages; there is no page ${n}.`, label: d.name, failed: true };
  if (ctx.views && ctx.views.left-- <= 0) return { text: 'You have looked at enough pages for this answer. Answer now with what you have seen, and say what is still unclear.', label: `more pages of ${d.name}`, failed: true };
  const w = String(part || '').toLowerCase().replace(/[-_ ]+/g, ' ').trim(), where = PARTS[w] ? w : '', p = await pagePicture(d, n, where), label = `${d.name}, page ${n}${where ? ` (${where})` : ''}`;
  return { text: `[Above is page ${n} of "${d.name}"${where ? `, ${where} part` : ''}. Values read off a plot are estimates: say "about". ${where ? 'If something is still unclear, say so.' : 'If labels or numbers are too small to be sure, look at a part of the page.'} If the figure or table you need is not here, look at the right page.]`, label, pictures: [{ ...p, alt: label }], looked: true };
}
function readDoc({ document = '', pages = '1' }, { docIds, budget, folder }) {
  const { d, none } = findDoc(document, { docIds, folder }); if (!d) return { text: none };
  const [a, b] = String(pages).match(/\d+/g)?.map(Number) || [1], from = Math.min(Math.max(1, a), d.npages), to = Math.min(d.npages, Math.max(from, b || from));
  let out = '', i = from;
  for (; i <= to; i++) { const t = `[${d.unit} ${i}]\n${d.pages[i - 1]}\n\n`; if (out && (out.length + t.length) / 3.6 > budget * 2) break; out += t; }
  return { text: clip(out, budget * 2) + (i <= to ? `\n(Stopped before ${d.unit} ${i} to save space; ask for it separately.)` : '') + `\n(${d.name} has ${d.npages} ${d.unit}s.)`, label: `${d.name}, ${d.unit} ${from}${i - 1 > from ? '–' + (i - 1) : ''}` };
}
// The folder that all these files have in common, as "runs/" or "".
const shared = l => { const p = l[0].name.split('/').slice(0, -1); while (p.length && !l.every(f => f.name.startsWith(p.join('/') + '/'))) p.pop(); return p.length ? p.join('/') + '/' : ''; };
// Lists the files of the folder, or shows what is inside one of them.
async function lookAt(want, { folder, budget, signal }) {
  if (!folder) return { text: 'No folder is chosen for this chat.', failed: true };
  const l = folders.match(folder, want), all = !String(want || '').trim() || /[*?]/.test(want), name = String(want || '');
  if (!l.length) return { text: `No file matches "${name}". Files:\n${folders.lines(folders.list(folder), budget * 2)}`, label: name, failed: true };
  if (l.length > 1 || all) return { text: `${l.length} file${l.length > 1 ? 's' : ''}:\n${folders.lines(l).length > budget * 3 ? folders.overview(l, budget * 3, shared(l)) : folders.lines(l)}`, label: all && l.length === folders.list(folder).length ? 'the folder' : `${l.length} files` };
  const [f] = l, d = f.doc && docs.get(f.doc); if (d && !d.tables && !/\.(csv|tsv|dat|asc|tab|out|xy)$/i.test(f.name) && !/ rows: /.test(f.about)) { const r = readDoc({ document: d.name, pages: '1-2' }, { docIds: [], budget: budget * 0.7, folder }); return { ...r, label: f.name }; }
  const r = await runPython(`look(${JSON.stringify(f.name)})`, { folder, files: d?.tables ? dataFiles([d]) : {}, signal, seconds: 40 }); return { text: `${f.name}: ${r.text}`, failed: r.failed, label: f.name };
}
// Kept only so that chats from the first version, which used JavaScript for calculations, can still be continued.
const PROFILE = '(version 1)(allow default)(deny network*)(deny file-write*)(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp"))(deny process-fork)';
const RUNNER = 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=(0,eval)(s);Promise.resolve(r).then(v=>{if(v!==undefined)console.log(v)})})';
const runJs = ({ code = '' }, { signal }) => new Promise(done => {
  const c = spawn('/usr/bin/sandbox-exec', ['-p', PROFILE, process.execPath, '--permission', '--max-old-space-size=256', '-e', RUNNER], { cwd: '/', env: {}, stdio: 'pipe' });
  let out = '', end = null; const add = d => { if (out.length < 20000) out += d; };
  const kill = why => { end = why; c.kill('SIGKILL'); }, t = setTimeout(() => kill('Stopped after 8 seconds.'), 8000), ab = () => kill('Stopped.');
  signal?.addEventListener('abort', ab, { once: true });
  c.stdout.on('data', add); c.stderr.on('data', add); c.stdin.on('error', () => {}); c.on('error', e => add(e.message));
  c.on('close', code => { clearTimeout(t); signal?.removeEventListener('abort', ab); if (code) out = out.replace(/\n\s+at [^\n]*/g, '').replace(/\n+Node\.js v.*/s, ''); done({ text: clip((out.trim() || '(no output; use console.log)') + (end ? '\n' + end : ''), 1000), failed: !!code || !!end }); });
  c.stdin.end(String(code));
});
export async function run(name, args, ctx) {
  const offline = { text: 'Web access is switched off for this message. Answer without it, and say if the answer may be out of date.', off: true };
  switch (name) {
    case 'web_search': return ctx.web ? { label: args.query, ...(await web(String(args.query || ''), ctx.budget, ctx.signal)) } : offline;
    case 'search_papers': return { label: args.query, ...(await library(String(args.query || ''), args.newest, ctx)) };
    case 'open_page': return ctx.web ? { label: args.url, ...(await open(args, ctx)) } : offline;
    case 'search_documents': return { label: args.query, text: ctx.docIds.length || ctx.folder ? passages(ctx.docIds, String(args.query || ''), ctx.budget, ctx.folder) || 'Nothing matched. Try other words, or read_document.' : 'No documents are attached to this chat.' };
    case 'read_document': return { label: args.document, ...readDoc(args, ctx) };
    case 'look_at_page': return lookAtPage(args, ctx);
    case 'look_at_files': return lookAt(args.file, ctx);
    case 'run_python': return { label: 'Calculation', ...(await runPython(args.code || '', { files: { ...(ctx.folder && dataFiles(docs.inFolder(ctx.folder).filter(d => d.tables))), ...dataFiles(ctx.docIds.map(docs.get).filter(Boolean)) }, folder: ctx.folder, signal: ctx.signal, pictures: ctx.eyes, draft: ctx.eyes && ctx.draft && args.look === true, ...(ctx.folder && { steps: true, seconds: 60, session: ctx.session }) })) };
    case 'run_js': return { label: 'Calculation', ...(await runJs(args, ctx)) };
    default: {
      const t = OWN.get(name); if (!t) return { text: 'There is no tool called ' + name, failed: true }; if (t.web && !ctx.web) return offline;
      const r = await t.run(args, { signal: ctx.signal, web: ctx.web, budget: ctx.budget }), o = typeof r === 'string' ? { text: r } : { ...r, text: String(r?.text ?? JSON.stringify(r)) };
      return { label: String(Object.values(args)[0] ?? ''), ...o, text: clip(o.text, ctx.budget || 1000) };
    }
  }
}
export { fullText };
