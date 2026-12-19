// What a level layout can hold: the kinds of area, line and point the level editor (tools/editor/) offers and world/layout/build.js
// builds. Data only, no imports (the editor loads this file straight from src/). To add a kind: add it here (editor colour and
// defaults), then add its builder in world/layout/build.js (AREA_MAT / LINE / POINT tables there).
//   color: editor fill/stroke. width: line width in metres (editable per line). mat: the game material (render/materials.js M key).

export const AREAS = {
  grass:      { label: 'Grass', color: '#4f7a3a', mat: 'grass' },
  grassDark:  { label: 'Dark grass', color: '#38592b', mat: 'grassDark' },
  dirt:       { label: 'Dirt / mud', color: '#7a5a3a', mat: 'dirt' },
  bank:       { label: 'Bare earth', color: '#8a6a45', mat: 'bankDirt' },
  field:      { label: 'Crop field', color: '#b8a24a', mat: 'dirt', note: 'dirt with rows of wheat' },
  cobbles:    { label: 'Cobbles', color: '#8d8d86', mat: 'cobble' },
  flagstones: { label: 'Flagstones', color: '#a39a86', mat: 'ground' },
  paving:     { label: 'Dark paving', color: '#4c4c50', mat: 'roadDark' },
  floor:      { label: 'Custom floor (your texture)', color: '#b0a890', mat: 'concreteFloor', custom: true, note: 'a flat floor with any texture: pick it with 🖼 (texture library pictures and slots); Tile m = metres per repeat of the picture' },
  hill:       { label: 'Hill (raised, blocks)', color: '#7a6a48', mat: 'bankDirt', note: 'raised land: rises over its edge to Height m (default HILL.height, 2/3 of the Night Raid start banks) and stays up inside; cannot be entered' },
  forest:     { label: 'Forest (blocks)', color: '#0e2210', mat: 'forestFloor', note: 'tree line round the edge; cannot be entered. Style: its trees and colour (FOREST_STYLES)' },
  // walkable planted areas (world/layout/build.js plantArea): tufts = grass cards (pictures with a see-through background only, or they show as boxes) [picture IDs, one every m, share of spots, height range m];
  // models = imported models stood about, one every m (spacing), at random; woods take their trees from their Style (default WOODS_STYLE)
  meadow:     { label: 'Meadow (tall grass)', color: '#7a9a40', mat: 'grass', note: 'grass with tufts of tall grass; walkable',
    tufts: { pics: ['tex1_128x128_05fa8369321dafb3_52490b8ff88a6d1a_8', 'tex1_128x128_a3732f8a396dce13_05a868fecaa1a3df_9'], every: 1.1, share: 0.75, h: [0.55, 1.05] } },
  scrub:      { label: 'Scrub (bushes)', color: '#56763a', mat: 'grassDark', note: 'bushes, young firs and grass tufts; walkable (the bushes block)',
    tufts: { pics: ['tex1_128x128_05fa8369321dafb3_52490b8ff88a6d1a_8', 'tex1_128x128_a3732f8a396dce13_05a868fecaa1a3df_9'], every: 1.6, share: 0.5, h: [0.4, 0.8] },
    models: ['bush_round', 'shrub_low', 'fir_small_1', 'fir_small_2', 'fir_small_3', 'fir_seedling', 'grass_tall_clump'], every: 4.5 },
  woods:      { label: 'Woods (open, walkable)', color: '#24401c', mat: 'grassDark', note: 'trees standing apart (one every Spacing m) that you can walk between; Style picks the trees',
    tufts: { pics: ['tex1_128x128_a3732f8a396dce13_05a868fecaa1a3df_9'], every: 2.2, share: 0.35, h: [0.35, 0.7] }, every: 8 },
  water:      { label: 'Water (blocks)', color: '#2f5f8a', mat: 'water', note: 'reeds round the bank; cannot be entered' },
  // logic: not built, only read by the level logic (src/logic/, docs/logic.md)
  zone:       { label: 'Zone (logic, invisible)', color: '#ffd040', logic: true, note: 'an invisible area for the level logic: give it a Name; `entered <name>` is true while the player is inside (docs/logic.md)' },
  soundFocus: { label: 'Sound focus (invisible)', color: '#40c8ff', logic: true, note: 'where the background sounds are loudest: full inside, quieter the further outside it (Fade m, Far level); a dB level for each sound (SOUND_FOCUS)' },
};
// a sound focus (area kind soundFocus; world/update.js, audio/core.js bgOut): every background sound is at full level inside it and falls
// off in a straight line over fade m outside its edge to quiet (a share of full) beyond; db: each sound's own level there, in dB (0 = as
// it is, -6 = half, +6 = twice), `db` on the area. Several: each sound takes its loudest. A level with none: as its data.js approach says
export const SOUND_FOCUS = { fade: 128, quiet: 0.25,
  sounds: { wind: 'Wind', siren: 'Air siren', battle: 'Battle (D-Day loop)', flak: 'Distant flak', blasts: 'Distant explosions', aircraft: 'Aircraft' } };

export const LINES = {
  road:      { label: 'Cobbled road', color: '#9a9a92', width: 6, mat: 'cobble', ground: true },
  roadDark:  { label: 'Paved road', color: '#55555a', width: 7, mat: 'roadDark', ground: true },
  track:     { label: 'Dirt track', color: '#8a6a40', width: 4, mat: 'trackDirt', ground: true },
  path:      { label: 'Footpath', color: '#a07a50', width: 1.6, mat: 'dirt', ground: true },
  fence:     { label: 'Fence', color: '#c9a36a', width: 0.2 },
  wall:      { label: 'Stone wall', color: '#c8c3b5', width: 0.5, height: 1.6 },
  customWall: { label: 'Custom wall (your texture)', color: '#d8c8a8', width: 0.3, height: 3, mat: 'plaster', custom: true, note: 'a solid wall of any height and thickness with any texture: pick it with 🖼; Tile m = metres per repeat of the picture' },
  plantWall: { label: 'Plant wall (your texture)', color: '#4f7a35', width: 1.6, height: 2.4, mat: 'hedge', custom: true, note: 'a rounded, lumpy wall of bushes or trees (bulging sides, round top, round ends) with any texture: pick a bush or leaves picture with 🖼; Tile m = metres per repeat of the picture; blocks' },
  hedge:     { label: 'Hedge', color: '#2e6b2a', width: 1.0, height: 2.2 },
  shrubwall: { label: 'Shrub wall', color: '#5f8f3a', width: 1.2, height: 2.4, pic: 'tex1_128x128_c3559a20aaa68c91_20ac434ec5bc959b_8', note: 'a thick wall of shrubs (a MOH hedge picture, ragged top); blocks' },
  treeline:  { label: 'Tree line (one side)', color: '#173a14', width: 0.4, note: 'forest on the left of the drawing direction; tick Flip for the right' },
  sandbags:  { label: 'Sandbags', color: '#c2b080', width: 0.6 },
  wire:      { label: 'Barbed wire', color: '#7a7a7a', width: 1.0 },
  patrol:    { label: 'Patrol route', color: '#ff5050', width: 0.15, note: 'starts within 2 m of an enemy: that soldier walks it' },
  route:     { label: 'Logic route', color: '#ff9040', width: 0.15, note: 'named (set name=...): soldiers with route=<name> (or spawn ... route=<name>) go along it once, from its first point (docs/logic.md)' },
  inner:     { label: 'Inner wall (in a building)', color: '#efe6d2', width: 0.15, note: 'a room wall one storey high (Storey, or Every storey); doors on it make doorways. Draw it inside a building, ends on its walls' },
};

export const POINTS = {
  spawn:     { label: 'Player start', color: '#40d0ff', size: 0.6 },
  enemy:     { label: 'Enemy soldier', color: '#ff3030', size: 0.5 },
  // prop: a built-in prop (world/props.js, vehicles.js): the editor lists these with the imported models, in category cat, not with the point kinds
  crate:     { label: 'Crate (1)', color: '#b08850', size: 1.0, prop: true, cat: 'army' },
  crate2:    { label: 'Crate (2)', color: '#a08050', size: 1.0, prop: true, cat: 'army', note: 'the second square crate face' },
  crate3:    { label: 'Crate (3)', color: '#8a8a80', size: 1.0, prop: true, cat: 'army', note: 'grey, cross-braced' },
  crate4:    { label: 'Crate (4)', color: '#9a7848', size: 1.0, prop: true, cat: 'army', note: 'eagle stamp' },
  crateLong: { label: 'Crate (long)', color: '#a07840', size: [2.0, 1.0], prop: true, cat: 'army' },
  crateAmmo: { label: 'Crate (ammo)', color: '#6b7040', size: [1.0, 0.6], prop: true, cat: 'army' },
  truck:     { label: 'Truck (Polish)', color: '#556b2f', size: [6.2, 2.0], prop: true, cat: 'vehicles' },
  truckCanopy: { label: 'Truck (canopy)', color: '#4a5a2a', size: [7.0, 2.0], prop: true, cat: 'vehicles' },
  car:       { label: 'Wrecked car', color: '#5a5040', size: [4.2, 1.7], prop: true, cat: 'vehicles' },
  tractor:   { label: 'Tractor', color: '#7a6040', size: [3.0, 1.6], prop: true, cat: 'vehicles' },
  bike:      { label: 'Bicycle', color: '#605848', size: [1.8, 0.5], prop: true, cat: 'vehicles' },
  lamp:      { label: 'Lamp post', color: '#ffd060', size: 0.4, prop: true, cat: 'street' },
  bulb:      { label: 'Hanging light bulb', color: '#fff1a0', size: 0.3, note: 'a bulb on a flex from the ceiling, with a light like the lamp posts (BULB in core/config.js): Ceiling y is the height it hangs from (set it to the room ceiling, e.g. 3 on the ground floor), Cord m its flex; Off for an unlit one' },
  tree:      { label: 'Tree', color: '#3f7a32', size: 2.0, note: 'a broadleaf tree (world/tree.js, TREE in core/config.js): Height m to its crown top, Dirt bed for a square of earth round it; Turn spins its crown' },
  crater:    { label: 'Shell crater', color: '#3a2a20', size: 3.0 },
  model:     { label: 'Models & props', color: '#c080ff', size: 1.0, note: 'built-in props and any model brought in with tools/import_model.mjs (docs/models.md); pick one below' },
  door:      { label: 'Door (on a building wall)', color: '#ffe0a0', size: [1.2, 0.3], note: 'snaps onto the nearest building wall; open = a doorway, closed = a shut door (barn: true = a barn door, planks with cross boards like the courtyard gates); storey 0 = ground floor' },
  window:    { label: 'Window (on a building wall)', color: '#a0d0ff', size: [0.9, 0.3], note: 'snaps onto the nearest outer building wall; shut = a window pane (its picture: winDark, or winLit when Lit), Open = an open hole; storey 0 = ground floor' },
  map:       { label: 'Map (a picture lying flat)', color: '#d8c89a', size: [0.6, 0.45], note: 'a sheet lying flat, its picture up (MAP in this file): dropped on a table, crate or other model it lies on top, like the documents. Set Width, Depth and its Texture (any picture: your map); the picture reads from the side it is turned toward' },
  poster:    { label: 'Poster / sign (a picture)', color: '#e0c040', size: [0.8, 0.15], note: 'a flat picture facing the way it is turned: Height y is its bottom edge; set Width, Height and its Texture (any picture material or texture library slot). Both sides for a free-standing sign' },
  signpost:  { label: 'Wooden sign (on a post)', color: '#b0884c', size: [0.9, 0.2], note: 'a wooden board on a post stuck in the ground (SIGN in this file), its front facing the way it is turned: set Width, Height and its Texture (any picture: a sign, a poster); Wood is the board and post (default a MOH plank picture); Posts 1 or 2; Both sides puts the picture on the back too' },
  stairs:    { label: 'Stairs (in a building)', color: '#d0a070', size: [1.1, 4.5], note: 'place at the foot of the flight, turned to face up the stairs; climbs one storey from its storey; Texture: the steps (default planks)' },
  note:      { label: 'Note (editor only)', color: '#ffffff', size: 0.4 },
  marker:    { label: 'Marker (logic, invisible)', color: '#ffd040', size: 0.4, note: 'an invisible spot for the level logic (e.g. where soldiers are sent): give it a Name (docs/logic.md)' },
};

// buildings (world/building.js): a footprint polygon (the walls' centre line) and these settings; each kind is a preset, every
// setting can be changed per building in the editor. wall/roofMat/floor: keys of WALL_MATS / ROOF_MATS / FLOORS below.
// BUILDING_PICTURES (optional, per building; no preset sets them): a material name or texture ID for the inside walls (innerMat), the
// ceilings (ceilMat), and the default picture of its shut doors (doorMat) and shut windows (winMat); a door or window's own `mat` wins.
//   storeys, storeyH (m), thick: wall thickness (m), roof: 'gable' | 'hip' | 'flat' | 'none' (gable and hip need a four-corner footprint;
//   other shapes get a flat roof), ruin: 0 (whole) .. 1 (stumps of wall; the roof goes from 0.35), windows: metres between windows
//   (0 = none), lit: share of windows lit (0..1), basements: storeys below ground (the ground is cut away over the building),
//   slits: the windows are narrow open gun slits (bunkers)
const H0 = { basements: 0, slits: false };
export const BUILDINGS = {
  house:     { label: 'House (plaster)', color: '#c9b99a', wall: 'plaster', roof: 'gable', roofMat: 'tiles', floor: 'boards', storeys: 2, storeyH: 3, thick: 0.4, ruin: 0, windows: 3, lit: 0.2, ...H0 },
  brick:     { label: 'Brick house', color: '#a0553e', wall: 'brick', roof: 'hip', roofMat: 'tiles', floor: 'boards', storeys: 2, storeyH: 3, thick: 0.4, ruin: 0, windows: 2.8, lit: 0.2, ...H0 },
  townhouse: { label: 'Town house (facade)', color: '#b39a7c', wall: 'facade', roof: 'gable', roofMat: 'tiles', floor: 'boards', storeys: 3, storeyH: 3.2, thick: 0.45, ruin: 0, windows: 2.6, lit: 0.25, ...H0 },
  farm:      { label: 'Stone farmhouse', color: '#8f8a7c', wall: 'stone', roof: 'gable', roofMat: 'boards', floor: 'stone', storeys: 2, storeyH: 2.9, thick: 0.6, ruin: 0, windows: 3.5, lit: 0.1, ...H0 },
  barn:      { label: 'Barn (timber)', color: '#7a5a3a', wall: 'planks', roof: 'gable', roofMat: 'boards', floor: 'stone', storeys: 1, storeyH: 4.5, thick: 0.25, ruin: 0, windows: 0, lit: 0, ...H0 },
  bunker:    { label: 'Concrete bunker (+ basement)', color: '#6e6e68', wall: 'concrete', roof: 'flat', roofMat: 'concrete', floor: 'concrete', storeys: 1, storeyH: 2.7, thick: 1.0, ruin: 0, windows: 2.4, lit: 0, basements: 1, slits: true },
  blockhouse: { label: 'Blockhouse (no basement)', color: '#5c5c58', wall: 'stoneDark', roof: 'flat', roofMat: 'concrete', floor: 'stone', storeys: 1, storeyH: 2.6, thick: 0.8, ruin: 0, windows: 0, lit: 0, ...H0 },
  ruin:      { label: 'Ruined house', color: '#8a7b6a', wall: 'stone', roof: 'none', roofMat: 'tiles', floor: 'stone', storeys: 2, storeyH: 3, thick: 0.5, ruin: 0.55, windows: 3, lit: 0, ...H0 },
};
// material keys (render/materials.js M); concrete and concreteFloor have stand-in pictures until a texture library slot sets them
export const WALL_MATS = { plaster: 'plaster', brick: 'brick', facade: 'facade', stone: 'stone', stoneDark: 'stoneDark', planks: 'planks', concrete: 'concrete' };
export const ROOF_MATS = { tiles: 'roof', boards: 'roofBoards', concrete: 'concrete' };
export const FLOORS = { boards: 'floorRough', planks: 'planks', stone: 'ground', concrete: 'concreteFloor' };
export const BUILDING_PICTURES = ['innerMat', 'ceilMat', 'doorMat', 'winMat'];
export const ROOFS = ['gable', 'hip', 'flat', 'none'];
export const STAIR = { slope: 0.7, width: 1.1 };      // rise per metre of run; flight width (m)
export const DOOR = { width: 1.2, height: 2.2 };      // m
// forest areas and tree lines: how tall their trees grow (the field 'trees' on the shape, editor "Trees"; default medium): a multiplier on
// every height of the tree line (world/foliage.js treeLines), undergrowth to crowns
export const FOREST_SIZES = { tall: 1.4, medium: 1, short: 0.6 };
// forest styles: the field 'style' on forest areas, tree lines and woods (editor "Style"; none = the built-in dark forest). Pictures are MOH
// texture IDs (copied in by tools/texlib.mjs for the styles a layout uses), each layer of the tree line (world/foliage.js treeLines) picking
// among its list:
//   under: the undergrowth (ragged-topped hedge pictures, two layers); crowns: the treetops behind it (two layers); back: the tallest row
//   behind those; cards: whole trees standing in the edge now and then; clump: leaf clumps bulging out; tint: [r, g, b] on every picture (the forest's colour);
//   trees: imported models (cat trees) that woods areas of this style stand about (forest edges are pictures only)
const T_ = id => 'tex1_' + id;
const UNDER = { u56: T_('128x128_6ff0e8c36dd07217_bff77b082d3a75b4_8'), u84: T_('128x128_b15929e7b6c00f98_259b7528cb26cbda_9'), u86: T_('128x128_b8289feb3e8e474d_dfabeaa3feb6dec4_8'),
  u121: T_('128x128_f5ffee99b4162f3f_e0d8afe0d4ac5431_8'), u95: T_('128x128_c3559a20aaa68c91_20ac434ec5bc959b_8') };
const TOPS = { t143: T_('128x64_48bcbe9842aec523_d2a979a71015f201_9'), t146: T_('128x64_620464ec1cb6cb5d_6'), t152: T_('128x64_91f1c78940ccf5cb_679632ac5d5c217e_9'),
  t156: T_('128x64_95938c5e81771f0b_1dc5ffa538eca3c9_8'), t170: T_('128x64_ddba95ca82751bd1_6'), t172: T_('128x64_f99dfedead2ceeb9_6a16dc89f2cc95db_8'),
  t173: T_('128x64_fafe7cf9810e6cfe_56e29d0ce32f4b26_8'), spruce: T_('128x128_e8ad6ce14bf82944_04535945cc48b923_9') };
const CARD = { c0: T_('128x128_02cf338eb7d08d40_02fa168b39f667c1_8'), c8: T_('128x128_0a3eee94d3ed2b2a_8a8e9ff1511a8a07_9'), c24: T_('128x128_3740585e5633a0b1_7024e4f14fd4491a_9'),
  c25: T_('128x128_3740585e5633a0b1_a1f32f216c70720d_9'), birch: T_('128x128_487790c0fe179116_0131b32f40e10b97_8'), c45: T_('128x128_5de7dfdd68edb861_73967d05934f74d5_8'),
  c46: T_('128x128_5de7dfdd68edb861_bbc1e98b1ec8b294_8'), c77: T_('128x128_a57ce3caed54c989_0e4fbb096863b7b8_9'), pine: T_('128x128_d69842b27d003fed_71db9dac030a9e25_9'),
  c113: T_('128x128_e5d5ec7741909c31_e8afcb918ddb2475_8'), fir: T_('128x128_ea729d6505a3a1f7_6'), red: T_('128x128_f59a762ddf25ac95_67b88a9e26735f16_9'),
  spruce: T_('128x256_ec1e48279247695e_65f7fcd7cdc992eb_8'), bare1: T_('256x256_89add0592c65ad83_ba48be5403e9a15a_9'), bare2: T_('256x256_d08c739fb8f67315_2ebdbbc5bf389d4c_9'),
  bare3: T_('256x256_e49199347f09f687_060274a6a6f7be46_9') };
const CLUMP = { k3: T_('128x128_06e5df27843c36d8_0ec97e8c7dfbdd59_8'), k4: T_('128x128_06e5df27843c36d8_377d23d080515dfb_8'), k67: T_('128x128_80b641cf68f2ad38_0ea00dfbe4185698_9'),
  k68: T_('128x128_80b641cf68f2ad38_19618cf36167d6b6_9'), yellow: T_('128x128_5ff0a9114c1d14a1_7063a0803489c793_8'), dark: T_('128x128_e6eb3161ecfcad81_b0f8ac251ddb3d3d_9'),
  k66: T_('128x128_7ffbdbc0a6a4bea9_5bf9dd9f88b97a13_8') };
export const FOREST_STYLES = {
  broadleaf: { label: 'Broadleaf (summer green)', tint: [0.8, 0.88, 0.74], under: [UNDER.u84, UNDER.u86], crowns: [TOPS.t143, TOPS.t152, TOPS.t156], back: [TOPS.t170, TOPS.t172],
    cards: [CARD.c0, CARD.c8, CARD.c24, CARD.c25, CARD.birch], clump: [CLUMP.k3, CLUMP.k4, CLUMP.k67],
    trees: ['maple', 'broadleaf_scan', 'beech_autumn', 'spruce_medium'] },
  pine: { label: 'Pine and spruce (dark)', tint: [0.6, 0.7, 0.66], under: [UNDER.u56, UNDER.u121], crowns: [TOPS.spruce, TOPS.t173], back: [TOPS.spruce],
    cards: [CARD.fir, CARD.spruce, CARD.pine], clump: [CLUMP.dark, CLUMP.k66],
    trees: ['spruce_tall', 'spruce_medium', 'fir_large_1', 'fir_large_2', 'fir_large_3', 'fir_medium_3', 'bg_pine_tall', 'bg_spruce_1'] },
  mixed: { label: 'Mixed woodland', tint: [0.72, 0.8, 0.7], under: [UNDER.u84, UNDER.u121, UNDER.u86], crowns: [TOPS.t143, TOPS.spruce, TOPS.t152], back: [TOPS.t170, TOPS.spruce],
    cards: [CARD.c0, CARD.fir, CARD.birch, CARD.spruce, CARD.c8], clump: [CLUMP.k3, CLUMP.k67, CLUMP.dark],
    trees: ['maple', 'spruce_medium', 'fir_large_2', 'beech_autumn', 'bg_spruce_2', 'broadleaf_scan', 'fir_medium_1', 'bg_pine'] },
  autumn: { label: 'Autumn (yellow and brown)', tint: [1.12, 0.92, 0.56], under: [UNDER.u84, UNDER.u86], crowns: [TOPS.t143, TOPS.t146, TOPS.t152], back: [TOPS.t156, TOPS.t170],
    cards: [CARD.red, CARD.birch, CARD.c113, CARD.c24], clump: [CLUMP.yellow, CLUMP.k68, CLUMP.k4],
    trees: ['beech_autumn', 'bg_birch_autumn', 'bg_larch_autumn', 'maple', 'spruce_medium'] },
  birch: { label: 'Young birch (light green)', tint: [0.95, 1.05, 0.82], under: [UNDER.u95, UNDER.u84], crowns: [TOPS.t146, TOPS.t156], back: [TOPS.t152],
    cards: [CARD.birch, CARD.c45, CARD.c46, CARD.c77, CARD.c113], clump: [CLUMP.k3, CLUMP.k4],
    trees: ['spruce_young', 'pine_young', 'fir_sapling', 'maple', 'fir_medium_2'] },
  bare: { label: 'Bare winter trees (grey)', tint: [0.62, 0.6, 0.58], under: [UNDER.u56, UNDER.u121], crowns: [TOPS.t173, TOPS.t170], back: [TOPS.spruce],
    cards: [CARD.bare1, CARD.bare2, CARD.bare3], clump: [CLUMP.dark],
    trees: ['spruce_tall', 'fir_large_3', 'bg_pine_thin'] },
};
export const WOODS_STYLE = 'mixed';   // a woods area with no Style of its own
// posters (not both-sided): hung with the bottom edge at y m unless the point sets its own Height y; one within snap m of a wall (a building's,
// an inner or stone wall, a hand-built wall) is turned to face out of it and set gap m off its face, like the courtyard passage poster
export const POSTER = { y: 1.1, snap: 0.8, gap: 0.02 };
// wooden signs (point kind signpost, world/layout/build.js): a board w x h m, thick m deep, its bottom edge lift m above the ground, on
// posts (1: one stake behind its middle; 2: one behind each end) post m square, reaching top m above the board and sunk sink m into the
// ground. wood: the texture ID of the board's back and edges and the posts (a point's woodMat wins); the board's front is its mat
// maps (point kind map, world/layout/build.js): a sheet w x d m lying flat, lift m over what it lies on (the point's y, set by the editor
// when dropped on a table), its picture mat (a point's own mat wins)
export const MAP = { w: 0.6, d: 0.45, lift: 0.006, mat: 'poster' };
export const SIGN = { w: 0.9, h: 0.5, thick: 0.04, lift: 1.0, post: 0.09, top: 0.08, sink: 0.3, posts: 1, wood: 'tex1_128x128_6d6973afebb91595_14', mat: 'signHalt' };
// imported models of these categories (meta cat) are drawn this much bigger everywhere they are placed (world/models.js placeModel; the
// editor sizes them the same): furniture baked at real-world size looked small beside the 2.2 m doors and storeys and the player
// imported models that are things to use with F wherever they are placed: their `use` (docs/logic.md). The editor and the layout tool's
// add write it on a new point; a point without one still gets it in the game (build.js). Prompt, message and sound: ITEMS.models in config
export const MODEL_USE = { documents: 'take' };
// a model point's kink (world/models.js kinked: a crashed plane's tail broken down): broken at share `at` of its length from the front
// (kinkAt on the point overrides it); the front is the end nearer where it is widest (the wing tips); the bend's pivot height: the
// middle of the points within near x its length of the break; bent step degrees at a time until its end reaches the ground (kink: at most)
export const MODEL_KINK = { at: 0.6, near: 0.03, step: 2 };
// imported model categories that are plants: sound passes them (world/flakgun.js walls test; world/models.js tags their meshes foliage)
export const FOLIAGE_CATS = ['trees', 'bushes'];
export const MODEL_CAT_SCALE = { furniture_house: 1.2, furniture_mansion: 1.2, furniture_barracks: 1.2, furniture_ruins: 1.2 };
// imported models of these categories are laid down wherever they are placed (world/models.js; the editor sizes them the same): turned
// so their thinnest side is upright (a rifle on its side, a stick grenade flat), so they can lie on tables and shelves
export const MODEL_LIE_CATS = ['weapons'];
// which way a model of category cat lies (MODEL_LIE_CATS): 'x' / 'z' = that side of it turns upright, '' = it stands as imported
export const lieAxis = (size, cat) => {
  if (!MODEL_LIE_CATS.includes(cat) || !size) return '';
  const [x, y, z] = size;
  return y <= x && y <= z ? '' : x <= z ? 'x' : 'z';
};
// its size [x, y, z] as it lies (the upright side swapped with its height)
export const laidSize = (size, cat) => { const a = lieAxis(size, cat), [x, y, z] = size || []; return a === 'x' ? [y, x, z] : a === 'z' ? [x, z, y] : size; };
// a model point's tip (about the model's own X, its long side: turned over onto its front or back) and roll (about its own Z: up on one
// end), radians (layout point fields tip / roll, editor "Over side °" / "Up on end °"): the size [x, y, z] of the box round it once turned so (world/models.js, the editor)
export const tippedSize = (size, tip = 0, roll = 0) => {
  if (!size || (!tip && !roll)) return size;
  const cx = Math.cos(tip), sx = Math.sin(tip), cz = Math.cos(roll), sz = Math.sin(roll), [x, y, z] = size, a = Math.abs;
  const r = v => Math.round(v * 1000) / 1000;
  return [r(a(cz) * x + a(sz) * y), r(a(cx * sz) * x + a(cx * cz) * y + a(sx) * z), r(a(sx * sz) * x + a(sx * cz) * y + a(cx) * z)];
};
// imported models drawn darker (or lighter) than their pictures: a multiplier on every one of their materials (world/models.js)
export const MODEL_TINT = { flak37: 0.55 };
// a sandbag wall (line kind sandbags, world/props.js sandbagWall): bags bag m long laid end to end in rows starting at these heights,
// each row half a bag in from both ends of the one below; a bag is h m high (src/models/sandbag.json). The editor stands a gun or a
// prop dropped on the line on its top (topAt)
export const SANDBAG_WALL = { bag: 0.74, rows: [0, 0.27, 0.54], h: 0.27 };
// imported models drawn from both sides (world/models.js): a canvas cover seen from under it, e.g. from the back of a truck
export const MODEL_TWO_SIDED = ['opel_canopy', 'opel_canopy_destroyed'];
// the built-in door materials (render/materials.js) take these whole-door pictures (texture IDs: MOH sorted/Doors whole, made by
// tools/doors_whole.ps1; the build copies them in, tools/texlib.mjs). barnDoor: every shut layout door without a picture of its own;
// door: the hand-built courtyard doors. A picture missing from the MOH folder leaves the old drawn one.
export const DOOR_PICTURES = { barnDoor: 'door_01', door: 'door_03' };
// hill areas (world/layout/build.js): height m inside (default 2/3 of the 2.2 m banks at the Night Raid start, levels/courtyard/east.js BANK_H),
// run: m over which it rises from its edge (a narrower hill: top x its half width there, so it still reaches its height along its middle),
// cell: m per piece of its surface (thinCell for a hill narrower than two runs on average), smooth: blur passes over the surface
export const HILL = { height: 1.47, run: 2.6, top: 0.8, cell: 0.5, thinCell: 0.25, smooth: 2 };
export const WINDOW = { w: 0.9, h: 1.5, sill: 0.9 };  // m; sill above its storey's floor
export const SLIT = { w: 1.3, h: 0.22, sill: 1.35 };  // m: a bunker's gun slit

// texture library slots offered on the /texlib/ page (render/texlib.json): material keys (render/materials.js M) a picture can be given.
// A slot named like an existing material replaces its picture everywhere (the courtyard too); new names made on the page become new
// materials, which building walls / floors / roofs of the same group can use. group: wall | floor | roof | ground | other.
// picture materials that are not slots but make sense on a poster, sign, door or window (render/materials.js M keys)
export const PICTURES = ['poster', 'posterSieg', 'signHalt', 'sign', 'flagDisc', 'door', 'barnDoor', 'winDark', 'winLit'];
export const TEXTURE_SLOTS = {
  plaster: { group: 'wall', note: 'house walls (plaster preset) and every plastered inside' },
  brick: { group: 'wall', note: 'brick house walls; also the courtyard' },
  facade: { group: 'wall', note: 'town house walls; also the courtyard facades' },
  stone: { group: 'wall', note: 'stone farmhouse, ruin, stone walls (lines); also the courtyard' },
  stoneDark: { group: 'wall', note: 'blockhouse walls; also the courtyard' },
  planks: { group: 'wall', note: 'barn walls, stairs, fences, upper floors (planks)' },
  concrete: { group: 'wall', note: 'bunker walls and flat concrete roofs' },
  floorRough: { group: 'floor', note: 'board floors (houses, upper floors)' },
  ground: { group: 'floor', note: 'flagstone floors and flagstone areas; also the courtyard yards' },
  concreteFloor: { group: 'floor', note: 'bunker floors' },
  roof: { group: 'roof', note: 'tiled roofs' },
  roofBoards: { group: 'roof', note: 'board roofs (farmhouse, barn)' },
  grass: { group: 'ground', note: 'grass areas and the base ground' },
  grassDark: { group: 'ground', note: 'dark grass areas' },
  dirt: { group: 'ground', note: 'dirt areas, footpaths, crop fields' },
  bankDirt: { group: 'ground', note: 'bare earth areas' },
  cobble: { group: 'ground', note: 'cobbled roads and areas' },
  roadDark: { group: 'ground', note: 'paved roads and dark paving' },
  trackDirt: { group: 'ground', note: 'dirt tracks' },
  forestFloor: { group: 'ground', note: 'forest floor' },
  rubble: { group: 'ground', note: 'ruin rubble' },
  winDark: { group: 'other', note: 'dark windows (the whole picture fills the window)' },
  winLit: { group: 'other', note: 'lit windows (glows)' },
  barnDoor: { group: 'other', note: 'shut doors (the whole picture fills the door)' },
};

// enemy soldier choices (enemies/uniforms.js SOLDIER_TYPES keys; weapon '' = the type's own)
export const SOLDIER_TYPES = ['infantry', 'infantryNoKit', 'infantryOfficer', 'panzergrenadier', 'panzergrenadierNoKit',
  'ssOfficer', 'ssHelmet', 'luftwaffeOfficer', 'colonel', 'camoInfantry', 'camoInfantryNoKit', 'camoInfantry2', 'camoInfantry2NoKit', 'knightsCross', 'pilot'];
// soldier types that are officers: marked automatically (gold ring in the editor, orange dot in the top-down debug map)
export const OFFICER_TYPES = ['infantryOfficer', 'ssOfficer', 'luftwaffeOfficer', 'colonel', 'knightsCross'];
export const WEAPONS = ['', 'k98', 'mp40', 'stg44', 'luger', 'mg42', 'mg34'];
