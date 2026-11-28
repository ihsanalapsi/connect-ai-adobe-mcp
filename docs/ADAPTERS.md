# Adding an Adobe app

The core (MCP server, socket, queue, installer, doctor, image handling) is shared. An app joins with an **adapter** and a **host script**.

## What an adapter is

`src/adapters/<app>/index.js` exports `createAdapter()` returning:

| Field | Meaning |
| --- | --- |
| `id` | Folder name, e.g. `photoshop`. The installer copies `hosts/<id>/bridge.jsx` into the panel as `host/<id>.jsx`. |
| `hostId` | Adobe's code for the app: `AEFT` After Effects, `PHXS` Photoshop, `ILST` Illustrator, `PPRO` Premiere Pro, `IDSN` InDesign. |
| `displayName`, `prefix` | Shown to people; tool names start with `<prefix>_`. |
| `commands` | The command catalog: name → `{ title, read?, args (JSON Schema) }`. |
| `tools(bridge, config)` | The MCP tools. Most are generated from `commands`; add special ones (export, render) here. |
| `installs()`, `running()` | Find installed and running versions. |
| `direct` (optional) | `{ available(), run(batch) }` for a path that works without the panel. |
| `openPanel()` (optional) | Opens the panel through `direct`. |
| `notConnectedMessage()` | What to tell Claude when nothing answers. |

Then:

1. list the adapter in `src/adapters/index.js`,
2. add the app to `<HostList>` in `panel/CSXS/manifest.xml` and to `HOSTS` in `panel/panel.js`,
3. write `hosts/<id>/bridge.jsx` with an `ACB.handle(json)` that follows the same batch rules (check names first, one undo step, undo on error only if touched),
4. add doctor checks for anything app-specific.

## Where each app stands

| App | Adapter | Way in | Undo for a batch | Image back | Next |
| --- | --- | --- | --- | --- | --- |
| After Effects | done | panel; AppleScript `DoScript` | `beginUndoGroup`, *Edit > Undo* on error | `saveFrameToPng` | tested on macOS and Windows 11 (2027) |
| Premiere Pro | done | panel (Premiere takes no outside scripts) | inverse log replayed on error | QE `exportFramePNG` | test on Windows; more QE coverage (transitions by duration, audio levels) |
| Photoshop | done | panel on Windows; AppleScript `do javascript` on macOS; COM `DoJavaScriptFile` on Windows as a fallback | `suspendHistory`, history state restored on error | PNG copy | Photoshop 2027 loads the panel on Windows but not on macOS, where a UXP plugin would bring back the live panel and Stop button; the COM fallback is not tested yet |
| Illustrator | done | panel; AppleScript / COM | inverse log replayed on error (removed items kept hidden until the batch succeeds) | PNG export of the artboard | tested on macOS and Windows 11 (2027) |
| InDesign | not yet | panel; AppleScript / COM | `app.doScript(…, UndoModes.ENTIRE_SCRIPT)` | page PNG export | write `hosts/indesign/bridge.jsx` and the adapter |

Notes that cost time to find:

- Photoshop answers to two host codes, `PHSP` and `PHXS`; the manifest lists both.
- Illustrator: hold one `textRange.characterAttributes` and ask for `paragraphAttributes`, and the first one goes stale ("illegal text range"). Read them fresh each time.
- Illustrator right-to-left text: `paragraphAttributes.composerEngine = ComposerEngineType.optycaComposer` and `paragraphDirection = ParagraphDirectionType.RIGHT_TO_LEFT_DIRECTION`.
- Premiere `exportFramePNG` adds `.png` to the name it is given.
- Premiere `createNewSequenceFromClips` needs the target bin; `undefined` is refused.
- After Effects `saveFrameToPng` writes the frame with transparency; the bridge lays it on the comp color before Claude sees it.
