# Changelog

## Next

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
