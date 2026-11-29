// Safety around every batch, for every app:
//  - a pause switch that stops everything (`connect-ai-adobe-mcp stop`),
//  - read-only mode and apps switched off in the config,
//  - a check on free scripts for things that reach outside the app,
//  - an activity log of every batch,
//  - a backup of the saved file before the first change Claude makes to it.

import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve, sep } from 'node:path';
import { paths, cliCommand } from './config.js';
import { BridgeError } from './mcp.js';

// Commands outside the catalogs that still change files on disk.
const INTERNAL_WRITES = new Set(['script.run', 'script.run_asking', 'sequence.export']);

const inside = (file, dir) => typeof file === 'string' && resolve(file).startsWith(resolve(dir) + sep);

/** Does this command change the open document or write files? */
export function isWrite(adapter, cmd, args = {}) {
  if (INTERNAL_WRITES.has(cmd)) return true;
  const def = adapter.commands[cmd];
  if (!def) return false; // internal reads: frame.snapshot, render.templates
  if (def.writesFiles) {
    // The bridge's own snapshots go to its own folder; anything else is a write.
    return !inside(args && args.path, paths.snapshots);
  }
  return !def.read;
}

// ---------- pause ----------
const pauseFile = () => join(paths.home, 'paused');
export const isPaused = () => existsSync(pauseFile());
export function setPaused(on) {
  mkdirSync(paths.home, { recursive: true, mode: 0o700 });
  if (on) writeFileSync(pauseFile(), new Date().toISOString() + '\n');
  else if (existsSync(pauseFile())) unlinkSync(pauseFile());
}

// ---------- free scripts ----------
const SCRIPT_RULES = [
  { re: /\bsystem\.callSystem\s*\(/, why: 'runs a command on the computer (system.callSystem)' },
  { re: /\bapp\.system\s*\(/, why: 'runs a command on the computer (app.system)' },
  { re: /\.execute\s*\(\s*\)/, why: 'opens or runs a file (File.execute)' },
  { re: /\bapp\.(quit|exit)\s*\(/, why: 'closes the app' },
  { re: /\bnew\s+Socket\b|\bSocket\s*\(/, why: 'opens a network connection' },
  { re: /\b(File|Folder)\s*\([^;]*?\)\s*\.\s*(remove|rename|changePath)\s*\(/, why: 'deletes, renames or moves files on disk' },
  { re: /\bsystem\s*\[/, why: 'reaches the computer through system[...]' },
  { re: /\$\s*\.\s*evalFile\b|\$\s*\[/, why: 'loads outside code ($.evalFile)' },
  { re: /\[\s*["'](remove|rename|changePath|callSystem|execute)["']\s*\]/, why: 'calls a file or system action by name' },
  { re: /connect-ai-adobe-mcp|\.zshrc|\.bashrc|\.bash_profile|\.profile\b|LaunchAgents|LaunchDaemons|crontab|Startup\b/i, why: 'touches the bridge settings or files that start programs' },
];

/** Names of variables that hold a File or Folder, e.g. `var f = new File(p)` or `Folder.temp`. */
function fileVariables(code) {
  const names = new Set();
  const re = /\b(?:var|let|const)?\s*([A-Za-z_$][\w$]*)\s*=\s*(?:new\s+)?(?:File|Folder)\b/g;
  let m;
  while ((m = re.exec(code))) names.add(m[1]);
  return names;
}

export function checkScript(code, config) {
  if (config && config.scriptGuard === false) return null;
  for (const rule of SCRIPT_RULES) if (rule.re.test(code)) return rule.why;
  for (const name of fileVariables(code)) {
    if (new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\s*\\.\\s*(remove|rename|changePath)\\s*\\(`).test(code)) return 'deletes, renames or moves files on disk';
  }
  return null;
}

/** Throw if this batch is not allowed right now. */
export function enforce(adapter, batch, config = {}) {
  // Claude Desktop's extension settings can force read-only mode.
  if (process.env.CONNECT_AI_READ_ONLY === 'true') config = { ...config, mode: 'read-only' };
  if (isPaused()) {
    throw new BridgeError('paused', `The bridge is stopped by the user. They can press Resume in the app's Connect AI panel, or run ${cliCommand('resume')}.`);
  }
  const apps = config.apps || {};
  if (apps[adapter.id] === false) {
    throw new BridgeError('app_off', `${adapter.displayName} is switched off for the bridge in its settings ("apps": {"${adapter.id}": false}).`);
  }
  const writes = batch.commands.filter((c) => isWrite(adapter, c.cmd, c.args));
  if (config.mode === 'read-only' && writes.length) {
    throw new BridgeError('read_only', `The bridge is in read-only mode: it can read and look, but not change anything (${writes.map((c) => c.cmd).join(', ')}). The user can switch with ${cliCommand('mode full')}.`);
  }
  for (const c of batch.commands) {
    // After Effects keeps expressions in the project and runs them on every open and render.
    const code = (c.cmd === 'script.run' || c.cmd === 'script.run_asking') ? c.args && c.args.code : (c.cmd === 'prop.expression' ? c.args && c.args.expression : null);
    if (code == null) continue;
    const why = checkScript(String(code), config) || (c.cmd === 'prop.expression' && /\bsystem\b|\bFile\s*\(|\bFolder\s*\(|\$\./.test(String(code)) ? 'reaches outside After Effects from an expression' : null);
    if (why) throw new BridgeError('script_blocked', `This script was blocked because it ${why}. Do it with the bridge's own tools, or ask the user to allow it ("scriptGuard": false in the settings).`);
  }
  return writes.length > 0;
}

// ---------- activity log ----------
function logFile(date = new Date()) {
  return join(paths.home, 'logs', `activity-${date.toISOString().slice(0, 7)}.jsonl`);
}

function short(value, max = 300) {
  const s = JSON.stringify(value === undefined ? null : value);
  return s.length > max ? s.slice(0, max) + '…' : s;
}

export function logActivity(entry) {
  try {
    mkdirSync(join(paths.home, 'logs'), { recursive: true, mode: 0o700 });
    appendFileSync(logFile(), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch { /* logging must never break a batch */ }
}

export function describeCommands(commands) {
  return commands.map((c) => ({ cmd: c.cmd, args: short(c.args) }));
}

export function readActivity(n = 20) {
  const dir = join(paths.home, 'logs');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.startsWith('activity-')).sort();
  const lines = [];
  for (let i = files.length - 1; i >= 0 && lines.length < n; i--) {
    const all = readFileSync(join(dir, files[i]), 'utf8').trim().split('\n').filter(Boolean);
    lines.unshift(...all.slice(-(n - lines.length)));
  }
  return lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// ---------- backups ----------
const KEEP_BACKUPS = 20;

/** Copy the saved file aside; keeps the newest KEEP_BACKUPS per app. Returns the copy's path. */
export function backupFile(appId, file) {
  if (!file || !existsSync(file) || !statSync(file).isFile()) return null;
  const dir = join(paths.home, 'backups', appId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const ext = extname(file);
  const copy = join(dir, `${basename(file, ext)}-${stamp}${ext}`);
  copyFileSync(file, copy);
  const all = readdirSync(dir).map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const old of all.slice(KEEP_BACKUPS)) {
    try { unlinkSync(join(dir, old.f)); } catch { /* in use */ }
  }
  return copy;
}
