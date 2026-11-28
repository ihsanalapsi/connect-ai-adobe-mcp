// The panel's engine: listens on 127.0.0.1, checks the token, and runs
// batches one after another inside the Adobe app. Plain CommonJS so the same
// file runs inside the app's panel and under the test runner.
'use strict';

const net = require('net');
const crypto = require('crypto');

const MAX_LINE = 64 * 1024 * 1024;
const MAX_PREAUTH_LINE = 4096; // before login, messages are tiny
const MAX_PREAUTH_SOCKETS = 16;

function sameToken(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// Login without ever sending the token: each side proves it knows it.
//   client -> relay  {type:"hello", nonce:c, role}
//   relay  -> client {type:"challenge", nonce:s, proof:HMAC(token, "relay|c|s")}
//   client -> relay  {type:"auth", proof:HMAC(token, "client|s|c")}
// A program that only pretends to be the relay cannot answer, so the client
// stops before saying anything that matters.
function proof(token, side, a, b) {
  return crypto.createHmac('sha256', String(token)).update(side + '|' + a + '|' + b).digest('hex');
}
const isNonce = (n) => typeof n === 'string' && /^[0-9a-f]{32,128}$/.test(n);

function clientHello(role) {
  const nonce = crypto.randomBytes(16).toString('hex');
  return { nonce, msg: { type: 'hello', role: role || 'client', nonce } };
}

/** The client's reply to the relay's challenge, or null if the relay did not prove it knows the token. */
function answerChallenge(token, clientNonce, msg) {
  if (!msg || msg.type !== 'challenge' || !isNonce(msg.nonce)) return null;
  if (!sameToken(msg.proof, proof(token, 'relay', clientNonce, msg.nonce))) return null;
  return { type: 'auth', proof: proof(token, 'client', msg.nonce, clientNonce) };
}

/**
 * @param {object} o
 * @param {string} o.token
 * @param {number} o.port         first port to try
 * @param {number} [o.span]       how many ports to try
 * @param {{app:string, appVersion:string, bridge:string}} o.identity
 * @param {(payload:string, done:(text:string)=>void) => void} o.evaluate  runs host code, calls done with JSON text
 * @param {(e:object)=>void} [o.onEvent]  UI updates
 */
function createRelay(o) {
  const queue = [];
  const clients = new Set();
  const monitors = new Set(); // the visible panel, when another page runs the relay
  const preauth = new Set(); // connections that have not logged in yet
  let busy = null;
  let paused = false;
  let server = null;
  let activePort = null;
  const emit = (e) => {
    if (o.onEvent) o.onEvent(e);
    for (const m of monitors) send(m, Object.assign({}, e, { type: 'ui', kind: e.type }));
  };

  function send(sock, msg) {
    if (!sock.destroyed) sock.write(JSON.stringify(msg) + '\n');
  }

  function pump() {
    if (busy || paused || !queue.length) {
      emit({ type: 'queue', size: queue.length, busy: !!busy, paused });
      return;
    }
    busy = queue.shift();
    emit({ type: 'start', id: busy.id, label: busy.label, queue: queue.length });
    const job = busy;
    const payload = JSON.stringify({ label: job.label, commands: job.commands, alwaysList: job.alwaysList });
    o.evaluate(payload, (text) => {
      let out;
      try {
        out = JSON.parse(text);
      } catch (e) {
        out = { ok: false, error: { code: 'host_error', message: String(text || 'no answer from the app') } };
      }
      send(job.sock, Object.assign({ type: 'result', id: job.id }, out));
      emit({ type: 'done', id: job.id, label: job.label, ok: !!out.ok, error: out.error });
      busy = null;
      pump();
    });
  }

  function onMessage(sock, state, msg) {
    if (!state.authed) {
      if (!state.challenged) {
        if (msg.type !== 'hello' || !isNonce(msg.nonce)) return refuse(sock);
        state.clientNonce = msg.nonce;
        state.serverNonce = crypto.randomBytes(16).toString('hex');
        state.role = msg.role === 'monitor' ? 'monitor' : 'client';
        state.challenged = true;
        send(sock, { type: 'challenge', nonce: state.serverNonce, proof: proof(o.token, 'relay', state.clientNonce, state.serverNonce) });
        return;
      }
      if (msg.type !== 'auth' || !sameToken(msg.proof, proof(o.token, 'client', state.serverNonce, state.clientNonce))) return refuse(sock);
      state.authed = true;
      preauth.delete(sock);
      if (state.role === 'monitor') {
        state.monitor = true;
        monitors.add(sock);
        send(sock, Object.assign({ type: 'welcome' }, o.identity, { paused, clients: clients.size, port: activePort }));
        return;
      }
      clients.add(sock);
      send(sock, Object.assign({ type: 'welcome' }, o.identity, { paused }));
      emit({ type: 'client', count: clients.size });
      return;
    }
    if (state.monitor) {
      if (msg.type === 'stop') stop();
      else if (msg.type === 'resume') resume();
      return;
    }
    if (msg.type === 'batch') {
      if (!Array.isArray(msg.commands) || !msg.commands.length) {
        send(sock, { type: 'result', id: msg.id, ok: false, error: { code: 'bad_request', message: 'empty batch' } });
        return;
      }
      if (paused) {
        send(sock, { type: 'result', id: msg.id, ok: false, error: { code: 'paused', message: 'the bridge is paused in the app panel; press Resume there' } });
        return;
      }
      queue.push({ sock, id: msg.id, label: msg.label, commands: msg.commands, alwaysList: !!msg.alwaysList });
      pump();
    } else if (msg.type === 'cancel') {
      const i = queue.findIndex((j) => j.sock === sock && j.id === msg.id);
      if (i >= 0) {
        queue.splice(i, 1);
        send(sock, { type: 'result', id: msg.id, ok: false, error: { code: 'cancelled', message: 'cancelled before it ran' } });
        pump();
      }
    } else if (msg.type === 'ping') {
      send(sock, { type: 'pong', paused, queue: queue.length, busy: !!busy });
    }
  }

  function refuse(sock) {
    send(sock, { type: 'error', code: 'auth', message: 'login failed' });
    sock.end();
  }

  function onConnection(sock) {
    if (preauth.size >= MAX_PREAUTH_SOCKETS) { sock.destroy(); return; }
    preauth.add(sock);
    const state = { authed: false };
    let buf = '';
    sock.setEncoding('utf8');
    // Unauthenticated sockets get a short leash.
    const leash = setTimeout(() => { if (!state.authed) sock.destroy(); }, 3000);
    sock.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > (state.authed ? MAX_LINE : MAX_PREAUTH_LINE)) { sock.destroy(); return; }
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { sock.destroy(); return; }
        onMessage(sock, state, msg);
        if (!state.authed && sock.destroyed) return;
      }
    });
    sock.on('close', () => {
      clearTimeout(leash);
      preauth.delete(sock);
      clients.delete(sock);
      monitors.delete(sock);
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].sock === sock) queue.splice(i, 1);
      emit({ type: 'client', count: clients.size });
    });
    sock.on('error', () => {});
  }

  function listen() {
    const span = o.span || 10;
    return new Promise((resolve, reject) => {
      let port = o.port;
      const tryPort = () => {
        server = net.createServer(onConnection);
        server.once('error', (err) => {
          if (err.code === 'EADDRINUSE' && port < o.port + span - 1) { port++; tryPort(); }
          else reject(err);
        });
        server.listen(port, '127.0.0.1', () => {
          activePort = port;
          emit({ type: 'listening', port });
          resolve(port);
        });
      };
      tryPort();
    });
  }

  function stop() {
    paused = true;
    while (queue.length) {
      const j = queue.shift();
      send(j.sock, { type: 'result', id: j.id, ok: false, error: { code: 'stopped', message: 'stopped by the user in the app panel' } });
    }
    for (const c of clients) send(c, { type: 'event', event: 'stopped' });
    emit({ type: 'queue', size: 0, busy: !!busy, paused });
  }

  function resume() {
    paused = false;
    for (const c of clients) send(c, { type: 'event', event: 'resumed' });
    pump();
  }

  function close() {
    for (const c of clients) c.destroy();
    for (const m of monitors) m.destroy();
    return new Promise((r) => (server ? server.close(() => r()) : r()));
  }

  return { listen, stop, resume, close, get paused() { return paused; }, get queueSize() { return queue.length; } };
}

module.exports = { createRelay, sameToken, proof, clientHello, answerChallenge };
