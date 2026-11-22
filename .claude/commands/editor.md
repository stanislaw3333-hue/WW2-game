---
description: Open the level editor (vector layouts) and the live game beside it
allowed-tools: Bash, mcp__Claude_Browser__preview_start, mcp__Claude_Browser__tabs_create, mcp__Claude_Browser__navigate, mcp__ccd_view__show_pane
---

Open the level editor for the user (guide: docs/level-editor.md).

1. Start the server with `preview_start` (name `game`). If port 8080 is already in use, the server is already running; continue. If `app/game.js` is missing, run `npm run build` first.
2. Open `http://localhost:8080/editor/` in the built-in browser (add `?level=<id>` if the user named a level).
3. Show the browser pane with `mcp__ccd_view__show_pane` (pane `preview`).

Only open the windows. Report in one or two lines that the editor is open at http://localhost:8080/editor/ and that **Open in game ↗** opens the live game, which reloads on every save. Do not make code changes in this command.
