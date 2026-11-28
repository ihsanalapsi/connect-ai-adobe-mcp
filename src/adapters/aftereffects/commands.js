// The After Effects command catalog: one entry per command the host script
// understands. Each entry becomes an MCP tool (ae_<name>) and can also be sent
// inside ae_batch. Schemas are plain JSON Schema.

const num = (description) => ({ type: 'number', description });
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const color = (description = 'RGB color, each channel 0..1, e.g. [0.91, 0.02, 0.03]') => ({ type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 4, description });
const vec = (description) => ({ type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3, description });
const ref = (description) => ({ type: ['integer', 'string'], description });
const any = (description) => ({ description });

const COMP = ref('Composition id (number) or name. Omit to use the active composition.');
const LAYER = ref('Layer index (1 = top) or layer name.');
const PATH = {
  type: ['string', 'array'],
  items: { type: ['string', 'integer'] },
  description: 'Property path. Shortcuts: "position", "scale", "rotation", "opacity", "anchor point", "source text". Or names/match names joined by "/", e.g. "ADBE Effect Parade/Gaussian Blur/Blurriness", or an array of segments.',
};
const EASE = {
  description: '"easy" (default), "strong", "linear" (constant speed on that side), or {"speed": number, "influence": 0.1..100}. Speed is in the property\'s units per second; for a size, scale or colour it applies to every dimension, so give speed 0 there unless all dimensions move together.',
};
const TEXT_STYLE = {
  font: str('PostScript font name, e.g. "Thmanyah-Bold" or "Arial-BoldMT".'),
  fontSize: num('Font size in pixels.'),
  fillColor: color(),
  strokeColor: color(),
  strokeWidth: num('Stroke width.'),
  justification: { enum: ['left', 'center', 'right', 'full'] },
  direction: { enum: ['rtl', 'ltr'], description: 'Right-to-left paragraphs with the world-ready composer. Set automatically when the text has Arabic, Persian, Urdu or Hebrew letters.' },
  tracking: num('Tracking.'),
  leading: num('Leading in pixels.'),
  allCaps: bool('All caps.'),
  digits: { enum: ['latin', 'arabic'], description: '"arabic" writes 0-9 as Arabic-Indic digits.' },
  fauxBold: bool('Faux bold.'),
};

function obj(properties, required = []) {
  return { type: 'object', properties, required, additionalProperties: false };
}

export const COMMANDS = {
  'app.info': {
    read: true,
    title: 'After Effects version and the open project',
    args: obj({}),
  },
  'project.info': {
    read: true,
    title: 'Read the project: file, every composition with its size, length and frame rate',
    args: obj({}),
  },
  'project.items': {
    read: true,
    title: 'List project items (comps, footage, solids, folders) with ids',
    args: obj({ type: { enum: ['comp', 'footage', 'solid', 'folder', 'placeholder'] } }),
  },
  'project.save': {
    read: true,
    writesFiles: true,
    title: 'Save the project (pass "path" the first time)',
    args: obj({ path: str('Absolute .aep path. Needed when the project was never saved.') }),
  },
  'comp.create': {
    title: 'Create a composition',
    args: obj({
      name: str('Name.'), width: num('Default 1920.'), height: num('Default 1080.'),
      duration: num('Seconds, default 10.'), frameRate: num('Default 30.'), pixelAspect: num('Default 1.'),
      bgColor: color(), folder: ref('Folder id or name.'), open: bool('Open in the viewer (default true).'),
    }),
  },
  'comp.get': {
    read: true,
    title: 'Read a composition: settings, every layer (type, timing, parent, effects) and markers',
    args: obj({ comp: COMP }),
  },
  'comp.set': {
    title: 'Change composition settings',
    args: obj({
      comp: COMP, name: str('New name.'), width: num(''), height: num(''), duration: num('Seconds.'),
      frameRate: num(''), bgColor: color(), workAreaStart: num('Seconds.'), workAreaDuration: num('Seconds.'),
      motionBlur: bool('Composition motion blur switch.'),
    }),
  },
  'comp.open': {
    read: true,
    title: 'Open a composition in the viewer, optionally at a time',
    args: obj({ comp: COMP, time: num('Seconds.') }),
  },
  'layer.add': {
    title: 'Add a layer: text, solid, shape, null, camera, light, adjustment, footage or precomp',
    args: obj({
      comp: COMP,
      type: { enum: ['text', 'solid', 'shape', 'null', 'camera', 'light', 'adjustment', 'footage', 'precomp'] },
      name: str('Layer name.'),
      text: str('Text for text layers.'),
      ...TEXT_STYLE,
      color: color('Solid, adjustment or light color.'),
      width: num('Solid width (default comp width).'), height: num('Solid height.'),
      duration: num('Layer duration in seconds.'),
      item: ref('Project item id or name, for footage and precomp layers.'),
      shape: { enum: ['rect', 'ellipse', 'star', 'polygon'], description: 'Shape layers.' },
      size: vec('Shape size [w, h].'), roundness: num('Rectangle corner roundness.'), points: num('Star or polygon points.'),
      fill: { type: ['array', 'null'], items: { type: 'number' }, description: 'Shape fill color, or null for none.' },
      stroke: color('Shape stroke color.'), strokeWidth: num('Shape stroke width.'),
      lightType: { enum: ['parallel', 'spot', 'point', 'ambient'] }, intensity: num('Light intensity %.'),
      zoom: num('Camera zoom.'), centerPoint: vec('Camera or light point of interest.'),
      position: vec('[x, y] or [x, y, z].'), scale: vec('Percent, e.g. [100, 100].'), rotation: num('Degrees.'), opacity: num('0..100.'),
      startTime: num('Seconds.'), inPoint: num('Seconds.'), outPoint: num('Seconds.'),
      threeD: bool('Make it a 3D layer.'), blendingMode: str('e.g. "screen", "add", "multiply".'),
      parent: ref('Parent layer index or name.'), label: num('Label color index 0..16.'),
    }, ['type']),
  },
  'layer.set': {
    title: 'Change a layer: name, timing, parent, 3D, blending mode, transform, order, switches',
    args: obj({
      comp: COMP, layer: LAYER, name: str(''), enabled: bool('Visible.'), threeD: bool(''),
      parent: { type: ['integer', 'string', 'null'], description: 'Parent layer, or null to unparent.' },
      startTime: num(''), inPoint: num(''), outPoint: num(''), blendingMode: str(''), label: num(''),
      shy: bool(''), solo: bool(''), locked: bool(''), motionBlur: bool(''), adjustment: bool(''),
      position: vec(''), scale: vec(''), rotation: num(''), opacity: num(''),
      moveTo: { description: '"top", "bottom", {"before": layer} or {"after": layer}.' },
    }, ['layer']),
  },
  'layer.remove': { title: 'Delete a layer', args: obj({ comp: COMP, layer: LAYER }, ['layer']) },
  'layer.duplicate': { title: 'Duplicate a layer', args: obj({ comp: COMP, layer: LAYER, name: str('Name for the copy.') }, ['layer']) },
  'layer.precompose': {
    title: 'Pre-compose layers into a new composition',
    args: obj({ comp: COMP, layers: { type: 'array', items: { type: ['integer', 'string'] } }, name: str(''), moveAttributes: bool('Default true.') }, ['layers']),
  },
  'layer.read': {
    read: true,
    title: 'Read a layer in depth: its property tree with values, keyframes (with easing) and expressions',
    args: obj({ comp: COMP, layer: LAYER, depth: num('Group depth, default 3.'), keys: bool('Include keyframes, default true.'), onlyChanged: bool('Only properties changed from default, animated or with expressions.') }, ['layer']),
  },
  'prop.get': {
    read: true,
    title: 'Read one property (optionally at a time), with its keys (in the shape ae_prop_keys takes) and expression',
    args: obj({ comp: COMP, layer: LAYER, path: PATH, time: num('Seconds.') }, ['layer', 'path']),
  },
  'prop.set': {
    title: 'Set a property value (at a time, if the property is animated or "time" is given)',
    args: obj({ comp: COMP, layer: LAYER, path: PATH, value: any('Number, array, string, or for source text a text style object.'), time: num('Seconds.') }, ['layer', 'path', 'value']),
  },
  'prop.keys': {
    title: 'Animate a property: set keyframes with easing in one go',
    args: obj({
      comp: COMP, layer: LAYER, path: PATH,
      keys: {
        type: 'array',
        items: {
          type: 'object',
          properties: { time: num('Seconds.'), value: any('Value at that time.'), easeIn: EASE, easeOut: EASE, interpolation: { enum: ['bezier', 'linear', 'hold'] } },
          required: ['time', 'value'],
        },
      },
      ease: EASE,
      clear: bool('Remove existing keys first.'),
    }, ['layer', 'path', 'keys']),
  },
  'prop.expression': {
    title: 'Set or clear (empty string) an expression; errors come back as errors',
    args: obj({ comp: COMP, layer: LAYER, path: PATH, expression: str('Expression code.') }, ['layer', 'path', 'expression']),
  },
  'text.set': {
    title: 'Change a text layer: text, font, size, colors, alignment, right-to-left',
    args: obj({ comp: COMP, layer: LAYER, text: str(''), time: num('Set as a keyframe at this time.'), ...TEXT_STYLE }, ['layer']),
  },
  'effect.list': {
    read: true,
    title: 'Search the installed effects (display name, match name, category)',
    args: obj({ filter: str('Text to search for.'), limit: num('Default 200.') }),
  },
  'effect.add': {
    title: 'Apply any installed effect to a layer and set its properties',
    args: obj({
      comp: COMP, layer: LAYER, effect: str('Display name ("Gaussian Blur") or match name ("ADBE Gaussian Blur 2").'),
      name: str('Rename the effect.'), props: { type: 'object', description: 'Property name -> value, e.g. {"Blurriness": 20}.' },
    }, ['layer', 'effect']),
  },
  'mask.add': {
    title: 'Add a mask (rectangle, ellipse or points)',
    args: obj({
      comp: COMP, layer: LAYER, shape: { enum: ['rect', 'ellipse'] }, rect: { type: 'array', items: { type: 'number' }, description: '[x, y, width, height] in layer pixels.' },
      points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
      mode: { enum: ['add', 'subtract', 'intersect', 'none', 'lighten', 'darken', 'difference'] },
      feather: num(''), expansion: num(''), inverted: bool(''), name: str(''),
    }, ['layer']),
  },
  'marker.add': {
    title: 'Add a marker to the composition or to a layer',
    args: obj({ comp: COMP, layer: LAYER, time: num('Seconds.'), comment: str(''), duration: num('Seconds.') }, ['time']),
  },
  'footage.import': {
    title: 'Import a file (video, image, audio, image sequence, .aep/.psd/.ai as comp)',
    args: obj({ path: str('Absolute path.'), name: str(''), sequence: bool('Import as an image sequence.'), as: { enum: ['footage', 'comp'] }, folder: ref('') }, ['path']),
  },
  'footage.replace': {
    title: 'Swap the file behind a footage item (every layer using it updates)',
    args: obj({ item: ref('Footage item id or name.'), path: str('Absolute path.'), sequence: bool('') }, ['item', 'path']),
  },
  'render.templates': {
    title: 'List render-settings and output-module templates for ae_render',
    args: obj({}),
  },
};

/** Commands that also get their own MCP tool (the rest are reachable through ae_batch). */
export const DIRECT_TOOLS = Object.keys(COMMANDS);
