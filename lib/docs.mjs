// Turns uploaded files into pages of text plus a search index. PDF text comes from macOS PDFKit, Word/RTF from textutil, scans from macOS text recognition.
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { extname, basename } from 'node:path';
import { DATA, docs } from './store.mjs';
import { sheets, csv } from './xlsx.mjs';
import { config } from './profiles.mjs';
const sh = promisify(execFile), BIG = { maxBuffer: 256e6, timeout: 60000 };
export const estimate = s => Math.ceil(s.length / 3.6);
const PDFJS = `ObjC.import('PDFKit');function run(a){const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));if(d.isNil())return'null';const o=[];for(let i=0;i<d.pageCount;i++){const s=d.pageAtIndex(i).string;o.push(s.isNil()?'':ObjC.unwrap(s))}return JSON.stringify(o)}`;
const OCR = fileURLToPath(new URL('./ocr.js', import.meta.url)), OCR_PAGES = 60;
// While a model is loaded, the graphics chip sometimes keeps text recognition waiting for minutes. After a while it is done on the processor instead.
const readText = async (timeout, ...a) => JSON.parse((await sh('/usr/bin/osascript', ['-l', 'JavaScript', OCR, ...a.map(String)], { maxBuffer: 64e6, timeout })).stdout);
export const ocr = (file, a = 0, b = 0) => readText(10000 + 4000 * (b - a), file, a, b).catch(e => { if (!e.killed) throw e; return readText(180000, file, a, b, 'cpu'); });
// Pictures: besides the text in them, a copy of a size that a model can look at (see picture.js).
const PIC = /\.(png|jpe?g|heic|heif|tiff?|bmp|gif|webp)$/i, PICJS = fileURLToPath(new URL('./picture.js', import.meta.url)), PAGEJS = fileURLToPath(new URL('./page.js', import.meta.url));
export const imageFile = id => `${DATA}/files/${id}.view.jpg`;
const shrink = async (id, file) => { const i = JSON.parse((await sh('/usr/bin/osascript', ['-l', 'JavaScript', PICJS, file, imageFile(id), String(config.pictureSize)], { timeout: 20000 }).catch(e => { throw e.killed ? Error('This picture could not be opened: the Mac was too short of memory. Stop the model, attach the picture and start it again, or save the picture as JPEG first.') : e; })).stdout); if (i) chmodSync(imageFile(id), 0o600); return i; };
export const imageUrl = d => 'data:image/jpeg;base64,' + readFileSync(imageFile(d.id)).toString('base64');
export const imageTokens = d => Math.ceil(d.image.w / 32) * Math.ceil(d.image.h / 32) + 2; // one token for each 32 × 32 pixels
// Pictures added before the app could show them to a model.
export async function catchUp() { for (const d of docs.withoutImage()) if (PIC.test(d.file)) { const i = await shrink(d.id, d.file).catch(() => null); if (i) docs.setImage(d.id, i); } }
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
// A page of a PDF as a picture for a model that can see, or a part of the page in more detail (see page.js). Parts overlap a little, so that a figure on the border is whole in one of them.
export const isPdf = d => /\.pdf$/i.test(d?.path || d?.file || ''), PARTS = { top: [0, 0, 1, 0.55], middle: [0, 0.25, 1, 0.5], bottom: [0, 0.45, 1, 0.55], left: [0, 0, 0.55, 1], right: [0.45, 0, 0.55, 1], 'top left': [0, 0, 0.55, 0.55], 'top right': [0.45, 0, 0.55, 0.55], 'bottom left': [0, 0.45, 0.55, 0.55], 'bottom right': [0.45, 0.45, 0.55, 0.55] };
export async function pagePicture(d, page, part) {
  const out = `${DATA}/files/page-${randomUUID()}.jpg`;
  try {
    const i = JSON.parse((await sh('/usr/bin/osascript', ['-l', 'JavaScript', PAGEJS, d.path || d.file, page, ...(PARTS[part] || [0, 0, 1, 1]), config.pictureSize, out].map(String), { timeout: 20000 }).catch(e => { throw e.killed ? Error('Drawing this page took too long.') : e; })).stdout);
    if (!i) throw Error('This page could not be drawn. The file may have been moved, or it needs a password.'); return { ...i, jpg: readFileSync(out).toString('base64') };
  } finally { rmSync(out, { force: true }); }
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
    let pages, tables, image, unit = 'part';
    if (ext === '.pdf') { pages = await pdfPages(file); unit = 'page'; }
    else {
      let text;
      if (['.docx', '.doc', '.rtf', '.odt', '.rtfd', '.html', '.htm'].includes(ext)) text = (await sh('/usr/bin/textutil', ['-convert', 'txt', '-stdout', file], BIG)).stdout;
      else if (PIC.test(ext)) { [text, image] = await Promise.all([ocr(file).then(x => x[0], () => ''), folder ? null : shrink(id, file)]); if (!image && !folder) throw Error('This picture could not be opened.'); }
      else if (ext === '.xlsx' || ext === '.xlsm') { const all = sheets(buf); all.forEach((x, i) => writeFileSync(`${DATA}/files/${id}.${i}.csv`, csv(x.rows), { mode: 0o600 })); tables = all.map(x => x.name); text = all.map(x => `[sheet "${x.name}", ${x.rows.length} rows]\n${csv(x.rows)}`).join('\n'); }
      else if (ext === '.ipynb') text = JSON.parse(buf.toString('utf8')).cells.map((c, i) => `[cell ${i + 1}, ${c.cell_type}]\n${[c.source].flat().join('')}${(c.outputs || []).map(o => [o.text || o.data?.['text/plain'] || ''].flat().join('')).filter(Boolean).map(o => '\n[output]\n' + o.slice(0, 1500)).join('')}`).join('\n\n');
      else { if (buf.subarray(0, 8000).includes(0)) throw Error(`${ext || 'This file type'} is not supported. PDF, Word, Excel (.xlsx), images, RTF, HTML, notebooks and any plain text or code file work.`); text = buf.toString('utf8'); }
      if (!text.trim() && !image) throw Error('No text found in this file.');
      pages = split(text.replace(/\r/g, ''), 4000);
    }
    const parts = pages.flatMap((t, i) => split(t, 1100, 150).map(text => ({ page: i + 1, text })));
    const d = { id, name, file, hash, unit, pages, tables, image, folder, path, mtime, tokens: estimate(pages.join('\n')) };
    docs.add(d, parts);
    return docs.get(id);
  } catch (e) { rmSync(file, { force: true }); rmSync(imageFile(id), { force: true }); throw e; } finally { if (folder) rmSync(file, { force: true }); }
}
export const fullText = d => d.pages.map((t, i) => `[${d.unit} ${i + 1}]\n${t}`).join('\n\n');

// Files that calculations may read: name → path, or name → { sheet: path } for Excel.
export const dataFiles = list => Object.fromEntries(list.filter(d => d.file || d.path).map(d => [d.name, d.tables ? Object.fromEntries(d.tables.map((n, i) => [n, `${DATA}/files/${d.id}.${i}.csv`])) : d.path || d.file]));
export const dropFiles = d => { rmSync(d.file, { force: true }); rmSync(imageFile(d.id), { force: true }); (d.tables || []).forEach((_, i) => rmSync(`${DATA}/files/${d.id}.${i}.csv`, { force: true })); };
