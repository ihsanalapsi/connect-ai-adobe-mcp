---
name: adobe-apps
description: How to work inside Adobe After Effects, Premiere Pro, Photoshop and Illustrator with the Connect AI for Adobe tools (ae_*, pr_*, ps_*, ai_*, adobe_*). Use when the user asks to build, animate, edit, design, check, render or export something in one of these apps, or mentions a comp, sequence, layer, artboard or Adobe project.
---

# Working in Adobe apps

The `adobe` tools reach the apps open on this computer. Work like a careful designer: look first, change in small safe steps, look again.

## First use

- Call `adobe_status`. If it says the bridge is not set up, ask the user, then call `adobe_setup` and tell them which apps to restart.
- If an app does not answer, ask the user to restart it; the bridge starts with the app.

## The loop

1. **Read before you change.** `ae_project_info` / `ae_comp_get`, `pr_project_info` / `pr_sequence_get`, `ps_layers_list`, `ai_doc_items`.
2. **Change in one batch.** Put related changes in `<app>_batch`. They run in order; if one fails, the whole batch is taken back and the error names the failed command. In After Effects and Photoshop the batch is one undo step for the user.
3. **Look at the result.** Ask for `snapshot` in the batch, or call `<app>_snapshot`, and fix what looks wrong before you report.
4. **Render or export last**, once the user is happy: `ae_render`, `pr_export`, `ps_export`, `ai_export`.

## Units

- Times in seconds; colors `[r, g, b]` from 0 to 1; positions in pixels from the top-left corner.
- After Effects easing: `easy`, `strong`, `linear`, or `{ "speed": 0, "influence": 60 }`.
- Premiere: tracks and clips count from 1; key times are from the clip's start.

## Arabic and other right-to-left text

- Text with Arabic, Persian, Urdu or Hebrew letters is set right-to-left automatically.
- Pick a font that has Arabic letters: `adobe_fonts` with `arabic: true`, then pass its PostScript name.
- `digits: "arabic"` writes ٠١٢٣٤٥٦٧٨٩.
- Check the snapshot: the words of a mixed Arabic and English line must read right to left.

## Safety

- The user may have set read-only mode; then only reads and images work. Say so instead of retrying.
- `<app>_run_script` (free ExtendScript) is the last resort: do the job with the app's own tools first. Each script needs the user's yes, asked in the chat or in a window inside the Adobe app, and is checked for risky calls. If the user wants to stop being asked, call `adobe_scripts` with `set: "allow"`; the bridge asks them itself.
- When something does not work, call `adobe_doctor` and follow its fixes. Never ask the user to open a terminal or edit a settings file.
- Before the first change to a saved file, the bridge keeps a copy in `~/.connect-ai-adobe-mcp/backups/`. Tell the user where it is if they want to go back.
- If the user says stop, stop calling the tools. To block the bridge itself, they press Stop in the app's panel (or run `npx connect-ai-adobe-mcp stop`; `npx.cmd` on Windows).
