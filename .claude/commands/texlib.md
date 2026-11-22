---
description: Open the texture library page (browse MOH textures, tag them, give game materials a picture)
allowed-tools: Bash, mcp__Claude_Browser__preview_start, mcp__Claude_Browser__navigate, mcp__ccd_view__show_pane
---

Open the texture library for the user (guide: docs/texture-library.md).

1. Start the server with `preview_start` (name `game`). If port 8080 is already in use, the server is already running; continue.
2. Open `http://localhost:8080/texlib/` in the built-in browser.
3. Show the browser pane with `mcp__ccd_view__show_pane` (pane `preview`).

Only open the page. Report in one line that it is open at http://localhost:8080/texlib/ and that Save copies the chosen pictures into the game and rebuilds it. Do not make code changes in this command.
