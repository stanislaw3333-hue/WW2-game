---
description: Open the world builder: level editor, the live game in edit mode (F2), and the texture library
allowed-tools: Bash, mcp__Claude_Browser__preview_start, mcp__Claude_Browser__navigate, mcp__ccd_view__show_pane
---

Open the world builder for the user (guide: docs/level-editor.md). Keep it cheap: no file reads, screenshots, tests or console checks.

1. `preview_start` (name `game`). If port 8080 is already in use, the server is already running; continue. Only if the game page
   then fails to load (`app/game.js` missing), run `npm run build` once.
2. `navigate` that tab to `http://localhost:8080/editor/` (append `?level=<id>` if the user named a level).
3. `preview_start` (url) `http://localhost:8080/index.html?test&edit&live&aihud&level=<id>` (the level the user named, else `testbed`;
   `aihud`: the AI info over the soldiers, as the editor's AI info box (P toggles it in play; `aihud=off` starts it hidden);
   on the courtyard, edits go to a layout built on top of the hand-built level).
4. `preview_start` (url) `http://localhost:8080/texlib/`.
5. `mcp__ccd_view__show_pane` (pane `preview`).

Report in three short lines, nothing else:
- Editor: draw ground, roads, walls, buildings, soldiers; **New…** + Save makes a new level that is playable at once (no code needed). Ctrl+S saves and rebuilds.
- Game tab: reloads on every save; F2 flies and places props/models (saved to the same layout).
- Texture library: give material slots a MOH picture; Save rebuilds.
Do not make code changes in this command.
