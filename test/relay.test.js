// The panel's relay and the server's connection, talking over a real socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tempHome, require } from './helpers.js';
import { PanelConnection } from '../src/core/wire.js';
import { ROOT } from '../src/core/config.js';

tempHome();
const { createRelay, sameToken } = require(join(ROOT, 'panel', 'relay.cjs'));
const identity = { app: 'AEFT', appVersion: '27.0', bridge: '0.1.0' };

async function setup(evaluate) {
  const relay = createRelay({ token: 'secret', port: 47900 + Math.floor(Math.random() * 90), span: 10, identity, evaluate });
  const port = await relay.listen();
  return { relay, port };
}

test('tokens compare safely', () => {
  assert.equal(sameToken('a', 'a'), true);
  assert.equal(sameToken('a', 'b'), false);
  assert.equal(sameToken('', ''), false);
});

test('different tokens on the two sides never connect', async () => {
  const { relay, port } = await setup((p, done) => done('{"ok":true}'));
  const conn = new PanelConnection({ port, token: 'wrong', client: 't' });
  // The relay's proof does not match our token, so we stop before answering.
  await assert.rejects(conn.open(), (e) => e.code === 'impostor');
  await relay.close();
});

test('batches run one after another, in order', async () => {
  const order = [];
  const { relay, port } = await setup((payload, done) => {
    const p = JSON.parse(payload);
    order.push('start ' + p.label);
    setTimeout(() => { order.push('end ' + p.label); done(JSON.stringify({ ok: true, result: p.label })); }, 20);
  });
  const conn = new PanelConnection({ port, token: 'secret', client: 't' });
  const hello = await conn.open();
  assert.equal(hello.app, 'AEFT');
  const results = await Promise.all(['a', 'b', 'c'].map((label) => conn.run({ label, commands: [{ cmd: 'x' }] })));
  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.deepEqual(order, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  conn.close();
  await relay.close();
});

test('errors from the app come back with their code', async () => {
  const { relay, port } = await setup((p, done) => done(JSON.stringify({ ok: false, error: { code: 'not_found', message: 'layer not found: X', details: { index: 0 } } })));
  const conn = new PanelConnection({ port, token: 'secret', client: 't' });
  await conn.open();
  await assert.rejects(conn.run({ commands: [{ cmd: 'x' }] }), (e) => e.code === 'not_found' && e.details.index === 0);
  conn.close();
  await relay.close();
});

test('Stop drops waiting batches and pauses until Resume', async () => {
  let release;
  const { relay, port } = await setup((p, done) => { release = () => done('{"ok":true,"result":1}'); });
  const conn = new PanelConnection({ port, token: 'secret', client: 't' });
  await conn.open();
  const first = conn.run({ commands: [{ cmd: 'x' }] });
  const second = conn.run({ commands: [{ cmd: 'x' }] });
  await new Promise((r) => setTimeout(r, 30));
  relay.stop();
  await assert.rejects(second, (e) => e.code === 'stopped');
  release();
  assert.equal(await first, 1);
  await assert.rejects(conn.run({ commands: [{ cmd: 'x' }] }), (e) => e.code === 'paused');
  relay.resume();
  const ok = conn.run({ commands: [{ cmd: 'x' }] });
  await new Promise((r) => setTimeout(r, 20));
  release();
  assert.equal(await ok, 1);
  conn.close();
  await relay.close();
});

test('a cancelled batch that has not started never runs', async () => {
  let runs = 0;
  let release;
  const { relay, port } = await setup((p, done) => { runs++; release = () => done('{"ok":true,"result":1}'); });
  const conn = new PanelConnection({ port, token: 'secret', client: 't' });
  await conn.open();
  const first = conn.run({ commands: [{ cmd: 'x' }] });
  const ctl = new AbortController();
  const second = conn.run({ commands: [{ cmd: 'x' }] }, { signal: ctl.signal });
  await new Promise((r) => setTimeout(r, 20));
  ctl.abort();
  await assert.rejects(second, (e) => e.code === 'cancelled');
  await new Promise((r) => setTimeout(r, 20)); // let the cancel reach the panel
  release();
  await first;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(runs, 1);
  conn.close();
  await relay.close();
});

test('a monitor sees the work and can press Stop', async () => {
  let release;
  const { relay, port } = await setup((p, done) => { release = () => done('{"ok":true,"result":1}'); });
  const net = await import('node:net');
  const events = [];
  const mon = net.createConnection({ host: '127.0.0.1', port });
  mon.setEncoding('utf8');
  let buf = '';
  mon.on('data', (d) => { buf += d; let nl; while ((nl = buf.indexOf('\n')) >= 0) { events.push(JSON.parse(buf.slice(0, nl))); buf = buf.slice(nl + 1); } });
  await new Promise((r) => mon.on('connect', r));
  const { clientHello, answerChallenge } = require(join(ROOT, 'panel', 'relay.cjs'));
  const hello = clientHello('monitor');
  mon.write(JSON.stringify(hello.msg) + '\n');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(events[0].type, 'challenge');
  mon.write(JSON.stringify(answerChallenge('secret', hello.nonce, events[0])) + '\n');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(events[1].type, 'welcome');
  const conn = new PanelConnection({ port, token: 'secret', client: 't' });
  await conn.open();
  const first = conn.run({ label: 'one', commands: [{ cmd: 'x' }] });
  const second = conn.run({ label: 'two', commands: [{ cmd: 'x' }] });
  await new Promise((r) => setTimeout(r, 30));
  mon.write('{"type":"stop"}\n');
  await assert.rejects(second, (e) => e.code === 'stopped');
  release();
  await first;
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(events.some((e) => e.type === 'ui' && e.kind === 'start' && e.label === 'one'));
  assert.ok(events.some((e) => e.type === 'ui' && e.kind === 'queue' && e.paused === true));
  assert.equal(relay.paused, true);
  mon.destroy();
  conn.close();
  await relay.close();
});

test('login never sends the token, and a fake relay gets nothing', async () => {
  const net = await import('node:net');
  const seen = [];
  // A program squatting on the port: it records whatever it is sent and bluffs a challenge.
  const fake = net.createServer((sock) => {
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      seen.push(d);
      if (seen.length === 1) sock.write(JSON.stringify({ type: 'challenge', nonce: 'ab'.repeat(16), proof: '0'.repeat(64) }) + '\n');
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const conn = new PanelConnection({ port: fake.address().port, token: 'secret', client: 't' });
  await assert.rejects(conn.open(), (e) => e.code === 'impostor');
  assert.equal(seen.length, 1);
  assert.ok(!seen.join('').includes('secret'));
  await new Promise((r) => fake.close(r));
});

test('before login, long messages and crowds are cut off', async () => {
  const { relay, port } = await setup((p, done) => done('{"ok":true}'));
  const net = await import('node:net');
  const sock = net.createConnection({ host: '127.0.0.1', port });
  await new Promise((r) => sock.on('connect', r));
  const closed = new Promise((r) => sock.on('close', r));
  sock.write('x'.repeat(10000));
  await closed;
  await relay.close();
});
