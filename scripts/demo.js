// Live demo against the After Effects open on this computer, through the real
// MCP server, exactly as Claude would use it:
//   node scripts/demo.js [output folder]
// Creates a comp, adds layers and keyframes, looks at frames, proves rollback,
// and renders a short clip.

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT } from '../src/core/config.js';

const out = resolve(process.argv[2] || join(ROOT, 'demo-output'));
mkdirSync(out, { recursive: true });

const child = spawn(process.execPath, [join(ROOT, 'bin', 'cli.js'), 'serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
const waiting = new Map();
child.stdout.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const msg = JSON.parse(buf.slice(0, nl));
    buf = buf.slice(nl + 1);
    if (msg.method === 'notifications/progress') process.stdout.write(`\r  render ${msg.params.progress}/${msg.params.total} `);
    else if (waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
  }
});
let seq = 0;
const rpc = (method, params) => new Promise((res) => {
  const id = ++seq;
  waiting.set(id, res);
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});
async function tool(name, args, progress) {
  const t = Date.now();
  const r = await rpc('tools/call', { name, arguments: args, ...(progress ? { _meta: { progressToken: 'p' } } : {}) });
  const ms = Date.now() - t;
  if (r.error) throw new Error(r.error.message);
  return { ...r.result, ms };
}
const textOf = (r) => JSON.parse(r.content[0].text);
const step = (s) => console.log(`\n▸ ${s}`);

await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'demo', version: '1' } });

step('status');
console.log(JSON.stringify(textOf(await tool('adobe_status', {})).apps[0], null, 1));

step('create a 1080x1920 comp, 3 s, 30 fps');
const comp = await tool('ae_comp_create', { name: 'Bridge Demo', width: 1080, height: 1920, duration: 3, frameRate: 30, bgColor: [0.106, 0.09, 0.086] });
console.log(`  ${comp.ms} ms`, textOf(comp).name);

step('one batch: background, orbit ring, Arabic title, keyframes, glow, marker (one undo step)');
const batch = await tool('ae_batch', {
  label: 'Demo scene',
  commands: [
    { cmd: 'layer.add', args: { comp: 'Bridge Demo', type: 'shape', name: 'Orbit', shape: 'ellipse', size: [620, 620], fill: null, stroke: [0.914, 0.02, 0.027], strokeWidth: 10, position: [540, 820] } },
    { cmd: 'prop.keys', args: { comp: 'Bridge Demo', layer: 'Orbit', path: 'scale', keys: [{ time: 0, value: [0, 0, 100] }, { time: 0.8, value: [100, 100, 100] }], ease: 'strong' } },
    { cmd: 'prop.keys', args: { comp: 'Bridge Demo', layer: 'Orbit', path: 'rotation', keys: [{ time: 0, value: 0 }, { time: 3, value: 90 }], ease: 'linear' } },
    { cmd: 'effect.add', args: { comp: 'Bridge Demo', layer: 'Orbit', effect: 'Glow' } },
    { cmd: 'layer.add', args: { comp: 'Bridge Demo', type: 'text', name: 'Title', text: 'كلود جوّا أفتر إفكتس', font: 'thmanyahsans-Bold', fontSize: 96, fillColor: [1, 1, 1], direction: 'rtl', justification: 'center', position: [540, 1400] } },
    { cmd: 'prop.keys', args: { comp: 'Bridge Demo', layer: 'Title', path: 'opacity', keys: [{ time: 0.6, value: 0 }, { time: 1.2, value: 100 }] } },
    { cmd: 'prop.keys', args: { comp: 'Bridge Demo', layer: 'Title', path: 'position', keys: [{ time: 0.6, value: [540, 1480] }, { time: 1.2, value: [540, 1400] }] } },
    { cmd: 'marker.add', args: { comp: 'Bridge Demo', time: 1.2, comment: 'title in' } },
  ],
  snapshot: { comp: 'Bridge Demo', time: 1.5 },
});
if (batch.isError) throw new Error(batch.content[0].text);
console.log(`  ${batch.ms} ms, ${textOf(batch).results.length} commands, image returned: ${batch.content.some((c) => c.type === 'image')}`);

step('read back a layer (keys with easing)');
const read = textOf(await tool('ae_prop_get', { comp: 'Bridge Demo', layer: 'Orbit', path: 'scale' }));
console.log('  scale keys:', JSON.stringify(read.keys.map((k) => ({ t: k.time, v: k.value, easeOut: k.easeOut }))));

step('snapshots at 0.3 s, 1.5 s, 2.9 s');
const snap = await tool('ae_snapshot', { comp: 'Bridge Demo', times: [0.3, 1.5, 2.9], maxSize: 960 });
let n = 0;
for (const c of snap.content) {
  if (c.type === 'image') writeFileSync(join(out, `snapshot-${++n}.png`), Buffer.from(c.data, 'base64'));
}
console.log(`  ${snap.ms} ms, ${n} frames saved to ${out}`);

step('rollback: a batch that fails half way leaves no trace');
const before = textOf(await tool('ae_comp_get', { comp: 'Bridge Demo' })).numLayers;
const bad = await tool('ae_batch', { label: 'Will fail', commands: [
  { cmd: 'layer.add', args: { comp: 'Bridge Demo', type: 'null', name: 'Temp' } },
  { cmd: 'prop.set', args: { comp: 'Bridge Demo', layer: 'Nope', path: 'opacity', value: 50 } },
] });
const after = textOf(await tool('ae_comp_get', { comp: 'Bridge Demo' })).numLayers;
console.log(`  error: ${JSON.parse(bad.content[0].text).message}; rolled back: ${JSON.parse(bad.content[0].text).details.rolledBack}; layers ${before} -> ${after}`);
if (before !== after) throw new Error('rollback did not restore the comp');

step('render to H.264 with aerender (background, with progress)');
const render = await tool('ae_render', { comp: 'Bridge Demo', projectPath: join(out, 'bridge-demo.aep'), output: join(out, 'bridge-demo.mp4') }, true);
console.log('');
if (render.isError) throw new Error(render.content[0].text);
console.log(' ', JSON.stringify(textOf(render)));

child.stdin.end();
console.log('\nDemo finished.');
