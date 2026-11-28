// Connections to the apps. One Bridge serves every adapter: it finds the panel
// inside the app, keeps the socket open, runs batches one after another, and
// falls back to the adapter's direct path (macOS AppleScript) when no panel answers.

import { PanelConnection } from './wire.js';
import { BridgeError } from './mcp.js';
import { DEFAULT_PORT, loadConfig, readAnnouncements, BRIDGE_NAME, readVersion } from './config.js';
import { enforce, logActivity, describeCommands, backupFile, isPaused } from './guard.js';

export class Bridge {
  constructor({ adapters, config = loadConfig(), log = () => {} }) {
    this.adapters = adapters;
    this.config = config;
    this.log = log;
    this.conns = new Map(); // hostId -> PanelConnection
    this.chains = new Map(); // hostId -> Promise (serializes batches)
    this.events = [];
    this.opened = new Set();
    this.backedUp = new Set(); // app:file pairs already copied aside in this session
  }

  /**
   * Where this app's panel listens: the port it announced. Only when nothing was
   * announced (an older panel) the default port is tried. Other apps' ports are
   * never probed.
   */
  candidatePorts(hostId) {
    const ports = readAnnouncements().filter((a) => a.app === hostId && a.port).map((a) => a.port);
    if (!ports.length) ports.push((this.config && this.config.port) || DEFAULT_PORT);
    return [...new Set(ports)];
  }

  /** Connect to the app's panel, or return null if no panel answers. */
  async panel(adapter) {
    const existing = this.conns.get(adapter.hostId);
    if (existing && existing.connected) return existing;
    if (!this.config || !this.config.token) {
      throw new BridgeError('not_installed', 'The bridge is not set up on this computer yet. Ask the user, then call adobe_setup (or the user can run: npx connect-ai-adobe-mcp install).');
    }
    let lastErr = null;
    for (const port of this.candidatePorts(adapter.hostId)) {
      const conn = new PanelConnection({ port, token: this.config.token, client: `${BRIDGE_NAME}/${readVersion()}` });
      try {
        const hello = await conn.open();
        if (hello.app !== adapter.hostId) { conn.close(); continue; }
        conn.on('event', (e) => {
          this.events.push({ at: Date.now(), app: adapter.hostId, ...e });
          this.log('info', `${adapter.displayName}: ${e.event}`);
        });
        conn.on('close', () => this.conns.delete(adapter.hostId));
        this.conns.set(adapter.hostId, conn);
        return conn;
      } catch (err) {
        // A refusal or an impostor on one port is remembered, not fatal: the direct path may still work.
        lastErr = err.code === 'auth'
          ? new BridgeError('auth', `The ${adapter.displayName} panel refused the login. Run the installer again and restart ${adapter.displayName}.`)
          : err;
      }
    }
    this.lastPanelError = lastErr;
    return null;
  }

  /** Run a batch in the app; batches never overlap. */
  run(adapter, batch, opts = {}) {
    const prev = this.chains.get(adapter.hostId) || Promise.resolve();
    const next = prev.catch(() => {}).then(() => this.#runNow(adapter, batch, opts));
    this.chains.set(adapter.hostId, next);
    return next;
  }

  async #runNow(adapter, batch, opts = {}) {
    if (opts.signal && opts.signal.aborted) throw new BridgeError('cancelled', 'cancelled');
    const started = Date.now();
    const entry = { app: adapter.id, label: batch.label, commands: describeCommands(batch.commands), ok: false };
    try {
      // Read the settings each time, so "mode" and "app on/off" apply at once.
      const settings = loadConfig() || this.config || {};
      const writes = enforce(adapter, batch, settings);
      if (writes && settings.backups !== false && adapter.currentFile) {
        // Before the first change to a saved file in this session, copy it aside.
        try {
          const file = await adapter.currentFile((b) => this.#exec(adapter, b, opts).then((r) => r.result));
          const key = `${adapter.id}:${file}`;
          if (file && !this.backedUp.has(key)) {
            entry.backup = backupFile(adapter.id, file);
            this.backedUp.add(key);
          }
        } catch { /* no backup is better than no batch */ }
      }
      const { result, via } = await this.#exec(adapter, batch, opts);
      entry.ok = true;
      entry.via = via;
      return result;
    } catch (err) {
      entry.error = err.code || 'error';
      entry.message = String(err.message || err).slice(0, 300);
      throw err;
    } finally {
      entry.ms = Date.now() - started;
      logActivity(entry);
    }
  }

  async #exec(adapter, batch, { signal } = {}) {
    let conn = await this.panel(adapter);
    if (!conn && adapter.openPanel && !this.opened.has(adapter.hostId) && adapter.direct && adapter.direct.available()) {
      // The app is open but its panel is not: open it once, then use it.
      this.opened.add(adapter.hostId);
      if (await adapter.openPanel()) conn = await this.panel(adapter);
    }
    if (conn) return { result: await conn.run(batch, { signal }), via: 'panel' };
    if (adapter.direct && adapter.direct.available()) {
      return { result: await adapter.direct.run(batch, { signal }), via: 'direct' };
    }
    if (this.lastPanelError && this.lastPanelError.code === 'auth') throw this.lastPanelError;
    throw new BridgeError('not_connected', adapter.notConnectedMessage());
  }

  async status() {
    const apps = [];
    for (const a of this.adapters) {
      const s = { app: a.displayName, id: a.id, installs: a.installs().map((i) => ({ version: i.version, year: i.year, supported: i.supported })) };
      const running = a.running();
      s.running = running ? running.version : null;
      try {
        const conn = await this.panel(a);
        if (conn) s.connection = { via: 'panel', port: conn.port, appVersion: conn.welcome.appVersion, panelVersion: conn.welcome.bridge, paused: Boolean(conn.welcome.paused) };
        else if (a.direct && a.direct.available() && a.directIsNormal) s.connection = { via: 'direct', note: `${a.displayName} has no panel in this version; everything works through the direct path. To stop, the user runs "connect-ai-adobe-mcp stop".` };
        else if (a.direct && a.direct.available()) s.connection = { via: 'direct', note: 'The panel is not open; everything works, a bit slower and without the panel\'s Stop button. Restarting the app brings the panel back.' };
        else s.connection = null;
      } catch (err) {
        s.connection = null;
        s.error = err.message;
      }
      apps.push(s);
    }
    const c = loadConfig() || this.config || {};
    const readOnly = c.mode === 'read-only' || process.env.CONNECT_AI_READ_ONLY === 'true';
    return {
      bridge: readVersion(),
      mode: readOnly ? 'read-only (reads and images only, no changes)' : 'full',
      stopped: isPaused(),
      apps,
      recentEvents: this.events.slice(-10),
    };
  }

  close() {
    for (const c of this.conns.values()) c.close();
  }
}
