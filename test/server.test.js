// The MCP server end to end: Claude's side over streams, a fake panel over a socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { tempHome, require } from './helpers.js';
import { ROOT, ensureConfig, paths } from '../src/core/config.js';
import { createServer } from '../src/core/server.js';
import { loadAdapters } from '../src/adapters/index.js';
import { detectInstalls } from '../src/adapters/aftereffects/install.js';

tempHome();
const config = ensureConfig();
const { createRelay } = require(join(ROOT, 'panel', 'relay.cjs'));

function client(server) {
  const input = new PassThrough();
  const output = new PassThrough();
  server.connect(input, output);
  let buf = '';
  const waiting = new Map();
  output.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      if (waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    }
  });
  let id = 0;
  return (method, params) => new Promise((resolve) => {
    const myId = ++id;
    waiting.set(myId, resolve);
    input.write(JSON.stringify({ jsonrpc: '2.0', id: myId, method, params }) + '\n');
  });
}

test('initialize, list tools and call one through a panel', async () => {
  const seen = [];
  const relay = createRelay({
    token: config.token, port: 47800, span: 10,
    identity: { app: 'AEFT', appVersion: '27.0', bridge: '0.1.0' },
    evaluate: (payload, done) => {
      const p = JSON.parse(payload);
      seen.push(p);
      done(JSON.stringify({ ok: true, result: p.commands.map((c) => ({ echoed: c.cmd })) }));
    },
  });
  const port = await relay.listen();
  mkdirSync(paths.run, { recursive: true });
  writeFileSync(join(paths.run, 'AEFT.json'), JSON.stringify({ app: 'AEFT', port, started: Date.now() }));

  const server = createServer({ adapters: loadAdapters(), config });
  const rpc = client(server);

  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'connect-ai-adobe-mcp');
  assert.equal(init.result.protocolVersion, '2025-06-18');

  const list = await rpc('tools/list', {});
  const names = list.result.tools.map((t) => t.name);
  for (const n of ['adobe_status', 'ae_batch', 'ae_snapshot', 'ae_render', 'ae_run_script', 'ae_comp_create', 'ae_prop_keys', 'ae_layer_read', 'pr_batch', 'pr_snapshot', 'pr_export', 'pr_clip_keys', 'pr_run_script', 'ps_batch', 'ps_snapshot', 'ps_layer_add', 'ai_batch', 'ai_snapshot', 'ai_text_add']) assert.ok(names.includes(n), n);
  assert.equal(new Set(names).size, names.length, 'tool names are unique');

  const call = await rpc('tools/call', { name: 'ae_batch', arguments: { label: 'Two', commands: [{ cmd: 'comp.create', args: { name: 'X' } }, { cmd: 'layer.add', args: { type: 'null' } }] } });
  assert.equal(call.result.isError, undefined);
  assert.deepEqual(call.result.structuredContent.results, [{ echoed: 'comp.create' }, { echoed: 'layer.add' }]);
  assert.ok(seen.some((b) => b.label === 'Two'), 'the batch reached the app with its label');

  const bad = await rpc('tools/call', { name: 'ae_batch', arguments: { commands: [{ cmd: 'script.run', args: { code: '1' } }] } });
  assert.equal(bad.result.isError, true, 'free scripts cannot sneak in through ae_batch');

  const unknown = await rpc('nope/nope', {});
  assert.equal(unknown.error.code, -32601);

  server.bridge.close();
  await relay.close();
});

test('After Effects installs are found by folder name', () => {
  const root = mkdtempSync(join(tmpdir(), 'acb-apps-'));
  for (const y of ['2023', '2027']) {
    mkdirSync(join(root, `Adobe After Effects ${y}`, `Adobe After Effects ${y}.app`, 'Contents'), { recursive: true });
    writeFileSync(join(root, `Adobe After Effects ${y}`, 'aerender'), '');
  }
  mkdirSync(join(root, 'Adobe Premiere Pro 2027'));
  const found = detectInstalls({ platform: 'darwin', roots: [root] });
  assert.deepEqual(found.map((f) => [f.year, f.supported]), [[2027, true], [2023, false]]);
  assert.ok(found[0].aerender.endsWith('aerender'));
});

test('guard: stop switch, read-only mode, apps switched off, risky scripts, activity log', async () => {
  const { enforce, setPaused, checkScript, readActivity, logActivity } = await import('../src/core/guard.js');
  const [ae] = loadAdapters();
  const write = { commands: [{ cmd: 'layer.add', args: { type: 'null' } }] };
  const read = { commands: [{ cmd: 'comp.get', args: {} }] };
  assert.equal(enforce(ae, write, {}), true);
  assert.equal(enforce(ae, read, {}), false);
  assert.throws(() => enforce(ae, write, { mode: 'read-only' }), (e) => e.code === 'read_only');
  assert.equal(enforce(ae, read, { mode: 'read-only' }), false);
  assert.throws(() => enforce(ae, read, { apps: { aftereffects: false } }), (e) => e.code === 'app_off');
  setPaused(true);
  assert.throws(() => enforce(ae, read, {}), (e) => e.code === 'paused');
  setPaused(false);
  assert.throws(() => enforce(ae, { commands: [{ cmd: 'script.run', args: { code: 'system.callSystem("ls")' } }] }, {}), (e) => e.code === 'script_blocked');
  assert.equal(checkScript('var f = new File(p); f.remove()', {}), 'deletes, renames or moves files on disk');
  assert.equal(checkScript('comp.layer(1).remove()', {}), null);
  assert.equal(checkScript('system.callSystem("ls")', { scriptGuard: false }), null);
  logActivity({ app: 'aftereffects', label: 'test', ok: true });
  assert.equal(readActivity(5).at(-1).label, 'test');
});

test('review fixes: exports in read-only, expressions, scripts without a way to ask', async () => {
  const { enforce } = await import('../src/core/guard.js');
  const { approveScript } = await import('../src/adapters/cep.js');
  const adapters = loadAdapters();
  const ps = adapters.find((a) => a.id === 'photoshop');
  const ae = adapters.find((a) => a.id === 'aftereffects');
  // An export over the user's files is a write; the bridge's own snapshot is not.
  assert.throws(() => enforce(ps, { commands: [{ cmd: 'export', args: { path: '/tmp/report.png' } }] }, { mode: 'read-only' }), (e) => e.code === 'read_only');
  assert.equal(enforce(ps, { commands: [{ cmd: 'export', args: { path: join(paths.snapshots, 'x.png') } }] }, { mode: 'read-only' }), false);
  assert.throws(() => enforce(ps, { commands: [{ cmd: 'export', args: { path: join(paths.snapshots, '..', 'config.json') } }] }, { mode: 'read-only' }), (e) => e.code === 'read_only');
  // Expressions that reach outside After Effects are refused.
  assert.throws(() => enforce(ae, { commands: [{ cmd: 'prop.expression', args: { layer: 1, path: 'opacity', expression: 'system.callSystem("x")' } }] }, {}), (e) => e.code === 'script_blocked');
  assert.equal(enforce(ae, { commands: [{ cmd: 'prop.expression', args: { layer: 1, path: 'opacity', expression: 'wiggle(2, 20)' } }] }, {}), true);
  // Bypasses the review found.
  for (const code of ['system["callSystem"]("x")', '$.evalFile(f)', 'File(p)["remove"]()', 'var f = File("~/.zshrc"); f.open("a")']) {
    assert.throws(() => enforce(ae, { commands: [{ cmd: 'script.run', args: { code } }] }, {}), (e) => e.code === 'script_blocked', code);
  }
  // No way to ask the user: refused unless the settings allow it.
  await assert.rejects(approveScript(ps, '1', {}, { server: { canElicit: false } }), (e) => e.code === 'needs_approval');
});
