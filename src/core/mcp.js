// A small, dependency-free MCP server over stdio (newline-delimited JSON-RPC 2.0).
// It supports tools, progress notifications, cancellation, logging and
// server-to-client requests (used for elicitation, i.e. asking the user to approve).

import { createInterface } from 'node:readline';

export const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

export class McpServer {
  /**
   * @param {object} opts
   * @param {{name:string, version:string}} opts.info
   * @param {string} [opts.instructions]
   * @param {() => Array<object>} opts.listTools  returns tool definitions
   * @param {(name:string, args:object, ctx:object) => Promise<object>} opts.callTool
   */
  constructor({ info, instructions, listTools, callTool }) {
    this.info = info;
    this.instructions = instructions;
    this.listTools = listTools;
    this.callTool = callTool;
    this.clientCapabilities = {};
    this.clientInfo = null;
    this.pending = new Map(); // server -> client requests
    this.inflight = new Map(); // client request id -> AbortController
    this.nextId = 1;
    this.out = null;
  }

  /** Attach to a pair of streams (stdin/stdout by default). */
  connect(input = process.stdin, output = process.stdout) {
    this.out = output;
    const rl = createInterface({ input, crlfDelay: Infinity });
    rl.on('line', (line) => this.#onLine(line));
    return new Promise((resolve) => rl.on('close', resolve));
  }

  send(msg) {
    this.out.write(JSON.stringify(msg) + '\n');
  }

  notify(method, params) {
    this.send({ jsonrpc: '2.0', method, params });
  }

  log(level, data) {
    this.notify('notifications/message', { level, logger: this.info.name, data });
  }

  /** Send a request to the client and wait for its answer. */
  request(method, params, timeoutMs = 300000) {
    const id = `s${this.nextId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`client did not answer ${method} in time`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  get canElicit() {
    return Boolean(this.clientCapabilities && this.clientCapabilities.elicitation);
  }

  #onLine(line) {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      this.send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    if (Array.isArray(msg)) {
      for (const m of msg) this.#dispatch(m);
    } else {
      this.#dispatch(msg);
    }
  }

  #dispatch(msg) {
    // A response to one of our requests.
    if (msg.id !== undefined && msg.method === undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) {
        // The client answered with an error (e.g. it lists a capability it cannot serve), as opposed to a timeout.
        const err = new Error(msg.error.message || 'client error');
        err.rpcError = msg.error;
        p.reject(err);
      }
      else p.resolve(msg.result);
      return;
    }
    if (msg.id === undefined) {
      this.#onNotification(msg);
      return;
    }
    this.#onRequest(msg).catch((err) => {
      this.send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(err && err.message || err) } });
    });
  }

  #onNotification(msg) {
    if (msg.method === 'notifications/cancelled') {
      const ctl = this.inflight.get(msg.params && msg.params.requestId);
      if (ctl) ctl.abort(new Error((msg.params && msg.params.reason) || 'cancelled by client'));
    }
  }

  async #onRequest(msg) {
    const { id, method, params = {} } = msg;
    const reply = (result) => this.send({ jsonrpc: '2.0', id, result });
    switch (method) {
      case 'initialize': {
        this.clientCapabilities = params.capabilities || {};
        this.clientInfo = params.clientInfo || null;
        const asked = params.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0];
        return reply({
          protocolVersion,
          capabilities: { tools: { listChanged: false }, logging: {} },
          serverInfo: this.info,
          instructions: this.instructions,
        });
      }
      case 'ping':
        return reply({});
      case 'logging/setLevel':
        return reply({});
      case 'tools/list':
        return reply({ tools: this.listTools() });
      case 'tools/call': {
        const ctl = new AbortController();
        this.inflight.set(id, ctl);
        const progressToken = params._meta && params._meta.progressToken;
        const ctx = {
          signal: ctl.signal,
          server: this,
          progress: (progress, total, message) => {
            if (progressToken === undefined) return;
            this.notify('notifications/progress', { progressToken, progress, total, message });
          },
        };
        try {
          const result = await this.callTool(params.name, params.arguments || {}, ctx);
          return reply(result);
        } catch (err) {
          return reply(errorResult(err));
        } finally {
          this.inflight.delete(id);
        }
      }
      default:
        this.send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  }
}

export function textResult(value, extra = {}) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  const out = { content: [{ type: 'text', text }], ...extra };
  if (value && typeof value === 'object' && !Array.isArray(value)) out.structuredContent = value;
  return out;
}

export function errorResult(err) {
  const payload = {
    error: (err && err.code) || 'error',
    message: String((err && err.message) || err),
  };
  if (err && err.details) payload.details = err.details;
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: true };
}

export class BridgeError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}
