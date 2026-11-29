// Shared pieces for every Adobe app that runs our panel: finding installs,
// turning a command catalog into MCP tools, and the macOS direct path for
// apps that take JavaScript over AppleScript (Photoshop, Illustrator).

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, basename } from 'node:path';
import { randomBytes } from 'node:crypto';
import { paths, ROOT, loadConfig } from '../core/config.js';
import { checkScript } from '../core/guard.js';
import { BridgeError, textResult } from '../core/mcp.js';
import { readImage } from '../core/image.js';

export const CORE_SCRIPT = join(ROOT, 'hosts', 'common', 'core.jsx');
export const hostScript = (id) => join(ROOT, 'hosts', id, 'bridge.jsx');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** ExtendScript that loads (or reloads, after an update) the host scripts of an app. */
export function loaderScript(id) {
  const files = [CORE_SCRIPT, hostScript(id)];
  const stamp = files.map((f) => statSync(f).mtimeMs).join(':');
  return `if (typeof ACB === 'undefined' || ACB.appId !== ${JSON.stringify(id)} || ACB.__stamp !== ${JSON.stringify(stamp)}) { ${files.map((f) => `$.evalFile(new File(${JSON.stringify(f)}));`).join(' ')} ACB.__stamp = ${JSON.stringify(stamp)}; }`;
}

function plistVersion(appPath) {
  try {
    const xml = readFileSync(join(appPath, 'Contents', 'Info.plist'), 'utf8');
    const m = xml.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * Find installs of an app that lives in "<Name> <year>" folders.
 * spec: { folder: 'Adobe Photoshop', macApp: (year) => 'Adobe Photoshop 2027.app', winExe: 'Photoshop.exe', minYear }
 */
export function detectByFolder(spec, { platform = process.platform, roots } = {}) {
  const out = [];
  const base = roots || (platform === 'win32' ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Adobe')] : ['/Applications']);
  const re = new RegExp(`^${spec.folder.replace(/ /g, ' ')} (\\d{4})$`);
  for (const root of base) {
    if (!existsSync(root)) continue;
    for (const dir of readdirSync(root)) {
      const m = dir.match(re);
      if (!m) continue;
      const year = Number(m[1]);
      const folder = join(root, dir);
      const appPath = platform === 'win32' ? join(folder, spec.winExe) : join(folder, spec.macApp(year));
      if (!existsSync(appPath)) continue;
      out.push({
        year, appName: platform === 'win32' ? dir : spec.macApp(year).replace(/\.app$/, ''), folder, appPath,
        version: (platform === 'darwin' && plistVersion(appPath)) || String(year),
        supported: year >= (spec.minYear || 2024),
      });
    }
  }
  return out.sort((a, b) => b.year - a.year);
}

/** Which of these installs is running now. */
export function runningOf(installs, winImage) {
  try {
    if (process.platform === 'darwin') {
      // The app itself, not its helper processes (crash reporters, extension engines).
      const lines = new Set(execFileSync('ps', ['-axo', 'comm='], { encoding: 'utf8' }).split('\n').map((l) => l.trim()));
      return installs.find((i) => lines.has(join(i.appPath, 'Contents', 'MacOS', basename(i.appPath, '.app')))) || null;
    }
    if (process.platform === 'win32' && winImage) {
      const t = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${winImage}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      return t.includes(winImage) ? installs[0] || null : null;
    }
  } catch { /* ps not available */ }
  return null;
}

/**
 * Run a batch without the panel: AppleScript "do javascript" on macOS, the
 * app's COM object (DoJavaScriptFile) on Windows. Photoshop and Illustrator.
 */
export function doJavascriptPath(adapter, { comName } = {}) {
  return {
    available() {
      if (process.platform === 'darwin') return Boolean(adapter.running());
      if (process.platform === 'win32') return Boolean(comName && adapter.running());
      return false;
    },
    async run(batch, { signal } = {}) {
      const install = adapter.running();
      if (!install) throw new BridgeError('not_running', `${adapter.displayName} is not running.`);
      const js = `${loaderScript(adapter.id)}\nACB.handle(${JSON.stringify(JSON.stringify(batch))});`;
      // The script goes through a private file, never the command line (which other users can read).
      mkdirSync(paths.tmp, { recursive: true, mode: 0o700 });
      const file = join(paths.tmp, `call-${randomBytes(8).toString('hex')}.jsx`);
      writeFileSync(file, '\uFEFF' + js, { encoding: 'utf8', mode: 0o600 });
      let cmd;
      let args;
      if (process.platform === 'win32') {
        cmd = 'powershell.exe';
        args = ['-NoProfile', '-NonInteractive', '-Command', `$OutputEncoding=[Console]::OutputEncoding=[Text.Encoding]::UTF8; $a = New-Object -ComObject ${comName}; $a.DoJavaScriptFile('${file.replace(/'/g, "''")}')`];
      } else {
        cmd = 'osascript';
        // Apple events give up after 2 minutes by default; a window asking the user may stay open longer.
        args = ['-e', `with timeout of 600 seconds\ntell application ${JSON.stringify(install.appPath)} to do javascript file (POSIX file ${JSON.stringify(file)})\nend timeout`];
      }
      try {
        const out = await new Promise((resolve, reject) => {
          const child = execFile(cmd, args, { timeout: 10 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) reject(new BridgeError('direct_failed', `${adapter.displayName} did not run the command: ${(stderr || err.message).trim()}`));
            else resolve(stdout.trim());
          });
          if (signal) signal.addEventListener('abort', () => child.kill(), { once: true });
        });
        let res;
        try {
          res = JSON.parse(out);
        } catch {
          throw new BridgeError('bad_answer', `${adapter.displayName} answered something unexpected: ${out.slice(0, 200)}`);
        }
        if (!res.ok) throw new BridgeError(res.error.code, res.error.message, res.error.details);
        return res.result;
      } finally {
        try { unlinkSync(file); } catch { /* gone */ }
      }
    },
  };
}

export async function waitForFile(file, timeoutMs = 20000) {
  const start = Date.now();
  let last = -1;
  while (Date.now() - start < timeoutMs) {
    if (existsSync(file)) {
      const size = statSync(file).size;
      if (size > 0 && size === last) return file;
      last = size;
    }
    await sleep(100);
  }
  return null;
}

export function snapshotPath(tag = 'frame') {
  mkdirSync(paths.snapshots, { recursive: true });
  return join(paths.snapshots, `${tag}-${Date.now()}-${randomBytes(3).toString('hex')}.png`);
}

/** Turn saved PNGs into MCP image content. */
export async function imageContent(file, info, { maxSize = 1024, background = [0, 0, 0], caption } = {}) {
  const img = await readImage(file, maxSize, background);
  return [
    { type: 'text', text: `${caption || 'Image'} (${info.width || '?'}x${info.height || '?'}, shown at ${img.size.width}x${img.size.height}). Full size: ${file}` },
    { type: 'image', data: img.base64, mimeType: 'image/png' },
  ];
}

/**
 * The common tools of an adapter: one per catalog command, plus a batch tool
 * and a free-script tool.
 */
export function catalogTools(adapter, bridge, config, { skip = [], batchHint = '' } = {}) {
  const p = adapter.prefix;
  const name = (cmd) => `${p}_${cmd.replace(/\./g, '_')}`;
  const run = (label, commands, ctx) => bridge.run(adapter, { label, commands, alwaysList: true }, { signal: ctx && ctx.signal });
  const tools = [];
  for (const [cmd, def] of Object.entries(adapter.commands)) {
    if (skip.includes(cmd)) continue;
    tools.push({
      name: name(cmd),
      description: `${adapter.displayName}: ${def.title}.${def.read ? '' : ` ${adapter.undoNote}`}`,
      inputSchema: def.args,
      annotations: { readOnlyHint: Boolean(def.read && !def.writesFiles), destructiveHint: /remove|delete/.test(cmd) || Boolean(def.writesFiles), openWorldHint: false },
      handler: async (args, ctx) => textResult((await run(cmd, [{ cmd, args }], ctx))[0]),
    });
  }
  tools.push({
    name: `${p}_batch`,
    description: `${adapter.displayName}: run several commands in order. ${adapter.undoNote} If any command fails, what the batch changed is taken back and the error names the failed command. Commands are the ${p}_* tools without the prefix, with dots, e.g. {"cmd":"${Object.keys(adapter.commands).find((c) => !adapter.commands[c].read)}","args":{...}}.${batchHint}`,
    inputSchema: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'Name for the undo step.' },
        commands: { type: 'array', minItems: 1, items: { type: 'object', properties: { cmd: { enum: Object.keys(adapter.commands) }, args: { type: 'object' } }, required: ['cmd'] } },
        snapshot: { description: 'true, or options for the image to return after the batch (same as the snapshot tool).' },
      },
      required: ['commands'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    handler: async (args, ctx) => {
      for (const c of args.commands) if (!adapter.commands[c.cmd]) throw new BridgeError('unknown_command', `unknown command: ${c.cmd}`);
      const results = await run(args.label || `${args.commands.length} changes`, args.commands, ctx);
      const out = textResult({ results });
      if (args.snapshot && adapter.snapshot) out.content.push(...await adapter.snapshot(bridge, args.snapshot === true ? {} : args.snapshot, ctx));
      return out;
    },
  });
  tools.push({
    name: `${p}_run_script`,
    description: scriptToolDescription(adapter),
    inputSchema: { type: 'object', properties: { code: { type: 'string' }, label: { type: 'string' } }, required: ['code'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    handler: async (args, ctx) => textResult({ result: await runFreeScript(adapter, args.code, config, ctx, (commands) => run(args.label || 'script', commands, ctx)) }),
  });
  return tools;
}

const SCRIPT_PREVIEW_MAX = 20000;

/** The tools of this app that change things, which free scripts should come after. */
export function ownTools(adapter) {
  return Object.keys(adapter.commands).filter((c) => !adapter.commands[c].read).slice(0, 8).map((c) => `${adapter.prefix}_${c.replace(/\./g, '_')}`);
}

export function scriptToolDescription(adapter, extra = '') {
  return `${adapter.displayName}: run free ExtendScript, only for what the ${adapter.prefix}_* tools cannot do (try ${ownTools(adapter).slice(0, 4).join(', ')} and ${adapter.prefix}_batch first: they need no approval).${extra} The user sees the whole script and approves each call, in this chat or in a window inside ${adapter.displayName}. The value of the last expression comes back.`;
}

function needsApproval(adapter, why) {
  return new BridgeError('needs_approval', `Free scripts need the user's yes, and ${why}. Do the job with ${adapter.displayName}'s own tools instead: ${ownTools(adapter).join(', ')}, grouped in ${adapter.prefix}_batch; they need no approval. If none of them can do it, tell the user in plain words what is missing. Do not ask the user to edit settings files or run commands for this.`);
}

/**
 * Free scripts run only with the user's yes, asked in this order:
 *  1. "rawScripts": "allow" in the settings: no question ("deny": never);
 *  2. the chat app asks the user (MCP elicitation), when it can;
 *  3. otherwise the Adobe app itself shows the whole script in a window with Run and Cancel.
 * Returns the app name to ask in (case 3), or null when no question is left.
 */
export async function approveScript(adapter, code, config, ctx = {}) {
  const settings = loadConfig() || config || {};
  const policy = settings.rawScripts || 'ask';
  if (policy === 'deny') throw new BridgeError('denied', `Free scripts are turned off on this computer. Use ${adapter.displayName}'s own tools: ${ownTools(adapter).join(', ')}.`);
  // The safety check runs before anyone is asked, so the user never approves a script that is then blocked.
  const why = checkScript(String(code), settings);
  if (why) throw new BridgeError('script_blocked', `This script was blocked because it ${why}. Do it with the bridge's own tools.`);
  if (policy === 'allow') return null;
  if (code.length > SCRIPT_PREVIEW_MAX) {
    throw new BridgeError('script_too_long', `Scripts longer than ${SCRIPT_PREVIEW_MAX} characters cannot be shown in full for approval; split it.`);
  }
  if (ctx.server && ctx.server.canElicit) {
    let answer;
    try {
      answer = await ctx.server.request('elicitation/create', {
        message: `Claude wants to run this script in ${adapter.displayName}:\n\n${code}`,
        requestedSchema: { type: 'object', properties: { approve: { type: 'boolean', title: 'Run it' } }, required: ['approve'] },
      });
    } catch (err) {
      // A client that lists elicitation but answers it with an error: ask in the app instead.
      if (!err.rpcError) throw new BridgeError('declined', `The user did not answer the approval for this script (${err.message}).`);
      return adapter.displayName;
    }
    if (!answer || answer.action !== 'accept' || !answer.content || answer.content.approve !== true) {
      throw new BridgeError('declined', 'The user did not approve this script.');
    }
    return null;
  }
  return adapter.displayName;
}

/** Approve, then run a free script; `send(commands)` runs a batch in the app. */
export async function runFreeScript(adapter, code, config, ctx, send) {
  const ask = await approveScript(adapter, code, config, ctx);
  try {
    const [result] = await send([ask ? { cmd: 'script.run_asking', args: { code, app: ask } } : { cmd: 'script.run', args: { code } }]);
    return result;
  } catch (err) {
    if (err.code === 'cannot_ask') throw needsApproval(adapter, `neither this chat app nor ${adapter.displayName} could ask (${err.message})`);
    if (ask && err.code === 'unknown_command') {
      throw new BridgeError('update_needed', `The Connect AI extension inside ${adapter.displayName} is older than the bridge and cannot ask the user about scripts. Meanwhile use ${adapter.displayName}'s own tools (${ownTools(adapter).join(', ')}). To update it, call adobe_setup after the user agrees, then ask them to restart ${adapter.displayName}.`);
    }
    throw err;
  }
}

/** Find an encoder preset (.epr) by file name inside the given app bundles. */
export function findPreset(roots, pattern) {
  const hits = [];
  const walk = (dir, depth) => {
    if (depth > 8 || !existsSync(dir)) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (pattern.test(e.name)) hits.push(p);
    }
  };
  for (const r of roots) walk(r, 0);
  return hits;
}
