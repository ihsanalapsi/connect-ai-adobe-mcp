// Live demo against the Premiere Pro open on this computer, through the MCP server:
//   node scripts/demo-premiere.js [output folder]
// Needs a video to edit: by default the After Effects demo render (run scripts/demo.js first).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT } from '../src/core/config.js';
import { startClient, textOf, step, check } from './mcp-client.js';

const out = resolve(process.argv[2] || join(ROOT, 'demo-output', 'premiere'));
const video = resolve(process.argv[3] || join(ROOT, 'demo-output', 'bridge-demo.mp4'));
const still = resolve(process.argv[4] || join(ROOT, 'demo-output', 'snapshot-2.png'));
if (!existsSync(video)) throw new Error(`no video to edit at ${video}; run scripts/demo.js first`);
mkdirSync(out, { recursive: true });
const { tool, close } = await startClient();

step('new project, import a video and a still');
const project = join(out, `edit-${Date.now()}.prproj`);
check(await tool('pr_batch', { label: 'Set up', commands: [
  { cmd: 'project.new', args: { path: project } },
  { cmd: 'footage.import', args: { paths: [video, still] } },
] }));

step('one batch: sequence from the clip, still on V2, scale keys, opacity, blur, dissolve, marker');
const r = check(await tool('pr_batch', { label: 'First cut', commands: [
  { cmd: 'sequence.create', args: { name: 'First cut', items: ['bridge-demo.mp4'] } },
  { cmd: 'clip.insert', args: { item: 'snapshot-2.png', track: 2, time: 1, mode: 'overwrite' } },
  { cmd: 'clip.set', args: { track: 2, clip: 1, end: 2.5 } },
  { cmd: 'clip.keys', args: { clip: 1, component: 'Motion', property: 'Scale', keys: [{ time: 0, value: 100 }, { time: 3, value: 115 }] } },
  { cmd: 'clip.set_prop', args: { track: 2, clip: 1, component: 'Opacity', property: 'Opacity', value: 35 } },
  { cmd: 'effect.add', args: { track: 2, clip: 1, effect: 'Gaussian Blur' } },
  { cmd: 'transition.add', args: { track: 2, clip: 1, at: 'end', transition: 'Cross Dissolve' } },
  { cmd: 'marker.add', args: { time: 1, name: 'overlay in' } },
], snapshot: { time: 1.5 } }));
console.log(`  ${r.ms} ms, image returned: ${r.content.some((c) => c.type === 'image')}`);

step('read the sequence back');
const seq = textOf(check(await tool('pr_sequence_get', {})));
console.log('  ', JSON.stringify({ end: seq.end, V1: seq.video[0].clips, V2: seq.video[1].clips, markers: seq.markers }));

step('snapshots at 0.5 s and 2 s');
const snap = check(await tool('pr_snapshot', { times: [0.5, 2], maxSize: 960 }));
let n = 0;
for (const c of snap.content) if (c.type === 'image') writeFileSync(join(out, `frame-${++n}.png`), Buffer.from(c.data, 'base64'));
console.log(`  ${snap.ms} ms, ${n} frames saved`);

step('rollback: a batch that fails half way leaves no trace');
const before = textOf(await tool('pr_sequence_get', {}));
const bad = await tool('pr_batch', { label: 'Will fail', commands: [
  { cmd: 'marker.add', args: { time: 2, name: 'temp' } },
  { cmd: 'clip.insert', args: { item: 'snapshot-2.png', track: 3, time: 0 } },
  { cmd: 'clip.set_prop', args: { track: 1, clip: 1, component: 'Nope', property: 'x', value: 1 } },
] });
const after = textOf(await tool('pr_sequence_get', {}));
const e = JSON.parse(bad.content[0].text);
console.log(`  error: ${e.message}; rolled back: ${e.details.rolledBack}; markers ${before.markers.length} -> ${after.markers.length}; V3 clips ${before.video[2].clips.length} -> ${after.video[2].clips.length}`);
if (after.markers.length !== before.markers.length || after.video[2].clips.length !== before.video[2].clips.length) throw new Error('rollback did not restore the sequence');

step('save and export H.264');
check(await tool('pr_project_save', {}));
const ex = check(await tool('pr_export', { output: join(out, 'first-cut.mp4') }));
console.log(' ', JSON.stringify(textOf(ex)));
close();
console.log('\nDemo finished.');
