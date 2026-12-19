// Tunables: the world: aircraft (flyover, bomber, distant lanes), sky flashes, flak, bulbs, trees, fog culling, render scale, model mud, doors, sparks.
// Data only, no imports (core/config.js re-exports every file here; import from there).

// mud on an imported model (a layout model point with `mud: true`, the editor's Mud box; world/models.js, render/shaders.js): specks of
// mud colour over its lower side, thickest at the bottom and thinning out by height x its height; density = the share of specks at the
// very bottom (0..1), speck = their size in m (world space, so they stay the same size on any model)
// mud on an imported model whose layout point has mud: true (editor Mud box; drawn in render/shaders.js, like the flak18's painted mud):
// patches of dried mud (color) splashed up its lower side, made of fine grain (speck m) so the paint shows through at their edges, wet and
// darker (wet × color) at the very bottom, a dark grime smudge (grime) round each patch. height: share of the model's height the patches
// reach (ragged); density: how much of that band they cover (0..1); blob: patch size m.
// imported trees (collide=trunk, world/models.js): one pillar r m round at the model's middle (its trunk; scaled with the placement), the crown left open
export const MODEL_TRUNK = { r: 0.3 };
export const MODEL_MUD = { color: [0.5, 0.43, 0.33], wet: 0.5, height: 0.45, density: 0.85, speck: 0.012, blob: 0.3, grime: 0.35 };

// Junkers Ju87 flyover (effects/flyover.js): a small, near-black Stuka passes high overhead with its propeller sound.
export const FLYOVER = {
  firstPass: 10,       // s of play before the first pass starts
  minWait: 60,         // s from the start of one pass to the start of the next: a random time between minWait and maxWait
  maxWait: 180,
  altitude: 110,       // m above the ground
  speed: 45,           // m/s along the pass
  halfLength: 220,     // m either side of the point overhead: the pass (and its sound) starts and ends this far away
  extra: 200,          // m more on each end where the aircraft is drawn before the sound starts and after the pass ends, so it never pops in or out in view
  scale: 0.5,          // model scale: twice the old 0.25, so the planes read as lower and closer (the bomber inherits it)
  soundGain: 0.6,      // propeller clip level (doubled from 0.3)
  refDist: 10,         // propeller sound: linear falloff from refDist to maxDist, so it is loudest when overhead
  maxDist: 400,
};
// Bomber: the same Ju87 flies the same kind of pass, but its first pass is fixed at 20 s into play, with its own clip
// (effects/flyover.js). Everything else, including the colour and the random gap between later passes, is shared with FLYOVER.
// Bomber: the Junkers Ju52 (models/ju52.json, baked from junkers-ju-52.zip at its real 18.9 m length) flies the pass with
// its own clip; first pass fixed at 20 s into play, then every 2–3 min. Everything else is shared with FLYOVER.
export const BOMBER = { ...FLYOVER, firstPass: 20, minWait: 120, maxWait: 180, soundGain: 1.8 };   // louder than the plane's 0.6 (doubled from 0.9)
// a Spitfire crossing overhead alone now and then (effects/flyover.js), a pass like the Stuka's (FLYOVER, its clip), first firstPass s in
export const FIGHTER = { ...FLYOVER, firstPass: 45, minWait: 70, maxWait: 160 };
// the sky's aircraft models (effects/aircraft.js): tint: their near-black colour (every aircraft up there); spitfire: the imported prop
// (src/models/props) the Spitfire is built from: the fighter flanking the bombers (FLY_GROUP, RAID), flying alone (FIGHTER, FLY_SINGLES)
// and the one the meadow's flak gun shoots down (SHOOTDOWN)
export const SKY_CRAFT = { tint: [0.05, 0.05, 0.06], spitfire: 'spitfire' };
// the fighter a flak gun shoots down (effects/shootdown.js; the level logic's custom event, e.g. the courtyard's 'Fighter shot down'):
// a Spitfire (SKY_CRAFT, near-black, real size x scale) flies in at alt m over the gun's ground toward the gun, along the way its barrel
// points, at speed m/s, reaching the spot its barrel aims at lead s after it appears (alt m up along the barrel: FLAK_GUN.elev; lower
// is further out). The gun fires shots shells at it, shotGap s
// apart, each bursting shellT s later by the plane (a flak air burst, burstSize x the distant ones): the first miss [min, max] m off, the
// last on it. If the gun is still manned for that last shot the plane is hit: fire and smoke stream from a wing (wing: m out from its
// middle; a puff every puffEvery s, growing from puffSize[0] to [1] m over puffT s), it rolls roll rad/s and dives along a curve into the
// crash spot, slowing to diveSpeed m/s by the ground (a slow fall), its engine pitching up to pitch x (rising with the dive's share done
// to the power pitchCurve: higher keeps it low longer, shrill at the end) and growing to diveGain x as loud. There: a big blast (blast x a grenade's), the view shaken
// (quake: full within quakeNear m, nothing past quakeFar m; on top of the big blast's own), its wreck shown (the event's hidden point),
// burning fireT s (a flame puff every fireEvery s, smoke puffs too) then smoking smokeT s more (a puff every smokeEvery s, smokeTint),
// then thinly thinT s more (smaller, fainter puffs, thinEvery s apart: thinSize [from, to] m, thinAlpha). Not manned (the gunner
// killed or off fighting): no more shells, it flies on fly m and is gone. gain: its engine (the Stuka's clip) x FLYOVER.soundGain
export const SHOOTDOWN = { scale: 1, alt: 55, speed: 60, lead: 4, shots: 3, shotGap: 1.1, shellT: 0.35, burstSize: 1.6, miss: [9, 16],
  wing: 3.6, puffEvery: 0.035, puffSize: [1.2, 4], puffT: 1.5, roll: 1.4, diveSpeed: 25, pitch: 1.75, pitchCurve: 3, diveGain: 3,
  blast: 3, quake: 1, quakeNear: 25, quakeFar: 140, fireT: 10, fireEvery: 0.1, smokeT: 20, smokeEvery: 0.35, smokeTint: [0.32, 0.31, 0.3],
  thinT: 60, thinEvery: 1, thinSize: [1.5, 4.5], thinAlpha: 0.45,
  fly: 700, gain: 2.5, crashGain: 4 };   // crashGain: the plane crash clip (the logic's sound planeCrash) at the impact, heard from there
// things the player uses with F (player/interact.js): a model a layout places (model point) whose name is a key of `models` is one. Within
// radius m (and in front of him: facing = the least cosine between his view and the way to it) its prompt shows at the bottom of the screen.
// action save: the typewriter opens the save paper (save.js). SAVE: slots on the paper, kept in localStorage under key (the exe keeps it too).
// a layout door opened with F (world/doors.js): it swings about its hinge side, away from the player, to openDeg degrees in swingT s,
// with the door sound (audio/Interaction/door opening.mp3) at gain. ajar: how far an ajar door (layout door `ajar: true`) stands open,
// as a share of openDeg; it swings into the building and can't be shut or used
export const DOOR = { swingT: 0.7, openDeg: 88, gain: 0.8, ajar: 0.8,   // past 90 the panel would cut into the wall beside its hinge
  // F on an open door shuts it (world/doors.js closeDoor) with the close sound (closeGain), not while anybody is within clearR m of its middle
  closeGain: 0.8, clearR: 0.75,
  // F on a locked door: its prompt reads 'Locked' for lockedT s and the handle rattles (lockedGain), not again within lockedGap s
  lockedT: 1.5, lockedGain: 2, lockedGap: 0.9 };
// a thing that breaks with sparks (logic/items.js effect sparks: a radio): the sparks clip (gain), sparks flying out of it for t s,
// a burst every gap s (effects/sparks.js: n streaks, speed m/s, life s, size m)
// idle: a thing broken with sparks (its wreck) still sparks now and then: a few streaks (n) every gap s, while the player is within near m
export const SPARKS = { gain: 1.2, t: 2.4, gap: 0.09, n: 7, speed: [1.5, 4.5], life: [0.25, 0.6], size: 0.16, first: 26, idle: { gap: [1.5, 6], n: [1, 4], near: 40 } };
// Fog culling (world/cull.js): fogged scenery is fog-coloured from the fog's end (render/renderer.js FOG, 50 m), so beyond it a mesh is
// not drawn, unless its top stands skylineHeight m or more above its bottom and it is nearer than skylineFar: tall things (tree lines,
// buildings) still draw their dark shape against the sky. margin: metres past the fog end before a mesh goes.
// a hanging light bulb (layout `bulb` point, world/bulb.js): ceiling: m to the ceiling it hangs from (default; the point's Ceiling y),
// cord: m of flex down to the bulb, r: bulb radius m, col: its light (lights within ~16 m tint the scene, the nearest 5 count; world/update.js
// like the courtyard lamps), glow: size m of the glare round it
export const BULB = { ceiling: 3.0, cord: 0.7, r: 0.04, col: [1.45, 0.92, 0.4], glow: 1.8 };   // col and glow: the same as the courtyard lamp posts (levels/courtyard/yard1.js, world/geo.js addLampPost)
// the searchlight (a layout's `searchlight` model point, world/spotlight.js): built from two imported pieces baked in place (stand,
// head: tools/import_model.py whole=1), the head turned tilt degrees up about its middle so its lens (the head's front, +z) aims into the
// sky the way the point is turned. front: 1 lens on the head's +z side, -1 on its -z side. The beam: len m long from the lens, r0 m wide
// there and r1 m at its far end; col its colour, alpha its brightness at the lens (fading to 0 along it), edge how sharply its sides fade
// (higher: a softer, thinner-looking shaft), core: share of a brighter inner shaft, dust: how much drifting dust ripples along it.
// glow: size m of the glare on the lens (brightest looking into the beam); spill: a light at the lens tinting what stands near (as BULB).
// base: m (model space) from the model's lowest point (the end of its hanging cable) up to the bottom of its turntable: the light is lowered
// that much so the turntable stands on the ground or whatever it is put on. dark: 0..1 how much darker it is drawn than its pictures
// (a placement's own Darkness in the editor wins)
export const SPOTLIGHT = {
  model: 'searchlight', stand: 'searchlight_stand', head: 'searchlight_head', tilt: 45, front: 1, base: 0.48, dark: 0.4,
  len: 70, r0: 0.28, r1: 5, col: [0.86, 0.9, 1.0], alpha: 0.32, edge: 1.6, core: 0.45, dust: 0.25,
  glow: 2.2, spill: [0.9, 0.95, 1.05],
};
// a firing flak gun (a layout model point of one of guns, with Firing ticked: `fire` on the point; world/flakgun.js): built from its
// two pieces baked in place (tools/import_model.py whole=1): the mount, and the barrel with its cradle turned up elev degrees about
// pivot (model space, m, before the point's turn and scale: the barrel lies along +x). It fires while its pilot sits on it, in slow
// bursts of burst [min, max] shots, shotGap [min, max] s apart, gap [min, max] s between bursts (firstGap: before the first once
// manned): each shot a muzzle flash (flash: its size, t s shown) at muzzle (barrel space, from the pivot), the logic's pak sound (gain,
// heard from the gun: SOUND_FALL, and hear [a, b]: so out to a m, fading to silence at b m; a = from the meadow Flak 18 to the typewriter
// by the wire and the two Opel trucks, ~55 m), the barrel kicking back recoil m along itself and easing forward over back s.
// Its crew (enemies/flakcrew.js): a soldier of type crew with weapon (no grenades) on the seat (model space: his hip joints; yaw his facing,
// radians in model space, 0 = +z; PI / 2 = +x, the barrel's way), seated (SIT in enemies/poses.js). Alerted (he sees the player, hears a
// fight, is shot at), he hops off over hop s to the ground off (model space) beside the seat, and fights like any soldier; the gun falls silent.
export const FLAK_GUN = {
  guns: { flak18: { mount: 'flak18_mount', barrel: 'flak18_barrel', pivot: [-0.62, 1.86, 0], muzzle: [4.12, 0.04, 0],
    seat: [-0.62, 1.09, 0.86], yaw: Math.PI / 2, off: [-0.62, 0, 2.85] } },   // (off: outside the mount's collision pillars)
  elev: 20, burst: [3, 4], shotGap: [1.6, 2.4], gap: [7, 13], firstGap: [1, 4], flash: 9, flashT: 0.09, gain: 3, hear: [65, 85], recoil: 0.4, back: 0.9,
  // walls between the gun and the player (rays lines from the muzzle to his head, spread m apart sideways): all blocked, x gain and through
  // a low-pass at hz (world/flakgun.js); partly blocked, between that and full. over: m a blocked line is raised to test again (clear
  // so: the obstacle is low, sandbags, crates, and the sound carries over it). Trees, free walls: SOUND_THROUGH (core/config/audio.js)
  wall: { rays: 3, spread: 1.5, gain: 0.15, hz: 450, over: 2.5 },
  crew: 'pilot', weapon: 'luger', hop: 0.7,
};
// ground shapes in a layout (area fills, roads and tracks; world/layout/build.js): each lies step m above the one drawn before it, and
// is drawn pulled toward the camera by its place in that order (n: 0 for the first) times factor (scaled by its slope on screen) and
// units (depth buffer steps), up to max places, so one area laid on another never flickers through it, near or far
export const GROUND_LAYER = { step: 0.001, factor: 0.25, units: 2, max: 48 };
// a single tree (world/tree.js; the courtyard's two and layout `tree` points). Sizes are shares of its height unless noted.
// height: m to the crown top by default; trunkR: m at the foot (at the default height); trunkH: trunk length; crown: [bottom, top] of
// the foliage; halfW: half the crown's width; planes / inner: crossed foliage planes in the outer / inner ring (innerW: the inner
// ring's width against the outer); branches, branchLen, branchTilt (rad from upright); vary: +- share each tree differs by; bed: m
export const TREE = { height: 8, trunkR: 0.32, trunkH: 0.55, crown: [0.32, 1], halfW: 0.36, planes: 4, inner: 3, innerW: 0.7, branches: 4, branchLen: 0.24, branchTilt: 0.85, vary: 0.12, bed: 2.6 };
// forest edges (forest areas, tree lines, the courtyard's east approach; world/foliage.js treeLines): how many of the two tallest rows of
// trees behind the crowns they keep (2: back and back2, 1: back, 0: none; those rows stood up over the top as separate trees);
// upperCrowns: the second, taller row of crowns (crowns2), silhouettes: the near-black trees over the back wall (wallTop). Both off,
// the edge ends in the first row's rounded treetops instead of a flat-topped band; wall: m, the opaque dark wall behind (unstyled
// edges, solid black behind the trees; x 0.7 in the thin stretches, where the treetops are lower too); crownRepeat: times the
// treetop picture repeats up the first crown row (2 left a strip of sky between the copies once the rows over it were gone)
export const TREE_EDGE = { backRows: 0, upperCrowns: false, silhouettes: false, wall: 7.5, crownRepeat: 1 };
// Fog culling (world/cull.js): margin m past the fog's end; meshes at least skylineHeight m tall stay drawn out to skylineFar m (dark shapes
// on the skyline). Cheaper still, with a look of their own: grassFar m: low see-through cards (double-sided and under grassHeight m tall:
// meadow tufts, crops; not imported models) drawn only this near, measured from the edge of their 32 m tile; indoorFar m: imported
// models inside a building (furniture) drawn only while the camera is within this of the building's footprint (none would see them
// through the walls further off; doors and windows show them from close by)
export const CULL = { margin: 3, skylineHeight: 4, skylineFar: 160, grassFar: 30, grassHeight: 1.5, indoorFar: 18 };
// GPU warm-up at load (render/renderer.js warmGPU): every texture, mesh and shader program is sent to the GPU behind the title screen, so no
// place stalls the frame it is first seen in (60-650 ms in the courtyard without it). Done in slices of at most budgetMs a tick (the
// menu keeps running), meshes drawn chunk at a time
export const WARM_GPU = { budgetMs: 8, chunk: 30 };
// Render scale (the main and pause menus' Resolution button: ui/menu.js; saved in the browser): the 3D view's height in pixels per 240-line PS1 pixel row.
// 0 = the window's full resolution (at most 1200 rows); 3 = 720 lines; 2 = 480; 1 = 240 (the chunkiest and cheapest to draw).
export const RENDER_SCALES = [0, 3, 2, 1];
export const RENDER_SCALE_DEFAULT = 0;

// The overhead FLYOVER / BOMBER passes above are unchanged (effects/flyover.js). These are the extra aircraft far off round the map (effects/formation.js):
// silent, slow, and they share the overhead aircraft's models.
export const DISTANT = { altitude: 120, speed: 30, scale: 0.45 };   // altitude m, speed m/s, model scale
// Lanes are straight lines a -> b in metres from the level's flyCenter (levels/<id>/data.js), one on each side of the map, an inner ring and an
// outer ring. Segments stay short of each other's corners, so no two lanes cross and nothing flies over the player.
// Escorted groups (a bomber with a Spitfire either side, FLY_GROUP) fly the inner GROUP_LANES round the map, one side after the other; FLY_GROUP.count
// groups, spread evenly round the ring, so they are always on different sides. Single aircraft (FLY_SINGLES) fly the OUTER_LANES, each taking the
// next free one in turn, in a random direction, every minWait..maxWait s. No lane is used by two flights at once.
export const GROUP_LANES = [
  { a: [-330, 400], b: [330, 400] },     // south
  { a: [400, 330], b: [400, -330] },     // east
  { a: [330, -400], b: [-330, -400] },   // north
  { a: [-400, -330], b: [-400, 330] },   // west
];
export const OUTER_LANES = [
  { a: [-300, -540], b: [300, -540] },   // north
  { a: [540, -300], b: [540, 300] },     // east
  { a: [300, 540], b: [-300, 540] },     // south
  { a: [-540, 300], b: [-540, -300] },   // west
];
export const FLY_SINGLES = [
  { kind: 'stuka',  firstPass: 8,  minWait: 25, maxWait: 50 },
  { kind: 'bomber', firstPass: 16, minWait: 40, maxWait: 70 },
  { kind: 'stuka',  firstPass: 24, minWait: 30, maxWait: 55 },
  { kind: 'spitfire', firstPass: 34, minWait: 35, maxWait: 65 },
];
export const FLY_GROUP = { sideOff: 16, back: 12, count: 2 };   // m: the two Spitfires fly this far to either side of the bomber and this far behind it; count = escorted groups
export const FLY_SPOT = { radius: 150, wait: 5 };     // m / s: no aircraft starts within `radius` of where one left the sky less than `wait` s ago
// an air raid (effects/raid.js): while the level logic's flag `flag` is set (a rule's `set airRaid`, e.g. when the player enters a zone;
// `clear airRaid` ends it), the overhead passes (FLYOVER, BOMBER) stop and waves of aircraft cross the player's spot instead: the first
// first s after it starts, then every gap [min, max] s. A wave: bombers [min, max] Ju 52s in a V (the leader, the others back m behind and
// side m out to either side; two: the second on a random side), and escort share of the waves a Spitfire beyond each outer bomber
// (fighterSide m further out, fighterBack m behind it). altitude m; speed, length and sound reach as the overhead passes (BOMBER, FLYOVER).
// Every aircraft has its own engine sound (the bomber's / the plane's clip at gain x its pass's level), so a wave is louder than one pass.
// Far off: extraGroups more escorted groups join the distant ones (FLY_GROUP) and the single aircraft come singleWait x as long apart.
// low share of the waves pass low: at lowAltitude m, their engines lowGain x louder still, and while a bomber of it is within lowShakeR m
// (along the ground) of the player the view shakes a little (S.quake up to lowShake at the closest; BIG_BLAST.quake: 1 is a big blast's)
export const RAID = { flag: 'airRaid', first: 3, gap: [20, 34], bombers: [2, 3], back: 26, side: 30, escort: 0.5, fighterSide: 24, fighterBack: 14,
  altitude: 115, gain: 0.8, extraGroups: 2, singleWait: 0.5, low: 0.3, lowAltitude: 50, lowGain: 1.5, lowShake: 0.55, lowShakeR: 70 };

// the flash in the sky (world/update.js): a lightning-like flash with a distant explosion sound each time
export const SKY_FLASH = { minWait: 4, maxWait: 10, explosionGain: 0.7 };

// distant flak (effects/flak.js, sites in levels/<id>/data.js flak): the guns near the searchlights fire shells that burst below the beams.
// Sound: flak clip every aEvery s, a second variant (the same clip, lower and slower) every bEvery s, heard from a gun site, far away and muffled.
export const FLAK = {
  aEvery: 10, bEvery: 20, soundGain: 0.4, bPlayRate: 0.82, muffleHz: 1400,
  visualMin: 3, visualMax: 7,    // s between one site's bursts of explosions (each site fires on its own)
  groupMin: 3, groupMax: 6,      // small explosions per burst
  gap: 0.16,                     // s between one explosion of a burst and the next
  spread: 5,                     // m: how far the explosions of one burst are scattered round its centre
  burstMinY: 12, burstMaxY: 19,  // m: height of a burst's centre, below the searchlight beam tips (about 20 m up)
  size: 1.75,                    // m: width of an explosion's picture (the fire fills about 40% of it); the sheet is 48 px per frame, chunky on purpose
  smallChance: 0.4, smallScale: 0.5,   // this share of bursts are even smaller, at this fraction of the size (and of the scatter)
  flashT: 1.0,                   // s an explosion plays (the 63-frame Aerial Fire Burst sheet is spread over this)
};
