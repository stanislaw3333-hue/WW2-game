// Courtyard level: everything that belongs to this map and not to the game's systems. Data only, no imports.
// A new level copies this file's shape (see levels/README.md); the systems read it through LEVEL (levels/index.js).
const E = Math.PI / 2;

export const id = 'courtyard';
export const name = 'Courtyard 1944';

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
export const flak = { sites: [[-62, 46], [-30, 54], [4, 48], [-90, 28]] };

// distant aircraft lanes are measured from this point [x, z] (GROUP_LANES / OUTER_LANES in core/config.js): the middle of the whole map, east approach included
export const flyCenter = [55, -40];

// how far a body may go (player/collide.js clamps every move to this); the tree lines and blocked cells close the edges inside it
export const bounds = { x0: -61.5, x1: 176, z0: -114, z1: 19.6 };

// the way in from the east (world/update.js): background sound (wind, drone, siren, distant flak and explosions, aircraft) is turned
// down to `quiet` at the start and rises steadily all the way in, from x = fadeX0 (the start) to fadeX1 (full from there west, the manor grounds); walking back lowers it again.
// The overhead flyovers (effects/flyover.js) wait until the player first steps into `courtyard`; their first pass then follows as configured.
// null = no quiet approach: full background sound and flyovers from the start.
export const approach = { quiet: 0.25, fadeX0: 148, fadeX1: 20, courtyard: { x1: 20 } };

// footstep sounds (player/update.js stepSurface): the first entry that matches the player's spot wins. An entry is an area
// {x0, x1, z0, z1} (missing sides open) and/or minY (feet at least this high: upper floors, stairs); sound 'dirt' | 'wood' | 'concrete'.
export const footsteps = [
  { minY: 0.1, sound: 'wood' },                                            // the farmhouse stairs and upper floor
  { x0: 51.5, x1: 64.5, z0: -35.5, z1: -26.5, sound: 'concrete' },         // the farmhouse's stone ground floor
  { x1: 26, sound: 'concrete' },                                           // the stable passage and the courtyards
  { sound: 'dirt' },                                                       // the east approach: tracks, field, forest
];

// building footprints in metres (x0..x1, z0..z1): the distant air siren fades out while the player is inside one
export const indoors = [
  { x0: -20, x1: 20, z0: -26, z1: -20 },   // manor
  { x0: 20, x1: 26, z0: -20, z1: 12 },     // stable (and the passage through it)
  { x0: 51.5, x1: 64.5, z0: -35.5, z1: -26.5 },   // farmhouse on the east track
  { x0: -63, x1: -31, z0: -16, z1: -10 },  // barracks in the enemy yard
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
export const enemies = [
  // two stand east of the radio (RADIO), facing it with their backs to the passage; two stand facing each other in conversation near the south wall; two patrol
  { x: -45.4, z: 1.0,  yaw: -E, patrol: null, officer: false, type: 'infantry', grenades: 1 },
  { x: -45.4, z: 3.2,  yaw: -E, patrol: null, officer: false, type: 'infantry' },
  { x: -52.0, z: 13.5, yaw: 0.2, patrol: null, officer: false, type: 'infantry', grenades: 1, skill: 2 },   // the pair face each other along a line turned 0.2 rad off z, so the -z one looks away from the passage
  { x: -51.6, z: 15.46, yaw: Math.PI + 0.2, patrol: null, officer: false, type: 'infantry', grenades: 1, skill: 2 },
  // the two walkers take different, crossing routes so they never walk in step or in parallel.
  // Sneak-in rule: at the start nobody may face the passage exit (x -32, z 9..12). Static soldiers' views sway +-0.5 rad round yaw
  // and the view cone is ENEMY_FIRE.coneDeg wide, so keep every yaw (incl. that sway) and every patrol leg 55+ degrees off the exit, unless a wall or crate hides it.
  // A walker stands at his spawn yaw for up to 2 s before he sets off, so spawn him facing along his first leg.
  { x: -42.5, z: -0.5, yaw: Math.atan2(6.5, -3.5), patrol: [[-42.5, -0.5], [-36, -4]], officer: false, type: 'infantry', grenades: 1 },
  { x: -46.4, z: -2.4, yaw: Math.atan2(-5.6, -3.6), patrol: [[-46.4, -2.4], [-52, -6], [-42, -9]], officer: true, weapon: 'mp40', type: 'infantryOfficer' },
];
