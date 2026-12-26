// Turns uploaded files into pages of text plus a search index. PDF text comes from macOS PDFKit, Word/RTF from textutil, scans from macOS text recognition.
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { extname, basename } from 'node:path';
import { DATA, docs } from './store.mjs';
import { sheets, csv } from './xlsx.mjs';
const sh = promisify(execFile), BIG = { maxBuffer: 256e6, timeout: 60000 };
export const estimate = s => Math.ceil(s.length / 3.6);
const PDFJS = `ObjC.import('PDFKit');function run(a){const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));if(d.isNil())return'null';const o=[];for(let i=0;i<d.pageCount;i++){const s=d.pageAtIndex(i).string;o.push(s.isNil()?'':ObjC.unwrap(s))}return JSON.stringify(o)}`;
const OCR = fileURLToPath(new URL('./ocr.js', import.meta.url)), OCR_PAGES = 60;
export const ocr = async (file, a = 0, b = 0) => JSON.parse((await sh('/usr/bin/osascript', ['-l', 'JavaScript', OCR, file, String(a), String(b)], { maxBuffer: 64e6, timeout: 180000 })).stdout);
async function readScans(file, pages) {
  const need = pages.map((t, i) => (t.trim().length < 25 ? i : -1)).filter(i => i >= 0).slice(0, OCR_PAGES), jobs = [...need], work = async () => { for (let i; (i = jobs.shift()) != null; ) pages[i] = (await ocr(file, i, i))[0]; };
  await Promise.all([work(), work(), work()]); return need.length;
}
export async function pdfPages(file) {
  const pages = JSON.parse((await sh('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDFJS, file], BIG)).stdout);
  if (!pages) throw Error('This PDF could not be opened (it may be damaged or password-protected).');
  if (pages.some(t => t.trim().length < 25)) await readScans(file, pages);
  if (pages.join('').trim().length < 40) throw Error('No readable text was found in this PDF.');
  return pages.map(t => t.replace(/-\n(?=[a-z])/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim());
}
function split(text, size, overlap = 0) {
  const out = []; let i = 0;
  while (i < text.length) {
    let j = Math.min(text.length, i + size);
    if (j < text.length) { const cut = Math.max(text.lastIndexOf('\n', j), text.lastIndexOf('. ', j) + 1); if (cut > i + size * 0.5) j = cut; }
    out.push(text.slice(i, j).trim()); if (j >= text.length) break; i = Math.max(i + 1, j - overlap);
  }
  return out.filter(Boolean);
}
export async function ingest(name, buf, { folder = null, path = null, mtime = 0 } = {}) {
  name = (folder ? name : basename(name)).normalize('NFC').replace(/[\x00-\x1f"<>]/g, '').slice(0, 160) || 'document';
  const hash = createHash('sha256').update(buf).digest('hex'), old = !folder && docs.byHash(hash);
  if (old) { docs.touch(old.id); return old; }
  const id = randomUUID().slice(0, 8), ext = (extname(name).toLowerCase().match(/^\.[a-z0-9]{1,8}$/) || [''])[0], file = `${DATA}/files/${id}${ext}`;
  writeFileSync(file, buf, { mode: 0o600 });
  try {
    let pages, tables, unit = 'part';
    if (ext === '.pdf') { pages = await pdfPages(file); unit = 'page'; }
    else {
      let text;
      if (['.docx', '.doc', '.rtf', '.odt', '.rtfd', '.html', '.htm'].includes(ext)) text = (await sh('/usr/bin/textutil', ['-convert', 'txt', '-stdout', file], BIG)).stdout;
      else if (/^\.(png|jpe?g|heic|tiff?|bmp|gif|webp)$/.test(ext)) text = (await ocr(file))[0];
      else if (ext === '.xlsx' || ext === '.xlsm') { const all = sheets(buf); all.forEach((x, i) => writeFileSync(`${DATA}/files/${id}.${i}.csv`, csv(x.rows), { mode: 0o600 })); tables = all.map(x => x.name); text = all.map(x => `[sheet "${x.name}", ${x.rows.length} rows]\n${csv(x.rows)}`).join('\n'); }
      else if (ext === '.ipynb') text = JSON.parse(buf.toString('utf8')).cells.map((c, i) => `[cell ${i + 1}, ${c.cell_type}]\n${[c.source].flat().join('')}${(c.outputs || []).map(o => [o.text || o.data?.['text/plain'] || ''].flat().join('')).filter(Boolean).map(o => '\n[output]\n' + o.slice(0, 1500)).join('')}`).join('\n\n');
      else { if (buf.subarray(0, 8000).includes(0)) throw Error(`${ext || 'This file type'} is not supported. PDF, Word, Excel (.xlsx), images, RTF, HTML, notebooks and any plain text or code file work.`); text = buf.toString('utf8'); }
      if (!text.trim()) throw Error('No text found in this file.');
      pages = split(text.replace(/\r/g, ''), 4000);
    }
    const parts = pages.flatMap((t, i) => split(t, 1100, 150).map(text => ({ page: i + 1, text })));
    const d = { id, name, file, hash, unit, pages, tables, folder, path, mtime, tokens: estimate(pages.join('\n')) };
    docs.add(d, parts);
    return docs.get(id);
  } catch (e) { rmSync(file, { force: true }); throw e; } finally { if (folder) rmSync(file, { force: true }); }
}
export const fullText = d => d.pages.map((t, i) => `[${d.unit} ${i + 1}]\n${t}`).join('\n\n');

// Files that calculations may read: name → path, or name → { sheet: path } for Excel.
export const dataFiles = list => Object.fromEntries(list.filter(d => d.file || d.path).map(d => [d.name, d.tables ? Object.fromEntries(d.tables.map((n, i) => [n, `${DATA}/files/${d.id}.${i}.csv`])) : d.path || d.file]));
export const dropFiles = d => { rmSync(d.file, { force: true }); (d.tables || []).forEach((_, i) => rmSync(`${DATA}/files/${d.id}.${i}.csv`, { force: true })); };
