// Runs inside the Adobe app, in two pages:
//  - server.html: a hidden page the app starts by itself; it runs the relay.
//  - index.html: the visible panel. It shows the relay's state and the Stop
//    button. If no relay is running yet (the app did not start the hidden page),
//    the panel runs the relay itself.
(function () {
  'use strict';
  var MODE = window.ACB_MODE || 'panel';
  var req = typeof require === 'function' ? require : (window.cep_node && window.cep_node.require);
  var cep = window.__adobe_cep__;
  var $ = function (id) { return document.getElementById(id); };
  var ui = MODE === 'panel';

  function setState(dot, title, detail) {
    if (!ui) return;
    $('dot').className = 'dot ' + dot;
    $('state').textContent = title;
    $('detail').textContent = detail || '';
  }

  if (!req || !cep) {
    setState('off', 'Cannot start', 'This panel needs Node.js inside the Adobe app (CEP 9 or newer).');
    return;
  }

  var path = req('path');
  var fs = req('fs');
  var os = req('os');
  var net = req('net');

  var here = decodeURIComponent(location.pathname);
  if (/^\/[A-Za-z]:\//.test(here)) here = here.slice(1); // Windows: /C:/… -> C:/…
  var root = path.dirname(here);
  var info = JSON.parse(cep.getHostEnvironment());
  var appId = info.appName; // AEFT, PPRO, PHXS, ILST…
  var HOSTS = { AEFT: 'aftereffects', PPRO: 'premiere', PHXS: 'photoshop', PHSP: 'photoshop', ILST: 'illustrator' };
  if (appId === 'PHSP') appId = 'PHXS'; // Photoshop answers to both codes; the server knows it as PHXS
  var home = process.env.CONNECT_AI_HOME || path.join(os.homedir(), '.connect-ai-adobe-mcp');
  var announce = path.join(home, 'run', appId + '.json');
  var version = '0.1.0';
  try { version = JSON.parse(fs.readFileSync(path.join(root, 'bridge.json'), 'utf8')).version; } catch (e) { /* dev copy */ }

  if (!HOSTS[appId]) {
    setState('off', 'Not supported yet', appId + ' has no adapter in this version of the bridge.');
    return;
  }

  var config;
  try {
    config = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  } catch (e) {
    setState('off', 'Not set up', 'Run the installer first (connect-ai-adobe-mcp install).');
    return;
  }

  // ---------- UI ----------
  var log = ui ? $('log') : null;
  var rows = {};
  var state = { port: null, clients: 0, paused: false };
  function time() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
  }
  function addRow(id, label) {
    if (!ui) return;
    var li = document.createElement('li');
    li.innerHTML = '<span class="t"></span><span class="run">●</span><span class="msg"></span>';
    li.children[0].textContent = time();
    li.children[2].textContent = label || 'batch';
    log.insertBefore(li, log.firstChild);
    while (log.children.length > 50) log.removeChild(log.lastChild);
    rows[id] = li;
  }
  function finishRow(id, ok, error) {
    var li = rows[id];
    if (!li) return;
    li.children[1].className = ok ? 'ok' : 'err';
    li.children[1].textContent = ok ? '✓' : '✕';
    if (!ok && error) li.children[2].textContent += ': ' + (error.message || error.code);
    delete rows[id];
  }
  function refresh() {
    if (!ui) return;
    $('stop').hidden = state.paused;
    $('resume').hidden = !state.paused;
    if (state.paused) return setState('paused', 'Paused', 'Nothing runs until you press Resume.');
    if (!state.port) return setState('off', 'Starting…');
    if (state.clients) setState('on', 'Connected to Claude', state.clients + ' connection' + (state.clients > 1 ? 's' : '') + ' · port ' + state.port);
    else setState('listen', 'Waiting for Claude', 'Listening on 127.0.0.1:' + state.port);
  }
  function onRelayEvent(e) {
    var kind = e.kind || e.type;
    if (kind === 'client') { state.clients = e.count; refresh(); }
    else if (kind === 'listening') { state.port = e.port; refresh(); }
    else if (kind === 'start') addRow(e.id + ':' + e.label, e.label);
    else if (kind === 'done') finishRow(e.id + ':' + e.label, e.ok, e.error);
    else if (kind === 'queue') {
      state.paused = !!e.paused;
      if (ui) $('queue').textContent = e.size ? e.size + ' waiting' : '';
      refresh();
    }
  }

  // ---------- host script ----------
  function evalHost(code, done) {
    cep.evalScript(code, function (r) { done(r); });
  }
  var hostFiles = [path.join(root, 'host', 'common.jsx'), path.join(root, 'host', HOSTS[appId] + '.jsx')].map(function (f) { return f.replace(/\\/g, '/'); });
  var hostStamp = '';
  function stamp() {
    return hostFiles.map(function (f) { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } }).join(':');
  }
  function loadHost(done) {
    hostStamp = stamp();
    var code = 'try{' + hostFiles.map(function (f) { return '$.evalFile(' + JSON.stringify(f) + ');'; }).join('') + '"ok:"+ACB.version}catch(e){"err:"+e.message+" (line "+e.line+")"}';
    evalHost(code, function (r) {
      done(typeof r === 'string' && r.indexOf('ok:') === 0 ? null : (r || 'unknown error'));
    });
  }
  function evaluate(payload, done) {
    var call = 'ACB.handle(' + JSON.stringify(payload) + ')';
    function retry() {
      loadHost(function (err) {
        if (err) return done(JSON.stringify({ ok: false, error: { code: 'host_load', message: err } }));
        evalHost(call, done);
      });
    }
    // A reinstall replaced the host scripts: load the new ones first.
    if (stamp() !== hostStamp) return retry();
    // Reload if the app dropped them (some apps do, after a new document or project).
    evalHost('typeof ACB === "undefined" || !ACB.appId ? "__missing__" : ' + call, function (r) {
      if (r === '__missing__') retry();
      else done(r);
    });
  }

  // ---------- run the relay, or watch the one already running ----------
  var relayApi = null;
  var monitor = null;

  function startRelay() {
    var relay = req(path.join(root, 'relay.cjs'));
    relayApi = relay.createRelay({
      token: config.token,
      port: config.port || 47652,
      identity: { app: appId, appVersion: info.appVersion, bridge: version },
      evaluate: evaluate,
      onEvent: onRelayEvent
    });
    loadHost(function (err) {
      // Listen even if the host script failed to load: every batch retries it
      // and reports the error, and a reinstall fixes it without a restart.
      if (err) setState('off', 'Host script failed', err);
      relayApi.listen().then(function (p) {
        state.port = p;
        try {
          fs.mkdirSync(path.join(home, 'run'), { recursive: true });
          fs.writeFileSync(announce, JSON.stringify({ app: appId, appVersion: info.appVersion, port: p, bridge: version, started: Date.now() }));
        } catch (e) { /* the server falls back to the default port */ }
        refresh();
      }, function (e) {
        setState('off', 'Cannot listen', e.message);
      });
    });
    window.addEventListener('unload', function () {
      try { fs.unlinkSync(announce); } catch (e) { /* already gone */ }
      relayApi.close();
    });
  }

  /** Connect to a running relay as a monitor; calls back true if one answered. */
  function watch(done) {
    var a;
    try { a = JSON.parse(fs.readFileSync(announce, 'utf8')); } catch (e) { return done(false); }
    var sock = net.createConnection({ host: '127.0.0.1', port: a.port });
    var buf = '';
    var settled = false;
    var timer = setTimeout(function () { finish(false); }, 1500);
    function finish(ok) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ok) sock.destroy();
      done(ok);
    }
    sock.setEncoding('utf8');
    var relayLib = req(path.join(root, 'relay.cjs'));
    var hello = relayLib.clientHello('monitor');
    var answered = false;
    sock.on('connect', function () { sock.write(JSON.stringify(hello.msg) + '\n'); });
    sock.on('error', function () { finish(false); });
    sock.on('close', function () {
      if (!settled) return finish(false);
      monitor = null;
      state.port = null;
      setState('off', 'Bridge stopped', 'Reopen this panel to start it again.');
    });
    sock.on('data', function (chunk) {
      buf += chunk;
      var nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        var msg = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (!settled && !answered && msg.type === 'challenge') {
          var reply = relayLib.answerChallenge(config.token, hello.nonce, msg);
          if (!reply) return finish(false); // not our relay: say nothing more
          answered = true;
          sock.write(JSON.stringify(reply) + '\n');
          continue;
        }
        if (!settled) {
          if (msg.type === 'welcome' && answered && msg.app === appId) {
            monitor = sock;
            state.port = msg.port || a.port;
            state.clients = msg.clients || 0;
            state.paused = !!msg.paused;
            refresh();
            finish(true);
          } else finish(false);
        } else if (msg.type === 'ui') onRelayEvent(msg);
      }
    });
  }

  if (ui) {
    $('stop').onclick = function () {
      if (monitor) monitor.write('{"type":"stop"}\n'); else if (relayApi) relayApi.stop();
      state.paused = true;
      refresh();
    };
    $('resume').onclick = function () {
      if (monitor) monitor.write('{"type":"resume"}\n'); else if (relayApi) relayApi.resume();
      state.paused = false;
      refresh();
    };
  }

  watch(function (ok) {
    if (!ok) startRelay();
  });
})();
