// Free scripts and setup checks from inside the chat: who is asked, in what
// order, and that nothing tells the user to open a terminal or edit a file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { readFileSync, writeFileSync } from 'node:fs';
import { tempHome } from './helpers.js';
import { ensureConfig, loadConfig, paths, cliCommand } from '../src/core/config.js';
import { createServer, userAgrees } from '../src/core/server.js';
import { loadAdapters } from '../src/adapters/index.js';
import { approveScript, runFreeScript } from '../src/adapters/cep.js';

tempHome();
const config = ensureConfig();
const adapters = loadAdapters();
const ai = adapters.find((a) => a.id === 'illustrator');

const setScripts = (value) => writeFileSync(paths.config, JSON.stringify({ ...loadConfig(), rawScripts: value }));
/** A chat app that supports elicitation and answers with `answer` (or fails with an RPC error). */
const chat = (answer) => {
  const asked = [];
  return {
    asked,
    server: {
      canElicit: true,
      request: async (method, params) => {
        asked.push({ method, params });
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
};
const rpcError = () => Object.assign(new Error('Method not found'), { rpcError: { code: -32601 } });

test('Windows commands name npx.cmd, which PowerShell\'s default policy lets run', () => {
  assert.equal(cliCommand('doctor', 'win32'), 'npx.cmd connect-ai-adobe-mcp doctor');
  assert.equal(cliCommand('doctor', 'darwin'), 'npx connect-ai-adobe-mcp doctor');
});

test('approval order: settings, then the chat app, then the Adobe app itself', async () => {
  setScripts('allow');
  assert.equal(await approveScript(ai, '1', config, {}), null, 'allow: no question');
  setScripts('deny');
  await assert.rejects(approveScript(ai, '1', config, chat({ action: 'accept', content: { approve: true } })), (e) => e.code === 'denied');
  setScripts('ask');

  const yes = chat({ action: 'accept', content: { approve: true } });
  assert.equal(await approveScript(ai, 'app.documents.length', config, yes), null, 'the chat said yes');
  assert.match(yes.asked[0].params.message, /app\.documents\.length/, 'the chat shows the whole script');

  await assert.rejects(approveScript(ai, '1', config, chat({ action: 'decline' })), (e) => e.code === 'declined');
  await assert.rejects(approveScript(ai, '1', config, chat(new Error('client did not answer elicitation/create in time'))), (e) => e.code === 'declined', 'no answer in time is a no, not a second question');
  assert.equal(await approveScript(ai, '1', config, chat(rpcError())), 'Illustrator', 'a chat that lists elicitation but cannot serve it: ask in the app');
  assert.equal(await approveScript(ai, '1', config, { server: { canElicit: false } }), 'Illustrator', 'no elicitation (Claude Desktop\'s Code tab): ask in the app');
  await assert.rejects(approveScript(ai, 'x'.repeat(20001), config, {}), (e) => e.code === 'script_too_long');
});

test('blocked scripts are refused before anyone is asked', async () => {
  const c = chat({ action: 'accept', content: { approve: true } });
  await assert.rejects(approveScript(ai, 'system.callSystem("whoami")', config, c), (e) => e.code === 'script_blocked');
  assert.equal(c.asked.length, 0);
});

test('a script asked in the app goes as its own command, so an older extension refuses it instead of running it', async () => {
  const sent = [];
  const result = await runFreeScript(ai, '1+1', config, { server: { canElicit: false } }, async (commands) => { sent.push(...commands); return [2]; });
  assert.equal(result, 2);
  assert.deepEqual(sent, [{ cmd: 'script.run_asking', args: { code: '1+1', app: 'Illustrator' } }]);

  const old = Object.assign(new Error('unknown command: script.run_asking'), { code: 'unknown_command' });
  await assert.rejects(runFreeScript(ai, '1', config, {}, async () => { throw old; }), (e) => e.code === 'update_needed' && /adobe_setup/.test(e.message));

  setScripts('allow');
  sent.length = 0;
  await runFreeScript(ai, '1', config, {}, async (commands) => { sent.push(...commands); return [1]; });
  assert.deepEqual(sent, [{ cmd: 'script.run', args: { code: '1' } }]);
  setScripts('ask');
});

test('when nobody can ask, the error sends the agent to the app\'s own tools, never to a settings file', async () => {
  const cannot = Object.assign(new Error('This app cannot show a question window.'), { code: 'cannot_ask' });
  await assert.rejects(runFreeScript(ai, '1', config, {}, async () => { throw cannot; }), (e) => {
    assert.equal(e.code, 'needs_approval');
    for (const tool of ['ai_shape_add', 'ai_path_add', 'ai_text_add', 'ai_batch']) assert.match(e.message, new RegExp(tool));
    assert.doesNotMatch(e.message, /config\.json|rawScripts|npx/);
    return true;
  });
});

// ---------- through the MCP server ----------
function client(server, onRequest = () => ({})) {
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
      if (msg.method && msg.id !== undefined) input.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: onRequest(msg) }) + '\n');
      else if (waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    }
  });
  let id = 0;
  return (method, params) => new Promise((resolve) => {
    const myId = ++id;
    waiting.set(myId, resolve);
    input.write(JSON.stringify({ jsonrpc: '2.0', id: myId, method, params }) + '\n');
  });
}

test('the instructions and tools point the agent to adobe_doctor, not to a terminal', async () => {
  const server = createServer({ adapters, config });
  const rpc = client(server);
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.match(init.result.instructions, /adobe_doctor/);
  assert.doesNotMatch(init.result.instructions, /npx|terminal command/);
  const names = (await rpc('tools/list', {})).result.tools.map((t) => t.name);
  for (const n of ['adobe_doctor', 'adobe_scripts']) assert.ok(names.includes(n), n);

  const doc = await rpc('tools/call', { name: 'adobe_doctor', arguments: {} });
  assert.equal(doc.result.isError, undefined);
  const { checks, problems } = doc.result.structuredContent;
  assert.ok(Array.isArray(checks) && checks.length > 0 && typeof problems === 'number');
  for (const c of checks) if (c.fix) assert.doesNotMatch(c.fix.en, /npx|Run:/, `fix for the agent: ${c.fix.en}`);
  server.bridge.close();
});

test('adobe_scripts: "allow" only after the user\'s yes; "ask" applies at once', async () => {
  setScripts('ask');
  // A chat that cannot ask and no Adobe app open: nothing changes.
  const lonely = createServer({ adapters: adapters.map((a) => ({ ...a, running: () => null })), config });
  const rpc1 = client(lonely);
  await rpc1('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  const refused = await rpc1('tools/call', { name: 'adobe_scripts', arguments: { set: 'allow' } });
  assert.equal(refused.result.isError, true);
  assert.equal(JSON.parse(refused.result.content[0].text).error, 'cannot_ask');
  assert.equal(loadConfig().rawScripts, 'ask');
  lonely.bridge.close();

  // A chat that asks: no, then yes.
  let say = false;
  const asked = [];
  const server = createServer({ adapters, config });
  const rpc = client(server, (msg) => { asked.push(msg); return { action: 'accept', content: { agree: say } }; });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: { elicitation: {} }, clientInfo: { name: 't', version: '1' } });
  const no = await rpc('tools/call', { name: 'adobe_scripts', arguments: { set: 'allow' } });
  assert.equal(no.result.isError, true);
  assert.equal(loadConfig().rawScripts, 'ask');
  say = true;
  const ok = await rpc('tools/call', { name: 'adobe_scripts', arguments: { set: 'allow' } });
  assert.equal(ok.result.structuredContent.rawScripts, 'allow');
  assert.equal(loadConfig().rawScripts, 'allow');
  assert.equal(asked.length, 2);
  assert.equal(asked[0].method, 'elicitation/create');
  assert.ok(loadConfig().token === config.token, 'the pairing token is kept');

  const back = await rpc('tools/call', { name: 'adobe_scripts', arguments: { set: 'ask' } });
  assert.equal(back.result.structuredContent.rawScripts, 'ask');
  assert.equal(asked.length, 2, 'going back to asking needs no question');
  const read = await rpc('tools/call', { name: 'adobe_scripts', arguments: {} });
  assert.equal(read.result.structuredContent.rawScripts, 'ask');
  server.bridge.close();
});

test('userAgrees asks in an open Adobe app when the chat cannot', async () => {
  const sent = [];
  const fakeBridge = { run: async (adapter, batch) => { sent.push([adapter.id, batch.commands[0]]); return [{ yes: true }]; } };
  const fakeApps = [{ id: 'photoshop', running: () => null }, { id: 'illustrator', running: () => ({ year: 2027 }) }];
  assert.equal(await userAgrees(fakeBridge, fakeApps, { server: { canElicit: false } }, 'Allow?'), true);
  assert.deepEqual(sent.map(([id, c]) => [id, c.cmd, c.args.message]), [['illustrator', 'user.confirm', 'Allow?']]);
});

test('README commands for Windows use npx.cmd', () => {
  for (const f of ['README.md', 'README.ar.md']) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(text, /npx\.cmd connect-ai-adobe-mcp/, f);
  }
});
