# Changelog

## 0.2.0

No terminal and no settings file for the user, on Windows too.

- **Free scripts are approved inside the Adobe app when the chat cannot ask.** Claude Desktop's Code tab does not let MCP servers ask the user (no elicitation), so until now free scripts there were simply refused and Claude told people to edit `config.json` by hand. Now the bridge asks in the chat when the chat app can (Claude Code), and otherwise shows the whole script in a window inside After Effects, Photoshop or Illustrator (a plain question box in Premiere Pro) with **Run** and **Cancel**; Cancel is the default button, and only the person at the computer can answer. The asked script goes as its own command (`script.run_asking`), so an older extension refuses it instead of running it unasked. The safety check now runs before the question, so nobody approves a script that is then blocked.
- **`adobe_scripts`:** read or change how free scripts are approved (`ask`, `allow`, `deny`) from the chat. `allow` needs the user's yes, asked by the bridge itself in the chat or in an open Adobe app; `ask` and `deny` apply at once.
- **`adobe_doctor`:** the doctor's checks as a tool, with fixes written for Claude (call `adobe_setup`, restart the app) instead of terminal commands. The server's instructions and errors now send Claude there, and never ask the user to open a terminal or edit a file.
- **Free scripts come last.** The `<app>_run_script` tools and their errors name the app's own tools to use first (`ai_shape_add`, `ai_path_add`, `ai_text_add`…, grouped in `<app>_batch`).
- **Windows: `npx.cmd`.** PowerShell's default policy blocks `npx` ("running scripts is disabled on this system"). Every command the bridge prints on Windows, and the Windows lines in both READMEs and `install.ps1`, use `npx.cmd`, which always runs.
- **After Effects is optional in the doctor:** a computer with only Illustrator, say, no longer fails the check.
- **Longer waits on the direct path (macOS):** the AppleScript call waits up to 10 minutes instead of the default 2, so an approval window can stay open while the user reads.
- **After Effects keyframes read back by name:** `ae_prop_get` and `ae_layer_read` give each key's interpolation as `linear`, `bezier` or `hold`, with each side's ease, in the same shape `ae_prop_keys` takes, so a read can be written back as it is.

## 0.1.0 (first release)

The first public version. It works and was tested with the 2027 versions of each app on macOS and on Windows 11.

- **Apps:** After Effects, Premiere Pro, Photoshop and Illustrator, 2024 or newer: read the project, build and change it, look at the result as an image, render or export.
- **Real projects, not demos:** 3D layers, cameras with depth of field, lights and keyframes with easing (or true linear keys) in After Effects; sequences with as many video and audio tracks as the edit needs (`track.add`) in Premiere Pro; layered documents in Photoshop; vector layouts with straight lines, shapes and right-to-left text in Illustrator.
- **Safe batches:** related changes run in order; if one fails, the batch is taken back (one undo step in After Effects and Photoshop).
- **Safety:** a backup of the saved file before the first change, `stop` / `resume` for every app, read-only mode, apps on or off, free scripts only with the user's approval and checked for risky calls, an activity log, a login that never sends the pairing token.
- **Arabic and other right-to-left languages:** set automatically from the text, mixed Arabic and English in the right order, Arabic-capable fonts listed with `adobe_fonts`, Arabic-Indic digits.
- **Four ways in:** a one-click Claude Desktop extension, a Claude Code plugin with a usage guide, `npx connect-ai-adobe-mcp install`, and the repository installer; `adobe_setup` sets up the Adobe side from a chat; a doctor in English (Arabic on request).
- **No dependencies:** Node.js 20 or newer only.
