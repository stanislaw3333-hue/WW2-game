# Texture library

A page for browsing your MOH texture folder, tagging and starring pictures, and giving game materials ("slots") a picture.
Open it with `/texlib`, or run `npm run serve` and go to http://localhost:8080/texlib/.

## Using it
- **Left:** every folder of `courtyard-assets/MOH sorted` with its count, plus *Starred*, *Tagged* and *In slots*.
- **Middle:** the pictures, 120 per page, numbered. The search box matches file names and tags. *Size* hides small pictures.
- **Right:** the picked picture, with a 3 × 3 tiled preview and a seam check ("repeats cleanly", "faint seam" or "visible seam").
  - Add **tags** (Enter); click a tag to remove it, or a suggested tag to add it.
  - Star a picture with the button or **S**. Use ← → to step through pictures.
  - **Use in the game:** pick a slot and set *Metres per repeat* (how much of the world one copy of the picture covers), then click *Use for this slot*.
- **Slots** (right, below the picture): every slot the game knows, grouped as wall / floor / roof / ground / other.
  - A slot with a picture shows it; click it to jump to that picture. × puts the built-in picture back. The number is metres per repeat.
  - **New slot…** makes your own slot (e.g. `wallpaperRed`, group *wall*) from the picked picture. It then appears in the level editor's
    building *Walls* / *Floor* / *Roof cover* menus as "(library)"; a *ground* slot appears in the *Texture* menu of areas and
    roads/tracks/paths and in the level's *Ground*.
- **Save** (Ctrl+S): writes `src/render/texlib.json`, copies each slot's picture into the game, and rebuilds it. A game open with `?live` reloads.

## What a slot does
- **Named like a built-in material** (`plaster`, `stone`, `cobble`, `roof`…): that material gets your picture **everywhere**, including the
  courtyard level. The notes beside each slot say where it is used.
- **New names** (`concrete`, `concreteFloor`, or your own) become new materials. Layout buildings use `concrete` (bunker walls and roofs)
  and `concreteFloor` (bunker floors); until you give them a picture they use a grey stand-in.
- Metres per repeat is read by the layout builders (roads, areas, buildings). Hand-built courtyard geometry keeps its own scale.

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
