// Live demo against the Photoshop open on this computer, through the MCP server:
//   node scripts/demo-photoshop.js [output folder] [image to place]
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT } from '../src/core/config.js';
import { startClient, textOf, step, check } from './mcp-client.js';

const out = resolve(process.argv[2] || join(ROOT, 'demo-output', 'photoshop'));
const image = resolve(process.argv[3] || join(ROOT, 'demo-output', 'illustrator', 'poster-export.png'));
mkdirSync(out, { recursive: true });
const { tool, close } = await startClient();

step('one batch: 1080x1080 document, red ring, soft glow, Arabic title');
const r = check(await tool('ps_batch', { label: 'Post', commands: [
  { cmd: 'doc.new', args: { width: 1080, height: 1080, background: [0.106, 0.09, 0.086], name: 'bridge-post' } },
  { cmd: 'layer.add', args: { type: 'ellipse', name: 'Glow', x: 290, y: 190, width: 500, height: 500, color: [0.914, 0.02, 0.027], opacity: 60 } },
  { cmd: 'filter.apply', args: { layer: 'Glow', filter: 'gaussianBlur', radius: 90 } },
  { cmd: 'layer.add', args: { type: 'ellipse', name: 'Ring', x: 290, y: 190, width: 500, height: 500, stroke: [0.914, 0.02, 0.027], strokeWidth: 10 } },
  { cmd: 'layer.add', args: { type: 'text', name: 'Title', text: 'كلود جوّا فوتوشوب', x: 540, y: 850, font: 'thmanyahsans-Bold', size: 88, color: [1, 1, 1], justification: 'center', direction: 'rtl' } },
], snapshot: true }));
console.log(`  ${r.ms} ms, image returned: ${r.content.some((c) => c.type === 'image')}`);
const img = r.content.find((c) => c.type === 'image');
if (img) writeFileSync(join(out, 'post.png'), Buffer.from(img.data, 'base64'));

step('read the layers back');
console.log('  ', JSON.stringify(textOf(check(await tool('ps_layers_list', {}))).map((l) => ({ name: l.name, kind: l.kind, box: l.box, opacity: l.opacity }))));

if (existsSync(image)) {
  step('place an image as a smart object, small, bottom right');
  check(await tool('ps_image_place', { path: image, x: 860, y: 860, width: 180, name: 'Poster' }));
}

step('rollback: a batch that fails half way leaves no trace');
const before = textOf(check(await tool('ps_layers_list', {}))).length;
const bad = await tool('ps_batch', { commands: [
  { cmd: 'layer.add', args: { type: 'rect', x: 0, y: 0, width: 100, color: [1, 1, 1] } },
  { cmd: 'layer.set', args: { layer: 'Title', opacity: 10 } },
  { cmd: 'layer.set', args: { layer: 'Nope', opacity: 10 } },
] });
const layersAfter = textOf(check(await tool('ps_layers_list', {})));
const e = JSON.parse(bad.content[0].text);
const title = layersAfter.find((l) => l.name === 'Title');
console.log(`  error: ${e.message}; rolled back: ${e.details.rolledBack}; layers ${before} -> ${layersAfter.length}; title opacity ${title.opacity}`);
if (before !== layersAfter.length || title.opacity !== 100) throw new Error('rollback did not restore the document');

step('save PSD and export PNG');
check(await tool('ps_doc_save', { path: join(out, 'bridge-post.psd') }));
check(await tool('ps_export', { path: join(out, 'bridge-post.png') }));
const snap = check(await tool('ps_snapshot', {}));
writeFileSync(join(out, 'final.png'), Buffer.from(snap.content.find((c) => c.type === 'image').data, 'base64'));
close();
console.log('\nDemo finished.');
