/*
 * connect-ai-adobe-mcp: the shared part that runs inside every Adobe app.
 * ExtendScript (ES3). Each app's host script (hosts/<app>/bridge.jsx) is
 * loaded after this one and calls ACB.register(appId, commands, history).
 *
 * One call = one batch. Changes in a batch become one undo step where the
 * app allows it, and a batch that fails half way is rolled back.
 *
 * history (per app, all optional):
 *   begin(label)       before a changing batch (e.g. open an undo group)
 *   wrap(label, run)   run the batch inside the app's own "one step" wrapper; return true if it ran
 *   end(label)         after the batch, success or not
 *   rollback()         undo what the batch did; without it the batch's inverse log is replayed
 *   enter() / leave()  around every batch, reading or not (e.g. switch units to pixels and back)
 */
var ACB = (function () {
  var A = { version: '0.2.0', appId: null, commands: {}, history: {} };

  // ---------- JSON (not every Adobe app has a JSON object) ----------
  var J = {};
  J.quote = function (s) {
    return '"' + String(s).replace(/[\\"\u0000-\u001f\u2028\u2029]/g, function (c) {
      var m = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' };
      if (m[c]) return m[c];
      return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
    }) + '"';
  };
  J.stringify = function (v) {
    var t = typeof v, i, out;
    if (v === null || v === undefined || t === 'function') return 'null';
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return J.quote(v);
    if (v instanceof Array) {
      out = [];
      for (i = 0; i < v.length; i++) out.push(J.stringify(v[i]));
      return '[' + out.join(',') + ']';
    }
    out = [];
    for (i in v) {
      if (v.hasOwnProperty(i) && v[i] !== undefined && typeof v[i] !== 'function') out.push(J.quote(i) + ':' + J.stringify(v[i]));
    }
    return '{' + out.join(',') + '}';
  };
  // Input comes only from the authenticated bridge, encoded with JSON.stringify.
  J.parse = function (s) {
    if (typeof JSON !== 'undefined' && JSON.parse) return JSON.parse(s);
    return eval('(' + s + ')'); // older engines; input is JSON.stringify output from the authenticated bridge
  };
  A.J = J;

  // ---------- errors ----------
  A.fail = function (code, message, details) {
    var e = new Error(message);
    e.acbCode = code;
    if (details !== undefined) e.acbDetails = details;
    throw e;
  };
  A.need = function (v, name) {
    if (v === undefined || v === null || v === '') A.fail('bad_args', 'missing "' + name + '"');
    return v;
  };

  // ---------- what the running batch changed ----------
  var touched = false;
  var inverse = [];
  var commit = [];
  /** Run once the whole batch has succeeded (e.g. drop a copy kept for rollback). */
  A.onCommit = function (fn) { commit.push(fn); };
  /** Call right before the first change a command makes. */
  A.touch = function () { touched = true; };
  /** Remember how to take back one change (for apps without undo groups). */
  A.onUndo = function (fn) { touched = true; inverse.push(fn); };
  A.replayInverse = function () {
    for (var i = inverse.length - 1; i >= 0; i--) {
      try { inverse[i](); } catch (e) { /* keep undoing the rest */ }
    }
    inverse = [];
    return true;
  };


  // ---------- right-to-left text ----------
  // Unicode ranges as numbers, so the file stays plain ASCII for every app's script engine.
  var RTL_RANGES = [[0x0590, 0x05FF], [0x0600, 0x06FF], [0x0750, 0x077F], [0x08A0, 0x08FF], [0xFB1D, 0xFDFF], [0xFE70, 0xFEFF]];
  function hasRTL(s) {
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      for (var r = 0; r < RTL_RANGES.length; r++) if (c >= RTL_RANGES[r][0] && c <= RTL_RANGES[r][1]) return true;
    }
    return false;
  }
  /** True when the text has Arabic, Persian, Urdu or Hebrew letters. */
  A.isRTL = function (s) { return hasRTL(String(s || '')); };
  /** 0-9 -> Arabic-Indic digits (U+0660..U+0669). */
  A.toArabicDigits = function (s) {
    return String(s).replace(/[0-9]/g, function (d) { return String.fromCharCode(0x0660 + Number(d)); });
  };
  /** Fill in direction and digits for a text request: rtl when the text needs it. */
  A.textPrefs = function (o, currentText) {
    var text = o.text !== undefined ? o.text : currentText;
    if (!o.direction && A.isRTL(text)) o.direction = 'rtl';
    if (o.text !== undefined && o.digits === 'arabic') o.text = A.toArabicDigits(o.text);
    return o;
  };

  // ---------- asking the user inside the app ----------
  // When the chat app cannot ask the user (no MCP elicitation), the bridge asks
  // here instead: a window in the Adobe app that only the person at the computer
  // can answer. ScriptUI where the app has it (After Effects, Photoshop,
  // Illustrator), the plain confirm() box otherwise (Premiere Pro).
  var CONFIRM_MAX = 1500; // a confirm() box cannot scroll, so longer text is never shown cut
  A.askUser = function (title, message, body, yes) {
    var text = String(message) + (body ? '\n\n' + body : '');
    if (typeof Window !== 'undefined') {
      var w = null;
      try { w = new Window('dialog', title); } catch (e) { w = null; }
      if (w) {
        w.orientation = 'column';
        w.alignChildren = ['fill', 'top'];
        w.add('statictext', undefined, String(message), { multiline: true });
        if (body) {
          var box = w.add('edittext', undefined, String(body), { multiline: true, readonly: true, scrolling: true });
          box.preferredSize = [640, 360];
        }
        var row = w.add('group');
        row.alignment = ['right', 'bottom'];
        var no = row.add('button', undefined, 'Cancel', { name: 'cancel' });
        row.add('button', undefined, yes || 'OK', { name: 'ok' });
        w.defaultElement = no; // Enter never says yes by accident
        w.cancelElement = no;
        return w.show() === 1;
      }
    }
    if (typeof confirm === 'function') {
      if (text.length > CONFIRM_MAX) A.fail('cannot_ask', 'This text is too long for the app\'s question box.');
      return confirm(title + '\n\n' + text, true, title) === true;
    }
    A.fail('cannot_ask', 'This app cannot show a question window.');
  };

  A.register = function (appId, commands, history) {
    A.appId = appId;
    A.commands = commands;
    A.history = history || {};
    // Ask the person at the computer a yes/no question (used before turning on free scripts).
    commands['user.confirm'] = { read: true, run: function (a) {
      return { yes: A.askUser(String(a.title || 'Connect AI'), A.need(a.message, 'message'), a.body, a.yes) };
    } };
    // A free script that runs only after the user's yes in this app. A separate
    // command (not an option of script.run), so an older host that does not know
    // it refuses it instead of running the script without asking.
    if (commands['script.run']) {
      commands['script.run_asking'] = { run: function (a) {
        var code = A.need(a.code, 'code');
        var name = String(a.app || appId);
        if (!A.askUser('Connect AI: run this script?', 'Claude wants to run this script in ' + name + '. Read it, then press Run to allow it once, or Cancel.', code, 'Run')) {
          A.fail('declined', 'The user did not approve this script in ' + name + '.');
        }
        return commands['script.run'].run({ code: code });
      } };
    }
  };

  /** Plain values pass through; anything else becomes a string. */
  A.plain = function (r) {
    if (r === undefined || r === null) return null;
    var t = typeof r;
    if (t === 'number' || t === 'string' || t === 'boolean' || r instanceof Array) return r;
    if (r.constructor === Object) return r;
    return String(r);
  };

  A.handle = function (text) {
    var req, i;
    try {
      req = J.parse(text);
    } catch (e0) {
      return J.stringify({ ok: false, error: { code: 'bad_request', message: 'invalid JSON' } });
    }
    var cmds = req.commands || [];
    var allRead = true;
    for (i = 0; i < cmds.length; i++) {
      var def = A.commands[cmds[i].cmd];
      if (!def) return J.stringify({ ok: false, error: { code: 'unknown_command', message: 'unknown command: ' + cmds[i].cmd, details: { index: i } } });
      if (!def.read) allRead = false;
    }
    var label = 'Claude: ' + (req.label || (cmds.length === 1 ? cmds[0].cmd : cmds.length + ' changes'));
    var h = A.history;
    var results = [];
    var failure = null;
    var ran = false;
    touched = false;
    inverse = [];
    commit = [];

    function runAll() {
      ran = true;
      for (var k = 0; k < cmds.length; k++) {
        try {
          results.push(A.commands[cmds[k].cmd].run(cmds[k].args || {}));
        } catch (e) {
          failure = { e: e, index: k };
          return;
        }
      }
    }
    A.__run = runAll; // for wrappers that take code as a string

    if (h.enter) h.enter();
    if (allRead) {
      runAll();
    } else {
      if (h.begin) h.begin(label);
      if (h.wrap) {
        try { h.wrap(label, runAll); } catch (ew) { /* the wrapper could not start; run plainly */ }
      }
      if (!ran) runAll();
      if (h.end) h.end(label);
    }
    try { if (h.leave) h.leave(); } catch (el) { /* never hide the batch result */ }

    if (failure) {
      var rolled = false;
      if (!allRead && touched) {
        try {
          if (h.rollback) rolled = h.rollback() !== false;
          if (inverse.length) rolled = A.replayInverse() || rolled;
        } catch (er) { /* report what we have */ }
      }
      var e = failure.e;
      return J.stringify({ ok: false, error: {
        code: e.acbCode || 'host_error',
        message: (e.message || String(e)) + (e.line ? ' (line ' + e.line + ')' : ''),
        details: { index: failure.index, cmd: cmds[failure.index].cmd, done: failure.index, rolledBack: rolled, details: e.acbDetails }
      } });
    }
    for (i = 0; i < commit.length; i++) {
      try { commit[i](); } catch (ec) { /* the batch itself succeeded */ }
    }
    return J.stringify({ ok: true, result: cmds.length === 1 && !req.alwaysList ? results[0] : results });
  };

  return A;
})();
