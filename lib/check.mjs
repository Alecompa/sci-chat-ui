// Checks that do not rely on the model: numbers and references after a rewrite, and links that no search or document returned.
const UNIT = 'keV|MeV|GeV|TeV|meV|eV|GK|MK|kK|K|[mµμunpfk]?b(?:arn)?|keV\\s?b|MeV\\s?b|µg/cm²|mg/cm²|[kcmµμunpf]?m|[mµμunp]?s|min|h|d|yr|years?|days?|hours?|weeks?|minutes?|giorni|ore|settimane|minuti|anni|[mµμunp]?A|[mµμunp]?C|[kM]?V|T|G|[kM]?Hz|[kMG]?Bq|[km]?g|[mhk]?Pa|m?bar|deg(?:rees)?|°C|°|%|σ|sigma';
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, first: 1, second: 2, third: 3 };
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9, '⁻': '-', '⁺': '' };
const canon = u => ({ μ: 'µ' }, (u || '').replace(/μ|\bu(?=[a-z]\b)/g, 'µ').replace(/\s/g, '').replace(/^sigma$/, 'σ').replace(/^(degrees|deg)$/, '°').replace(/^(hours?|ore)$/, 'h').replace(/^(days?|giorni)$/, 'd').replace(/^(minutes?|minuti)$/, 'min').replace(/^(weeks?|settimane)$/, 'week').replace(/^(years?|anni)$/, 'yr').replace(/^barn$/, 'b'));
function tidy(s) {
  return s.replace(/```\w*\n?/g, '').replace(/https?:\/\/\S+/g, ' ').replace(/\\(?:cite\w*|ref|label|eqref|autoref|includegraphics)(?:\[[^\]]*\])?\{[^}]*\}/g, ' ').replace(/\{,\}/g, ',').replace(/\\(?:mathrm|text|rm|si|unit|textbf|textit|emph|mathbf)\s*\{([^{}]*)\}/g, ' $1 ')
    .replace(/\b10\.\d{4,9}\/[^\s\"<>)\]}]+/g, ' ').replace(/\\sigma(?![a-zA-Z])/g, ' σ').replace(/\\mu(?![a-zA-Z])\s*/g, 'µ').replace(/\\pm(?![a-zA-Z])/g, ' ± ').replace(/\\(?:times|cdot)(?![a-zA-Z])/g, '×').replace(/\\%/g, '%').replace(/\\circ/g, '°').replace(/~|\\[,;:! ]/g, ' ').replace(/[−–](?=\d)/g, m => (m === '−' ? '-' : ' – ')).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, m => '^' + [...m].map(c => SUP[c]).join('')).replace(/\$/g, ' ');
}
// Every number in a text as { v: value, u: unit, s: as written }. Isotope labels such as 14N count as names, not as numbers.
export function numbers(text, comma) {
  let t = tidy(text).replace(/^\s*\d+[.)]\s/gm, ' ').replace(/\^\{?\d+\}?\s?(?:\\?[A-Z][a-z]?\b)/g, ' ').replace(/\b\d{1,3}(?:[A-Z][a-z]?)(?=[\s(,.;:+)-]|$)(?<!\d(?:K|V|A|T|G|W|J|Pa|Hz|Bq|Gy|Sv))/g, ' ');
  comma ??= /\d,\d{1,2}(?!\d)/.test(t) && !/\d\.\d/.test(t); const out = [];
  const re = new RegExp(`(?<![\\w.,^_])([-+]?\\d{1,3}(?:[,\\s\u202f]\\d{3})+(?:\\.\\d+)?|[-+]?\\d+(?:[.,:]\\d+)*)(?:\\s*[×x*]\\s*10\\s*\\^\\s*\\{?\\s*([-+]?\\d+)\\s*\\}?|[eE]([-+]?\\d+))?(?:\\s*(${UNIT})(?![\\w]))?`, 'g');
  for (const m of t.matchAll(re)) {
    let s = m[1]; if (/:/.test(s)) { out.push({ v: s, u: '', s }); continue; }
    if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) && !comma) s = s.replace(/,/g, ''); else if (/^[-+]?\d{1,3}([\s\u202f]\d{3})+/.test(s)) s = s.replace(/[\s\u202f]/g, ''); else if (/^[-+]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    for (const part of /^[-+]?\d+(\.\d+)?$/.test(s) ? [s] : s.split(',')) { const v = Math.abs(parseFloat(part)) * 10 ** +(m[2] || m[3] || 0); if (Number.isFinite(v)) out.push({ v: +v.toPrecision(10), u: canon(m[4]), s: (m[1] + (m[2] ? '×10^' + m[2] : m[3] ? 'e' + m[3] : '') + (m[4] ? ' ' + m[4] : '')).trim() }); }
  }
  return out;
}
const cites = t => new Set([...t.matchAll(/\\cite\w*(?:\[[^\]]*\])*\{([^}]*)\}/g)].flatMap(m => m[1].split(',').map(x => x.trim())).concat([...t.matchAll(/\b10\.\d{4,9}\/[^\s"<>)\]}]+/g)].map(m => m[0].replace(/[.,;]$/, ''))).concat([...t.matchAll(/(?<!\w)\[(\d+(?:[,–-]\s*\d+)*)\](?!\()/g)].map(m => '[' + m[1] + ']')));
// Compares a rewrite with its original. null when the reply does not look like a rewrite of it.
export function rewrite(source, reply, { shorten = false } = {}) {
  const a = numbers(source), b = numbers(reply), words = new Set((source.toLowerCase().match(/\p{L}+/gu) || []).map(w => WORDS[w]).filter(Boolean)), rw = new Set((reply.toLowerCase().match(/\p{L}+/gu) || []).map(w => WORDS[w]).filter(Boolean));
  const same = (x, y) => (typeof x === 'string' || typeof y === 'string' ? x === y : Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y)));
  const kept = a.filter(x => b.some(y => same(x.v, y.v))).length; if (a.length >= 4 && kept / a.length < 0.25) return null;
  const uniq = l => [...new Map(l.map(x => [x.v + x.u, x])).values()], changed = [], added = [], missing = [], used = new Set();
  for (const y of uniq(b)) { const m = a.filter(x => same(x.v, y.v)); if (!m.length) { if (!words.has(y.v)) added.push(y.s); } else if (y.u && m.every(x => x.u && x.u !== y.u)) { changed.push(`${m[0].s} → ${y.s}`); } }
  for (const x of uniq(a)) if (!b.some(y => same(x.v, y.v)) && !rw.has(x.v) && !used.has(x.s)) { used.add(x.s); missing.push(x.s); }
  const ca = cites(source), cb = cites(reply); for (const c of cb) if (!ca.has(c)) added.push(c); for (const c of ca) if (!cb.has(c)) missing.push(c);
  if (!a.length && !b.length && !ca.size && !cb.size) return null;
  return { total: uniq(a).length + ca.size, changed, added: [...new Set(added)].slice(0, 12), missing: missing.slice(0, 12), shorten };
}
const clean = u => { let s = u.replace(/[)\].,;:'"*_]+$/, ''); try { s = decodeURI(s); } catch {} return s.toLowerCase().replace(/^https?:\/\/(www\.|dx\.)?/, '').replace(/[#?].*$/, '').replace(/^arxiv\.org\/(pdf|html|abs)\//, 'arxiv.org/abs/').replace(/(arxiv\.org\/abs\/[\w./-]+?)(v\d+)?(\.pdf)?$/, '$1').replace(/\/+$/, ''); };
const LINK = /https?:\/\/[^\s<>"'`\]]+/g;
// Links, DOIs and arXiv numbers in a reply that appear in none of the texts the model was given.
export function links(reply, given) {
  const body = reply.replace(/```[\s\S]*?(```|$)/g, ' '), known = new Set((given.match(LINK) || []).map(clean)), low = given.toLowerCase(), bad = [];
  for (const raw of new Set((body.match(LINK) || []).map(u => u.replace(/\)(?=[^(]*$)[\s\S]*$/, m => (u.includes('(') && u.indexOf('(') < u.length - m.length ? m.replace(/[.,;:]+$/, '') : ''))))) {
    const c = clean(raw), id = c.match(/^(?:doi\.org|arxiv\.org\/abs)\/(.+)$/)?.[1]; if (!known.has(c) && !(id && low.includes(id))) bad.push(raw.replace(/[.,;:]+$/, ''));
  }
  for (const [d] of body.replace(LINK, ' ').matchAll(/\b10\.\d{4,9}\/[^\s"<>)\]}*]+|\barXiv:\s?\d{4}\.\d{4,5}\b/gi)) { const x = d.replace(/[.,;]$/, ''); if (!low.includes(x.toLowerCase().replace(/^arxiv:\s?/, ''))) bad.push(x); }
  return [...new Set(bad)];
}
