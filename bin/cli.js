#!/usr/bin/env node
// connect-ai-adobe-mcp command line.

import { readVersion } from '../src/core/config.js';

const HELP = `connect-ai-adobe-mcp ${readVersion()}

Usage:
  connect-ai-adobe-mcp install     Set everything up (panel, permissions, Claude Code / Claude Desktop)
  connect-ai-adobe-mcp doctor      Check the setup and explain what is missing
  connect-ai-adobe-mcp status      Show the live connection to each Adobe app
  connect-ai-adobe-mcp serve       Run the MCP server on stdin/stdout (what Claude starts)
  connect-ai-adobe-mcp uninstall   Remove the panel and the registrations
  connect-ai-adobe-mcp stop        Stop the bridge in every app right now
  connect-ai-adobe-mcp resume      Let it work again
  connect-ai-adobe-mcp mode read-only|full   Read and look only, or read and change
  connect-ai-adobe-mcp app <name> on|off     Switch one app on or off for the bridge
  connect-ai-adobe-mcp log [n]     The last n things Claude did (default 20)

Options:
  --lang en|ar|both   Language of the messages (default: en)
  --no-claude-code    install: do not register with Claude Code
  --no-desktop        install: do not register with Claude Desktop
`;

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith('-')) || 'help';
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const lang = opt('--lang', process.env.CONNECT_AI_LANG || 'en');

async function main() {
  switch (cmd) {
    case 'serve': {
      const { createServer } = await import('../src/core/server.js');
      const server = createServer();
      await server.connect();
      server.bridge.close();
      break;
    }
    case 'install': {
      const { install } = await import('../src/cli/install.js');
      await install({ lang, claudeCode: !flag('--no-claude-code'), desktop: !flag('--no-desktop') });
      const { runChecks, formatChecks } = await import('../src/cli/doctor.js');
      console.log('');
      console.log(formatChecks(await runChecks(), lang).text);
      break;
    }
    case 'doctor': {
      const { runChecks, formatChecks } = await import('../src/cli/doctor.js');
      const { text, fails } = formatChecks(await runChecks(), lang);
      console.log(text);
      process.exitCode = fails ? 1 : 0;
      break;
    }
    case 'status': {
      const { Bridge } = await import('../src/core/bridge.js');
      const { loadAdapters } = await import('../src/adapters/index.js');
      const bridge = new Bridge({ adapters: loadAdapters() });
      console.log(JSON.stringify(await bridge.status(), null, 2));
      bridge.close();
      break;
    }
    case 'uninstall': {
      const { uninstall } = await import('../src/cli/install.js');
      uninstall({ lang });
      break;
    }
    case 'stop':
    case 'resume':
    case 'mode':
    case 'app':
    case 'log': {
      const control = await import('../src/cli/control.js');
      const rest = argv.filter((a) => !a.startsWith('-')).slice(1);
      if (cmd === 'mode') control.mode(rest[0]);
      else if (cmd === 'app') control.app(rest[0], rest[1]);
      else if (cmd === 'log') control.log(Number(rest[0]) || 20);
      else await control[cmd]();
      break;
    }
    case 'version':
    case '--version':
      console.log(readVersion());
      break;
    default:
      console.log(HELP);
  }
}

main().catch((err) => {
  console.error(err && err.stack || err);
  process.exit(1);
});
