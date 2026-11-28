// Renders assets/icon.svg (Claude's mark and Adobe's mark inside our red orbit)
// to assets/icon.png at 512x512. Uses macOS Quick Look (qlmanage).
//   node scripts/make-icon.js
import { execFileSync } from 'node:child_process';
import { renameSync, mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../src/core/config.js';

const work = mkdtempSync(join(tmpdir(), 'icon-'));
copyFileSync(join(ROOT, 'assets', 'icon.svg'), join(work, 'icon.svg'));
execFileSync('qlmanage', ['-t', '-s', '512', '-o', work, join(work, 'icon.svg')], { stdio: 'ignore' });
renameSync(join(work, 'icon.svg.png'), join(ROOT, 'assets', 'icon.png'));
console.log('assets/icon.png');
