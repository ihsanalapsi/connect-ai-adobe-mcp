// Where the bridge keeps its settings, and the shared secret between the
// MCP server and the panel inside the Adobe app.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, chmodSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRIDGE_NAME = 'connect-ai-adobe-mcp';
export const MCP_NAME = 'adobe';
export const DEFAULT_PORT = 47652;
export const PORT_SPAN = 10; // the panel tries DEFAULT_PORT .. DEFAULT_PORT+9

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function readVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
}

/**
 * The bridge's command line as the user would type it. On Windows, PowerShell's
 * default policy refuses npx.ps1, so the command names npx.cmd, which always runs.
 */
export function cliCommand(sub, platform = process.platform) {
  return `${platform === 'win32' ? 'npx.cmd' : 'npx'} ${BRIDGE_NAME} ${sub}`;
}

export function homeDir() {
  return process.env.CONNECT_AI_HOME || join(homedir(), '.connect-ai-adobe-mcp');
}

export const paths = {
  get home() { return homeDir(); },
  get config() { return join(homeDir(), 'config.json'); },
  get run() { return join(homeDir(), 'run'); },
  get snapshots() { return join(homeDir(), 'snapshots'); },
  get renders() { return join(homeDir(), 'renders'); },
  get tmp() { return join(homeDir(), 'tmp'); },
};

export function loadConfig() {
  if (!existsSync(paths.config)) return null;
  try {
    return JSON.parse(readFileSync(paths.config, 'utf8'));
  } catch {
    return null;
  }
}

/** Create the config (port + token) if missing; keep an existing token. */
/** The settings folder holds the token, logs and backups of the user's files: only the user may read it. */
export function securePrivateFolder() {
  mkdirSync(paths.home, { recursive: true, mode: 0o700 });
  try { chmodSync(paths.home, 0o700); } catch { /* windows: the profile folder is private already */ }
}

/** Keep the snapshot folder from growing without end (newest 200 frames stay). */
export function pruneSnapshots(keep = 200) {
  try {
    const files = readdirSync(paths.snapshots).map((f) => join(paths.snapshots, f));
    if (files.length <= keep) return;
    files.map((f) => ({ f, t: statSync(f).mtimeMs })).sort((a, b) => b.t - a.t).slice(keep).forEach(({ f }) => unlinkSync(f));
  } catch { /* nothing to prune */ }
}

export function ensureConfig() {
  securePrivateFolder();
  for (const d of [paths.run, paths.snapshots, paths.renders, paths.tmp]) mkdirSync(d, { recursive: true });
  const existing = loadConfig();
  const config = {
    port: DEFAULT_PORT,
    rawScripts: 'ask', // ask | allow | deny
    ...existing,
    token: existing && existing.token ? existing.token : randomBytes(24).toString('hex'),
  };
  writeFileSync(paths.config, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  try { chmodSync(paths.config, 0o600); } catch { /* windows */ }
  return config;
}

/**
 * Running panels announce themselves in run/<APP>.json with the port they
 * listen on. Returns those announcements, newest first.
 */
export function readAnnouncements() {
  if (!existsSync(paths.run)) return [];
  const out = [];
  for (const f of readdirSync(paths.run)) {
    if (!f.endsWith('.json')) continue;
    try {
      out.push(JSON.parse(readFileSync(join(paths.run, f), 'utf8')));
    } catch { /* half-written; ignore */ }
  }
  return out.sort((a, b) => (b.started || 0) - (a.started || 0));
}
