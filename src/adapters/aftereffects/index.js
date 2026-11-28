// The After Effects adapter: its commands, its extra tools (snapshot, render,
// free script) and the macOS direct path.

import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync, unlinkSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, basename, extname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { COMMANDS } from './commands.js';
import { detectInstalls, runningInstall } from './install.js';
import { paths, ROOT } from '../../core/config.js';
import { BridgeError, textResult } from '../../core/mcp.js';
import { readImage } from '../../core/image.js';
import { loaderScript, approveScript } from '../cep.js';

export const HOST_SCRIPT = join(ROOT, 'hosts', 'aftereffects', 'bridge.jsx');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toolName(cmd) {
  return 'ae_' + cmd.replace(/\./g, '_');
}

/** macOS: talk to After Effects through AppleScript when no panel is open. */
function directPath() {
  return {
    available() {
      return process.platform === 'darwin' && Boolean(runningInstall());
    },
    async run(batch, { signal } = {}) {
      const install = runningInstall();
      if (!install) throw new BridgeError('not_running', 'After Effects is not running.');
      mkdirSync(paths.tmp, { recursive: true, mode: 0o700 });
      const id = randomBytes(8).toString('hex');
      const jsx = join(paths.tmp, `call-${id}.jsx`);
      const out = join(paths.tmp, `result-${id}.json`);
      const payload = JSON.stringify(batch);
      const code = [
        loaderScript('aftereffects'),
        `var __acbOut = ACB.handle(${JSON.stringify(payload)});`,
        `var __acbFile = new File(${JSON.stringify(out)});`,
        `__acbFile.encoding = 'UTF-8'; __acbFile.open('w'); __acbFile.write(__acbOut); __acbFile.close();`,
      ].join('\n');
      writeFileSync(jsx, '﻿' + code, 'utf8');
      const script = `tell application ${JSON.stringify(install.appName)} to DoScript ${JSON.stringify(`$.evalFile(new File(${JSON.stringify(jsx)}))`)}`;
      try {
        await new Promise((resolve, reject) => {
          const child = execFile('osascript', ['-e', script], { timeout: 10 * 60 * 1000 }, (err, _o, stderr) => {
            if (err) reject(new BridgeError('direct_failed', `After Effects did not run the command: ${(stderr || err.message).trim()}`));
            else resolve();
          });
          if (signal) signal.addEventListener('abort', () => child.kill(), { once: true });
        });
        if (!existsSync(out)) {
          throw new BridgeError('no_result', 'After Effects ran the command but wrote no answer. Turn on Settings > Scripting & Expressions > "Allow Scripts to Write Files and Access Network", or open the Connect AI panel (Window > Extensions).');
        }
        const res = JSON.parse(readFileSync(out, 'utf8').replace(/^﻿/, ''));
        if (!res.ok) throw new BridgeError(res.error.code, res.error.message, res.error.details);
        return res.result;
      } finally {
        for (const f of [jsx, out]) { try { unlinkSync(f); } catch { /* gone */ } }
      }
    },
  };
}

async function waitForFile(file, timeoutMs = 15000) {
  const start = Date.now();
  let last = -1;
  while (Date.now() - start < timeoutMs) {
    if (existsSync(file)) {
      const size = statSync(file).size;
      if (size > 0 && size === last) return;
      last = size;
    }
    await sleep(100);
  }
  throw new BridgeError('snapshot_timeout', 'After Effects did not finish writing the frame in time.');
}

export function createAdapter() {
  const direct = directPath();
  const adapter = {
    id: 'aftereffects',
    hostId: 'AEFT',
    displayName: 'After Effects',
    prefix: 'ae',
    commands: COMMANDS,
    direct,
    currentFile: async (run) => (await run({ label: 'check file', alwaysList: true, commands: [{ cmd: 'app.info' }] }))[0].project,
    installs: () => detectInstalls(),
    /** Open Window > Extensions > Connect AI through the direct path; true once it listens. */
    async openPanel() {
      const announce = join(paths.run, 'AEFT.json');
      const before = existsSync(announce) ? statSync(announce).mtimeMs : 0;
      try {
        const [id] = await direct.run({ label: 'open panel', alwaysList: true, commands: [{ cmd: 'script.run', args: { code: 'var id = app.findMenuCommandId("Connect AI"); if (id) app.executeCommand(id); id' } }] });
        if (!id) return false;
      } catch {
        return false;
      }
      const start = Date.now();
      while (Date.now() - start < 10000) {
        if (existsSync(announce) && statSync(announce).mtimeMs > before) return true;
        await sleep(250);
      }
      return false;
    },
    running: () => runningInstall(),
    notConnectedMessage() {
      const running = runningInstall();
      if (!running) return 'After Effects is not running. Open it (2024 or newer) and try again.';
      return 'After Effects is running but the Connect AI panel does not answer. In After Effects open Window > Extensions > Connect AI. If it is missing, run: npx connect-ai-adobe-mcp doctor';
    },
  };

  const run = (bridge, label, commands, ctx) => bridge.run(adapter, { label, commands, alwaysList: true }, { signal: ctx && ctx.signal });

  async function snapshot(bridge, { comp, times, maxSize = 1024, transparent = false }, ctx) {
    mkdirSync(paths.snapshots, { recursive: true });
    const list = (times && times.length ? times : [undefined]).slice(0, 6);
    const files = list.map((t) => join(paths.snapshots, `frame-${Date.now()}-${randomBytes(3).toString('hex')}-${t === undefined ? 'now' : t}.png`));
    const results = await run(bridge, 'snapshot', list.map((time, i) => ({ cmd: 'frame.snapshot', args: { comp, time, path: files[i] } })), ctx);
    const content = [];
    for (let i = 0; i < files.length; i++) {
      await waitForFile(files[i]);
      const img = await readImage(files[i], maxSize, transparent ? [0.5, 0.5, 0.5] : results[i].bgColor);
      content.push({ type: 'text', text: `Frame at ${results[i].time}s (${results[i].width}x${results[i].height}, shown at ${img.size.width}x${img.size.height}). Full-size PNG with transparency: ${files[i]}` });
      content.push({ type: 'image', data: img.base64, mimeType: 'image/png' });
    }
    return content;
  }

  async function render(bridge, a, ctx) {
    const [saved, comp] = await run(bridge, 'prepare render', [
      { cmd: 'project.save', args: a.projectPath ? { path: a.projectPath } : {} },
      { cmd: 'comp.get', args: { comp: a.comp } },
    ], ctx);
    const install = runningInstall() || detectInstalls()[0];
    if (!install || !install.aerender) throw new BridgeError('no_aerender', 'aerender was not found next to After Effects.');
    mkdirSync(paths.renders, { recursive: true });
    const output = a.output || join(paths.renders, `${comp.name.replace(/[^\w؀-ۿ-]+/g, '_')}-${Date.now()}.mp4`);
    mkdirSync(dirname(output), { recursive: true });
    let om = a.outputModule;
    if (!om && /\.mp4$/i.test(output)) {
      const [t] = await run(bridge, 'read render templates', [{ cmd: 'render.templates', args: {} }], ctx);
      om = (t.outputModule || []).filter((n) => /H\.264/i.test(n)).sort((a, b) => (parseFloat((b.match(/([\d.]+)\s*Mbps/i) || [])[1]) || 0) - (parseFloat((a.match(/([\d.]+)\s*Mbps/i) || [])[1]) || 0))[0];
      if (!om) throw new BridgeError('no_template', 'No H.264 output-module template found; pass outputModule (see ae_render_templates) or a .mov output.');
    }
    const fps = comp.frameRate;
    const startF = Math.round((a.start || 0) * fps);
    const endF = Math.round((a.end !== undefined ? a.end : comp.duration) * fps) - 1;
    const args = ['-project', saved.file, '-comp', comp.name, '-output', output, '-s', String(startF), '-e', String(endF)];
    if (om) args.push('-OMtemplate', om);
    if (a.renderSettings) args.push('-RStemplate', a.renderSettings);
    const total = Math.max(1, endF - startF + 1);
    const started = Date.now();
    const log = [];
    await new Promise((resolve, reject) => {
      const child = spawn(install.aerender, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const onLine = (chunk) => {
        for (const line of String(chunk).split(/\r?\n/)) {
          if (!line.trim()) continue;
          log.push(line);
          if (log.length > 200) log.shift();
          const m = line.match(/PROGRESS:\s+\S+\s+\((\d+)\)/);
          if (m && ctx) ctx.progress(Number(m[1]) - startF, total, `frame ${m[1]}`);
        }
      };
      child.stdout.on('data', onLine);
      child.stderr.on('data', onLine);
      if (ctx && ctx.signal) ctx.signal.addEventListener('abort', () => child.kill(), { once: true });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new BridgeError('render_failed', `aerender exited with code ${code}`, { log: log.slice(-25) }));
      });
    });
    let file = output;
    if (!existsSync(file)) {
      // Some templates change the extension; find what aerender wrote.
      const stem = basename(output, extname(output));
      const hit = readdirSync(dirname(output)).find((f) => f.startsWith(stem));
      if (!hit) throw new BridgeError('render_missing', 'aerender finished but no file was written.', { log: log.slice(-25) });
      file = join(dirname(output), hit);
    }
    return { output: file, bytes: statSync(file).size, frames: total, seconds: Math.round((Date.now() - started) / 100) / 10, outputModule: om || null, project: saved.file };
  }

  adapter.tools = (bridge, config) => {
    const tools = [];
    for (const [cmd, def] of Object.entries(COMMANDS)) {
      if (cmd === 'render.templates') continue; // has its own tool below
      tools.push({
        name: toolName(cmd),
        description: `After Effects: ${def.title}.${def.read ? '' : ' One undo step; on error nothing changes.'}`,
        inputSchema: def.args,
        annotations: { readOnlyHint: Boolean(def.read && !def.writesFiles), destructiveHint: cmd === 'layer.remove' || Boolean(def.writesFiles), openWorldHint: false },
        handler: async (args, ctx) => {
          const [result] = await run(bridge, cmd, [{ cmd, args }], ctx);
          return textResult(result);
        },
      });
    }

    tools.push({
      name: 'ae_batch',
      description: 'After Effects: run several commands in order as ONE undo step. If any command fails, everything this batch changed is undone and the error says which command failed. Commands are the ae_* tools without the prefix, with dots: e.g. {"cmd":"layer.add","args":{...}}, {"cmd":"prop.keys","args":{...}}. Set "snapshot" to get a frame back after the batch.',
      inputSchema: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'Name shown in Edit > Undo, e.g. "Title animation".' },
          commands: {
            type: 'array',
            minItems: 1,
            items: { type: 'object', properties: { cmd: { enum: Object.keys(COMMANDS) }, args: { type: 'object' } }, required: ['cmd'] },
          },
          snapshot: { description: 'true for the active comp at its current time, or {"comp": ..., "time": seconds}.' },
        },
        required: ['commands'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler: async (args, ctx) => {
        for (const c of args.commands) {
          if (!COMMANDS[c.cmd]) throw new BridgeError('unknown_command', `unknown command: ${c.cmd}`);
        }
        const results = await run(bridge, args.label || `${args.commands.length} changes`, args.commands, ctx);
        const out = textResult({ results });
        if (args.snapshot) {
          const s = args.snapshot === true ? {} : args.snapshot;
          out.content.push(...await snapshot(bridge, { comp: s.comp, times: s.time !== undefined ? [s.time] : undefined, maxSize: s.maxSize }, ctx));
        }
        return out;
      },
    });

    tools.push({
      name: 'ae_snapshot',
      description: 'After Effects: render one or more frames of a composition and return them as images, so you can see the result of a change. Up to 6 times per call.',
      inputSchema: {
        type: 'object',
        properties: {
          comp: COMMANDS['comp.get'].args.properties.comp,
          time: { type: 'number', description: 'Seconds. Default: the comp\'s current time.' },
          times: { type: 'array', items: { type: 'number' }, maxItems: 6 },
          maxSize: { type: 'number', description: 'Longest side of the returned image in pixels (default 1024).' },
          transparent: { type: 'boolean', description: 'Show transparent areas on mid grey instead of the comp background color.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler: async (args, ctx) => ({ content: await snapshot(bridge, { comp: args.comp, times: args.times || (args.time !== undefined ? [args.time] : undefined), maxSize: args.maxSize, transparent: args.transparent }, ctx) }),
    });

    tools.push({
      name: 'ae_render',
      description: 'After Effects: render a composition to a video file with aerender, in the background, with progress. Saves the project first (pass projectPath if it was never saved). Default output: an H.264 .mp4 in ~/.connect-ai-adobe-mcp/renders.',
      inputSchema: {
        type: 'object',
        properties: {
          comp: COMMANDS['comp.get'].args.properties.comp,
          output: { type: 'string', description: 'Absolute output path (.mp4, .mov, or a [#####].png sequence).' },
          outputModule: { type: 'string', description: 'Output-module template name (see ae_render_templates).' },
          renderSettings: { type: 'string', description: 'Render-settings template name.' },
          start: { type: 'number', description: 'Seconds, default 0.' },
          end: { type: 'number', description: 'Seconds, default the comp\'s end.' },
          projectPath: { type: 'string', description: 'Where to save the project if it was never saved (.aep).' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler: async (args, ctx) => textResult(await render(bridge, args, ctx)),
    });

    tools.push({
      name: 'ae_run_script',
      description: 'After Effects: run free ExtendScript code (for anything the other tools do not cover). Runs as one undo step. The user sees the whole script and approves each call; if your app cannot ask, scripts are off unless the user allowed them. The value of the last expression comes back.',
      inputSchema: {
        type: 'object',
        properties: { code: { type: 'string' }, label: { type: 'string', description: 'Name in Edit > Undo.' } },
        required: ['code'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler: async (args, ctx) => {
        await approveScript(adapter, args.code, config, ctx);
        const [result] = await run(bridge, args.label || 'script', [{ cmd: 'script.run', args: { code: args.code } }], ctx);
        return textResult({ result });
      },
    });

    tools.push({
      name: 'ae_render_templates',
      description: 'After Effects: list the render-settings and output-module templates you can pass to ae_render.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler: async (args, ctx) => textResult((await run(bridge, 'read render templates', [{ cmd: 'render.templates', args: {} }], ctx))[0]),
    });

    return tools;
  };

  return adapter;
}
