// Interface logic: chat list, engine panel, composer and the live reply.
'use strict';
const $ = s => document.querySelector(s), { esc, icon } = Rich;
const api = async (path, body, method) => { const r = await fetch('/api' + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'X-Chat': '1', ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'Something went wrong'); return j; };
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const num = n => Math.round(n).toLocaleString('en-GB'), short = n => (n >= 9950 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n)));
const dur = ms => (ms < 950 ? (ms / 1000).toFixed(1) + ' s' : ms < 9950 ? (ms / 1000).toFixed(1) + ' s' : ms < 60000 ? Math.round(ms / 1000) + ' s' : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
const EFFORT = { off: 'Off', low: 'Light', medium: 'Medium', high: 'Deep' };
const store = { get: (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch {} } };
let S = { models: {}, sizes: [], prefs: {}, engine: {}, running: [], chats: [] }, chat = null, attached = [], picked = null, live = null, stream = null, offline = false, web = store.get('web', true);
const model = () => picked || (S.engine.status === 'starting' && S.engine.model) || S.prefs.model, busy = () => !!live;

// Each model has its own colour, set in its profile.
const tint = m => m?.color && `light-dark(${m.color[0]},${m.color[1]})`, tinted = (tag, cls, m, html) => { const e = el(tag, cls, html); if (tint(m)) e.style.setProperty('--accent', tint(m)); return e; };

/* ---------- engine ---------- */
const PHASE = { off: 'off', starting: 'loading', ready: 'ready', stopping: 'stopping', error: 'failed' };
function drawEngine() {
  const e = S.engine, on = e.status === 'ready' || e.status === 'starting', id = on && e.model ? e.model : model(), m = S.models[id];
  if (document.body.dataset.model !== (id || '')) { document.body.dataset.model = id || ''; const B = document.body.style, o = Object.entries(S.models).find(([k]) => k !== id)?.[1]; if (tint(m)) B.setProperty('--accent', tint(m)); if (tint(o)) B.setProperty('--accent2', tint(o)); $('#pi').hidden = !Object.values(S.models).some(x => x.pi); } $('#engine .dot').className = 'dot ' + (offline ? 'error' : e.status);
  $('#engine-name').textContent = m?.name || id || 'Engine'; $('#engine-state').textContent = offline ? 'app not running' : PHASE[e.status] + (e.status === 'starting' ? ` ${Math.round((Date.now() - e.startedAt) / 1000)} s` : '');
  const sel = $('#effort'), want = store.get('effort-' + id, m?.effort), opts = m?.efforts || ['low']; if (sel.dataset.for !== id) { sel.dataset.for = id; sel.innerHTML = opts.map(o => `<option value="${o}">${EFFORT[o]}</option>`).join(''); sel.value = opts.includes(want) ? want : opts[0]; }
  if ($('#panel').matches(':popover-open')) drawPanel(); if ($('#pi-pop').matches(':popover-open')) drawPi(); drawContext();
  const see = `${id}${canSee()}${e.status}`; if (drawEngine.see !== see) { drawEngine.see = see; if (attached.some(d => d.image)) drawChips(); }
}
let panelKey = '';
// A profile whose "base" names another model is an alternative version of it: both share one row, with a switch (a list if there are several).
const rootOf = id => { for (let i = 0; i < 5; i++) { const up = Object.entries(S.models).find(([k, m]) => k !== id && m.name === S.models[id].base)?.[0]; if (!up) break; id = up; } return id; };
const families = () => { const f = new Map(); for (const id of Object.keys(S.models)) if (rootOf(id) === id) f.set(id, [id]); for (const id of Object.keys(S.models)) { const r = rootOf(id); if (r !== id) f.has(r) ? f.get(r).push(id) : f.set(id, [id]); } return [...f.values()]; };
const flipped = {}, running = () => (['ready', 'starting'].includes(S.engine.status) ? S.engine.model : null);
const shown = ids => { const [root] = ids, f = flipped[root], on = running(), last = f?.on === on ? f.id : ids.includes(on) ? on : store.get('version-' + root, root); return ids.includes(last) ? last : root; };
const versionName = (id, root) => { const n = S.models[id].name, r = S.models[root].name; return id === root ? 'Original' : n.startsWith(r + ' ') ? n.slice(r.length + 1) : n; };
function versions(ids, off) {
  if (ids.length < 2) return ''; const [root, ...rest] = ids, now = shown(ids), l = el('label', 'version'), set = id => { flipped[root] = { id, on: running() }; store.set('version-' + root, id); panelKey = piKey = ''; drawEngine(); $(`:popover-open .version[data-of="${CSS.escape(root)}"] > *`)?.focus(); }; l.dataset.of = root;
  if (rest.length === 1) { const c = el('input'); c.type = 'checkbox'; c.setAttribute('role', 'switch'); c.checked = now !== root; c.disabled = off; c.onchange = () => set(c.checked ? rest[0] : root); l.append(c, versionName(rest[0], root)); }
  else { const s = el('select'); s.setAttribute('aria-label', 'Version'); s.innerHTML = ids.map(id => `<option value="${esc(id)}">${esc(versionName(id, root))}</option>`).join(''); s.value = now; s.disabled = off; s.onchange = () => set(s.value); l.append(s); }
  return l;
}
function drawPanel() {
  const e = S.engine, key = JSON.stringify([e.status, e.model, e.ctx, e.vision, S.prefs.pictures, e.error, Math.round(e.mem / 2e8), Math.round(e.free / 3), S.prefs.ctx, e.status === 'starting']); if (key === panelKey) return; panelKey = key;
  const moving = e.status === 'starting' || e.status === 'stopping', p = $('#panel'); p.innerHTML = '';
  for (const ids of families()) {
    const id = shown(ids), m = S.models[id], mine = e.model === id && (e.status === 'ready' || e.status === 'starting'), row = tinted('div', 'model', m, `<b><i></i>${esc(S.models[ids[0]].name)}</b><p>${esc(m.about)} ${m.write} tokens/s.</p>`);
    const b = el('button', 'btn' + (mine || e.status === 'ready' ? '' : ' primary'), mine ? (e.status === 'starting' ? 'Cancel' : 'Stop') : e.status === 'ready' ? 'Switch' : 'Start'); b.disabled = moving && !(mine && e.status === 'starting');
    b.onclick = () => (mine ? stopEngine() : startEngine(id)); row.firstChild.append(versions(ids, moving)); row.append(b); p.append(row);
  }
  const size = el('label', 'opt', 'Context size'), sel = el('select'); sel.innerHTML = S.sizes.map(n => `<option value="${n}">${n / 1024}K tokens</option>`).join(''); sel.value = e.status === 'ready' && S.sizes.includes(e.ctx) ? e.ctx : S.prefs.ctx; sel.disabled = moving;
  sel.onchange = async () => { S.prefs.ctx = +sel.value; if (e.status === 'ready') { if (await ask('Restart the engine?', `Changing the context size reloads ${S.models[e.model]?.name || 'the model'}. The open chat is read again.`, 'Restart')) startEngine(e.model); else { S.prefs.ctx = e.ctx; panelKey = ''; drawPanel(); } } };
  size.append(sel); p.append(size);
  const eye = Object.values(S.models).find(switched); if (eye) { const l = el('label', 'opt see', `<span>Pictures<small>${esc([...new Set(Object.keys(S.models).filter(k => switched(S.models[k])).map(k => S.models[rootOf(k)].name))].join(', '))} only. ${eye.vision.memoryGB || 1} GB more memory${eye.vision.maxContext ? `, up to ${eye.vision.maxContext / 1024}K context` : ''}.</small></span>`), c = el('input'); c.type = 'checkbox'; c.checked = !!S.prefs.pictures; c.disabled = moving; c.onchange = () => setPictures(c.checked); l.append(c); p.append(l); }
  if (e.status === 'ready') p.append(el('dl', '', `<dt>Model memory</dt><dd>${(e.mem / 1e9).toFixed(1)} GB</dd><dt>Free memory</dt><dd>${e.free}%</dd>${e.loadMs ? `<dt>Load time</dt><dd>${dur(e.loadMs)}</dd>` : ''}${e.ours ? '' : '<dt>Started from</dt><dd>outside this app</dd>'}`));
  if (e.status === 'error') { p.append(el('p', 'fail', esc(e.error))); if (e.log?.length) p.append(el('pre', '', esc(e.log.join('\n')))); }
}
async function startEngine(id) {
  if (S.running.length && !(await ask('Stop the current reply?', 'Switching models ends it.', 'Stop and switch'))) return;
  for (const c of S.running) await api(`/chats/${c}/stop`, {});
  picked = id; S.prefs.model = id; const r = await api('/engine/start', { model: id, ctx: S.prefs.ctx }); Object.assign(S, r); setTimeout(poll, 150); drawEngine();
}
// --- pictures: some models can look at them, with a switch, because it costs memory ---
const switched = m => m?.vision && m.engine.type === 'llama.cpp', inUse = () => (['ready', 'starting'].includes(S.engine.status) && S.engine.model) || model();
function canSee() { const m = S.models[inUse()], e = S.engine; if (!m) return !!e.vision; return e.status === 'ready' && e.model === inUse() ? !!e.vision : !!m.vision && (!switched(m) || (!!S.prefs.pictures && fits(m))); }
const fits = m => (S.engine.status === 'starting' ? S.engine.ctx : S.prefs.ctx) <= (m.vision.maxContext || Infinity);
async function setPictures(on, to) {
  const e = S.engine, id = to || e.model, most = on && S.models[id || model()]?.vision?.maxContext; if (most && S.prefs.ctx > most) S.prefs.ctx = most;
  const reload = e.status === 'ready' && (id !== e.model || switched(S.models[id]));
  if (reload && !e.ours && !(await ask('Restart this engine?', 'It was started outside this app, so another program may be using it.', 'Restart'))) { panelKey = ''; return drawPanel(); }
  S.prefs = { ...S.prefs, ...(await api('/prefs', { pictures: on })) }; if (reload) await startEngine(id); else if (to) picked = to; panelKey = ''; drawEngine(); if ($('#panel').matches(':popover-open')) drawPanel(); drawChips();
}
// Shown under an attached picture that the model would not see.
function pictureHint() {
  const mine = S.models[inUse()], to = switched(mine) ? inUse() : Object.keys(S.models).find(k => switched(S.models[k])), n = attached.filter(d => d.image).length, it = n > 1 ? 'them' : 'it';
  if (!n || canSee()) return null; const h = el('div', 'hint-see', `<span>Only text in the picture${n > 1 ? 's' : ''} will be read.</span>`);
  if (S.engine.status === 'ready' && S.engine.ours && S.prefs.pictures && fits(mine) && to === S.engine.model) h.firstChild.textContent += ' Run ./setup.sh to add picture support.';
  else if (to) { const b = el('button', 'btn small', `Let ${esc(S.models[to].name)} see ${it}`); b.type = 'button'; b.onclick = () => { b.disabled = true; setPictures(true, to).catch(e => notice(e.message)); }; h.append(b); }
  return h;
}
const enlarge = (src, name) => { const l = $('#look'); l.querySelector('img').src = src; l.querySelector('img').alt = l.querySelector('.row span').textContent = name; l.showModal(); }; Rich.enlarge = enlarge;
const thumb = d => { const b = el('button', 'thumb', `<img src="/api/docs/${encodeURIComponent(d.id)}/picture" alt="${esc(d.name)}">`); b.type = 'button'; b.title = d.name; b.firstChild.onerror = () => b.replaceWith(el('span', 'doc', `${icon('doc')}<span>${esc(d.name)}</span>`)); b.onclick = () => enlarge(b.firstChild.src, d.name); return b; };
$('#look').onclick = e => { if (e.target === $('#look')) $('#look').close(); };
async function stopEngine() {
  if (!S.engine.ours && !(await ask('Stop this engine?', 'It was started outside this app, so another program may be using it.', 'Stop it'))) return;
  Object.assign(S, await api('/engine/stop', {})); drawEngine(); poll();
}
let timer; async function poll() {
  clearTimeout(timer);
  try { const was = S.engine.status; Object.assign(S, await api('/status')); if ($('#queue').open) drawQueue(); queueCount(); if (offline) { offline = false; notice(); } if (was === 'starting' && S.engine.status === 'ready') { picked = null; S.prefs.model = S.engine.model; ahead(); } } catch { if (!offline) { offline = true; notice('The app has stopped. Start it again with start-chat.command.'); } }
  if (piWaiting && !['starting', 'stopping'].includes(S.engine.status)) { piWaiting = false; notice(S.engine.status === 'error' ? 'pi was not opened: the model did not load. See the engine menu.' : ''); }
  drawEngine(); markBusy(); timer = setTimeout(poll, S.engine.status === 'starting' || S.engine.status === 'stopping' ? 700 : document.hidden ? 15000 : 3000);
}
document.addEventListener('visibilitychange', () => document.hidden || poll());

/* ---------- pi, the coding agent ---------- */
const PI_CTX = () => S.prefs.agentCtx || 65536;
let piKey = '', piWaiting = false;
function drawPi() {
  const e = S.engine, key = JSON.stringify([e.status, e.model, e.ctx]); if (key === piKey) return; piKey = key;
  const p = $('#pi-pop'), typed = $('#pi-folder')?.value ?? S.prefs.piFolder ?? '~', moving = e.status === 'starting' || e.status === 'stopping'; p.innerHTML = '';
  const f = el('label', 'folder', 'Project folder'), box = el('input'); box.id = 'pi-folder'; box.value = typed; box.spellcheck = false; box.autocomplete = 'off'; f.append(box); p.append(f);
  for (const ids of families().map(f => f.filter(k => S.models[k].pi)).filter(f => f.length)) {
    const id = shown(ids), m = S.models[id], here = e.status === 'ready' && e.model === id, cmd = 'pi --model ' + m.pi;
    const row = tinted('div', 'agent', m, `<b><i></i>${esc(S.models[ids[0]].name)}</b><div class="cmd"><code>${esc(cmd)}</code></div>`);
    const go = el('button', 'btn small' + (here || e.status !== 'ready' ? ' primary' : ''), here ? (e.ctx >= PI_CTX() ? 'Open' : `Reload at ${PI_CTX() / 1024}K and open`) : e.status === 'ready' ? 'Switch and open' : 'Start and open'); go.disabled = moving; go.onclick = () => openPi(id, box.value);
    const copy = el('button', 'btn icon', icon('copy')); copy.title = 'Copy the command'; copy.setAttribute('aria-label', 'Copy the command for ' + m.name); copy.onclick = async () => { await navigator.clipboard.writeText(cmd); copy.innerHTML = 'Copied'; copy.classList.add('said'); setTimeout(() => { copy.innerHTML = icon('copy'); copy.classList.remove('said'); }, 1200); };
    row.firstChild.append(versions(ids, moving)); row.insertBefore(go, row.lastChild); row.lastChild.append(copy); p.append(row);
  }
  p.append(el('p', 'hint', moving ? 'The engine is busy.' : `${PI_CTX() / 1024}K context. Closing this app also stops pi.`));
}
async function openPi(id, folder) {
  const e = S.engine, keep = e.status === 'ready' && e.model === id && e.ctx >= PI_CTX();
  if (!keep && S.running.length && !(await ask('Stop the current reply?', 'Opening pi ends it.', 'Stop and open pi'))) return;
  try {
    if (!keep) for (const c of S.running) await api(`/chats/${c}/stop`, {});
    Object.assign(S, await api('/pi', { model: id, folder })); $('#pi-pop').hidePopover(); piWaiting = !keep; notice(keep ? '' : 'pi opens when the model is loaded.'); setTimeout(poll, 150);
  } catch (err) { $('#pi-pop').querySelector('.fail')?.remove(); $('#pi-pop .folder').after(el('p', 'fail', esc(err.message))); }
}
$('#pi-pop').addEventListener('toggle', e => { if (e.newState === 'open') { piKey = ''; drawPi(); } });

// Places a small window just above the thing it belongs to, inside the page.
const above = (p, at) => { const r = at.getBoundingClientRect(); p.style.left = Math.max(12, Math.min(r.left, innerWidth - p.offsetWidth - 12)) + 'px'; p.style.bottom = innerHeight - r.top + 8 + 'px'; };

/* ---------- context meter ---------- */
// One fixed colour per kind (--k1 to --k5 in style.css). The amounts come from the engine's own token counts.
const KINDS = [['system', 'System', 'System prompt and tool list'], ['docs', 'Documents', 'Documents'], ['user', 'You', 'Your messages'], ['model', 'Model', 'Model replies'], ['tools', 'Tools', 'Tool calls and results']];
function parts() {
  const cap = S.engine.status === 'ready' ? S.engine.ctx : S.prefs.ctx || 32768, split = live?.stats?.split || chat?.split || { system: customNow() ? customSize(customNow()) : S.sys || 1500 };
  return { cap, split, used: KINDS.reduce((n, [k]) => n + (split[k] || 0), 0) };
}
$('#ctx-bar').innerHTML = KINDS.map(([k]) => `<i class="k-${k}"></i>`).join(''); $('#ctx-key').innerHTML = KINDS.map(([k, short]) => `<span class="k-${k}"><i></i>${short}</span>`).join('');
function drawContext() {
  const c = parts(), high = c.used / c.cap > 0.85, shown = c.used > c.cap ? c.used : c.cap;
  KINDS.forEach(([k, , long], i) => { const n = c.split[k] || 0, b = $('#ctx-bar').children[i]; b.style.width = (n / shown) * 100 + '%'; b.hidden = !n; b.title = `${long}: ${num(n)} tokens`; $('#ctx-key').children[i].hidden = !n; });
  $('#ctx').classList.toggle('high', high); $('#ctx-text').textContent = `${short(c.used)} of ${c.cap / 1024}K context${high ? ', nearly full' : ''}`;
  const pop = $('#ctx-pop'); if (pop.matches(':popover-open') && pop.dataset.k !== String(Math.round(c.used / 50))) pop.innerHTML = contextHtml(c);
}
const contextHtml = c => { $('#ctx-pop').dataset.k = Math.round(c.used / 50); return `<dl>${KINDS.map(([k, , long]) => `<dt class="k-${k}"><i></i>${long}</dt><dd>${num(c.split[k] || 0)}</dd><dd class="pc">${c.used ? Math.round(((c.split[k] || 0) / c.used) * 100) : 0}%</dd>`).join('')}<dt class="sum">Used</dt><dd class="sum">${num(c.used)}</dd><dd class="sum pc">${Math.round((c.used / c.cap) * 100)}%</dd><dt>Free</dt><dd>${num(Math.max(0, c.cap - c.used))}</dd><dd></dd></dl><p>Tokens. Parts are shares of what is used; the used total is a share of the whole context.</p><button type="button" class="btn small" data-act="summarise" ${chat?.messages.length > 1 && !busy() ? '' : 'disabled'}>Summarise to free space</button>`; };
$('#ctx-pop').addEventListener('toggle', e => { if (e.newState === 'open') { $('#ctx-pop').innerHTML = contextHtml(parts()); above($('#ctx-pop'), $('#ctx-bar')); } });
$('#ctx-pop').onclick = e => { if (e.target.dataset.act === 'summarise') { $('#ctx-pop').hidePopover(); summarise(); } };
async function summarise() { try { await api(`/chats/${chat.id}/summarise`, {}); follow(chat.id); } catch (e) { notice(e.message); } }

/* ---------- chat list ---------- */
const NAME = p => p.split('/').filter(Boolean).pop() || p;
let proj = store.get('project', null); const project = () => (S.projects || []).find(p => p.id === proj) || null;
function drawProjects() {
  const b = $('#projects'), l = S.projects || []; b.innerHTML = ''; if (proj && !project()) { proj = null; store.set('project', null); }
  const h = el('h3', '', '<span>Projects</span>'); h.append(act('plus', 'New project', () => editProject())); b.append(h);
  if (l.length) for (const p of [null, ...l]) { const r = el('div', 'chat' + ((p?.id || null) === proj ? ' on' : '')), a = el('button', 'name', `${icon(p ? 'folder' : 'side')}<span>${esc(p ? p.name : 'All chats')}</span>`); a.onclick = () => { if ((p?.id || null) === proj) return; proj = p?.id || null; store.set('project', proj); drawProjects(); drawChats(); if (!chat) { fresh(); } else if (p && chat.project !== p.id) fresh(); }; r.append(a); if (p) { const x = el('span', 'acts'); x.append(act('gear', 'Edit ' + p.name, () => editProject(p))); r.append(x); } b.append(r); }
}
function drawChats() {
  const box = $('#chats'), day = 864e5, today = new Date().setHours(0, 0, 0, 0), groups = new Map(); box.innerHTML = '';
  const mine = S.chats.filter(c => !proj || c.project === proj); for (const c of mine) { const g = c.pinned ? 'Pinned' : c.updated >= today ? 'Today' : c.updated >= today - day ? 'Yesterday' : c.updated >= today - 7 * day ? 'Previous 7 days' : new Date(c.updated).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); groups.has(g) || groups.set(g, []); groups.get(g).push(c); }
  if (!mine.length) box.append(el('p', '', $('#find').value ? 'No chats match.' : 'No chats yet.'));
  for (const g of [...groups.keys()].sort((a, b) => (b === 'Pinned') - (a === 'Pinned'))) {
    box.append(el('h3', '', g));
    for (const c of groups.get(g)) {
      const r = el('div', 'chat' + (c.id === chat?.id ? ' on' : '')); r.dataset.id = c.id; const a = el('a', '', esc(c.title)); a.href = '#' + c.id; a.title = c.title; a.ondblclick = () => rename(c);
      const acts = el('div', 'acts'); for (const [ic, label, f] of [['pin', c.pinned ? 'Unpin' : 'Pin', () => api('/chats/' + c.id, { pinned: !c.pinned }, 'PATCH').then(refresh)], ['edit', 'Rename', () => rename(c)], ...(S.projects?.length ? [['folder', 'Move to a project', () => move(c)]] : []), ['x', 'Delete', () => del(c)]]) { const b = el('button', 'btn icon', icon(ic)); b.title = label; b.setAttribute('aria-label', `${label} ${c.title}`); b.onclick = f; acts.append(b); }
      r.append(a, acts); box.append(r);
    }
  }
  markBusy();
}
const markBusy = () => document.querySelectorAll('.chat').forEach(r => r.classList.toggle('busy', S.running.includes(r.dataset.id)));
async function refresh() { const q = $('#find').value; const l = await api('/chats?q=' + encodeURIComponent(q)); if (q === $('#find').value) { S.chats = l; drawChats(); } }
async function rename(c) { const t = await ask('Rename chat', '', 'Rename', c.title); if (t) { await api('/chats/' + c.id, { title: t }, 'PATCH'); if (chat?.id === c.id) { chat.title = t; $('#title').textContent = t; } refresh(); } }
async function move(c) { const to = await ask('Move this chat', `“${c.title}”`, 'Move', null, [['', 'No project'], ...S.projects.map(p => [p.id, p.name])], c.project || ''); if (to != null) { await api('/chats/' + c.id, { project: to || null }, 'PATCH'); if (chat?.id === c.id) { chat.project = to || null; drawTune(); } refresh(); } }
async function del(c) { if (await ask('Delete this chat?', `“${c.title}” will be removed for good.`, 'Delete')) { await api('/chats/' + c.id, null, 'DELETE'); if (chat?.id === c.id) location.hash = ''; refresh(); } }
let ft; $('#find').oninput = () => { clearTimeout(ft); ft = setTimeout(refresh, 150); };

/* ---------- messages ---------- */
let NAMES = { web_search: ['web', 'Searched the web for'], search_papers: ['find', 'Searched papers for'], open_page: ['web', 'Read'], search_documents: ['find', 'Searched your documents for'], read_document: ['doc', 'Read'], look_at_page: ['doc', 'Looked at'], look_at_files: ['folder', 'Looked at'], run_js: ['calc', 'Ran a calculation'], run_python: ['calc', 'Ran a calculation'] };
let DOING = { web_search: 'Searching the web for', search_papers: 'Searching papers for', open_page: 'Reading', search_documents: 'Searching your documents for', read_document: 'Reading', look_at_page: 'Looking at', look_at_files: 'Looking at', run_js: 'Running a calculation', run_python: 'Running a calculation' };
const CALC = n => n === 'run_js' || n === 'run_python';
function stepView(s, output) {
  const [ic, past] = NAMES[s.name] || ['gear', s.name], a = s.args || {}, what = CALC(s.name) ? '' : s.name === 'open_page' ? (s.sources?.[0]?.title || a.url || '') : s.name === 'read_document' ? s.label || a.document || '' : s.name === 'look_at_page' ? s.label || `${a.document || 'the document'}, page ${a.page || 1}` : s.name === 'look_at_files' ? s.label || a.file || 'the folder' : a.query || s.label || '';
  const did = s.draft ? 'Checking the figure' : s.redrawn ? 'Drew a first version of the figure' : s.looked && CALC(s.name) ? 'Ran a calculation and checked the figure' : past;
  const d = el('details', 'step ' + (s.state || 'done'), `<summary>${icon(ic)}<span>${s.state === 'running' ? DOING[s.name] || s.name : s.state === 'failed' ? 'Could not finish: ' + (past || '').toLowerCase() : did} <em>${esc(what)}</em></span></summary>`);
  if (s.sources?.length) { const l = el('div', 'srcs'); for (const x of s.sources) if (/^https?:/.test(x.url)) { const k = el('a', '', esc(x.title)); k.href = x.url; k.target = '_blank'; k.rel = 'noreferrer noopener'; k.title = x.url; l.append(k); } d.append(l); }
  if (s.shot && chat) { const b = el('button', 'thumb page', `<img src="/api/chats/${encodeURIComponent(chat.id)}/page/${+s.shot}" alt="${esc(what)}">`); b.type = 'button'; b.title = 'Enlarge'; b.onclick = () => enlarge(b.firstChild.src, what); d.append(b); d.open = true; return d; }
  if (CALC(s.name) && a.code) d.append(el('pre', '', esc(a.code) + (output ? '\n\n→ ' + esc(output) : ''))); else if (output) d.append(el('pre', '', esc(output)));
  if (!s.charts?.length || s.draft) return d; const w = el('div'); w.append(d, ...s.charts.map(Rich.chart)); return w;
}
const thinkView = (text, open, label = 'Thinking') => { const d = el('details', 'think', `<summary>${icon('think')}<span>${label}</span></summary>`); const b = el('div', 'body'); b.textContent = text; d.append(b); d.open = !!open; return d; };
function statText(s) { if (!s?.out) return ''; return [s.firstMs && `${dur(s.firstMs)} to first word`, s.rate && `${s.rate.toFixed(0)} tokens/s`, `${num(s.out)} tokens`, s.totalMs && dur(s.totalMs)].filter(Boolean).join(', '); }
const statTip = s => [s.model && S.models[s.model]?.name, `Read ${num(s.read || 0)} new tokens in ${dur(s.readMs || 0)}${s.cached ? `, reused ${num(s.cached)}` : ''}${s.reopened ? ' (reopened from disk)' : ''}`, `Wrote ${num(s.out)} tokens in ${dur(s.genMs || 0)}`, s.toolMs ? `Searches and tools: ${dur(s.toolMs)}` : '', s.loadMs ? `Engine loading: ${dur(s.loadMs)}` : '', s.used ? `Context after this reply: ${num(s.used)} of ${num(s.ctx)}` : ''].filter(Boolean).join('\n');
const act = (ic, label, f) => { const b = el('button', 'btn icon', icon(ic)); b.title = label; b.setAttribute('aria-label', label); b.onclick = () => f(b); return b; };
function drawLog() {
  const log = $('#log'); log.innerHTML = ''; $('#title').textContent = chat?.title || 'New chat'; document.title = chat ? chat.title : 'Local chat';
  if (!chat) return hello(log);
  const out = Object.fromEntries(chat.messages.filter(m => m.role === 'tool').map(m => [m.tool_call_id, m])); let box = null, lastUser = null;
  chat.messages.forEach((m, i) => {
    if (m.role === 'user') { box = null; lastUser = m; log.append(userView(m)); }
    else if (m.role === 'review') { log.append(reviewView(m, lastUser)); box = null; }
    else if (m.role === 'assistant') {
      if (!box) log.append((box = el('article', 'reply')));
      if (m.reasoning) box.append(thinkView(m.reasoning));
      if (m.content) { const t = el('div'); box.append(t); Rich.render(t, m.content, true); if (m.meta.step) t.style.marginBottom = '10px'; }
      for (const c of m.tool_calls || []) { const o = out[c.id]; let args = {}; try { args = JSON.parse(c.function.arguments); } catch {} box.append(stepView({ name: c.function.name, args, state: o?.meta.failed ? 'failed' : 'done', sources: o?.meta.sources, label: o?.meta.label, charts: o?.meta.charts, looked: o?.meta.looked, shot: o?.meta.shot, redrawn: o?.meta.redrawn }, o?.content)); }
      if (!m.meta.step) box.append(...endView(m, lastUser, i));
    }
    if (chat.summary && m.seq === chat.summary_seq) { log.querySelectorAll('.user,.reply').forEach(n => n.classList.add('old')); log.append(el('div', 'divide', 'Earlier messages summarised')); const d = el('details', '', '<summary>Show summary</summary>'), t = el('div'); d.append(t); Rich.render(t, chat.summary, true); log.append(d); box = null; }
  });
}
const VERDICT = /^\s*\*\*(Looks right|Small problems|Serious problems)[.:]?\*\*[.:]?/i;
function reviewView(m) {
  const b = tinted('article', 'review', S.models[m.meta.by]); b.append(el('h4', '', `${icon('review')}<span>Second opinion from ${esc(S.models[m.meta.by]?.name || 'the other model')}</span>`));
  for (const x of m.meta.steps || []) b.append(stepView({ name: 'run_python', args: { code: x.code }, state: 'done' }, x.text));
  const t = el('div'); b.append(t); Rich.render(t, m.content, true); const a = el('div', 'bar-acts'); a.append(act('copy', 'Copy as Markdown', x => Rich.copy(x, m.content)));
  if (!/^\s*\*\*Looks right/i.test(m.content) && chat.messages.at(-1) === m) { const f = el('button', 'btn small', 'Correct the answer'); f.onclick = () => send({ text: `Another model checked your last answer and wrote this:\n\n${m.content.trim()}\n\nDecide which points are right, then write the corrected answer. Mention any point you disagree with.` }); a.append(f); }
  const st = el('span', 'stat'); st.textContent = statText(m.meta.stats); a.append(st); b.append(a); return b;
}
// Every model but the one that wrote the answer can check it. Those built on another base come first: a version of the same model tends to make the same mistakes.
const checkers = m => { const mine = m.meta.stats?.model || S.engine.model, twin = x => x.base === S.models[mine]?.base; return Object.entries(S.models).filter(([k]) => k !== mine).map(([id, x]) => ({ id, name: x.name, model: x, twin: twin(x) })).sort((a, b) => a.twin - b.twin); };
let toCheck = null; // the answer and the button that the list of checkers was opened for
$('#check-pop').addEventListener('toggle', e => {
  const p = $('#check-pop'); if (e.newState !== 'open' || !toCheck) return; const at = toCheck.at.getBoundingClientRect(); above(p, toCheck.at); p.style.top = 'auto';
  if (at.top - p.offsetHeight < 20) { p.style.bottom = 'auto'; p.style.top = at.bottom + 8 + 'px'; }
  const gone = () => { if (Math.abs(toCheck.at.getBoundingClientRect().top - at.top) > 30) p.hidePopover(); }; document.addEventListener('scroll', gone, { capture: true, passive: true });
  p.addEventListener('toggle', () => document.removeEventListener('scroll', gone, { capture: true }), { once: true });
});
function pickChecker(m, at) {
  toCheck = { at }; const p = $('#check-pop'); p.innerHTML = '<h3>Check with</h3>';
  for (const c of checkers(m)) { const b = tinted('button', 'pick-model', c.model, `<i></i><span>${esc(c.name)}${c.twin ? '<small>Same base model: may miss the same mistakes</small>' : ''}</span>`); b.type = 'button'; b.onclick = () => { p.hidePopover(); review(m, c.id); }; p.append(b); }
}
async function review(m, by) {
  if (busy()) return;
  try { const back = m.meta.stats?.model; chat = await api(`/chats/${chat.id}/review`, { model: by, seq: m.seq, back }); follow(chat.id); } catch (e) { notice(e.message); }
}
function checks(m) {
  const c = m.meta.check || {}, out = [], q = l => l.map(x => `<b>${esc(x)}</b>`).join(', '), n = c.numbers;
  if (n) { const bad = [n.changed.length && 'Changed: ' + q(n.changed), n.added.length && 'Not in the original: ' + q(n.added), n.missing.length && 'Left out: ' + q(n.missing)].filter(Boolean), hard = n.changed.length || n.added.length || (n.missing.length && !n.shorten);
    out.push(bad.length ? el('p', 'checked' + (hard ? ' bad' : ''), `${icon('calc')}<span>${bad.join('. ')}.</span>`) : el('p', 'checked', `${icon('check')}<span>${n.total === 1 ? 'The number matches' : `All ${n.total} numbers and references match`} the original.</span>`)); }
  if (c.units?.length) out.push(el('p', 'checked bad', `${icon('calc')}<span>Wrong conversion${c.units.length > 1 ? 's' : ''}: ${q(c.units)}</span>`));
  if (c.links?.length) out.push(el('p', 'checked bad', `${icon('web')}<span>Not found in any search result or document: ${q(c.links)}</span>`));
  if (c.fit) out.push(el('p', 'checked bad', `${icon('calc')}<span>The fit does not describe the data: <b>χ²/dof = ${esc(c.fit)}</b></span>`));
  return out;
}
const PAPER = /arxiv\.org\/(abs|pdf|html)\/|doi\.org\/10\.|inspirehep\.net\/literature\/\d|\b10\.\d{4,9}\/\S|arXiv:\s?\d{4}\.\d/i, paperLinks = t => [...new Set([...t.matchAll(/https?:\/\/[^\s<>"'\]]+|\b10\.\d{4,9}\/[^\s"<>)\]}]+|arXiv:\s?\d{4}\.\d{4,5}/gi)].map(m => m[0].replace(/[).,;]+$/, x => (x.startsWith(')') && m[0].includes('(') ? ')' : ''))).filter(u => PAPER.test(u)))];
async function bibtex(b, m) {
  const o = b.innerHTML; b.disabled = true; b.textContent = 'Fetching…';
  try { const r = await api('/bibtex', { urls: paperLinks(m.content) }); if (!r.count) throw Error('No BibTeX found.'); await navigator.clipboard.writeText(r.text + '\n'); b.textContent = `Copied ${r.count}`; if (r.missing.length) notice('No BibTeX found for ' + r.missing.join(', ')); } catch (e) { notice(e.message); b.innerHTML = o; }
  b.disabled = false; setTimeout(() => (b.innerHTML = o), 1800);
}
function userView(m) {
  const u = el('div', 'user'); if (m.meta.docs?.length) { const d = el('div', 'docs'); for (const x of m.meta.docs) d.append(x.image ? thumb(x) : el('span', 'doc', `${icon('doc')}<span>${esc(x.name)}</span>`)); u.append(d); }
  const b = el('div', 'bubble'); b.textContent = m.content; const a = el('div', 'bar-acts'); a.append(act('edit', 'Edit', () => edit(m)), act('copy', 'Copy', x => Rich.copy(x, m.content))); u.append(b, a); return u;
}
function endView(m, user, i) {
  const r = [], s = m.meta.stats;
  if (m.meta.error) r.push(el('p', 'warn', esc(m.meta.error))); if (m.meta.stopped) r.push(el('p', 'note', 'Stopped.')); if (m.meta.cut) r.push(el('p', 'note', 'Length limit reached. Ask to continue.'));
  r.push(...checks(m)); const a = el('div', 'bar-acts'); if (m.content) a.append(act('copy', 'Copy as Markdown', b => Rich.copy(b, m.content)));
  if (user) a.append(act('redo', 'Regenerate', () => send({ redo: chat.messages.find(x => x.seq > user.seq)?.seq, web: user.meta.web }))); if (m.meta.full) { const b = el('button', 'btn small', 'Summarise chat'); b.onclick = summarise; a.append(b); }
  if (m.content && PAPER.test(m.content) && paperLinks(m.content).length) { const b = el('button', 'btn ghost small', `${icon('cite')}BibTeX`); b.title = 'Copy BibTeX for the cited papers'; b.onclick = () => bibtex(b, m); a.append(b); }
  const others = checkers(m); if (m.content && !m.meta.error && others.length) {
    const one = others.length === 1, b = el('button', 'btn ghost small', `${icon('review')}${one ? 'Check with ' + esc(others[0].name) : 'Check with…'}`); b.title = 'Second opinion from another model';
    if (one) b.onclick = () => review(m, others[0].id); else { b.setAttribute('popovertarget', 'check-pop'); b.setAttribute('aria-haspopup', 'dialog'); b.onclick = () => pickChecker(m, b); } a.append(b);
  }
  const t = el('span', 'stat'); t.textContent = statText(s); if (s?.out) t.title = statTip(s); a.append(t); r.push(a); return r;
}
const STARTS = [['doc', 'Summarise a paper', () => $('#file').click()], ['find', 'Find recent papers', 'Find the most recent papers on '], ['web', 'Look something up with sources', 'Search the web and tell me, with sources, '], ['calc', 'Animate or plot an idea', 'Make a small animation that shows ']];
const STARTS_FOLDER = [['folder', 'Describe the folder', 'Look through this folder. Tell me briefly what it holds and what could be worked out from it.'], ['calc', 'Plot the data', 'Read the notes, then make an overview figure of the data.'], ['check', 'Check the data', 'Check the data files for missing values, odd points and anything that does not agree with the notes.'], ['doc', 'Compare with a paper', 'Compare the data with what the paper in this folder says about ']];
function hello(log) {
  const pr = project(), h = el('div', 'hello', `<h2>${pr ? esc(pr.name) : 'What are you working on?'}</h2>${pr ? '' : '<p>Runs on this Mac. Only web searches leave it.</p>'}`), l = el('div', 'starts');
  if (!customNow()) for (const [ic, label, f] of folder ? STARTS_FOLDER : STARTS) { const b = el('button', '', `${icon(ic)}<span>${label}</span>`); b.onclick = typeof f === 'string' ? () => { $('#text').value = f; grow(); $('#text').focus(); } : f; l.append(b); } h.append(l); log.append(h);
}

/* ---------- live reply ---------- */
function follow(id) {
  stream?.close(); const box = el('article', 'reply'); $('#log').append(box); const title = el('p', 'note'); title.hidden = true; box.append(title); const parts = { steps: el('div'), think: null, text: el('div'), phase: el('div', 'phase') }; box.append(parts.steps, parts.text, parts.phase);
  live = { id, content: '', reasoning: '', steps: [], stats: {}, phase: 'waiting', t: Date.now() }; let queued = false, clock;
  const L = live;
  const paint = () => { queued = false; if (live !== L) return;
    if (L.reasoning) { if (!parts.think) { parts.think = thinkView('', false); box.insertBefore(parts.think, parts.text); } const b = parts.think.lastChild, low = b.scrollHeight - b.scrollTop - b.clientHeight < 24; b.textContent = L.reasoning; if (!L.content && low) b.scrollTop = 1e6; parts.think.querySelector('span').textContent = L.content ? 'Thinking' : 'Thinking…'; } else if (parts.think) { parts.think.remove(); parts.think = null; }
    if (L.kind === 'summary') { parts.text.textContent = ''; } else Rich.render(parts.text, L.content, false);
    phase(); keepUp(); };
  const later = () => { if (!queued) { queued = true; setTimeout(() => requestAnimationFrame(paint), 40); if (document.hidden) setTimeout(paint, 60); } };
  // The spinner and bar are created once and only shown or hidden, so the animation never restarts while text streams in.
  parts.phase.innerHTML = '<i class="spin"></i><span class="track"><i></i></span><span></span>'; const [spin, track, label] = parts.phase.children;
  const phase = () => { const p = L.progress, s = L.stats; let t = '', bar = null;
    if (L.phase === 'loading') t = `Loading ${S.models[L.model]?.name || 'the model'}, ${Math.round((Date.now() - L.t) / 1000)} s`;
    else if (L.phase === 'waiting') t = 'Waiting for the engine';
    else if (L.phase === 'reading') { const left = p && p.done > 0 && p.ms > 400 ? ((p.total - p.done) * p.ms) / p.done : 0; t = 'Reading'; if (p && p.total > 400) { bar = (100 * p.done) / p.total; t = `Reading ${num(p.done)} of ${num(p.total)} tokens${left > 1500 ? `, about ${dur(left)} left` : ''}`; } }
    else if (L.phase === 'tools') t = 'Working';
    else if (L.phase === 'writing') t = L.kind === 'summary' ? 'Summarising the chat' : `${s.rate ? s.rate.toFixed(0) + ' tokens/s, ' : ''}${num(s.out || 0)} tokens, ${dur(Date.now() - L.t)}`;
    parts.phase.hidden = !t; spin.hidden = bar != null; track.hidden = bar == null; if (bar != null) track.firstChild.style.width = bar + '%'; if (label.textContent !== t) label.textContent = t; };
  // What has not changed stays as it is: figures do not load again and the page does not jump.
  const steps = () => { const want = L.steps.flatMap(s => (s.role === 'user' ? [['user', s.content]] : [...(s.reasoning ? [['think', s.reasoning]] : []), ...(s.content ? [['text', s.content]] : []), ...s.steps.map(x => ['step', x])])), at = parts.steps;
    want.forEach(([kind, x], i) => { const key = kind + JSON.stringify(x), old = at.children[i]; if (old?._key === key) return; let n;
      if (kind === 'user') { n = el('div', 'user'); const b = el('div', 'bubble'); b.textContent = x; n.append(b); } else if (kind === 'think') n = thinkView(x); else if (kind === 'text') { n = el('div'); n.style.marginBottom = '10px'; } else n = stepView(x);
      n._key = key; const was = old?.matches('details') ? old : old?.querySelector('details'), now = n.matches('details') ? n : n.querySelector('details'); if (was?.open && now) now.open = true; if (old) old.replaceWith(n); else at.append(n); if (kind === 'text') Rich.render(n, x, true); });
    while (at.children.length > want.length) at.lastChild.remove(); };
  stream = new EventSource(`/api/chats/${id}/events`); const on = (t, f) => stream.addEventListener(t, e => { if (live === L) f(JSON.parse(e.data)); });
  on('snapshot', v => { Object.assign(L, v); if (L.kind === 'review') { title.hidden = false; title.textContent = `Second opinion from ${S.models[L.by]?.name || 'the other model'}`; } steps(); paint(); drawNotes(); }); on('phase', v => { Object.assign(L, v); if (v.phase !== 'reading') L.progress = null; if (v.phase === 'tools') { L.content = L.reasoning = ''; } later(); });
  on('progress', v => { L.progress = v; later(); }); on('stats', v => { L.stats = v; drawContext(); }); on('delta', v => { L[v.k] += v.s; later(); }); on('steps', v => { L.steps = v; steps(); keepUp(); }); on('problem', v => { L.problem = v.message; });
  on('clear', () => { L.content = L.reasoning = ''; paint(); }); on('notes', v => { L.notes = v; drawNotes(); }); on('unsent', v => { box$().value = [...v, box$().value].filter(Boolean).join('\n\n'); grow(); });
  const end = async () => { clearInterval(clock); stream?.close(); stream = null; live = null; drawNotes(); const c = await api('/chats/' + id).catch(() => null); drawSend(); if (chat?.id !== id || !c) return; const top = $('#scroll').scrollTop; chat = c; settle(box); if (follows) { calm = Date.now() + 3000; keepUp(); } else $('#scroll').scrollTop = top; drawEnd(); drawContext(); warnFull(); if (L.problem) notice(L.problem); refresh(); };
  on('done', end); on('idle', end); stream.onerror = () => { if (live === L) { stream?.close(); setTimeout(() => live === L && (live = null, box.remove(), openChat(id)), 1500); } };
  clock = setInterval(() => (live === L ? phase() : clearInterval(clock)), 500); drawSend(); phase(); toEnd();
}
// Keeps the finished reply's own DOM (so a running animation does not restart) and only adds the footer.
function settle(box) {
  if (chat.messages.findLast(x => x.role === 'user')?.meta.steer) return drawLog();
  const m = chat.messages.at(-1), user = [...chat.messages].reverse().find(x => x.role === 'user'); if (!m || m.role !== 'assistant' || m.meta.step || chat.summary_seq === m.seq) return drawLog();
  box.querySelector(':scope>.phase')?.remove(); box.querySelector(':scope>p.note')?.remove(); const t = box.children[box.children.length - 1]; Rich.render(t, m.content || '', true); const th = box.querySelector(':scope>.think span'); if (th) th.textContent = 'Thinking';
  const outs = chat.messages.filter(x => x.role === 'tool' && x.seq > user.seq); box.querySelectorAll('.step').forEach((d, i) => { const o = outs[i]; if (o && !d.querySelector('pre')) d.append(el('pre', '', esc(o.content))); else if (o) d.querySelector('pre').textContent += '\n\n→ ' + o.content; });
  box.append(...endView(m, user)); $('#title').textContent = chat.title;
}
// The page follows an answer while it is written, until the user scrolls up, however little. Back at the bottom, it follows again.
let follows = true, calm = 0, gliding = 0, topWas = 0, highWas = 0; const pane = $('#scroll'), below = () => pane.scrollHeight - pane.scrollTop - pane.clientHeight, still = matchMedia('(prefers-reduced-motion: reduce)');
const drawEnd = () => { $('#bottom').hidden = below() < (live && !follows ? 40 : 200); };
const toEnd = () => { follows = true; calm = Date.now() + 3000; pane.scrollTop = pane.scrollHeight; };
const glide = () => { gliding = 0; const d = below(); if (!follows || d < 1) return; if (still.matches || document.hidden || d > pane.clientHeight) { pane.scrollTop = pane.scrollHeight; return; } pane.scrollTop += Math.max(1, d * 0.3); gliding = requestAnimationFrame(glide); };
const keepUp = () => { if (!follows || !(live || Date.now() < calm)) return; if (document.hidden) pane.scrollTop = pane.scrollHeight; else if (!gliding) gliding = requestAnimationFrame(glide); };
const letGo = () => { follows = false; calm = 0; drawEnd(); };
pane.addEventListener('scroll', () => { const top = pane.scrollTop, high = pane.scrollHeight; if (top < topWas - 0.5 && high >= highWas && below() > 1) follows = false; else if (top > topWas && below() < 24) follows = true; topWas = top; highWas = high; drawEnd(); }, { passive: true });
pane.addEventListener('wheel', e => { if (e.deltaY < 0 && pane.scrollTop > 0 && !e.ctrlKey) letGo(); }, { passive: true }); pane.addEventListener('pointerdown', () => (calm = 0), { passive: true });
new ResizeObserver(() => { keepUp(); drawEnd(); }).observe($('#log')); // figures and snippets that get their height later
$('#bottom').onclick = toEnd;
function warnFull() { const c = parts(); if (c.used / c.cap > 0.8) notice(`Context ${Math.round((100 * c.used) / c.cap)}% full.`, 'Summarise chat', summarise); }

/* ---------- composer ---------- */
const box = $('#text'), grow = () => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 'px'; };
// While an answer is being written, the button stops it, or sends what has been typed in the meantime.
const box$ = () => $('#text'), steering = () => busy() && live.id && (live.kind || 'reply') === 'reply' && !!box.value.trim();
function drawSend() { const b = $('#send'), halt = busy() && !steering(); b.innerHTML = icon(halt ? 'stop' : 'up'); b.setAttribute('aria-label', halt ? 'Stop' : 'Send'); b.title = halt ? 'Stop (Esc)' : busy() ? 'Send after the current step (Enter)' : 'Send (Enter)'; b.disabled = !busy() && !box.value.trim() && !attached.some(d => d.id); $('#halt').hidden = !steering(); }
async function steer(o) { if (!live?.id) return; const id = live.id, text = o.text; if (text) { box.value = ''; grow(); drawSend(); } try { await api(`/chats/${id}/steer`, o); } catch (e) { if (text) { box.value = text; grow(); drawSend(); } notice(e.message); } }
// Messages that wait for the current step to end.
function drawNotes() {
  const w = $('#waiting'), l = live?.notes || []; w.hidden = !l.length; w.innerHTML = ''; if (!l.length) return;
  const t = el('span'); t.textContent = l.join(' · '); const now = el('button', 'btn small', 'Send now'); now.type = 'button'; now.title = 'Interrupt the current thought'; now.onclick = () => steer({ now: true });
  const x = act('x', 'Take back', () => { const text = live.notes.join('\n\n'); steer({}).then(() => { box.value = [text, box.value].filter(Boolean).join('\n\n'); grow(); drawSend(); box.focus(); }); }); x.type = 'button'; w.append(el('small', '', 'After this step'), t, now, x);
}
let editing = null, folder = null, folderInfo = null;
function edit(m) { if (busy()) return; editing = m.seq; box.value = m.content; attached = (m.meta.docs || []).map(d => ({ ...d })); drawChips(); grow(); drawSend(); box.focus(); notice('Sending replaces this message and all later ones.', 'Cancel', () => { editing = null; box.value = ''; attached = []; drawChips(); grow(); drawSend(); notice(); }); }
function notice(t, label, f) { const n = $('#notice'); n.hidden = !t; n.innerHTML = ''; if (!t) return; n.append(el('span', '', esc(t))); if (label) { const b = el('button', 'btn small', label); b.type = 'button'; b.onclick = () => { notice(); f(); }; n.append(b); } const x = act('x', 'Dismiss', () => notice()); x.type = 'button'; if (label !== 'Cancel') n.append(x); }
async function send(o = {}) {
  if (busy()) return; const text = o.text ?? box.value, docs = attached.filter(d => d.id); if (!o.redo && !text.trim() && !docs.length) return; if (attached.some(d => d.loading)) return notice('Still reading a document.');
  live = { stats: {} }; drawSend(); notice();
  try {
    const c = await api('/send', { chat: chat?.id, model: S.engine.status === 'ready' ? S.engine.model : model(), ...(!chat && { project: proj, custom }), ...((!chat || folder !== (chat.folder || null)) && { folder }), effort: $('#effort').value, web, ...(o.redo ? { redo: o.redo, web: o.web ?? web } : { text, attached: docs.map(({ id, mode }) => ({ id, mode })), ...(editing && { edit: editing }) }) });
    if (!o.redo && !o.text) { box.value = ''; attached = []; editing = null; drawChips(); grow(); }
    chat = c; custom = null; folder = c.folder || null; drawTune(); history.replaceState(null, '', '#' + c.id); drawLog(); follow(c.id); refresh();
  } catch (e) { live = null; notice(e.message); drawSend(); }
}
Rich.onFix = t => send({ text: `The live snippet did not work. Error: ${t}. Please correct it and send the whole snippet again.` });
$('#form').onsubmit = e => { e.preventDefault(); steering() ? steer({ text: box.value.trim() }) : busy() ? stopReply() : send(); }; $('#halt').onclick = () => stopReply();
const stopReply = () => live?.id && api(`/chats/${live.id}/stop`, {});
box.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (steering()) steer({ text: box.value.trim() }); else if (!busy()) send(); } }; box.oninput = () => { grow(); drawSend(); }; box.onfocus = () => ahead();
// Office programs put a picture of the copied cells or text next to the text itself; then the text is what is wanted.
box.onpaste = e => { let f = [...e.clipboardData.files]; if (!f.length || (e.clipboardData.getData('text/plain') && f.every(x => x.type.startsWith('image/')))) return; e.preventDefault(); const t = new Date().toLocaleTimeString('en-GB').replaceAll(':', '.'); upload(f.map(x => (/^image\.\w+$/.test(x.name) ? new File([x], `Pasted ${t}.${x.name.split('.').pop()}`, { type: x.type }) : x))); };
// In a chat with a folder, Web starts off and is not remembered: a search could carry something from the files out of this Mac.
$('#web').onclick = () => { web = !web; if (!folder) store.set('web', web); drawWeb(); }; const homeWeb = () => { web = folder ? false : store.get('web', true); drawWeb(); }; const drawWeb = () => $('#web').setAttribute('aria-pressed', web);
$('#effort').onchange = e => { store.set('effort-' + e.target.dataset.for, e.target.value); ahead(); };
let at; function ahead() { clearTimeout(at); at = setTimeout(() => { if (!busy() && S.engine.status === 'ready' && !editing) api('/ahead', { chatId: chat?.id, folder, custom: customNow(), effort: $('#effort').value, attached: attached.filter(d => d.id).map(({ id, mode }) => ({ id, mode })) }).catch(() => {}); }, 250); }
/* documents */
function drawChips() {
  const c = $('#chips'); c.innerHTML = '';
  if (folder) { const i = folderInfo?.folder === folder ? folderInfo : null, x = el('div', 'chip', `${icon('folder')}<span title="${esc(folder)}">${esc(NAME(folder))}</span><small>${!i || i.status === 'unknown' ? '' : i.status === 'indexing' ? `reading ${num(i.done)} of ${num(i.total)} files…` : `${num(i.total - i.skipped > 0 ? i.total : 0)} files, read-only`}</small>`), b = act('x', 'Remove folder', () => { folder = null; homeWeb(); drawChips(); if (!chat) drawLog(); ahead(); }), s = el('button', 'btn small ghost', 'Show files'); s.type = 'button'; s.setAttribute('popovertarget', 'files-pop'); b.type = 'button'; x.append(s, b); c.append(x); if (!i || i.status === 'indexing') { clearTimeout(drawChips.t); drawChips.t = setTimeout(async () => { const f = folder; if (!f) return; const n = await api('/folder?path=' + encodeURIComponent(f)).catch(() => null); if (n && f === folder) { folderInfo = { ...n, folder: f }; drawChips(); } }, 900); } }
  const m = S.models[model()] || { read: 200, inline: 8000 };
  for (const d of attached) {
    const x = el('div', 'chip' + (d.error ? ' bad' : ''), `${icon('doc')}<span title="${esc(d.name)}">${esc(d.error ? `${d.name}: ${d.error}` : d.name)}</span>`);
    if (d.image) { x.classList.add('pic'); x.firstChild.replaceWith(thumb(d)); } if (d.loading) x.append(el('small', '', 'reading…')); else if (!d.error && !d.image) { const whole = d.mode === 'full' || (d.mode !== 'search' && d.tokens <= m.inline), s = el('select', '', `<option value="full">Full text, ${dur((d.tokens / m.read) * 1000)}</option><option value="search">Search only</option>`); s.value = whole ? 'full' : 'search'; s.title = `${num(d.tokens)} tokens, ${d.npages} ${d.unit}${d.npages > 1 ? 's' : ''}`; s.onchange = () => { d.mode = s.value; ahead(); }; x.append(s); }
    const b = act('x', 'Remove ' + d.name, () => { attached = attached.filter(y => y !== d); drawChips(); drawSend(); }); b.type = 'button'; x.append(b); c.append(x);
  }
  const h = pictureHint(); if (h) c.append(h);
}
async function useFolder(f) { try { await api('/use-folder', { folder: f }).then(i => { folder = i.folder; folderInfo = i; }); const was = web; homeWeb(); if (!chat) drawLog(); ahead(); notice(was ? 'Web is off to keep the folder’s contents on this Mac.' : ''); } catch (e) { notice(e.message); } drawChips(); box.focus(); }
async function upload(files) {
  for (const f of files) { const d = { name: f.name, loading: true }; attached.push(d); drawChips();
    (async () => { try { if (f.size > 80e6) throw Error('larger than 80 MB'); const r = await fetch('/api/upload?name=' + encodeURIComponent(encodeURIComponent(f.name)), { method: 'POST', headers: { 'X-Chat': '1' }, body: f }), j = await r.json(); if (!r.ok) throw Error(j.error); Object.assign(d, j); } catch (e) { d.error = e.message; } d.loading = false; drawChips(); drawSend(); ahead(); })(); }
  box.focus();
}
const FILE_ICON = n => (/\.(csv|tsv|dat|asc|tab|out|xy|xls[xm]?)$/i.test(n) ? 'f-table' : /\.(root|h5|hdf5|hdf|npy|npz)$/i.test(n) ? 'f-data' : /\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i.test(n) ? 'f-image' : /\.(py|ipynb|js|mjs|c|cc|cpp|h|hpp|f90|f|jl|r|sh|json|ya?ml|toml|xml|html?)$/i.test(n) ? 'calc' : /\.pdf$/i.test(n) ? 'doc' : 'f-text');
// What the folder holds. A click on a file puts its name into the message.
$('#files-pop').addEventListener('toggle', async e => {
  if (e.newState !== 'open') return; const p = $('#files-pop'); p.innerHTML = ''; above(p, $('#chips')); const l = await api('/folder/files?path=' + encodeURIComponent(folder)).catch(() => []); if (!l.length) p.append(el('h3', '', 'No readable files'));
  const file = (f, name) => { const b = el('button', 'pickfile', `${icon(FILE_ICON(f.name))}<span>${esc(name)}</span>`); b.type = 'button'; b.title = f.name; b.onclick = () => { p.hidePopover(); const v = box.value; box.value = v + (v && !/\s$/.test(v) ? ' ' : '') + f.name + ' '; grow(); drawSend(); box.focus(); }; return b; };
  // Files first, then the subfolders, closed; what is inside one is drawn when it is opened.
  const level = (to, files, base) => {
    const subs = new Map(); for (const f of files) { const r = f.name.slice(base.length), i = r.indexOf('/'); if (i < 0) to.append(file(f, r)); else subs.set(r.slice(0, i), [...(subs.get(r.slice(0, i)) || []), f]); }
    for (const [d, inside] of subs) { const x = el('details', 'sub', `<summary class="pickfile">${icon('folder')}<span>${esc(d)}</span><small>${num(inside.length)}</small></summary>`), in_ = el('div'); x.append(in_); x.ontoggle = () => { if (x.open && !in_.firstChild) level(in_, inside, `${base}${d}/`); }; to.append(x); }
  };
  level(p, l, '');
});
$('#file').onchange = e => { upload([...e.target.files]); e.target.value = ''; };
$('#attach-pop').addEventListener('toggle', async e => { if (e.newState !== 'open') return; const p = $('#attach-pop'); p.innerHTML = ''; above(p, $('#attach')); const b = el('button', 'pickdoc', `${icon('plus')}<span>Choose files…</span>`); b.type = 'button'; b.onclick = () => { p.hidePopover(); $('#file').click(); }; const g = el('button', 'pickdoc', `${icon('folder')}<span>Use a folder, read-only…</span>`); g.type = 'button'; g.onclick = async () => { p.hidePopover(); const r = await api('/pick-folder', {}).catch(() => ({})); if (r.folder) useFolder(r.folder); }; p.append(b, g); const l = await api('/docs'); if (l.length) p.append(el('h3', '', 'Used before'));
  for (const d of l) { const r = el('div', 'row-doc'), k = el('button', 'pickdoc', `${icon('doc')}<span>${esc(d.name)}</span><small>${d.image ? 'picture' : `${d.npages} ${d.unit}${d.npages > 1 ? 's' : ''}`}</small>`); k.type = 'button'; k.onclick = () => { if (!attached.some(x => x.id === d.id)) attached.push({ ...d }); drawChips(); drawSend(); p.hidePopover(); box.focus(); ahead(); }; const x = act('x', 'Forget ' + d.name, async () => { p.hidePopover(); if (await ask('Remove this document from the app?', `The app deletes its copy of “${d.name}”. Your original file is not touched.`, 'Remove')) await api('/docs/' + d.id, null, 'DELETE'); }); x.type = 'button'; r.append(k, x); p.append(r); } });
let depth = 0; addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { depth++; $('#drop').hidden = false; } }); addEventListener('dragleave', () => { if (depth && !--depth) $('#drop').hidden = true; }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); depth = 0; $('#drop').hidden = true; if (e.dataTransfer.files.length) upload([...e.dataTransfer.files]); });

/* ---------- advanced mode ---------- */
// custom: what was chosen for a chat that has not begun yet. Null follows the project; { on: false } is the standard whatever the project says.
let custom = null; const ofProject = () => { const c = (chat ? S.projects?.find(p => p.id === chat.project) : project())?.custom; return c?.on ? c : null; };
const customNow = () => { const c = (chat ? chat.custom : custom) || ofProject(); return c?.on ? c : null; }, WEBTOOLS = ['web_search', 'search_papers', 'open_page'];
const customText = c => (!c?.on ? 'Standard' : ['Custom', c.system ? `${num(Math.ceil(c.system.length / 3.6))}-token prompt` : 'no system prompt', c.tools.length ? `${c.tools.length} tool${c.tools.length > 1 ? 's' : ''}` : 'no tools', ...Object.entries(c.sampling).map(([k, v]) => `${LABEL[k].toLowerCase()} ${v}`)].join(', '));
const LABEL = { temperature: 'Temperature', top_p: 'Top p', top_k: 'Top k', min_p: 'Min p', repeat_penalty: 'Repeat penalty', presence_penalty: 'Presence penalty', seed: 'Seed', thinking: 'Thinking limit', max_tokens: 'Answer limit' };
function drawTune() { const c = customNow(), b = $('#tune'); b.setAttribute('aria-pressed', !!c); b.title = c ? customText(c) : 'Advanced: system prompt, tools, sampling'; $('#web').hidden = !!c && !c.tools.some(t => WEBTOOLS.includes(t)); if (!chat && c) sizeOf(c); }
// Resolves to the new settings, or to undefined when nothing was changed.
async function editCustom(own, above, forProject) {
  const d = await api('/custom?model=' + model()), on = $('#custom-on'), tools = $('#custom-tools'), nums = $('#custom-sampling'), form = $('#custom-form'); fail('#custom-fail');
  on.innerHTML = [['', above ? 'From the project' : 'Standard'], ...(above ? [['off', 'Standard']] : []), ['on', 'Custom']].map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); on.value = own?.on ? 'on' : own && above ? 'off' : '';
  const box = tools.getElementsByTagName('input');
  const fill = c => { $('#custom-system').value = c.system; $('#custom-notes').checked = c.notes; tools.innerHTML = ''; for (const t of d.tools) { const l = el('label', 'tick', `<input type="checkbox" value="${esc(t.name)}"><span title="${esc(t.about)}">${esc(t.name.replaceAll('_', ' '))}</span><small>${t.name === 'look_at_files' ? 'with a folder, ' : ''}about ${num(t.tokens)} tokens</small>`); l.firstChild.checked = c.tools.includes(t.name); tools.append(l); }
    nums.innerHTML = ''; for (const [k, [lo, hi, whole]] of Object.entries(d.range)) { const l = el('label', '', LABEL[k]), i = el('input'); Object.assign(i, { type: 'number', name: k, min: lo, max: hi, step: whole ? 1 : 'any', placeholder: d.sampling[k] ?? (k === 'seed' ? 'random' : k === 'thinking' ? 'by level' : ''), value: c.sampling[k] ?? '' }); l.append(i); nums.append(l); } };
  const draw = () => { form.hidden = on.value !== 'on'; $('#custom-says').textContent = on.value === 'on' ? (chat && !forProject ? 'A new prompt or other tools make the model read this chat again.' : '') : on.value === '' && above ? customText(above) : 'The app’s own prompt, tools and sampling.'; };
  fill((own?.on && own) || above || store.get('custom', null) || { system: '', tools: [], notes: false, sampling: {} }); on.onchange = draw; draw();
  $('#custom-fill').onclick = () => { $('#custom-system').value = d.system; }; $('#custom-clear').onclick = () => { $('#custom-system').value = ''; }; $('#custom-all').onclick = () => { for (const i of box) i.checked = true; }; $('#custom-none').onclick = () => { for (const i of box) i.checked = false; };
  return new Promise(done => { let out; $('#custom-save').onclick = () => {
    if (on.value === 'on') { if ([...nums.querySelectorAll('input')].some(i => !i.reportValidity())) return; out = { on: true, system: $('#custom-system').value.trim(), notes: $('#custom-notes').checked, tools: [...box].filter(i => i.checked).map(i => i.value), sampling: Object.fromEntries([...nums.querySelectorAll('input')].filter(i => i.value !== '').map(i => [i.name, +i.value])) }; store.set('custom', out); }
    else out = on.value === 'off' ? { on: false } : null; $('#custom').close(); }; $('#custom').addEventListener('close', () => done(out), { once: true }); $('#custom').showModal(); });
}
$('#custom').onkeydown = e => { if (e.key === 'Enter' && e.target.type === 'number') { e.preventDefault(); $('#custom-save').click(); } };
$('#tune').onclick = async () => { try { const v = await editCustom(chat ? chat.custom : custom, ofProject()); if (v === undefined) return; if (chat) { await api('/chats/' + chat.id, { custom: v }, 'PATCH'); chat.custom = v; } else { custom = v; drawLog(); } drawTune(); drawContext(); ahead(); } catch (e) { notice(e.message); } };
// The length of a custom start, for the context bar of a chat that has not begun.
let costs = null; const sizeOf = async c => { costs ||= Object.fromEntries((await api('/custom')).tools.map(t => [t.name, t.tokens])); if (customNow() === c && !chat) drawContext(); }, customSize = c => Math.ceil(c.system.length / 3.6) + c.tools.reduce((n, t) => n + (t === 'look_at_files' && !folder ? 0 : costs?.[t] || 0), 0);
/* ---------- projects and queue ---------- */
// A list of documents to tick, with a button to add files.
function docPicker(at, chosen) {
  const ids = new Set(chosen.map(d => d.id)), known = new Map(chosen.map(d => [d.id, d])); at.ids = ids;
  const draw = async () => { for (const d of await api('/docs')) if (!known.has(d.id)) known.set(d.id, d); at.innerHTML = ''; for (const d of known.values()) { const l = el('label', 'tick'), c = el('input'); c.type = 'checkbox'; c.checked = ids.has(d.id); c.onchange = () => (c.checked ? ids.add(d.id) : ids.delete(d.id)); l.append(c, el('span', '', esc(d.name))); at.append(l); }
    const b = el('button', 'btn small', `${icon('plus')}Add files…`); b.type = 'button'; b.onclick = () => { const f = el('input'); f.type = 'file'; f.multiple = true; f.onchange = async () => { b.disabled = true; b.textContent = 'Reading…'; for (const x of f.files) try { const r = await fetch('/api/upload?name=' + encodeURIComponent(encodeURIComponent(x.name)), { method: 'POST', headers: { 'X-Chat': '1' }, body: x }), j = await r.json(); if (!r.ok) throw Error(j.error); known.set(j.id, j); ids.add(j.id); } catch (e) { at.after(el('p', 'fail', esc(`${x.name}: ${e.message}`))); } draw(); }; f.click(); }; at.append(b); };
  at.parentNode.querySelectorAll('.fail').forEach(x => x.remove()); return draw();
}
const fail = (id, t) => { const f = $(id); f.hidden = !t; f.textContent = t || ''; };
function editProject(p) {
  $('#project-title').textContent = p ? 'Edit project' : 'New project'; $('#project-name').value = p?.name || ''; $('#project-text').value = p?.instructions || ''; $('#project-folder').value = p?.folder || ''; $('#project-delete').hidden = !p; fail('#project-fail'); let own = p?.custom || null; const say = () => ($('#project-custom').textContent = customText(own)); say(); $('#project-tune').onclick = async () => { const v = await editCustom(own, null, true); if (v !== undefined) { own = v; say(); } }; docPicker($('#project-docs'), p?.docs || []);
  $('#project-pick').onclick = async () => { const r = await api('/pick-folder', {}).catch(() => ({})); if (r.folder) $('#project-folder').value = r.folder; };
  $('#project-save').onclick = async () => { try { const n = await api('/projects', { id: p?.id, name: $('#project-name').value, instructions: $('#project-text').value, folder: $('#project-folder').value.trim() || null, docs: [...$('#project-docs').ids], custom: own }); S.projects = await api('/projects'); $('#project').close(); proj = n.id; store.set('project', proj); drawProjects(); drawChats(); drawTune(); if (!chat) openChat(); else if (!p) fresh(); } catch (e) { fail('#project-fail', e.message); } };
  $('#project-delete').onclick = async () => { if (!(await ask('Delete this project?', `The chats of “${p.name}” are kept. Files are not touched.`, 'Delete'))) return; await api('/projects/delete', { id: p.id }); S.projects = await api('/projects'); $('#project').close(); drawProjects(); refresh(); };
  $('#project').showModal();
}
const TASK = 'Summarise this paper in about 250 words: the question, the method, the main results with their numbers, units and uncertainties (give page numbers), and the limits the authors mention.';
const queueCount = () => { const l = S.jobs?.list || [], n = l.filter(j => j.status === 'waiting' || j.status === 'running').length; $('#queue-count').textContent = n || ''; $('#open-queue').classList.toggle('busy', !!S.jobs?.on && n > 0); const done = l.filter(j => j.status === 'done').length; if (queueCount.done != null && done > queueCount.done) refresh(); queueCount.done = done; };
let queueKey = ''; function drawQueue(force) {
  const l = S.jobs?.list || [], key = JSON.stringify([l.map(j => [j.id, j.status]), S.jobs?.on]); if (key === queueKey && !force) return; queueKey = key; const b = $('#queue-list'); b.innerHTML = '';
  for (const j of l) { const r = el('div', 'job ' + j.status), a = el(j.chat ? 'a' : 'span', 'name', esc(j.title)); if (j.chat) { a.href = '#' + j.chat; a.onclick = () => $('#queue').close(); } a.title = j.prompt; r.append(j.status === 'running' ? el('i', 'spin') : el('span', 'state', icon(j.status === 'done' ? 'check' : j.status === 'failed' ? 'x' : 'queue')), a, el('small', '', esc(j.status === 'failed' ? j.error || 'failed' : (S.models[j.model]?.name || '').split(' ')[0]))); const x = act('x', 'Remove', async () => { Object.assign(S, await api('/jobs/remove', { id: j.id })); drawQueue(); queueCount(); }); x.type = 'button'; r.append(x); b.append(r); }
  if (!l.length) b.append(el('p', 'note', 'Queue is empty.')); const left = l.some(j => j.status === 'waiting' || j.status === 'running'), run = $('#queue-run'); run.hidden = !left; run.textContent = S.jobs?.on ? 'Pause' : 'Start'; run.onclick = async () => { Object.assign(S, await api(S.jobs.on ? '/jobs/pause' : '/jobs/start', {})); drawQueue(); queueCount(); poll(); }; $('#queue-clear').hidden = !l.some(j => j.status === 'done' || j.status === 'failed');
}
$('#queue-clear').onclick = async () => { Object.assign(S, await api('/jobs/remove', { finished: true })); drawQueue(); queueCount(); };
$('#open-queue').onclick = () => {
  drawQueue(true); $('#queue-new').open = !S.jobs?.list.length; if (!$('#queue-text').value) $('#queue-text').value = TASK; fail('#queue-fail'); docPicker($('#queue-docs'), []);
  const m = $('#queue-model'), e = $('#queue-effort'); m.innerHTML = Object.entries(S.models).map(([k, x]) => `<option value="${k}">${esc(x.name)}</option>`).join(''); m.value = model(); const ef = () => { e.innerHTML = S.models[m.value].efforts.map(x => `<option value="${x}">${EFFORT[x]}</option>`).join(''); e.value = S.models[m.value].effort; }; m.onchange = ef; ef(); $('#queue').showModal();
};
$('#queue-add').onclick = async () => { try { fail('#queue-fail'); Object.assign(S, await api('/jobs', { prompt: $('#queue-text').value, docs: [...$('#queue-docs').ids], model: $('#queue-model').value, effort: $('#queue-effort').value, each: $('#queue-each').checked, web, project: proj })); $('#queue-new').open = false; drawQueue(true); queueCount(); poll(); } catch (e) { fail('#queue-fail', e.message); } };

/* ---------- dialogs, navigation, start ---------- */
function ask(title, text, ok, value, options, chosen) { const d = $('#ask'), i = $('#ask-input'), pick = $('#ask-select'); pick.hidden = !options; if (options) { pick.innerHTML = options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(''); pick.value = chosen; } $('#ask-title').textContent = title; $('#ask-text').textContent = text; $('#ask-text').hidden = !text; $('#ask-ok').textContent = ok; i.hidden = value == null; i.value = value ?? ''; d.returnValue = ''; d.showModal(); if (value != null) i.select(); else $('#ask-ok').focus(); return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'ok' ? (options ? pick.value : value != null ? i.value.trim() : true) : null), { once: true })); }
$('#ask form').onkeydown = $('#prefs').onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.currentTarget.querySelector('.primary').click(); } };
$('#open-prefs').onclick = async () => { $('#about').value = S.prefs.about; $('#exa').value = ''; $('#exa').placeholder = S.prefs.exaKey ? 'Key saved' : ''; $('#cache-gb').value = String(S.prefs.cacheGB); if (!$('#cache-gb').value) $('#cache-gb').value = '12'; $('#prefs').showModal(); const p = await api('/prefs', {}); Object.assign(S.prefs, { cacheUsed: p.cacheUsed }); cacheText(); };
const cacheText = () => { $('#cache-use').textContent = `${(S.prefs.cacheUsed / 1e9).toFixed(1)} GB on disk`; }; $('#cache-clear').onclick = async () => { Object.assign(S.prefs, await api('/prefs', { clearCache: true })); cacheText(); };
$('#prefs').addEventListener('close', async () => { if ($('#prefs').returnValue !== 'save') return; const k = $('#exa').value; Object.assign(S.prefs, await api('/prefs', { about: $('#about').value, cacheGB: +$('#cache-gb').value, ...(k && { exaKey: k }) })); $('#prefs').returnValue = ''; ahead(); });
$('#panel').addEventListener('toggle', e => { $('#engine').setAttribute('aria-expanded', e.newState === 'open'); if (e.newState === 'open') { panelKey = ''; drawPanel(); } });
async function openChat(id) {
  document.body.classList.remove('drawer'); stream?.close(); stream = null; live = null; drawNotes(); notice(); editing = null; chat = null; custom = null; folder = null; folderInfo = null; attached = attached.filter(d => !d.fromProject);
  if (id) try { chat = await api('/chats/' + id); } catch { history.replaceState(null, '', location.pathname); }
  if ((location.hash.slice(1) || null) !== (chat?.id || null)) return; folder = chat ? chat.folder || null : project()?.folder || null; folderInfo = chat ? chat.folderInfo : project()?.folderInfo || null; if (!chat && project() && !attached.length) attached = project().docs.map(d => ({ ...d, fromProject: true })); homeWeb(); drawTune(); drawChips(); drawLog(); drawSend(); drawContext(); drawChats(); if (chat?.running) follow(id); toEnd(); box.focus(); ahead();
}
addEventListener('hashchange', () => openChat(location.hash.slice(1)));
const fresh = () => { if (location.hash) location.hash = ''; else openChat(); }; $('#new').onclick = fresh;
$('#menu').onclick = () => { if (matchMedia('(max-width:760px)').matches) document.body.classList.toggle('drawer'); else { document.body.classList.toggle('closed'); store.set('closed', document.body.classList.contains('closed')); } }; $('#shade').onclick = () => document.body.classList.remove('drawer');
addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); fresh(); } else if (e.key === 'Escape' && live?.id && !document.querySelector('dialog[open],:popover-open')) stopReply(); });
(async () => { document.body.classList.toggle('closed', store.get('closed', false)); Object.assign(S, await api('/boot')); for (const [n, t] of Object.entries(S.tools || {})) { NAMES[n] = ['gear', t.done]; DOING[n] = t.doing; } if (S.version !== 5) { $('#log').append(el('p', 'warn', 'The app was updated. Close its Terminal window and open start-chat.command again.')); return; } drawWeb(); drawEngine(); drawProjects(); drawChats(); queueCount(); await openChat(location.hash.slice(1)); poll(); })();
