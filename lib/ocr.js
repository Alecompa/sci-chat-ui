// Reads the text in images and scanned pages with macOS's own text recognition. Run by osascript: ocr.js FILE [first last [cpu]]  → JSON list of pages.
ObjC.import('Vision'); ObjC.import('AppKit'); ObjC.import('PDFKit');
let cpu = false; // true: without the graphics chip, which the model may be keeping busy
function read(data) {
  const q = $.VNRecognizeTextRequest.alloc.init; q.recognitionLevel = 0; q.usesLanguageCorrection = true; q.usesCPUOnly = cpu; q.recognitionLanguages = $(['en-US', 'it-IT']);
  const h = $.VNImageRequestHandler.alloc.initWithDataOptions(data, $({})); if (!h.performRequestsError($([q]), null)) return '';
  const l = []; const r = q.results; for (let i = 0; i < r.count; i++) { const o = r.objectAtIndex(i), b = o.boundingBox, c = o.topCandidates(1); if (c.count) l.push({ t: ObjC.unwrap(c.objectAtIndex(0).string), x: b.origin.x, y: 1 - b.origin.y - b.size.height, w: b.size.width, h: b.size.height }); }
  // Two columns: most lines stay in one half. Read the left one first.
  const wide = l.filter(a => a.x < 0.47 && a.x + a.w > 0.53), left = l.filter(a => a.x + a.w <= 0.53), right = l.filter(a => a.x >= 0.47), two = left.length > 12 && right.length > 12 && wide.length < l.length * 0.2;
  const lines = g => { g.sort((a, b) => a.y - b.y); const out = []; for (const a of g) { const p = out[out.length - 1]; if (p && Math.abs(p[0].y + p[0].h / 2 - a.y - a.h / 2) < Math.min(p[0].h, a.h) * 0.5) p.push(a); else out.push([a]); } return out.map(p => p.sort((a, b) => a.x - b.x).map(a => a.t).join('  ')).join('\n'); };
  if (!two) return lines(l); const top = Math.min(...left.map(a => a.y), ...right.map(a => a.y)); return [lines(wide.filter(a => a.y < top + 0.02)), lines([...left, ...wide.filter(a => a.y >= top + 0.02)]), lines(right)].filter(Boolean).join('\n');
}
function run(a) {
  cpu = a[3] === 'cpu';
  const url = $.NSURL.fileURLWithPath(a[0]); if (!/\.pdf$/i.test(a[0])) return JSON.stringify([read($.NSData.dataWithContentsOfURL(url))]);
  const d = $.PDFDocument.alloc.initWithURL(url), out = [];
  for (let i = +a[1]; i <= +a[2]; i++) { const p = d.pageAtIndex(i), s = p.boundsForBox(1).size, k = Math.min(3, 3000 / Math.max(s.width, s.height)); out.push(read(p.thumbnailOfSizeForBox($.NSMakeSize(s.width * k, s.height * k), 1).TIFFRepresentation)); }
  return JSON.stringify(out);
}
