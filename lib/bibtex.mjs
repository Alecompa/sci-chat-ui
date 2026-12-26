// BibTeX for the papers behind a set of links, from INSPIRE, or from the DOI registry when INSPIRE does not have the paper.
import { UA } from './net.mjs';
export const paperId = u => { let s; try { s = decodeURIComponent(u); } catch { s = u; } const a = s.match(/arxiv\.org\/(?:abs|pdf|html)\/([\w.-]+\/\d{7}|\d{4}\.\d{4,5})/i) || s.match(/^arXiv:\s?(\d{4}\.\d{4,5})/i); if (a) return { kind: 'arxiv', id: a[1] }; const d = s.match(/\b(10\.\d{4,9}\/[^\s"<>?#]+)/); if (d) return { kind: 'doi', id: d[1].replace(/[.,;)]+$/, '') }; const i = s.match(/inspirehep\.net\/literature\/(\d+)/); return i ? { kind: 'literature', id: i[1] } : null; };
const get = async (u, accept) => { const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(9000) }), t = await r.text(); return r.ok && /^\s*@\w+\s*\{/.test(t) ? t.trim() : null; };
export async function bibtex(urls) {
  const ids = [...new Map(urls.map(paperId).filter(Boolean).map(x => [x.kind + x.id.toLowerCase(), x])).values()].slice(0, 25), found = [], missing = [];
  await Promise.all(ids.map(async (x, i) => {
    let t = null; try { t = await get(`https://inspirehep.net/api/${x.kind}/${x.id.split('/').map(encodeURIComponent).join('/')}?format=bibtex`, 'application/x-bibtex'); } catch {}
    if (!t && x.kind !== 'literature') try { t = await get('https://doi.org/' + encodeURI(x.kind === 'arxiv' ? '10.48550/arXiv.' + x.id : x.id), 'application/x-bibtex'); } catch {}
    // The registry uses the whole address as the citation key; make it surname and year.
    if (t && /^\s*@\w+\s*\{[^,]*\//.test(t)) { const w = t.match(/author\s*=\s*\{([^,}]+)/)?.[1].normalize('NFD').replace(/[^A-Za-z]/g, ''), y = t.match(/year\s*=\s*\{?(\d{4})/)?.[1]; if (w && y) t = t.replace(/\{[^,]*,/, `{${w}:${y},`); }
    if (t) found[i] = t; else missing.push(x.id);
  }));
  return { text: [...new Map(found.filter(Boolean).map(t => [t.match(/\{([^,]+),/)?.[1] || t, t])).values()].join('\n\n'), count: found.filter(Boolean).length, missing };
}
