// The Premiere Pro adapter.

import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { COMMANDS } from './commands.js';
import { detectByFolder, runningOf, catalogTools, snapshotPath, waitForFile, imageContent, findPreset } from '../cep.js';
import { paths } from '../../core/config.js';
import { BridgeError, textResult } from '../../core/mcp.js';

const SPEC = { folder: 'Adobe Premiere Pro', macApp: (y) => `Adobe Premiere Pro ${y}.app`, winExe: 'Adobe Premiere Pro.exe', minYear: 2024 };

export function createAdapter() {
  const adapter = {
    id: 'premiere',
    hostId: 'PPRO',
    displayName: 'Premiere Pro',
    prefix: 'pr',
    commands: COMMANDS,
    undoNote: 'Each change can be taken back by the bridge if the batch fails; in Premiere\'s own Edit > Undo it may take several steps.',
    currentFile: async (run) => (await run({ label: 'check file', alwaysList: true, commands: [{ cmd: 'app.info' }] }))[0].project || null,
    installs: () => detectByFolder(SPEC),
    running: () => runningOf(detectByFolder(SPEC), 'Adobe Premiere Pro.exe'),
    direct: null, // Premiere takes no scripts from outside; the panel is the only way in
    notConnectedMessage() {
      if (!adapter.running()) return 'Premiere Pro is not running. Open it (2024 or newer) and a project, then try again.';
      return 'Premiere Pro is running but the bridge does not answer. In Premiere open Window > Extensions > Connect AI once (it stays on after that). If it is missing, call adobe_doctor to find out why.';
    },
  };

  adapter.snapshot = async (bridge, { sequence, time, times, maxSize } = {}, ctx) => {
    const list = (times && times.length ? times : [time]).slice(0, 6);
    // Premiere adds ".png" to the name it is given.
    const files = list.map(() => snapshotPath('premiere').replace(/\.png$/, ''));
    const results = await bridge.run(adapter, { label: 'snapshot', alwaysList: true, commands: list.map((t, i) => ({ cmd: 'frame.snapshot', args: { sequence, time: t, path: files[i] } })) }, { signal: ctx && ctx.signal });
    const content = [];
    for (let i = 0; i < files.length; i++) {
      const file = await waitForFile(files[i] + '.png', 15000);
      if (!file) throw new BridgeError('snapshot_failed', 'Premiere did not write the frame.');
      content.push(...await imageContent(file, results[i], { maxSize, caption: `Frame at ${results[i].timecode}` }));
    }
    return content;
  };

  adapter.tools = (bridge, config) => {
    const tools = catalogTools(adapter, bridge, config);
    tools.push({
      name: 'pr_snapshot',
      description: 'Premiere Pro: export one or more frames of a sequence and return them as images, so you can see the edit. Up to 6 per call.',
      inputSchema: { type: 'object', properties: { sequence: { type: 'string' }, time: { type: 'number' }, times: { type: 'array', items: { type: 'number' }, maxItems: 6 }, maxSize: { type: 'number' } }, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler: async (args, ctx) => ({ content: await adapter.snapshot(bridge, args, ctx) }),
    });
    tools.push({
      name: 'pr_export',
      description: 'Premiere Pro: export a sequence to a video file with an encoder preset (default: H.264, match source, high bitrate). Premiere is busy until it finishes.',
      inputSchema: {
        type: 'object',
        properties: {
          sequence: { type: 'string' },
          output: { type: 'string', description: 'Absolute output path, e.g. /path/edit.mp4. Default: ~/.connect-ai-adobe-mcp/renders.' },
          preset: { type: 'string', description: 'Absolute path to an .epr encoder preset.' },
          workArea: { type: 'boolean', description: 'Only the in/out range.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, openWorldHint: false },
      handler: async (args, ctx) => {
        const install = adapter.running() || adapter.installs()[0];
        let preset = args.preset;
        if (!preset) {
          const roots = [install && install.appPath, ...adapter.installs().map((i) => i.folder.replace('Premiere Pro', 'Media Encoder'))].filter(Boolean);
          preset = findPreset(roots, /^(00 - )?Match Source - High bitrate\.epr$/i).find((p) => p.includes('48323634')) || findPreset(roots, /Match Source - Adaptive High Bitrate\.epr$/i)[0];
          if (!preset) throw new BridgeError('no_preset', 'No H.264 preset found; pass "preset" with an .epr file.');
        }
        mkdirSync(paths.renders, { recursive: true });
        const output = args.output || join(paths.renders, `premiere-${Date.now()}.mp4`);
        const started = Date.now();
        await bridge.run(adapter, { label: 'export', alwaysList: true, commands: [{ cmd: 'sequence.export', args: { sequence: args.sequence, output, preset, workArea: args.workArea } }] }, { signal: ctx.signal });
        if (!existsSync(output)) throw new BridgeError('export_missing', 'Premiere finished but no file was written.');
        return textResult({ output, bytes: statSync(output).size, seconds: Math.round((Date.now() - started) / 100) / 10, preset });
      },
    });
    return tools;
  };
  return adapter;
}
