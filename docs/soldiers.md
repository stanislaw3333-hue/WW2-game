# Enemy soldiers: poses and animations

The soldier is ONE rigged model (`src/models/soldier_rig.json`, 49 bones, baked once by `tools/bake_rig.py` from the MOHAA American infantry body with a German steel helmet and officer's cap). Every stance is
data in `src/enemies/poses.js`, posed at runtime by `src/enemies/rig.js`. **No Blender bake is needed for a new pose or animation.**

The rig has five meshes: `uniform` (body and hands, textured from the type's uniform sheet), `face` (head skin on a baked face picture, top in shadow; one of five faces per soldier at random), `kit` (belt pouches, shovel, bayonet; shown per type), `helmet` and `cap` (officers; tinted per type). The peaked cap itself comes from its own bake, `tools/bake_cap.py` (`src/models/soldier_cap.json` + `soldier_cap_tex.png`, 1024 px; the rig's own `cap` mesh is no longer used). `setLook(rig, look)` in rig.js switches any of them.

## How a frame is posed (`poseEnemy` in `enemies/soldiers.js`)
1. Pick the stance: `carry` and `aim` blended by `e.aim`, or the reload animation while `e.reloading`, or the grenade throw while `e.throwPose` (`currentStance`). Kneel, the ready crouch behind high cover (`READY`) and the lean round cover (`LEAN`: torso roll, hips shifted onto the outside leg) go on top.
2. `applyStance` (rig.js): reset bones, apply the stance's `bones` turns plus the hip turn and flinch, place the gun, solve both arms onto their hand targets with two-bone IK (elbows toward `poles`), set wrists and finger curl.
3. Legs (`enemies/gait.js`): each foot is planted in the world and stays put until its turn to step; a step swings it to where it should land (ahead of the hip by his real velocity), so walking, running, side-stepping, backing off and turning on the spot never slide. `gaitLegs` solves the legs onto the feet (two-bone IK, knees toward the toes), the knees stay nearly straight: a planted foot behind him comes up onto its ball first, and only then do the hips go down as far as the legs need (`e.gait.drop`) and turn toward the way he moves while the spine turns back to his aim. Kneeling, the grenade kick and a leg flinch blend back to the stance's own leg turns. Tunables: `GAIT` in poses.js.
4. Hit boxes are children of the bones (`HITBOXES` in soldiers.js), so they follow any pose.

## Moving (`enemies/ai.js`, `ENEMY.move` in core/config.js)
- He runs only forward. Sideways he side-steps and backwards he backs off, both at a walk (`sideMax`, `backMax`). Needing to go faster another way (running to cover, chasing) he turns and runs that way with his gun lowered, and fires only once he has come back round onto the player (`fireCone`, `settleT`).
- Side-steps (`GAIT.side` in poses.js) are short and quick: each foot stays on its own side of his centre line, between `minGap` and `side.out`, so the feet open and close instead of spreading wide or crossing.
- Check the feet without a fight: `__g.gait.resetGait(o)` on a plain `{ x, z, yaw, aim, kneelV }`, then move it and call `__g.gait.tickGait(o, dt)`; `o.gait.feet` holds the planted spots.

## Deaths (`enemies/death.js`, poses `DEATH` in poses.js)
- A fall is picked by `ENEMY_DEATH.weights`, skipping one whose head end would go through a wall: onto his back, onto his face, spun round onto his back (`spun`), over onto his side (`side`), or to his knees, a moment there (`ENEMY_DEATH.kneelHold`), then forward onto his face. The legs stay close together with the knees only slightly bent. `deathSide` mirrors the pose.
- The body group turns from standing to its lying turn about the pivot; the knees buckle (`crumple`), the hands let go and fly out, the legs go from where the feet stood to their lying spots.
- He drops his gun: it leaves the body group, falls, bounces once and lies flat on its side (`ENEMY_DEATH.gun`); `holdGun` puts it back on a restart.
- Fitted to the floor: the lowest vertex of his torso, head and headgear rests on it; each hand (laid flat, palm up on his back) and foot is moved to just touch it. After `ENEMY_DEATH.settleT` s the pose is left alone.
- Check one: `__g.lineup([...])` then `__g.act(k, 'dead', { kind: 'front', side: -1 })`.

## Adding or changing a pose
- **Tune by eye:** open `?test`, start, press `N` (pose editor, `src/debug/posetune.js`). `,`/`.` pick the stance, `Tab` the part (gun, hands, elbows, bones), arrows/PgUp/PgDn move, I/K J/L U/O turn, `Space` plays the set's animation, `V`/`B` views, `P` prints the stance block. Paste the block into `STANCES` in `poses.js`.
- **From the JS tool:** `__g.pose(i, set, name, view)` shows soldier `i` frozen in `STANCES[set][name]` (views 0 front, 1 right, 2 left, 3 back, 4 hands close, 5 high, 6 low, 7 face); `__g.pose()` releases. Edits to `STANCES` objects in the page show at once.
- **Game actions in the line-up:** after `__g.lineup(...)`, `__g.act(k, action, { yaw, t, kind })` puts the k-th soldier into a real game state (aim, fire, walk, run (the feet as after t s of walking / running), kneel, kneelAim, lean, reload, throw, dead with kind back / front / spun / side / knees and side +1 / -1: the fall played out, gun dropped), posed by the same code as in play. Take a throwaway screenshot or two first: the page only renders when screenshotted.
- **Line-up for reference pictures:** `__g.lineup([{ i, label, uni }], set, name)` stands the listed soldiers side by side in the enemy yard, labelled, under the work light. For close, full-body pictures show one soldier at a time with the browser view set square (900 x 900): the game crops views taller than wide. `set` 'ref' + 'tpose' = T-pose; `set` 'gun' + 'carry' = each in his own gun's stance; `uni` (0 dark, 1 field-grey) shows him in another uniform for the picture. `__g.lineup()` ends it and puts everyone back.
- **New stance:** add a key to `STANCES.k98` / `.mp40` / `.stg44` / `.luger` / `.nade` (only list what differs from the defaults).
- **New animation:** add `{ keys: [[seconds, stanceName], ...] }` to `ANIMS.<set>`, then play it from code with `sampleAnim(ANIMS.<set>.<name>, t, get)` in `currentStance` (see the reload and throw cases).
- **Hands follow moving gun parts:** a hand target `{ bolt: [x, y, z] }` or `{ mag: [...] }` moves with the bolt / magazine that `enemies/weaponAnim.js` animates (`e.boltBack`, `e.magY`).
- **Grip points** are `ENEMY_GRIPS` in `core/config.js` (the player's grip points on each gun).
- **Working the gun** (as the player does): after each Kar98 shot his right fist goes to the bolt knob and rides through the bolt cycle; after an MP40 / StG 44 reload his left fist pulls the cocking knob back (the gun drawn in: stance `cock`). `weaponAnim.js` sets `e.workR` / `e.workL` (0..1) and the point (riding with the part, from `ENEMY_GRIPS` `bolt` / `cock`); `currentStance` lays it over whatever stance he is in. Timings are the player's (`RELOAD` in config).

## Axes and conventions
- Body space: x = the soldier's left, y = up, z = forward, origin between the feet. Gun space: the enemy gun points +z.
- Every bone's rest frame is the body axes, so a turn `[x, y, z]` (radians, Euler YXZ) means the same on every bone: +x leans the spine/head forward, swings a leg back.
- Arm, ForeArm and Hand bones are set by the IK; put turns on them through `wrist` / `twist`, not `bones`.

## Soldier types and uniforms
- Types live in `SOLDIER_TYPES` in `src/enemies/uniforms.js` (data only): Infantry (field-grey; Kar98 or MP40), Panzergrenadier, SS Officer, Luftwaffe Officer, Colonel, Camo Infantry 1 and 2 (`camoInfantry`, `camoInfantry2`, each also `...NoKit`), Knight's Cross holder (`knightsCross`), Pilot (`pilot`, bare-headed: `hat: 'none'`). A level spawn picks one with `type: 'infantry'` (levels/<id>/data.js); unknown types fall back to Infantry.
- Weapons: `k98`, `mp40`, `luger`, `stg44` (StG 44: fires and reloads as the MP40, aimed from the shoulder as the Kar98). A spawn without its own `weapon` takes its type's first, or picks by the type's `weaponMix` chances. The SS types and the Knight's Cross holder carry the StG 44; Panzergrenadiers pick Kar98 / StG 44 / MP40 at 50 / 35 / 15 %.
- Each type names its sheet (`src/pack/soldier_<type>.png`, loaded in packtex.js), a tint and a layout. `LAYOUTS` (same file) says where each body part is on that sheet, in sheet pixels (x from the left, y from the top): tunic front (by his right/left side, face edges, collar/belt/hem rows), tunic back (top > hem = drawn upside down), and strips for sleeves, hands, thighs and shins (`dir` 'h' or 'v', `along` start -> end, `around`). Swap a strip's start and end to turn it round.
- `uniformUV` in enemies/rig.js does the mapping (body measurements in `BODY` there); each layout's body geometry is built once and shared.
- Each type also sets `kit` (belt kit on / off), `hat` ('helmet' | 'cap') and `capTint`. Infantry and Panzergrenadier come with and without kit (`infantryNoKit`, `panzergrenadierNoKit`). `KIT_TINT` colours the kit.
- **Add a uniform:** copy the sheet into `src/pack/`, import it in packtex.js, add a `LAYOUTS` entry and a `SOLDIER_TYPES` entry, then check it with `__g.lineup([{ i: 0, type: '<key>' }], 'ref', 'tpose')` (square 900 x 900 view).

## AI rating (skill 1-10)
Every soldier has an AI rating: 1 is a green recruit, 3 the plain infantryman the enemy tunables describe, 10 the most dangerous.
- **Where it comes from:** the spawn's `skill` (`skill: 2` in levels/<id>/data.js, or "AI rating" on an enemy point in the level editor; 0 = the type's),
  else the type's `skill` in `SOLDIER_TYPES`, else `ENEMY_SKILL.default` (3). Type ratings: pilot 2; infantry 3; infantry officers 4;
  panzergrenadier, Luftwaffe officer, colonel and camo infantry 6; SS (helmet) 8; SS officer 9; Knight's Cross holder 10.
- **What it changes** (`ENEMY_SKILL` in core/config.js; `enemies/skill.js` blends the numbers between the listed ratings into `e.sk`):
  view cone and notice distance, time to his first shot, hit chance (capped per rating by `cap`: 0.7 up to rating 3, 0.9 at 10), how well he hits a running player,
  how hard suppression pins him, whether and how fast he notices a grenade near him (`nadeSee`, `nadeNotice`, `evade`; less before the fight starts), how many grenades
  he carries (`nades`: 1 at 3-4, 2 at 5-8, 3 at 9, 4 at 10, unless the spawn sets `grenades`), how often (`nadeEvery`), how soon and how close he throws,
  how often he fires (`rof`, x the gap between shots and bursts: 1.35 at 1, 1 at 3, 0.6 at 9, 0.52 at 10).
- **What it switches on** (`ENEMY_SKILL.from`): 3+ moves up from cover while he can see you, flanks, throws grenades;
  4+ leans out of high cover from alternate sides, reloads behind cover, kicks a grenade that lands near him away from his
  squad (`ENEMY_EVADE.kick*`); 6+ kicks it at you when he can, keeps firing at where he last saw you for a few
  seconds (the rounds cannot hit), charges you while you reload, and gives covering fire while a squadmate flanks you (`coverFire*`:
  fires more often, stays up longer in cover, keeps firing at where he last saw you for up to 9 s); 8+ flanks only by routes you cannot see, cooks his grenades.
- Check a soldier in the browser: `__g.enemies[i].skill`, `.sk`; try another rating with `e.sk = __g.ai.skillStats(10)`.

## Re-baking the rig (new body mesh or headgear only)
1. Extract into one scratch folder: `mohea_american_infantry/` (from `courtyard-assets/models/Enemy/mohea_american_infantry.rar`, WinRAR UnRAR), `ww2-german-helmet/` and `lowpoly-german-military-cap/` (the zips). Convert the helmet (Blender 5 has no Collada importer): extract `ww2-german-helmet/source/model.zip`, then `blender -b --factory-startup --python tools/dae_to_obj.py -- <its model/model.dae> <scratch>/helmet.obj`.
2. `blender -b --factory-startup -P tools/bake_rig.py -- src/models/soldier_rig.json <scratch> src/pack` (about 20 s). Writes the rig and the textures (`soldier_face_0..4`, `soldier_kit`, `soldier_helmet`, `soldier_cap` in src/pack, git-ignored).
3. Another body mesh: change the config block at the top of bake_rig.py (SRC, SCALE, PARTS, JOINTS for the source pose, FACE_UV / KIT_UV, BODY measurements for the uniform mapping, HELMET_FIT / CAP_FIT). Keep the bone names: every pose uses them. The bake raises the arms to the T-pose the game expects.

## Not done yet
- The ground is taken as flat at y 0 for feet, dead bodies and dropped guns (soldiers stand on the ground plane).
- The old per-stance models (`gs*.json`, `gsa*.json`, `ng_*.json`, `pg*.json`) are no longer imported.
