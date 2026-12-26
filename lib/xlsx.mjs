// Reads Excel .xlsx files without extra software: a small zip reader plus the sheet XML. Returns [{ name, rows }] with values as text.
import zlib from 'node:zlib'; import { decode } from './net.mjs';
export function unzip(b, want, max = 200e6) {
  let i = b.length - 22; while (i >= 0 && b.readUInt32LE(i) !== 0x06054b50) i--; if (i < 0) throw Error('This is not a valid Excel file.');
  const out = {}; let p = b.readUInt32LE(i + 16), left = max;
  for (let n = b.readUInt16LE(i + 10); n--; ) {
    if (b.readUInt32LE(p) !== 0x02014b50) break;
    const how = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42), name = b.toString('utf8', p + 46, p + 46 + nl);
    if (want.test(name)) { const s = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(s, s + size); const t = how ? zlib.inflateRawSync(raw, { maxOutputLength: left }) : raw; left -= t.length; if (left <= 0) throw Error('This Excel file is too large.'); out[name] = t.toString('utf8'); }
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}
const attr = (s, k) => decode(s.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? ''), texts = s => [...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => decode(m[1])).join('');
const col = r => [...r.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export function sheets(buf) {
  if (buf.subarray(0, 4).toString('hex') === 'd0cf11e0') throw Error('This is the old Excel format or it has a password. Save it as .xlsx first.');
  const z = unzip(buf, /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/), wb = z['xl/workbook.xml']; if (!wb) throw Error('This is not a valid Excel file.');
  const strings = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => texts(m[1] || '')), rel = Object.fromEntries([...(z['xl/_rels/workbook.xml.rels'] || '').matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id'), attr(m[0], 'Target').replace(/^\/?xl\//, '')]));
  const st = z['xl/styles.xml'] || '', custom = Object.fromEntries([...st.matchAll(/<numFmt\b[^>]*>/g)].map(m => [attr(m[0], 'numFmtId'), attr(m[0], 'formatCode').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')])), fmts = [...(st.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || '').matchAll(/<xf\b[^>]*>/g)].map(m => +attr(m[0], 'numFmtId'));
  const kind = s => { const f = fmts[s], c = custom[f]; if (c ? /[yd]/i.test(c) : (f >= 14 && f <= 17) || f === 22) return 'date'; return (c ? /h|:/i.test(c) && !/[#0]/.test(c.replace(/0+$/, '')) : (f >= 18 && f <= 21) || (f >= 45 && f <= 47)) ? 'time' : ''; }, base = /date1904="(1|true)"/.test(wb) ? 24107 : 25569;
  const value = (v, s) => { const k = kind(s), n = +v; if (!k || !Number.isFinite(n)) return Number.isFinite(n) && v !== '' ? String(+n.toPrecision(15)) : v; if (k === 'time') { const m = Math.round(n * 86400); return `${Math.floor(m / 3600)}:${String(Math.floor(m / 60) % 60).padStart(2, '0')}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''}`; } const d = new Date(Math.round((n - base) * 864e5)).toISOString(); return n % 1 ? d.slice(0, 16).replace('T', ' ') : d.slice(0, 10); };
  return [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => {
    const x = z['xl/' + rel[attr(m[0], 'r:id')]] || '', rows = [];
    for (const r of x.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = []; for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) { const t = attr(c[1], 't'), v = decode(c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? ''); const at = attr(c[1], 'r'); row[at ? col(at) : row.length] = t === 's' ? strings[+v] ?? '' : t === 'inlineStr' ? texts(c[2] || '') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : t === 'str' || t === 'e' ? v : value(v, +attr(c[1], 's') || 0); }
      rows.push(Array.from(row, v => v ?? ''));
    }
    while (rows.length && rows.at(-1).every(v => v === '')) rows.pop(); const w = Math.max(0, ...rows.map(r => r.length)); for (const r of rows) while (r.length < w) r.push('');
    return { name: attr(m[0], 'name'), rows };
  }).filter(s => s.rows.length);
}
export const csv = rows => rows.map(r => r.map(v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n') + '\n';
