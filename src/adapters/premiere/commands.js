// The Premiere Pro command catalog. Times are seconds; tracks count from 1.

const num = (description) => ({ type: 'number', description });
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const ref = (description) => ({ type: ['integer', 'string'], description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const SEQ = str('Sequence id or name. Omit for the active sequence.');
const TRACK = {
  track: num('Track number, 1 = V1 / A1 (default 1).'),
  kind: { enum: ['video', 'audio'], description: 'Default video.' },
};
const CLIP = { ...TRACK, clip: ref('Clip number on the track (1 = first) or clip name.') };

export const COMMANDS = {
  'app.info': { read: true, title: 'Premiere Pro version and the open project', args: obj({}) },
  'project.info': { read: true, title: 'Read the project: every sequence with size, frame rate, length and track counts', args: obj({}) },
  'project.items': { read: true, title: 'List project items (clips, files, bins) with their node ids and media paths', args: obj({}) },
  'project.new': { read: true, writesFiles: true, title: 'Create a new project file and open it', args: obj({ path: str('Absolute .prproj path.') }, ['path']) },
  'project.open': { read: true, writesFiles: true, title: 'Open a project file', args: obj({ path: str('Absolute .prproj path.') }, ['path']) },
  'project.save': { read: true, writesFiles: true, title: 'Save the project (pass "path" to save as)', args: obj({ path: str('Absolute .prproj path.') }) },
  'sequence.create': {
    title: 'Create a sequence: from clips (matches their size and rate), from a .sqpreset file, or with the default settings',
    args: obj({ name: str(''), items: { type: 'array', items: { type: ['string'] }, description: 'Project item node ids or names.' }, preset: str('Absolute path to a .sqpreset file.'), bin: str('Bin node id or name.') }),
  },
  'sequence.get': { read: true, title: 'Read a sequence: settings, every track with its clips (start, end, in, out), markers', args: obj({ sequence: SEQ }) },
  'track.add': { title: 'Add video and/or audio tracks at the end of a sequence (a new sequence has 3 of each)', args: obj({ sequence: SEQ, video: num('Video tracks to add.'), audio: num('Stereo audio tracks to add.') }) },
  'sequence.open': { read: true, title: 'Open a sequence in the timeline, optionally moving the playhead', args: obj({ sequence: SEQ, time: num('Seconds.') }) },
  'clip.insert': {
    title: 'Put a project item on a track at a time (insert pushes later clips; overwrite replaces)',
    args: obj({ sequence: SEQ, item: ref('Project item node id or name.'), ...TRACK, time: num('Seconds, default 0.'), mode: { enum: ['insert', 'overwrite'] } }, ['item']),
  },
  'clip.set': {
    title: 'Change a clip on the timeline: name, start, end, in and out points, enabled',
    args: obj({ sequence: SEQ, ...CLIP, name: str(''), start: num(''), end: num(''), inPoint: num(''), outPoint: num(''), disabled: bool('') }, ['clip']),
  },
  'clip.remove': { title: 'Remove a clip from the timeline (ripple closes the gap)', args: obj({ sequence: SEQ, ...CLIP, ripple: bool('') }, ['clip']) },
  'clip.props': { read: true, title: 'Read a clip\'s components (Motion, Opacity, effects) and their values', args: obj({ sequence: SEQ, ...CLIP }, ['clip']) },
  'clip.set_prop': {
    title: 'Set one component property, e.g. Motion > Scale, Opacity > Opacity',
    args: obj({ sequence: SEQ, ...CLIP, component: str('e.g. "Motion", "Opacity", or an effect name.'), property: str('e.g. "Position", "Scale", "Rotation", "Opacity".'), value: { description: 'Number, or [x, y] for Position (0..1 of the frame).' } }, ['clip', 'component', 'property', 'value']),
  },
  'clip.keys': {
    title: 'Animate a component property with keyframes (times from the clip\'s start)',
    args: obj({
      sequence: SEQ, ...CLIP, component: str(''), property: str(''),
      keys: { type: 'array', items: { type: 'object', properties: { time: num('Seconds from the clip start.'), value: {}, interpolation: { enum: ['linear', 'bezier', 'ease', 'hold'] } }, required: ['time', 'value'] } },
    }, ['clip', 'component', 'property', 'keys']),
  },
  'effect.list': { read: true, title: 'List video effects, audio effects or transitions by name', args: obj({ kind: { enum: ['video', 'audio', 'transition'] }, filter: str(''), limit: num('') }) },
  'effect.add': {
    title: 'Apply a video or audio effect to a clip and set its properties',
    args: obj({ sequence: SEQ, ...CLIP, effect: str('Effect name, e.g. "Gaussian Blur".'), props: { type: 'object', description: 'Property display name -> value.' } }, ['clip', 'effect']),
  },
  'transition.add': {
    title: 'Add a transition at the start or end of a clip',
    args: obj({ sequence: SEQ, ...CLIP, transition: str('Default "Cross Dissolve".'), at: { enum: ['start', 'end'] }, duration: num('Seconds, default 1.') }, ['clip']),
  },
  'marker.add': { title: 'Add a sequence marker', args: obj({ sequence: SEQ, time: num('Seconds.'), name: str(''), comment: str(''), duration: num('Seconds.') }, ['time']) },
  'footage.import': {
    title: 'Import files (video, audio, images, image sequence) into a bin',
    args: obj({ paths: { type: 'array', items: { type: 'string' } }, path: str('One absolute path.'), bin: str('Bin node id or name.'), sequence: bool('Import numbered stills as a sequence.') }),
  },
  'bin.create': { title: 'Create a bin', args: obj({ name: str(''), parent: str('Parent bin.') }, ['name']) },
  'mogrt.insert': {
    title: 'Insert a Motion Graphics template (.mogrt) and set its text or other parameters',
    args: obj({ sequence: SEQ, path: str('Absolute .mogrt path.'), time: num('Seconds.'), track: num('Video track, default 1.'), audioTrack: num(''), params: { type: 'object', description: 'Parameter display name -> value, e.g. {"Text": "مرحبا"}.' }, digits: { enum: ['latin', 'arabic'] } }, ['path']),
  },
};
