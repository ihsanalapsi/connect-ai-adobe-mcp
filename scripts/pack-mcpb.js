// Builds dist/connect-ai-adobe-mcp-<version>.mcpb: the one-click extension for
// Claude Desktop (a zip with manifest.json at its root). Needs the `zip` command.
//   node scripts/pack-mcpb.js
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from '../src/core/config.js';
import { createServer } from '../src/core/server.js';

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const stage = join(ROOT, 'dist', 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ['package.json', 'bin', 'src', 'hosts', 'panel', 'LICENSE', 'README.md', 'README.ar.md', 'SECURITY.md']) cpSync(join(ROOT, f), join(stage, f), { recursive: true });
cpSync(join(ROOT, 'assets', 'icon.png'), join(stage, 'icon.png'));

const firstSentence = (s) => s.replace(/^[^:]+: /, '').split(/(?<=\.)\s/)[0];
const server = createServer({ config: null });
const manifest = {
  manifest_version: '0.3',
  name: pkg.name,
  display_name: 'Connect AI for Adobe',
  version: pkg.version,
  description: 'Let Claude work inside After Effects, Premiere Pro, Photoshop and Illustrator on your computer.',
  long_description: [
    'Claude reads your project, builds and animates, edits sequences, lays out designs, looks at what it made and renders or exports, while you keep working in the same files.',
    'Every batch of changes is taken back if anything fails, a copy of your saved file is kept before the first change, and you can stop everything at any time.',
    'Arabic and other right-to-left text is set the right way. Free and open source (MIT); nothing leaves your computer.',
    'First use: ask Claude to set up the bridge (adobe_setup), then restart your Adobe apps.',
  ].join('\n\n'),
  author: { name: 'Ihsan Alapsi', email: 'hello@ihsanalapsi.dev', url: 'https://ihsanalapsi.dev' },
  homepage: 'https://github.com/ihsanalapsi/connect-ai-adobe-mcp',
  repository: { type: 'git', url: 'https://github.com/ihsanalapsi/connect-ai-adobe-mcp' },
  support: 'https://github.com/ihsanalapsi/connect-ai-adobe-mcp/issues',
  icon: 'icon.png',
  server: {
    type: 'node',
    entry_point: 'bin/cli.js',
    mcp_config: {
      command: 'node',
      args: ['${__dirname}/bin/cli.js', 'serve'],
      env: { CONNECT_AI_READ_ONLY: '${user_config.read_only}' },
    },
  },
  tools: server.tools.map((t) => ({ name: t.name, description: firstSentence(t.description) })),
  keywords: pkg.keywords,
  license: pkg.license,
  compatibility: { platforms: ['darwin', 'win32'], runtimes: { node: '>=20.0.0' } },
  user_config: {
    read_only: {
      type: 'boolean',
      title: 'Read-only',
      description: 'Claude can read your projects and look at images, but cannot change, save or export anything.',
      default: false,
      required: false,
    },
  },
};
server.bridge.close();
writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

const out = join(ROOT, 'dist', `${pkg.name}-${pkg.version}.mcpb`);
rmSync(out, { force: true });
execFileSync('zip', ['-qr', '-X', out, '.'], { cwd: stage });
rmSync(stage, { recursive: true, force: true });
console.log(out);
