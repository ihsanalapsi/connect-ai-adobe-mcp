// Live demo against the Illustrator open on this computer, through the MCP server:
//   node scripts/demo-illustrator.js [output folder]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT } from '../src/core/config.js';
import { startClient, textOf, step, check } from './mcp-client.js';

const out = resolve(process.argv[2] || join(ROOT, 'demo-output', 'illustrator'));
mkdirSync(out, { recursive: true });
const { tool, close } = await startClient();

step('one batch: 1080x1350 document, orbit ring, star, Arabic title, caption');
const r = check(await tool('ai_batch', { label: 'Poster', commands: [
  { cmd: 'doc.new', args: { width: 1080, height: 1350, background: [0.106, 0.09, 0.086] } },
  { cmd: 'shape.add', args: { shape: 'ellipse', x: 240, y: 250, width: 600, height: 600, fill: null, stroke: [0.914, 0.02, 0.027], strokeWidth: 10, name: 'Orbit' } },
  { cmd: 'shape.add', args: { shape: 'star', x: 500, y: 520, width: 80, points: 5, fill: [1, 0.23, 0.27], name: 'Star' } },
  { cmd: 'text.add', args: { text: 'كلود جوّا إليستريتور', x: 540, y: 960, font: 'thmanyahsans-Bold', size: 84, fill: [1, 1, 1], direction: 'rtl', justification: 'center', name: 'Title' } },
  { cmd: 'text.add', args: { text: 'connect-ai-adobe-mcp', x: 540, y: 1110, size: 30, fill: [0.72, 0.67, 0.66], justification: 'center', name: 'Caption' } },
], snapshot: true }));
console.log(`  ${r.ms} ms, image returned: ${r.content.some((c) => c.type === 'image')}`);
const img = r.content.find((c) => c.type === 'image');
if (img) writeFileSync(join(out, 'poster.png'), Buffer.from(img.data, 'base64'));

step('read the items back');
console.log('  ', JSON.stringify(textOf(check(await tool('ai_doc_items', {}))).map((i) => ({ name: i.name, type: i.type, box: i.box }))));

step('move and recolor the star (one batch)');
check(await tool('ai_batch', { commands: [{ cmd: 'item.set', args: { item: 'Star', x: 760, y: 300, rotate: 15, fill: [0.91, 0.02, 0.03] } }] }));

step('rollback: a batch that fails half way leaves no trace');
const before = textOf(check(await tool('ai_doc_info', {}))).items;
const bad = await tool('ai_batch', { commands: [
  { cmd: 'shape.add', args: { shape: 'rect', x: 0, y: 0, width: 50 } },
  { cmd: 'item.remove', args: { item: 'Caption' } },
  { cmd: 'item.set', args: { item: 'Nope', x: 1 } },
] });
const after = textOf(check(await tool('ai_doc_info', {}))).items;
const e = JSON.parse(bad.content[0].text);
console.log(`  error: ${e.message}; rolled back: ${e.details.rolledBack}; items ${before} -> ${after}`);
if (before !== after) throw new Error('rollback did not restore the document');

step('export PNG and SVG, save .ai');
check(await tool('ai_export', { path: join(out, 'poster-export.png') }));
check(await tool('ai_export', { path: join(out, 'poster.svg') }));
check(await tool('ai_doc_save', { path: join(out, 'poster.ai') }));
const snap = check(await tool('ai_snapshot', {}));
writeFileSync(join(out, 'poster-final.png'), Buffer.from(snap.content.find((c) => c.type === 'image').data, 'base64'));
close();
console.log('\nDemo finished.');
