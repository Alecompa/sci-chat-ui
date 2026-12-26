// Looks through the Zotero library on this Mac (read-only, from ~/Zotero/zotero.sqlite).
import { DatabaseSync } from 'node:sqlite'; import { existsSync, statSync } from 'node:fs'; import { homedir } from 'node:os'; import { pathToFileURL } from 'node:url';
const FILE = process.env.CHAT_ZOTERO || homedir() + '/Zotero/zotero.sqlite'; let items = null, stamp = '';
function read(db) {
  const f = db.prepare(`SELECT i.itemID id, f.fieldName k, v.value v FROM items i JOIN itemTypes t USING(itemTypeID) JOIN itemData d USING(itemID) JOIN fields f USING(fieldID) JOIN itemDataValues v USING(valueID) WHERE t.typeName NOT IN ('attachment','note','annotation') AND i.itemID NOT IN (SELECT itemID FROM deletedItems) AND f.fieldName IN ('title','abstractNote','DOI','url','date','publicationTitle','volume','pages','extra')`).all(), m = new Map();
  for (const r of f) { if (!m.has(r.id)) m.set(r.id, { authors: [] }); m.get(r.id)[r.k] = r.v; }
  for (const c of db.prepare('SELECT ic.itemID id, c.lastName l, c.firstName f FROM itemCreators ic JOIN creators c USING(creatorID) ORDER BY ic.itemID, ic.orderIndex').all()) m.get(c.id)?.authors.push([c.l, c.f].filter(Boolean).join(', '));
  return [...m.values()].filter(x => x.title).map(x => { const ax = (x.extra || '').match(/arXiv:\s*([\w./-]+)/i)?.[1] || (x.url || '').match(/arxiv\.org\/abs\/([\w./-]+)/)?.[1]; return { title: x.title.replace(/<[^>]+>/g, ''), date: (x.date || '').match(/\d{4}/)?.[0], url: ax ? 'https://arxiv.org/abs/' + ax : x.DOI ? 'https://doi.org/' + x.DOI.replace(/^https?:\/\/(dx\.)?doi\.org\//, '') : x.url || '', info: ['in your Zotero library', x.authors.length > 3 ? x.authors[0] + ' et al.' : x.authors.join('; '), [x.publicationTitle, x.volume, x.pages].filter(Boolean).join(' ')].filter(Boolean).join(' | '), text: x.abstractNote || '', all: [x.title, x.authors.join(' '), x.abstractNote, x.date].join(' ').toLowerCase() }; });
}
export function searchZotero(query, limit = 3) {
  try {
    if (!existsSync(FILE)) return []; const now = [FILE, FILE + '-wal'].map(f => (existsSync(f) ? statSync(f).mtimeMs : 0)).join();
    if (now !== stamp) { let db; try { db = new DatabaseSync(FILE, { readOnly: true, timeout: 200 }); items = read(db); } catch { try { db?.close(); } catch {} const u = pathToFileURL(FILE); u.search = '?immutable=1'; db = new DatabaseSync(u, { readOnly: true }); items = read(db); } finally { try { db?.close(); } catch {} } stamp = now; }
    const words = [...new Set(query.toLowerCase().replace(/\b(a|t|and|or|find|date|after|k)\b/g, ' ').match(/[\p{L}\p{N}]{2,}/gu) || [])]; if (!words.length) return [];
    return items.map(x => ({ x, n: words.filter(w => x.all.includes(w)).length + words.filter(w => x.title.toLowerCase().includes(w)).length * 0.1 })).filter(s => s.n >= Math.max(1, words.length * 0.7)).sort((a, b) => b.n - a.n).slice(0, limit).map(s => s.x);
  } catch { return []; }
}
