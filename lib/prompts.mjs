// Puts together what the models are told. The words themselves are in prompts/ and in each profile's prompt.md.
// The system prompt is short and never changes during the day, so its reading can be saved to disk.
// Rules that only some messages need are added to the end of that message instead (see extras()).
import { settings } from './store.mjs';
import { prompt, modelPrompt, ROOT, MODELS } from './profiles.mjs'; import { readdirSync } from 'node:fs';
export function systemPrompt(model) {
  const about = settings.get('about', '').trim();
  return [prompt('system').replace('{model}', MODELS[model]?.name || 'a local model'), modelPrompt(model)].filter(Boolean).join('\n') + (about ? `\n\nAbout the user and how they like answers:\n${about}` : '');
}
// Works out, from the words of a message, which extra rules it needs. English and Italian.
const RE = {
  live: /\b(animat\w*|interactiv\w*|sliders?|drag(ging)?|simulat\w*|snippets?|demos?|movable|moving|3[- ]?d|diagrams?|flow ?charts?|schematics?|mind ?maps?|illustrat(e|ion|ions)|visuali[sz]ations?|interattiv\w*|anima\w*|cursor[ei]|simula\w*|diagramm[ai]|tridimensional\w*|visualizzazion[ei])\b/i,
  explain: /\b(explain|explanation|intuition|intuitively|how (does|do|is|are|can) [^.?\n]{1,80}\b(work|move|form|happen|function|interact|made|formed|connected)s?\b|what happens (when|if)|spiega\w*|come funziona\w*|cosa succede)\b/i,
  figure: /\b(fig|figs|figures?|plots?|graphs?|charts?|diagrams?|images?|pictures?|photos?|panels?|insets?|curves?|ax[ei]s|spectr(um|a)|schemes?|schematics?|drawings?|tables?|equations?|figur[ae]|grafic[oi]|immagin[ei]|schem[ai]|tabell[ae]|equazion[ei])\b/i,
  // said about a snippet that the model wrote before
  broken: /\b(wrong|broken|errors?|bugs?|fix|correct|missing|empty|blank|nothing|stuck|not|can'?t|cannot|(does|do|is|are|did|was)n'?t|still|cut off|outside|overlap\w*|non|manca\w*|sbagliat\w*|vuot\w*|correggi|sistema)\b/i,
  chart: /\b(plots?|graphs?|charts?|histograms?|draw|visuali[sz]e|sketch|grafico|istogramma|disegna|traccia)\b/i,
  rewrite: /\b(rephrase|rewrite|reword|paraphrase|shorten|shorter|simplif\w*|condense|translate|proofread|polish|improve (this|the) (text|wording|paragraph|sentence|english)|make (this|it|the \w+) (\w+ )?(shorter|clearer|simpler|more concise)|correct (this|the) (text|paragraph|sentence|english|italian)|riformula\w*|riscriv\w*|accorcia\w*|migliora\w* (il|la|questo|questa)|reformulate|smooth (out )?(this|the)|(edit|tidy up|clean up|improve) (this|the|my) (\w+ )?(text|paragraph|sentence|abstract|caption|wording|english|for (clarity|style))|edit (this|it) for \w+|più (breve|corto|semplice|chiaro)|semplifica\w*|traduci|tradur\w*|correggi\w*)\b/i,
  translate: /\b(translate|traduci|tradur\w*)\b/i,
  shorten: /\b(shorten|shorter|condense|more concise|accorcia|più (breve|corto))\b/i,
  list: /\b(list|find|point out|tell me|what are|elenca|trova|segnala)\b[^.\n]{0,60}\b(typos?|errors?|mistakes?|inconsistenc\w+|errori|refusi)\b/i,
};
export const intent = text => { const m = material(text), rest = m && m !== text ? text.replace(m, ' ') : text, head = rest.length > 900 ? rest.slice(0, 450) + '\n' + rest.slice(-450) : rest, t = k => RE[k].test(head), list = t('list'); return { live: t('live'), explain: t('explain'), figure: t('figure'), broken: t('broken'), chart: t('chart'), list, rewrite: t('rewrite') && !list, translate: t('translate') && !list, shorten: t('shorten') && !list }; };
const words = s => (s.match(/\S+/g) || []).length;
// The text to be rewritten, separated from the request around it. Empty when the request points at something earlier ("make it shorter").
export function material(text) {
  const quoted = text.match(/["“«]([^"”»]{60,})["”»]/); if (quoted) return quoted[1];
  const paras = text.trim().split(/\n\s*\n/); if (paras.length > 1) { const rest = paras.filter((p, i) => !((i === 0 || i === paras.length - 1) && words(p) < 60 && (RE.rewrite.test(p) || RE.list.test(p)))); return rest.length < paras.length ? rest.join('\n\n') : text; }
  const cut = text.search(/[:?]\s/); return cut > 0 && cut < 200 && RE.rewrite.test(text.slice(0, cut)) && words(text.slice(cut)) > 8 ? text.slice(cut + 1).trim() : '';
}
// Helpers and rules of one field of research: prompts/fields/*.md. The first line says which words call for them, so that they stay out of every other chat.
// A word with a capital letter has to match exactly (MK is not mK), others in any case; /.../ is a pattern.
export function field(text) {
  let files = []; try { files = readdirSync(ROOT + 'prompts/fields').filter(f => /^[^_.].*\.md$/.test(f)).sort(); } catch {}
  return files.map(f => {
    const [head, ...rest] = prompt('fields/' + f.slice(0, -3)).split('\n'), when = head.match(/^When:\s*(.+)$/)?.[1]; if (!when) return '';
    const pats = [...when.matchAll(/(?<=^|,\s*)\/(.+?)\/(?=\s*(?:,|$))/g)].map(m => m[1]), words = when.replace(/(?<=^|,\s*)\/.+?\/(?=\s*(?:,|$))/g, '').split(',').map(w => w.trim()).filter(Boolean);
    const hit = words.some(w => new RegExp(`(?<![\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, /\p{Lu}/u.test(w) ? 'u' : 'iu').test(text)) || pats.some(p => { try { return new RegExp(p, 'u').test(text); } catch { return false; } });
    return hit ? rest.join('\n').trim() : '';
  }).filter(Boolean);
}
// pdf: 'seen' or 'unseen' when the chat has a PDF, depending on whether the model can look at its pages.
// told: the rules for snippets are already in this chat. wrote: the last answer contains a snippet. material: the message comes with documents or a folder.
export function extras(text, { told = false, wrote = false, material: given = false, pdf = '' } = {}) {
  const w = intent(text), out = [], why = !w.live && w.explain && !given && !w.rewrite && !w.list, repair = wrote && w.broken;
  if (!w.rewrite && !w.list) out.push(...field(text));
  if (w.live || why || repair) out.push(told ? '[Live snippets: the rules and functions given above still hold.]' : prompt('snippet'));
  if (why) out.push(`[${prompt('explain')}]`); if (repair) out.push(`[${prompt('repair')}]`);
  if (pdf && w.figure && !w.rewrite) out.push(`[${prompt('pages').split('\n')[pdf === 'seen' ? 0 : 1]}]`);
  if (w.list) out.push(`[${prompt('list')}]`);
  if (w.rewrite) {
    const n = words(material(text)), [keep, ...limit] = prompt('shorten').split('\n');
    out.push(`[${[prompt('rewrite'), w.translate && prompt('translate'), w.shorten && keep, w.shorten && n > 20 && limit.join(' ').replace('{words}', n).replace('{limit}', Math.max(12, Math.round(n * 0.6)))].filter(Boolean).join(' ')}]`);
  }
  return out.join('\n\n');
}
export const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const review = () => prompt('review'), summary = () => prompt('summary');
