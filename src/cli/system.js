// Machine-level setup shared by the installer and the doctor:
// where panels live, the "unsigned panels" switch, and the Claude apps.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, delimiter, isAbsolute } from 'node:path';
import { MCP_NAME, ROOT } from '../core/config.js';

export const PANEL_ID = 'dev.ihsanalapsi.connectai';
export const CSXS_VERSIONS = [9, 10, 11, 12, 13];

export function cepExtensionsDir() {
  if (process.platform === 'win32') return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Adobe', 'CEP', 'extensions');
  return join(homedir(), 'Library', 'Application Support', 'Adobe', 'CEP', 'extensions');
}

export function panelDir() {
  return join(cepExtensionsDir(), PANEL_ID);
}

export function installedPanelVersion() {
  try {
    return JSON.parse(readFileSync(join(panelDir(), 'bridge.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

/** Adobe only loads unsigned panels when PlayerDebugMode is 1 for that CEP version. */
export function debugMode(version) {
  try {
    if (process.platform === 'darwin') {
      return execFileSync('defaults', ['read', `com.adobe.CSXS.${version}`, 'PlayerDebugMode'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === '1';
    }
    if (process.platform === 'win32') {
      const out = execFileSync('reg', ['query', `HKCU\\Software\\Adobe\\CSXS.${version}`, '/v', 'PlayerDebugMode'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return /PlayerDebugMode\s+REG_SZ\s+1/.test(out);
    }
  } catch { /* not set */ }
  return false;
}

export function setDebugMode(version) {
  if (process.platform === 'darwin') {
    execFileSync('defaults', ['write', `com.adobe.CSXS.${version}`, 'PlayerDebugMode', '1']);
  } else if (process.platform === 'win32') {
    execFileSync('reg', ['add', `HKCU\\Software\\Adobe\\CSXS.${version}`, '/v', 'PlayerDebugMode', '/t', 'REG_SZ', '/d', '1', '/f']);
  }
}

/** The node binary to register: the one on PATH (survives upgrades), else this one. */
export function nodeCommand() {
  const names = process.platform === 'win32' ? ['node.exe'] : ['node'];
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!isAbsolute(dir)) continue; // never pick up a program from the current folder
    for (const n of names) {
      const p = join(dir, n);
      if (existsSync(p) && !p.includes('/.bun/')) return p;
    }
  }
  return process.execPath;
}

export function serveCommand(root = ROOT) {
  return { command: nodeCommand(), args: [join(root, 'bin', 'cli.js'), 'serve'] };
}

// ---------- Claude Code ----------
export function claudeCli() {
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    for (const n of names) {
      const p = join(dir, n);
      if (existsSync(p)) return p;
    }
  }
  const local = join(homedir(), '.local', 'bin', 'claude');
  return existsSync(local) ? local : null;
}

/** Run the claude CLI. A Windows .cmd needs cmd.exe; every argument here is ours, quoted. */
function runClaude(cli, args) {
  if (process.platform === 'win32' && /\.cmd$/i.test(cli)) {
    const q = (a) => `"${String(a).replace(/"/g, '""')}"`;
    return execFileSync('cmd.exe', ['/d', '/s', '/c', `"${[cli, ...args].map(q).join(' ')}"`], { stdio: 'ignore', timeout: 20000, windowsVerbatimArguments: true });
  }
  return execFileSync(cli, args, { stdio: 'ignore', timeout: 20000 });
}

export function claudeCodeRegistered() {
  const cli = claudeCli();
  if (!cli) return null;
  try {
    runClaude(cli, ['mcp', 'get', MCP_NAME]);
    return true;
  } catch {
    return false;
  }
}

export function registerClaudeCode(root = ROOT) {
  const cli = claudeCli();
  if (!cli) return { done: false, reason: 'claude CLI not found' };
  const { command, args } = serveCommand(root);
  try { runClaude(cli, ['mcp', 'remove', MCP_NAME, '-s', 'user']); } catch { /* not there */ }
  runClaude(cli, ['mcp', 'add', '-s', 'user', MCP_NAME, '--', command, ...args]);
  return { done: true };
}

export function unregisterClaudeCode() {
  const cli = claudeCli();
  if (!cli) return false;
  try { runClaude(cli, ['mcp', 'remove', MCP_NAME, '-s', 'user']); return true; } catch { return false; }
}

// ---------- Claude Desktop ----------
// Claude Desktop can run several profiles side by side (one per account), each
// with its own folder: "Claude" for the main one, "Claude-<name>" for the others.
// Each has its own settings file, so each gets its own registration.

function desktopBase() {
  if (process.platform === 'win32') return process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  return join(homedir(), 'Library', 'Application Support');
}

function runningProfileDirs() {
  const dirs = new Set();
  try {
    if (process.platform === 'darwin') {
      for (const line of execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\n')) {
        if (!/\/Claude\.app\/Contents\/MacOS\/Claude(\s|$)/.test(line)) continue;
        const m = line.match(/--user-data-dir=(.+?)(?=\s--|$)/);
        dirs.add(m ? m[1].trim() : join(desktopBase(), 'Claude'));
      }
    } else if (process.platform === 'win32') {
      // Windows does not show the profile of each process; assume all are open.
      if (execFileSync('tasklist', ['/FI', 'IMAGENAME eq Claude.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).includes('Claude.exe')) dirs.add('*');
    }
  } catch { /* unknown */ }
  return dirs;
}

/** Every Claude Desktop profile on this computer. */
export function desktopProfiles() {
  const base = desktopBase();
  if (!existsSync(base)) return [];
  const running = runningProfileDirs();
  const out = [];
  for (const name of readdirSync(base)) {
    if (name !== 'Claude' && !name.startsWith('Claude-')) continue;
    const dir = join(base, name);
    // A real profile has Claude Desktop's own settings next to the MCP settings.
    if (!existsSync(join(dir, 'config.json')) && !existsSync(join(dir, 'claude_desktop_config.json'))) continue;
    out.push({
      name: name === 'Claude' ? 'main' : name.slice('Claude-'.length),
      dir,
      file: join(dir, 'claude_desktop_config.json'),
      running: running.has('*') || running.has(dir),
    });
  }
  return out;
}

// These files can hold other tools' keys: keep them private, and keep a dated copy before each change.
function writePrivate(file, data) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* windows */ }
}
function backupSettings(file) {
  if (!existsSync(file)) return;
  const copy = `${file}.${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.bak`;
  copyFileSync(file, copy);
  try { chmodSync(copy, 0o600); } catch { /* windows */ }
}

/** The one-click extension (.mcpb) installed in this profile, if any. */
function extensionInstalled(p) {
  const dir = join(p.dir, 'Claude Extensions');
  if (!existsSync(dir)) return false;
  return readdirSync(dir).some((name) => name.endsWith('connect-ai-adobe-mcp'));
}

function readProfile(p) {
  if (!existsSync(p.file)) return {};
  return JSON.parse(readFileSync(p.file, 'utf8') || '{}');
}

export function desktopInstalled() {
  return desktopProfiles().length > 0;
}

/** null when Claude Desktop is not installed; otherwise one entry per profile. */
export function desktopRegistered() {
  const profiles = desktopProfiles();
  if (!profiles.length) return null;
  return profiles.map((p) => {
    const extension = extensionInstalled(p);
    let registered = extension;
    try { const d = readProfile(p); registered = registered || Boolean(d.mcpServers && d.mcpServers[MCP_NAME]); } catch { /* unreadable */ }
    return { name: p.name, registered, extension, running: p.running };
  });
}

export function registerDesktop(root = ROOT) {
  const out = [];
  for (const p of desktopProfiles()) {
    // The one-click extension already brings the bridge: adding it again would show every tool twice.
    if (extensionInstalled(p)) { out.push({ name: p.name, running: p.running, extension: true }); continue; }
    const data = readProfile(p);
    backupSettings(p.file);
    data.mcpServers = data.mcpServers || {};
    data.mcpServers[MCP_NAME] = serveCommand(root);
    writePrivate(p.file, data);
    out.push({ name: p.name, running: p.running });
  }
  return out;
}

export function unregisterDesktop() {
  let n = 0;
  for (const p of desktopProfiles()) {
    if (!existsSync(p.file)) continue;
    const data = readProfile(p);
    if (!data.mcpServers || !data.mcpServers[MCP_NAME]) continue;
    backupSettings(p.file);
    delete data.mcpServers[MCP_NAME];
    writePrivate(p.file, data);
    n++;
  }
  return n;
}
