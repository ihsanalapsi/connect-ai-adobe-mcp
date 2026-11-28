// A tiny MCP client that starts the bridge server, for the demo scripts.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { ROOT } from '../src/core/config.js';

export async function startClient() {
  const child = spawn(process.execPath, [join(ROOT, 'bin', 'cli.js'), 'serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  const waiting = new Map();
  child.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      if (msg.method === 'notifications/progress') process.stdout.write(`\r  progress ${msg.params.progress}/${msg.params.total}   `);
      else if (waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    }
  });
  let seq = 0;
  const rpc = (method, params) => new Promise((res) => {
    const id = ++seq;
    waiting.set(id, res);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'demo', version: '1' } });
  async function tool(name, args, progress) {
    const t = Date.now();
    const r = await rpc('tools/call', { name, arguments: args, ...(progress ? { _meta: { progressToken: 'p' } } : {}) });
    if (r.error) throw new Error(r.error.message);
    return { ...r.result, ms: Date.now() - t };
  }
  return { tool, close: () => child.stdin.end() };
}

export const textOf = (r) => JSON.parse(r.content[0].text);
export const step = (s) => console.log(`\n▸ ${s}`);
export function check(r) {
  if (r.isError) throw new Error(r.content[0].text);
  return r;
}
