// Courtyard level: everything that belongs to this map and not to the game's systems. Data only, no imports.
// A new level copies this file's shape (see levels/README.md); the systems read it through LEVEL (levels/index.js).
const E = Math.PI / 2;

export const id = 'courtyard';
export const name = 'Night Raid';
// typed on the top right of the screen 2 s after the mission starts (ui/typewriter.js, TYPEWRITER in core/config.js); \n = a new line. Omit for none.
export const location = 'Poznań–Krzesiny\nOccupied Poland\nMay 29, 1944';
// the briefing shown before the mission (ui/briefing.js BRIEFINGS: picture and narration); omit to start straight in
export const briefing = 'nightRaid';

// mission objectives (objectives.js): on the left of the screen at the start and whenever they change, and on the left of the pause menu
// (no sound). `after` = hidden until that one is done; `enter: {x0, x1, z0, z1}` = done when the player steps into the area; `kills: 'all'` =
// done when every soldier is down; neither = done only from game code (completeObjective(id)). The mission's objectives are now the
// layout's level logic (docs/logic.md: the level editor's Logic tab), so none here.
export const objectives = [];

// what the player carries at the start (weapons/guns.js applyLoadout): { weapon id: magazines } (first loaded, the rest spare; the first
// listed in hand). Only the Luger, one loaded magazine and one spare; other weapons are picked up from fallen soldiers (player/pickup.js).
export const loadout = { luger: 2 };

// player start: at the east end of the forest track, by the barbed wire where it meets the main road (east.js), facing west down the track.
// The way in: west along the track, past the farmhouse, across the field and through the stable passage into the manor yard.
export const spawn = { x: 147.5, z: -49, yaw: E };

// title screen: the camera circles `center` at `radius`, looking at `look`
export const titleCam = { center: [0, -3], radius: 15, height: 3.4, look: [0, 2.2, -3] };

// fixed lighting (render/renderer.js worldL / gunL uniforms)
export const light = {
  ambient: [0.2, 0.235, 0.36],
  sunDir: [-0.266, 0.469, -0.842],
  sunCol: [0.5, 0.56, 0.8],
  gunSunDir: [-0.5, 0.8, 0.35],
};

// searchlights (effects/searchlight.js): the beams sweep around `aim`; null = none on this level
export const searchlights = { aim: [-30, 45, 0] };

// distant flak guns (effects/flak.js): ground sites [x, z] beyond the walls, on the searchlight side; null = none
export const flak = { sites: [[-62, 46], [-30, 54], [4, 48], [-90, 28, false]] };   // third value false = no small searchlight at that gun

// distant aircraft lanes are measured from this point [x, z] (GROUP_LANES / OUTER_LANES in core/config.js): the middle of the whole map, east approach included
export const flyCenter = [55, -40];

// hand-built gates the level logic opens and closes by name (docs/logic.md: open westGate / close westGate / opened westGate):
// westGate = the big gate in the enemy yard's west wall (yard2.js); open = how it stands at the start (true: its leaves swung into the yard)
export const gates = [{ name: 'westGate', open: false }];   // shut until the documents are taken (logic rule convoy opens it)

// how far a body may go (player/collide.js clamps every move to this); the tree lines and blocked cells close the edges inside it
export const bounds = { x0: -61.5, x1: 176, z0: -114, z1: 19.6 };

// the way in from the east (world/update.js): the background sound's level now comes from the layout's sound focus area courtyardSound
// (full in the yards, falling off over 128 m to 25% all round: SOUND_FOCUS); fadeX0 / fadeX1 / quiet below only count for a level without one.
// The overhead flyovers (effects/flyover.js) wait until the player first steps into `courtyard`; their first pass then follows as configured.
// null = no quiet approach: full background sound and flyovers from the start.
export const approach = { quiet: 0.25, fadeX0: 148, fadeX1: 20, courtyard: { x1: 20 } };

// footstep sounds (world/surface.js: the player's and the soldiers' steps): the first entry that matches the player's spot wins. An entry is an area
// {x0, x1, z0, z1} (missing sides open) and/or minY (feet at least this high: upper floors, stairs); sound 'dirt' | 'wood' | 'concrete'.
export const footsteps = [
  { minY: 0.1, sound: 'wood' },                                            // the farmhouse stairs and upper floor
  { x0: 51.5, x1: 64.5, z0: -35.5, z1: -26.5, sound: 'concrete' },         // the farmhouse's stone ground floor
  { x1: 26, sound: 'concrete' },                                           // the stable passage and the courtyards
  { sound: 'dirt' },                                                       // the east approach: tracks, field, forest
];

// building footprints in metres (x0..x1, z0..z1): the distant air siren fades out while the player is inside one and outside sounds
// come in muffled. doors: [{x, z, y}] its always-open doorways out (the opening's middle, y its sill, default 0): near one the outside
// is heard as it is (INDOOR_MUFFLE.door). Layout buildings find their own doorways.
export const indoors = [
  { x0: -20, x1: 20, z0: -26, z1: -20 },   // manor
  { x0: 20, x1: 26, z0: -20, z1: 12, doors: [{ x: 20, z: -13 }, { x: 26, z: -13 }] },   // stable (and the passage through it, open both ends)
  { x0: 51.5, x1: 64.5, z0: -35.5, z1: -26.5, doors: [{ x: 54.45, z: -26.5 }] },   // farmhouse on the east track (its front door stands open)
  { x0: -63.5, x1: -30.5, z0: -20, z1: -9.5 },  // barracks in the enemy yard (the layout house s79 behind the yard2.js facade)
];

// area names printed on the top-down planning map (debug/topdown.js, __g.topdown in ?test). [] = none.
export const mapLabels = [
  { x: 0, z: -23, text: 'MANOR' }, { x: 23, z: -4, text: 'STABLE' }, { x: -47, z: -13, text: 'BARRACKS' },
  { x: -26.5, z: 10.5, text: 'ARCHWAY' }, { x: 0, z: 0, text: 'MANOR YARD' }, { x: -47, z: 8, text: 'ENEMY YARD' },
  { x: 58, z: -31, text: 'FARMHOUSE' }, { x: 40, z: -2, text: 'FIELD' }, { x: 57, z: -15, text: 'POND' }, { x: 152, z: -60, text: 'MAIN ROAD' }, { x: 147.5, z: -49, text: 'START' },
];

// German radio set on top of the crate stack in the enemy yard; the chatter loop plays from here. null = no radio.
// y is the top of the crate stack (crate at y 1.4, size 1.0).
export const RADIO = { x: -47.5, y: 1.2, z: 2 };

// enemy navigation (enemies/ai.js). zones: areas as {x0, x1, z0, z1} (missing sides are open); the first zone that
// contains a point owns it, so list the open-ended ones before a catch-all. links: how to get from one zone to the
// next: `via` is one or two points; the soldier heads for via[0] until within 1.2 m of it, then for via[1].
// A soldier in the player's zone (or with no path) goes straight for the player.
export const nav = {
  zones: [
    { name: 'manor yard', x0: -21 },
    { name: 'enemy yard', x1: -32 },
    { name: 'archway' },
  ],
  links: [
    { from: 0, to: 2, via: [{ x: -20.4, z: 10.5 }, { x: -32.6, z: 10.5 }] },
    { from: 2, to: 0, via: [{ x: -20.4, z: 10.5 }] },
    { from: 2, to: 1, via: [{ x: -32.6, z: 10.5 }] },
    { from: 1, to: 2, via: [{ x: -32.6, z: 10.5 }, { x: -20.4, z: 10.5 }] },
  ],
};

// a way in the player should be able to sneak through at first: unalerted patrollers never sweep their view cone across this
// point when they turn at a waypoint (they turn the long way round instead; enemies/ai.js). null = none. Here: the passage exit.
export const sneakPoint = { x: -32, z: 10.5 };

// enemy placement. yaw is radians (PI/2 = facing east); patrol = list of [x, z] points or null; type = SOLDIER_TYPES key (enemies/uniforms.js)
// weapon: 'mp40' for a submachine gun, 'luger' for the pistol; omitted = the type's first weapon (SOLDIER_TYPES), else the Kar98k. grenades: n Stielhandgranaten he throws (ENEMY_GRENADE in core/config.js); omitted = his AI rating's (ENEMY_SKILL nades: none below 3, 1 at 3-4, 2 at 5-8, 3 at 9, 4 at 10).
// skill: AI rating 1-10 (ENEMY_SKILL in core/config.js); omitted = his type's (infantry 3, infantryOfficer 4). Below 3 he throws no grenades.
// The second courtyard (enemy yard) is empty for now: the user places its soldiers in the layout (editor / layout tool).
// Sneak-in rule when placing them: at the start nobody may face the passage exit (x -32, z 9..12), keep yaws and patrol legs 55+ degrees off it.
export const enemies = [];
