/*
 * connect-ai-adobe-mcp: the Illustrator side. ExtendScript (ES3).
 * Loaded after hosts/common/core.jsx.
 * Coordinates are artboard pixels from the top-left corner, y going down
 * (the bridge converts to Illustrator's own y-up system).
 * Illustrator has no script undo groups, so every change records how to take
 * it back (ACB.onUndo) and a failed batch replays those in reverse.
 */
(function (A) {
  var fail = A.fail, need = A.need, touch = A.touch, onUndo = A.onUndo;

  function doc() {
    if (!app.documents.length) fail('no_document', 'no document is open');
    app.coordinateSystem = CoordinateSystem.ARTBOARDCOORDINATESYSTEM;
    return app.activeDocument;
  }
  function round(n) { return Math.round(n * 100) / 100; }

  // ---------- colors ----------
  function rgb(c) {
    var k = new RGBColor();
    k.red = Math.round(c[0] * 255); k.green = Math.round(c[1] * 255); k.blue = Math.round(c[2] * 255);
    return k;
  }
  function readColor(c) {
    if (!c) return null;
    if (c.typename === 'RGBColor') return [round(c.red / 255), round(c.green / 255), round(c.blue / 255)];
    if (c.typename === 'NoColor') return null;
    return c.typename;
  }
  function applyStyle(item, a) {
    if (a.fill !== undefined) {
      if (a.fill === null) item.filled = false;
      else { item.filled = true; item.fillColor = rgb(a.fill); }
    }
    if (a.stroke !== undefined) {
      if (a.stroke === null) item.stroked = false;
      else { item.stroked = true; item.strokeColor = rgb(a.stroke); }
    }
    if (a.strokeWidth !== undefined) item.strokeWidth = a.strokeWidth;
  }

  // ---------- lookups ----------
  function findLayer(d, ref) {
    if (ref === undefined || ref === null) return d.activeLayer;
    if (typeof ref === 'number') return d.layers[ref - 1];
    try { return d.layers.getByName(ref); } catch (e) { fail('not_found', 'layer not found: ' + ref); }
  }
  function findItem(d, ref) {
    need(ref, 'item');
    if (typeof ref === 'number') {
      if (ref < 1 || ref > d.pageItems.length) fail('not_found', 'item index out of range: ' + ref);
      return d.pageItems[ref - 1];
    }
    try { return d.pageItems.getByName(ref); } catch (e) { fail('not_found', 'item not found: ' + ref); }
  }
  function box(it) {
    var b = it.visibleBounds; // [left, top, right, bottom], y up
    return [round(b[0]), round(-b[1]), round(b[2] - b[0]), round(b[1] - b[3])];
  }
  function itemInfo(it, i) {
    var o = { index: i, name: it.name, type: it.typename, box: box(it), layer: it.layer ? it.layer.name : null };
    try { if (it.opacity !== 100) o.opacity = it.opacity; } catch (e) {}
    if (it.typename === 'PathItem') { o.fill = it.filled ? readColor(it.fillColor) : null; o.stroke = it.stroked ? readColor(it.strokeColor) : null; }
    if (it.typename === 'TextFrame') { o.text = it.contents; try { o.font = it.textRange.characterAttributes.textFont.name; o.size = it.textRange.characterAttributes.size; } catch (e2) {} }
    if (it.typename === 'GroupItem') o.items = it.pageItems.length;
    return o;
  }
  function created(it, a, d) {
    if (a.name) it.name = a.name;
    if (a.opacity !== undefined) it.opacity = a.opacity;
    onUndo(function () { it.remove(); });
    return itemInfo(it, 0);
  }

  var C = {};

  C['app.info'] = { read: true, run: function () {
    return { bridge: A.version, app: 'illustrator', version: app.version, documents: app.documents.length,
      active: app.documents.length ? app.activeDocument.name : null };
  } };

  C['doc.list'] = { read: true, run: function () {
    var out = [], i;
    for (i = 0; i < app.documents.length; i++) {
      var d = app.documents[i];
      out.push({ name: d.name, path: d.saved || d.fullName ? String(d.fullName.fsName) : null, active: d === app.activeDocument });
    }
    return out;
  } };

  C['doc.info'] = { read: true, run: function () {
    var d = doc(), boards = [], layers = [], i;
    for (i = 0; i < d.artboards.length; i++) {
      var r = d.artboards[i].artboardRect;
      boards.push({ index: i + 1, name: d.artboards[i].name, width: round(r[2] - r[0]), height: round(r[1] - r[3]) });
    }
    for (i = 0; i < d.layers.length; i++) layers.push({ index: i + 1, name: d.layers[i].name, items: d.layers[i].pageItems.length, visible: d.layers[i].visible, locked: d.layers[i].locked });
    return { name: d.name, colorSpace: String(d.documentColorSpace), artboards: boards, layers: layers, items: d.pageItems.length };
  } };

  C['doc.items'] = { read: true, run: function (a) {
    var d = doc(), out = [], i, list = a.layer !== undefined ? findLayer(d, a.layer).pageItems : d.pageItems;
    for (i = 0; i < list.length && out.length < (a.limit || 300); i++) out.push(itemInfo(list[i], i + 1));
    return out;
  } };

  C['doc.new'] = { run: function (a) {
    touch();
    var d = app.documents.add(DocumentColorSpace.RGB, a.width || 1080, a.height || 1080);
    onUndo(function () { d.close(SaveOptions.DONOTSAVECHANGES); });
    app.coordinateSystem = CoordinateSystem.ARTBOARDCOORDINATESYSTEM;
    if (a.background) {
      var bg = d.pathItems.rectangle(0, 0, a.width || 1080, a.height || 1080);
      bg.name = 'Background'; bg.stroked = false; bg.filled = true; bg.fillColor = rgb(a.background);
    }
    return { name: d.name, width: a.width || 1080, height: a.height || 1080 };
  } };

  C['doc.open'] = { read: true, run: function (a) {
    var f = new File(need(a.path, 'path'));
    if (!f.exists) fail('no_file', 'file not found: ' + a.path);
    var d = app.open(f);
    return { name: d.name };
  } };

  C['doc.save'] = { read: true, run: function (a) {
    var d = doc();
    if (!a.path) { d.save(); return { path: d.fullName.fsName }; }
    var f = new File(a.path), fmt = (a.format || a.path.split('.').pop()).toLowerCase();
    if (fmt === 'pdf') d.saveAs(f, new PDFSaveOptions());
    else if (fmt === 'svg') d.exportFile(f, ExportType.SVG, new ExportOptionsSVG());
    else d.saveAs(f, new IllustratorSaveOptions());
    return { path: f.fsName, format: fmt };
  } };

  C['layer.add'] = { run: function (a) {
    var d = doc();
    touch();
    var l = d.layers.add();
    if (a.name) l.name = a.name;
    onUndo(function () { l.remove(); });
    return { name: l.name, index: 1 };
  } };

  C['shape.add'] = { run: function (a) {
    var d = doc(), L = findLayer(d, a.layer), k = a.shape || 'rect';
    // 0 is a real size (a vertical or horizontal line), so only a missing width falls back to 100.
    var x = a.x || 0, y = a.y || 0, w = a.width !== undefined ? a.width : 100, h = a.height || w, it;
    touch();
    if (k === 'ellipse') it = L.pathItems.ellipse(-y, x, w, h);
    else if (k === 'polygon') it = L.pathItems.polygon(x + w / 2, -(y + h / 2), w / 2, a.sides || 6);
    else if (k === 'star') it = L.pathItems.star(x + w / 2, -(y + h / 2), w / 2, a.innerRadius || w / 4, a.points || 5);
    else if (k === 'line') { it = L.pathItems.add(); it.setEntirePath([[x, -y], [x + w, -(y + (a.height || 0))]]); it.filled = false; it.stroked = true; }
    else if (a.cornerRadius) it = L.pathItems.roundedRectangle(-y, x, w, h, a.cornerRadius, a.cornerRadius);
    else it = L.pathItems.rectangle(-y, x, w, h);
    if (a.fill === undefined && k !== 'line') a.fill = [0.5, 0.5, 0.5];
    if (a.stroke === undefined) a.stroke = k === 'line' ? [0, 0, 0] : null;
    applyStyle(it, a);
    return created(it, a, d);
  } };

  C['path.add'] = { run: function (a) {
    var d = doc(), L = findLayer(d, a.layer), pts = need(a.points, 'points'), i, conv = [];
    for (i = 0; i < pts.length; i++) conv.push([pts[i][0], -pts[i][1]]);
    touch();
    var it = L.pathItems.add();
    it.setEntirePath(conv);
    it.closed = a.closed !== false;
    if (a.fill === undefined) a.fill = it.closed ? [0.5, 0.5, 0.5] : null;
    if (a.stroke === undefined) a.stroke = it.closed ? null : [0, 0, 0];
    applyStyle(it, a);
    return created(it, a, d);
  } };

  var JUST = { left: 'LEFT', center: 'CENTER', right: 'RIGHT', full: 'FULLJUSTIFY' };
  function styleText(tf, a) {
    // Read the attribute objects fresh every time: holding one while asking
    // for another makes Illustrator report "illegal text range".
    function ca() { return tf.textRange.characterAttributes; }
    function pa() { return tf.textRange.paragraphAttributes; }
    if (a.font) {
      var f;
      try { f = app.textFonts.getByName(a.font); } catch (e) { fail('no_font', 'font not installed: ' + a.font + ' (use the PostScript name)'); }
      ca().textFont = f;
    }
    if (a.size) ca().size = a.size;
    if (a.fill) ca().fillColor = rgb(a.fill);
    if (a.tracking !== undefined) ca().tracking = a.tracking;
    if (a.leading !== undefined) { ca().autoLeading = false; ca().leading = a.leading; }
    if (a.direction === 'rtl' || a.direction === 'ltr') {
      // Right-to-left needs the world-ready composer and a right-to-left paragraph.
      try { pa().composerEngine = a.direction === 'rtl' ? ComposerEngineType.optycaComposer : ComposerEngineType.latinCJKComposer; } catch (e1) {}
      pa().paragraphDirection = a.direction === 'rtl' ? ParagraphDirectionType.RIGHT_TO_LEFT_DIRECTION : ParagraphDirectionType.LEFT_TO_RIGHT_DIRECTION;
      if (!a.justification) a.justification = a.direction === 'rtl' ? 'right' : 'left';
    }
    if (a.justification && JUST[a.justification]) pa().justification = Justification[JUST[a.justification]];
  }

  C['text.add'] = { run: function (a) {
    var d = doc(), L = findLayer(d, a.layer), tf;
    touch();
    if (a.width) {
      var frame = L.pathItems.rectangle(-(a.y || 0), a.x || 0, a.width, a.height || a.width);
      tf = L.textFrames.areaText(frame);
    } else {
      tf = L.textFrames.add();
    }
    A.textPrefs(a);
    tf.contents = need(a.text, 'text');
    if (!a.fill) a.fill = [0, 0, 0];
    styleText(tf, a);
    if (!a.width) {
      // Point text: place by its visible top-left (or top-center / top-right for those alignments).
      var b = box(tf), x = a.x || 0;
      if (a.justification === 'center') x -= b[2] / 2;
      else if (a.justification === 'right') x -= b[2];
      tf.position = [x, -(a.y || 0)];
    }
    return created(tf, a, d);
  } };

  C['text.set'] = { run: function (a) {
    var d = doc(), tf = findItem(d, a.item);
    if (tf.typename !== 'TextFrame') fail('not_text', 'not a text frame: ' + a.item);
    var old = tf.contents;
    onUndo(function () { tf.contents = old; });
    A.textPrefs(a, old);
    if (a.text !== undefined) tf.contents = a.text;
    styleText(tf, a);
    return itemInfo(tf, 0);
  } };

  C['item.set'] = { run: function (a) {
    var d = doc(), it = findItem(d, a.item), b = it.visibleBounds;
    var old = { pos: it.position, w: it.width, h: it.height, opacity: it.opacity, name: it.name, hidden: it.hidden };
    var oldStyle = it.typename === 'PathItem' ? { filled: it.filled, fill: it.fillColor, stroked: it.stroked, stroke: it.strokeColor, sw: it.strokeWidth } : null;
    var rotated = 0;
    onUndo(function () {
      if (rotated) it.rotate(-rotated);
      it.width = old.w; it.height = old.h; it.position = old.pos; it.opacity = old.opacity; it.name = old.name; it.hidden = old.hidden;
      if (oldStyle) { it.filled = oldStyle.filled; if (oldStyle.filled) it.fillColor = oldStyle.fill; it.stroked = oldStyle.stroked; if (oldStyle.stroked) it.strokeColor = oldStyle.stroke; it.strokeWidth = oldStyle.sw; }
    });
    if (a.name !== undefined) it.name = a.name;
    if (a.width !== undefined) it.width = a.width;
    if (a.height !== undefined) it.height = a.height;
    if (a.x !== undefined || a.y !== undefined) it.position = [a.x !== undefined ? a.x : b[0], a.y !== undefined ? -a.y : b[1]];
    if (a.rotate) { it.rotate(a.rotate); rotated = a.rotate; }
    if (a.opacity !== undefined) it.opacity = a.opacity;
    if (a.hidden !== undefined) it.hidden = !!a.hidden;
    if (it.typename === 'PathItem') applyStyle(it, a);
    if (a.order === 'front') it.zOrder(ZOrderMethod.BRINGTOFRONT);
    else if (a.order === 'back') it.zOrder(ZOrderMethod.SENDTOBACK);
    return itemInfo(it, 0);
  } };

  C['item.duplicate'] = { run: function (a) {
    var d = doc(), it = findItem(d, a.item);
    touch();
    var c = it.duplicate();
    if (a.dx || a.dy) c.translate(a.dx || 0, -(a.dy || 0));
    return created(c, a, d);
  } };

  C['item.remove'] = { run: function (a) {
    var d = doc(), it = findItem(d, a.item), name = it.name;
    // Keep a hidden copy so a failed batch can bring it back.
    var keep = it.duplicate();
    keep.hidden = true;
    onUndo(function () { keep.hidden = false; });
    A.onCommit(function () { keep.remove(); });
    it.remove();
    return { removed: name };
  } };

  C['group.create'] = { run: function (a) {
    var d = doc(), refs = need(a.items, 'items'), items = [], i;
    for (i = 0; i < refs.length; i++) items.push(findItem(d, refs[i]));
    touch();
    var g = items[0].layer.groupItems.add();
    for (i = items.length - 1; i >= 0; i--) items[i].move(g, ElementPlacement.PLACEATBEGINNING);
    if (a.name) g.name = a.name;
    return itemInfo(g, 0);
  } };

  C['image.place'] = { run: function (a) {
    var d = doc(), L = findLayer(d, a.layer), f = new File(need(a.path, 'path'));
    if (!f.exists) fail('no_file', 'file not found: ' + a.path);
    touch();
    var it = L.placedItems.add();
    it.file = f;
    if (a.width) { var r = it.height / it.width; it.width = a.width; it.height = a.width * r; }
    it.position = [a.x || 0, -(a.y || 0)];
    if (a.embed) it.embed();
    return created(it, a, d);
  } };

  C['export'] = { read: true, run: function (a) {
    var d = doc(), f = new File(need(a.path, 'path')), fmt = (a.format || a.path.split('.').pop()).toLowerCase();
    if (a.artboard) d.artboards.setActiveArtboardIndex(a.artboard - 1);
    if (fmt === 'png') {
      var o = new ExportOptionsPNG24();
      o.artBoardClipping = true; o.antiAliasing = true; o.transparency = a.transparent !== false;
      o.horizontalScale = o.verticalScale = (a.scale || 1) * 100;
      d.exportFile(f, ExportType.PNG24, o);
    } else if (fmt === 'jpg' || fmt === 'jpeg') {
      var j = new ExportOptionsJPEG();
      j.artBoardClipping = true; j.qualitySetting = 90; j.horizontalScale = j.verticalScale = (a.scale || 1) * 100;
      d.exportFile(f, ExportType.JPEG, j);
    } else if (fmt === 'svg') {
      d.exportFile(f, ExportType.SVG, new ExportOptionsSVG());
    } else if (fmt === 'pdf') {
      d.saveAs(f, new PDFSaveOptions());
    } else fail('bad_args', 'unknown format: ' + fmt);
    var r = d.artboards[d.artboards.getActiveArtboardIndex()].artboardRect;
    return { path: f.fsName, format: fmt, width: round((r[2] - r[0]) * (a.scale || 1)), height: round((r[1] - r[3]) * (a.scale || 1)) };
  } };

  C['script.run'] = { run: function (a) {
    touch();
    return A.plain(eval(need(a.code, 'code')));
  } };

  A.register('illustrator', C, {});
})(ACB);
