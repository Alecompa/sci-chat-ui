// Reads config.json and the model profiles. Each model is one folder in profiles/: profile.json (settings), prompt.md (what this model
// is told on top of prompts/system.md) and start.sh (how its engine starts). Folders whose name begins with _ are ignored.
import { readdirSync, readFileSync, existsSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
export const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIR = process.env.CHAT_PROFILES || ROOT + 'profiles/';
const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw Error(`${f} cannot be read: ${e.message}`); } };
export const config = { context: 32768, contextSizes: [16384, 32768, 65536], savedReadingGB: 12, agentContext: 65536, pictureSize: 1024, ...json(ROOT + 'config.json') };
const HEX = /^#[0-9a-f]{6}$/i, SPARE = [['#0a7558', '#4fc6a2'], ['#b8421a', '#ff8459'], ['#4a4fb5', '#a3a6ff'], ['#8a3f8f', '#dd95e2']];
function load(id, i) {
  const p = json(`${DIR}${id}/profile.json`), e = p.engine || {}, no = m => { throw Error(`profiles/${id}/profile.json: ${m}`); };
  if (!p.name) no('"name" is missing'); if (!['llama.cpp', 'openai'].includes(e.type)) no('"engine.type" must be "llama.cpp" or "openai"');
  if (e.type === 'openai' && !/^https?:\/\//.test(e.url || '')) no('"engine.url" must be a full address, such as http://127.0.0.1:11434/v1');
  if (e.type === 'llama.cpp' && !e.start) e.start = 'start.sh'; if (e.start && !existsSync(`${DIR}${id}/${e.start}`)) no(`${e.start} does not exist`);
  const efforts = p.efforts?.length ? p.efforts : ['low'];
  return { name: p.name, base: p.base || p.name, about: p.about || '', order: p.order ?? 50, color: p.color?.length === 2 && p.color.every(c => HEX.test(c)) ? p.color : SPARE[i % SPARE.length], engine: { ...e, ...(e.url && { url: e.url.replace(/\/+$/, '') }) },
    efforts, effort: efforts.includes(p.effort) ? p.effort : efforts[0], thinking: p.thinking || {}, rewriteThinking: p.rewriteThinking || null, sampling: p.sampling || {}, template: p.template || null, request: p.request || {}, tools: p.tools || null, vision: p.vision || null,
    inline: 4000, results: 1000, review: 6000, read: 100, write: 15, ...p.limits, ...p.speed, ...(p.pi && { pi: p.pi }) };
}
export const MODELS = Object.fromEntries(readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory() && !/^[_.]/.test(d.name)).map((d, i) => [d.name, load(d.name, i)]).sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0])));
if (!Object.keys(MODELS).length) throw Error('There is no model profile in ' + DIR);
export const DEFAULT = MODELS[config.defaultModel] ? config.defaultModel : Object.keys(MODELS)[0];
// Prompt texts are read each time, so an edit counts from the next message on, without a restart.
export const prompt = name => { try { return readFileSync(`${ROOT}prompts/${name}.md`, 'utf8').trim(); } catch { return ''; } };
export const modelPrompt = id => { try { return readFileSync(`${DIR}${id}/prompt.md`, 'utf8').trim(); } catch { return ''; } };
