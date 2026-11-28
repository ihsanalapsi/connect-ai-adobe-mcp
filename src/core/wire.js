// The wire between the MCP server and the panel inside the Adobe app:
// one TCP socket on 127.0.0.1, one JSON object per line, both directions.
//
//   server -> panel  {"type":"hello","nonce":"…","role":"client"}
//   panel  -> server {"type":"challenge","nonce":"…","proof":"…"}   (the panel proves it knows the token)
//   server -> panel  {"type":"auth","proof":"…"}                    (and so does the server)
//   panel  -> server {"type":"welcome","app":"AEFT","appVersion":"27.0","bridge":"0.1.0"}
//   server -> panel  {"type":"batch","id":"7","label":"…","commands":[{"cmd":"comp.create","args":{…}}]}
//   panel  -> server {"type":"result","id":"7","ok":true,"result":…}
//   server -> panel  {"type":"cancel","id":"7"}        (drops it if still queued)
//   panel  -> server {"type":"event","event":"stopped"} (the user pressed Stop)

import { createConnection } from 'node:net';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { BridgeError } from './mcp.js';

// The login proofs live in one place, shared with the panel.
const { clientHello, answerChallenge } = createRequire(import.meta.url)('../../panel/relay.cjs');

export const MAX_LINE = 64 * 1024 * 1024;

/** Split a byte stream into JSON messages. */
export function lineReader(onMessage, onBad) {
  let buf = '';
  return (chunk) => {
    buf += chunk;
    if (buf.length > MAX_LINE) {
      buf = '';
      onBad(new Error('message too large'));
      return;
    }
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch (e) {
        onBad(e);
        return;
      }
      onMessage(msg);
    }
  };
}

/** A live connection to one panel. */
export class PanelConnection extends EventEmitter {
  constructor({ port, token, client, host = '127.0.0.1', connectTimeoutMs = 1500 }) {
    super();
    Object.assign(this, { port, token, client, host, connectTimeoutMs });
    this.socket = null;
    this.welcome = null;
    this.waiting = new Map();
    this.seq = 1;
  }

  get connected() {
    return Boolean(this.socket && this.welcome && !this.socket.destroyed);
  }

  open() {
    return new Promise((resolve, reject) => {
      const socket = createConnection({ host: this.host, port: this.port });
      socket.setEncoding('utf8');
      socket.setNoDelay(true);
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(err);
      };
      const timer = setTimeout(() => fail(new BridgeError('panel_timeout', `no answer from the panel on port ${this.port}`)), this.connectTimeoutMs);
      socket.on('error', (err) => fail(new BridgeError('panel_unreachable', `cannot reach the panel on port ${this.port}: ${err.code || err.message}`)));
      const hello = clientHello('client');
      let answered = false;
      socket.on('data', lineReader(
        (msg) => {
          if (!settled) {
            if (!answered && msg.type === 'challenge') {
              const reply = answerChallenge(this.token, hello.nonce, msg);
              if (!reply) {
                fail(new BridgeError('impostor', `Something on port ${this.port} answered but does not know the pairing token; nothing was sent to it.`));
                return;
              }
              answered = true;
              socket.write(JSON.stringify(reply) + '\n');
              return;
            }
            clearTimeout(timer);
            if (msg.type === 'welcome' && answered) {
              settled = true;
              this.socket = socket;
              this.welcome = msg;
              resolve(msg);
            } else {
              fail(new BridgeError(msg.code || 'panel_refused', msg.message || 'the panel refused the connection'));
            }
            return;
          }
          this.#onMessage(msg);
        },
        (err) => (settled ? this.#drop(err) : fail(err)),
      ));
      socket.on('close', () => {
        clearTimeout(timer);
        if (!settled) fail(new BridgeError('panel_closed', 'the panel closed the connection'));
        else this.#drop(new BridgeError('panel_closed', 'the connection to the panel closed'));
      });
      socket.on('connect', () => {
        socket.write(JSON.stringify({ ...hello.msg, client: this.client }) + '\n');
      });
    });
  }

  /** Send a batch and wait for its result. */
  run(batch, { signal } = {}) {
    if (!this.connected) return Promise.reject(new BridgeError('panel_closed', 'not connected'));
    const id = String(this.seq++);
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        this.socket.write(JSON.stringify({ type: 'cancel', id }) + '\n');
        // If it already started running inside the app, its result still arrives
        // and is dropped; the caller moves on now.
        this.waiting.delete(id);
        reject(new BridgeError('cancelled', 'cancelled'));
      };
      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.waiting.set(id, { resolve, reject, signal, onAbort });
      this.socket.write(JSON.stringify({ type: 'batch', id, ...batch }) + '\n');
    });
  }

  close() {
    if (this.socket) this.socket.end();
  }

  #onMessage(msg) {
    if (msg.type === 'result') {
      const w = this.waiting.get(msg.id);
      if (!w) return;
      this.waiting.delete(msg.id);
      if (w.signal) w.signal.removeEventListener('abort', w.onAbort);
      if (msg.ok) w.resolve(msg.result);
      else w.reject(new BridgeError(msg.error && msg.error.code || 'host_error', msg.error && msg.error.message || 'the app reported an error', msg.error && msg.error.details));
    } else if (msg.type === 'event') {
      this.emit('event', msg);
    }
  }

  #drop(err) {
    if (this.socket && !this.socket.destroyed) this.socket.destroy();
    this.socket = null;
    this.welcome = null;
    for (const w of this.waiting.values()) w.reject(err);
    this.waiting.clear();
    this.emit('close');
  }
}
