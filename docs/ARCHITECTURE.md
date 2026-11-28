# Architecture

```
Claude (Code / Desktop / any MCP client)
   │  stdio, JSON-RPC 2.0 (MCP)
   ▼
bin/cli.js serve ── src/core/server.js ── src/core/bridge.js ── adapters (src/adapters/<app>)
   │  TCP 127.0.0.1 (the port each app announces), one JSON object per line, login by proof of the pairing token
   ▼
panel/ (CEP extension inside the app: hidden server.html runs relay.cjs; index.html is the visible panel)
   │  evalScript
   ▼
hosts/common/core.jsx + hosts/<app>/bridge.jsx (ExtendScript: batches, undo, rollback, commands)

direct path, no extension: AppleScript (macOS) / COM (Windows) ──> the same host scripts
```

## Pieces

| Path | Role |
| --- | --- |
| `src/core/mcp.js` | MCP over stdio with no dependencies: `initialize`, `tools/list`, `tools/call`, progress, cancellation, logging, and server-to-client requests (used to ask the user before a free script). |
| `src/core/server.js` | Collects the tools of every adapter plus `adobe_status`, `adobe_setup` and `adobe_fonts`. |
| `src/core/bridge.js` | Finds each app's panel at the port it announced, keeps the socket, runs batches one after another per app, runs the guard before each, opens the After Effects panel through the direct path when needed, falls back to the direct path. |
| `src/core/wire.js` | The socket protocol, client side. |
| `src/core/config.js` | `~/.connect-ai-adobe-mcp` (or `$CONNECT_AI_HOME`): `config.json` (port, token, `rawScripts`), `run/<APP>.json` (where a running panel listens), `snapshots/`, `renders/`, `tmp/`. |
| `src/core/guard.js` | Runs before every batch: stop switch, read-only mode, apps on/off, the free-script check, the activity log and the backup before the first change. |
| `src/core/fonts.js` | Installed fonts and which can write Arabic (CoreText on macOS, WPF on Windows). |
| `src/core/image.js` | PNG decode, flatten onto the comp background, area-average scaling, PNG encode. |
| `src/adapters/cep.js` | Shared by adapters: finding installs, catalog → tools, the AppleScript / COM direct path, snapshots, preset search. |
| `src/adapters/<app>/` | Each app's command catalog with JSON Schemas (`commands.js`) and its adapter (`index.js`): snapshot, render or export, how it is reached. |
| `panel/` | One CEP extension for every app. `server.html` starts with the app and runs `relay.cjs` (token check, queue, Stop/Resume, cancel); `index.html` is the visible panel, which watches the relay as a "monitor" client, or runs the relay itself if the hidden page did not start. |
| `hosts/common/core.jsx` | Runs inside every app: JSON, errors, the batch runner, undo and rollback hooks. |
| `hosts/<app>/bridge.jsx` | Each app's commands and its undo strategy. |
| `src/cli/` | `install`, `doctor`, `uninstall`, `stop` / `resume` / `mode` / `app` / `log`, and the machine-level helpers they share. |
| `.claude-plugin/`, `.mcp.json`, `skills/` | The Claude Code plugin and its usage guide. |
| `scripts/pack-mcpb.js` | Builds the Claude Desktop extension (`.mcpb`). |

## The socket protocol

One JSON object per line, UTF-8, in both directions.

| Direction | Message |
| --- | --- |
| client → relay | `{"type":"hello","nonce":"<random>","role":"client","client":"connect-ai-adobe-mcp/0.1.0"}` |
| relay → client | `{"type":"challenge","nonce":"<random>","proof":"HMAC(token, relay‖client nonce‖relay nonce)"}`; the client stops here if the proof is wrong |
| client → relay | `{"type":"auth","proof":"HMAC(token, client‖relay nonce‖client nonce)"}` |
| relay → client | `{"type":"welcome","app":"AEFT","appVersion":"27.0","bridge":"0.1.0","paused":false}` or `{"type":"error","code":"auth"}` then close |
| server → panel | `{"type":"batch","id":"7","label":"Title animation","commands":[{"cmd":"layer.add","args":{…}}],"alwaysList":true}` |
| panel → server | `{"type":"result","id":"7","ok":true,"result":[…]}` or `{"type":"result","id":"7","ok":false,"error":{"code":"not_found","message":"…","details":{"index":1,"cmd":"prop.set","rolledBack":true}}}` |
| server → panel | `{"type":"cancel","id":"7"}`: drops it if it has not started |
| server → panel | `{"type":"ping"}` → `{"type":"pong","paused":false,"queue":0,"busy":false}` |
| panel → server | `{"type":"event","event":"stopped"}` / `"resumed"` |
| monitor → relay | the same login with `"role":"monitor"`, then `{"type":"stop"}` / `{"type":"resume"}` |
| relay → monitor | `{"type":"ui","kind":"start"/"done"/"queue"/"client", …}` |

The token never crosses the socket, so a program squatting on a port learns nothing. Before login, a socket has 3 seconds, messages of at most 4 KB, and at most 16 such sockets may wait; after login, lines up to 64 MB.

## Batches, undo and rollback

`hosts/common/core.jsx` runs every batch; each app registers its commands and a history strategy (`enter`, `begin`, `wrap`, `end`, `rollback`, `leave`). Apps without undo groups record an inverse for each change (`ACB.onUndo`) and, for deletions, keep a hidden copy that is dropped once the batch succeeds (`ACB.onCommit`).

The core runs a batch like this:

1. Every command name is checked first. An unknown one refuses the whole batch before anything runs.
2. If every command only reads, no undo group is opened (reading never adds to *Edit > Undo*).
3. Otherwise one undo group named `Claude: <label>` wraps the batch.
4. Each command looks up everything it needs (comp, layer, property, effect) **before** changing anything, then marks the batch as touched.
5. If a command throws, the group is closed and, only if the batch touched the project, *Edit > Undo* runs once. A batch that failed before changing anything never undoes the user's own last step.
6. The error names the command (`details.index`, `details.cmd`) and says whether it was rolled back.

Batches never overlap: the server serializes per app, and the panel keeps its own queue for several clients (for example Claude Code and Claude Desktop at once).

## Snapshots

`frame.snapshot` asks After Effects to save the frame as a PNG (with transparency) under `~/.connect-ai-adobe-mcp/snapshots/`. The server waits for the file to be complete, lays it on the comp's background color (or grey with `transparent: true`), scales it to `maxSize`, and returns it as an MCP image. The full-size PNG stays on disk and its path is in the text next to the image.

## Rendering

`ae_render` saves the project (or saves it to `projectPath`), reads the comp, and runs `aerender -project … -comp … -output … -s … -e … [-OMtemplate …] [-RStemplate …]` as a separate process, so After Effects stays usable. For `.mp4` output with no template, the highest-bitrate H.264 output-module template is chosen. Progress lines become MCP progress notifications.

## The direct path

When no panel answers, the server runs the batch without the extension:

- **After Effects (macOS):** the batch call goes into a private temporary `.jsx` file, After Effects runs it through AppleScript (`DoScript`), and the result comes back in a private temporary file. This needs *Allow Scripts to Write Files and Access Network*. The bridge also uses it once per session to open the panel (`app.executeCommand` on the *Connect AI* menu item), then switches to the panel.
- **Photoshop and Illustrator:** the batch goes into a private temporary `.jsx` file that the app runs with AppleScript `do javascript file` on macOS, or the app's COM object (`DoJavaScriptFile`) on Windows; the result is the script's return value. On macOS Photoshop 2027 does not load the panel, so there this is the normal way in; on Windows it loads the panel, and COM is the fallback.
- **Premiere Pro** takes no scripts from outside; it is reached only through its extension.

Before running anything, the server reloads the host scripts in the app if they changed on disk, so an update applies without restarting the app.
