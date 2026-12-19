# Baking models in Blender

Blender 5.2 is under Program Files. Never read or edit the output JSON in `src/models/`. Unzip source assets into a scratch folder, never into the repo.

## Player hands (arm or finger shape only)
Add a `poseL`/`poseR` dict to that weapon's `CFG` entry in `tools/bake_hands.py` (`bend` = elbow degrees, `curl` / `thumb` = 0 open .. 1 the pack's closed grip, `roll` = forearm roll degrees; `poleL`/`poleR` give the forearm direction).

    blender -b -P tools/bake_hands.py -- OUT.json k98|mp40|nade BoltActionRifle.fbx

The FBX is inside `../courtyard-assets/models/Player/fps-animations-sniper-rifle.zip`. Copy OUT.json to `src/models/`.
The Kar98 left arm is baked this way (bend 30, curl 0.25, thumb 0.4, roll 180). After a re-bake, reset that hand's `r` in `HAND_OFFSETS` to `[0, 1, 0, 0]` and re-tune `d` (see docs/handtune.md).

Action hands (fists, one arm each, baked on the part they work): `k98_bolt` (right, palm up, round the bolt knob), `k98_clip` (right, palm down, on the stripper clip), `mp40_cock` (left, palm up, round the cocking knob; the StG 44 uses it too), `luger_cock` (left, palm down and tipped toward the gun, over the toggle knobs). Each goes to `src/models/<name>_hands.json`:

    blender -b -P tools/bake_hands.py -- OUT.json k98_bolt|k98_clip|mp40_cock|luger_cock BoltActionRifle.fbx

Their pose keys: `fist=(knuckle, middle, end joint degrees)` closes the fingers, `palm=(x, y, z)` rolls the forearm until the palm faces that way, `anchor='fist'` (inside of the fist) or `'face'` (outside of the curled fingers) is the point put on the grip point.

## Enemy soldier
The enemy is one rigged model posed at runtime: see `docs/soldiers.md`. Stances need no bake.
Re-bake only for a new body mesh: `blender -b -P tools/bake_rig.py -- src/models/soldier_rig.json <GermanWW2Soldier.fbx>`.
(`tools/bake_soldier.py` and the soldier entries in `tools/bake_models.py` made the old one-model-per-stance bodies; no longer used.)

## Any new model
Use the generic importer instead of writing a bake script: `docs/models.md` (`npm run import-model`, or the level editor's Import model…).

## Other models
`tools/bake_sandbag.py`: three single bags from `Environment/sandbag-wall-24mb.zip` → `src/models/sandbag.json` + `sandbag_tex.png` (command in the script header); the game stacks them along lines (`world/props.js` `sandbagWall`).
`tools/bake_prop.py`: scenery vehicles (`car` = destroyed car, `bike` = Triumph 3HW, `tractor` = Ferguson TE20) → `src/models/<name>.json` + `<name>_<mat>.png` (albedo x AO, 512–1024 px; command and unpack paths in the script header). The two Collada sources go through `tools/dae_to_obj.py` first (now writes `usemtl`). Placed with `placeProp(which, x, z, yaw)` in `world/vehicles.js` (car + tractor in `levels/courtyard/east.js`, bike in `yard1.js`).
`tools/bake_models.py` (weapons, soldiers, Panzer), `tools/bake_vehicle.py` (trucks). Regenerate with the script.

## Weapons (Kar98k, MP40, Luger P08, Stielhandgranate, StG 44)
`tools/bake_guns.py` bakes `src/models/k98.json`, `mp40.json` (stock folded), `luger.json` (luger.zip), `nade.json` (m24-stielhandgranate.zip) (+ `k98_tex.png`, `mp40_tex.png`, `luger_tex.png`, `nade_tex.png`, 1024 px) from the zips in `../courtyard-assets/models/weapons/`; the header of the script lists which file inside each zip to pass. The Kar98 `.dae` goes through `tools/dae_to_obj.py` first (loose triangles: the bake welds them before decimating).
Moving parts are their own mesh keys: Kar98 `bolt` (turns about `pivots.bolt`) and `clip`; MP40 `bolt` (cocking knob) and `mag`; Luger `block`, `link`, `rear` (the toggle, with pin centres `pivots.pinA/pinK/pinB`) and `mag`. The Luger hands are `luger_hands.json` (`bake_hands.py ... luger ...`: MP40 grip points, straight right wrist). Player and enemies share the models (`weapons/guns.js`). The k98 / mp40 entries in `bake_models.py` made the old models and are no longer used.
StG 44 (`stg44.json` + `stg44_tex.png`): `stg-44.zip` -> `source/model.zip` -> `model/model.dae`, through `tools/dae_to_obj.py` (it now also reads UVs kept inside `<vertices>`), then `bake_guns.py -- stg44 OUT.json stg44.obj <model/textures folder> OUT.png`: its four texture sets go into one 2x2 atlas (2048 px, 1024 per set). Moving parts `bolt` (the cocking handle, left side) and `mag`. Placed with its pistol grip where the MP40's is, so it uses `mp40_hands.json` (HAND_OFFSETS[4]). The yellow range numbers on the rear sight leaf (atlas pixels about x 140-450, y 120-260 from the top) were painted over in the dark metal colour after the bake: redo that after a re-bake.

MG 42 and MG 34 (`mg42.json` + `mg42_tex.png`, `mg34.json` + `mg34_tex.png`): `bake_guns.py -- mg42|mg34 ...` (files inside the zips: their CFG entries). Moving parts `bolt` (cocking handle), `mag` (MG 42 belt drum; the MG 34 has none and hangs the MG 42's on it), `cover` (feed cover), `bipodL` / `bipodR` (folded legs). The MG 34 is one mesh, so its parts are whole loose parts picked by box (`islands`, blender coords; cutting triangles by box had left bits of the barrel jacket on the legs); the MG 42's bipod is split down its middle (`split`). `marks` writes points the game needs into `pivots` (hinges, the handle). The MG 42's picture is a rusted relic: `recolor` paints it in the colours of the newer `mg42_2.zip` gun (blued grey steel, brown bakelite stock and grip, olive drum), keeping some of its light and dark. Its source reuses picture areas between parts (the barrel jacket's under the stock's), so the picture is 2048 x 1024: the left half all steel, the right half for the stock, grip and drum (their UVs moved there; `KEEP_TEX` in tools/build.mjs). The MG 34's feed cover is two boxes of islands (front plate, and the lid's rear back to its latch). The `mg42` prop is imported with `turn=-90` (muzzle +Z, the editor's turning dot, as `mg34`). Both are baked with their pistol grips in the same place, so they share hands (HAND_OFFSETS[5], [6]). The same models stand in the levels on their bipods (world/mg.js).

Ray gun (dev weapon; `raygun.json` + `raygun_tex.png`): `bake_guns.py -- raygun OUT.json raygun.fbx <_D.tga.png> OUT.png - <_M.tga.png>` (raygun.zip -> source/raygun.fbx, textures/); its glow picture (_E) is added on top (`emit`). One body, placed with its grip about where the Luger's is (the Luger's right hand, HAND_OFFSETS[7]).

**Quality level for new assets** (match the current guns, never cruder or more pixelated): 1024 px texture (albedo, x AO if there is one, metallic darkened), nearest filtering, no mipmaps; decimate 0.35–0.7 per mesh, small moving parts not decimated; viewmodel material `mat(tex, { lights: gunL, fog: false, snap: false, affine: 0, side: DoubleSide, emis: 0.12 })`. Pass absolute output paths to Blender (relative PNG paths are not saved).

## House furniture
`tools/bake_furniture.py`: chairs, tables and wardrobes from `House/Chairs&Tables_PSX_Asset_Pack.zip` (modelled at ~2x real size, scaled by 0.46; 128 px pictures as they are) and the stove, cabinets, bookcase, dresser and table from `House/old-lowpoly-furniture.zip` (512 px) → `src/models/furniture.json` + `furn_<material>.png` (command in the script header). Placed with `placeFurniture(name, x, y, z, yaw)` in `world/furniture.js` (front toward +z; yaw 0 faces +z, PI/2 faces +x); the farmhouse (`levels/courtyard/farmhouse.js`) uses them. The bed is `House/wooden-bed.zip` (1024 px picture), baked in the same script (unpack to `<scratch>/house/wooden-bed`); the farmhouse has one, in the north-east room upstairs, with mud baked into its picture (`DIRT` in the script). `Ruins/abandoned-furniture.zip` (one merged mesh of two sideboards, unpack to `<scratch>/house/abandoned`) is cut into loose parts and baked as `abandoned_a` / `abandoned_b` (kitchen). `chairs-cabinets-chair-wood-chairs-table.zip` (one small cabinet, huge pictures) and `old-shelves-tv-stand-and-closets.zip` are not used.
