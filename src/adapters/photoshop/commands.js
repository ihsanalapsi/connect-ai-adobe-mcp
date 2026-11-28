// The Photoshop command catalog. Pixels from the top-left corner; colors are
// [r, g, b] from 0 to 1.

const num = (description) => ({ type: 'number', description });
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const ref = (description) => ({ type: ['integer', 'string'], description });
const color = (description = 'RGB 0..1.') => ({ type: 'array', items: { type: 'number' }, description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const LAYER = ref('Layer id or name. Default: the active layer.');
const TEXT = {
  font: str('PostScript font name, e.g. "thmanyahsans-Bold".'), size: num('Pixels.'), color: color(),
  justification: { enum: ['left', 'center', 'right'] }, direction: { enum: ['rtl', 'ltr'], description: 'Right-aligned right-to-left text. Set automatically when the text has Arabic, Persian, Urdu or Hebrew letters.' },
  tracking: num(''), leading: num('Pixels.'),
  digits: { enum: ['latin', 'arabic'], description: '"arabic" writes 0-9 as Arabic-Indic digits.' }, width: num('Paragraph text box width (otherwise point text).'), height: num(''),
};
const BLEND = str('e.g. "normal", "screen", "multiply", "overlay", "soft light".');

export const COMMANDS = {
  'app.info': { read: true, title: 'Photoshop version and open documents', args: obj({}) },
  'doc.list': { read: true, title: 'List open documents', args: obj({}) },
  'doc.info': { read: true, title: 'Read the active document: size, resolution, mode, layer count', args: obj({}) },
  'layers.list': { read: true, title: 'List layers (nested groups included) with kind, box [x, y, w, h], opacity, blend mode and text', args: obj({ depth: num('Group depth, default 5.') }) },
  'doc.new': { title: 'Create an RGB document (transparent, or filled with a background color)', args: obj({ width: num('Default 1080.'), height: num('Default 1080.'), resolution: num('Default 72.'), name: str(''), background: color() }) },
  'doc.open': { read: true, writesFiles: true, title: 'Open a file', args: obj({ path: str('Absolute path.') }, ['path']) },
  'doc.save': { read: true, writesFiles: true, title: 'Save as PSD (keeps layers)', args: obj({ path: str('Absolute .psd path; omit to save in place.') }) },
  'layer.add': {
    title: 'Add a layer: text, filled rectangle or ellipse (with optional stroke), full fill, empty pixel layer or group',
    args: obj({
      type: { enum: ['text', 'rect', 'ellipse', 'fill', 'pixel', 'group'] }, name: str(''), text: str(''), x: num('Text: baseline start. Shapes: left.'), y: num('Text: baseline. Shapes: top.'),
      ...TEXT, stroke: color('Shape stroke color.'), strokeWidth: num(''), opacity: num('0..100.'), blendMode: BLEND,
    }),
  },
  'text.set': { title: 'Change a text layer: text, style, position', args: obj({ layer: LAYER, text: str(''), x: num(''), y: num(''), ...TEXT }) },
  'layer.set': {
    title: 'Change a layer: name, visibility, opacity, blend mode, move to x/y, scale %, rotate, order',
    args: obj({ layer: LAYER, name: str(''), visible: bool(''), opacity: num(''), blendMode: BLEND, x: num('New left.'), y: num('New top.'), scale: { type: 'array', items: { type: 'number' }, description: '[percent] or [x%, y%].' }, rotate: num('Degrees.'), order: { enum: ['top', 'bottom'] } }, ['layer']),
  },
  'layer.remove': { title: 'Delete a layer', args: obj({ layer: LAYER }, ['layer']) },
  'layer.duplicate': { title: 'Duplicate a layer', args: obj({ layer: LAYER, name: str('') }, ['layer']) },
  'layer.rasterize': { title: 'Rasterize a text, shape or smart object layer', args: obj({ layer: LAYER }) },
  'image.place': { title: 'Place an image file as a smart object, optionally sized and positioned', args: obj({ path: str('Absolute path.'), x: num(''), y: num(''), width: num(''), name: str('') }, ['path']) },
  'filter.apply': {
    title: 'Apply a filter or adjustment to a pixel layer',
    args: obj({ layer: LAYER, filter: { enum: ['gaussianBlur', 'motionBlur', 'addNoise', 'unsharpMask', 'desaturate', 'invert', 'brightnessContrast'] }, radius: num(''), angle: num(''), distance: num(''), amount: num(''), threshold: num(''), monochromatic: bool(''), brightness: num(''), contrast: num('') }, ['filter']),
  },
  'export': { read: true, writesFiles: true, title: 'Export a flattened copy as PNG or JPG (the document stays as it is)', args: obj({ path: str('Absolute path; the extension picks the format.'), format: { enum: ['png', 'jpg'] }, quality: num('JPG quality 1..12.') }, ['path']) },
};
