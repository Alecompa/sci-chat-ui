// Conversations, documents and settings in one SQLite file (app/data/chat.db).
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export const DATA = process.env.CHAT_DATA || fileURLToPath(new URL('../data', import.meta.url));
mkdirSync(DATA + '/files', { recursive: true, mode: 0o700 });
const db = new DatabaseSync(DATA + '/chat.db');
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, title TEXT, created INT, updated INT, pinned INT DEFAULT 0, summary TEXT, summary_seq INT DEFAULT 0, used INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT REFERENCES chats(id) ON DELETE CASCADE, role TEXT, content TEXT, sent TEXT, reasoning TEXT, tool_calls TEXT, tool_call_id TEXT, meta TEXT, created INT);
CREATE INDEX IF NOT EXISTS m_chat ON messages(chat, seq);
CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY, name TEXT, file TEXT, hash TEXT, unit TEXT, pages TEXT, npages INT, tokens INT, created INT);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(doc UNINDEXED, page UNINDEXED, text, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT, instructions TEXT, folder TEXT, docs TEXT, created INT);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, prompt TEXT, model TEXT, effort TEXT, web INT, docs TEXT, project TEXT, status TEXT, chat TEXT, error TEXT, created INT, finished INT);`);
// Columns added after the first version. A copy of the old file is kept once, before the first change.
const has = t => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name));
const add = [['chats', 'project', 'TEXT'], ['chats', 'folder', 'TEXT'], ['chats', 'custom', 'TEXT'], ['projects', 'custom', 'TEXT'], ['docs', 'folder', 'TEXT'], ['docs', 'path', 'TEXT'], ['docs', 'mtime', 'INT DEFAULT 0'], ['docs', 'tables', 'TEXT'], ['docs', 'image', 'TEXT']].filter(([t, c]) => !has(t).has(c));
if (add.length) { const old = DATA + '/chat-before-update.db'; if (!existsSync(old)) db.exec(`VACUUM INTO '${old.replaceAll("'", "''")}'`); for (const [t, c, k] of add) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${k}`); }
db.exec('CREATE INDEX IF NOT EXISTS d_folder ON docs(folder)');
const q = {}; const p = s => (q[s] ??= db.prepare(s));
const J = s => (s ? JSON.parse(s) : null);

export const chats = {
  list: (find = '') => {
    if (!find.trim()) return p('SELECT id,title,created,updated,pinned,project FROM chats ORDER BY updated DESC LIMIT 500').all();
    const like = '%' + find.trim().replace(/[\\%_]/g, '\\$&') + '%';
    return p(`SELECT id,title,created,updated,pinned,project FROM chats WHERE title LIKE ?1 ESCAPE '\\' OR id IN (SELECT chat FROM messages WHERE role!='tool' AND content LIKE ?1 ESCAPE '\\') ORDER BY updated DESC LIMIT 200`).all(like);
  },
  get: id => { const r = p('SELECT * FROM chats WHERE id=?').get(id); return r && { ...r, custom: J(r.custom) }; },
  create: (title, { project = null, folder = null, custom = null } = {}) => { const id = randomUUID(), t = Date.now(); p('INSERT INTO chats(id,title,created,updated,project,folder,custom) VALUES(?,?,?,?,?,?,?)').run(id, title, t, t, project, folder, custom && JSON.stringify(custom)); return id; },
  set: (id, o) => { for (const k of ['title', 'updated', 'pinned', 'summary', 'summary_seq', 'used', 'project', 'folder', 'custom']) if (k in o) p(`UPDATE chats SET ${k}=? WHERE id=?`).run(k === 'custom' && o[k] ? JSON.stringify(o[k]) : o[k], id); },
  remove: id => p('DELETE FROM chats WHERE id=?').run(id),
};
const msg = r => ({ ...r, tool_calls: J(r.tool_calls), meta: J(r.meta) || {} });
export const messages = {
  list: chat => p('SELECT * FROM messages WHERE chat=? ORDER BY seq').all(chat).map(msg),
  add: (chat, m) => {
    const r = p('INSERT INTO messages(chat,role,content,sent,reasoning,tool_calls,tool_call_id,meta,created) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(chat, m.role, m.content ?? '', m.sent ?? null, m.reasoning || null, m.tool_calls?.length ? JSON.stringify(m.tool_calls) : null, m.tool_call_id ?? null, JSON.stringify(m.meta || {}), Date.now());
    chats.set(chat, { updated: Date.now() });
    return msg(p('SELECT * FROM messages WHERE seq=?').get(r.lastInsertRowid));
  },
  meta: (seq, o) => { const m = p('SELECT meta FROM messages WHERE seq=?').get(seq); if (m) p('UPDATE messages SET meta=? WHERE seq=?').run(JSON.stringify({ ...J(m.meta), ...o }), seq); },
  cutFrom: (chat, seq) => {
    p('DELETE FROM messages WHERE chat=? AND seq>=?').run(chat, seq);
    if ((chats.get(chat)?.summary_seq || 0) >= seq) chats.set(chat, { summary: null, summary_seq: 0 });
  },
};
const doc = r => r && ({ ...r, pages: J(r.pages), tables: J(r.tables), image: J(r.image) });
export const docs = {
  get: id => doc(p('SELECT * FROM docs WHERE id=?').get(id)),
  byHash: h => doc(p('SELECT * FROM docs WHERE hash=? AND folder IS NULL').get(h)),
  recent: () => p('SELECT id,name,unit,npages,tokens,created,image FROM docs WHERE folder IS NULL ORDER BY created DESC LIMIT 60').all().map(d => ({ ...d, image: J(d.image) })),
  add: (d, parts) => {
    db.exec('BEGIN');
    try {
      p('INSERT INTO docs(id,name,file,hash,unit,pages,npages,tokens,created,folder,path,mtime,tables,image) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(d.id, d.name, d.file, d.hash, d.unit, JSON.stringify(d.pages), d.pages.length, d.tokens, Date.now(), d.folder ?? null, d.path ?? null, d.mtime ?? 0, d.tables ? JSON.stringify(d.tables) : null, d.image ? JSON.stringify(d.image) : null);
      for (const c of parts) p('INSERT INTO chunks(doc,page,text) VALUES(?,?,?)').run(d.id, c.page, c.text);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
  setImage: (id, image) => p('UPDATE docs SET image=? WHERE id=?').run(JSON.stringify(image), id),
  withoutImage: () => p("SELECT id,file FROM docs WHERE folder IS NULL AND image IS NULL AND file IS NOT NULL").all(),
  touch: id => p('UPDATE docs SET created=? WHERE id=?').run(Date.now(), id),
  remove: id => { p('DELETE FROM chunks WHERE doc=?').run(id); p('DELETE FROM docs WHERE id=?').run(id); },
  inFolder: f => p('SELECT id,name,path,mtime,npages,unit,tokens,tables FROM docs WHERE folder=? ORDER BY name').all(f).map(d => ({ ...d, tables: J(d.tables) })),
  named: (f, name) => doc(p('SELECT * FROM docs WHERE folder=?1 AND (lower(name)=lower(?2) OR instr(lower(name),lower(?2))>0) ORDER BY lower(name)=lower(?2) DESC, length(name) LIMIT 1').get(f, name)),
  folders: () => p('SELECT folder FROM docs WHERE folder IS NOT NULL GROUP BY folder').all().map(r => r.folder),
  search: (ids, text, limit = 6, folder = null) => {
    const words = [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(w => !STOP.has(w)))].slice(0, 24);
    if (!words.length || !(ids.length || folder)) return [];
    return db.prepare(`SELECT doc,page,text,bm25(chunks) s FROM chunks WHERE chunks MATCH ? AND (doc IN (${ids.map(() => '?').join(',')})${folder ? ' OR doc IN (SELECT id FROM docs WHERE folder=?)' : ''}) ORDER BY s LIMIT ?`)
      .all(words.map(w => `"${w}"`).join(' OR '), ...ids, ...(folder ? [folder] : []), limit);
  },
};
const STOP = new Set('the a an of in on at to for and or is are was were be been it its this that these those with by from as what which who how why when where does do did can could would should about me my i you your please tell explain summarise summarize document paper file il lo la gli le un una di del della dei delle che chi cosa come quale per con su nel nella sono e ed o si mi questo questa'.split(' '));
export const settings = {
  get: (k, d = null) => { const r = p('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : d; },
  set: (k, v) => p('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)),
};

const proj = r => r && ({ ...r, docs: J(r.docs) || [], custom: J(r.custom) });
export const projects = {
  list: () => p('SELECT * FROM projects ORDER BY name COLLATE NOCASE').all().map(proj),
  get: id => proj(p('SELECT * FROM projects WHERE id=?').get(id)),
  save: ({ id, name, instructions = '', folder = null, docs: d = [], custom = null }) => { id ||= randomUUID().slice(0, 8); p('INSERT INTO projects(id,name,instructions,folder,docs,created,custom) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,instructions=excluded.instructions,folder=excluded.folder,docs=excluded.docs,custom=excluded.custom').run(id, name, instructions, folder, JSON.stringify(d), Date.now(), custom && JSON.stringify(custom)); return projects.get(id); },
  remove: id => { p('UPDATE chats SET project=NULL WHERE project=?').run(id); p('DELETE FROM projects WHERE id=?').run(id); },
};
const job = r => r && ({ ...r, docs: J(r.docs) || [], web: !!r.web });
export const jobs = {
  list: () => p('SELECT * FROM jobs ORDER BY id').all().map(job),
  get: id => job(p('SELECT * FROM jobs WHERE id=?').get(id)),
  next: () => job(p("SELECT * FROM jobs WHERE status='waiting' ORDER BY id LIMIT 1").get()),
  add: j => p('INSERT INTO jobs(title,prompt,model,effort,web,docs,project,status,created) VALUES(?,?,?,?,?,?,?,?,?)').run(j.title, j.prompt, j.model, j.effort, +!!j.web, JSON.stringify(j.docs || []), j.project ?? null, 'waiting', Date.now()),
  set: (id, o) => { for (const k of ['status', 'chat', 'error', 'finished']) if (k in o) p(`UPDATE jobs SET ${k}=? WHERE id=?`).run(o[k], id); },
  clear: () => p("DELETE FROM jobs WHERE status IN ('done','failed')").run(),
  remove: id => p('DELETE FROM jobs WHERE id=?').run(id),
};
