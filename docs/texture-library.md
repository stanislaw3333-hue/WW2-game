# Texture library

A page for browsing your MOH texture folder and tagging and starring pictures (the level editor's texture picker searches the tags).
Open it with `/texlib`, or run `npm run serve` and go to http://localhost:8080/texlib/.

## Using it
- **Left:** every folder of `courtyard-assets/MOH sorted` with its count, plus *Starred* and *Tagged*.
- **Middle:** the pictures, 120 per page, numbered. The search box matches file names and tags. *Size* hides small pictures.
- **Right:** the picked picture, with a 3 × 3 tiled preview and a seam check ("repeats cleanly", "faint seam" or "visible seam").
  - Add **tags** (Enter); click a tag to remove it, or a suggested tag to add it. The level editor's texture picker searches them.
  - Star a picture with the button or **S**. Use ← → to step through pictures.
  - **Copy ID** copies its texture ID.
- **Save** (Ctrl+S): writes `src/render/texlib.json` (tags and stars) and rebuilds the game.

## Giving a surface a picture
In the level editor, click **🖼** beside a texture box and pick the picture (docs/level-editor.md, Buildings: *Textures*). The box then
holds the picture's **texture ID**: its file name without `.png` (e.g. `tex1_128x128_01156a09c7b752b1_14`, `door_07`); `@3` after it
= 3 m per repeat (default 2.5); `~r1` turns it a quarter turn to the right (`r2`, `r3`), `~m` mirrors it, both: `~r1m` (the pickers' ⟲ ⟳ ⇋ buttons write it). Save the level: the build copies the picture into the game by itself (`tools/texlib.mjs`, run before
every build) and drops pictures no layout names any more. Duplicated and pasted shapes keep their textures, and *Paste style* /
*Paste on every …* gives many shapes the same pictures at once.

**Slots** (giving a built-in material such as `plaster` a picture everywhere) are no longer made: pick pictures per surface instead.
Slots made before stay in `texlib.json` and keep working (today: `concrete`, the bunker walls); the page lists them on the right, and
× drops one (Save).

**Door pictures:** `MOH sorted/Doors whole` holds 85 whole doors made from the MOH door pieces (`tools/doors_whole.ps1`). The built-in
door materials take two of them (DOOR_PICTURES in `src/world/layout/kinds.js`: plain shut doors `door_01`, the courtyard's hand-built
doors `door_03`).

## Files
| File | What |
|---|---|
| `src/render/texlib.json` | your slots, tags and stars (in git) |
| `tools/texlib.mjs` | the generator: `node tools/texlib.mjs` copies slot pictures to `src/pack/lib/` and writes `src/render/texlib.js` |
| `src/render/texlib.js` | generated imports (`LIB`); `render/materials.js` applies them |
| `src/pack/lib/` | the copied pictures (not in git, like the rest of your pack) |
| `tools/texlib/` | the page; `tools/serve.js` serves it, the catalogue (`/api/texlib/catalog`) and the pictures (`/moh/...`) |

The MOH folder is `../courtyard-assets/MOH sorted` next to the repo, or set `MOH_DIR` before `npm run serve` / `node tools/texlib.mjs`.
The catalogue is built from the folder's `index_*.csv` files plus each PNG's real size, which is often larger than the size in its name.

**For Claude:** read `src/render/texlib.json` to see what's tagged and in use, and search by tag. To look at pictures, open the page
(filter by folder, tag or size) and take a screenshot rather than opening PNGs one at a time.
