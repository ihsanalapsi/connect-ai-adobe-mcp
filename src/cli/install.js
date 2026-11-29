// "install": everything in one go. Safe to run again (it updates in place).

import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureConfig, readVersion, ROOT, paths, cliCommand } from '../core/config.js';
import { loadAdapters } from '../adapters/index.js';
import { scriptingAllowed } from '../adapters/aftereffects/install.js';
import {
  CSXS_VERSIONS, debugMode, setDebugMode, panelDir, registerClaudeCode, registerDesktop,
  unregisterClaudeCode, unregisterDesktop,
} from './system.js';

function say(lang, ar, en) {
  if (lang !== 'en') console.log(ar);
  if (lang !== 'ar') console.log(lang === 'both' ? `  ${en}` : en);
}

export function installPanel() {
  const dest = panelDir();
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const f of ['CSXS', 'index.html', 'server.html', 'panel.css', 'panel.js', 'relay.cjs']) cpSync(join(ROOT, 'panel', f), join(dest, f), { recursive: true });
  mkdirSync(join(dest, 'host'), { recursive: true });
  cpSync(join(ROOT, 'hosts', 'common', 'core.jsx'), join(dest, 'host', 'common.jsx'));
  for (const a of loadAdapters()) cpSync(join(ROOT, 'hosts', a.id, 'bridge.jsx'), join(dest, 'host', `${a.id}.jsx`));
  writeFileSync(join(dest, 'bridge.json'), JSON.stringify({ version: readVersion() }) + '\n');
  return dest;
}

/** Turn on "Allow Scripts to Write Files and Access Network" while the app is closed. */
function allowScripting(install) {
  if (scriptingAllowed(install) !== false || !existsSync(install.prefsFile)) return false;
  const text = readFileSync(install.prefsFile, 'utf8');
  const next = text.replace(/("Pref_SCRIPTING_FILE_NETWORK_SECURITY"\s*=\s*)"?\d+"?/, '$1"1"');
  if (next === text) return false;
  writeFileSync(install.prefsFile, next);
  return true;
}

/**
 * Run from npx, this copy lives in a cache that can be wiped. Copy it to the
 * settings folder and register that copy instead.
 */
function stableRoot() {
  if (!/[\\/]_npx[\\/]/.test(ROOT)) return ROOT;
  const dest = join(paths.home, 'app');
  rmSync(dest, { recursive: true, force: true });
  for (const f of ['package.json', 'bin', 'src', 'hosts', 'panel', 'LICENSE', 'README.md']) {
    if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(dest, f), { recursive: true });
  }
  return dest;
}

/**
 * Everything the Adobe side needs, without touching any Claude app: settings and
 * token, the extension, unsigned-extension permission, After Effects' scripting
 * setting. Used by the installer and by the adobe_setup tool (for people who
 * added the bridge to Claude Desktop with one click).
 */
export function setupApps() {
  const done = [];
  const todo = [];
  ensureConfig();
  done.push('Settings and pairing token are ready in ~/.connect-ai-adobe-mcp.');
  const adapters = loadAdapters();
  const found = adapters.map((a) => ({ a, installs: a.installs().filter((i) => i.supported) }));
  done.push(`Found: ${found.filter((f) => f.installs.length).map((f) => `${f.a.displayName} ${f.installs.map((i) => i.year).join('/')}`).join(', ') || 'no supported Adobe app (2024 or newer)'}.`);
  done.push(`Extension installed: ${installPanel()}.`);
  for (const v of CSXS_VERSIONS) if (!debugMode(v)) setDebugMode(v);
  done.push('Unsigned extensions allowed (Adobe PlayerDebugMode; it applies to every unsigned extension).');
  const ae = adapters.find((a) => a.id === 'aftereffects');
  const aeRunning = ae.running();
  for (const i of ae.installs().filter((x) => x.supported)) {
    if (scriptingAllowed(i) === true) continue;
    if (aeRunning && aeRunning.year === i.year) todo.push(`In After Effects ${i.year}: Settings > Scripting & Expressions > turn on "Allow Scripts to Write Files and Access Network".`);
    else if (allowScripting(i)) done.push(`After Effects ${i.year}: scripts may now write files.`);
  }
  const open = adapters.filter((a) => !a.directIsNormal && a.running()).map((a) => a.displayName);
  if (open.length) todo.push(`Restart ${open.join(', ')} so it loads the bridge.`);
  return { done, todo };
}

export async function install({ lang = 'en', claudeCode = true, desktop = true } = {}) {
  say(lang, `تنصيب Connect AI for Adobe ${readVersion()}`, `Installing connect-ai-adobe-mcp ${readVersion()}`);

  ensureConfig();
  const root = stableRoot();
  if (root !== ROOT) say(lang, `✓ انتسخت الأداة لمكان ثابت: ${root}`, `✓ Copied to a stable place: ${root}`);
  say(lang, '✓ الإعدادات ورمز الربط جاهزين (~/.connect-ai-adobe-mcp)', '✓ Settings and pairing token ready (~/.connect-ai-adobe-mcp)');

  const adapters = loadAdapters();
  for (const a of adapters) {
    const found = a.installs().filter((i) => i.supported);
    if (found.length) say(lang, `✓ لقيت ${a.displayName}: ${found.map((i) => i.year).join('، ')}`, `✓ Found ${a.displayName}: ${found.map((i) => i.year).join(', ')}`);
    else say(lang, `- ما لقيت ${a.displayName} 2024 أو أحدث (بيشتغل لما تنزّله)`, `- ${a.displayName} 2024+ not found (works once you install it)`);
  }
  const ae = adapters.find((a) => a.id === 'aftereffects');
  const installs = ae.installs().filter((i) => i.supported);

  const dest = installPanel();
  say(lang, `✓ اللوحة انصبّت: ${dest}`, `✓ Panel installed: ${dest}`);

  for (const v of CSXS_VERSIONS) if (!debugMode(v)) setDebugMode(v);
  say(lang, '✓ إذن اللوحات غير الموقّعة مفعّل (Adobe بتسمح فيه لكل الإضافات غير الموقّعة، مش بس إلنا)', '✓ Unsigned extensions allowed (PlayerDebugMode; Adobe applies it to every unsigned extension, not only this one)');

  const running = ae.running();
  for (const i of installs) {
    if (scriptingAllowed(i) === true) continue;
    if (running && running.year === i.year) {
      say(lang, `! After Effects ${i.year} مفتوح: فعّل بإيدك Settings ← Scripting & Expressions ← Allow Scripts to Write Files and Access Network`, `! After Effects ${i.year} is open: turn on Settings > Scripting & Expressions > Allow Scripts to Write Files and Access Network`);
    } else if (allowScripting(i)) {
      say(lang, `✓ After Effects ${i.year}: السكربتات صار مسموح تكتب ملفات`, `✓ After Effects ${i.year}: scripts may now write files`);
    }
  }

  if (claudeCode) {
    try {
      const r = registerClaudeCode(root);
      if (r.done) say(lang, '✓ انسجّل عند Claude Code (اسمه adobe)', '✓ Registered with Claude Code (as "adobe")');
      else say(lang, '- ما لقيت Claude Code، تخطّيته', '- Claude Code not found, skipped');
    } catch (err) {
      say(lang, `! التسجيل عند Claude Code فشل: ${err.message}`, `! Registering with Claude Code failed: ${err.message}`);
    }
  }
  if (desktop) {
    try {
      const done = registerDesktop(root);
      if (!done.length) say(lang, '- ما لقيت Claude Desktop، تخطّيته', '- Claude Desktop not found, skipped');
      for (const p of done) {
        if (p.extension) say(lang, `✓ Claude Desktop (بروفايل ${p.name}): الإضافة منصّبة فيه من قبل`, `✓ Claude Desktop (profile ${p.name}): the extension is already installed there`);
        else if (p.running) say(lang, `✓ انسجّل عند Claude Desktop (بروفايل ${p.name}): سكّر هالبروفايل وافتحه لحتى يبيّن`, `✓ Registered with Claude Desktop (profile ${p.name}): quit and reopen that profile to see it`);
        else say(lang, `✓ انسجّل عند Claude Desktop (بروفايل ${p.name})`, `✓ Registered with Claude Desktop (profile ${p.name})`);
      }
    } catch (err) {
      say(lang, `! التسجيل عند Claude Desktop فشل: ${err.message}`, `! Registering with Claude Desktop failed: ${err.message}`);
    }
  }

  console.log('');
  const open = adapters.filter((a) => a.running()).map((a) => a.displayName);
  if (open.length) say(lang, `آخر خطوة: سكّر وافتح ${open.join(' و')} لحتى يحمّل الجسر.`, `Last step: restart ${open.join(', ')} so it loads the bridge.`);
  say(lang, 'الجسر بيشتغل لحاله لما يفتح البرنامج. وإذا ما اشتغل: Window ← Extensions ← Connect AI مرة وحدة.', 'The bridge starts with the app. If it does not: Window > Extensions > Connect AI once.');
  say(lang, `للفحص بأي وقت: ${cliCommand('doctor')}، أو اطلب من Claude يفحص`, `To check at any time: ${cliCommand('doctor')}, or ask Claude to check`);
}

export function uninstall({ lang = 'en' } = {}) {
  rmSync(panelDir(), { recursive: true, force: true });
  say(lang, '✓ اللوحة انشالت', '✓ Panel removed');
  if (unregisterClaudeCode()) say(lang, '✓ انشال من Claude Code', '✓ Removed from Claude Code');
  const n = unregisterDesktop();
  if (n) say(lang, `✓ انشال من Claude Desktop (${n} بروفايل)`, `✓ Removed from Claude Desktop (${n} profile(s))`);
  say(lang, 'الإعدادات بـ ~/.connect-ai-adobe-mcp بقيت؛ احذفها بإيدك إذا بدك.', 'Settings in ~/.connect-ai-adobe-mcp were kept; delete that folder yourself if you want.');
}
