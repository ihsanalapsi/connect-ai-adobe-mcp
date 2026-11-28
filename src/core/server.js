// The MCP server: every adapter's tools plus adobe_status.

import { McpServer, textResult, errorResult, BridgeError } from './mcp.js';
import { Bridge } from './bridge.js';
import { loadConfig, readVersion, BRIDGE_NAME, securePrivateFolder, pruneSnapshots } from './config.js';
import { loadAdapters } from '../adapters/index.js';
import { findFonts } from './fonts.js';

const INSTRUCTIONS = `This server drives the Adobe apps open on this computer: After Effects (ae_*), Premiere Pro (pr_*), Photoshop (ps_*) and Illustrator (ai_*), 2024 or newer.
- Call adobe_status to see which apps are running and connected.
- Read before changing: ae_project_info / ae_comp_get, pr_project_info / pr_sequence_get, ps_layers_list, ai_doc_items.
- Group related changes in <app>_batch: they run in order, and if one fails the batch is taken back. In After Effects and Photoshop a batch is also one undo step.
- After visual changes, look at the result with <app>_snapshot (or "snapshot" in the batch) and fix what looks wrong.
- Times are in seconds, colors are [r, g, b] from 0 to 1, positions are pixels from the top-left corner.
- Arabic, Persian and Hebrew text is set right-to-left automatically. Pick a font that has Arabic letters with adobe_fonts (arabic: true) and pass its PostScript name; digits: "arabic" writes ٠١٢٣.
- If an app does not answer, tell the user to restart it (the bridge starts with the app) or run "npx connect-ai-adobe-mcp doctor".`;

export function createServer({ adapters = loadAdapters(), config = loadConfig(), bridge } = {}) {
  securePrivateFolder();
  pruneSnapshots();
  let server;
  bridge = bridge || new Bridge({ adapters, config, log: (level, data) => server && server.out && server.log(level, data) });

  const tools = [
    {
      name: 'adobe_status',
      description: 'Which Adobe apps are installed and running, whether the bridge is connected to each (and how), and the safety mode. It already checks the running apps itself, so there is no need to list processes.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler: async () => textResult(await bridge.status()),
    },
  ];
  tools.push({
    name: 'adobe_setup',
    description: 'Set up the Adobe side of the bridge on this computer: the extension inside After Effects, Premiere Pro, Photoshop and Illustrator, Adobe\'s permission for unsigned extensions, and After Effects\' scripting setting. Call it once when a tool says the bridge is not set up, after the user agrees; it then says which apps to restart.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    handler: async () => {
      const { setupApps } = await import('../cli/install.js');
      return textResult(setupApps());
    },
  });
  tools.push({
    name: 'adobe_fonts',
    description: 'Installed fonts by family, with their PostScript names (what the text tools take) and whether each family can write Arabic. Use arabic: true before setting Arabic text, so the letters connect properly.',
    inputSchema: {
      type: 'object',
      properties: {
        filter: { type: 'string', description: 'Part of a family or PostScript name, e.g. "thmanyah".' },
        arabic: { type: 'boolean', description: 'Only fonts that have Arabic letters.' },
        limit: { type: 'number', description: 'Default 200 families.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    handler: async (args) => textResult({ families: await findFonts(args) }),
  });
  for (const a of adapters) tools.push(...a.tools(bridge, config));
  const byName = new Map(tools.map((t) => [t.name, t]));

  server = new McpServer({
    info: { name: BRIDGE_NAME, version: readVersion() },
    instructions: INSTRUCTIONS,
    listTools: () => tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })),
    callTool: async (name, args, ctx) => {
      const tool = byName.get(name);
      if (!tool) return errorResult(new BridgeError('unknown_tool', `unknown tool: ${name}`));
      try {
        return await tool.handler(args, ctx);
      } catch (err) {
        return errorResult(err);
      }
    },
  });
  server.bridge = bridge;
  server.tools = tools;
  return server;
}
