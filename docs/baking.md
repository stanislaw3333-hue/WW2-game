# Baking models in Blender

Blender 5.2 is under Program Files. Never read or edit the output JSON in `src/models/`. Unzip source assets into a scratch folder, never into the repo.

## Player hands (arm or finger shape only)
Add a `poseL`/`poseR` dict to that weapon's `CFG` entry in `tools/bake_hands.py` (`bend` = elbow degrees, `curl` / `thumb` = 0 open .. 1 the pack's closed grip, `roll` = forearm roll degrees; `poleL`/`poleR` give the forearm direction).

    blender -b -P tools/bake_hands.py -- OUT.json k98|mp40|nade BoltActionRifle.fbx

The FBX is inside `../courtyard-assets/models/Player/fps-animations-sniper-rifle.zip`. Copy OUT.json to `src/models/`.
The Kar98 left arm is baked this way (bend 30, curl 0.25, thumb 0.4, roll 180). After a re-bake, reset that hand's `r` in `HAND_OFFSETS` to `[0, 1, 0, 0]` and re-tune `d` (see docs/handtune.md).

## Enemy soldier
The enemy is one rigged model posed at runtime: see `docs/soldiers.md`. Stances need no bake.
Re-bake only for a new body mesh: `blender -b -P tools/bake_rig.py -- src/models/soldier_rig.json <GermanWW2Soldier.fbx>`.
(`tools/bake_soldier.py` and the soldier entries in `tools/bake_models.py` made the old one-model-per-stance bodies; no longer used.)

## Other models
`tools/bake_models.py` (weapons, soldiers, Panzer), `tools/bake_vehicle.py` (trucks). Regenerate with the script.

## Weapons (Kar98k, MP40, Luger P08, Stielhandgranate)
`tools/bake_guns.py` bakes `src/models/k98.json`, `mp40.json` (stock folded), `luger.json` (luger.zip), `nade.json` (m24-stielhandgranate.zip) (+ `k98_tex.png`, `mp40_tex.png`, `luger_tex.png`, `nade_tex.png`, 1024 px) from the zips in `../courtyard-assets/models/weapons/`; the header of the script lists which file inside each zip to pass. The Kar98 `.dae` goes through `tools/dae_to_obj.py` first (loose triangles: the bake welds them before decimating).
Moving parts are their own mesh keys: Kar98 `bolt` (turns about `pivots.bolt`) and `clip`; MP40 `bolt` (cocking knob) and `mag`; Luger `block`, `link`, `rear` (the toggle, with pin centres `pivots.pinA/pinK/pinB`) and `mag`. The Luger hands are `luger_hands.json` (`bake_hands.py ... luger ...`: MP40 grip points, straight right wrist). Player and enemies share the models (`weapons/guns.js`). The k98 / mp40 entries in `bake_models.py` made the old models and are no longer used.

**Quality level for new assets** (match the current guns, never cruder or more pixelated): 1024 px texture (albedo, x AO if there is one, metallic darkened), nearest filtering, no mipmaps; decimate 0.35–0.7 per mesh, small moving parts not decimated; viewmodel material `mat(tex, { lights: gunL, fog: false, snap: false, affine: 0, side: DoubleSide, emis: 0.12 })`. Pass absolute output paths to Blender (relative PNG paths are not saved).
