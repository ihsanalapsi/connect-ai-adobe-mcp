// "doctor": checks everything the bridge needs and says, in Arabic and
// English, what is missing and how to fix it.

import { loadConfig, readVersion, cliCommand } from '../core/config.js';
import { Bridge } from '../core/bridge.js';
import { loadAdapters } from '../adapters/index.js';
import { scriptingAllowed } from '../adapters/aftereffects/install.js';
import { CSXS_VERSIONS, debugMode, installedPanelVersion, panelDir, claudeCodeRegistered, desktopRegistered } from './system.js';

/**
 * via: 'cli' when a person reads the result in a terminal, 'agent' when Claude
 * reads it through the adobe_doctor tool and fixes things itself.
 */
export async function runChecks({ via = 'cli' } = {}) {
  const agent = via === 'agent';
  const FIX_INSTALL = agent
    ? { ar: 'نادي adobe_setup بعد موافقة المستخدم، وبعدين خليه يسكّر البرنامج ويفتحه', en: 'Call adobe_setup after the user agrees, then ask them to restart the Adobe app' }
    : { ar: `شغّل: ${cliCommand('install')}`, en: `Run: ${cliCommand('install')}` };
  const AGAIN = agent
    ? { ar: 'وبعدين نادي adobe_doctor من جديد', en: 'then call adobe_doctor again' }
    : { ar: 'وبعدين أعد الفحص', en: 'then run the doctor again' };
  const checks = [];
  const add = (status, ar, en, fix) => checks.push({ status, ar, en, fix });
  const version = readVersion();

  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 20) add('ok', `Node.js ${process.versions.node}`, `Node.js ${process.versions.node}`);
  else add('fail', `نسخة Node.js قديمة (${process.versions.node})`, `Node.js is too old (${process.versions.node})`, { ar: 'نزّل Node.js 20 أو أحدث من nodejs.org', en: 'Install Node.js 20 or newer from nodejs.org' });

  const config = loadConfig();
  if (config && config.token) add('ok', 'الإعدادات ورمز الربط موجودين', 'Settings and pairing token are in place');
  else add('fail', 'الجسر مش منصّب: ما في رمز ربط', 'The bridge is not set up: no pairing token', FIX_INSTALL);

  const adapters = loadAdapters();
  const ae = adapters.find((a) => a.id === 'aftereffects');
  const installs = ae.installs();
  const supported = installs.filter((i) => i.supported);
  if (supported.length) add('ok', `After Effects موجود: ${supported.map((i) => i.year).join('، ')}`, `After Effects found: ${supported.map((i) => i.year).join(', ')}`);
  else if (installs.length) add('fail', `نسخة After Effects قديمة (${installs.map((i) => i.year).join('، ')})، والجسر بدّه 2024 أو أحدث`, `After Effects ${installs.map((i) => i.year).join(', ')} is too old; the bridge needs 2024 or newer`, { ar: 'حدّث After Effects من Creative Cloud', en: 'Update After Effects from Creative Cloud' });
  else if (adapters.some((a) => a !== ae && a.installs().some((i) => i.supported))) add('skip', 'After Effects مش منصّب (اختياري)', 'After Effects is not installed (optional)');
  else add('fail', 'ما لقيت ولا برنامج Adobe مدعوم على هالجهاز', 'No supported Adobe app was found on this computer', { ar: 'نزّل After Effects أو Premiere Pro أو Photoshop أو Illustrator من Creative Cloud (2024 أو أحدث)', en: 'Install After Effects, Premiere Pro, Photoshop or Illustrator from Creative Cloud (2024 or newer)' });

  const panelVersion = installedPanelVersion();
  if (panelVersion === version) add('ok', 'اللوحة منصّبة جوّا After Effects', 'The panel is installed for After Effects');
  else if (panelVersion) add('warn', `اللوحة المنصّبة نسختها ${panelVersion} والجسر ${version}`, `Installed panel is ${panelVersion}, the bridge is ${version}`, FIX_INSTALL);
  else add('fail', `اللوحة مش منصّبة (${panelDir()})`, `The panel is not installed (${panelDir()})`, FIX_INSTALL);

  const missing = CSXS_VERSIONS.filter((v) => !debugMode(v));
  if (!missing.length) add('ok', 'إذن اللوحات غير الموقّعة مفعّل', 'Unsigned panels are allowed (PlayerDebugMode)');
  else add(missing.length === CSXS_VERSIONS.length ? 'fail' : 'warn', `إذن اللوحات غير الموقّعة ناقص لـ CSXS ${missing.join('، ')}`, `Unsigned panels are not allowed for CSXS ${missing.join(', ')}`, FIX_INSTALL);

  for (const i of supported) {
    const allowed = scriptingAllowed(i);
    if (allowed === true) add('ok', `After Effects ${i.year}: السكربتات مسموح تكتب ملفات`, `After Effects ${i.year}: scripts may write files`);
    else if (allowed === null) add('warn', `After Effects ${i.year} ما انفتح ولا مرة، فما في إعدادات لنفحصها`, `After Effects ${i.year} was never opened, so there are no settings to check`, { ar: `افتحه مرة ${AGAIN.ar}`, en: `Open it once, ${AGAIN.en}` });
    else add('warn', `After Effects ${i.year}: خيار «السكربتات تكتب ملفات وتتصل بالشبكة» مطفي`, `After Effects ${i.year}: "Allow Scripts to Write Files and Access Network" is off`, { ar: 'بـ After Effects: Settings ← Scripting & Expressions ← فعّل Allow Scripts to Write Files and Access Network (بيلزم للطريق المباشر بلا لوحة)', en: 'In After Effects: Settings > Scripting & Expressions > turn on "Allow Scripts to Write Files and Access Network" (needed for the direct path without the panel)' });
  }

  const aerender = supported.find((i) => i.aerender);
  if (aerender) add('ok', 'أداة الرندر aerender موجودة', 'aerender (background rendering) is available');
  else if (supported.length) add('warn', 'ما لقيت aerender، فالرندر ما رح يشتغل', 'aerender was not found, so rendering will not work', { ar: 'أعد تنصيب After Effects', en: 'Reinstall After Effects' });

  const running = ae.running();
  if (!running) {
    add('skip', 'After Effects مش مفتوح هلق، فما فحصت الاتصال', 'After Effects is not running, so the connection was not tested', { ar: `افتحه ${AGAIN.ar}`, en: `Open it, ${AGAIN.en}` });
  } else if (config && config.token) {
    const bridge = new Bridge({ adapters: [ae], config });
    try {
      const conn = await bridge.panel(ae);
      if (conn) {
        add('ok', `الاتصال شغّال مع After Effects ${conn.welcome.appVersion} (المنفذ ${conn.port})`, `Connected to After Effects ${conn.welcome.appVersion} (port ${conn.port})`);
        if (conn.welcome.bridge !== version) add('warn', `اللوحة يلي شغّالة نسختها ${conn.welcome.bridge}`, `The running panel is version ${conn.welcome.bridge}`, { ar: 'سكّر After Effects وافتحه من جديد', en: 'Restart After Effects' });
        if (conn.welcome.paused) add('warn', 'الجسر موقّف من اللوحة', 'The bridge is paused in the panel', { ar: 'اكبس Resume باللوحة', en: 'Press Resume in the panel' });
      } else if (ae.direct.available()) {
        add('warn', 'اللوحة مش شغّالة، والجسر رح يشتغل من الطريق المباشر (أبطأ، وبلا زر الإيقاف)', 'The panel is not answering; the bridge will use the direct path (slower, no Stop button)', { ar: 'بـ After Effects افتح Window ← Extensions ← Connect AI', en: 'In After Effects open Window > Extensions > Connect AI' });
      } else {
        add('fail', 'After Effects مفتوح بس اللوحة ما عم ترد', 'After Effects is running but the panel does not answer', { ar: 'افتح Window ← Extensions ← Connect AI، وإذا مش موجودة سكّر After Effects وافتحه بعد التنصيب', en: 'Open Window > Extensions > Connect AI; if it is missing, restart After Effects after installing' });
      }
    } catch (err) {
      add('fail', `الاتصال فشل: ${err.message}`, `Connection failed: ${err.message}`, FIX_INSTALL);
    } finally {
      bridge.close();
    }
  }

  for (const a of adapters) {
    if (a === ae) continue;
    const found = a.installs().filter((i) => i.supported);
    if (!found.length) {
      add('skip', `${a.displayName} مش منصّب (اختياري)`, `${a.displayName} is not installed (optional)`);
      continue;
    }
    add('ok', `${a.displayName} موجود: ${found.map((i) => i.year).join('، ')}`, `${a.displayName} found: ${found.map((i) => i.year).join(', ')}`);
    if (!a.running()) {
      add('skip', `${a.displayName} مش مفتوح، فما فحصت الاتصال`, `${a.displayName} is not running, so the connection was not tested`);
      continue;
    }
    if (!config || !config.token) continue;
    const bridge = new Bridge({ adapters: [a], config });
    try {
      const conn = await bridge.panel(a);
      if (conn) add('ok', `الاتصال شغّال مع ${a.displayName} ${conn.welcome.appVersion} (المنفذ ${conn.port})`, `Connected to ${a.displayName} ${conn.welcome.appVersion} (port ${conn.port})`);
      else if (a.direct && a.direct.available() && a.directIsNormal) add('ok', `${a.displayName}: الاتصال شغّال من الطريق المباشر`, `${a.displayName}: connected through the direct path`);
      else if (a.direct && a.direct.available()) add('warn', `${a.displayName}: اللوحة مش شغّالة، والجسر رح يشتغل من الطريق المباشر`, `${a.displayName}: the panel is not answering; the bridge will use the direct path`, { ar: 'سكّر البرنامج وافتحه، أو Window ← Extensions ← Connect AI', en: 'Restart the app, or open Window > Extensions > Connect AI' });
      else add('fail', `${a.displayName} مفتوح بس الجسر ما عم يرد`, `${a.displayName} is running but the bridge does not answer`, { ar: 'سكّر البرنامج وافتحه، وإذا ما مشي افتح Window ← Extensions ← Connect AI مرة وحدة', en: 'Restart the app; if that does not help, open Window > Extensions > Connect AI once' });
    } catch (err) {
      add('fail', `${a.displayName}: الاتصال فشل: ${err.message}`, `${a.displayName}: connection failed: ${err.message}`, FIX_INSTALL);
    } finally {
      bridge.close();
    }
  }

  const code = claudeCodeRegistered();
  if (code === true) add('ok', 'الجسر مسجّل عند Claude Code', 'Registered with Claude Code');
  else if (code === false) add('warn', 'الجسر مش مسجّل عند Claude Code', 'Not registered with Claude Code', FIX_INSTALL);

  const desk = desktopRegistered();
  for (const p of desk || []) {
    if (p.extension) add('ok', `الإضافة منصّبة بـ Claude Desktop (بروفايل ${p.name})`, `Extension installed in Claude Desktop (profile ${p.name})`);
    else if (p.registered) add('ok', `الجسر مسجّل عند Claude Desktop (بروفايل ${p.name})`, `Registered with Claude Desktop (profile ${p.name})`);
    else add('warn', `الجسر مش مسجّل عند Claude Desktop (بروفايل ${p.name})`, `Not registered with Claude Desktop (profile ${p.name})`, { ar: 'شغّل التنصيب، وبعدين سكّر هالبروفايل بس وافتحه', en: 'Run the installer, then quit and reopen that profile only' });
  }

  if (!agent && code === null && desk === null) add('warn', 'ما لقيت Claude Code ولا Claude Desktop', 'Neither Claude Code nor Claude Desktop was found', { ar: `نزّل واحد منهن، أو ضيف الجسر لأي أداة MCP بالأمر: ${cliCommand('serve')}`, en: `Install one of them, or add the bridge to any MCP client with: ${cliCommand('serve')}` });

  return checks;
}

const ICON = { ok: '✓', warn: '!', fail: '✗', skip: '-' };

export function formatChecks(checks, lang = 'en') {
  const lines = [];
  for (const c of checks) {
    if (lang !== 'en') lines.push(`${ICON[c.status]} ${c.ar}`);
    if (lang !== 'ar') lines.push(`${lang === 'both' ? '  ' : ICON[c.status] + ' '}${c.en}`);
    if (c.fix) {
      if (lang !== 'en') lines.push(`    ← ${c.fix.ar}`);
      if (lang !== 'ar') lines.push(`    → ${c.fix.en}`);
    }
  }
  const fails = checks.filter((c) => c.status === 'fail').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  lines.push('');
  if (!fails && !warns) {
    if (lang !== 'en') lines.push('كل شي تمام.');
    if (lang !== 'ar') lines.push('Everything is fine.');
  } else {
    if (lang !== 'en') lines.push(`${fails} مشكلة و${warns} تنبيه.`);
    if (lang !== 'ar') lines.push(`${fails} problem(s), ${warns} warning(s).`);
  }
  return { text: lines.join('\n'), fails, warns };
}
