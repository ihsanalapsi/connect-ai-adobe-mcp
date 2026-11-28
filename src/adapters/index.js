// Every app the bridge can drive. To add one, write an adapter with the same
// shape as the others (see docs/ADAPTERS.md) and list it here.

import { createAdapter as afterEffects } from './aftereffects/index.js';
import { createAdapter as premiere } from './premiere/index.js';
import { createAdapter as illustrator } from './illustrator/index.js';
import { createAdapter as photoshop } from './photoshop/index.js';

export function loadAdapters() {
  return [afterEffects(), premiere(), photoshop(), illustrator()];
}
