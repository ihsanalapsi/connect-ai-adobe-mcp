// Finding After Effects on this machine: installed versions, the running one,
// aerender, and the scripting preference.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const MIN_MAJOR = 24; // After Effects 2024

function yearToMajor(year) {
  return Number(year) - 2000;
}

function plistVersion(appPath) {
  try {
    const xml = readFileSync(join(appPath, 'Contents', 'Info.plist'), 'utf8');
    const m = xml.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Every After Effects install we can find, newest first. */
export function detectInstalls({ platform = process.platform, roots } = {}) {
  const out = [];
  if (platform === 'darwin') {
    const base = roots || ['/Applications'];
    for (const root of base) {
      if (!existsSync(root)) continue;
      for (const dir of readdirSync(root)) {
        const m = dir.match(/^Adobe After Effects (\d{4})$/);
        if (!m) continue;
        const folder = join(root, dir);
        const appName = `Adobe After Effects ${m[1]}`;
        const appPath = join(folder, `${appName}.app`);
        if (!existsSync(appPath)) continue;
        const major = yearToMajor(m[1]);
        out.push({
          year: Number(m[1]), major, appName, folder, appPath,
          version: plistVersion(appPath) || `${major}.0`,
          aerender: existsSync(join(folder, 'aerender')) ? join(folder, 'aerender') : null,
          prefsFile: join(homedir(), 'Library', 'Preferences', 'Adobe', 'After Effects', `${major}.0`, `Adobe After Effects ${major}.0 Prefs.txt`),
          supported: major >= MIN_MAJOR,
        });
      }
    }
  } else if (platform === 'win32') {
    const base = roots || [join(process.env.ProgramFiles || 'C:\\Program Files', 'Adobe')];
    for (const root of base) {
      if (!existsSync(root)) continue;
      for (const dir of readdirSync(root)) {
        const m = dir.match(/^Adobe After Effects (\d{4})$/);
        if (!m) continue;
        const support = join(root, dir, 'Support Files');
        const exe = join(support, 'AfterFX.exe');
        if (!existsSync(exe)) continue;
        const major = yearToMajor(m[1]);
        out.push({
          year: Number(m[1]), major, appName: dir, folder: join(root, dir), appPath: exe,
          version: `${major}.0`,
          aerender: existsSync(join(support, 'aerender.exe')) ? join(support, 'aerender.exe') : null,
          prefsFile: join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Adobe', 'After Effects', `${major}.0`, `Adobe After Effects ${major}.0 Prefs.txt`),
          supported: major >= MIN_MAJOR,
        });
      }
    }
  }
  return out.sort((a, b) => b.year - a.year);
}

/** The install that is running right now, if any. */
export function runningInstall(installs = detectInstalls()) {
  try {
    if (process.platform === 'darwin') {
      const ps = execFileSync('ps', ['-axo', 'comm='], { encoding: 'utf8' });
      return installs.find((i) => ps.includes(`${i.appName}.app/Contents/MacOS/After Effects`)) || null;
    }
    if (process.platform === 'win32') {
      const t = execFileSync('tasklist', ['/FI', 'IMAGENAME eq AfterFX.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      return t.includes('AfterFX.exe') ? installs[0] || null : null;
    }
  } catch { /* ps not available */ }
  return null;
}

/**
 * "Allow Scripts to Write Files and Access Network": true, false, or null when
 * the preferences file does not exist yet (the app never ran).
 */
export function scriptingAllowed(install) {
  if (!existsSync(install.prefsFile)) return null;
  const text = readFileSync(install.prefsFile, 'utf8');
  const m = text.match(/"Pref_SCRIPTING_FILE_NETWORK_SECURITY"\s*=\s*"?(\d+)"?/);
  if (!m) return false;
  return Number(m[1]) === 1;
}
