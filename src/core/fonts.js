// Installed fonts, and which of them can write Arabic, so Claude never picks a
// font that breaks the letters apart. Read from the operating system once per run.

import { execFile } from 'node:child_process';
import { BridgeError } from './mcp.js';

const MAC = `
ObjC.import('AppKit');
const names = $.NSFontManager.sharedFontManager.availableFonts;
const out = [];
for (let i = 0; i < names.count; i++) {
  const ps = names.objectAtIndex(i).js;
  const f = $.NSFont.fontWithNameSize(ps, 12);
  if (!f || !f.familyName) continue;
  const set = f.coveredCharacterSet;
  out.push([ps, f.familyName.js, Boolean(set.characterIsMember(0x0627) && set.characterIsMember(0x0644) && set.characterIsMember(0x0647))]);
}
JSON.stringify(out);
`;

const WIN = `
Add-Type -AssemblyName PresentationCore
$out = foreach ($t in [Windows.Media.Fonts]::SystemTypefaces) {
  $g = $null
  if ($t.TryGetGlyphTypeface([ref]$g)) {
    $family = $t.FontFamily.Source
    $style = $t.FaceNames['en-us']
    $ar = $g.CharacterToGlyphMap.ContainsKey(0x0627) -and $g.CharacterToGlyphMap.ContainsKey(0x0644)
    ,@(($family + '-' + $style) -replace ' ', '', $family, [bool]$ar)
  }
}
ConvertTo-Json -Compress @($out)
`;

let cache = null;

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, timeout: 120000 }, (err, stdout, stderr) => {
      if (err) reject(new BridgeError('fonts_failed', `Could not read the installed fonts: ${(stderr || err.message).trim()}`));
      else resolve(stdout);
    });
  });
}

export async function listFonts() {
  if (cache) return cache;
  let rows;
  if (process.platform === 'darwin') rows = JSON.parse(await run('osascript', ['-l', 'JavaScript', '-e', MAC]));
  else if (process.platform === 'win32') rows = JSON.parse(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN]));
  else throw new BridgeError('unsupported', 'Font listing works on macOS and Windows.');
  cache = rows.map(([postScriptName, family, arabic]) => ({ postScriptName, family, arabic }));
  return cache;
}

/** Fonts grouped by family: [{ family, arabic, styles: [postScriptName…] }]. */
export async function findFonts({ filter, arabic, limit = 200 } = {}) {
  const f = filter ? String(filter).toLowerCase() : null;
  const families = new Map();
  for (const font of await listFonts()) {
    if (arabic && !font.arabic) continue;
    if (f && !(font.family + ' ' + font.postScriptName).toLowerCase().includes(f)) continue;
    if (!families.has(font.family)) families.set(font.family, { family: font.family, arabic: font.arabic, styles: [] });
    families.get(font.family).styles.push(font.postScriptName);
  }
  return [...families.values()].sort((a, b) => a.family.localeCompare(b.family)).slice(0, limit);
}
