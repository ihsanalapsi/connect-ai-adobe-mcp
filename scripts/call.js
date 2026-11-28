// Run one batch against a live app from the terminal (for trying things out):
//   node scripts/call.js aftereffects '[{"cmd":"project.info"}]'
//   node scripts/call.js premiere '[{"cmd":"project.info"}]'
import { Bridge } from '../src/core/bridge.js';
import { loadAdapters } from '../src/adapters/index.js';

const [appId, json, label] = process.argv.slice(2);
const adapter = loadAdapters().find((a) => a.id === appId || a.prefix === appId);
if (!adapter) {
  console.error(`unknown app: ${appId}`);
  process.exit(2);
}
const bridge = new Bridge({ adapters: [adapter] });
try {
  const res = await bridge.run(adapter, { label: label || 'terminal', commands: JSON.parse(json), alwaysList: true });
  console.log(JSON.stringify(res, null, 2));
} catch (err) {
  console.error(JSON.stringify({ code: err.code, message: err.message, details: err.details }, null, 2));
  process.exitCode = 1;
} finally {
  bridge.close();
}
