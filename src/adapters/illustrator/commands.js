// The Illustrator command catalog. Positions are artboard pixels from the
// top-left corner with y going down; colors are [r, g, b] from 0 to 1.

const num = (description) => ({ type: 'number', description });
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const ref = (description) => ({ type: ['integer', 'string'], description });
const color = (description = 'RGB 0..1, or null for none.') => ({ type: ['array', 'null'], items: { type: 'number' }, description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const ITEM = ref('Item name, or its index in doc.items (1 = topmost).');
const LAYER = ref('Layer name or index. Default: the active layer.');
const STYLE = { fill: color(), stroke: color(), strokeWidth: num(''), opacity: num('0..100.'), name: str('') };
const TEXT = {
  font: str('PostScript font name, e.g. "thmanyahsans-Bold".'), size: num('Points.'), fill: color(),
  justification: { enum: ['left', 'center', 'right', 'full'] }, direction: { enum: ['rtl', 'ltr'], description: 'Right-to-left paragraphs. Set automatically when the text has Arabic, Persian, Urdu or Hebrew letters.' },
  tracking: num(''), leading: num(''),
  digits: { enum: ['latin', 'arabic'], description: '"arabic" writes 0-9 as Arabic-Indic digits.' },
};

export const COMMANDS = {
  'app.info': { read: true, title: 'Illustrator version and open documents', args: obj({}) },
  'doc.list': { read: true, title: 'List open documents', args: obj({}) },
  'doc.info': { read: true, title: 'Read the active document: artboards, layers, item count', args: obj({}) },
  'doc.items': { read: true, title: 'List items with type, box [x, y, w, h], colors and text', args: obj({ layer: LAYER, limit: num('Default 300.') }) },
  'doc.new': { title: 'Create an RGB document (optionally with a background color)', args: obj({ width: num('Default 1080.'), height: num('Default 1080.'), background: color() }) },
  'doc.open': { read: true, writesFiles: true, title: 'Open a file', args: obj({ path: str('Absolute path.') }, ['path']) },
  'doc.save': { read: true, writesFiles: true, title: 'Save the document (.ai, .pdf or .svg by extension)', args: obj({ path: str('Absolute path; omit to save in place.'), format: { enum: ['ai', 'pdf', 'svg'] } }) },
  'layer.add': { title: 'Add a layer', args: obj({ name: str('') }) },
  'shape.add': {
    title: 'Draw a rectangle (rounded), ellipse, polygon, star or line',
    args: obj({ shape: { enum: ['rect', 'ellipse', 'polygon', 'star', 'line'] }, x: num(''), y: num(''), width: num(''), height: num(''), cornerRadius: num(''), sides: num(''), points: num(''), innerRadius: num(''), layer: LAYER, ...STYLE }),
  },
  'path.add': { title: 'Draw a path through points', args: obj({ points: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, closed: bool('Default true.'), layer: LAYER, ...STYLE }, ['points']) },
  'text.add': {
    title: 'Add text: point text at x, y, or area text when width is given',
    args: obj({ text: str(''), x: num(''), y: num('Top of the text.'), width: num('Area text width.'), height: num(''), layer: LAYER, name: str(''), opacity: num(''), ...TEXT }, ['text']),
  },
  'text.set': { title: 'Change a text item: contents and style', args: obj({ item: ITEM, text: str(''), ...TEXT }, ['item']) },
  'item.set': {
    title: 'Move, resize, rotate, recolor, rename, hide or reorder an item',
    args: obj({ item: ITEM, x: num(''), y: num(''), width: num(''), height: num(''), rotate: num('Degrees, counter-clockwise.'), hidden: bool(''), order: { enum: ['front', 'back'] }, ...STYLE }, ['item']),
  },
  'item.duplicate': { title: 'Duplicate an item, optionally offset', args: obj({ item: ITEM, dx: num(''), dy: num(''), name: str('') }, ['item']) },
  'item.remove': { title: 'Delete an item', args: obj({ item: ITEM }, ['item']) },
  'group.create': { title: 'Group items', args: obj({ items: { type: 'array', items: { type: ['integer', 'string'] } }, name: str('') }, ['items']) },
  'image.place': { title: 'Place an image file', args: obj({ path: str('Absolute path.'), x: num(''), y: num(''), width: num(''), embed: bool(''), layer: LAYER, name: str('') }, ['path']) },
  'export': { read: true, writesFiles: true, title: 'Export the active artboard as PNG, JPG, SVG or PDF', args: obj({ path: str('Absolute path; the extension picks the format.'), format: { enum: ['png', 'jpg', 'svg', 'pdf'] }, artboard: num(''), scale: num('PNG/JPG scale, default 1.'), transparent: bool('PNG transparency, default true.') }, ['path']) },
};
