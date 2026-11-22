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
  rubble:     { label: 'Rubble', color: '#9a8070', mat: 'rubble' },
  forest:     { label: 'Forest (blocks)', color: '#0e2210', mat: 'forestFloor', note: 'tree line round the edge; cannot be entered' },
  water:      { label: 'Water (blocks)', color: '#2f5f8a', mat: 'water', note: 'reeds round the bank; cannot be entered' },
};

export const LINES = {
  road:      { label: 'Cobbled road', color: '#9a9a92', width: 6, mat: 'cobble', ground: true },
  roadDark:  { label: 'Paved road', color: '#55555a', width: 7, mat: 'roadDark', ground: true },
  track:     { label: 'Dirt track', color: '#8a6a40', width: 4, mat: 'trackDirt', ground: true },
  path:      { label: 'Footpath', color: '#a07a50', width: 1.6, mat: 'dirt', ground: true },
  fence:     { label: 'Fence', color: '#c9a36a', width: 0.2 },
  wall:      { label: 'Stone wall', color: '#c8c3b5', width: 0.5, height: 1.6 },
  hedge:     { label: 'Hedge', color: '#2e6b2a', width: 1.0, height: 2.2 },
  treeline:  { label: 'Tree line (one side)', color: '#173a14', width: 0.4, note: 'forest on the left of the drawing direction; tick Flip for the right' },
  sandbags:  { label: 'Sandbags', color: '#c2b080', width: 0.6 },
  wire:      { label: 'Barbed wire', color: '#7a7a7a', width: 1.0 },
  patrol:    { label: 'Patrol route', color: '#ff5050', width: 0.15, note: 'starts within 2 m of an enemy: that soldier walks it' },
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
  bale:      { label: 'Hay bale', color: '#d8c060', size: 1.3, prop: true, cat: 'misc' },
  truck:     { label: 'Truck (Polish)', color: '#556b2f', size: [6.2, 2.0], prop: true, cat: 'vehicles' },
  truckCanopy: { label: 'Truck (canopy)', color: '#4a5a2a', size: [7.0, 2.0], prop: true, cat: 'vehicles' },
  car:       { label: 'Wrecked car', color: '#5a5040', size: [4.2, 1.7], prop: true, cat: 'vehicles' },
  tractor:   { label: 'Tractor', color: '#7a6040', size: [3.0, 1.6], prop: true, cat: 'vehicles' },
  bike:      { label: 'Bicycle', color: '#605848', size: [1.8, 0.5], prop: true, cat: 'vehicles' },
  lamp:      { label: 'Lamp post', color: '#ffd060', size: 0.4, prop: true, cat: 'street' },
  crater:    { label: 'Shell crater', color: '#3a2a20', size: 3.0 },
  model:     { label: 'Models & props', color: '#c080ff', size: 1.0, note: 'built-in props and any model brought in with tools/import_model.mjs (docs/models.md); pick one below' },
  door:      { label: 'Door (on a building wall)', color: '#ffe0a0', size: [1.2, 0.3], note: 'snaps onto the nearest building wall; open = a doorway, closed = a shut door; storey 0 = ground floor' },
  stairs:    { label: 'Stairs (in a building)', color: '#d0a070', size: [1.1, 4.5], note: 'place at the foot of the flight, turned to face up the stairs; climbs one storey from its storey' },
  note:      { label: 'Note (editor only)', color: '#ffffff', size: 0.4 },
};

// buildings (world/building.js): a footprint polygon (the walls' centre line) and these settings; each kind is a preset, every
// setting can be changed per building in the editor. wall/roofMat/floor: keys of WALL_MATS / ROOF_MATS / FLOORS below.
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
export const ROOFS = ['gable', 'hip', 'flat', 'none'];
export const STAIR = { slope: 0.7, width: 1.1 };      // rise per metre of run; flight width (m)
export const DOOR = { width: 1.2, height: 2.2 };      // m
export const WINDOW = { w: 0.9, h: 1.5, sill: 0.9 };  // m; sill above its storey's floor
export const SLIT = { w: 1.3, h: 0.22, sill: 1.35 };  // m: a bunker's gun slit

// texture library slots offered on the /texlib/ page (render/texlib.json): material keys (render/materials.js M) a picture can be given.
// A slot named like an existing material replaces its picture everywhere (the courtyard too); new names made on the page become new
// materials, which building walls / floors / roofs of the same group can use. group: wall | floor | roof | ground | other.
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
  rubble: { group: 'ground', note: 'rubble areas and ruin rubble' },
  winDark: { group: 'other', note: 'dark windows (the whole picture fills the window)' },
  winLit: { group: 'other', note: 'lit windows (glows)' },
  barnDoor: { group: 'other', note: 'shut doors (the whole picture fills the door)' },
};

// enemy soldier choices (enemies/uniforms.js SOLDIER_TYPES keys; weapon '' = the type's own)
export const SOLDIER_TYPES = ['infantry', 'infantryNoKit', 'infantryOfficer', 'infantryOfficerLuger', 'panzergrenadier', 'panzergrenadierNoKit',
  'ssOfficer', 'ssHelmet', 'luftwaffeOfficer', 'colonel', 'camoInfantry', 'camoInfantryNoKit', 'knightsCross', 'pilot'];
export const WEAPONS = ['', 'k98', 'mp40', 'stg44', 'luger'];
