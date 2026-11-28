// Runs the real After Effects host script against a small fake of the
// After Effects scripting world, to check batches, undo and rollback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../src/core/config.js';

function fakeAE() {
  const calls = [];
  class CompItem {
    constructor(name, w, h, pa, d, fps) {
      Object.assign(this, { name, width: w, height: h, pixelAspect: pa, duration: d, frameRate: fps, numLayers: 0, bgColor: [0, 0, 0], workAreaStart: 0, workAreaDuration: d });
      this.id = ++world.nextId;
    }
    openInViewer() { calls.push('open:' + this.name); }
    layer() { return null; }
  }
  const items = [];
  const world = { nextId: 0 };
  const app = {
    version: '27.0.0', buildName: 'test', isoLanguage: 'en_US',
    project: {
      file: null, dirty: false, activeItem: null, bitsPerChannel: 8, rootFolder: {},
      get numItems() { return items.length; },
      item: (i) => items[i - 1],
      items: { addComp: (...a) => { const c = new CompItem(...a); items.push(c); return c; } },
    },
    beginUndoGroup: (l) => calls.push('begin:' + l),
    endUndoGroup: () => calls.push('end'),
    executeCommand: (id) => { calls.push('cmd:' + id); if (id === 16) items.pop(); },
    effects: [],
  };
  const ctx = {
    app, CompItem, calls, items,
    FolderItem: class {}, FootageItem: class {}, SolidSource: class {}, PlaceholderSource: class {},
    TextLayer: class {}, ShapeLayer: class {}, CameraLayer: class {}, LightLayer: class {}, AVLayer: class {},
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, 'hosts', 'common', 'core.jsx'), 'utf8') + '\n' + readFileSync(join(ROOT, 'hosts', 'aftereffects', 'bridge.jsx'), 'utf8') + '\nthis.ACB = ACB;', ctx);
  return ctx;
}

const call = (ctx, req) => JSON.parse(ctx.ACB.handle(JSON.stringify(req)));

test('a read-only batch opens no undo group', () => {
  const ctx = fakeAE();
  const r = call(ctx, { commands: [{ cmd: 'app.info' }] });
  assert.equal(r.ok, true);
  assert.equal(r.result.version, '27.0.0');
  assert.equal(r.result.app, 'aftereffects');
  assert.deepEqual(ctx.calls, []);
});

test('a changing batch is one named undo step', () => {
  const ctx = fakeAE();
  const r = call(ctx, { label: 'Intro', alwaysList: true, commands: [{ cmd: 'comp.create', args: { name: 'A', open: false } }, { cmd: 'comp.create', args: { name: 'B', open: false } }] });
  assert.equal(r.ok, true);
  assert.equal(r.result.length, 2);
  assert.equal(r.result[1].name, 'B');
  assert.deepEqual(ctx.calls, ['begin:Claude: Intro', 'end']);
});

test('a failure after a change undoes the whole batch', () => {
  const ctx = fakeAE();
  const r = call(ctx, { commands: [{ cmd: 'comp.create', args: { name: 'A', open: false } }, { cmd: 'comp.get', args: { comp: 'missing' } }] });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'not_found');
  assert.equal(r.error.details.index, 1);
  assert.equal(r.error.details.rolledBack, true);
  assert.equal(ctx.items.length, 0);
  assert.deepEqual(ctx.calls.slice(-2), ['end', 'cmd:16']);
});

test('a failure before any change does not undo the user\'s own work', () => {
  const ctx = fakeAE();
  const r = call(ctx, { commands: [{ cmd: 'comp.set', args: { comp: 'missing', name: 'x' } }] });
  assert.equal(r.ok, false);
  assert.equal(r.error.details.rolledBack, false);
  assert.ok(!ctx.calls.includes('cmd:16'));
});

test('unknown commands are refused before anything runs', () => {
  const ctx = fakeAE();
  const r = call(ctx, { commands: [{ cmd: 'comp.create', args: {} }, { cmd: 'nope' }] });
  assert.equal(r.error.code, 'unknown_command');
  assert.deepEqual(ctx.calls, []);
});

test('JSON survives Arabic, quotes and control characters', () => {
  const ctx = fakeAE();
  const s = 'مرحبا "عالم"\n\t\\  ';
  assert.equal(JSON.parse(ctx.ACB.J.stringify({ s })).s, s);
});

// ---------- the shared core with an app that has no undo groups ----------
function fakeApp() {
  const ctx = { log: [] };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, 'hosts', 'common', 'core.jsx'), 'utf8') + `
    var store = [];
    ACB.register('fake', {
      'add': { run: function (a) { store.push(a.v); ACB.onUndo(function () { store.pop(); }); return store.length; } },
      'keep': { run: function (a) { ACB.onCommit(function () { log.push('commit ' + a.v); }); return true; } },
      'boom': { run: function () { ACB.fail('nope', 'boom'); } },
      'peek': { read: true, run: function () { return store.slice(); } }
    }, { enter: function () { log.push('enter'); }, leave: function () { log.push('leave'); } });
    this.ACB = ACB;`, ctx);
  return ctx;
}

test('without undo groups, a failed batch replays its inverse log', () => {
  const ctx = fakeApp();
  call(ctx, { commands: [{ cmd: 'add', args: { v: 1 } }] });
  const r = call(ctx, { commands: [{ cmd: 'add', args: { v: 2 } }, { cmd: 'add', args: { v: 3 } }, { cmd: 'boom' }] });
  assert.equal(r.ok, false);
  assert.equal(r.error.details.rolledBack, true);
  assert.deepEqual(call(ctx, { commands: [{ cmd: 'peek' }] }).result, [1]);
});

test('commit hooks run only when the whole batch succeeds; enter/leave wrap every batch', () => {
  const ctx = fakeApp();
  call(ctx, { commands: [{ cmd: 'keep', args: { v: 'a' } }, { cmd: 'boom' }] });
  call(ctx, { commands: [{ cmd: 'keep', args: { v: 'b' } }] });
  assert.deepEqual(ctx.log.filter((l) => l.startsWith('commit')), ['commit b']);
  assert.equal(ctx.log.filter((l) => l === 'enter').length, 2);
  assert.equal(ctx.log.filter((l) => l === 'leave').length, 2);
});
