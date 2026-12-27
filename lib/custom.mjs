// Advanced mode (experimental): a chat, or every chat of a project, can use its own system prompt, tools and sampling values.
// A chat's own settings come first, then those of its project, then the standard ones. { on: false } in a chat means standard, whatever its project says.
import { projects } from './store.mjs'; import * as engine from './engine.mjs'; import { TOOLS } from './tools.mjs'; import { systemPrompt } from './prompts.mjs'; import { estimate } from './docs.mjs';
const { MODELS } = engine;
export const RANGE = { temperature: [0, 2], top_p: [0, 1], top_k: [0, 1000, 1], min_p: [0, 1], repeat_penalty: [0.5, 2], presence_penalty: [-2, 2], seed: [0, 4294967295, 1], thinking: [0, 32000, 1], max_tokens: [1, 32000, 1] };
const STANDARD = ['temperature', 'top_p', 'presence_penalty', 'seed', 'max_tokens']; // what servers other than llama.cpp understand
// Keeps only known fields. Throws when a number is out of range.
export function clean(c) {
  if (!c || typeof c !== 'object') return null; if (!c.on) return { on: false }; const sampling = {};
  for (const [k, [lo, hi, whole]] of Object.entries(RANGE)) { const v = c.sampling?.[k]; if (v == null || v === '') continue; const n = whole ? Math.round(+v) : +v; if (!(n >= lo && n <= hi)) throw Object.assign(Error(`${k} has to be between ${lo} and ${hi}`), { status: 400 }); sampling[k] = n; }
  return { on: true, system: String(c.system || '').trim().slice(0, 20000), tools: TOOLS.map(t => t.function.name).filter(n => (c.tools || []).includes(n)), notes: !!c.notes, sampling };
}
export const customOf = chat => { const c = chat?.custom || (chat?.project && projects.get(chat.project)?.custom); return c?.on ? c : null; };
export const sysOf = (model, c) => (c ? c.system : systemPrompt(model));
export const plain = c => !!c && !c.notes; // none of the app's own notes in the messages
// The values for one request, on top of the profile's.
export function tuned(model, c) { if (!c) return {}; const { thinking, ...s } = c.sampling; return { ...Object.fromEntries(Object.entries(s).filter(([k]) => !engine.other(model) || STANDARD.includes(k))), ...(thinking != null && { thinking_budget_tokens: thinking }) }; }
// What the panel shows: the standard prompt, the tools with what each costs, and the values in use when a field is left empty.
export async function defaults(model) {
  const p = MODELS[model] || {}, s = engine.state(); let now = {};
  if (s.status === 'ready' && s.model === model && !engine.other(model)) try { const j = await (await fetch(engine.URL_ + '/props', { signal: AbortSignal.timeout(1500) })).json(); for (const k in RANGE) { const v = j.default_generation_settings?.params?.[k]; if (typeof v === 'number' && k !== 'seed' && !(k === 'max_tokens')) now[k] = +v.toFixed(3); } } catch {}
  return { system: systemPrompt(model), tools: TOOLS.map(t => ({ name: t.function.name, about: t.function.description.split(/(?<=\.)\s/)[0], tokens: estimate(JSON.stringify(t)) })), sampling: { ...now, ...p.sampling, max_tokens: 12000 }, range: RANGE };
}
