// The Illustrator adapter.

import { COMMANDS } from './commands.js';
import { detectByFolder, runningOf, catalogTools, doJavascriptPath, snapshotPath, waitForFile, imageContent } from '../cep.js';
import { BridgeError } from '../../core/mcp.js';

const SPEC = { folder: 'Adobe Illustrator', macApp: () => 'Adobe Illustrator.app', winExe: 'Support Files\\Contents\\Windows\\Illustrator.exe', minYear: 2024 };

export function createAdapter() {
  const adapter = {
    id: 'illustrator',
    hostId: 'ILST',
    displayName: 'Illustrator',
    prefix: 'ai',
    commands: COMMANDS,
    undoNote: 'If the batch fails, everything it changed is taken back; Illustrator\'s own Edit > Undo may take several steps.',
    currentFile: async (run) => {
      const [docs] = await run({ label: 'check file', alwaysList: true, commands: [{ cmd: 'doc.list' }] });
      const active = docs.find((d) => d.active);
      return active ? active.path : null;
    },
    installs: () => detectByFolder(SPEC),
    running: () => runningOf(detectByFolder(SPEC), 'Illustrator.exe'),
    notConnectedMessage() {
      if (!adapter.running()) return 'Illustrator is not running. Open it (2024 or newer) and try again.';
      return 'Illustrator is running but the bridge does not answer. Restart Illustrator, or open Window > Extensions > Connect AI once.';
    },
  };
  adapter.direct = doJavascriptPath(adapter, { comName: 'Illustrator.Application' });

  adapter.snapshot = async (bridge, { artboard, maxSize, transparent } = {}, ctx) => {
    const file = snapshotPath('illustrator');
    const [r] = await bridge.run(adapter, { label: 'snapshot', alwaysList: true, commands: [{ cmd: 'export', args: { path: file, format: 'png', artboard, transparent: Boolean(transparent) } }] }, { signal: ctx && ctx.signal });
    if (!(await waitForFile(file))) throw new BridgeError('snapshot_failed', 'Illustrator did not write the image.');
    return imageContent(file, r, { maxSize, background: [1, 1, 1], caption: `Artboard ${artboard || 'active'}` });
  };

  adapter.tools = (bridge, config) => {
    const tools = catalogTools(adapter, bridge, config);
    tools.push({
      name: 'ai_snapshot',
      description: 'Illustrator: render the active (or given) artboard and return it as an image, so you can see the design.',
      inputSchema: { type: 'object', properties: { artboard: { type: 'number' }, maxSize: { type: 'number' }, transparent: { type: 'boolean' } }, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler: async (args, ctx) => ({ content: await adapter.snapshot(bridge, args, ctx) }),
    });
    return tools;
  };
  return adapter;
}
