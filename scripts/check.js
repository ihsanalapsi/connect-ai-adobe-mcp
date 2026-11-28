// Syntax check for every source file (no build step needed).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const skip = new Set(['node_modules', '.git']);
let n = 0;
function walk(dir) {
  for (const f of readdirSync(dir)) {
    if (skip.has(f)) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    const ext = extname(p);
    if (ext === '.js' || ext === '.cjs') { execFileSync(process.execPath, ['--check', p]); n++; }
    if (ext === '.jsx') {
      const src = readFileSync(p, 'utf8');
      new Function(src); // ExtendScript is ES3, a subset JS can parse
      // Plain ASCII only: some apps read script files in the system encoding.
      if (/[^\x00-\x7f]/.test(src)) throw new Error(`non-ASCII character in ${p}`);
      n++;
    }
    if (ext === '.xml' && !/<\/ExtensionManifest>\s*$/.test(readFileSync(p, 'utf8'))) throw new Error(`broken manifest: ${p}`);
  }
}
walk(root);

// One version everywhere: package.json is the source.
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const mustMatch = {
  'panel/CSXS/manifest.xml': /Version="(\d+\.\d+\.\d+)"/g,
  'hosts/common/core.jsx': /version: '(\d+\.\d+\.\d+)'/g,
  'panel/panel.js': /var version = '(\d+\.\d+\.\d+)'/g,
  '.claude-plugin/plugin.json': /"version": "(\d+\.\d+\.\d+)"/g,
  '.claude-plugin/marketplace.json': /"version": "(\d+\.\d+\.\d+)"/g,
};
for (const [file, re] of Object.entries(mustMatch)) {
  for (const m of readFileSync(join(root, file), 'utf8').matchAll(re)) {
    if (m[1] !== version && !(file.endsWith('.xml') && m[1] === '7.0')) throw new Error(`${file} says ${m[1]}, package.json says ${version}`);
  }
}
console.log(`checked ${n} files, version ${version} everywhere`);
