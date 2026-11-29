// The MCP server: every adapter's tools plus adobe_status.

import { McpServer, textResult, errorResult, BridgeError } from './mcp.js';
import { Bridge } from './bridge.js';
import { loadConfig, readVersion, BRIDGE_NAME, securePrivateFolder, pruneSnapshots, ensureConfig, paths } from './config.js';
import { writeFileSync } from 'node:fs';
import { loadAdapters } from '../adapters/index.js';
import { findFonts } from './fonts.js';

const INSTRUCTIONS = `This server drives the Adobe apps open on this computer: After Effects (ae_*), Premiere Pro (pr_*), Photoshop (ps_*) and Illustrator (ai_*), 2024 or newer.
- Call adobe_status to see which apps are running and connected.
- Read before changing: ae_project_info / ae_comp_get, pr_project_info / pr_sequence_get, ps_layers_list, ai_doc_items.
- Group related changes in <app>_batch: they run in order, and if one fails the batch is taken back. In After Effects and Photoshop a batch is also one undo step.
- After visual changes, look at the result with <app>_snapshot (or "snapshot" in the batch) and fix what looks wrong.
- Times are in seconds, colors are [r, g, b] from 0 to 1, positions are pixels from the top-left corner.
- Arabic, Persian and Hebrew text is set right-to-left automatically. Pick a font that has Arabic letters with adobe_fonts (arabic: true) and pass its PostScript name; digits: "arabic" writes ٠١٢٣.
- If something does not work, call adobe_doctor yourself: it checks the whole setup and says how to fix each problem. Never ask the user to open a terminal or edit a settings file; if the bridge is not set up, call adobe_setup after the user agrees.
- Do the work with the app's own tools. <app>_run_script is the last resort: the user must approve each script (in this chat, or in a window inside the Adobe app when this chat cannot ask).`;

/**
 * Ask the person at the computer a yes/no question the agent cannot answer for
 * them: in the chat when the client supports MCP elicitation, otherwise in a
 * window inside the first open Adobe app that answers. False when nobody could be asked.
 */
export async function userAgrees(bridge, adapters, ctx = {}, message) {
  if (ctx.server && ctx.server.canElicit) {
    try {
      const answer = await ctx.server.request('elicitation/create', {
        message,
        requestedSchema: { type: 'object', properties: { agree: { type: 'boolean', title: 'Yes' } }, required: ['agree'] },
      });
      return Boolean(answer && answer.action === 'accept' && answer.content && answer.content.agree === true);
    } catch (err) {
      if (!err.rpcError) return false; // no answer in time
    }
  }
  for (const a of adapters) {
    if (!a.running()) continue;
    try {
      const [res] = await bridge.run(a, { label: 'ask the user', alwaysList: true, commands: [{ cmd: 'user.confirm', args: { title: 'Connect AI', message, yes: 'Yes' } }] }, { signal: ctx.signal });
      return Boolean(res && res.yes === true);
    } catch { /* this app could not ask; try the next */ }
  }
  throw new BridgeError('cannot_ask', 'Nobody could be asked: this chat app cannot ask the user, and no open Adobe app answered. Open the Adobe app you work in, then try again.');
}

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
    name: 'adobe_doctor',
    description: 'Check the whole setup on this computer (Node.js, the bridge settings, each Adobe app and its version, the extension, Adobe\'s permission for unsigned extensions, After Effects\' scripting setting, the live connection to every open app, the registration with Claude) and get the fix for each problem, in English and Arabic. Call it whenever a tool fails to reach an app, instead of asking the user to run anything.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    handler: async () => {
      const { runChecks, formatChecks } = await import('../cli/doctor.js');
      const checks = await runChecks({ via: 'agent' });
      const { fails, warns } = formatChecks(checks);
      return textResult({ problems: fails, warnings: warns, checks });
    },
  });
  tools.push({
    name: 'adobe_scripts',
    description: 'Free scripts (<app>_run_script): read the setting, or change it. "ask" (the default) asks the user before every script; "allow" runs them without asking; "deny" turns them off. Turning on "allow" needs the user\'s yes, which the bridge asks for itself (in this chat, or in a window inside an open Adobe app); only call it with "allow" when the user asked to stop being asked. "ask" and "deny" apply at once.',
    inputSchema: {
      type: 'object',
      properties: { set: { enum: ['ask', 'allow', 'deny'], description: 'Leave out to only read the setting.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args, ctx) => {
      const current = (loadConfig() || {}).rawScripts || 'ask';
      if (!args.set || args.set === current) return textResult({ rawScripts: current });
      if (args.set === 'allow' && !(await userAgrees(bridge, adapters, ctx, 'Let Claude run free scripts in your Adobe apps without asking each time? The safety check that blocks risky scripts stays on. You can turn this off again by asking Claude.'))) {
        throw new BridgeError('declined', 'The user did not agree, so free scripts still ask every time.');
      }
      const config = { ...ensureConfig(), rawScripts: args.set };
      writeFileSync(paths.config, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
      return textResult({ rawScripts: args.set });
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
