// Opens pi, the coding agent, in a Terminal window on one of the local models.
import { execFile } from 'node:child_process'; import { statSync, writeFileSync } from 'node:fs'; import { homedir } from 'node:os'; import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { settings, DATA } from './store.mjs';
import * as engine from './engine.mjs'; import { config } from './profiles.mjs';
const sh = promisify(execFile), SCRIPT = DATA + '/open-pi.command';
export const CTX = config.agentContext; // the context size pi is set up for in ~/.pi/agent/models.json
export const command = model => `pi --model ${engine.MODELS[model].pi}`;
export const folder = () => settings.get('piFolder', '~');
const bad = m => Object.assign(Error(m), { status: 400 }), quote = t => `'${t.replaceAll("'", `'\\''`)}'`;

let turn = 0;
export const cancel = () => { turn++; }; // a later start or stop of the engine calls off a pi window that is still waiting
export function open(model, where) {
  if (!engine.MODELS[model]?.pi) throw bad('This model has no pi name in its profile.');
  const typed = String(where || '~').trim() || '~', dir = typed.replace(/^~(?=\/|$)/, homedir());
  let ok = false; try { ok = isAbsolute(dir) && statSync(dir).isDirectory(); } catch {}
  if (!ok || /[\x00-\x1f]/.test(dir)) throw bad('That folder does not exist. Use a full path, or one that starts with ~/');
  settings.set('piFolder', typed);
  const mine = ++turn, s = engine.state(), ready = s.status === 'ready' && s.model === model && s.ctx >= CTX;
  return (ready ? Promise.resolve() : engine.start(model, CTX, false)).then(async () => {
    if (mine !== turn) return;
    writeFileSync(SCRIPT, `#!/bin/zsh -l\n# Written by the chat app each time pi is opened.\ncd ${quote(dir)} || exit 1\nexport PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"\nexec ${command(model)}\n`, { mode: 0o700 });
    await sh('open', ['-a', 'Terminal', SCRIPT]);
  });
}
