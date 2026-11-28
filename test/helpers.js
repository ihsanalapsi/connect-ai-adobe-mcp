import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

export const require = createRequire(import.meta.url);

/** Give each test file its own settings folder. */
export function tempHome() {
  const dir = mkdtempSync(join(tmpdir(), 'acb-test-'));
  process.env.CONNECT_AI_HOME = dir;
  return dir;
}
