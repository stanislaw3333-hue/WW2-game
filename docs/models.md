# Importing models

Any downloaded model (`.glb`, `.gltf`, `.fbx`, `.obj`, `.blend`, `.dae`, or a `.zip` / `.rar` / `.7z` holding one, also zips inside zips as Sketchfab "source" downloads come) becomes a game prop with one command,
and can then be placed in a layout from the level editor. No per-model code or bake script is needed.

## From the level editor
Point tool → **Imported model** → **Import model…**:
1. **File**: the model or zip inside `courtyard-assets`: type part of its name and pick it from the list of every model file under `courtyard-assets/models` (ones already imported say what they became).
2. **Name**: the name used in the game (lower case, digits, `_`).
3. **Category**: which group of the picker it goes in (`vehicles`, `army`, `structures`, `furniture_house`, `furniture_mansion`, `furniture_barracks`, `furniture_ruins`, `street`, `misc`).
4. **Size by** height, length or scale, and the number (its real size in metres).
5. **More options** (optional), e.g. `turn=90 collide=walls` (see below).

Blender bakes it (up to a minute) and the game rebuilds. The new model appears in the picker under its category (collapsible; the filter box searches names) with a thumbnail. Click to place it.
Drag the gold dot to turn it. *Scale* and *Height y* are in the panel. *Scale* has a slider under it (0.1–4; the number takes any
size); **Default for every <model>** makes that size the model's own default (`scale` in its meta, kept on re-import): new placements and
every placement without its own Scale, in every level. *Back to default* drops this one's own size; *Clear model default* sets the default
back to 1.

- **Category**: drag a model's card in the picker onto another category, or pick one in the *Category* menu (under the picker for the
  picked model, or in the panel of a placed one; *New category…* makes one). Saved in its meta (`cat`, `catBy: "editor"`, kept on a re-import).
- **Mud**: the *Mud* box in a placed model's panel (`"mud": true` on its point) speckles mud over its lower side in the game (MODEL_MUD in `core/config/world.js`: colour, how high, how dense, speck size).
- **Darkness**: the slider under Mud (`"dark"` 0–0.9 on its point) draws that placement's pictures darker in the game.
- **Mud & darkness for every <model>** (under them, once a placement has its own) makes its Mud and Darkness the model's default (`mud` /
  `dark` in its meta, kept on re-import): new placements and every placement without its own, in every level. A placement can still differ
  (`"mud": false` / `"dark": 0` turn the default off for it). *Back to default* drops this one's own; *Clear model mud & darkness* removes the default.
- **Textures**: a placed model's panel lists its materials (m0, m1, …), each with its own picture beside a texture box. A picture picked
  there (🖼) replaces that material on this placement only (`"mats": { "m0": "<texture ID>" }` on the layout point). **Use for every
  <model>** makes them the model's own default for every placement in every level (`over` in its meta, kept on a re-import);
  *Back to its own pictures* drops that. The picture is laid over the model's own picture layout, so tiling pictures (wood, metal) suit best.
  The wooden barrels, benches, chairs and tables (no pictures in their download) have MOH wood pictures as defaults this way.
- **Thumbnails**: the editor draws every model's picker picture itself with three.js from its mesh and pictures (its default pictures
  included), cropped so the model fills the square, and saves it over `<name>_thumb.png` (192 px; the import's Blender render is 160 px
  and often blank, tiny or magenta). It does this once per model, in the background when the editor opens (again after a re-import or a
  change of its default pictures).

## From the command line
```bash
npm run import-model -- ../courtyard-assets/models/Vehicles/some-model.zip some_model length=6.4
```
Then `npm run build` (the editor's import rebuilds for you).

| Option | Meaning |
|---|---|
| `length=` / `height=` / `scale=` | size: the longest side across the ground, or the height, in metres; or a plain scale (default 1) |
| `turn=` | degrees to turn it about the vertical (a model's front faces game +Z, the glTF forward direction) |
| `up=` `front=` | a model tilted in its file: these two directions (x,y,z in game axes, as a plain import bakes it) become up and front. The Spitfire's download is banked and diving: `up=-0.518,0.817,-0.253 front=-0.499,-0.048,0.865` (found from its shape: the fin and canopy up, the propeller front; `tools/import_lists/flak_wrecks.txt`) |
| `tris=` / `ratio=` | triangle budget (default 30000). Flat panels are merged first, which doesn't change the shape. Only a model still over the budget is decimated, and never below 35% of its triangles, because harder cuts shred hard-surface models into spikes. `ratio=` sets the share directly (0.02 to 1; below 0.35 only for a very dense download that stays far over the budget at the floor, such as `tractor_trailer_farm_trailer_21_`) |
| `tex=` | largest texture side in px (default 1024: the quality level in docs/baking.md) |
| `collide=` | `circles` (default): a row of pillars along the footprint's longer side; they also give soldiers cover. `walls`: line walls cut through the model 1 m above its bottom, up to its height (walk-in buildings, planes). `trunk`: one thin pillar at its middle (trees: MODEL_TRUNK in `core/config/world.js`, the crown left open). `none` |
| `cutout=1` | the colour picture's own alpha cuts holes even where the file does not link it to the material (leaf cards: the fir pack, the maple). A separate opacity picture is found by itself: the one the file links to *Alpha* (a grey mask), or one named like the colour picture with `_Opacity` / `_Alpha` / `_Mask` in place of `_Diffuse` / `_BaseColor` / `_Albedo` (log line `OPACITY`) |
| `cat=` | the editor's category (see above) |
| `keep=` | only these parts, by object name (the opposite of `drop=`; same `*` patterns): one piece of a pack or scene |
| `whole=1` | sized and centred as the whole file, whatever `keep=` / `drop=` leave: pieces baked one by one stand in place together. The searchlight (`searchlight`, vintage-spotlight.zip) is placed by that name, but the game builds it from `searchlight_stand` (`keep=searchlight_stand,cord`) and `searchlight_head` (`keep=searchlight_core,glass,lightbulb* collide=none`), both `whole=1 height=1.6 ratio=0.5 cat=parts` (category `parts`: not in the picker), the head tilted up with a light beam (SPOTLIGHT in `core/config/world.js`, `world/spotlight.js`). A Flak 18 with *Firing* ticked is built the same way from `flak18_mount` (`drop=SM_Flak18Gun_01*,SM_Flak18Gun_02*,SM_Flak18Gun_04*`) and `flak18_barrel` (`keep=` those, `collide=none`: barrel and cradle), both `whole=1 length=7.0 tris=12000 pic=TX_Flack18Gun_Dusty_BM.png cat=parts` (FLAK_GUN, `world/flakgun.js`) |
| `paint=0` | a material with no picture stays one flat colour (default: worn paint in that colour, mottled with grime streaks) |
| `blast=` | a destroyed variant: a ragged hole through the front (radius = this x the front's shorter side, e.g. `0.22`), black inside, the picture scorched round it (`blast_depth=` share of the depth, default 0.3; `scorch=` ring size in hole radii, default 2.4). The shell must be closed round the hole; the front is the side facing game +Z. `radio_tornister_destroyed` is `radio_tornister` with `blast=0.22` |
| `burnt=1` | a burnt-out wreck: every picture charred near black (soot, a little rust and ash), the top (parts whose middle is above `turret=` share of the height, default 0.55: a gun's turret and barrel) knocked askew and drooping (`droop=` degrees, default 22, turned on its mount too), some parts tipped and sunk (`loose=` share, default 0.18) or gone (`gone=`, default 0.08); `seed=` another breakage. Sized and placed as the unbroken model (same `length=`), so it stands exactly in its place. `flak18_destroyed`, `flak37_destroyed`, `flak88_destroyed`, `flakpanzer_t34_destroyed`, `opel_flak_destroyed` and `spitfire_destroyed` are the models with `burnt=1` (the editor picks `<model>_destroyed` as the Wreck when Use is set); `opel_canopy_destroyed` is `opel_canopy` with `burnt=1 turret=2 dropmat=Lona_caminhao.jpg` (the courtyard's road truck after the Pak hits it: nothing knocked askew, the canvas burnt off its frame). `turret=2`: no top part knocked askew |
| `dropmat=` | leave out every face painted with these materials, by material name or the file name of a picture it uses (same `*` patterns as `drop=`): one cloth or glass skin of a part that also holds the frame. Done after `burnt=`, so a wreck is still sized as the whole model |
| `box=` | those parts (same patterns as `drop=`) become one plain box (their combined bounds), painted `boxcol=#rrggbb` (default dark green #24331c). `time_bomb_box` is the time bomb with `box=pCube12,pCube2*,pCube3*,pCylinder25,pCylinder28,pCylinder29,pCylinder30,pCylinder31,pCylinder34,pCylinder35,polySurface*` (its circuit board, buttons and lights) |
| `drop=` | parts to leave out, by object name: `drop=shell,stand*` (the import log's PARTS line lists every part; `*` matches the start of a name; write a space in a part's name as `_`: `keep=Christmas_tree_LOD1`) |
| `inner=` | which model inside a zip, when it holds several (the import log lists them) |
| `pic=` | a picture in the download (file name) for every material that has none, or whose own file is missing (the log says `TEX missing <name> -> paint`): `pic=Dirty.jpg` |
| `autotex=0` | no guessing of pictures for materials that have none (the log's AUTOTEX lines): when a download's only picture is a decal that got spread over every part |
| `pic.<name>=` | the same for one material or one missing picture: `pic.house_house_PBR_Diffuse=house_PBR_Diffuse.jpg` (the log's PIC lines show what was used) |

## Many at once
`node tools/import_batch.mjs <list.txt> [parallel=3]`: one model per line, `<file in courtyard-assets> | <name> | <options>`; names already imported are skipped (end a line in `!` to re-import). Logs: `<temp>/courtyard-import/<name>.log`. The courtyard-assets drop is in `tools/import_lists/first_pass.txt` (sizes: real overall lengths with gun barrels, plane wingspans, building heights), the rest in `second_pass.txt` (weapons, caps and helmet, a soldier, equipment, a night sky; its header lists what was left out and why). `fix_textures.txt`: models baked again with `pic=` because their pictures were missed the first time.

## Packs and scenes: one model per piece
Add `split` to a batch line (`<file> | <prefix> | split cat=… [scale=…]`): every piece of the file becomes its own model `<prefix>_<piece>`.
Preview first: `node tools/import_batch.mjs --pieces <file> [drop=…]` lists the pieces with triangles, size and copies.
- Pieces follow the file's object tree (a single root such as RootNode or a Unity scene: its children are the pieces).
- Parts named after a piece and touching it join it (`lockers_1_door_2` → `lockers_1`); unnamed bits (`Object034`, `Box001`) and doors join the piece whose box holds them.
- Copies placed around a scene (`chair__2_`, `chair.001` with the same triangles) are made once.
- All pieces share the pack's one scale (`length=`/`height=` size the whole pack; default `scale=1`), so they stay in proportion.
- No `collide=` given: building-sized pieces (over 2.5 m high, over 3 m across) get wall lines, the rest pillars.
- Each piece remembers where it stood in the pack (`options.at` in its meta, game metres), so a scene can be put back together.
Sky domes: import with `cat=sky collide=none` (the Ramelle set's sky: `ramelle_sky`, `keep=sky`); they are not in the picker but in the editor's Level settings (*Sky*), saved as `"sky"` in layout.json; the game draws it unlit round the camera in place of the night sky (world/level.js).
Trees and the church: `tools/import_lists/vegetation.txt` (one `keep=` line per tree where a pack keeps a tree's trunk and crown, or its levels of detail, as separate parts; categories `trees` and `bushes`).
Packs done so far: `tools/import_lists/packs.txt` (the Ramelle bridge set, furniture packs, the small WW2 kit, the dormitory).

## What goes into the game bundle
`src/models/props/index.js` lists every model's size, category and collision, but bundles the meshes and pictures **only of models a layout places** (`"model": "<name>"` in any `src/levels/*/layout.json`; regenerated by `tools/levels.mjs` before every build). The main menu's desk scene (`src/ui/desk.js`) counts too: every `deskModel('<name>')` there is bundled (desk_victorian, desk_typewriter, desk_ashtray). Importing a hundred models costs the game nothing until you place them; the editor's Save rebuilds with the new ones. In the in-game edit mode (F2) a model placed but not yet bundled shows as a grey wire box until that rebuild.

## What the bake does (tools/import_model.py)
- **Geometry:** applies transforms, welds, merges flat panels, decimates only when over the budget (never below 35%; parts under 40 triangles stay whole) and triangulates. Then it turns the model to game axes, sizes it, and puts the bottom at y 0 with the footprint centred.
- **Archives:** zips, rars and 7z (Windows' `tar.exe`) unpack, nested ones too; `.dae` goes through `tools/dae_to_obj.py` (with an `.mtl` for its pictures; Z-up files such as SketchUp exports are stood upright), ASCII FBX (Blender reads binary only) through `tools/fbx_ascii_to_obj.py` (meshes, UVs, materials, object places and tree). Pictures the model names but that sit elsewhere in the download are found by file name; a material with no picture takes `<material>_BaseColor` (or `_Diffuse`, `_Albedo`...) when the download has one.
- **Textures:** one picture per material: the image behind *Base Color*, times ambient occlusion and darkened where metallic when the material has those. Cut-out (alpha) pictures keep their holes and draw both sides. A material with no picture gets worn paint in its colour: 1024 px of smooth wear repeating every 2 m (`paint=0`: plain flat colour).
- **Output** in `src/models/props/`:
  - `<name>.json` (meshes) and `<name>_m0.png` … (pictures; a picture byte-identical to another model's is kept once as `tex/<hash>.png` and the meta file points there: `node tools/import_model.mjs --dedupe`, run after every import)
  - `<name>.meta.json` (size, triangles, source)
  - `<name>_thumb.png` (Blender render for the editor; the level editor draws it again with three.js from the baked mesh and pictures, cropped to
    fill, and saves it over this file at 192 px: `fixThumbs` in `tools/editor/editor.js`)
  - `index.js` (the generated list the game imports)
- **In the game:** `placeModel(name, x, y, z, rot, scale)` in `world/models.js`, or a layout point of kind `model`. Models skip the PS1 vertex snap and texture warp, like the guns.

To remove a model: pick it in the picker and click **Delete <name>…** (or `node tools/import_model.mjs --remove <name>`). Its baked files and any shared pictures no other model uses are deleted and the game rebuilds. It is refused while a level's layout or the main menu desk still places the model (it says where). The original stays in `courtyard-assets`, so it can be imported again.
In the game build (`tools/build.mjs`) the meshes become indexed binary files in `app/assets/` and pictures over 1024 px are scaled down; the source files are not changed.
