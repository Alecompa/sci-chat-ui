// The queue: long work done one item at a time, each in a chat of its own. A message you send yourself always goes first;
// the job that was running goes back to the queue and starts again afterwards.
import { spawn } from 'node:child_process';
import { jobs, chats, messages, docs } from './store.mjs'; import * as chat from './chat.mjs'; import * as engine from './engine.mjs';
const WAIT = +(process.env.CHAT_QUEUE_WAIT || 15000); // how long the queue holds back after a message of yours
let on = false, busy = null, awake = null, quietUntil = 0, brief = d => d;
export const setup = f => { brief = f; for (const j of jobs.list()) if (j.status === 'running') jobs.set(j.id, { status: 'waiting' }); };
export const state = () => ({ on, list: jobs.list().map(({ id, title, prompt, model, status, chat, error, created, finished }) => ({ id, title, prompt, model, status, chat, error, created, finished })) });
export const running = () => busy;
function keepAwake(yes) { if (yes && !awake) { awake = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }); awake.on('error', () => {}); } else if (!yes && awake) { awake.kill(); awake = null; } }
export function add({ title, prompt, model, effort, web, docs: ids = [], each = true, project }) {
  prompt = String(prompt || '').trim(); if (!prompt) throw Object.assign(Error('Write what should be done first.'), { status: 400 });
  if (!engine.MODELS[model]) throw Object.assign(Error('Unknown model'), { status: 400 });
  const known = ids.map(docs.get).filter(Boolean), short = t => (t.length > 60 ? t.slice(0, 60).replace(/\s\S*$/, '') + '…' : t);
  for (const g of each && known.length ? known.map(d => [d]) : [known]) jobs.add({ title: short(title || (g.length ? g.map(d => d.name).join(', ') : prompt.split('\n')[0])), prompt, model, effort, web, docs: g.map(d => d.id), project });
  start();
}
export function start() { if (!on) { on = true; loop(); } }
export function pause() { on = false; putBack(); }
// Stops the running job and puts it back in the queue.
export function putBack() { const b = busy; if (b) { b.back = true; chat.stop(b.chat); } }
export const giveWay = () => { quietUntil = Date.now() + WAIT; putBack(); };
export function remove(id) { if (busy?.id === id) { busy.gone = true; chat.stop(busy.chat); } jobs.remove(id); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function loop() {
  keepAwake(true);
  while (on) {
    const j = jobs.next(); if (!j) break;
    if (chat.running().length || Date.now() < quietUntil) { if (chat.running().length) quietUntil = Date.now() + WAIT / 2; await sleep(700); continue; }
    const id = j.chat && chats.get(j.chat) ? j.chat : chats.create(j.title, { project: j.project }); const old = messages.list(id)[0]; if (old) messages.cutFrom(id, old.seq);
    jobs.set(j.id, { status: 'running', chat: id, error: null }); const b = (busy = { id: j.id, chat: id });
    try {
      chat.addMessage(id, j.prompt, j.docs.map(d => ({ id: d, mode: 'full' })).filter(d => { const x = docs.get(d.id); if (x && x.tokens > 20000) d.mode = 'search'; return x; }), j.model, j.web, brief);
      await chat.reply(id, { model: j.model, effort: j.effort, web: j.web, job: true });
      const last = messages.list(id).at(-1), fail = b.back || b.gone ? null : last?.role !== 'assistant' ? 'No answer was written.' : last.meta.error || (last.meta.stopped ? 'Stopped.' : null);
      if (!b.gone) jobs.set(j.id, b.back ? { status: 'waiting' } : { status: fail ? 'failed' : 'done', error: fail, finished: Date.now() });
    } catch (e) { if (!b.gone) jobs.set(j.id, { status: 'failed', error: e.message, finished: Date.now() }); }
    busy = null;
  }
  on = false; keepAwake(false);
}
