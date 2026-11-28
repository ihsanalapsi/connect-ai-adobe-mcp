/*
 * connect-ai-adobe-mcp: the Photoshop side. ExtendScript (ES3).
 * Loaded after hosts/common/core.jsx.
 * A batch on an open document becomes one history step (suspendHistory); if it
 * fails, the document goes back to the step before it, and documents the batch
 * created are closed. Units are pixels; colors are [r, g, b] from 0 to 1.
 */
(function (A) {
  var fail = A.fail, need = A.need, touch = A.touch, onUndo = A.onUndo;
  var cTID = function (s) { return charIDToTypeID(s); };
  var sTID = function (s) { return stringIDToTypeID(s); };

  function doc() {
    if (!app.documents.length) fail('no_document', 'no document is open');
    return app.activeDocument;
  }
  function px(v) { return Math.round(v.as('px') * 100) / 100; }
  function color(c) {
    var k = new SolidColor();
    k.rgb.red = Math.round(c[0] * 255); k.rgb.green = Math.round(c[1] * 255); k.rgb.blue = Math.round(c[2] * 255);
    return k;
  }

  // ---------- layers ----------
  function kindOf(l) {
    if (l.typename === 'LayerSet') return 'group';
    var k = String(l.kind).replace('LayerKind.', '').toLowerCase();
    return k;
  }
  function info(l) {
    var o = { id: l.id, name: l.name, kind: kindOf(l), visible: l.visible, opacity: Math.round(l.opacity) };
    try { o.blendMode = String(l.blendMode).replace('BlendMode.', '').toLowerCase(); } catch (e) {}
    try { var b = l.bounds; o.box = [px(b[0]), px(b[1]), px(b[2]) - px(b[0]), px(b[3]) - px(b[1])]; } catch (e2) {}
    if (o.kind === 'text') { try { o.text = l.textItem.contents; o.font = l.textItem.font; o.size = Math.round(l.textItem.size.as('px')); } catch (e3) {} }
    if (o.kind === 'group') o.layers = l.layers.length;
    return o;
  }
  function tree(container, depth, out, path) {
    for (var i = 0; i < container.layers.length; i++) {
      var l = container.layers[i], o = info(l);
      o.path = path ? path + '/' + l.name : l.name;
      out.push(o);
      if (l.typename === 'LayerSet' && depth > 0) tree(l, depth - 1, out, o.path);
    }
    return out;
  }
  function findLayer(d, ref) {
    if (ref === undefined || ref === null) return d.activeLayer;
    var found = null;
    (function scan(c) {
      for (var i = 0; i < c.layers.length && !found; i++) {
        var l = c.layers[i];
        if (l.id === ref || l.name === ref) { found = l; return; }
        if (l.typename === 'LayerSet') scan(l);
      }
    })(d);
    if (!found) fail('not_found', 'layer not found: ' + ref);
    return found;
  }
  function track(l) {
    // New layers are taken back by the history rollback; nothing to record.
    return info(l);
  }

  // ---------- selections ----------
  function selectRect(d, x, y, w, h) {
    d.selection.select([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  }
  function selectEllipse(x, y, w, h) {
    var desc = new ActionDescriptor(), ref = new ActionReference(), e = new ActionDescriptor();
    ref.putProperty(cTID('Chnl'), cTID('fsel'));
    desc.putReference(cTID('null'), ref);
    e.putUnitDouble(cTID('Top '), cTID('#Pxl'), y);
    e.putUnitDouble(cTID('Left'), cTID('#Pxl'), x);
    e.putUnitDouble(cTID('Btom'), cTID('#Pxl'), y + h);
    e.putUnitDouble(cTID('Rght'), cTID('#Pxl'), x + w);
    desc.putObject(cTID('T   '), cTID('Elps'), e);
    desc.putBoolean(cTID('AntA'), true);
    executeAction(cTID('setd'), desc, DialogModes.NO);
  }

  var BLEND = { normal: 'NORMAL', multiply: 'MULTIPLY', screen: 'SCREEN', overlay: 'OVERLAY', 'soft light': 'SOFTLIGHT', 'hard light': 'HARDLIGHT',
    darken: 'DARKEN', lighten: 'LIGHTEN', difference: 'DIFFERENCE', color: 'COLORBLEND', luminosity: 'LUMINOSITY', 'color dodge': 'COLORDODGE',
    'linear dodge': 'LINEARDODGE', 'color burn': 'COLORBURN', hue: 'HUE', saturation: 'SATURATION' };
  var JUST = { left: 'LEFT', center: 'CENTER', right: 'RIGHT' };

  function styleText(ti, a) {
    if (a.font) ti.font = a.font;
    if (a.size) ti.size = new UnitValue(a.size, 'px');
    if (a.color) ti.color = color(a.color);
    if (a.tracking !== undefined) ti.tracking = a.tracking;
    if (a.leading !== undefined) { ti.useAutoLeading = false; ti.leading = new UnitValue(a.leading, 'px'); }
    if (a.direction === 'rtl' && !a.justification) a.justification = 'right';
    if (a.justification && JUST[a.justification]) ti.justification = Justification[JUST[a.justification]];
    if (a.width) {
      ti.kind = TextType.PARAGRAPHTEXT;
      ti.width = new UnitValue(a.width, 'px');
      ti.height = new UnitValue(a.height || a.size * 4 || 200, 'px');
    }
  }

  /** Paragraph direction of the active text layer (the DOM has no property for it). */
  function setDirection(rtl) {
    var ref = new ActionReference();
    ref.putEnumerated(cTID('Lyr '), cTID('Ordn'), cTID('Trgt'));
    var tk = executeActionGet(ref).getObjectValue(sTID('textKey'));
    var ranges = tk.getList(sTID('paragraphStyleRange')), list = new ActionList(), i;
    for (i = 0; i < ranges.count; i++) {
      var r = ranges.getObjectValue(i);
      var ps = r.getObjectValue(sTID('paragraphStyle'));
      ps.putEnumerated(sTID('directionType'), sTID('directionType'), sTID(rtl ? 'dirRightToLeft' : 'dirLeftToRight'));
      ps.putEnumerated(sTID('textComposerEngine'), sTID('textComposerEngine'), sTID('textOptycaComposer'));
      r.putObject(sTID('paragraphStyle'), sTID('paragraphStyle'), ps);
      list.putObject(sTID('paragraphStyleRange'), r);
    }
    tk.putList(sTID('paragraphStyleRange'), list);
    var d = new ActionDescriptor(), target = new ActionReference();
    target.putEnumerated(cTID('TxLr'), cTID('Ordn'), cTID('Trgt'));
    d.putReference(cTID('null'), target);
    d.putObject(cTID('T   '), cTID('TxLr'), tk);
    executeAction(cTID('setd'), d, DialogModes.NO);
  }

  var C = {};

  C['app.info'] = { read: true, run: function () {
    return { bridge: A.version, app: 'photoshop', version: app.version, documents: app.documents.length, active: app.documents.length ? app.activeDocument.name : null };
  } };

  C['doc.list'] = { read: true, run: function () {
    var out = [], i;
    for (i = 0; i < app.documents.length; i++) {
      var d = app.documents[i], p = null;
      try { p = d.fullName.fsName; } catch (e) {}
      out.push({ name: d.name, path: p, width: px(d.width), height: px(d.height), active: d === app.activeDocument });
    }
    return out;
  } };

  C['doc.info'] = { read: true, run: function () {
    var d = doc();
    return { name: d.name, width: px(d.width), height: px(d.height), resolution: d.resolution, mode: String(d.mode), bitsPerChannel: String(d.bitsPerChannel), layers: d.layers.length, activeLayer: d.activeLayer.name };
  } };

  C['layers.list'] = { read: true, run: function (a) { return tree(doc(), a.depth === undefined ? 5 : a.depth, [], ''); } };

  C['doc.new'] = { run: function (a) {
    touch();
    var d = app.documents.add(new UnitValue(a.width || 1080, 'px'), new UnitValue(a.height || 1080, 'px'), a.resolution || 72, a.name || 'Untitled', NewDocumentMode.RGB, a.background ? DocumentFill.WHITE : DocumentFill.TRANSPARENT);
    onUndo(function () { d.close(SaveOptions.DONOTSAVECHANGES); });
    if (a.background) {
      d.selection.selectAll();
      d.selection.fill(color(a.background));
      d.selection.deselect();
    }
    return { name: d.name, width: px(d.width), height: px(d.height) };
  } };

  C['doc.open'] = { read: true, run: function (a) {
    var f = new File(need(a.path, 'path'));
    if (!f.exists) fail('no_file', 'file not found: ' + a.path);
    var d = app.open(f);
    return { name: d.name, width: px(d.width), height: px(d.height) };
  } };

  C['doc.save'] = { read: true, run: function (a) {
    var d = doc();
    if (!a.path) { d.save(); return { path: d.fullName.fsName }; }
    var o = new PhotoshopSaveOptions();
    o.layers = true;
    d.saveAs(new File(a.path), o, false);
    return { path: a.path };
  } };

  C['layer.add'] = { run: function (a) {
    var d = doc(), type = a.type || 'pixel', l;
    touch();
    if (type === 'group') {
      l = d.layerSets.add();
    } else {
      l = d.artLayers.add();
      if (type === 'text') {
        l.kind = LayerKind.TEXT;
        var ti = l.textItem;
        A.textPrefs(a);
        ti.contents = need(a.text, 'text');
        if (!a.color) a.color = [0, 0, 0];
        styleText(ti, a);
        ti.position = [new UnitValue(a.x || 0, 'px'), new UnitValue(a.y || 0, 'px')];
        if (a.direction) { d.activeLayer = l; setDirection(a.direction === 'rtl'); }
      } else if (type === 'rect' || type === 'ellipse' || type === 'fill') {
        var x = a.x || 0, y = a.y || 0, w = a.width || px(d.width), h = a.height || (type === 'fill' ? px(d.height) : w);
        if (type === 'ellipse') selectEllipse(x, y, w, h); else selectRect(d, x, y, w, h);
        if (a.color) d.selection.fill(color(a.color));
        if (a.stroke) d.selection.stroke(color(a.stroke), a.strokeWidth || 4, StrokeLocation.INSIDE);
        d.selection.deselect();
      }
    }
    if (a.name) l.name = a.name;
    if (a.opacity !== undefined) l.opacity = a.opacity;
    if (a.blendMode) {
      var bm = BLEND[String(a.blendMode).toLowerCase()];
      if (!bm) fail('bad_args', 'unknown blend mode: ' + a.blendMode);
      l.blendMode = BlendMode[bm];
    }
    return track(l);
  } };

  C['text.set'] = { run: function (a) {
    var d = doc(), l = findLayer(d, a.layer);
    if (l.kind !== LayerKind.TEXT) fail('not_text', 'not a text layer: ' + l.name);
    touch();
    A.textPrefs(a, l.textItem.contents);
    if (a.text !== undefined) l.textItem.contents = a.text;
    styleText(l.textItem, a);
    if (a.x !== undefined || a.y !== undefined) l.textItem.position = [new UnitValue(a.x || 0, 'px'), new UnitValue(a.y || 0, 'px')];
    if (a.direction) { d.activeLayer = l; setDirection(a.direction === 'rtl'); }
    return info(l);
  } };

  C['layer.set'] = { run: function (a) {
    var d = doc(), l = findLayer(d, need(a.layer, 'layer'));
    touch();
    if (a.name !== undefined) l.name = a.name;
    if (a.visible !== undefined) l.visible = !!a.visible;
    if (a.opacity !== undefined) l.opacity = a.opacity;
    if (a.blendMode) {
      var bm = BLEND[String(a.blendMode).toLowerCase()];
      if (!bm) fail('bad_args', 'unknown blend mode: ' + a.blendMode);
      l.blendMode = BlendMode[bm];
    }
    if (a.scale) l.resize(a.scale[0], a.scale.length > 1 ? a.scale[1] : a.scale[0], AnchorPosition.MIDDLECENTER);
    if (a.rotate) l.rotate(a.rotate, AnchorPosition.MIDDLECENTER);
    if (a.x !== undefined || a.y !== undefined) {
      var b = l.bounds;
      l.translate(new UnitValue((a.x !== undefined ? a.x : px(b[0])) - px(b[0]), 'px'), new UnitValue((a.y !== undefined ? a.y : px(b[1])) - px(b[1]), 'px'));
    }
    if (a.order === 'top') l.move(d, ElementPlacement.PLACEATBEGINNING);
    else if (a.order === 'bottom') l.move(d.layers[d.layers.length - 1], ElementPlacement.PLACEBEFORE);
    return info(l);
  } };

  C['layer.remove'] = { run: function (a) {
    var d = doc(), l = findLayer(d, need(a.layer, 'layer')), name = l.name;
    touch();
    l.remove();
    return { removed: name };
  } };

  C['layer.duplicate'] = { run: function (a) {
    var d = doc(), l = findLayer(d, need(a.layer, 'layer'));
    touch();
    var c = l.duplicate();
    if (a.name) c.name = a.name;
    return info(c);
  } };

  C['image.place'] = { run: function (a) {
    var d = doc(), f = new File(need(a.path, 'path'));
    if (!f.exists) fail('no_file', 'file not found: ' + a.path);
    touch();
    var desc = new ActionDescriptor();
    desc.putPath(cTID('null'), f);
    desc.putEnumerated(cTID('FTcs'), cTID('QCSt'), cTID('Qcsa'));
    executeAction(cTID('Plc '), desc, DialogModes.NO);
    var l = d.activeLayer, b = l.bounds;
    if (a.width) {
      var pct = a.width / (px(b[2]) - px(b[0])) * 100;
      l.resize(pct, pct, AnchorPosition.TOPLEFT);
      b = l.bounds;
    }
    if (a.x !== undefined || a.y !== undefined) l.translate(new UnitValue((a.x || 0) - px(b[0]), 'px'), new UnitValue((a.y || 0) - px(b[1]), 'px'));
    if (a.name) l.name = a.name;
    return info(l);
  } };

  C['filter.apply'] = { run: function (a) {
    var d = doc(), l = findLayer(d, a.layer), f = need(a.filter, 'filter');
    if (l.typename !== 'ArtLayer' || l.kind !== LayerKind.NORMAL) fail('not_pixels', 'filters need a pixel layer (rasterize first): ' + l.name);
    touch();
    if (f === 'gaussianBlur') l.applyGaussianBlur(a.radius || 5);
    else if (f === 'motionBlur') l.applyMotionBlur(a.angle || 0, a.distance || 20);
    else if (f === 'addNoise') l.applyAddNoise(a.amount || 5, NoiseDistribution.GAUSSIAN, !!a.monochromatic);
    else if (f === 'unsharpMask') l.applyUnSharpMask(a.amount || 80, a.radius || 1, a.threshold || 0);
    else if (f === 'desaturate') l.desaturate();
    else if (f === 'invert') l.invert();
    else if (f === 'brightnessContrast') l.adjustBrightnessContrast(a.brightness || 0, a.contrast || 0);
    else fail('bad_args', 'unknown filter: ' + f);
    return info(l);
  } };

  C['layer.rasterize'] = { run: function (a) {
    var d = doc(), l = findLayer(d, a.layer);
    touch();
    l.rasterize(RasterizeType.ENTIRELAYER);
    return info(l);
  } };

  C['export'] = { read: true, run: function (a) {
    var d = doc(), f = new File(need(a.path, 'path')), fmt = (a.format || a.path.split('.').pop()).toLowerCase();
    if (fmt === 'png') {
      var o = new PNGSaveOptions();
      d.saveAs(f, o, true, Extension.LOWERCASE);
    } else if (fmt === 'jpg' || fmt === 'jpeg') {
      var j = new JPEGSaveOptions();
      j.quality = a.quality || 10;
      d.saveAs(f, j, true, Extension.LOWERCASE);
    } else fail('bad_args', 'unknown format: ' + fmt);
    return { path: f.fsName, format: fmt, width: px(d.width), height: px(d.height) };
  } };

  C['script.run'] = { run: function (a) {
    touch();
    return A.plain(eval(need(a.code, 'code')));
  } };

  // ---------- history ----------
  var saved = null;
  A.register('photoshop', C, {
    enter: function () {
      saved = { ruler: app.preferences.rulerUnits, type: app.preferences.typeUnits, dialogs: app.displayDialogs, doc: null, state: null };
      app.preferences.rulerUnits = Units.PIXELS;
      app.preferences.typeUnits = TypeUnits.PIXELS;
      app.displayDialogs = DialogModes.NO;
    },
    begin: function () {
      if (app.documents.length) { saved.doc = app.activeDocument; saved.state = saved.doc.activeHistoryState; }
    },
    wrap: function (label, run) {
      if (!saved.doc) return false;
      saved.doc.suspendHistory(label, 'ACB.__run()');
      return true;
    },
    rollback: function () {
      if (!saved.doc) return true; // documents the batch made are closed by the inverse log
      app.activeDocument = saved.doc;
      saved.doc.activeHistoryState = saved.state;
      return true;
    },
    leave: function () {
      app.preferences.rulerUnits = saved.ruler;
      app.preferences.typeUnits = saved.type;
      app.displayDialogs = saved.dialogs;
    }
  });
})(ACB);
