// The chat loop. The prompt only ever grows at the end, so llama.cpp can reuse everything it has already read.
import { chats, messages, docs, settings, projects } from './store.mjs';
import * as engine from './engine.mjs';
import { toolsFor as offered, run as runTool, passages } from './tools.mjs';
import { estimate, fullText, imageUrl, imageTokens, isPdf } from './docs.mjs';
import { customOf, sysOf, plain, tuned } from './custom.mjs';
import { systemPrompt, extras, field, intent, material, today, review as reviewPrompt, summary as summaryPrompt } from './prompts.mjs';
import * as cache from './cache.mjs';
import * as folders from './folders.mjs';
import { endSession } from './python.mjs'; import * as check from './check.mjs'; import { prompt } from './profiles.mjs';
const MODELS = engine.MODELS, MAX_ROUNDS = 6;
// In a chat with a folder: more steps, but none is repeated, and a nearly full context ends the work while there is room for the answer.
const FULL = 0.78;
const err = async r => { let j; try { j = await r.json(); } catch {} const m = j?.error?.message || `Engine error ${r.status}`; return Object.assign(Error(/context|exceed/i.test(m) && r.status === 400 ? 'This chat no longer fits in the context. Summarise it to carry on, or start a new chat.' : m), { full: /context|exceed/i.test(m) }); };

// Text that goes to the model for a user message: documents first (so they can be read ahead while the user types), then the question.
export function compose(text, attached, model, { web = true, first = false, project = null, folder = null, day = null, custom = null, past = null } = {}) {
  const lim = MODELS[model].inline, reads = !custom || custom.tools.includes('read_document'), bare = plain(custom); let head = '', tail = '';
  for (const { id, mode } of attached) {
    const d = docs.get(id); if (!d) continue;
    if (d.image) { if (d.tokens) head += `<picture_text name="${d.name}" note="Text recognised in the picture. It may contain errors.">\n${d.pages.join('\n')}\n</picture_text>\n\n`; continue; }
    const whole = mode === 'full' || (mode !== 'search' && d.tokens <= lim);
    head += whole ? `<document name="${d.name}" ${d.unit}s="${d.npages}">\n${fullText(d)}\n</document>\n\n`
      : `<document name="${d.name}" ${d.unit}s="${d.npages}" note="Too long to include. This is the start${reads ? '; use search_documents and read_document for the rest' : ''}.">\n${d.pages.join('\n').slice(0, 1500)}\n</document>\n\n`;
    if (!whole && text) { const p = passages([id], text, MODELS[model].results); if (p) tail += `\n\nPassages from ${d.name} that match the question:\n${p}`; }
  }
  if (!text) return { head, sent: head, tail };
  const notes = [first && project?.instructions && `[Instructions for the project "${project.name}": ${project.instructions}]`, folder && folders.describe(folder, sees(model), bare), ...(bare ? [] : [extras(text, past || {}), day && `[Today is ${day}; do not mention it unless it matters.]`, !web && '[Web access is off for this message.]'])].filter(Boolean);
  return { head, tail, sent: head + text + tail + (notes.length ? '\n\n' + notes.join('\n') : '') };
}
// --- pictures: a model that can see gets the picture itself; any other only learns that there is one ---
const sees = model => { const s = engine.state(); return s.status === 'ready' && s.model === model && !!s.vision; };
const picturesOf = list => (list || []).map(x => docs.get(x.id)).filter(d => d?.image);
function withPictures(pics, text, model, bare) {
  if (!pics.length) return text; const names = pics.map(d => `"${d.name}"`).join(', '), many = pics.length > 1;
  if (!sees(model)) return `[Attached picture${many ? 's' : ''}: ${names}. You cannot see ${many ? 'them' : 'it'}, only the text recognised in ${many ? 'them' : 'it'}, if any is given below. If the question needs the picture itself, say that you cannot see it and do not guess.]\n\n${text}`;
  const out = pics.flatMap(d => { try { return [{ type: 'image_url', image_url: { url: imageUrl(d) } }]; } catch { return []; } });
  return [...out, { type: 'text', text: bare ? text : `[Picture${many ? 's, in this order' : ''}: ${names}. ${prompt('picture')}]\n\n${text}` }];
}
// A reviewer that cannot see must not call an answer wrong for describing the picture.
const forReview = (pics, text, model) => (!pics.length || sees(model) ? withPictures(pics, text, model) : `[The question is about ${pics.length > 1 ? 'pictures' : 'a picture'}. The assistant could look at ${pics.length > 1 ? 'them' : 'it'}; you cannot. What it read off a picture is not a mistake and not a guess: do not list it as a problem. Check only the rest: calculations, units, facts and contradictions. If you find nothing wrong there, the answer looks right; add one sentence that you could not check the picture itself.]\n\n${text}`);
const wordsOf = c => (typeof c === 'string' ? c : c.map(p => p.text || '').join('')), weight = m => estimate(wordsOf(m.content)) + (Array.isArray(m.content) ? 900 * (m.content.length - 1) : 0);
// --- figures the model drew: it can look at a draft before the user sees it, and the newest figure goes with the next question ---
const toolsFor = (model, folder, c) => { const l = offered(model, folder, sees(model)).filter(t => !c || c.tools.includes(t.function.name)); return l.length ? l : undefined; }, DRAFTS = 2, SLOW = 1500; // SLOW: most thinking (in tokens) for one step in a folder, about a minute
const VIEWS = 4; // most pages of a PDF that the model may look at for one answer
const png = p => ({ type: 'image_url', image_url: { url: p.jpg ? 'data:image/jpeg;base64,' + p.jpg : 'data:image/png;base64,' + p.png } }), size = p => Math.ceil(p.w / 32) * Math.ceil(p.h / 32) + 2;
const drawn = (m, model) => (sees(model) ? (m.role === 'tool' ? (m.meta.looked ? m.meta.pictures || [] : []) : m.meta.figure ? [m.meta.figure] : []) : []);
function withFigure(m, content, model) {
  const p = drawn(m, model); if (!p.length) return m.meta.name === 'look_at_page' && m.meta.pictures ? `[A model that can see looked at ${m.meta.label} here. You cannot see it.]` : content; const parts = typeof content === 'string' ? [{ type: 'text', text: content }] : content, said = parts.at(-1).text;
  return [...p.map(png), ...parts.slice(0, -1), { type: 'text', text: (m.role === 'tool' ? '' : `[${parts.length > 1 ? 'The first picture' : 'The picture'} is the figure you drew last, as the user sees it. Read numbers off the data, not off the picture.]\n\n`) + said }];
}
// The newest figure of the last answer, unless the model has seen it already.
function fresh(chat, model) {
  if (!chat || !sees(model)) return null; const all = messages.list(chat.id), at = all.findLastIndex(m => m.role === 'user'), m = all.slice(at + 1).findLast(m => m.role === 'tool' && m.meta.pictures?.length && m.meta.charts?.length); if (!m || m.meta.looked || m.seq <= chat.summary_seq) return null;
  return { ...m.meta.pictures.at(-1), id: 'fig' + m.seq };
}
// Whether the model will see pictures when it answers; it may not be loaded yet.
const willSee = model => { const s = engine.state(), v = MODELS[model]?.vision; return s.status === 'ready' && s.model === model ? !!s.vision : !!v && (!!engine.other(model) || (engine.pictures() && engine.context() <= (v.maxContext || Infinity))); };
const allPictures = m => [...(m?.meta.figure ? [m.meta.figure] : []), ...picturesOf(m?.meta.docs)];
// Adds a user message with everything the model needs next to it.
export function addMessage(chatId, text, attached, model, web, brief) {
  const chat = chats.get(chatId), before = messages.list(chatId), first = !before.some(m => m.role === 'user'), project = chat.project ? projects.get(chat.project) : null, day = today(), last = before.findLast(m => m.meta.day)?.meta.day, figure = fresh(chat, model), custom = customOf(chat), kept = before.filter(m => m.seq > (chat.summary_seq || 0) && m.role !== 'review');
  const past = { told: kept.some(m => m.role === 'user' && m.sent?.includes('[How to write a live snippet')), wrote: /```(html|svg)/.test(kept.findLast(m => m.role === 'assistant' && m.content)?.content || ''), material: !!(attached.length || chat.folder), pdf: '' };
  if ([...attached.map(d => d.id), ...chatDocs(chatId), ...(project?.docs || [])].some(id => isPdf(docs.get(id))) || (chat.folder && docs.inFolder(chat.folder).some(isPdf))) past.pdf = !willSee(model) ? 'unseen' : !custom || custom.tools.includes('look_at_page') ? 'seen' : '';
  const { head, tail, sent } = compose(text, attached, model, { web, first, project, folder: chat.folder && before.findLast(m => m.meta.folder)?.meta.folder !== chat.folder ? chat.folder : null, day: day === last ? null : day, custom, past });
  const empty = chat.folder && !plain(custom) && before.slice(before.findLastIndex(m => m.role === 'user')).some(m => m.meta.name === 'run_python') ? '\n\n[Python starts empty again: load the data you need.]' : ''; // else the first step fails on a variable of the last answer
  return messages.add(chatId, { role: 'user', content: text, sent: sent + empty, meta: { docs: attached.map(d => ({ ...brief(docs.get(d.id)), mode: d.mode })), web, day, ...(chat.folder && { folder: chat.folder }), ...(figure && { figure }), ...(first && head && !picturesOf(attached).length && { head: head.length }), ...(tail && { tail: tail.length }) } });
}
export function build(chat, model, c = customOf(chat)) {
  const sys = sysOf(model, c), out = sys ? [{ role: 'system', content: sys }] : [];
  if (chat?.summary) out.push({ role: 'user', content: 'Summary of our conversation so far:\n\n' + chat.summary }, { role: 'assistant', content: 'Understood. I will continue from there.' });
  if (chat) for (const m of messages.list(chat.id)) {
    if (m.seq <= chat.summary_seq || m.role === 'review') continue;
    if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.tool_call_id, content: withFigure(m, m.sent ?? m.content, model) });
    else if (m.role === 'user') out.push({ role: 'user', content: withFigure(m, withPictures(picturesOf(m.meta.docs), m.sent ?? m.content, model, plain(c)), model) });
    else if (m.meta.stopped) out.push({ role: 'assistant', content: (m.content ? m.content + '\n\n' : '') + '[Stopped by the user.]' }); // a broken-off thought is not carried along
    else if (m.content || m.reasoning || m.tool_calls) out.push({ role: 'assistant', content: m.content || '', ...(m.reasoning && { reasoning_content: m.reasoning }), ...(m.tool_calls && { tool_calls: m.tool_calls }) });
  }
  return out;
}
// --- what fills the context, by kind, for the coloured bar ---
const KINDS = ['system', 'docs', 'user', 'model', 'tools'];
function pieces(chat) {
  const o = { notes: '', docs: '', user: '', model: chat?.summary || '', think: '', tools: '' };
  if (chat) for (const m of messages.list(chat.id)) {
    if (m.seq <= chat.summary_seq || m.role === 'review') continue; const sent = m.sent ?? m.content ?? '';
    if (m.role === 'tool') o.tools += sent;
    else if (m.role === 'user') {
      const i = Math.max(0, sent.indexOf(m.content)), rest = sent.slice(i + m.content.length), n = m.meta.tail ?? (rest.startsWith('\n\nPassages from ') ? rest.length : 0);
      o.docs += sent.slice(0, i) + rest.slice(0, n); o.user += m.content; o.notes += rest.slice(n);
    } else { o.model += m.content || ''; o.think += m.meta.stopped ? '' : m.reasoning || ''; for (const c of m.tool_calls || []) o.tools += c.function.name + c.function.arguments; }
  }
  return o;
}
// Makes the parts add up to the total that the engine reports. Earlier thinking counts only as far as there is room for it, since some
// models drop it from the conversation; the rest of the difference (message markers) is shared out.
function fit(c, used, extra = 0) {
  const s = { system: c.system + c.notes, docs: c.docs, user: c.user, model: c.model + extra, tools: c.tools }, sum = () => KINDS.reduce((n, k) => n + s[k], 0);
  if (!used) { s.model += c.think; return s; }
  s.model += Math.max(0, Math.min(c.think, used - sum())); const free = sum() - s.system, k = free > 0 ? Math.max(0, used - s.system) / free : 1;
  for (const x of KINDS) if (x !== 'system') s[x] = Math.round(s[x] * k); if (free <= 0 || used < s.system) s.system = used; return s;
}
// What the pictures take up, when the model gets to see them.
const seen = (chat, model) => (chat && sees(model) ? messages.list(chat.id).filter(m => m.role === 'user' && m.seq > chat.summary_seq).flatMap(m => picturesOf(m.meta.docs)).reduce((n, d) => n + imageTokens(d), 0) : 0);
const seenOwn = (chat, model) => (chat ? messages.list(chat.id).filter(m => m.seq > chat.summary_seq).flatMap(m => drawn(m, model)).reduce((n, p) => n + size(p), 0) : 0);
const rough = (chat, model) => { const own = customOf(chat), p = pieces(chat), c = { system: estimate(sysOf(model, own) + (JSON.stringify(toolsFor(model, chat?.folder, own)) || '')) }; for (const k in p) c[k] = estimate(p[k]); c.docs += seen(chat, model); c.tools += seenOwn(chat, model); return c; };
async function exact(chat, model, extra) {
  const c = rough(chat, model); if (engine.other(model)) return c;
  const p = pieces(chat), [sys, ...n] = await Promise.all([cache.systemLength(sysOf(model, customOf(chat)), extra), ...Object.keys(p).map(k => cache.count(p[k]))]);
  if (sys) c.system = sys; Object.keys(p).forEach((k, i) => (c[k] = n[i] == null ? c[k] : n[i] + (k === 'docs' ? seen(chat, model) : k === 'tools' ? seenOwn(chat, model) : 0))); return c;
}
export function split(id) {
  const chat = id && chats.get(id), s = engine.state(), model = MODELS[s.model] ? s.model : engine.chosen(); if (!chat) return null;
  const last = messages.list(id).findLast(m => m.role === 'assistant' && m.meta.stats?.split); return last && last.seq > chat.summary_seq && last.meta.stats.split ? last.meta.stats.split : fit(rough(chat, model), chat.used);
}
let sysNow = { key: '', n: 0 }; // length of the instructions for the model in use
export function systemTokens() {
  const s = engine.state(), model = MODELS[s.model] ? s.model : engine.chosen(), text = systemPrompt(model), key = s.pid + model + text; if (key === sysNow.key) return sysNow.n;
  sysNow = { key, n: settings.get('sys:' + model, 0) || estimate(text + (JSON.stringify(toolsFor(model)) || '')) };
  if (s.status === 'ready' && s.model === model && !engine.other(model)) cache.systemLength(text, { tools: toolsFor(model), ...thinking(model, effortFor(model)) }).then(n => { if (n) { settings.set('sys:' + model, n); if (sysNow.key === key) sysNow.n = n; } });
  return sysNow.n;
}
export const chatDocs = id => [...new Set(messages.list(id).flatMap(m => (m.meta.docs || []).map(d => d.id)))].filter(d => docs.get(d));
const effortFor = (model, e) => (MODELS[model]?.efforts.includes(e) ? e : MODELS[model]?.effort || 'low');
// Per model, from its profile: sampling, upper limits on thinking (in tokens, so a reply never spends its whole allowance before answering),
// and values for the engine's chat template (an empty date keeps yesterday's saved reading valid; the date goes with the message instead).
const calm = model => MODELS[model]?.sampling || {};
const thinking = (model, e) => { const p = MODELS[model] || {}; return { reasoning_effort: e, ...(p.template && { chat_template_kwargs: p.template }), ...(p.thinking?.[e] && { thinking_budget_tokens: p.thinking[e] }) }; };
const LLAMA = { return_progress: true, timings_per_token: true, cache_prompt: true };
// Other servers get only standard fields, plus whatever "request" in the profile adds.
function forOther({ chat_template_kwargs, thinking_budget_tokens, reasoning_effort, ...body }) {
  const p = MODELS[body.model]; return { ...body, model: p.engine.model || body.model, ...(p.efforts.length > 1 && reasoning_effort !== 'off' && { reasoning_effort }), ...p.request };
}
async function* complete(body, signal) {
  if (!engine.other(body.model)) { yield* stream(engine.chatUrl(body.model), {}, { ...LLAMA, ...body, ...MODELS[body.model]?.request }, signal); return; }
  // These report no speeds, so they are measured here; the token count is an estimate until the server sends its own at the end.
  const t0 = Date.now(), read = body.messages.reduce((n, m) => n + weight({ content: m.content || '' }), 0) + estimate(JSON.stringify(body.tools || '')); let first = 0, n = 0;
  for await (const j of stream(engine.chatUrl(body.model), engine.auth(body.model), forOther(body), signal)) {
    for (const c of j.choices || []) { const d = c.delta; if (d?.reasoning && !d.reasoning_content) d.reasoning_content = d.reasoning; if (d?.content || d?.reasoning_content || d?.tool_calls) { first ||= Date.now(); n++; } }
    const u = j.usage; yield { ...j, ...(first && { timings: { predicted_n: u?.completion_tokens || n, predicted_ms: Math.max(1, Date.now() - first), prompt_n: u?.prompt_tokens || read, prompt_ms: first - t0, cache_n: 0 } }) };
  }
}
async function* stream(url, headers, body, signal) {
  const r = await fetch(url, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ stream: true, stream_options: { include_usage: true }, ...body }) });
  if (!r.ok) throw await err(r);
  let buf = ''; const dec = new TextDecoder();
  for await (const c of r.body) {
    buf += dec.decode(c, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (l.startsWith('data: ') && l !== 'data: [DONE]') { const j = JSON.parse(l.slice(6)); if (j.error) throw Error(j.error.message || 'Engine error'); yield j; }
    }
  }
}

// --- read-ahead: fill the engine's cache before the user presses send ---
let ahead = null, lastAhead = '', holds = null, looked = '';
// holds: the chat whose text the engine has at the moment, and which engine that was. looked: pictures it has already taken in for a message that is not sent yet.
const start = c => (c ? JSON.stringify([c.system, c.tools, c.notes]) : ''); // the custom start of a prompt
const lookKey = (effort, list, c) => [engine.state().pid, effort, start(c), ...list.map(d => d.id)].join('|');
const mark = id => `${id}|${engine.state().pid}|${start(customOf(chats.get(id)))}`;
const stopAhead = async () => { if (ahead) { ahead.ac.abort(); await ahead.done; } };
// The start of a chat that is worth keeping on disk: the instructions, plus the documents of its first message.
function opening(chat, model, docsText = '', c = customOf(chat)) {
  const m = chat && !chat.summary && messages.list(chat.id).find(x => x.role === 'user'), head = m ? (m.meta.head ? (m.sent || '').slice(0, m.meta.head) : '') : docsText;
  return [sysOf(model, c), head.replace(/\s+$/, '')];
}
export async function readAhead({ chatId, attached = [], effort, folder, custom }) {
  const s = engine.state(); if (s.status !== 'ready' || !MODELS[s.model] || active || engine.other(s.model)) return;
  const chat = chatId && chats.get(chatId), c = chat ? customOf(chat) : custom?.on ? custom : null, at = folder === undefined ? chat?.folder : folder, docsText = attached.length ? compose('', attached, s.model, { custom: c }).sent : ''; effort = effortFor(s.model, effort); const figure = fresh(chat, s.model), pics = [...(figure ? [figure] : []), ...picturesOf(attached)];
  const msgs = build(chat, s.model, c), base = +!!sysOf(s.model, c), empty = msgs.length === base; if (!empty || docsText || pics.length) msgs.push({ role: 'user', content: withFigure({ meta: { figure } }, withPictures(picturesOf(attached), docsText || (figure ? '' : 'Hi'), s.model, plain(c)), s.model) });
  const key = [s.pid, effort, start(c), chatId, !!at, msgs.length, docsText.length, attached.map(d => d.id + d.mode).join(), figure?.id].join('|');
  if (key === lastAhead || msgs.reduce((n, m) => n + weight(m), 0) > s.ctx * 0.9) return;
  await stopAhead(); if (active) return;
  lastAhead = key; looked = '';
  const ac = new AbortController(), me = (ahead = { ac, look: pics.length && (empty ? '' : chatId + '|') + lookKey(effort, pics, c) });
  me.done = (async () => {
    try {
      const extra = { tools: toolsFor(s.model, at, c), ...thinking(s.model, effort) }; let how = null;
      if (empty || holds !== mark(chatId)) { holds = null; how = await cache.prime(...opening(chat, s.model, pics.length ? '' : docsText, c), extra, { signal: ac.signal }); }
      if (pics.length && sees(s.model) && (await cache.look(msgs, extra, ac.signal))) { if (empty) looked = lookKey(effort, pics, c); else holds = mark(chatId); }
      else if (!empty || !how || pics.length) { if (msgs.length === base) msgs.push({ role: 'user', content: 'Hi' }); cache.touched(); for await (const _ of complete({ model: s.model, messages: msgs, ...extra, max_tokens: 1 }, ac.signal)); holds = chatId ? mark(chatId) : null; }
    } catch { lastAhead = ''; cache.touched(); }
    if (ahead === me) ahead = null;
  })();
}

// --- replies: one at a time, kept on the server so a reload or a switch of chat loses nothing ---
const runs = new Map(); let active = null, line = Promise.resolve();
export const running = () => [...runs.keys()];
export const getRun = id => runs.get(id);
export function subscribe(id, send) {
  const r = runs.get(id); if (!r) { send('idle', {}); return () => {}; }
  send('snapshot', r.view); r.subs.add(send); return () => r.subs.delete(send);
}
export const stop = id => runs.get(id)?.ac.abort();
// A message for an answer that is still being written. It is delivered after the running tool call, or at the end of the answer;
// with `now`, a thought or a half-written text is broken off for it. Without text, the waiting messages are taken back.
export function steer(id, { text = '', now = false } = {}) {
  const r = runs.get(id); if (!r || r.view.kind !== 'reply' || r.over) throw Object.assign(Error('The answer has just finished.'), { status: 409 });
  if (String(text).trim()) r.view.notes.push(String(text).trim()); else if (!now) r.view.notes.length = 0;
  r.emit('notes', r.view.notes); if (now && r.view.notes.length) { r.cut = true; r.gen?.abort(); }
}
function open(chatId, kind) {
  if (runs.has(chatId)) throw Object.assign(Error('A reply is already being written in this chat.'), { status: 409 });
  const r = { ac: new AbortController(), subs: new Set(), view: { kind, phase: 'waiting', content: '', reasoning: '', steps: [], stats: {}, notes: [] } };
  r.emit = (t, d) => { for (const f of r.subs) f(t, d); };
  r.phase = (phase, extra = {}) => { Object.assign(r.view, { phase, progress: null }, extra); r.emit('phase', { phase, ...extra }); };
  runs.set(chatId, r); return r;
}
export function reply(chatId, opts) {
  const r = open(chatId, opts.review ? 'review' : 'reply'); if (opts.review) r.view.by = opts.model;
  return (line = line.then(() => (opts.review ? review : work)(chatId, r, opts)).catch(e => console.error(e)));
}
async function ensureEngine(r, model) {
  const s = engine.state(), want = MODELS[model] ? model : engine.chosen();
  if (s.status === 'ready' && s.model === want) return want;
  if (s.status === 'ready' && !MODELS[s.model]) throw Error(`Port ${engine.PORT} is serving another model (${s.model}). Stop it first.`);
  r.phase('loading', { model: want }); await engine.start(want, engine.context(), !r.view.by && !r.job);
  return want;
}
async function work(chatId, r, { model, effort, web, job }) {
  r.job = job;
  const t0 = Date.now(), v = r.view, st = v.stats; let saved = null, tEngine = 0, draft = null;
  Object.assign(st, { out: 0, read: 0, cached: 0, genMs: 0, readMs: 0, toolMs: 0 }); active = r;
  const save = extra => (saved = messages.add(chatId, { role: 'assistant', content: v.content, reasoning: v.reasoning, ...extra }));
  try {
    if (r.ac.signal.aborted) throw Error('aborted');
    // Pictures that are being taken in for exactly this message are worth waiting for.
    const its = messages.list(chatId).filter(m => m.role !== 'review'); if (ahead?.look && engine.state().model === model && ahead.look === (its.length === 1 ? '' : chatId + '|') + lookKey(effortFor(model, effort), allPictures(its.at(-1)), customOf(chats.get(chatId)))) { r.phase('reading'); await Promise.race([ahead.done, new Promise(z => r.ac.signal.addEventListener('abort', z, { once: true }))]); }
    await stopAhead(); lastAhead = '';
    model = await ensureEngine(r, model); tEngine = Date.now() - t0; if (tEngine < 50) tEngine = 0;
    st.model = model; effort = effortFor(model, effort);
    let t1 = Date.now(); const here = chats.get(chatId), own = customOf(here), docIds = [...new Set([...chatDocs(chatId), ...(here.project ? projects.get(here.project)?.docs || [] : [])])], extra = { max_tokens: 12000, tools: toolsFor(model, here.folder, own), ...thinking(model, effort), ...calm(model), ...(here.folder && MODELS[model].thinking?.[effort] > SLOW && { thinking_budget_tokens: SLOW }), ...tuned(model, own) }, most = here.folder ? folders.STEPS : MAX_ROUNDS, did = new Set(); let ended = 0, looks = 0, views = { left: VIEWS };
    // The figure that only the model has seen so far. It is shown with the answer, or dropped for a better version.
    const drop = () => { draft.step.charts = draft.step.draft = undefined; draft.step.redrawn = true; messages.meta(draft.seq, { charts: undefined, draft: undefined, redrawn: true }); draft = null; r.emit('steps', v.steps); };
    const settle = (r.settle = () => { if (!draft) return; draft.step.draft = undefined; messages.meta(draft.seq, { draft: undefined }); draft = null; r.emit('steps', v.steps); });
    // A model that drafts the whole translation or rewrite while thinking, and then writes it again, gets a small allowance for it ("rewriteThinking").
    const quick = MODELS[model].rewriteThinking; if (quick && !own && effort === 'low') { const q = messages.list(chatId).findLast(m => m.role === 'user')?.content || '', w = intent(q); if (w.rewrite && !w.shorten) extra.thinking_budget_tokens = w.translate ? quick.translate : quick.rewrite; else if (w.shorten && q.length < 400) extra.thinking_budget_tokens = quick.shortenBrief; }
    if (here.folder) await Promise.race([folders.index(here.folder), new Promise(z => setTimeout(z, 1500))]);
    const sent = messages.list(chatId).filter(m => m.role !== 'review'), ready = looked && sent.length === 1 && looked === lookKey(effort, allPictures(sent[0]), own); looked = '';
    if (holds !== mark(chatId) && !ready) {
      r.phase('reading'); holds = null;
      st.reopened = (await cache.prime(...opening(here, model), extra, { signal: r.ac.signal, progress: g => { v.progress = { total: g.total - g.cache, done: g.processed - g.cache, ms: g.time_ms, all: g.total }; r.emit('progress', v.progress); st.read = g.processed - g.cache; st.readMs = g.time_ms; } }).catch(e => { if (r.ac.signal.aborted) throw e; return null; })) === 'restored';
    }
    cache.touched(); holds = mark(chatId);
    const clear = () => { v.content = v.reasoning = ''; r.emit('clear', {}); };
    // Messages sent meanwhile become the user's next words; the steps start anew.
    const deliver = () => {
      r.cut = false; if (!v.notes.length) return false; settle();
      for (const text of v.notes.splice(0)) { const m = messages.add(chatId, { role: 'user', content: text, sent: compose(text, [], model, { web, custom: own }).sent + (plain(own) ? '' : '\n\n[Sent while you were working. Follow it from here on.]'), meta: { docs: [], web, steer: true, ...(here.folder && { folder: here.folder }) } }); v.steps.push({ role: 'user', content: text, seq: m.seq, steps: [] }); }
      r.emit('notes', v.notes); r.emit('steps', v.steps); did.clear(); ended = looks = 0; views = { left: VIEWS }; return true;
    };
    for (let round = 0; ; round++) {
      if (r.ac.signal.aborted) throw Error('aborted');
      if (r.cut && deliver()) round = 0;
      const chat = chats.get(chatId), msgs = build(chat, model), calls = [], ctx = engine.state().ctx; let tm, usage, fin, wrote = 0, base = { out: st.out, genMs: st.genMs, readMs: st.readMs, read: st.read };
      let share = rough(chat, model); exact(chat, model, extra).then(x => (share = x)).catch(() => {});
      r.phase('reading'); r.gen = new AbortController();
      try { for await (const j of complete({ model, messages: msgs, ...extra }, AbortSignal.any([r.ac.signal, r.gen.signal]))) {
        if (j.prompt_progress) { const g = j.prompt_progress; v.progress = { total: g.total - g.cache, done: g.processed - g.cache, ms: g.time_ms, all: g.total }; r.emit('progress', v.progress); }
        usage = j.usage || usage; tm = j.timings || tm;
        for (const c of j.choices || []) {
          fin = c.finish_reason || fin; const d = c.delta || {};
          for (const k of ['reasoning_content', 'content']) if (d[k]) {
            if (!st.firstMs) st.firstMs = Date.now() - t1;
            if (!wrote++) r.phase('writing');
            const to = k === 'content' ? 'content' : 'reasoning'; v[to] += d[k]; r.emit('delta', { k: to, s: d[k] });
          }
          for (const t of d.tool_calls || []) {
            const x = (calls[t.index] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
            if (t.id) x.id = t.id; if (t.function?.name) x.function.name += t.function.name; if (t.function?.arguments) x.function.arguments += t.function.arguments;
            if (!st.firstMs) st.firstMs = Date.now() - t1;
          }
        }
        if (tm?.predicted_n) { Object.assign(st, { out: base.out + tm.predicted_n, genMs: base.genMs + tm.predicted_ms, readMs: base.readMs + tm.prompt_ms, read: base.read + tm.prompt_n, cached: tm.cache_n, used: tm.cache_n + tm.prompt_n + tm.predicted_n, ctx }); st.split = fit(share, st.used, tm.predicted_n); st.rate = (st.out / st.genMs) * 1000; r.emit('stats', st); }
      } } catch (e) {
        if (r.ac.signal.aborted || !r.cut) throw e;
        if (v.content || v.reasoning) { const p = messages.add(chatId, { role: 'assistant', content: v.content, reasoning: v.reasoning, meta: { step: true, stopped: true } }); v.steps.push({ role: 'assistant', content: v.content, reasoning: v.reasoning, seq: p.seq, steps: [] }); }
        clear(); deliver(); round = -1; continue;
      } finally { r.gen = null; }
      if (usage) { st.used = usage.total_tokens; st.split = fit(share, st.used, usage.completion_tokens || 0); }
      chats.set(chatId, { used: st.used || 0 });
      const list = calls.filter(Boolean);
      if (!list.length) { settle(); st.totalMs = Date.now() - t1; if (tEngine) st.loadMs = tEngine; save({ meta: { stats: { ...st }, effort, check: verify(chatId, v.content, docIds), ...(fin === 'length' && { cut: true }) } });
        if (!v.notes.length) break; // else go on with what was sent in the meantime
        v.steps.push({ role: 'assistant', content: v.content, reasoning: v.reasoning, seq: saved.seq, steps: [] }); saved = null; clear(); deliver(); t1 = Date.now(); tEngine = 0; Object.assign(st, { out: 0, read: 0, genMs: 0, readMs: 0, toolMs: 0, firstMs: 0 }); round = -1; continue;
      }
      for (const c of list) { c.id ||= 'call_' + Math.random().toString(36).slice(2, 10); try { JSON.parse(c.function.arguments || '{}'); } catch { c.function.arguments = '{}'; c.broken = true; } }
      const broken = new Set(list.filter(c => c.broken).map(c => c.id)); list.forEach(c => delete c.broken);
      save({ tool_calls: list, meta: { step: true } }); const parent = saved; saved = null;
      const steps = list.map(c => ({ id: c.id, name: c.function.name, args: JSON.parse(c.function.arguments || '{}'), state: 'running' }));
      v.steps.push({ role: 'assistant', content: v.content, reasoning: v.reasoning, seq: parent.seq, steps }); v.content = v.reasoning = '';
      r.phase('tools'); r.emit('steps', v.steps);
      const tt = Date.now(), text = messages.list(chatId).map(m => `${m.role === 'assistant' ? '' : m.sent ?? m.content}`).join('\n');
      const ctxFor = { session: chatId, eyes: sees(model), draft: looks < DRAFTS, views, web, docIds, folder: here.folder, budget: MODELS[model].results, signal: r.ac.signal, seen: u => text.includes(u) || text.includes(u.replace(/\/$/, '')) };
      const stopNow = round >= most ? 'Tool limit reached. Answer now with what you have.' : here.folder && st.used > st.ctx * FULL ? 'The context is nearly full. Answer now with what you have, and say what is still open.' : ''; if (stopNow) ended++;
      const twice = s => here.folder && did.has(s.name + JSON.stringify(s.args));
      const res = await Promise.all(steps.map(s => stopNow ? { text: stopNow } : twice(s) ? { text: 'You already did exactly this and have the result above. Use it, or do something else.' } : own && !own.tools.includes(s.name) ? { text: 'This tool is switched off in this chat.', failed: true } : broken.has(s.id) ? { text: 'The arguments were not valid JSON. Try again.', failed: true } : runTool(s.name, s.args, ctxFor).catch(e => ({ text: r.ac.signal.aborted ? 'Stopped by the user.' : 'Failed: ' + e.message, failed: true })).then(x => { Object.assign(s, { state: x.failed ? 'failed' : 'done', label: x.label, sources: x.sources, via: x.via, charts: x.charts?.length ? x.charts : undefined, draft: x.draft, looked: x.draft }); if (!x.failed) did.add(s.name + JSON.stringify(s.args)); r.emit('steps', v.steps); return x; })));
      const left = most - round - 1; if (here.folder && !stopNow && left > 0 && left < 4) res.at(-1).text += `\n[${left} step${left > 1 ? 's' : ''} left. If something the user asked for is still missing (result, figure or file), make it now. If not, answer without another step.]`;
      res.forEach((x, i) => {
        const fig = x.pictures?.length; if (fig && draft && !x.looked) steps[i].args.replace === true || x.pictures.at(-1).alt === draft.alt ? drop() : settle(); // a new version takes the place of the draft; another figure joins it
        const m = messages.add(chatId, { role: 'tool', tool_call_id: steps[i].id, content: x.text, meta: { name: steps[i].name, label: x.label, sources: x.sources, failed: x.failed, via: x.via, ...(x.charts?.length && { charts: x.charts }), ...(fig && { pictures: x.pictures }), ...(x.draft && { draft: true }), ...((x.draft || x.looked) && { looked: true }) } });
        if (x.looked && fig) { steps[i].shot = m.seq; r.emit('steps', v.steps); }
        if (x.draft) { looks++; draft = { seq: m.seq, step: steps[i], alt: x.pictures.at(-1).alt }; }
      });
      if (deliver()) round = -1;
      st.toolMs += Date.now() - tt;
      if (ended > 1) { save({ content: 'I used all the tool steps for this reply without reaching an answer. Try a narrower question.', meta: { stats: { ...st } } }); break; }
    }
  } catch (e) {
    const stopped = r.ac.signal.aborted;
    st.totalMs = Date.now() - t0 - tEngine;
    if (stopped ? v.content || v.reasoning : true) save({ meta: { stats: { ...st }, ...(stopped ? { stopped: true } : { error: e.message, full: e.full }) } });
    if (!stopped) { console.error('reply failed:', e.message); holds = null; } // after a stop the engine still has everything it has read
  } finally {
    r.over = true; r.settle?.(); if (v.notes.length) r.emit('unsent', v.notes); endSession(chatId); active = null; runs.delete(chatId); r.emit('done', {});
    if (!r.ac.signal.aborted && fresh(chats.get(chatId), engine.state().model)) setTimeout(() => readAhead({ chatId, effort }).catch(() => {}), 150); // take in the new figure while the user reads
  }
}
// Checks a finished reply without the model: numbers after a rewrite, unit conversions, and links nothing returned.
function verify(chatId, text, docIds) {
  try {
    const all = messages.list(chatId), user = all.findLast(m => m.role === 'user'), out = {}; if (!user || !text) return out;
    const w = intent(user.content); if (w.rewrite) {
      const before = all.filter(m => m.seq < user.seq), src = material(user.content) || (user.meta.docs || []).map(d => docs.get(d.id)?.pages.join('\n')).filter(Boolean).join('\n') || before.findLast(m => m.role === 'assistant' && !m.meta.step)?.content || '';
      if (src) out.numbers = check.rewrite(src, text, w) || undefined;
    }
    const chat = chats.get(chatId), given = [...all.filter(m => m.role !== 'review').map(m => (m.role === 'assistant' ? '' : (m.sent ?? m.content) + ' ' + (m.meta.sources || []).map(x => x.url).join(' '))), chat.summary || '', ...docIds.map(id => docs.get(id)?.pages.join('\n') || '')].join('\n');
    const bad = check.links(text, given); if (bad.length) out.links = bad; const units = check.conversions(text); if (units.length) out.units = units;
    const last = all.findLastIndex(m => m.role === 'user'), poor = check.fit(all.slice(last + 1).filter(m => m.role === 'tool' && m.meta.name === 'run_python').map(m => m.content)); if (poor) out.fit = poor; return out;
  } catch (e) { console.error('check failed:', e.message); return {}; }
}
// Second opinion: the other model reads the question, the material and the answer, and lists problems. Then the first model is loaded again.
async function review(chatId, r, { model, seq, back }) {
  const v = r.view, st = v.stats, t0 = Date.now(); active = r; Object.assign(st, { out: 0, read: 0, genMs: 0, readMs: 0, toolMs: 0 }); const steps = [];
  try {
    await stopAhead(); lastAhead = looked = ''; holds = null; cache.touched(); await ensureEngine(r, model); st.model = model; st.loadMs = Date.now() - t0;
    const all = messages.list(chatId), ans = all.find(m => m.seq === seq), user = all.findLast(m => m.role === 'user' && m.seq < seq); if (!ans || !user) throw Error('That answer no longer exists.');
    const lim = MODELS[model].review, used = all.filter(m => m.role === 'tool' && m.seq > user.seq && m.seq < seq), cut = (x, n) => (x.length > n ? x.slice(0, n) + ' […]' : x), chat = chats.get(chatId), ids = chatDocs(chatId);
    const doc = ids.length || chat.folder ? passages(ids, user.content + ' ' + ans.content.slice(0, 600), used.length ? lim / 7 : lim / 4, chat.folder) : '', tools = used.map(m => m.meta.name === 'look_at_page' && m.meta.pictures ? `The assistant looked at ${m.meta.label} as a picture. You cannot see it, so what it read there is neither a mistake nor a guess.` : `${m.meta.name}: ${cut(m.content, Math.floor((doc ? lim * 0.5 : lim) / used.length))}`).join('\n\n');
    const msgs = [{ role: 'system', content: reviewPrompt() }, { role: 'user', content: forReview(picturesOf(user.meta.docs), [`Question:\n${cut(user.content, 6000)}`, doc && `Passages from the documents:\n${doc}`, tools && `What the assistant's tools returned:\n${tools}`, `Answer to check:\n${cut(ans.content, 9000)}`, ...field(user.content + '\n' + ans.content)].filter(Boolean).join('\n\n---\n\n'), model) }], own = (toolsFor(model) || []).filter(t => t.function.name === 'run_python');
    for (let round = 0; round < 4; round++) {
      const calls = []; r.phase('reading'); v.content = v.reasoning = ''; let tm, wrote = 0;
      for await (const j of complete({ model, messages: msgs, ...(round < 3 && own.length && { tools: own }), ...thinking(model, 'low'), ...calm(model), thinking_budget_tokens: 500, max_tokens: 2000 }, r.ac.signal)) {
        if (j.prompt_progress) { const g = j.prompt_progress; v.progress = { total: g.total - g.cache, done: g.processed - g.cache, ms: g.time_ms }; r.emit('progress', v.progress); } tm = j.timings || tm;
        for (const c of j.choices || []) { const d = c.delta || {}; for (const k of ['reasoning_content', 'content']) if (d[k]) { if (!wrote++) r.phase('writing'); const to = k === 'content' ? 'content' : 'reasoning'; v[to] += d[k]; r.emit('delta', { k: to, s: d[k] }); } for (const t of d.tool_calls || []) { const x = (calls[t.index] ??= { id: '', type: 'function', function: { name: '', arguments: '' } }); if (t.id) x.id = t.id; if (t.function?.name) x.function.name += t.function.name; if (t.function?.arguments) x.function.arguments += t.function.arguments; } }
      }
      if (tm) { st.out += tm.predicted_n || 0; st.genMs += tm.predicted_ms || 0; st.read += tm.prompt_n || 0; st.readMs += tm.prompt_ms || 0; st.rate = (st.out / st.genMs) * 1000; }
      const list = calls.filter(Boolean); if (!list.length) break;
      msgs.push({ role: 'assistant', content: v.content, ...(v.reasoning && { reasoning_content: v.reasoning }), tool_calls: list }); r.phase('tools');
      for (const c of list) { c.id ||= 'call_' + steps.length; let a = {}; try { a = JSON.parse(c.function.arguments || '{}'); } catch { c.function.arguments = '{}'; } const x = await runTool('run_python', a, { docIds: ids, folder: chat.folder, signal: r.ac.signal }); steps.push({ code: a.code, text: x.text }); msgs.push({ role: 'tool', tool_call_id: c.id, content: x.text }); }
    }
    if (!v.content.trim()) throw Error('The second model gave no answer.'); st.totalMs = Date.now() - t0;
    messages.add(chatId, { role: 'review', content: v.content.trim(), meta: { by: model, of: seq, stats: { ...st }, steps } });
  } catch (e) { if (!r.ac.signal.aborted) { r.emit('problem', { message: 'The second opinion did not finish: ' + e.message }); console.error('review failed:', e.message); } }
  finally { active = null; holds = null; runs.delete(chatId); r.emit('done', {}); if (MODELS[back] && back !== model && !runs.size) engine.start(back, engine.context(), false).catch(() => {}); }
}
// Replaces the older part of a chat by a summary the model writes itself.
export function summarise(chatId) {
  const r = open(chatId, 'summary');
  line = line.then(async () => {
    active = r;
    try {
      await stopAhead(); lastAhead = '';
      const model = await ensureEngine(r, engine.state().model), chat = chats.get(chatId), all = messages.list(chatId), ctx = engine.state().ctx;
      if (!all.length) return;
      const ask = { role: 'user', content: summaryPrompt() };
      holds = null; looked = ''; cache.touched(); const msgs = build(chat, model); let size = msgs.reduce((n, m) => n + weight(m) + estimate(m.reasoning_content || ''), 0);
      for (const m of msgs) { if (size < ctx * 0.75) break; if (m.role !== 'system' && m.content.length > 1500) { size -= estimate(m.content) - 420; m.content = m.content.slice(0, 1500) + ' […]'; } }
      r.phase('reading'); let text = '';
      for await (const j of complete({ model, messages: [...msgs, ask], tools: toolsFor(model, chat.folder, customOf(chat)), ...thinking(model, effortFor(model)), max_tokens: 2500 }, r.ac.signal)) {
        if (j.prompt_progress) { const g = j.prompt_progress; r.emit('progress', (r.view.progress = { total: g.total - g.cache, done: g.processed - g.cache, ms: g.time_ms })); }
        for (const c of j.choices || []) if (c.delta?.content) { if (!text) r.phase('writing'); text += c.delta.content; r.view.content = text; r.emit('delta', { k: 'content', s: c.delta.content }); }
      }
      if (!text.trim()) throw Error('The summary came back empty. Nothing was changed.');
      chats.set(chatId, { summary: text.trim(), summary_seq: all.at(-1).seq, used: estimate(sysOf(model, customOf(chat)) + text) + (customOf(chat) ? 0 : 700) });
    } catch (e) { if (!r.ac.signal.aborted) r.emit('problem', { message: e.message }); }
    finally { active = null; runs.delete(chatId); r.emit('done', {}); }
  });
}
