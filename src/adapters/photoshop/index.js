// The Photoshop adapter.

import { COMMANDS } from './commands.js';
import { detectByFolder, runningOf, catalogTools, doJavascriptPath, snapshotPath, waitForFile, imageContent } from '../cep.js';
import { BridgeError } from '../../core/mcp.js';

const SPEC = { folder: 'Adobe Photoshop', macApp: (y) => `Adobe Photoshop ${y}.app`, winExe: 'Photoshop.exe', minYear: 2024 };

export function createAdapter() {
  const adapter = {
    id: 'photoshop',
    hostId: 'PHXS',
    displayName: 'Photoshop',
    prefix: 'ps',
    commands: COMMANDS,
    undoNote: 'On an open document the batch is one history step; if it fails, the document goes back to before it.',
    currentFile: async (run) => {
      const [docs] = await run({ label: 'check file', alwaysList: true, commands: [{ cmd: 'doc.list' }] });
      const active = docs.find((d) => d.active);
      return active ? active.path : null;
    },
    installs: () => detectByFolder(SPEC),
    running: () => runningOf(detectByFolder(SPEC), 'Photoshop.exe'),
    notConnectedMessage() {
      if (!adapter.running()) return 'Photoshop is not running. Open it (2024 or newer) and try again.';
      return 'Photoshop is running but does not answer scripts. Close any open dialog in Photoshop and try again.';
    },
  };
  adapter.direct = doJavascriptPath(adapter, { comName: 'Photoshop.Application' });
  // Photoshop 2026 and newer no longer load CEP panels; the direct path is the normal way in.
  adapter.directIsNormal = true;

  adapter.snapshot = async (bridge, { maxSize } = {}, ctx) => {
    const file = snapshotPath('photoshop');
    const [r] = await bridge.run(adapter, { label: 'snapshot', alwaysList: true, commands: [{ cmd: 'export', args: { path: file, format: 'png' } }] }, { signal: ctx && ctx.signal });
    if (!(await waitForFile(file))) throw new BridgeError('snapshot_failed', 'Photoshop did not write the image.');
    return imageContent(file, r, { maxSize, background: [1, 1, 1], caption: 'Document' });
  };

  adapter.tools = (bridge, config) => {
    const tools = catalogTools(adapter, bridge, config);
    tools.push({
      name: 'ps_snapshot',
      description: 'Photoshop: return the active document as an image (flattened copy), so you can see the result.',
      inputSchema: { type: 'object', properties: { maxSize: { type: 'number' } }, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler: async (args, ctx) => ({ content: await adapter.snapshot(bridge, args, ctx) }),
    });
    return tools;
  };
  return adapter;
}
