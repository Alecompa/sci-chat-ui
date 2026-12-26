// Stands in for llama-server so that the app's own logic can be tested in seconds, without loading a model. Used by tests/app.mjs.
import http from 'node:http'; import { writeFileSync, existsSync } from 'node:fs';
const a = process.argv, opt = k => (a.includes(k) ? a[a.indexOf(k) + 1] : ''), model = process.env.FAKE_MODEL, dir = opt('--slot-save-path'), born = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms));
export const answer = msgs => {
  const raw = msgs.findLast(m => m.role === 'user').content, u = Array.isArray(raw) ? `{${raw.filter(p => p.type === 'image_url' && p.image_url.url.startsWith('data:image/jpeg;base64,')).length} seen} ` + raw.at(-1).text : raw, sys = msgs[0].content, last = msgs.at(-1);
  if (sys.startsWith('You check another')) return { text: '**Small problems**\n- The unit should be MeV.' };
  if (last.role === 'tool') return { text: 'Done: ' + last.content.slice(0, 200) };
  if (/^LONG/.test(u) || /LONG/.test(u)) return { text: 'word '.repeat(60), slow: 60 };
  if (/SHOW/.test(u)) return { tool: ['run_python', { code: "import sympy as sp\nx=sp.symbols('x')\nshow(pd.DataFrame({'run':[1,2],'E (keV)':[278.0,448.5]}))\nshow(sp.integrate(sp.exp(-x**2),(x,0,sp.oo)))\nimport lmfit, uncertainties, iminuit\nfig,ax=plt.subplots()\nm=ax.pcolormesh(np.eye(3)); fig.colorbar(m); plt.tight_layout()\nplt.savefig('x.png'); plt.close()" }] };
  if (/CHART/.test(u)) return { tool: ['run_python', { code: "x=np.linspace(0,10,50)\nplt.errorbar(x[::5],np.sin(x[::5]),yerr=.1,fmt='o',label='data')\nplt.plot(x,np.sin(x),label='fit')\nplt.xlabel('E (keV)')\nprint(convert('2 MeV','keV'))" }] };
  if (/DECAY/.test(u)) return { tool: ['decay', { activity_kBq: 40, half_life_years: 5, years: 10 }] };
  if (/FOLDER/.test(u)) return { tool: ['search_documents', { query: 'tantalum backing' }] };
  if (/Translate/.test(u)) return { text: 'Il fascio a 670 MeV per 3 ore, 7 volte.' };
  if (/UNITS/.test(u)) return { text: 'So $13.1 \\pm 0.6\\ \\text{meV} = 13\\,100 \\pm 600\\ \\text{eV}$, and 0.2 GK = 200 MK, 25 keV/mm, 2 h = 7200 s.' };
  if (/PIC/.test(u)) return { text: 'Got: ' + u };
  if (/LINKS/.test(u)) return { text: 'See [paper](https://arxiv.org/abs/2103.14079) and [fake](https://arxiv.org/abs/2999.99999).' };
  return { text: 'Echo: ' + u.slice(-300) };
};
http.createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c; const j = b ? JSON.parse(b) : {}, send = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)); };
  if (Date.now() - born < 500) { r.statusCode = 503; return send({}); }
  if (q.url === '/props') return send({ model_alias: model, modalities: { vision: process.env.VISION === '1' }, default_generation_settings: { n_ctx: +process.env.CTX } });
  if (q.url === '/tokenize') return send({ tokens: Array(Math.ceil(j.content.length / 4)).fill(1) });
  if (q.url === '/v1/models') return send({ data: [{ id: 'remote' }] });
  if (q.url === '/health') return send({ status: 'ok' });
  if (q.url === '/apply-template') return send({ prompt: `<${j.reasoning_effort}>` + j.messages.map(m => `<${m.role}>${m.content}`).join('') });
  if (q.url.startsWith('/slots/0')) { const f = dir + j.filename; if (q.url.includes('save')) { writeFileSync(f, 'x'.repeat(1000)); return send({ n_saved: 1 }); } if (existsSync(f)) return send({ n_restored: 5 }); r.statusCode = 400; return send({ error: { message: 'no file' } }); }
  r.setHeader('Content-Type', 'text/event-stream'); const ev = o => r.write(`data: ${JSON.stringify(o)}\n\n`);
  if (q.url === '/completion') { ev({ prompt_progress: { total: 500, cache: 0, processed: 250, time_ms: 100 } }); await sleep(100); ev({ tokens_evaluated: 500, stop: true }); return r.end('data: [DONE]\n\n'); }
  if (process.env.FAKE_PLAIN) { // a server that is not llama.cpp: standard fields only, no speeds
    const extra = Object.keys(j).filter(k => !['stream', 'stream_options', 'model', 'messages', 'tools', 'max_tokens', 'temperature', 'top_k'].includes(k));
    for (const w of ['Plain ', 'answer from ', j.model, extra.length ? ' with ' + extra : '']) { ev({ choices: [{ delta: { content: w } }] }); await sleep(30); }
    ev({ choices: [], usage: { prompt_tokens: 700, completion_tokens: 4, total_tokens: 704 } }); return r.end('data: [DONE]\n\n');
  }
  const x = answer(j.messages), t = (n, ms) => ({ predicted_n: n, predicted_ms: ms, prompt_n: 10, prompt_ms: 20, cache_n: Math.ceil(JSON.stringify([j.messages, j.tools]).length / 4) }); let gone = false; r.on('close', () => (gone = true));
  if (j.max_tokens === 1) { ev({ choices: [{ delta: { content: 'x' } }] }); return r.end(); }
  if (x.tool) ev({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c' + Date.now(), function: { name: x.tool[0], arguments: JSON.stringify(x.tool[1]) } }] }, finish_reason: 'tool_calls' }], timings: t(20, 200) });
  else { const w = x.text.split(/(?<= )/); for (let i = 0; i < w.length && !gone; i++) { ev({ choices: [{ delta: { content: w[i] } }], timings: t(i + 1, (i + 1) * 30) }); await sleep(x.slow || 5); } ev({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: t(w.length, w.length * 30) }); }
  r.end('data: [DONE]\n\n');
}).listen(+process.env.PORT, '127.0.0.1');
