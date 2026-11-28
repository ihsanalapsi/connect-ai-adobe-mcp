// Commands that steer the bridge from the terminal: stop, resume, mode, app, log.

import { createConnection } from 'node:net';
import { createRequire } from 'node:module';
import { writeFileSync, chmodSync } from 'node:fs';
import { ensureConfig, paths, readAnnouncements } from '../core/config.js';
import { setPaused, readActivity } from '../core/guard.js';
import { loadAdapters } from '../adapters/index.js';

const { clientHello, answerChallenge } = createRequire(import.meta.url)('../../panel/relay.cjs');

/** Tell every running panel to stop (or resume), as its monitor would. */
function tellPanels(type, token) {
  return Promise.all(readAnnouncements().map((a) => new Promise((resolve) => {
    const sock = createConnection({ host: '127.0.0.1', port: a.port });
    const hello = clientHello('monitor');
    let buf = '';
    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      sock.destroy();
      resolve(ok ? a.app : null);
    };
    sock.setEncoding('utf8');
    sock.setTimeout(2000, () => done(false));
    sock.on('error', () => done(false));
    sock.on('connect', () => sock.write(JSON.stringify(hello.msg) + '\n'));
    sock.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        let msg;
        try { msg = JSON.parse(buf.slice(0, nl)); } catch { return done(false); }
        buf = buf.slice(nl + 1);
        if (msg.type === 'challenge') {
          const reply = answerChallenge(token, hello.nonce, msg);
          if (!reply) return done(false); // not our relay
          sock.write(JSON.stringify(reply) + '\n');
        } else if (msg.type === 'welcome') {
          sock.write(JSON.stringify({ type }) + '\n');
          setTimeout(() => done(true), 150);
        } else {
          return done(false);
        }
      }
    });
  })));
}

function saveConfig(config) {
  writeFileSync(paths.config, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  try { chmodSync(paths.config, 0o600); } catch { /* windows */ }
}

export async function stop() {
  const config = ensureConfig();
  setPaused(true);
  const told = (await tellPanels('stop', config.token)).filter(Boolean);
  console.log('Stopped. Nothing runs in any Adobe app until you run: connect-ai-adobe-mcp resume');
  if (told.length) console.log(`Waiting commands were dropped in: ${told.join(', ')}`);
}

export async function resume() {
  const config = ensureConfig();
  setPaused(false);
  await tellPanels('resume', config.token);
  console.log('Resumed. The bridge works again.');
}

export function mode(value) {
  const config = ensureConfig();
  if (value !== 'read-only' && value !== 'full') {
    console.log(`Mode: ${config.mode === 'read-only' ? 'read-only' : 'full'}\nUsage: connect-ai-adobe-mcp mode read-only|full`);
    return;
  }
  config.mode = value;
  saveConfig(config);
  console.log(value === 'read-only'
    ? 'Read-only: Claude can read your projects and see images, but cannot change, save or export over anything.'
    : 'Full: Claude can read and change your projects (every batch can be taken back).');
}

export function app(id, value) {
  const config = ensureConfig();
  const ids = loadAdapters().map((a) => a.id);
  if (!ids.includes(id) || (value !== 'on' && value !== 'off')) {
    const apps = config.apps || {};
    console.log(ids.map((i) => `${i}: ${apps[i] === false ? 'off' : 'on'}`).join('\n'));
    console.log(`Usage: connect-ai-adobe-mcp app <${ids.join('|')}> on|off`);
    return;
  }
  config.apps = { ...(config.apps || {}), [id]: value === 'on' };
  saveConfig(config);
  console.log(`${id}: ${value}`);
}

export function log(n = 20) {
  const entries = readActivity(n);
  if (!entries.length) return console.log('No activity yet.');
  for (const e of entries) {
    const what = (e.commands || []).map((c) => c.cmd).join(', ');
    const status = e.ok ? 'ok' : `failed (${e.error})`;
    console.log(`${new Date(e.at).toLocaleString('sv-SE')}  ${e.app.padEnd(12)} ${status.padEnd(20)} ${e.label || ''} [${what}]${e.backup ? `  backup: ${e.backup}` : ''}`);
  }
}
