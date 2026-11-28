// Arabic check in After Effects, Photoshop and Illustrator, through the MCP server:
// mixed Arabic + English + digits, no "direction" given (the bridge detects it),
// and a second line with Arabic-Indic digits.
//   node scripts/demo-arabic.js [output folder]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT } from '../src/core/config.js';
import { startClient, textOf, step, check } from './mcp-client.js';

const out = resolve(process.argv[2] || join(ROOT, 'demo-output', 'arabic'));
mkdirSync(out, { recursive: true });
const { tool, close } = await startClient();
const COMP = `Arabic check ${Date.now() % 100000}`;
const LINE1 = 'النسخة 2 من Connect AI جاهزة';
const LINE2 = 'خصم 30% لأول 100 شخص';
const save = (name, r) => {
  const img = r.content.find((c) => c.type === 'image');
  if (img) writeFileSync(join(out, name), Buffer.from(img.data, 'base64'));
};

step('fonts that write Arabic');
const fonts = textOf(check(await tool('adobe_fonts', { arabic: true, filter: 'thmanyah' }))).families;
console.log('  ', fonts.map((f) => `${f.family}: ${f.styles.length} styles`).join(' · '));
const font = 'thmanyahsans-Bold';

step('After Effects');
const ae = check(await tool('ae_batch', { label: 'Arabic check', commands: [
  { cmd: 'comp.create', args: { name: COMP, width: 1080, height: 1080, duration: 2, bgColor: [0.106, 0.09, 0.086] } },
  { cmd: 'layer.add', args: { comp: COMP, type: 'text', text: LINE1, font, fontSize: 72, fillColor: [1, 1, 1], justification: 'center', position: [540, 480] } },
  { cmd: 'layer.add', args: { comp: COMP, type: 'text', text: LINE2, font, fontSize: 64, fillColor: [1, 0.23, 0.27], digits: 'arabic', justification: 'center', position: [540, 640] } },
], snapshot: { comp: COMP, time: 0 } }));
save('aftereffects.png', ae);
console.log('  ok');

step('Photoshop');
const ps = check(await tool('ps_batch', { label: 'Arabic check', commands: [
  { cmd: 'doc.new', args: { width: 1080, height: 1080, background: [0.106, 0.09, 0.086], name: 'arabic-check' } },
  { cmd: 'layer.add', args: { type: 'text', text: LINE1, x: 540, y: 500, font, size: 72, color: [1, 1, 1], justification: 'center' } },
  { cmd: 'layer.add', args: { type: 'text', text: LINE2, x: 540, y: 660, font, size: 64, color: [1, 0.23, 0.27], justification: 'center', digits: 'arabic' } },
], snapshot: true }));
save('photoshop.png', ps);
console.log('  ok');

step('Illustrator');
const ai = check(await tool('ai_batch', { label: 'Arabic check', commands: [
  { cmd: 'doc.new', args: { width: 1080, height: 1080, background: [0.106, 0.09, 0.086] } },
  { cmd: 'text.add', args: { text: LINE1, x: 540, y: 420, font, size: 72, fill: [1, 1, 1], justification: 'center' } },
  { cmd: 'text.add', args: { text: LINE2, x: 540, y: 600, font, size: 64, fill: [1, 0.23, 0.27], justification: 'center', digits: 'arabic' } },
], snapshot: true }));
save('illustrator.png', ai);
console.log('  ok');
close();
console.log(`\nImages in ${out}`);
