/*
 * connect-ai-adobe-mcp: the Premiere Pro side. ExtendScript (ES3).
 * Loaded after hosts/common/core.jsx.
 * Premiere has no script undo groups, so every change records how to take it
 * back (ACB.onUndo) and a failed batch replays those in reverse.
 */
(function (A) {
  var fail = A.fail, need = A.need, touch = A.touch, onUndo = A.onUndo;
  var TICKS = 254016000000; // Premiere ticks per second

  // ---------- time ----------
  function toTime(seconds) {
    var t = new Time();
    t.seconds = seconds;
    return t;
  }
  function sec(t) { return t ? Math.round(t.seconds * 10000) / 10000 : null; }

  // ---------- lookups ----------
  function project() {
    if (!app.project) fail('no_project', 'no project is open');
    return app.project;
  }
  function findSequence(ref) {
    var p = project(), i;
    if (ref === undefined || ref === null || ref === '') {
      if (!p.activeSequence) fail('no_sequence', 'no sequence given and none is active');
      return p.activeSequence;
    }
    for (i = 0; i < p.sequences.numSequences; i++) {
      var s = p.sequences[i];
      if (s.sequenceID === ref || s.name === ref) return s;
    }
    fail('not_found', 'sequence not found: ' + ref);
  }
  function walk(item, bin, out) {
    for (var i = 0; i < item.children.numItems; i++) {
      var c = item.children[i];
      var type = c.type === ProjectItemType.BIN ? 'bin' : (c.type === ProjectItemType.CLIP ? 'clip' : (c.type === ProjectItemType.FILE ? 'file' : 'other'));
      var o = { nodeId: c.nodeId, name: c.name, type: type, bin: bin };
      if (type !== 'bin') {
        try { o.path = c.getMediaPath(); } catch (e) {}
        try { o.isSequence = c.isSequence(); } catch (e2) {}
      }
      out.push(o);
      if (type === 'bin') walk(c, (bin ? bin + '/' : '') + c.name, out);
    }
    return out;
  }
  function findItem(ref) {
    need(ref, 'item');
    var found = null;
    (function scan(item) {
      for (var i = 0; i < item.children.numItems && !found; i++) {
        var c = item.children[i];
        if (c.nodeId === ref || c.name === ref) { found = c; return; }
        if (c.type === ProjectItemType.BIN) scan(c);
      }
    })(project().rootItem);
    if (!found) fail('not_found', 'project item not found: ' + ref);
    return found;
  }
  function findBin(ref) {
    if (!ref) return project().rootItem;
    var b = findItem(ref);
    if (b.type !== ProjectItemType.BIN) fail('not_bin', 'not a bin: ' + ref);
    return b;
  }
  function trackList(seq, kind) { return kind === 'audio' ? seq.audioTracks : seq.videoTracks; }
  function findTrack(seq, a) {
    var list = trackList(seq, a.kind), n = a.track === undefined ? 1 : a.track;
    if (n < 1 || n > list.numTracks) fail('not_found', (a.kind || 'video') + ' track out of range: ' + n);
    return list[n - 1];
  }
  function findClip(seq, a) {
    var tr = findTrack(seq, a), ref = need(a.clip, 'clip'), i;
    if (typeof ref === 'number') {
      if (ref < 1 || ref > tr.clips.numItems) fail('not_found', 'clip index out of range: ' + ref);
      return tr.clips[ref - 1];
    }
    for (i = 0; i < tr.clips.numItems; i++) if (tr.clips[i].name === ref) return tr.clips[i];
    fail('not_found', 'clip not found on that track: ' + ref);
  }
  function clipInfo(c, i) {
    var o = { index: i + 1, name: c.name, start: sec(c.start), end: sec(c.end), inPoint: sec(c.inPoint), outPoint: sec(c.outPoint) };
    try { o.item = c.projectItem ? c.projectItem.nodeId : null; } catch (e) {}
    try { o.disabled = c.disabled; } catch (e2) {}
    return o;
  }
  function seqInfo(s, withTracks) {
    var o = { id: s.sequenceID, name: s.name, end: Math.round(Number(s.end) / TICKS * 1000) / 1000 };
    try {
      var st = s.getSettings();
      o.width = st.videoFrameWidth; o.height = st.videoFrameHeight;
      o.frameRate = st.videoFrameRate ? Math.round(1 / st.videoFrameRate.seconds * 1000) / 1000 : null;
    } catch (e) {}
    o.videoTracks = s.videoTracks.numTracks;
    o.audioTracks = s.audioTracks.numTracks;
    if (withTracks) {
      var kinds = ['video', 'audio'], k, t, i;
      for (k = 0; k < 2; k++) {
        var list = trackList(s, kinds[k]), arr = [];
        for (t = 0; t < list.numTracks; t++) {
          var clips = [];
          for (i = 0; i < list[t].clips.numItems; i++) clips.push(clipInfo(list[t].clips[i], i));
          arr.push({ track: t + 1, name: list[t].name, clips: clips });
        }
        o[kinds[k]] = arr;
      }
      var m = [], mk = s.markers.getFirstMarker();
      while (mk) {
        m.push({ time: sec(mk.start), name: mk.name, comment: mk.comments });
        mk = s.markers.getNextMarker(mk);
      }
      o.markers = m;
    }
    return o;
  }

  // ---------- component properties ----------
  // English names work even when Premiere runs in another language: components
  // by their match name, and Motion / Opacity properties by their fixed order.
  var COMPONENT_ALIAS = { motion: 'AE.ADBE Motion', opacity: 'AE.ADBE Opacity' };
  var PROP_ORDER = {
    'AE.ADBE Motion': ['position', 'scale', 'scale width', 'uniform scale', 'rotation', 'anchor point', 'anti-flicker filter', 'crop left', 'crop top', 'crop right', 'crop bottom'],
    'AE.ADBE Opacity': ['opacity', 'blend mode']
  };
  function findComponentProp(clip, component, property) {
    var i, j, want = String(component), alias = COMPONENT_ALIAS[want.toLowerCase()];
    for (i = 0; i < clip.components.numItems; i++) {
      var c = clip.components[i];
      if (c.displayName !== want && c.matchName !== want && c.matchName !== alias && c.matchName !== 'AE.' + want) continue;
      for (j = 0; j < c.properties.numItems; j++) {
        if (c.properties[j].displayName === property) return c.properties[j];
      }
      var order = PROP_ORDER[c.matchName], k = -1;
      if (order) for (j = 0; j < order.length; j++) if (order[j] === String(property).toLowerCase()) k = j;
      if (k >= 0 && k < c.properties.numItems) return c.properties[k];
      fail('not_found', 'property "' + property + '" not found on ' + component);
    }
    fail('not_found', 'component not found on the clip: ' + component);
  }
  function readProps(clip) {
    var out = [], i, j;
    for (i = 0; i < clip.components.numItems; i++) {
      var c = clip.components[i], props = [];
      for (j = 0; j < c.properties.numItems; j++) {
        var p = c.properties[j], o = { name: p.displayName };
        try { o.value = A.plain(p.getValue()); } catch (e) {}
        try { if (p.isTimeVarying()) o.animated = true; } catch (e2) {}
        props.push(o);
      }
      out.push({ component: c.displayName, matchName: c.matchName, properties: props });
    }
    return out;
  }

  // ---------- QE (Premiere's lower-level scripting) ----------
  function qeSequence(seq) {
    app.enableQE();
    if (app.project.activeSequence !== seq) app.project.openSequence(seq.sequenceID);
    return qe.project.getActiveSequence();
  }
  function qeClip(seq, a, clip) {
    var qs = qeSequence(seq), tr = (a.kind === 'audio' ? qs.getAudioTrackAt((a.track || 1) - 1) : qs.getVideoTrackAt((a.track || 1) - 1)), i;
    var start = clip.start.ticks;
    for (i = 0; i < tr.numItems; i++) {
      var it = tr.getItemAt(i);
      if (it && it.type !== 'Empty' && String(it.start.ticks) === String(start)) return it;
    }
    fail('not_found', 'could not reach the clip through QE');
  }

  var C = {};

  C['app.info'] = { read: true, run: function () {
    return { bridge: A.version, app: 'premiere', version: app.version, build: app.build,
      project: app.project ? app.project.path : null, sequences: app.project ? app.project.sequences.numSequences : 0 };
  } };

  C['project.info'] = { read: true, run: function () {
    var p = project(), seqs = [], i;
    for (i = 0; i < p.sequences.numSequences; i++) seqs.push(seqInfo(p.sequences[i], false));
    return { name: p.name, path: p.path, activeSequence: p.activeSequence ? p.activeSequence.name : null, sequences: seqs };
  } };

  C['project.items'] = { read: true, run: function () { return walk(project().rootItem, '', []); } };

  C['project.new'] = { read: true, run: function (a) {
    // A new project file, not an edit, so there is nothing to undo.
    if (!app.newProject(need(a.path, 'path'))) fail('not_created', 'Premiere did not create the project');
    return { path: app.project.path, name: app.project.name };
  } };

  C['project.open'] = { read: true, run: function (a) {
    if (!new File(need(a.path, 'path')).exists) fail('no_file', 'file not found: ' + a.path);
    if (!app.openDocument(a.path, true, true, true)) fail('not_opened', 'Premiere did not open the project');
    return { path: app.project.path, name: app.project.name };
  } };

  C['project.save'] = { read: true, run: function (a) {
    if (a.path) project().saveAs(a.path); else project().save();
    return { path: project().path };
  } };

  C['sequence.create'] = { run: function (a) {
    var p = project(), name = a.name || 'Sequence', before = p.sequences.numSequences, s;
    touch();
    if (a.items && a.items.length) {
      var items = [];
      for (var i = 0; i < a.items.length; i++) items.push(findItem(a.items[i]));
      s = p.createNewSequenceFromClips(name, items, findBin(a.bin));
    } else if (a.preset) {
      app.enableQE();
      qe.project.newSequence(name, a.preset);
      s = p.sequences[p.sequences.numSequences - 1];
    } else {
      s = p.createNewSequence(name, 'acb-' + new Date().getTime());
    }
    if (!s || p.sequences.numSequences === before) fail('not_created', 'Premiere did not create the sequence');
    onUndo(function () { p.deleteSequence(s); });
    return seqInfo(s, false);
  } };

  C['track.add'] = { run: function (a) {
    var s = findSequence(a.sequence), nv = a.video || 0, na = a.audio || 0;
    if (!nv && !na) fail('bad_args', 'give "video" and/or "audio", the number of tracks to add');
    var v0 = s.videoTracks.numTracks, a0 = s.audioTracks.numTracks, qs = qeSequence(s);
    touch();
    // QE: video count, after video index, audio count, audio type (1 = stereo), after audio index, no submix
    qs.addTracks(nv, v0, na, 1, a0, 0, 0, 0);
    onUndo(function () {
      var q = qeSequence(s);
      if (na) try { q.removeEmptyAudioTracks(); } catch (e) {}
      if (nv) try { q.removeEmptyVideoTracks(); } catch (e) {}
    });
    if (s.videoTracks.numTracks !== v0 + nv || s.audioTracks.numTracks !== a0 + na) fail('not_added', 'Premiere did not add the tracks');
    return { videoTracks: s.videoTracks.numTracks, audioTracks: s.audioTracks.numTracks };
  } };

  C['sequence.get'] = { read: true, run: function (a) { return seqInfo(findSequence(a.sequence), true); } };

  C['sequence.open'] = { read: true, run: function (a) {
    var s = findSequence(a.sequence);
    project().openSequence(s.sequenceID);
    if (a.time !== undefined) s.setPlayerPosition(String(Math.round(a.time * TICKS)));
    return { id: s.sequenceID, name: s.name };
  } };

  C['clip.insert'] = { run: function (a) {
    var s = findSequence(a.sequence), item = findItem(a.item), tr = findTrack(s, a);
    var t = a.time === undefined ? 0 : a.time, before = tr.clips.numItems, i;
    touch();
    if (a.mode === 'overwrite') tr.overwriteClip(item, t); else tr.insertClip(item, t);
    var made = null;
    for (i = 0; i < tr.clips.numItems; i++) if (Math.abs(tr.clips[i].start.seconds - t) < 0.001) made = tr.clips[i];
    if (made) onUndo(function () { made.remove(a.mode !== 'overwrite', true); });
    if (tr.clips.numItems === before && !made) fail('not_inserted', 'Premiere did not place the clip');
    return made ? clipInfo(made, 0) : { placed: true };
  } };

  C['clip.set'] = { run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a);
    var old = { name: c.name, start: c.start.seconds, end: c.end.seconds, inPoint: c.inPoint.seconds, outPoint: c.outPoint.seconds, disabled: c.disabled };
    onUndo(function () {
      c.name = old.name; c.inPoint = toTime(old.inPoint); c.outPoint = toTime(old.outPoint);
      c.start = toTime(old.start); c.end = toTime(old.end); c.disabled = old.disabled;
    });
    if (a.name !== undefined) c.name = a.name;
    if (a.inPoint !== undefined) c.inPoint = toTime(a.inPoint);
    if (a.outPoint !== undefined) c.outPoint = toTime(a.outPoint);
    if (a.start !== undefined) c.start = toTime(a.start);
    if (a.end !== undefined) c.end = toTime(a.end);
    if (a.disabled !== undefined) c.disabled = !!a.disabled;
    return clipInfo(c, 0);
  } };

  C['clip.remove'] = { run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a), name = c.name;
    var item = c.projectItem, tr = findTrack(s, a), start = c.start.seconds;
    onUndo(function () { if (item) tr.overwriteClip(item, start); });
    c.remove(!!a.ripple, true);
    return { removed: name };
  } };

  C['clip.props'] = { read: true, run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a);
    var o = clipInfo(c, 0);
    o.components = readProps(c);
    return o;
  } };

  C['clip.set_prop'] = { run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a);
    var p = findComponentProp(c, need(a.component, 'component'), need(a.property, 'property'));
    var old = p.getValue();
    onUndo(function () { p.setValue(old, true); });
    p.setValue(a.value, true);
    return { component: a.component, property: a.property, value: A.plain(p.getValue()) };
  } };

  C['clip.keys'] = { run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a), keys = need(a.keys, 'keys'), i;
    var p = findComponentProp(c, need(a.component, 'component'), need(a.property, 'property'));
    if (!p.areKeyframesSupported()) fail('not_animatable', a.property + ' cannot be animated');
    var wasVarying = p.isTimeVarying(), old = p.getValue();
    onUndo(function () { if (!wasVarying) { p.setTimeVarying(false); p.setValue(old, true); } });
    if (!wasVarying) p.setTimeVarying(true);
    // Key times are measured from the clip's start on the timeline.
    var base = c.inPoint.seconds;
    for (i = 0; i < keys.length; i++) {
      var kt = toTime(base + keys[i].time);
      p.addKey(kt);
      p.setValueAtKey(kt, keys[i].value, true);
      if (keys[i].interpolation) {
        var modes = { linear: 0, hold: 4, bezier: 5, ease: 5 };
        try { p.setInterpolationTypeAtKey(kt, modes[keys[i].interpolation] || 5, true); } catch (e) {}
      }
    }
    return { component: a.component, property: a.property, keys: keys.length };
  } };

  C['effect.list'] = { read: true, run: function (a) {
    app.enableQE();
    var list = a.kind === 'audio' ? qe.project.getAudioEffectList() : (a.kind === 'transition' ? qe.project.getVideoTransitionList() : qe.project.getVideoEffectList());
    var out = [], f = a.filter ? String(a.filter).toLowerCase() : null, i;
    for (i = 0; i < list.length; i++) {
      if (f && String(list[i]).toLowerCase().indexOf(f) < 0) continue;
      out.push(list[i]);
      if (out.length >= (a.limit || 200)) break;
    }
    return out;
  } };

  C['effect.add'] = { run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a);
    var name = need(a.effect, 'effect');
    var fx = a.kind === 'audio' ? qe.project.getAudioEffectByName(name) : qe.project.getVideoEffectByName(name);
    if (!fx) fail('not_found', 'effect not found: ' + name + ' (use effect.list)');
    var q = qeClip(s, a, c), before = c.components.numItems;
    touch();
    if (a.kind === 'audio') q.addAudioEffect(fx); else q.addVideoEffect(fx);
    onUndo(function () { try { c.components[c.components.numItems - 1].remove && c.components[c.components.numItems - 1].remove(); } catch (e) {} });
    var props = a.props || {}, k;
    for (k in props) {
      if (!props.hasOwnProperty(k)) continue;
      var comp = c.components[c.components.numItems - 1], hit = null, j;
      for (j = 0; j < comp.properties.numItems; j++) if (comp.properties[j].displayName === k) hit = comp.properties[j];
      if (!hit) fail('not_found', 'effect property not found: ' + k);
      hit.setValue(props[k], true);
    }
    return { effect: name, components: c.components.numItems, added: c.components.numItems > before };
  } };

  C['transition.add'] = { run: function (a) {
    var s = findSequence(a.sequence), c = findClip(s, a);
    var name = a.transition || 'Cross Dissolve';
    app.enableQE();
    var tx = a.kind === 'audio' ? qe.project.getAudioTransitionByName(name) : qe.project.getVideoTransitionByName(name);
    if (!tx) fail('not_found', 'transition not found: ' + name);
    var q = qeClip(s, a, c);
    touch();
    var frames = a.duration ? Math.round(a.duration * 30) : 30;
    q.addTransition(tx, a.at !== 'start', String(frames) + ':00', '0:00', 0.5, false, true);
    return { transition: name, at: a.at === 'start' ? 'start' : 'end' };
  } };

  C['marker.add'] = { run: function (a) {
    var s = findSequence(a.sequence);
    touch();
    var m = s.markers.createMarker(need(a.time, 'time'));
    if (a.name) m.name = a.name;
    if (a.comment) m.comments = a.comment;
    if (a.duration) m.end = toTime(a.time + a.duration);
    onUndo(function () { s.markers.deleteMarker(m); });
    return { time: a.time, name: a.name || '' };
  } };

  C['footage.import'] = { run: function (a) {
    var paths = a.paths || (a.path ? [a.path] : null);
    need(paths, 'paths');
    var bin = findBin(a.bin), before = {}, i;
    for (i = 0; i < bin.children.numItems; i++) before[bin.children[i].nodeId] = true;
    for (i = 0; i < paths.length; i++) if (!new File(paths[i]).exists) fail('no_file', 'file not found: ' + paths[i]);
    touch();
    if (!project().importFiles(paths, true, bin, !!a.sequence)) fail('import_failed', 'Premiere refused the import');
    var made = [];
    for (i = 0; i < bin.children.numItems; i++) {
      var c = bin.children[i];
      if (!before[c.nodeId]) made.push({ nodeId: c.nodeId, name: c.name, path: c.getMediaPath ? c.getMediaPath() : null });
    }
    return made;
  } };

  C['bin.create'] = { run: function (a) {
    var parent = findBin(a.parent);
    touch();
    var b = parent.createBin(need(a.name, 'name'));
    onUndo(function () { b.deleteBin(); });
    return { nodeId: b.nodeId, name: b.name };
  } };

  C['mogrt.insert'] = { run: function (a) {
    var s = findSequence(a.sequence);
    if (!new File(need(a.path, 'path')).exists) fail('no_file', 'file not found: ' + a.path);
    touch();
    var c = s.importMGT(a.path, String(Math.round((a.time || 0) * TICKS)), (a.track || 1) - 1, (a.audioTrack || 1) - 1);
    if (!c) fail('not_inserted', 'Premiere did not insert the Motion Graphics template');
    onUndo(function () { c.remove(false, true); });
    var params = a.params || {}, k;
    if (params) {
      var comp = c.getMGTComponent();
      for (k in params) {
        if (!params.hasOwnProperty(k)) continue;
        var p = comp.properties.getParamForDisplayName(k);
        if (!p) fail('not_found', 'template parameter not found: ' + k);
        var v = params[k];
        if (typeof v === 'string' && a.digits === 'arabic') v = A.toArabicDigits(v);
        p.setValue(v, true);
      }
    }
    return clipInfo(c, 0);
  } };

  C['frame.snapshot'] = { read: true, run: function (a) {
    var s = findSequence(a.sequence), qs = qeSequence(s);
    var t = a.time === undefined ? s.getPlayerPosition() : toTime(a.time);
    var st = s.getSettings();
    var tc = t.getFormatted(st.videoFrameRate, st.videoDisplayFormat);
    qs.exportFramePNG(tc, need(a.path, 'path'));
    var w = 0, h = 0;
    try { w = st.videoFrameWidth; h = st.videoFrameHeight; } catch (e) {}
    return { path: a.path, time: sec(t), timecode: tc, width: w, height: h, bgColor: [0, 0, 0] };
  } };

  C['sequence.export'] = { read: true, run: function (a) {
    var s = findSequence(a.sequence);
    var ok = s.exportAsMediaDirect(need(a.output, 'output'), need(a.preset, 'preset'), a.workArea ? 1 : 0);
    return { output: a.output, ok: ok !== false };
  } };

  C['script.run'] = { run: function (a) {
    touch();
    return A.plain(eval(need(a.code, 'code')));
  } };

  A.register('premiere', C, {});
})(ACB);
