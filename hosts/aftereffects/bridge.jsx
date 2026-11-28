/*
 * connect-ai-adobe-mcp: the After Effects side. ExtendScript (ES3).
 * Loaded after hosts/common/core.jsx, which runs the batches.
 * After Effects groups a batch into one undo step, and undoes it on error.
 */
(function (A) {
  var J = A.J, fail = A.fail, need = A.need, touch = A.touch;
  var VERSION = A.version;
  var UNDO_COMMAND = 16; // Edit > Undo

  // ---------- lookups ----------
  function itemType(it) {
    if (it instanceof CompItem) return 'comp';
    if (it instanceof FolderItem) return 'folder';
    if (it instanceof FootageItem) {
      if (it.mainSource instanceof SolidSource) return 'solid';
      if (it.mainSource instanceof PlaceholderSource) return 'placeholder';
      return 'footage';
    }
    return 'item';
  }
  function findItem(ref, wantComp) {
    var proj = app.project, i, it;
    if (ref === undefined || ref === null || ref === '') {
      it = proj.activeItem;
      if (wantComp && !(it instanceof CompItem)) fail('no_comp', 'no composition given and none is active');
      if (!it) fail('no_item', 'no item given and none is active');
      return it;
    }
    if (typeof ref === 'number') {
      it = proj.itemByID ? proj.itemByID(ref) : null;
      if (!it) for (i = 1; i <= proj.numItems; i++) if (proj.item(i).id === ref) { it = proj.item(i); break; }
    } else {
      for (i = 1; i <= proj.numItems; i++) {
        var c = proj.item(i);
        if (c.name === ref && (!wantComp || c instanceof CompItem)) { it = c; break; }
      }
    }
    if (!it) fail('not_found', (wantComp ? 'composition' : 'item') + ' not found: ' + ref);
    if (wantComp && !(it instanceof CompItem)) fail('not_comp', 'not a composition: ' + ref);
    return it;
  }
  function findComp(ref) { return findItem(ref, true); }
  function findLayer(comp, ref) {
    need(ref, 'layer');
    if (typeof ref === 'number') {
      if (ref < 1 || ref > comp.numLayers) fail('not_found', 'layer index out of range: ' + ref);
      return comp.layer(ref);
    }
    var l = comp.layer(ref);
    if (!l) fail('not_found', 'layer not found: ' + ref);
    return l;
  }

  var SHORT = {
    'anchorpoint': ['ADBE Transform Group', 'ADBE Anchor Point'],
    'anchor point': ['ADBE Transform Group', 'ADBE Anchor Point'],
    'position': ['ADBE Transform Group', 'ADBE Position'],
    'x position': ['ADBE Transform Group', 'ADBE Position_0'],
    'y position': ['ADBE Transform Group', 'ADBE Position_1'],
    'z position': ['ADBE Transform Group', 'ADBE Position_2'],
    'scale': ['ADBE Transform Group', 'ADBE Scale'],
    'rotation': ['ADBE Transform Group', 'ADBE Rotate Z'],
    'x rotation': ['ADBE Transform Group', 'ADBE Rotate X'],
    'y rotation': ['ADBE Transform Group', 'ADBE Rotate Y'],
    'orientation': ['ADBE Transform Group', 'ADBE Orientation'],
    'opacity': ['ADBE Transform Group', 'ADBE Opacity'],
    'source text': ['ADBE Text Properties', 'ADBE Text Document'],
    'sourcetext': ['ADBE Text Properties', 'ADBE Text Document']
  };
  function splitPath(path) {
    if (path instanceof Array) return path;
    var key = String(path).toLowerCase();
    if (SHORT[key]) return SHORT[key];
    return String(path).split('/');
  }
  function findProp(layer, path) {
    need(path, 'path');
    var parts = splitPath(path), p = layer, i;
    for (i = 0; i < parts.length; i++) {
      var seg = parts[i];
      var next = (typeof seg === 'number') ? p.property(seg) : p.property(seg);
      if (!next && typeof seg === 'string' && /^\d+$/.test(seg)) next = p.property(parseInt(seg, 10));
      if (!next) fail('not_found', 'property not found: ' + parts.slice(0, i + 1).join('/'));
      p = next;
    }
    if (p.propertyType !== PropertyType.PROPERTY) fail('not_property', 'path points to a group, not a property: ' + parts.join('/'));
    return p;
  }

  // ---------- values ----------
  function readValue(prop, v) {
    if (v === undefined) {
      try { v = prop.value; } catch (e) { return null; }
    }
    if (v instanceof TextDocument) return readText(v);
    if (v instanceof Shape) return { vertices: v.vertices, inTangents: v.inTangents, outTangents: v.outTangents, closed: v.closed };
    if (v instanceof MarkerValue) return { comment: v.comment, duration: v.duration };
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v instanceof Array) return v;
    return null;
  }
  function readText(td) {
    var o = { text: td.text };
    try { o.font = td.font; o.fontSize = td.fontSize; o.fillColor = td.applyFill ? td.fillColor : null; o.justification = String(td.justification); } catch (e) {}
    try { o.tracking = td.tracking; o.leading = td.leading; } catch (e2) {}
    return o;
  }
  function writeValue(prop, value) {
    if (prop.propertyValueType === PropertyValueType.TEXT_DOCUMENT) {
      var td = prop.value;
      if (typeof value === 'string') td.text = value;
      else applyText(td, value);
      return td;
    }
    if (prop.propertyValueType === PropertyValueType.SHAPE && value && value.vertices) {
      var s = new Shape();
      s.vertices = value.vertices;
      if (value.inTangents) s.inTangents = value.inTangents;
      if (value.outTangents) s.outTangents = value.outTangents;
      s.closed = value.closed !== false;
      return s;
    }
    return value;
  }

  var JUST = { left: 'LEFT_JUSTIFY', center: 'CENTER_JUSTIFY', right: 'RIGHT_JUSTIFY', full: 'FULL_JUSTIFY_LASTLINE_LEFT' };
  function applyText(td, o) {
    A.textPrefs(o, td.text);
    if (o.text !== undefined) td.text = String(o.text);
    if (o.font) td.font = o.font;
    if (o.fontSize) td.fontSize = o.fontSize;
    if (o.fillColor) { td.applyFill = true; td.fillColor = o.fillColor; }
    if (o.strokeColor) { td.applyStroke = true; td.strokeColor = o.strokeColor; td.strokeWidth = o.strokeWidth || 2; }
    if (o.tracking !== undefined) td.tracking = o.tracking;
    if (o.leading !== undefined) { td.autoLeading = false; td.leading = o.leading; }
    var rtl = false;
    if (o.direction) {
      rtl = o.direction === 'rtl';
      // Arabic and Hebrew need the right-to-left paragraph and the world-ready composer.
      try { if (typeof ComposerEngine !== 'undefined') td.composerEngine = ComposerEngine.UNIVERSAL_TYPE_ENGINE; } catch (e) {}
      try { if (typeof ParagraphDirection !== 'undefined') td.direction = rtl ? ParagraphDirection.DIRECTION_RIGHT_TO_LEFT : ParagraphDirection.DIRECTION_LEFT_TO_RIGHT; } catch (e2) {}
      if (!o.justification) o.justification = rtl ? 'right' : 'left';
    } else {
      try { rtl = td.direction === ParagraphDirection.DIRECTION_RIGHT_TO_LEFT; } catch (e3) {}
    }
    if (o.justification && JUST[o.justification]) {
      // In a right-to-left paragraph After Effects reads LEFT and RIGHT from the
      // reading side, so swap them to keep "right" meaning the right edge on screen.
      var key = o.justification;
      if (rtl && key === 'left') key = 'right';
      else if (rtl && key === 'right') key = 'left';
      td.justification = ParagraphJustification[JUST[key]];
    }
    if (o.allCaps !== undefined) td.allCaps = !!o.allCaps;
    if (o.fauxBold !== undefined) td.fauxBold = !!o.fauxBold;
  }

  // ---------- readers ----------
  function layerType(l) {
    if (l instanceof TextLayer) return 'text';
    if (l instanceof ShapeLayer) return 'shape';
    if (l instanceof CameraLayer) return 'camera';
    if (l instanceof LightLayer) return 'light';
    if (l.nullLayer) return 'null';
    if (l.adjustmentLayer) return 'adjustment';
    if (l.source instanceof CompItem) return 'precomp';
    if (l.source && l.source.mainSource instanceof SolidSource) return 'solid';
    if (l instanceof AVLayer) return 'footage';
    return 'layer';
  }
  function layerSummary(l) {
    var o = {
      index: l.index, id: l.id, name: l.name, type: layerType(l),
      inPoint: l.inPoint, outPoint: l.outPoint, startTime: l.startTime,
      enabled: l.enabled, parent: l.parent ? l.parent.index : null, label: l.label
    };
    try { o.threeD = l.threeDLayer; } catch (e) {}
    try {
      var fx = l.property('ADBE Effect Parade');
      if (fx && fx.numProperties) {
        o.effects = [];
        for (var i = 1; i <= fx.numProperties; i++) o.effects.push(fx.property(i).name);
      }
    } catch (e2) {}
    if (l.source) o.source = l.source.id;
    return o;
  }
  function easeOut(k) {
    return { speed: k.speed, influence: k.influence };
  }
  // Keys read back in the shape prop.keys takes, so a read can be written again as it is:
  // "hold" or "linear" on both sides, else "bezier" with each side's ease ("linear" for a linear side).
  function readKeys(p) {
    var keys = [], T = KeyframeInterpolationType;
    for (var k = 1; k <= p.numKeys; k++) {
      var key = { time: p.keyTime(k), value: readValue(p, p.keyValue(k)) };
      try {
        var tin = p.keyInInterpolationType(k), tout = p.keyOutInterpolationType(k);
        if (tin === T.HOLD && tout === T.HOLD) key.interpolation = 'hold';
        else if (tin === T.LINEAR && tout === T.LINEAR) key.interpolation = 'linear';
        else {
          key.interpolation = 'bezier';
          var ei = p.keyInTemporalEase(k), eo = p.keyOutTemporalEase(k);
          key.easeIn = tin === T.LINEAR ? 'linear' : easeOut(ei[0]);
          key.easeOut = tout === T.LINEAR ? 'linear' : easeOut(eo[0]);
        }
      } catch (e) {}
      keys.push(key);
    }
    return keys;
  }
  function readTree(group, depth, withKeys, onlyChanged) {
    var out = [];
    for (var i = 1; i <= group.numProperties; i++) {
      var p = group.property(i);
      var o = { name: p.name, matchName: p.matchName };
      if (p.propertyType === PropertyType.PROPERTY) {
        if (p.propertyValueType === PropertyValueType.NO_VALUE) continue;
        if (onlyChanged && !p.isModified && p.numKeys === 0 && !(p.expressionEnabled)) continue;
        o.value = readValue(p);
        if (p.numKeys > 0) o.numKeys = p.numKeys;
        if (withKeys && p.numKeys > 0) o.keys = readKeys(p);
        if (p.canSetExpression && p.expression) o.expression = p.expression;
      } else if (depth > 0) {
        o.children = readTree(p, depth - 1, withKeys, onlyChanged);
        if (onlyChanged && !o.children.length) continue;
      } else {
        o.numProperties = p.numProperties;
      }
      out.push(o);
    }
    return out;
  }
  function compSummary(c) {
    return {
      id: c.id, name: c.name, width: c.width, height: c.height, pixelAspect: c.pixelAspect,
      duration: c.duration, frameRate: c.frameRate, numLayers: c.numLayers,
      bgColor: c.bgColor, workAreaStart: c.workAreaStart, workAreaDuration: c.workAreaDuration
    };
  }

  // ---------- easing ----------
  function toEase(e, dims) {
    var list = [], i;
    if (e === undefined || e === null) e = 'easy';
    if (e === 'easy') e = { speed: 0, influence: 33.333 };
    if (e === 'strong') e = { speed: 0, influence: 75 };
    if (e === 'linear') e = { speed: 0, influence: 0.1 };
    for (i = 0; i < dims; i++) list.push(new KeyframeEase(e.speed || 0, Math.max(0.1, Math.min(100, e.influence || 33.333))));
    return list;
  }
  function fixDims(p) {
    // Scale and other non-spatial multi-dimensional values take one ease per dimension.
    var t = p.propertyValueType;
    if (t === PropertyValueType.TwoD || t === PropertyValueType.ThreeD) return t === PropertyValueType.TwoD ? 2 : 3;
    return 1;
  }

  // ---------- layers ----------
  function rgb(c, fallback) { return c && c.length >= 3 ? [c[0], c[1], c[2]] : fallback; }
  function addShapeContents(layer, a) {
    var contents = layer.property('ADBE Root Vectors Group');
    var grp = contents.addProperty('ADBE Vector Group');
    grp.name = a.name || 'Shape';
    var vectors = grp.property('ADBE Vectors Group');
    var kind = a.shape || 'rect';
    var size = a.size || [400, 400];
    var path;
    if (kind === 'ellipse') {
      path = vectors.addProperty('ADBE Vector Shape - Ellipse');
      path.property('ADBE Vector Ellipse Size').setValue(size);
    } else if (kind === 'star' || kind === 'polygon') {
      path = vectors.addProperty('ADBE Vector Shape - Star');
      path.property('ADBE Vector Star Type').setValue(kind === 'star' ? 1 : 2);
      path.property('ADBE Vector Star Points').setValue(a.points || 5);
      path.property('ADBE Vector Star Outer Radius').setValue(size[0] / 2);
      if (kind === 'star') path.property('ADBE Vector Star Inner Radius').setValue(size[0] / 4);
    } else {
      path = vectors.addProperty('ADBE Vector Shape - Rect');
      path.property('ADBE Vector Rect Size').setValue(size);
      if (a.roundness) path.property('ADBE Vector Rect Roundness').setValue(a.roundness);
    }
    if (a.stroke) {
      var st = vectors.addProperty('ADBE Vector Graphic - Stroke');
      st.property('ADBE Vector Stroke Color').setValue(rgb(a.stroke, [1, 1, 1]));
      st.property('ADBE Vector Stroke Width').setValue(a.strokeWidth || 4);
    }
    if (a.fill !== null) {
      var fl = vectors.addProperty('ADBE Vector Graphic - Fill');
      fl.property('ADBE Vector Fill Color').setValue(rgb(a.fill, [1, 1, 1]));
    }
  }

  var BLEND = {
    normal: 'NORMAL', add: 'ADD', multiply: 'MULTIPLY', screen: 'SCREEN', overlay: 'OVERLAY',
    'soft light': 'SOFT_LIGHT', 'hard light': 'HARD_LIGHT', darken: 'DARKEN', lighten: 'LIGHTEN',
    difference: 'DIFFERENCE', color: 'COLOR', luminosity: 'LUMINOSITY', 'color dodge': 'COLOR_DODGE',
    'linear dodge': 'LINEAR_DODGE', 'color burn': 'COLOR_BURN', 'classic color dodge': 'CLASSIC_COLOR_DODGE'
  };

  function applyLayerSettings(comp, l, a) {
    if (a.name !== undefined) l.name = a.name;
    if (a.enabled !== undefined) l.enabled = !!a.enabled;
    if (a.threeD !== undefined) l.threeDLayer = !!a.threeD;
    if (a.startTime !== undefined) l.startTime = a.startTime;
    if (a.inPoint !== undefined) l.inPoint = a.inPoint;
    if (a.outPoint !== undefined) l.outPoint = a.outPoint;
    if (a.label !== undefined) l.label = a.label;
    if (a.shy !== undefined) l.shy = !!a.shy;
    if (a.solo !== undefined) l.solo = !!a.solo;
    if (a.motionBlur !== undefined) l.motionBlur = !!a.motionBlur;
    if (a.adjustment !== undefined) l.adjustmentLayer = !!a.adjustment;
    if (a.blendingMode) {
      var bm = BLEND[String(a.blendingMode).toLowerCase()];
      if (!bm) fail('bad_args', 'unknown blending mode: ' + a.blendingMode);
      l.blendingMode = BlendingMode[bm];
    }
    if (a.parent !== undefined) l.parent = (a.parent === null) ? null : findLayer(comp, a.parent);
    if (a.position) l.property('ADBE Transform Group').property('ADBE Position').setValue(a.position);
    if (a.scale) l.property('ADBE Transform Group').property('ADBE Scale').setValue(a.scale);
    if (a.rotation !== undefined) l.property('ADBE Transform Group').property('ADBE Rotate Z').setValue(a.rotation);
    if (a.opacity !== undefined) l.property('ADBE Transform Group').property('ADBE Opacity').setValue(a.opacity);
    if (a.locked !== undefined) l.locked = !!a.locked; // last: a locked layer refuses other changes
  }

  // ---------- commands ----------
  var C = {};

  C['app.info'] = { read: true, run: function () {
    return {
      bridge: VERSION, app: 'aftereffects', version: app.version, buildName: app.buildName,
      language: String(app.isoLanguage || ''), project: app.project.file ? app.project.file.fsName : null,
      dirty: app.project.dirty
    };
  } };

  C['project.info'] = { read: true, run: function () {
    var p = app.project, comps = [], i;
    for (i = 1; i <= p.numItems; i++) if (p.item(i) instanceof CompItem) comps.push(compSummary(p.item(i)));
    return {
      file: p.file ? p.file.fsName : null, dirty: p.dirty, numItems: p.numItems,
      activeItem: p.activeItem ? { id: p.activeItem.id, name: p.activeItem.name } : null,
      bitsPerChannel: p.bitsPerChannel, comps: comps
    };
  } };

  C['project.items'] = { read: true, run: function (a) {
    var p = app.project, out = [], i;
    for (i = 1; i <= p.numItems; i++) {
      var it = p.item(i), t = itemType(it);
      if (a.type && a.type !== t) continue;
      var o = { id: it.id, name: it.name, type: t, folder: it.parentFolder && it.parentFolder !== p.rootFolder ? it.parentFolder.name : null };
      if (t !== 'folder') { o.width = it.width; o.height = it.height; o.duration = it.duration; }
      if (t === 'comp') o.frameRate = it.frameRate;
      if (t === 'footage' && it.file) o.file = it.file.fsName;
      out.push(o);
    }
    return out;
  } };

  C['project.save'] = { read: true, run: function (a) {
    // Saving does not change the composition, so it never needs undoing.
    if (a.path) app.project.save(new File(a.path));
    else if (app.project.file) app.project.save();
    else fail('unsaved', 'the project has never been saved; pass "path"');
    return { file: app.project.file.fsName };
  } };

  C['comp.create'] = { run: function (a) {
    touch();
    var c = app.project.items.addComp(a.name || 'Comp 1', a.width || 1920, a.height || 1080, a.pixelAspect || 1, a.duration || 10, a.frameRate || 30);
    if (a.bgColor) c.bgColor = rgb(a.bgColor, [0, 0, 0]);
    if (a.folder) c.parentFolder = findItem(a.folder);
    if (a.open !== false) c.openInViewer();
    return compSummary(c);
  } };

  C['comp.get'] = { read: true, run: function (a) {
    var c = findComp(a.comp), layers = [], i;
    for (i = 1; i <= c.numLayers; i++) layers.push(layerSummary(c.layer(i)));
    var o = compSummary(c);
    o.layers = layers;
    var m = [];
    try { var mk = c.markerProperty; for (i = 1; i <= mk.numKeys; i++) m.push({ time: mk.keyTime(i), comment: mk.keyValue(i).comment }); } catch (e) {}
    o.markers = m;
    return o;
  } };

  C['comp.set'] = { run: function (a) {
    var c = findComp(a.comp);
    touch();
    if (a.name !== undefined) c.name = a.name;
    if (a.width) c.width = a.width;
    if (a.height) c.height = a.height;
    if (a.duration) c.duration = a.duration;
    if (a.frameRate) c.frameRate = a.frameRate;
    if (a.bgColor) c.bgColor = rgb(a.bgColor, c.bgColor);
    if (a.workAreaStart !== undefined) c.workAreaStart = a.workAreaStart;
    if (a.workAreaDuration !== undefined) c.workAreaDuration = a.workAreaDuration;
    if (a.motionBlur !== undefined) c.motionBlur = !!a.motionBlur;
    return compSummary(c);
  } };

  C['comp.open'] = { read: true, run: function (a) {
    var c = findComp(a.comp);
    c.openInViewer();
    if (a.time !== undefined) c.time = a.time;
    return { id: c.id, name: c.name };
  } };

  C['layer.add'] = { run: function (a) {
    var c = findComp(a.comp), L = c.layers, l, type = need(a.type, 'type');
    var src = null;
    if (type === 'footage' || type === 'precomp') src = findItem(need(a.item, 'item'));
    touch();
    if (type === 'text') {
      l = L.addText(a.text || '');
      var tp = l.property('ADBE Text Properties').property('ADBE Text Document');
      var td = tp.value;
      applyText(td, a);
      tp.setValue(td);
    } else if (type === 'solid' || type === 'adjustment') {
      l = L.addSolid(rgb(a.color, type === 'adjustment' ? [1, 1, 1] : [0.5, 0.5, 0.5]), a.name || (type === 'adjustment' ? 'Adjustment Layer' : 'Solid'), a.width || c.width, a.height || c.height, c.pixelAspect, a.duration || c.duration);
      if (type === 'adjustment') l.adjustmentLayer = true;
    } else if (type === 'shape') {
      l = L.addShape();
      addShapeContents(l, a);
    } else if (type === 'null') {
      l = L.addNull(a.duration || c.duration);
    } else if (type === 'camera') {
      l = L.addCamera(a.name || 'Camera', a.centerPoint || [c.width / 2, c.height / 2]);
      if (a.zoom) l.property('ADBE Camera Options Group').property('ADBE Camera Zoom').setValue(a.zoom);
    } else if (type === 'light') {
      l = L.addLight(a.name || 'Light', a.centerPoint || [c.width / 2, c.height / 2]);
      var kinds = { parallel: 'PARALLEL', spot: 'SPOT', point: 'POINT', ambient: 'AMBIENT' };
      if (a.lightType && kinds[a.lightType]) l.lightType = LightType[kinds[a.lightType]];
      if (a.color) l.property('ADBE Light Options Group').property('ADBE Light Color').setValue(rgb(a.color, [1, 1, 1]));
      if (a.intensity !== undefined) l.property('ADBE Light Options Group').property('ADBE Light Intensity').setValue(a.intensity);
    } else if (src) {
      // After Effects rejects an explicit undefined duration ("parameter 2"), so pass it only when given.
      l = a.duration !== undefined ? L.add(src, a.duration) : L.add(src);
    } else {
      fail('bad_args', 'unknown layer type: ' + type);
    }
    applyLayerSettings(c, l, a);
    return layerSummary(l);
  } };

  C['layer.set'] = { run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer);
    touch();
    if (l.locked && a.locked !== false) fail('locked', 'layer is locked: ' + l.name);
    if (a.locked === false) l.locked = false;
    applyLayerSettings(c, l, a);
    if (a.moveTo) {
      if (a.moveTo === 'top') l.moveToBeginning();
      else if (a.moveTo === 'bottom') l.moveToEnd();
      else if (a.moveTo.before !== undefined) l.moveBefore(findLayer(c, a.moveTo.before));
      else if (a.moveTo.after !== undefined) l.moveAfter(findLayer(c, a.moveTo.after));
    }
    return layerSummary(l);
  } };

  C['layer.remove'] = { run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer), name = l.name;
    touch();
    l.remove();
    return { removed: name };
  } };

  C['layer.duplicate'] = { run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer);
    touch();
    var d = l.duplicate();
    if (a.name) d.name = a.name;
    return layerSummary(d);
  } };

  C['layer.precompose'] = { run: function (a) {
    var c = findComp(a.comp), idx = [], i;
    var refs = need(a.layers, 'layers');
    for (i = 0; i < refs.length; i++) idx.push(findLayer(c, refs[i]).index);
    touch();
    var pc = c.layers.precompose(idx, a.name || 'Pre-comp', a.moveAttributes !== false);
    return compSummary(pc);
  } };

  C['layer.read'] = { read: true, run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer);
    var o = layerSummary(l);
    o.properties = readTree(l, a.depth === undefined ? 3 : a.depth, a.keys !== false, !!a.onlyChanged);
    return o;
  } };

  C['prop.get'] = { read: true, run: function (a) {
    var c = findComp(a.comp), p = findProp(findLayer(c, a.layer), a.path);
    var o = { name: p.name, matchName: p.matchName, value: a.time !== undefined ? readValue(p, p.valueAtTime(a.time, false)) : readValue(p) };
    if (p.numKeys) o.keys = readKeys(p);
    if (p.canSetExpression && p.expression) o.expression = p.expression;
    return o;
  } };

  C['prop.set'] = { run: function (a) {
    var c = findComp(a.comp), p = findProp(findLayer(c, a.layer), a.path);
    if (a.value === undefined) fail('bad_args', 'missing "value"');
    touch();
    var v = writeValue(p, a.value);
    if (a.time !== undefined) p.setValueAtTime(a.time, v);
    else if (p.numKeys > 0) p.setValueAtTime(c.time, v);
    else p.setValue(v);
    return { name: p.name, value: readValue(p) };
  } };

  C['prop.keys'] = { run: function (a) {
    var c = findComp(a.comp), p = findProp(findLayer(c, a.layer), a.path), keys = need(a.keys, 'keys'), i;
    if (!p.canVaryOverTime) fail('not_animatable', 'property cannot be animated: ' + p.name);
    touch();
    if (a.clear) while (p.numKeys > 0) p.removeKey(1);
    var made = [];
    // Set every value first, then the easing, so later keys cannot reset earlier ones.
    for (i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.time === undefined || k.value === undefined) fail('bad_args', 'every key needs "time" and "value"');
      p.setValueAtTime(k.time, writeValue(p, k.value));
    }
    var dims = fixDims(p);
    if (p.isSpatial) dims = 1;
    for (i = 0; i < keys.length; i++) {
      var kk = keys[i], idx = p.nearestKeyIndex(kk.time);
      var interp = kk.interpolation || 'bezier';
      var eIn = kk.easeIn != null ? kk.easeIn : a.ease, eOut = kk.easeOut != null ? kk.easeOut : a.ease;
      if (interp === 'hold') {
        p.setInterpolationTypeAtKey(idx, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
      } else if (interp === 'linear' || (eIn === 'linear' && eOut === 'linear')) {
        p.setInterpolationTypeAtKey(idx, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
      } else if (p.propertyValueType !== PropertyValueType.TEXT_DOCUMENT && p.propertyValueType !== PropertyValueType.SHAPE) {
        // "linear" on one side is a real linear side (constant speed), not an ease with a tiny influence
        var L = KeyframeInterpolationType.LINEAR, Bz = KeyframeInterpolationType.BEZIER;
        p.setInterpolationTypeAtKey(idx, eIn === 'linear' ? L : Bz, eOut === 'linear' ? L : Bz);
        p.setTemporalEaseAtKey(idx, toEase(eIn === 'linear' ? undefined : eIn, dims), toEase(eOut === 'linear' ? undefined : eOut, dims));
      }
      made.push({ index: idx, time: p.keyTime(idx) });
    }
    return { name: p.name, numKeys: p.numKeys, keys: made };
  } };

  C['prop.expression'] = { run: function (a) {
    var c = findComp(a.comp), p = findProp(findLayer(c, a.layer), a.path);
    if (!p.canSetExpression) fail('no_expression', 'property does not take expressions: ' + p.name);
    touch();
    p.expression = a.expression || '';
    var err = '';
    try { err = p.expressionError; } catch (e) {}
    if (err) fail('expression_error', err);
    return { name: p.name, expression: p.expression, enabled: p.expressionEnabled };
  } };

  C['text.set'] = { run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer);
    if (!(l instanceof TextLayer)) fail('not_text', 'not a text layer: ' + l.name);
    touch();
    var tp = l.property('ADBE Text Properties').property('ADBE Text Document');
    var td = tp.value;
    applyText(td, a);
    if (a.time !== undefined) tp.setValueAtTime(a.time, td); else tp.setValue(td);
    return { name: l.name, text: readText(tp.value) };
  } };

  C['effect.list'] = { read: true, run: function (a) {
    var out = [], f = a.filter ? String(a.filter).toLowerCase() : null, i;
    for (i = 0; i < app.effects.length; i++) {
      var e = app.effects[i];
      if (f && (e.displayName + ' ' + e.matchName + ' ' + e.category).toLowerCase().indexOf(f) < 0) continue;
      out.push({ name: e.displayName, matchName: e.matchName, category: e.category });
      if (out.length >= (a.limit || 200)) break;
    }
    return out;
  } };

  function resolveEffect(name) {
    for (var i = 0; i < app.effects.length; i++) {
      var e = app.effects[i];
      if (e.matchName === name || e.displayName.toLowerCase() === String(name).toLowerCase()) return e.matchName;
    }
    fail('not_found', 'effect not found: ' + name + ' (use effect.list)');
  }

  C['effect.add'] = { run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer);
    var mn = resolveEffect(need(a.effect, 'effect'));
    var fx = l.property('ADBE Effect Parade');
    if (!fx.canAddProperty(mn)) fail('cannot_add', 'this layer cannot take ' + a.effect);
    touch();
    var e = fx.addProperty(mn);
    if (a.name) e.name = a.name;
    var set = a.props || {}, k;
    for (k in set) {
      if (!set.hasOwnProperty(k)) continue;
      var p = e.property(k);
      if (!p) fail('not_found', 'effect property not found: ' + k);
      p.setValue(writeValue(p, set[k]));
    }
    return { name: e.name, matchName: e.matchName, index: e.propertyIndex, properties: readTree(e, 0, false, false) };
  } };

  C['mask.add'] = { run: function (a) {
    var c = findComp(a.comp), l = findLayer(c, a.layer);
    var masks = l.property('ADBE Mask Parade');
    touch();
    var m = masks.addProperty('ADBE Mask Atom');
    if (a.name) m.name = a.name;
    var s = new Shape(), r = a.rect || [0, 0, c.width, c.height];
    if (a.points) {
      s.vertices = a.points;
    } else if (a.shape === 'ellipse') {
      var cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2, rx = r[2] / 2, ry = r[3] / 2, k = 0.5523;
      s.vertices = [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]];
      s.inTangents = [[-rx * k, 0], [0, -ry * k], [rx * k, 0], [0, ry * k]];
      s.outTangents = [[rx * k, 0], [0, ry * k], [-rx * k, 0], [0, -ry * k]];
    } else {
      s.vertices = [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]];
    }
    s.closed = true;
    m.property('ADBE Mask Shape').setValue(s);
    var modes = { add: 'ADD', subtract: 'SUBTRACT', intersect: 'INTERSECT', none: 'NONE', lighten: 'LIGHTEN', darken: 'DARKEN', difference: 'DIFFERENCE' };
    if (a.mode && modes[a.mode]) m.maskMode = MaskMode[modes[a.mode]];
    if (a.feather !== undefined) m.property('ADBE Mask Feather').setValue([a.feather, a.feather]);
    if (a.expansion !== undefined) m.property('ADBE Mask Offset').setValue(a.expansion);
    if (a.inverted !== undefined) m.inverted = !!a.inverted;
    return { name: m.name, index: m.propertyIndex };
  } };

  C['marker.add'] = { run: function (a) {
    var c = findComp(a.comp);
    var mv = new MarkerValue(a.comment || '');
    if (a.duration) mv.duration = a.duration;
    touch();
    var prop = a.layer !== undefined ? findLayer(c, a.layer).property('ADBE Marker') : c.markerProperty;
    prop.setValueAtTime(need(a.time, 'time'), mv);
    return { time: a.time, comment: a.comment || '' };
  } };

  C['footage.import'] = { run: function (a) {
    var f = new File(need(a.path, 'path'));
    if (!f.exists) fail('no_file', 'file not found: ' + a.path);
    var io = new ImportOptions(f);
    if (a.sequence) io.sequence = true;
    if (a.as === 'comp' && io.canImportAs(ImportAsType.COMP)) io.importAs = ImportAsType.COMP;
    touch();
    var it = app.project.importFile(io);
    if (a.name) it.name = a.name;
    if (a.folder) it.parentFolder = findItem(a.folder);
    return { id: it.id, name: it.name, type: itemType(it), width: it.width, height: it.height, duration: it.duration };
  } };

  C['footage.replace'] = { run: function (a) {
    var it = findItem(need(a.item, 'item'));
    if (!(it instanceof FootageItem)) fail('not_footage', 'not a footage item: ' + a.item);
    var f = new File(need(a.path, 'path'));
    if (!f.exists) fail('no_file', 'file not found: ' + a.path);
    touch();
    if (a.sequence) it.replaceWithSequence(f, false); else it.replace(f);
    return { id: it.id, name: it.name, file: it.file ? it.file.fsName : null };
  } };

  C['frame.snapshot'] = { read: true, run: function (a) {
    var c = findComp(a.comp), out = new File(need(a.path, 'path'));
    var t = a.time === undefined ? c.time : a.time;
    if (typeof c.saveFrameToPng !== 'function') fail('unsupported', 'this After Effects version cannot save frames from a script');
    c.saveFrameToPng(t, out);
    return { path: out.fsName, time: t, width: c.width, height: c.height, bgColor: c.bgColor };
  } };

  C['render.templates'] = { run: function () {
    // Templates are listed on a render-queue item; make one, read, delete it.
    touch();
    var c = app.project.items.addComp('__acb_tmp__', 16, 16, 1, 1, 1);
    var rq = app.project.renderQueue.items.add(c);
    var o = { outputModule: rq.outputModule(1).templates, renderSettings: rq.templates };
    rq.remove();
    c.remove();
    return o;
  } };

  C['script.run'] = { run: function (a) {
    touch();
    return A.plain(eval(need(a.code, 'code')));
  } };

  A.register('aftereffects', C, {
    begin: function (label) { app.beginUndoGroup(label); },
    end: function () { app.endUndoGroup(); },
    rollback: function () { app.executeCommand(UNDO_COMMAND); }
  });
})(ACB);
