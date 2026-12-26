// Puts together what the models are told. The words themselves are in prompts/ and in each profile's prompt.md.
// The system prompt is short and never changes during the day, so its reading can be saved to disk.
// Rules that only some messages need are added to the end of that message instead (see extras()).
import { settings } from './store.mjs';
import { prompt, modelPrompt } from './profiles.mjs';
export function systemPrompt(model) {
  const about = settings.get('about', '').trim();
  return [prompt('system'), modelPrompt(model)].filter(Boolean).join('\n') + (about ? `\n\nAbout the user and how they like answers:\n${about}` : '');
}
// Works out, from the words of a message, which extra rules it needs. English and Italian.
const RE = {
  live: /\b(animat\w*|interactiv\w*|sliders?|drag(ging)?|simulat\w*|snippets?|demos?|movable|moving|interattiv\w*|anima\w*|cursor[ei]|simula\w*)\b/i,
  chart: /\b(plots?|graphs?|charts?|histograms?|draw|visuali[sz]e|sketch|grafico|istogramma|disegna|traccia)\b/i,
  rewrite: /\b(rephrase|rewrite|reword|paraphrase|shorten|shorter|simplif\w*|condense|translate|proofread|polish|improve (this|the) (text|wording|paragraph|sentence|english)|make (this|it|the \w+) (\w+ )?(shorter|clearer|simpler|more concise)|correct (this|the) (text|paragraph|sentence|english|italian)|riformula\w*|riscriv\w*|accorcia\w*|migliora\w* (il|la|questo|questa)|reformulate|smooth (out )?(this|the)|(edit|tidy up|clean up|improve) (this|the|my) (\w+ )?(text|paragraph|sentence|abstract|caption|wording|english|for (clarity|style))|edit (this|it) for \w+|più (breve|corto|semplice|chiaro)|semplifica\w*|traduci|tradur\w*|correggi\w*)\b/i,
  translate: /\b(translate|traduci|tradur\w*)\b/i,
  shorten: /\b(shorten|shorter|condense|more concise|accorcia|più (breve|corto))\b/i,
  list: /\b(list|find|point out|tell me|what are|elenca|trova|segnala)\b[^.\n]{0,60}\b(typos?|errors?|mistakes?|inconsistenc\w+|errori|refusi)\b/i,
};
export const intent = text => { const m = material(text), rest = m && m !== text ? text.replace(m, ' ') : text, head = rest.length > 900 ? rest.slice(0, 450) + '\n' + rest.slice(-450) : rest, t = k => RE[k].test(head), list = t('list'); return { live: t('live'), chart: t('chart'), list, rewrite: t('rewrite') && !list, translate: t('translate') && !list, shorten: t('shorten') && !list }; };
const words = s => (s.match(/\S+/g) || []).length;
// The text to be rewritten, separated from the request around it. Empty when the request points at something earlier ("make it shorter").
export function material(text) {
  const quoted = text.match(/["“«]([^"”»]{60,})["”»]/); if (quoted) return quoted[1];
  const paras = text.trim().split(/\n\s*\n/); if (paras.length > 1) { const rest = paras.filter((p, i) => !((i === 0 || i === paras.length - 1) && words(p) < 60 && (RE.rewrite.test(p) || RE.list.test(p)))); return rest.length < paras.length ? rest.join('\n\n') : text; }
  const cut = text.search(/[:?]\s/); return cut > 0 && cut < 200 && RE.rewrite.test(text.slice(0, cut)) && words(text.slice(cut)) > 8 ? text.slice(cut + 1).trim() : '';
}
export function extras(text) {
  const w = intent(text), out = [];
  if (w.live) out.push(prompt('snippet'));
  if (w.list) out.push(`[${prompt('list')}]`);
  if (w.rewrite) {
    const n = words(material(text)), [keep, ...limit] = prompt('shorten').split('\n');
    out.push(`[${[prompt('rewrite'), w.translate && prompt('translate'), w.shorten && keep, w.shorten && n > 20 && limit.join(' ').replace('{words}', n).replace('{limit}', Math.max(12, Math.round(n * 0.6)))].filter(Boolean).join(' ')}]`);
  }
  return out.join('\n\n');
}
export const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const review = () => prompt('review'), summary = () => prompt('summary');
