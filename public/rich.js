// Rich text: Markdown, maths, highlighted code, and html/svg/js blocks that run inside the chat.
'use strict';
const Rich = (() => {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const tex = (s, block) => { try { return katex.renderToString(s, { displayMode: block, throwOnError: false, output: 'html', strict: 'ignore', trust: false }); } catch { return `<code>${esc(s)}</code>`; } };
  marked.use({ gfm: true, extensions: [
    { name: 'mathBlock', level: 'block', start: s => s.match(/\$\$|\\\[/)?.index, tokenizer(s) { const m = s.match(/^\$\$([\s\S]+?)\$\$/) || s.match(/^\\\[([\s\S]+?)\\\]/); if (m) return { type: 'mathBlock', raw: m[0], text: m[1].trim() }; }, renderer: t => tex(t.text, true) },
    { name: 'math', level: 'inline', start: s => s.match(/\$|\\\(|\\\[/)?.index, tokenizer(s) {
      let m = s.match(/^\$\$([\s\S]+?)\$\$/) || s.match(/^\\\[([\s\S]+?)\\\]/); if (m) return { type: 'math', raw: m[0], text: m[1].trim(), block: true };
      m = s.match(/^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/) || s.match(/^\\\(([\s\S]+?)\\\)/); if (m) return { type: 'math', raw: m[0], text: m[1] };
    }, renderer: t => tex(t.text, !!t.block) },
  ], renderer: {
    link({ href, title, tokens }) { const ok = /^(https?:|mailto:)/i.test(href || ''); const t = this.parser.parseInline(tokens); return ok ? `<a href="${esc(href)}" target="_blank" rel="noreferrer noopener" title="${esc(title || href)}">${t}</a>` : t; },
    image({ href, text }) { return /^data:image\//i.test(href || '') ? `<img src="${esc(href)}" alt="${esc(text)}">` : /^https?:/i.test(href || '') ? `<a href="${esc(href)}" target="_blank" rel="noreferrer noopener">${esc(text || 'Image')}</a>` : esc(text); },
    html({ text }) { return /^<\/?(sub|sup|br|b|i|em|strong|u|kbd|mark)\s*\/?>$/i.test(text.trim()) ? text : esc(text); },
  } });
  const clean = h => DOMPurify.sanitize(h, { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe'], });
  const LANG = { py: 'python', js: 'javascript', ts: 'typescript', tex: 'latex', sh: 'bash', zsh: 'bash', html: 'xml', svg: 'xml', 'c++': 'cpp', f90: 'fortran' };
  const paint = (code, lang) => { const l = LANG[lang] || lang; try { return l && hljs.getLanguage(l) ? hljs.highlight(code, { language: l, ignoreIllegals: true }).value : esc(code); } catch { return esc(code); } };
  const icon = n => `<svg><use href="#i-${n}"/></svg>`;
  const button = (label, fn, ic) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small'; b.innerHTML = (ic ? icon(ic) : '') + esc(label); b.onclick = () => fn(b); return b; };
  const copy = async (b, text) => { await navigator.clipboard.writeText(text); const o = b.innerHTML; b.textContent = 'Copied'; setTimeout(() => (b.innerHTML = o), 1200); };

  // One chart as SVG. Used for charts from calculations and, as plot(), inside live snippets, so it must not use anything defined outside itself.
  function drawPlot(el, series, o, post) {
    if (!Array.isArray(series)) series = [series]; o = o || {}; const isLog = k => o['log' + k] ?? (o.log === true ? k === 'y' : typeof o.log === 'string' && (o.log === 'both' || o.log.includes(k)) || o[k + 'scale'] === 'log' || o[k + 'log'] === true); o = { ...o, logx: isLog('x'), logy: isLog('y') }; post = post || (() => {});
    const W = Math.max(280, el.clientWidth || 640), H = o.height || 320, L = 62, R = 14, T = 14, B = 46, C = ['var(--accent)', 'var(--accent2)', 'var(--fg)', 'var(--muted)'], num = v => (v == null || v === '' ? NaN : +v), f = (v, lg) => (lg ? (v > 0 ? Math.log10(v) : NaN) : v), ok = Number.isFinite;
    const S = series.map(s => { const x = Array.from(s.x || []), y = Array.from(s.y || []); return { ...s, p: x.map((v, i) => { const X = o.ticks ? i : num(v), Y = num(y[i]), e = s.yerr ? num(s.yerr[i]) : 0, ex = s.xerr ? num(s.xerr[i]) : 0; return [f(X, o.logx), f(Y, o.logy), e ? [f(Y - e, o.logy), f(Y + e, o.logy)] : null, ex ? [f(X - ex, o.logx), f(X + ex, o.logx)] : null, s.to ? f(num(s.to[i]), o.logy) : NaN]; }) }; });
    const all = S.flatMap(s => s.p.filter(p => ok(p[0]) && ok(p[1])).map(p => p)); if (!all.length) { el.textContent = 'Nothing to plot.'; post({ frame: 'error', text: 'plot() received no finite numbers' + (o.logx || o.logy ? ' (a log axis needs values above zero)' : ' (all values were NaN or Infinity, for example from exp() of a large number)') }); return; } post({ frame: 'ok' });
    const span = k => { let a = Infinity, b = -Infinity; const see = v => { if (ok(v)) { a = Math.min(a, v); b = Math.max(b, v); } }; for (const p of all) { see(p[k]); (p[k ? 2 : 3] || []).forEach(see); if (k) see(p[4]); } if (k && (o.zero || S.some(s => s.bar)) && !o.logy) see(0); if (k && o.logy && b - a > 12) a = b - 12; /* exp() of large numbers would squeeze everything else flat; ylim shows more */ const d = b - a || Math.abs(a) || 1, bar = !k && S.find(s => s.bar)?.bar; let r = k ? [a - d * 0.05, b + d * 0.05] : bar ? [a - bar * 0.7, b + bar * 0.7] : S.some(s => s.points) ? [a - d * 0.03, b + d * 0.03] : [a, b === a ? a + d : b]; const lim = o[k ? 'ylim' : 'xlim'], lg = o[k ? 'logy' : 'logx']; if (k && a >= 0 && r[0] < 0 && !lg) r[0] = 0; if (lim) r = r.map((v, i) => (lim[i] == null || !ok(f(num(lim[i]), lg)) ? v : f(num(lim[i]), lg))); return r[0] === r[1] ? [r[0] - 1, r[1] + 1] : r; }, [x0, x1] = span(0), [y0, y1] = span(1);
    const X = v => L + ((v - x0) / (x1 - x0)) * (W - L - R), Y = v => H - B - ((v - y0) / (y1 - y0)) * (H - T - B), n1 = v => v.toFixed(1);
    const ticks = (a, b, lg) => { if (a > b) [a, b] = [b, a]; const d = b - a; if (lg && d >= 2) { const s = Math.ceil(d / 6), t = []; for (let i = Math.ceil(a); i <= b; i += s) t.push(i); return t; } const p = 10 ** Math.floor(Math.log10(d / 5)), s = [1, 2, 5, 10].map(m => m * p).find(s => d / s <= 6), t = []; for (let v = Math.ceil(a / s) * s; v <= b + s * 1e-6; v += s) t.push(v); return t; };
    const lab = (v, lg) => { const n = lg ? 10 ** v : Math.abs(v) < 1e-12 ? 0 : v, a = Math.abs(n); return a && (a >= 1e5 || a < 1e-3) ? n.toExponential(Number.isInteger(+(n / 10 ** Math.floor(Math.log10(a))).toFixed(6)) ? 0 : 1).replace('e+', 'e') : String(+n.toPrecision(4)); };
    const h = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), id = 'c' + Math.random().toString(36).slice(2, 9); let g = '', m = '';
    if (o.ticks) { const every = Math.ceil(o.ticks.length / Math.max(2, Math.floor((W - L) / 70))); o.ticks.forEach((t, i) => { if (i % every === 0) g += `<text x="${n1(X(i))}" y="${H - B + 19}" text-anchor="middle">${h(t).slice(0, 14)}</text>`; }); }
    else for (const t of ticks(x0, x1, o.logx)) g += `<path d="M${n1(X(t))} ${H - B}v5" stroke="var(--muted)"/><text x="${n1(X(t))}" y="${H - B + 19}" text-anchor="middle">${lab(t, o.logx)}</text>`;
    for (const t of ticks(y0, y1, o.logy)) g += `<path d="M${L} ${n1(Y(t))}H${W - R}" stroke="var(--line)"/><text x="${L - 8}" y="${n1(Y(t) + 4)}" text-anchor="end">${lab(t, o.logy)}</text>`;
    const zero = y0 < 0 && y1 > 0 && !o.logy ? 0 : y0;
    S.forEach((s, i) => {
      const c = h(s.color || C[i % 4]), p = s.p, line = s.line ?? !s.points, dash = s.dash ? ` stroke-dasharray="${/:|dot/.test(s.dash) ? '2 4' : '7 5'}"` : '';
      if (s.bar) { const w = Math.max(1, Math.abs(X(s.bar) - X(0)) * 0.96); for (const q of p) if (ok(q[0]) && ok(q[1])) m += `<rect x="${n1(X(q[0]) - w / 2)}" y="${n1(Math.min(Y(q[1]), Y(zero)))}" width="${n1(w)}" height="${n1(Math.abs(Y(q[1]) - Y(zero)))}" fill="${c}" opacity=".8"/>`; }
      else {
        if (s.to) { const q = p.filter(v => ok(v[0]) && ok(v[1]) && ok(v[4])); if (q.length) m += `<path d="M${q.map(v => n1(X(v[0])) + ' ' + n1(Y(v[1]))).join('L')}L${q.reverse().map(v => n1(X(v[0])) + ' ' + n1(Y(v[4]))).join('L')}Z" fill="${c}" opacity=".22"/>`; }
        else if (line || s.step) { let d = '', up = true, last = null; for (const q of p) { if (!ok(q[0]) || !ok(q[1])) { up = true; continue; } const a = n1(X(q[0])), b = n1(Y(q[1])); d += up ? `M${a} ${b}` : s.step ? `H${a}V${b}` : `L${a} ${b}`; up = false; last = q; } m += `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"${dash}/>`; }
      }
      for (const q of p) if (ok(q[0]) && ok(q[1])) { if (q[2]) { const lo = ok(q[2][0]) ? q[2][0] : y0; m += `<path d="M${n1(X(q[0]))} ${n1(Y(lo))}V${n1(Y(q[2][1]))}m-3 0h6M${n1(X(q[0]) - 3)} ${n1(Y(lo))}h6" stroke="${c}" stroke-width="1.3"/>`; } if (q[3]) m += `<path d="M${n1(X(ok(q[3][0]) ? q[3][0] : x0))} ${n1(Y(q[1]))}H${n1(X(q[3][1]))}" stroke="${c}" stroke-width="1.3"/>`; if (s.points) m += `<circle cx="${n1(X(q[0]))}" cy="${n1(Y(q[1]))}" r="3.2" fill="${c}"/>`; }
    });
    for (const l of o.lines || []) { const v = l.x != null, q = f(num(v ? l.x : l.y), v ? o.logx : o.logy); if (ok(q)) m += `<path d="${v ? `M${n1(X(q))} ${T}V${H - B}` : `M${L} ${n1(Y(q))}H${W - R}`}" stroke="var(--muted)" stroke-dasharray="5 4"/>${l.name ? `<text x="${v ? n1(X(q) + 5) : W - R - 4}" y="${v ? T + 12 : n1(Y(q) - 5)}"${v ? '' : ' text-anchor="end"'}>${h(l.name)}</text>` : ''}`; }
    const names = S.map((s, i) => s.name && `<span><i style="background:${h(s.color || C[i % 4])}"></i>${h(s.name)}</span>`).filter(Boolean);
    el.innerHTML = `${o.title ? `<div class="plot-title">${h(o.title)}</div>` : ''}${names.length ? `<div class="plot-key">${names.join('')}</div>` : ''}<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;font-size:12px;width:100%;height:auto;stroke:none;fill:var(--muted)" fill="var(--muted)"><defs><clipPath id="${id}"><rect x="${L}" y="${T - 4}" width="${W - L - R + 4}" height="${H - T - B + 4}"/></clipPath></defs><path d="M${L} ${T}V${H - B}H${W - R}" fill="none" stroke="var(--muted)"/>${g}<g clip-path="url(#${id})">${m}</g><text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" fill="var(--fg)">${h(o.x || o.xlabel)}</text><text transform="translate(13 ${(H - B + T) / 2}) rotate(-90)" text-anchor="middle" fill="var(--fg)">${h(o.y || o.ylabel)}</text></svg>`;
  }
  // --- what a calculation shows: a matplotlib figure, a table, a formula, or a simple chart drawn by drawPlot ---
  // Figures come as SVG in the light colours of lib/py/matplotlibrc. As an image they can run nothing and load nothing. In dark mode the colours are swapped.
  const DARK = { '#17201d': '#e7ecea', '#5c6965': '#98a5a0', '#d9e0dd': '#2c3532', '#fefefe': '#1a201e', '#00785a': '#2aab84', '#b8421a': '#ec6c3c', '#257de0': '#338ced', '#f2a600': '#d28e05', '#6a4ce2': '#9887ef', '#ee7fac': '#e24d8b' }, dark = matchMedia('(prefers-color-scheme: dark)');
  const svgUrl = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  function look(spec) {
    if (spec.png) return 'data:image/png;base64,' + spec.png;
    if (spec.plain || !dark.matches) return svgUrl(spec.svg);
    let s = spec.svg.replace(/#[0-9a-f]{6}\b/g, c => DARK[c] || (c === '#000000' && !spec.map ? '#e7ecea' : c)); if (!spec.map) s = s.replace('<svg ', '<svg fill="#e7ecea" '); return svgUrl(s);
  }
  const drawn = new Set(); dark.addEventListener('change', () => { for (const r of drawn) { const i = r.deref(); if (i?.isConnected) i.src = look(i.spec); else drawn.delete(r); } });
  const save = (name, url) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); };
  const row = (box, ...b) => { const r = document.createElement('div'); r.className = 'chart-acts'; r.append(...b.filter(Boolean)); box.append(r); return box; };
  const toCsv = data => data.map(s => { const c = ['x', 'y', ...(s.xerr ? ['xerr'] : []), ...(s.yerr ? ['yerr'] : [])]; return `# ${s.name || 'series'}\n${c.join(',')}\n${s.x.map((_, i) => c.map(k => s[k][i] ?? '').join(',')).join('\n')}`; }).join('\n\n');
  function figure(spec) {
    const box = document.createElement('figure'), i = document.createElement('img'), b = document.createElement('button'); box.className = 'chart fig' + (spec.plain ? ' plain' : ''); i.spec = spec; i.alt = spec.alt || 'Figure'; i.src = look(spec); if (spec.width) i.style.width = spec.width + 'px'; drawn.add(new WeakRef(i));
    b.type = 'button'; b.className = 'enlarge'; b.title = 'Enlarge'; b.setAttribute('aria-label', 'Enlarge: ' + i.alt); b.append(i); b.onclick = () => api.enlarge?.(i.src, i.alt, spec); box.append(b);
    const name = (i.alt.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 50) || 'figure').toLowerCase();
    return row(box, spec.data?.length && button('Copy data', b => copy(b, toCsv(spec.data)), 'copy'), button(spec.svg ? 'Save as SVG' : 'Save as PNG', () => save(name + (spec.svg ? '.svg' : '.png'), spec.svg ? svgUrl(spec.svg) : look(spec)), 'save'));
  }
  function table(spec) {
    const t = spec.table, box = document.createElement('figure'), cell = (n, v, i) => `<${n}${t.right?.[i] ? ' class="r"' : ''}>${String(v).split(/\$([^$]+)\$/).map((s, k) => (k % 2 ? tex(s, false) : esc(s))).join('')}</${n}>`; box.className = 'chart tab';
    box.innerHTML = `<div class="md" tabindex="0"><table><thead><tr>${t.columns.map((c, i) => cell('th', c, i)).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((v, i) => cell('td', v, i)).join('')}</tr>`).join('')}</tbody></table></div>${t.total > t.rows.length ? `<p class="more">First ${t.rows.length} of ${t.total} rows</p>` : ''}`;
    return row(box, button('Copy as CSV', b => copy(b, spec.csv), 'copy'));
  }
  function formula(spec) { const box = document.createElement('figure'); box.className = 'chart formula'; box.innerHTML = `<div class="md">${tex(spec.tex, true)}</div>`; return row(box, button('Copy LaTeX', b => copy(b, spec.tex), 'copy')); }
  // A file made by a calculation. It exists only in the chat until the user downloads it.
  function made(spec) {
    const box = document.createElement('div'), n = spec.size < 1000 ? `${spec.size} bytes` : spec.size < 1e6 ? `${Math.round(spec.size / 1000)} kB` : `${(spec.size / 1e6).toFixed(1)} MB`; box.className = 'made'; box.innerHTML = `${icon('doc')}<span>${esc(spec.file)}</span><small>${n}</small>`;
    box.append(button('Download', () => { const u = URL.createObjectURL(new Blob([spec.text ?? Uint8Array.from(atob(spec.b64), c => c.charCodeAt(0))], { type: 'application/octet-stream' })); save(spec.file, u); setTimeout(() => URL.revokeObjectURL(u), 5000); }, 'save')); return box;
  }
  function chart(spec) {
    if (spec.file) return made(spec);
    if (spec.svg || spec.png) return figure(spec); if (spec.table) return table(spec); if (spec.tex != null) return formula(spec);
    const box = document.createElement('figure'); box.className = 'chart'; const at = document.createElement('div'); box.append(at);
    row(box, button('Copy data', b => copy(b, toCsv(spec.series)), 'copy')); let w = 0;
    new ResizeObserver(() => { if (at.clientWidth && Math.abs(at.clientWidth - w) > 8) { w = at.clientWidth; drawPlot(at, spec.series, spec); } }).observe(box); return box;
  }

  // --- snippets ---
  // Everything between the two backtick markers below is plain code that runs inside the sandboxed frame, before the snippet.
  function runtime(draw, { units, constants }) {
    const post = m => parent.postMessage(m, '*'), root = document.documentElement; let last = 0;
    const size = () => { const b = document.body; if (!b) return; const h = Math.ceil(Math.max(b.getBoundingClientRect().bottom + 12, b.scrollHeight > innerHeight + 1 ? b.scrollHeight : 0)); if (Math.abs(h - last) > 2) post({ frame: 'size', h: (last = h) }); };
    addEventListener('DOMContentLoaded', () => { new ResizeObserver(size).observe(document.body); size(); });
    addEventListener('error', e => post({ frame: 'error', text: e.message + (e.lineno ? '' : '') })); addEventListener('unhandledrejection', e => post({ frame: 'error', text: String(e.reason) }));
    addEventListener('click', e => { const a = e.target.closest?.('a'); if (a) e.preventDefault(); }); addEventListener('submit', e => e.preventDefault());
    addEventListener('message', e => { if (e.source === parent && e.data?.vars) for (const k in e.data.vars) root.style.setProperty(k, e.data.vars[k]); });
    window.plot = (el, series, o = {}) => { el = typeof el === 'string' ? document.querySelector(el) || document.getElementById(el) : el; if (!el) post({ frame: 'error', text: 'plot() did not find the element to draw in' }); else draw(el, Array.isArray(series) ? series.map(s => { const k = s && !s.y && Object.keys(s).find(k => /^y\d*$/.test(k) && Array.isArray(s[k])); return k ? { ...s, y: s[k] } : s; }) : series, o, post); }; // "y2" is taken for y
    // Drawing on a canvas knows no CSS variables: put in the colour.
    const css = v => (typeof v === 'string' && v.includes('var(') ? v.replace(/var\(\s*(--[\w-]+)[^)]*\)/g, (m, n) => getComputedStyle(root).getPropertyValue(n).trim() || m) : v), ink = CanvasRenderingContext2D.prototype, stop = CanvasGradient.prototype.addColorStop;
    for (const k of ['fillStyle', 'strokeStyle', 'shadowColor']) { const p = Object.getOwnPropertyDescriptor(ink, k); Object.defineProperty(ink, k, { ...p, set(v) { p.set.call(this, css(v)); } }); } CanvasGradient.prototype.addColorStop = function (at, c) { stop.call(this, at, css(c)); };
    // animate(seconds, draw) calls draw(t, dt) with t from 0 to 1, over and over, and dt the seconds since the last picture, and adds the Pause button. Moving a control redraws a paused picture.
    window.animate = (seconds, step) => {
      const b = document.createElement('button'), show = dt => step(Math.min(t, 0.999999), dt); let t = 0, before = 0, on = true; b.type = 'button'; b.textContent = 'Pause'; b.style.display = 'block'; const s = document.currentScript; s ? s.before(b) : document.body.append(b);
      const tick = now => { if (!on) return; const dt = before ? Math.min(now - before, 50) / 1000 : 0; t = (t + dt / (seconds > 0 ? seconds : 10)) % 1; before = now; show(dt); requestAnimationFrame(tick); }, set = v => { if (v === on) return; on = v; b.textContent = on ? 'Pause' : 'Play'; before = 0; if (on) requestAnimationFrame(tick); };
      b.onclick = () => set(!on); addEventListener('input', () => on || show(0)); requestAnimationFrame(tick); return { pause: () => set(false), play: () => set(true) };
    };
    const dims = t => { let v = 1, d = [0, 0, 0, 0, 0, 0], sign = 1; for (const k of String(t).replace(/[µμ]/g, 'u').replace(/°/g, 'deg').replace(/²/g, '^2').replace(/³/g, '^3').match(/\/|[A-Za-z%]+(?:\^?-?\d+)?|1/g) || []) { if (k === '/') { sign = -1; continue; } const m = k.match(/^([A-Za-z%]+|1)(?:\^?(-?\d+))?$/), u = units[m[1]]; if (!u) throw Error('unknown unit ' + m[1]); const p = +(m[2] || 1) * sign; v *= u[0] ** p; d = d.map((x, i) => x + (u[i + 1] || 0) * p); sign = 1; } return [v, d.join()]; };
    const ZERO = { degC: [1, 273.15], degF: [5 / 9, 459.67 * 5 / 9] }, scale = u => ZERO[String(u).replace('°', 'deg').trim()];
    window.convert = (x, from, to) => { const f = scale(from), g = scale(to); if (f || g) { const [k, z] = f || [dims(from)[0], 0], [m, y] = g || [dims(to)[0], 0]; if ((!f && dims(from)[1] !== dims('K')[1]) || (!g && dims(to)[1] !== dims('K')[1])) throw Error(`${from} and ${to} are different kinds of quantity`); return +((x * k + z - y) / m).toPrecision(13); } const [a, da] = dims(from), [b, db] = dims(to); if (da !== db) throw Error(`${from} and ${to} are different kinds of quantity`); return +((x * a) / b).toPrecision(13); };
    const names = 'phys.' + Object.keys(constants).join(', phys.') + ', convert(value, from, to), kT(T, to), gamow(reaction, T), sommerfeld(reaction, E_keV)';
    const q = T => { const m = String(T).trim().match(/^([\d.eE+-]+)\s*(\D.*)?$/); if (!m) throw Error('Write a temperature like "16 MK"'); return m[1] * dims(m[2] || 'GK')[0]; };
    const kT = (T, to = 'keV') => +((q(T) * constants.kB) / dims(to)[0]).toPrecision(13), SYM = 'n H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U'.split(' '), LIGHT = { n: [0, 1.00866], p: [1, 1.00728], d: [1, 2.01355], t: [1, 3.0155], '3He': [2, 3.01493], a: [2, 4.00151], '4He': [2, 4.00151], '1H': [1, 1.00728], '2H': [1, 2.01355], '3H': [1, 3.0155] };
    const nuc = x => { x = x.trim().replace(/alpha|α/, 'a'); const m = x.match(/^(\d+)([A-Z][a-z]?)$/); if (LIGHT[x]) return LIGHT[x]; if (!m || !SYM.includes(m[2])) throw Error(`unknown nucleus ${x}; write 14N, p, a, 3He`); return [SYM.indexOf(m[2]), +m[1]]; };
    const pair = a => { if (typeof a[0] !== 'string') return a; const m = a[0].match(/^\s*([^(+\s]+)\s*(?:\(\s*([^,)]+)|\+\s*(\S+))/); if (!m) throw Error("write the reaction as '14N(p,g)15O'"); return [...nuc(m[1]), ...nuc(m[2] || m[3]), a[1]]; };
    const two = (Z1, A1, Z2, A2, E) => 2 * Math.PI * Z1 * Z2 * constants.alpha * Math.sqrt((((A1 * A2) / (A1 + A2)) * constants.u_MeV * 1e3) / (2 * E));
    const sommerfeld = (...a) => two(...pair(a)), gamow = (...a) => { const [Z1, A1, Z2, A2, T] = pair(a), k = kT(T), b = two(Z1, A1, Z2, A2, 1), E = Math.pow((b * k) / 2, 2 / 3); return [E, 4 * Math.sqrt((E * k) / 3)]; };
    Object.assign(window, { kT, gamow, sommerfeld }); Object.defineProperty(window, '__app', { value: { plot: window.plot, convert: window.convert, kT, gamow, sommerfeld } }); window.phys = new Proxy({ ...constants, k: constants.kB, NA: constants.NA, convert, kT, gamow, sommerfeld }, { get(o, k) { if (typeof k === 'string' && !(k in o)) throw Error(`phys.${k} does not exist. Available: ${names}`); return o[k]; } });
  }
  // Models write "const kT = kT('16 MK')". JavaScript then takes the new, still empty kT for the function and stops. Where a snippet gives a value
  // the name of a built-in function, calls of that name go to the built-in. Text in quotes and comments is left alone; a function of its own is too.
  // JavaScript also refuses -(x - m) ** 2, which models write as they would in Python: it becomes -((x - m) ** 2).
  const mend = code => { const TEXT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, bare = code.replace(TEXT, "''"); for (const n of ['plot', 'scene', 'board', 'diagram', 'convert', 'kT', 'gamow', 'sommerfeld']) { const own = `(?<![.\\w$])${n}`, set = new RegExp(`${own}\\s*=(?![=>])(?!\\s*(?:async\\s*)?(?:function\\b|\\([^()]*\\)\\s*=>|[\\w$]+\\s*=>))`); if (!set.test(bare) || new RegExp(`function\\s+${n}\\b`).test(bare)) continue; const call = new RegExp(`${own}(?=\\()`, 'g'), fix = s => s.replace(call, `__app.${n}`); let out = '', at = 0; for (const m of code.matchAll(TEXT)) { out += fix(code.slice(at, m.index)) + (m[0][0] === '`' ? m[0].replace(/\$\{[^}]*\}/g, fix) : m[0]); at = m.index + m[0].length; } code = out + fix(code.slice(at)); } const ARG = String.raw`(?:[\w$.]*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[\w$.]+)`, power = new RegExp(String.raw`(^|[(,=?:*/+%<>&|\[{;]|\breturn)(\s*)-\s*(${ARG})\s*\*\*\s*(${ARG})`, 'g'), up = s => s.replace(power, '$1$2-($3 ** $4)'); let out = '', at = 0; for (const m of code.matchAll(TEXT)) { out += up(code.slice(at, m.index)) + m[0]; at = m.index + m[0].length; } return out + up(code.slice(at)); };
  const vars = () => { const s = getComputedStyle(document.body), probe = document.createElement('i'); document.body.append(probe); const o = {}; for (const [k, v] of Object.entries({ '--fg': '--fg', '--muted': '--muted', '--line': '--line', '--accent': '--accent', '--accent2': '--accent2', '--bg': '--card', '--hover': '--hover' })) { probe.style.color = `var(${v})`; o[k] = getComputedStyle(probe).color; } probe.remove(); o['color-scheme'] = matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'; return o; };
  const LOG = `(()=>{const b=document.createElement('pre');document.body.append(b);const w=(...a)=>{b.textContent+=a.map(x=>typeof x==='string'?x:JSON.stringify(x,null,1)).join(' ')+'\\n'};console.log=console.info=console.warn=console.error=w;addEventListener('error',e=>w(e.message))})();`;
  function page(code, lang) {
    code = lang === 'js' ? mend(code) : code.replace(/(<script[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, a, b, c) => a + mend(b) + c);
    const v = vars(), css = `:root{${Object.entries(v).map(([k, x]) => `${k}:${x}`).join(';')}}*{box-sizing:border-box}body{margin:0;padding:12px 14px;font:14px/1.5 -apple-system,system-ui,sans-serif;color:var(--fg);background:transparent}canvas,svg{max-width:100%}button,select,input:not([type=range]):not([type=checkbox]):not([type=radio]){font:inherit;color:var(--fg);background:var(--hover);border:1px solid var(--line);border-radius:7px;padding:4px 10px}input[type=range]{accent-color:var(--accent);vertical-align:middle}label{display:inline-block;margin-right:12px}pre{font:13px/1.5 ui-monospace,Menlo,monospace;margin:0;white-space:pre-wrap}.plot-key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;margin-bottom:4px}.plot-title{font-weight:600;margin-bottom:4px}.plot-key i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}`;
    const S = 'script', head = `<meta charset="utf-8"><style>${css}</style><${S}>(${runtime})(${drawPlot},${JSON.stringify(PHYS)});(${drawing})(m=>parent.postMessage(m,'*'));Object.assign(__app,{scene,board,diagram})</${S}>`;
    if (lang === 'js') return `<!doctype html>${head}<body><${S}>${LOG}</${S}><${S}>${code.replace(/<\/script/gi, '<\\/script')}\n</${S}></body>`;
    return /<html|<body|<head/i.test(code) ? '<!doctype html>' + head + code.replace(/<!doctype[^>]*>/i, '') : `<!doctype html>${head}<body>${code}</body>`;
  }
  const frames = new Map();
  addEventListener('message', e => {
    const f = [...frames].find(([w]) => w.contentWindow === e.source)?.[1]; if (!f || !e.data?.frame) return;
    if (e.data.frame === 'ready') f.load(); if (e.data.frame === 'size') f.size(+e.data.h || 0); if (e.data.frame === 'ok') f.ok(); if (e.data.frame === 'error') f.error(String(e.data.text).slice(0, 300));
  });
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { for (const [w] of frames) w.contentWindow?.postMessage({ vars: vars() }, '*'); });
  const kindOf = (lang, code) => (/^(html|svg)$/.test(lang) || (lang === 'xml' && /^\s*<svg/.test(code)) ? 'html' : /^(js|javascript)$/.test(lang) ? 'js' : null);

  function codeBlock(token, done) {
    const lang = (token.lang || '').trim().split(/\s/)[0].toLowerCase(), code = token.text, kind = kindOf(lang, code), box = document.createElement('div'); box.className = 'code';
    const head = document.createElement('div'); head.className = 'head'; const label = document.createElement('span'); label.textContent = lang || 'text'; head.append(label);
    const pre = document.createElement('pre'), c = document.createElement('code'); c.innerHTML = paint(code, lang); pre.append(c); box.append(head, pre);
    if (!done) { if (kind === 'html') label.textContent = `Writing a snippet, ${code.split('\n').length} lines`; return box; }
    const cp = button('Copy', b => copy(b, code), 'copy');
    if (!kind) { head.append(cp); return box; }
    let frame = null; const err = document.createElement('p'); err.className = 'warn'; err.style.margin = '0 14px 10px';
    const run = () => {
      if (frame) { frames.delete(frame); frame.remove(); } err.remove(); box.classList.add('live'); pre.hidden = true; tog.hidden = big.hidden = false; tog.textContent = 'Show code';
      frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.title = 'Snippet'; frame.src = '/frame.html';
      const me = frame; let loaded = false; frames.set(me, { load: () => { if (!loaded) { loaded = true; me.contentWindow.postMessage({ doc: page(code, kind) }, '*'); } }, size: h => (me.style.height = Math.min(1600, Math.max(40, h)) + 'px'), ok: () => err.remove(), error: t => { err.textContent = 'Error: ' + t + '. '; if (api.onFix) { const b = button('Fix it', () => api.onFix(t)); b.classList.remove('ghost'); err.append(b); } box.append(err); } });
      head.after(frame); go.innerHTML = icon('redo') + 'Restart'; label.textContent = kind === 'js' ? 'Output' : 'Live snippet';
    };
    const go = button('Run', run), tog = button('Show code', () => { pre.hidden = !pre.hidden; tog.textContent = pre.hidden ? 'Show code' : 'Hide code'; }), big = button('Expand', () => { const on = box.classList.toggle('big'); big.textContent = on ? 'Close' : 'Expand'; frame?.contentWindow.postMessage({ big: on }, '*'); });
    tog.hidden = big.hidden = true; head.append(go, tog, big, cp);
    box.start = kind === 'html' ? run : null;
    return box;
  }
  addEventListener('keydown', e => { if (e.key === 'Escape') { const b = document.querySelector('.code.big'); if (b) { [...b.querySelectorAll('button')].find(x => x.textContent === 'Close')?.click(); e.stopImmediatePropagation(); } } }, true);

  // Renders into el, touching only the blocks that changed, so finished blocks (and running snippets) stay put while text streams in.
  function render(el, text, done) {
    el.classList.add('md'); const old = (el._raw ||= []); let tokens; try { tokens = marked.lexer(text).filter(t => t.type !== 'space' && t.type !== 'def'); } catch { el.textContent = text; return; }
    tokens.forEach((t, i) => {
      const last = i === tokens.length - 1, closed = t.type !== 'code' || !/^ {0,3}(```|~~~)/.test(t.raw) || /\n {0,3}(```|~~~)\s*$/.test(t.raw), fin = done || (!last && closed) || (t.type === 'code' && closed), key = (fin ? 'F' : 'P') + t.raw;
      if (old[i] === key || (fin && t.type !== 'code' && old[i]?.slice(1) === t.raw)) return;
      let n; if (t.type === 'code') n = codeBlock(t, fin); else { n = document.createElement('div'); const l = [t]; l.links = tokens.links || {}; n.innerHTML = clean(marked.parser(l)); for (const tb of n.querySelectorAll('table')) { const w = document.createElement('div'); w.className = 'scrollx'; tb.replaceWith(w); w.append(tb); } }
      const was = !fin && el.children[i]?.querySelector(':scope>pre'), up = was && was.scrollHeight - was.scrollTop - was.clientHeight > 24 ? was.scrollTop : null; // the user may be reading further up in the code
      if (el.children[i]) el.children[i].replaceWith(n); else el.append(n); old[i] = key; n.start?.(); if (!fin) { const pr = n.querySelector(':scope>pre'); if (pr) pr.scrollTop = up ?? pr.scrollHeight; }
    });
    while (el.children.length > tokens.length) el.lastChild.remove(); old.length = tokens.length;
    for (const [w] of frames) if (!w.isConnected) frames.delete(w);
  }
  const api = { chart, render, esc, icon, copy, onFix: null, enlarge: null };
  return api;
})();
