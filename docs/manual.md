# Courtyard 1944: game development manual

Start the local server first (section 2), then open the links below. Game and editor links need the server running on port 8080.

## 1. Links to the tools

| Tool | Link | What it is for |
|---|---|---|
| Game (test mode) | [http://localhost:8080/index.html?test](http://localhost:8080/index.html?test) | Play the game. `?test` exposes `window.__g` for the browser checks. |
| Game, another level | `http://localhost:8080/index.html?test&level=<id>` | Same, for a named level (e.g. `courtyard`, `testbed`). |
| Game, live reload | `http://localhost:8080/index.html?live` | Reloads the game after every rebuild, keeping your position. |
| Game, edit mode | `http://localhost:8080/index.html?test&edit&live&level=testbed` | Fly and place props and models in play (F2). |
| Level editor | [http://localhost:8080/editor/](http://localhost:8080/editor/) | Draw levels as vector layouts. Guide: `docs/level-editor.md`. |
| Texture library | [http://localhost:8080/texlib/](http://localhost:8080/texlib/) | Browse and tag MOH textures, and give material slots a picture. Guide: `docs/texture-library.md`. |
| Change tracker | [Change tracker (artifact)](https://claude.ai/artifact/5ZPw4c2kb3Fv95ZKfHKiwB) | The live list of changes, with two ticks per item (Claude and You) and comment threads. |
| Change tracker (local copy) | [docs/changes.md](changes.md) | Older markdown copy of the tracker. The artifact above is the live one. |
| Courtyard Sketch Grid | [Sketch grid (artifact)](https://claude.ai/artifact/LBKsLbgZWZsbMaZe3YfdW9) | Draw new level areas on a 1 m grid. |
| Model import guide | [docs/models.md](models.md) | Bring Blender models into the game. |
| Soldier guide | [docs/soldiers.md](soldiers.md) | Enemy types, poses, AI rating. |
| Working notes | [CLAUDE.md](../CLAUDE.md) | Commands, module map, rules for the code. |

Shortcut commands in the Claude Code app (type them in the message box):

| Command | Opens or does |
|---|---|
| `/dev` | Builds, starts the server, opens the change tracker and the game. Opens only; no tests. |
| `/builder` | Opens the editor, the game in edit mode and the texture library together. |
| `/texlib` | Opens the texture library. |
| `/level` | Builds or changes level content through the layout tool (cheap: short text, no screenshots). |
| `/changes` | Reads the open items in the tracker and implements them. |
| `/exe` | Packages a Windows test exe into `outputs/`. |

## 2. Command line

Run these in the project folder (`I:\Documents\AI\Repo\courtyard-game`).

| Command | Does |
|---|---|
| `npm test` | Bundle check and ESLint. Expect 0 errors and 0 warnings. Run after every edit. |
| `npm run build` | Bundles the game to `app/game.js` + `app/assets/` (pictures, sounds, model data as separate files) and prints the sizes. Needed before the game page loads. |
| `npm run serve` | Serves `app/` at http://localhost:8080. Leave it running. |
| `npm run watch` | Rebuilds on every save. |
| `npm run exe` | Builds `outputs/Courtyard1944.exe` (Git Bash, about 2 minutes). |
| `npm run import-model -- <file or .zip> <name> length=…` | Imports a model (section 6). |
| `node tools/layout.mjs <level> <command>` (list, show, walls, add, set, move, copy, turn, rm, check, diff, undo; chain with `+`) | Reads and changes a level layout a few shapes at a time (`kinds` lists what can be drawn). `undo` puts back the layout from before the last save, the editor's saves included. |
| `node tools/import_model.mjs --dedupe` | Keeps identical model pictures once (`src/models/props/tex/`); runs after every import anyway. |
| `node tools/tracker.mjs <out_dir>` | Prints the open tracker items for `/changes`. |

## 3. Working through a change, step by step

### Step 1: Set up once
1. Check the Node packages are installed (`npm install` if `node_modules/` is missing).
2. Run `npm test`. It should pass with 0 errors and 0 warnings before you start.

### Step 2: Start a session
1. Type `/dev`. It builds the game, starts the server on port 8080, and opens the change tracker and the game.
2. If the server is already running (port 8080 in use), it is fine: carry on.
3. Keep the server running for the whole session.

### Step 3: Pick the work
1. Open the [change tracker](https://claude.ai/artifact/5ZPw4c2kb3Fv95ZKfHKiwB). Each item has a **Claude** tick (made and checked by Claude) and a **You** tick (you confirmed it in game).
2. Add a comment on an item to ask for a change. Claude reads the thread the next time it runs.
3. Untick an item to reopen it. Tick **Hide** to park an item; Claude ignores hidden items.
4. Type `/changes` to have Claude implement everything not yet done. It leaves the changes in the working tree and does not commit.

### Step 4: Test the change in game
1. Open the game: [http://localhost:8080/index.html?test](http://localhost:8080/index.html?test), or use the tab `/dev` opened.
2. Play the spot you changed. If it looks right, tick **You** in the tracker. If not, comment on the item.
3. For gameplay code (player, weapons, enemies, combat), Claude runs the smoke test. You do not need to.

### Step 5: Draw or change a level
1. Open the [level editor](http://localhost:8080/editor/). Pick a level, or use **New…** to make one.
2. Draw ground, roads, walls, buildings, and soldiers. Click points, then double-click or Enter to finish. Press **Ctrl+S** to save. Save writes `src/levels/<id>/layout.json` and rebuilds the game.
3. Open the game next to it. With `?live` the game reloads after each save.
4. To have Claude add or change things, ask with `/level` (it uses `node tools/layout.mjs`: list, add, set, move, copy, rm, check, undo). A bad save, yours or Claude's, can be taken back with `node tools/layout.mjs <level> undo`. The old Sketch Grid is retired.
5. Keys: Del deletes, Ctrl+D duplicates, R turns a point 15°, Ctrl+Z / Ctrl+Y undo and redo, F fits the level in view, the wheel zooms, right or middle drag pans.

### Step 6: Dress the level in game (edit mode)
1. Open `http://localhost:8080/index.html?test&edit&live&level=testbed` (or your level).
2. Press **F2** to fly. Use WASD to move, Space and C for up and down, Shift to go faster.
3. Press **Q** / **E** to choose a prop, scroll to turn it, left click to place, right click to pick one up, Delete to remove, Y to toggle the 0.5 m snap.
4. Every change saves to the level's `layout.json`. Press **F2** again to play where you stand.
5. Edit mode only moves props and models. Draw ground, walls and soldiers in the editor.

### Step 7: Give materials a picture
1. Open the [texture library](http://localhost:8080/texlib/).
2. Pick a picture from the folders, tag it, and check the seam badge says it repeats cleanly.
3. Choose a slot, set *Metres per repeat*, and click **Use for this slot**.
4. Press **Save** (Ctrl+S). It writes `src/render/texlib.json`, copies the pictures into the game, and rebuilds.

### Step 8: Import a model
1. In the editor, choose Point → Imported model → Import model…, or run `npm run import-model -- <file or .zip> <name> length=…`.
2. Only import assets you have been given to use.
3. Place the model in edit mode (Q / E) or with a `model` point in a layout. Details: [docs/models.md](models.md).

### Step 9: Check before you finish
1. Run `npm test`. It must show 0 errors and 0 warnings.
2. For gameplay changes, Claude runs the smoke test. Take screenshots only when you ask for one.
3. Check the browser console for errors.

### Step 10: Package a test build
1. Type `/exe`, or run `npm run exe`.
2. The exe appears at `outputs/Courtyard1944.exe`. Run it to test outside the browser.

### Step 11: Commit
Commit when you are ready. Claude does not commit on its own unless you ask.

## 4. Rules of thumb

- Tunable numbers (speeds, damage, spread, timings) go in `src/core/config/*.js` (by theme; `core/config.js` re-exports them). Level-specific positions go in `src/levels/<id>/data.js`.
- Gameplay changes get the smoke test. Level, texture and editor changes do not.
- Run `npm test` after each change.
- Do not read `app/game.js`, `src/pack/`, `node_modules/` or `outputs/`. They are generated or too large.
- `CLAUDE.md` has the full module map and the task-to-file table.
