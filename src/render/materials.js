// Texture set and the material palette: world materials (M) and soldier materials (SM).
import * as THREE from 'three';
import { makeTextures } from '../textures.js';
import { upgradeTextures } from '../textures2.js';
import { packTextures, derivedTextures } from '../packtex.js';
import { soldierTextures } from '../textures3.js';
import { mat } from './renderer.js';
import { fileTex, useTex } from './tex.js';
import { LIB } from './texlib.js';
import { DOOR_PICTURES } from '../world/layout/kinds.js';
import { SOLDIER_TYPES, KIT_TINT } from '../enemies/uniforms.js';
import k98Png from '../models/k98_tex.png';     // Kar98k albedo x AO, 1024 px (tools/bake_guns.py)
import mp40Png from '../models/mp40_tex.png';   // MP40 base colour, 1024 px (tools/bake_guns.py)
import stg44Png from '../models/stg44_tex.png';   // StG 44: its four texture sets in a 2x2 atlas, 1024 px each (tools/bake_guns.py)
import mg42Png from '../models/mg42_tex.png';     // MG 42 base colour, metallic darkened, 1024 px (tools/bake_guns.py)
import mg34Png from '../models/mg34_tex.png';     // MG 34 base colour x AO, metallic darkened, 1024 px (tools/bake_guns.py)
import nadePng from '../models/nade_tex.png';   // M24 Stielhandgranate base colour x AO, 1024 px (tools/bake_guns.py)
import lugerPng from '../models/luger_tex.png'; // Luger P08 base colour, metallic darkened, 1024 px (tools/bake_guns.py)
import raygunPng from '../models/raygun_tex.png'; // ray gun (dev weapon) base colour + its glow, metallic darkened, 1024 px (tools/bake_guns.py)
import lampPolePng from '../models/lamp_pole_tex.png';   // lamp post: dark iron + lit glass strip (tools/bake_lamps.py)
import lampWallPng from '../models/lamp_wall_tex.png';   // wall lamp albedo + emission, 1024 px (tools/bake_lamps.py)
import carPng from '../models/car_car.png'; import bikePng from '../models/bike_bike.png';   // scenery vehicles (tools/bake_prop.py): wrecked car, Triumph 3HW
import tracFramePng from '../models/tractor_frame1.png'; import tracEnginePng from '../models/tractor_engine1.png'; import tracWheelsPng from '../models/tractor_wheels1.png'; import tracDashPng from '../models/tractor_dash1.png'; import tracFrontPng from '../models/tractor_front1.png';   // Ferguson TE20
import furn0 from '../models/furn_old1.png'; import furn1 from '../models/furn_old2.png'; import furn2 from '../models/furn_psx_wood04.png'; import furn3 from '../models/furn_psx_wood05.png'; import furn4 from '../models/furn_psx_wood07.png'; import furn5 from '../models/furn_psx_wood09.png'; import furn6 from '../models/furn_psx_wood_wardrobe01.png'; import furn7 from '../models/furn_bed.png'; import furn8 from '../models/furn_aband_a.png'; import furn9 from '../models/furn_aband_b.png';   // house furniture pictures (tools/bake_furniture.py)
import sandbagPng from '../models/sandbag_tex.png';    // sandbag base colour, 1024 px (tools/bake_sandbag.py)

export const T = derivedTextures(soldierTextures(packTextures(upgradeTextures(makeTextures()))));
// the Polish truck's picture is smoothed (linear filter) so its wheels and headlights are not blocky; it is used by that truck only
T.truckPolish.magFilter = T.truckPolish.minFilter = THREE.LinearFilter;
// the blast sheets are cloned per effect into plain three.js materials (effects/grenade.js, flak.js): load them now
useTex(T.explosionSheet); useTex(T.aerialBurst);
// the weapon models' own texture atlases (baked UVs), shared by the player's viewmodels and the enemies' guns
const loadTex = src => fileTex(src);   // lazy: loaded when first drawn (render/tex.js)
T.k98Gun = loadTex(k98Png); T.mp40Gun = loadTex(mp40Png); T.stg44Gun = loadTex(stg44Png); T.mg42Gun = loadTex(mg42Png); T.mg34Gun = loadTex(mg34Png); T.nadeGun = loadTex(nadePng); T.lugerGun = loadTex(lugerPng); T.raygunGun = loadTex(raygunPng); T.lampPole = loadTex(lampPolePng); T.lampWall = loadTex(lampWallPng); T.sandbagModel = loadTex(sandbagPng);
T.propCar = loadTex(carPng); T.propCar.wrapS = T.propCar.wrapT = THREE.RepeatWrapping;   // the car's UVs run from -1 to 1
T.propBike = loadTex(bikePng); T.tracFrame = loadTex(tracFramePng); T.tracEngine = loadTex(tracEnginePng); T.tracWheels = loadTex(tracWheelsPng); T.tracDash = loadTex(tracDashPng); T.tracFront = loadTex(tracFrontPng);
// aspect = the picture's width / height as it is laid on the world; worldUV uses it so the pictures are not stretched
const withAspect = (m, aspect) => { m.userData.aspect = aspect; return m; };
export const M = {
  ground: withAspect(mat(T.flagstone), 2), stone: mat(T.stone), stoneDark: mat(T.stoneDark), plaster: mat(T.plaster),
  // stand-ins for the layout buildings' concrete until the texture library sets them (render/texlib.js, applied below)
  concrete: mat(T.plaster, { tint: [0.62, 0.62, 0.6] }), concreteFloor: mat(T.plaster, { tint: [0.5, 0.5, 0.48] }),
  brick: withAspect(mat(T.brickRough), 0.5), facade: withAspect(mat(T.facadeBrick), 0.5), ivy: mat(T.ivy, { decal: true }),
  planks: mat(T.planks), crate: mat(T.crateA), crateB: mat(T.crateB), crateWide: mat(T.crateWide), ammo: mat(T.ammo), roof: mat(T.roof),
  // lit and unlit windows: the same pane texture, the lit one glows
  winLit: mat(T.windowLit, { emis: 1, tint: [1.0, 0.92, 0.75], decal: true }), winDark: mat(T.windowDark, { decal: true }),
  door: mat(T.doorPanels, { decal: true }), gate: mat(T.gate), gateD: mat(T.gate, { decal: true }),
  gateWood: withAspect(mat(T.gateWood), 0.5), gateBars: withAspect(mat(T.gateBars), 2),   // the big gates (geo.js addGate)
  barrel: mat(T.barrel), sandbag: mat(T.sandbag, { tint: [0.6, 0.53, 0.38] }), hay: mat(T.hay), bark: mat(T.bark), dirt: mat(T.dirt),   // sandbag: darkened, the picture is near white
  foliage: mat(T.treeA, { side: THREE.DoubleSide, affine: 0 }),   // (forest edges: no affine warp, their big cards bent the picture seen along them)
  // the placed tree (world/tree.js): no affine warp, so its big crown planes and long branches keep their pictures in place up close
  treeLeaf: mat(T.treeA, { side: THREE.DoubleSide, affine: 0 }), treeBark: mat(T.bark, { affine: 0 }),
  poplar: mat(T.treeB, { emis: 1, tint: [0.55, 0.6, 0.65], side: THREE.DoubleSide }),
  target: mat(T.target, { side: THREE.DoubleSide }), iron: mat(T.iron), radio: mat(T.radio),
  olive: mat(T.olive), tarp: mat(T.tarp), tarpIn: mat(T.tarp, { side: THREE.DoubleSide }), tire: mat(T.tire), glass: mat(T.glass, { decal: true }),
  truck: mat(T.truckPolish, { tint: [1.45, 1.45, 1.4] }),   // the Polish truck's own painted texture (baked UVs), lifted: the camouflage is dark
  water: mat(T.water, { tint: [0.75, 0.85, 1.0] }), lantern: mat(T.lantern, { emis: 1, tint: [1.15, 1.0, 0.8] }),
  lampOff: mat(T.lampOff, { decal: true }), sign: mat(T.sign, { decal: true, side: THREE.DoubleSide }),
  glow: mat(T.glow, { additive: true, emis: 1, tint: [1.0, 0.62, 0.25], snap: false }),
  hole: mat(T.hole, { decal: true }),
  flag: mat(T.flag, { decal: true, side: THREE.DoubleSide }), flagBanner: mat(T.flagBanner, { decal: true, side: THREE.DoubleSide }),
  poster: mat(T.poster, { decal: true }), crateE: mat(T.crateEagle),
  crateAmmo: mat(T.crateAmmo), crateX: mat(T.crateX), posterSieg: mat(T.posterSieg, { decal: true }), signHalt: mat(T.signHalt, { decal: true }), flagDisc: mat(T.flagDisc, { decal: true, side: THREE.DoubleSide }),
  dust: mat(T.white, { tint: [0.6, 0.58, 0.52] }), chip: mat(T.white, { tint: [0.62, 0.42, 0.22] }),
  sky: mat(T.skyNight, { emis: 1, fog: false, affine: 0, snap: false, side: THREE.BackSide, depthWrite: false }),
  skin: mat(T.skin, { affine: 0, emis: 0.16 }), boot: mat(T.boot, { affine: 0, emis: 0.16 }), cloth: mat(T.cloth, { affine: 0, emis: 0.16 }), trouser: mat(T.trouser, { affine: 0, emis: 0.16 }),
  tunic: mat(T.tunic, { affine: 0, emis: 0.16 }), belt: mat(T.belt, { affine: 0, emis: 0.16 }), head: mat(T.head, { affine: 0, emis: 0.16 }),
  helmet: mat(T.helmet, { affine: 0, emis: 0.16, side: THREE.DoubleSide }), cap: mat(T.cap, { affine: 0, emis: 0.16, side: THREE.DoubleSide }),
  visor: mat(T.boot, { affine: 0, emis: 0.16, side: THREE.DoubleSide }),
  erifle: mat(T.gunwood, { affine: 0, tint: [0.8, 0.75, 0.7] }), emetal: mat(T.gunmetal, { affine: 0 }),
  ek98: mat(T.k98Gun, { affine: 0, side: THREE.DoubleSide }), emp40: mat(T.mp40Gun, { affine: 0, side: THREE.DoubleSide, tint: [0.6, 0.6, 0.63] }), estg44: mat(T.stg44Gun, { affine: 0, side: THREE.DoubleSide }),
  emg42: mat(T.mg42Gun, { affine: 0, side: THREE.DoubleSide }), emg34: mat(T.mg34Gun, { affine: 0, side: THREE.DoubleSide }),
  eluger: mat(T.lugerGun, { affine: 0, side: THREE.DoubleSide }),
  trim: mat(T.plaster, { tint: [0.74, 0.72, 0.7] }), shutter: mat(T.planks, { tint: [0.5, 0.68, 0.56] }),
  eflash: mat(T.flash, { additive: true, emis: 1, snap: false, side: THREE.DoubleSide }),
  puff: mat(T.white, { tint: [0.42, 0.13, 0.1] }),   // (red: a hit on a soldier)
  smoke: mat(T.white, { tint: [0.16, 0.155, 0.15] }),   // dark grey bits of smoke: blasts, a thing blown up with no wreck
  lampPole: mat(T.lampPole, { affine: 0, emis: 0.45 }), lampWall: mat(T.lampWall, { affine: 0, emis: 0.45, side: THREE.DoubleSide }),   // lit lamps
  grenade: mat(T.nadeGun, { affine: 0 }),   // the M24 model's own texture: enemy hand grenades and thrown ones
  // east approach and farmhouse (levels/courtyard/east.js, farmhouse.js)
  grass: mat(T.grass, { tint: [0.8, 0.85, 0.8] }), grassDark: mat(T.grass, { tint: [0.42, 0.46, 0.42] }), ruts: mat(T.ruts), cobble: mat(T.cobbleRoad),
  forestFloor: mat(T.dirt, { tint: [0.45, 0.45, 0.4] }),
  hedge: mat(T.hedge, { side: THREE.DoubleSide, affine: 0 }), leaves: mat(T.leavesDense, { side: THREE.DoubleSide, tint: [0.8, 0.85, 0.8], affine: 0 }),   // (no affine warp: tree-line cards)
  reeds: mat(T.reeds, { side: THREE.DoubleSide }), wheat: mat(T.wheat, { side: THREE.DoubleSide }),
  rubble: withAspect(mat(T.rubbleStone), 2), paintShip: mat(T.paintShip, { decal: true }), paintStill: mat(T.paintStill, { decal: true }),
  floorRough: mat(T.floorRough), roofBoards: mat(T.roofBoards, { side: THREE.DoubleSide }), barnDoor: mat(T.barnDoor, { decal: true }),
  stallDoor: mat(T.barnDoor, { decal: true }),   // the drawn barn door kept as it was (DOOR_PICTURES swaps barnDoor's picture): the east stable's stall doors (yard1.js)
  logs: withAspect(mat(T.logs), 2), wire: mat(T.barbedWire, { side: THREE.DoubleSide }), crater: mat(T.crater, { decal: true }),
  curtain: mat(T.tarp, { tint: [0.75, 0.3, 0.28], side: THREE.DoubleSide }),
  radioA: mat(T.radioPanelA), radioB: mat(T.radioPanelB), radioC: mat(T.radioPanelC),
  branch: mat(T.branchLeafy, { side: THREE.DoubleSide, affine: 0 }), leafClump: mat(T.leafClump, { side: THREE.DoubleSide, affine: 0 }),
  forestBack: mat(T.white, { tint: [0.035, 0.05, 0.04], side: THREE.DoubleSide }),   // opaque wall at the back of the tree lines: nothing shows through the forest
  forestTop: mat(T.treeA, { tint: [0.06, 0.08, 0.07], side: THREE.DoubleSide, affine: 0 }),      // the same wall's ragged top: near-black crowns
  roadDark: mat(T.roadAsphalt), trackDirt: mat(T.dirtPlain), bankDirt: mat(T.dirt, { tint: [0.62, 0.58, 0.52] }),
  treeCards: [T.treeCardA, T.treeA, T.treeB].map(t => mat(t, { side: THREE.DoubleSide, tint: [0.55, 0.6, 0.55], affine: 0 })),   // whole trees standing in the tree lines
  winFrame: mat(T.windowFrame, { side: THREE.DoubleSide }),   // the farmhouse's broken windows: frame and shards only, the panes see-through
  propCar: mat(T.propCar, { affine: 0, side: THREE.DoubleSide, tint: [1.8, 1.75, 1.7] }), propBike: mat(T.propBike, { affine: 0 }),   // scenery vehicles (src/world/vehicles.js placeProp)
  tracFrame1: mat(T.tracFrame, { affine: 0, snap: false }), tracEngine1: mat(T.tracEngine, { affine: 0, snap: false }), tracWheels1: mat(T.tracWheels, { affine: 0, snap: false }), tracDash1: mat(T.tracDash, { affine: 0, snap: false }), tracFront1: mat(T.tracFront, { affine: 0, snap: false }),   // (no vertex snap: as the imported models)
  bag: mat(T.sandbagModel, { affine: 0, tint: [0.9, 0.88, 0.84] }),   // baked sandbags (src/models/sandbag.json)
};

// house furniture (src/models/furniture.json): one material per picture, keyed like the baked meshes; the pictures wrap
const furnTex = [furn0, furn1, furn2, furn3, furn4, furn5, furn6, furn7, furn8, furn9].map(src => { const t = loadTex(src); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; });
M.furn = Object.fromEntries(['old1', 'old2', 'psx_wood04', 'psx_wood05', 'psx_wood07', 'psx_wood09', 'psx_wood_wardrobe01', 'bed', 'aband_a', 'aband_b'].map((k, i) => [k, mat(furnTex[i], k === 'old2' ? { affine: 0, tint: [0.7, 0.68, 0.7] } : { affine: 0 })]));

// texture library (render/texlib.js, generated from the /texlib/ page): a slot named like a material above gives it that picture
// (everywhere it is used); a new name becomes a new material. userData.tile = metres per repeat, read by the layout builders.
for (const [name, s] of Object.entries(LIB)) {
  const t = fileTex(s.src, { turn: s.turn, flip: s.flip }); t.wrapS = t.wrapT = THREE.RepeatWrapping;   // (turned: its ID's ~r1m)
  if (M[name] && M[name].uniforms) M[name].uniforms.map.value = t; else M[name] = mat(t);
  M[name].userData.tile = s.tile; M[name].userData.aspect = s.aspect; M[name].userData.lib = true;
}
// the built-in door materials show whole MOH door pictures when the build has them (DOOR_PICTURES in world/layout/kinds.js)
for (const [name, id] of Object.entries(DOOR_PICTURES)) if (M[id] && M[name]?.uniforms) M[name].uniforms.map.value = M[id].uniforms.map.value;

// soldier materials: two uniform colours cut from the same soldier sheet, four faces, shared kit
export const SM = (() => {
  const o = { affine: 0, emis: 0.16 }, od = { ...o, side: THREE.DoubleSide };
  return {
    uni: [
      { tunic: mat(T.soldierSheet, { ...o, tint: [0.46, 0.44, 0.48] }), trouser: mat(T.sUniforms[0].trouser, o), sleeve: mat(T.soldierSheet, { ...o, tint: [0.46, 0.44, 0.48] }) },   // dark charcoal
      { tunic: mat(T.soldierSheet, { ...o, tint: [0.9, 0.98, 0.9] }), trouser: mat(T.sUniforms[1].trouser, o), sleeve: mat(T.soldierSheet, { ...o, tint: [0.9, 0.98, 0.9] }) },   // field grey
    ],
    // faces: pack head textures (two painted variants) with the upper half in shadow; plain skin for neck and hands
    face: T.sFaces.map(f => ({ skin: mat(f.skin, o) })),
    // stand-in for the hidden hit-box parts (never drawn)
    shadow: mat(T.sFelt, o),
    boot: mat(T.sBoot, o), leather: mat(T.sLeather, o), belt: mat(T.sBelt, o), metal: mat(T.sMetal, o), felt: mat(T.sFelt, o), canvas: mat(T.sCanvas, o),
    // helmet: black metal cut from the sheet's dark corner
    // soldier types (enemies/uniforms.js): each type's uniform sheet with its tint; head = the Infantry sheet (shadowy face) for every type
    types: Object.fromEntries(Object.entries(SOLDIER_TYPES).map(([k, t]) => [k, mat(T[t.sheet], { ...o, tint: t.tint })])),
    // every other soldier of a type with an armbandSheet (the SS): the same uniform with the armband on his left sleeve
    armbands: Object.fromEntries(Object.entries(SOLDIER_TYPES).filter(([, t]) => t.armbandSheet).map(([k, t]) => [k, mat(T[t.armbandSheet], { ...o, tint: t.tint })])),
    // helmet emblems (uniforms.js DECALS, enemies/rig.js decalGeo): cut-outs drawn just off the steel
    decal: mat(T.soldierDecals, { ...o, decal: true, tint: [0.85, 0.85, 0.85] }),
    head: mat(T.soldierSheet, { ...o, tint: SOLDIER_TYPES.infantry.tint }),
    stahl: mat(T.helmetBlack, od), cap: mat(T.sCap, od), band: mat(T.sBand, o), peak: mat(T.sPeak, od),
    // the rigged soldier (enemies/rig.js, baked by tools/bake_rig.py): faces, belt kit, steel helmet, each officer type's cap
    faces: Object.keys(T).filter(k => /^soldierFace\d+$/.test(k)).sort().map(k => mat(T[k], o)),
    kit: mat(T.soldierKit, { ...o, tint: KIT_TINT }),
    helmet: mat(T.soldierHelmet, { ...od, tint: [0.68, 0.68, 0.68] }),   // darker than the picture
    // a type with helmetUv paints its helmet from its own uniform sheet (rig.js maps the helmet's UVs onto that patch)
    // helmetSteel: the gunmetal picture tinted; helmetTint: the grey helmet picture tinted (the Luftwaffe's blue-grey)
    helmets: Object.fromEntries(Object.entries(SOLDIER_TYPES).map(([k, t]) => [k, t.helmetUv ? mat(T[t.sheet], { ...od, tint: t.tint }) : t.helmetSteel ? mat(T.helmetBlack, { ...od, tint: t.helmetSteel })
      : t.helmetTint ? mat(T.soldierHelmet, { ...od, tint: t.helmetTint }) : null])),
    caps: Object.fromEntries(Object.entries(SOLDIER_TYPES).map(([k, t]) => [k, mat(t.capModel === 'cap2' ? T.soldierCap2 : T.soldierCap, { ...od, tint: t.capTint || [1, 1, 1] })])),
  };
})();
