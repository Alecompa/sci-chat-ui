// Page fetching for the model: public addresses only, size and time limits, plain-text extraction.
import http from 'node:http'; import https from 'node:https'; import zlib from 'node:zlib';
import { lookup } from 'node:dns'; import { BlockList, isIP } from 'node:net';
import { writeFileSync, rmSync } from 'node:fs'; import { randomUUID } from 'node:crypto';
import { DATA } from './store.mjs'; import { pdfPages } from './docs.mjs';
export const UA = 'LocalChat/1.0 (personal desktop assistant)';
const bad = new BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) bad.addSubnet(a, n);
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]]) bad.addSubnet(a, n, 'ipv6');
// IPv4 addresses written as IPv6 (::ffff:…) are refused outright: normal sites never use them.
export const isPrivate = ip => (isIP(ip) === 6 ? /^::ffff:/i.test(ip) || bad.check(ip, 'ipv6') : bad.check(ip, 'ipv4'));
const safeLookup = (host, opt, cb) => lookup(host, { ...opt, all: true }, (e, list) => {
  if (e) return cb(e);
  if (list.some(a => isPrivate(a.address))) return cb(Error('That address is on a private network'));
  opt.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});
export function get(url, { signal, hops = 5, max = 12e6 } = {}) {
  return new Promise((ok, no) => {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return no(Error('Only http and https pages can be opened'));
    const h = u.hostname.replace(/^\[|\]$/g, '');
    if (isIP(h) && isPrivate(h)) return no(Error('That address is on a private network'));
    const r = (u.protocol === 'https:' ? https : http).get(u, { lookup: safeLookup, signal, timeout: 15000, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain,*/*;q=0.5', 'Accept-Encoding': 'gzip, deflate, br', 'Accept-Language': 'en,it;q=0.7' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return hops ? ok(get(new URL(res.headers.location, u).href, { signal, hops: hops - 1, max })) : no(Error('Too many redirects')); }
      const enc = res.headers['content-encoding'], z = enc === 'gzip' ? zlib.createGunzip() : enc === 'br' ? zlib.createBrotliDecompress() : enc === 'deflate' ? zlib.createInflate() : null;
      const st = z ? res.pipe(z) : res, buf = []; let n = 0;
      st.on('data', d => { n += d.length; if (n > max) { r.destroy(); no(Error('The page is too large')); } else buf.push(d); });
      st.on('error', no); res.on('error', no);
      st.on('end', () => ok({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(buf), url: u.href }));
    });
    r.on('timeout', () => r.destroy(Error('The site took too long to answer'))); r.on('error', no);
  });
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', alpha: 'α', beta: 'β', gamma: 'γ', mu: 'μ', plusmn: '±', times: '×', deg: '°', middot: '·', minus: '−' };
export const decode = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => { try { return e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m; } catch { return m; } });
export function htmlText(h) {
  const title = decode((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim());
  h = h.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|nav|footer|aside|form|iframe|template|head)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = [...h.matchAll(/<(article|main)\b[\s\S]*?<\/\1>/gi)].map(m => m[0]).sort((a, b) => b.length - a.length)[0];
  if (main && main.length > h.length * 0.1) h = main;
  h = h.replace(/<math\b[^>]*alttext="([^"]*)"[\s\S]*?<\/math>/gi, ' $$$1$$ ')
    .replace(/<h([1-6])[^>]*>/gi, (_, n) => '\n\n' + '#'.repeat(n) + ' ').replace(/<li[^>]*>/gi, '\n- ').replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<\/?(p|div|section|br|tr|table|ul|ol|h\d|blockquote|pre|dd|dt)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, '');
  return { title, text: decode(h).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() };
}
export async function page(url, signal) {
  const r = await get(url, { signal });
  if (r.status >= 400) throw Error(`The site answered with error ${r.status}${[401, 403, 429].includes(r.status) ? ' (it does not allow automated reading). Try another source.' : ''}`);
  if (/pdf/.test(r.type) || r.body.subarray(0, 5).toString() === '%PDF-') {
    const f = `${DATA}/files/tmp-${randomUUID()}.pdf`; writeFileSync(f, r.body, { mode: 0o600 });
    try { return { url: r.url, title: 'PDF', text: (await pdfPages(f)).map((t, i) => `[page ${i + 1}]\n${t}`).join('\n\n') }; } finally { rmSync(f, { force: true }); }
  }
  if (/html|xml/.test(r.type) || /^\s*</.test(r.body.subarray(0, 200).toString())) return { url: r.url, ...htmlText(r.body.toString('utf8')) };
  if (/^(image|audio|video|application\/(zip|octet))/.test(r.type)) throw Error('That link is not a readable page');
  return { url: r.url, title: '', text: r.body.toString('utf8') };
}
