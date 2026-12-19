// Weapons: the Kar98k, MP40, Luger, grenade, StG 44, MG 42, MG 34 and ray gun (dev) viewmodels (baked models with their own moving bolt, toggle, clip and magazine; hands and flashes),
// the weapon table, and the gun state the player update drives.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { S } from '../core/state.js';
import { WEAPON_DEFS, FLASH_SIZE, HAND_OFFSETS, GUN_SCALE, K98_CLIP_SEAT_Y, LUGER_TOGGLE, WEAPON_KEYS, MG } from '../core/config.js';
import { gunScene, gunL, mat } from '../render/renderer.js';
import { T } from '../render/materials.js';
import { addBaked, pivotGroup } from '../render/baked.js';
// the weapon models (tools/bake_guns.py): Kar98k body / bolt / clip, MP40 (stock folded) body / bolt (cocking knob) / mag, M24 Stielhandgranate body.
// The enemies' guns and the thrown grenade use the same models.
import K98_MODEL from '../models/k98.json';
import MP40_MODEL from '../models/mp40.json';
import NADE_MODEL from '../models/nade.json';
import LUGER_MODEL from '../models/luger.json';   // Luger P08 body / toggle / mag (luger.zip)
import STG44_MODEL from '../models/stg44.json';   // StG 44 body / bolt (cocking handle) / mag (stg-44.zip; one 2x2 atlas of its four texture sets)
// MG 42 body / bolt (cocking handle) / mag (belt drum) / cover (feed cover) / bipodL, bipodR (folded legs); MG 34 the same without a drum (mg42.zip, mg34.zip).
// The machine guns standing in the levels (world/mg.js) are built from the same models.
import MG42_MODEL from '../models/mg42.json';
import MG34_MODEL from '../models/mg34.json';
import RAYGUN_MODEL from '../models/raygun.json';   // ray gun (dev weapon, raygun.zip): one body, no moving parts
import K98_HANDS from '../models/k98_hands.json';   // first-person hands from the FPS sniper pack (tools/bake_hands.py), one bake per weapon
import MP40_HANDS from '../models/mp40_hands.json';
import NADE_HANDS from '../models/nade_hands.json';
import LUGER_HANDS from '../models/luger_hands.json';   // the MP40's grip points, right wrist straight in line with the forearm
// action hands (bake_hands.py k98_bolt / k98_clip / mp40_cock / luger_cock): one arm each, a fist baked on the part it works
import K98_BOLT_HANDS from '../models/k98_bolt_hands.json';     // right fist, palm up, round the bolt knob
import K98_CLIP_HANDS from '../models/k98_clip_hands.json';     // right fist, palm down, pressing the stripper clip
import MP40_COCK_HANDS from '../models/mp40_cock_hands.json';   // left fist, palm up, round the cocking knob (MP40 and StG 44)
import LUGER_COCK_HANDS from '../models/luger_cock_hands.json'; // left hand closed, palm down and tipped toward the gun, over the toggle knobs
import handsColor from '../models/hands_color.png';   // the sniper pack's arm texture (512 px): sleeve, tunic and leather gloves
import muzzleSheet from '../effects/muzzle_sheet.png';   // 6 muzzle flash frames from MuzzleFlashVFX (flash_front_01..06), 3 across and 2 down; brightness is the alpha

// one frame of the muzzle sheet is picked at random for each shot (see setFlashFrame)
export const FLASH_COLS = 3, FLASH_ROWS = 2, FLASH_FRAMES = FLASH_COLS * FLASH_ROWS;
// centre of each frame's flame in UV, measured from the sheet's alpha once it has loaded (the flames sit off-centre in their cells)
let flashCentres = null;
function measureFlashCentres(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  const cw = c.width / FLASH_COLS, ch = c.height / FLASH_ROWS, out = [];
  for (let i = 0; i < FLASH_FRAMES; i++) {
    const x0 = (i % FLASH_COLS) * cw, y0 = Math.floor(i / FLASH_COLS) * ch;
    let sum = 0, sx = 0, sy = 0;
    for (let py = y0; py < y0 + ch; py++) for (let px = x0; px < x0 + cw; px++) { const a = d[(py * c.width + px) * 4 + 3]; sum += a; sx += a * px; sy += a * py; }
    const mx = sum ? sx / sum : x0 + cw / 2, my = sum ? sy / sum : y0 + ch / 2;
    out.push({ u: mx / c.width, v: 1 - my / c.height });   // image row 0 is the top, UV v = 1
  }
  return out;
}
// point a flash plane's UVs at one frame, centred on its flame; frame 0 until the sheet has loaded
export function setFlashFrame(mesh, i) {
  const cu = flashCentres ? flashCentres[i].u : (i % FLASH_COLS + 0.5) / FLASH_COLS;
  const cv = flashCentres ? flashCentres[i].v : 1 - (Math.floor(i / FLASH_COLS) + 0.5) / FLASH_ROWS;
  const u0 = cu - 0.5 / FLASH_COLS, u1 = cu + 0.5 / FLASH_COLS, v0 = cv - 0.5 / FLASH_ROWS, v1 = cv + 0.5 / FLASH_ROWS;
  const uv = mesh.geometry.attributes.uv;   // PlaneGeometry vertices: top-left, top-right, bottom-left, bottom-right
  uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
  uv.needsUpdate = true;
}

// the player's muzzle flash (same sheet, same two planes) for an enemy gun: a front starburst plus a side streak along the barrel.
// k scales it (the player's gun models are drawn 1.265x). Returns a hidden group at the muzzle; call randomizeFlash on every shot.
let worldFlashMat = null;
export function makeWorldFlash(parent, y, z, k = 1) {
  const g = new THREE.Group(); g.position.set(0, y, z); g.visible = false; parent.add(g);
  const f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * FLASH_SIZE * k, 0.3 * FLASH_SIZE * k), worldFlashMat);
  const f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.51 * FLASH_SIZE * k, 0.18 * FLASH_SIZE * k), worldFlashMat); f2.rotation.y = Math.PI / 2;
  g.add(f1, f2); g.userData.f1 = f1; g.userData.f2 = f2; setFlashFrame(f1, 0); setFlashFrame(f2, 0);
  return g;
}
// a new random frame, spin and size for the next shot, as the player's gun does
export function randomizeFlash(g) {
  const { f1, f2 } = g.userData, frame = (Math.random() * FLASH_FRAMES) | 0;
  f1.rotation.z = Math.random() * 6.28; f1.scale.setScalar(0.8 + Math.random() * 0.5);
  setFlashFrame(f1, frame); setFlashFrame(f2, frame);
}

// the baked meshes of one key, e.g. partsOf(K98_MODEL, meshes, 'bolt')
export const partsOf = (model, meshes, key) => meshes.filter((_, i) => model.meshes[i].mat === key);
export { K98_MODEL, MP40_MODEL, LUGER_MODEL, STG44_MODEL, MG42_MODEL, MG34_MODEL };
// an MG's belt drum in a group of its own: the model's, or for the MG 34 (none of its own) the MG 42's moved by MG.guns.mg34.drum
export function mgDrum(parent, model, meshes, id, m) {
  const g = new THREE.Group(); parent.add(g);
  const own = partsOf(model, meshes, 'mag');
  if (own.length) own.forEach(x => g.add(x));
  else { const inner = new THREE.Group(); inner.position.fromArray(MG.guns[id].drum || [0, 0, 0]); g.add(inner); addBaked({ meshes: MG42_MODEL.meshes.filter(x => x.mat === 'mag') }, inner, { mag: m }); }
  return g;
}
export const MG_MUZZLE_Z = { mg42: -0.78, mg34: -0.835 };   // the muzzle tips (tools/bake_guns.py muzzle_z)
// the Luger toggle linkage under parent (block, front link and rear link groups, with the baked pin centres); drive it with lugerToggle
export function lugerToggleParts(parent, meshes) {
  const P = LUGER_MODEL.pivots;
  const block = new THREE.Group(); parent.add(block); partsOf(LUGER_MODEL, meshes, 'block').forEach(m => block.add(m));
  return { block, link: pivotGroup(parent, partsOf(LUGER_MODEL, meshes, 'link'), P.pinA), rear: pivotGroup(parent, partsOf(LUGER_MODEL, meshes, 'rear'), P.pinB), A: P.pinA, K: P.pinK, B: P.pinB };
}
// Luger toggle, u 0 (shut, the three parts in a line) .. 1 (open): the rear link turns up about the frame pin B so the knee K rises,
// the front link stays pinned to K and to A, and A (with the breechblock) slides back along the barrel axis. y/z in gun space.
export function lugerToggle(tg, u) {
  const { A, K, B } = tg, L1 = Math.hypot(K[1] - A[1], K[2] - A[2]), L2 = Math.hypot(K[1] - B[1], K[2] - B[2]);
  const a0 = Math.atan2(K[1] - B[1], B[2] - K[2]), a = a0 + u * LUGER_TOGGLE.lift;   // rear link angle above the line, pointing forward from B
  const ky = B[1] + L2 * Math.sin(a), kz = B[2] - L2 * Math.cos(a);
  const az = kz - Math.sqrt(Math.max(0, L1 * L1 - (ky - A[1]) ** 2));
  tg.rear.rotation.x = a - a0;   // +x turns the forward end up
  tg.block.position.z = az - A[2];
  tg.link.position.z = az;
  tg.link.rotation.x = -(Math.atan2(ky - A[1], kz - az) - Math.atan2(K[1] - A[1], K[2] - A[2]));   // the link points back (+z) from A to K
}
// the Kar98 bolt (rod, sleeve, handle, cocking piece) in a group that turns about the bolt's axis and slides along it;
// its rest is position.z = -0.045 (the procedural bolt's rest, which the player and enemy animations still use)
export const K98_BOLT_Z = -0.045;
export function k98Bolt(parent, meshes) { return pivotGroup(parent, partsOf(K98_MODEL, meshes, 'bolt'), K98_MODEL.pivots.bolt, K98_BOLT_Z); }
// a Stielhandgranate standing upright (head up, +y) with the bottom of its handle `bottom` m below the group's origin; m = its material
export function addNade(parent, m, bottom = 0.06) {
  const g = new THREE.Group(); g.rotation.x = Math.PI / 2; g.position.y = -bottom - 0.02; parent.add(g);   // the baked handle bottom is at z = -0.02
  addBaked(NADE_MODEL, g, { body: m });
  return g;
}

// which way a hand's forearm leaves its grip point, in the space of the hand group's parent (gun space): from the grip point to the
// middle of the arm's far end (the vertices furthest from it). player/hands.js turns a hand toward the one it swaps with by this.
function forearmDir(g, e) {
  let top = g; while (top.parent) top = top.parent;
  top.updateMatrixWorld(true);
  const inv = g.parent.matrixWorld.clone().invert(), A = new V3(e.p[0] + e.d[0], e.p[1] + e.d[1], e.p[2] + e.d[2]), v = new V3(), pts = [];
  g.traverse(o => {
    if (!o.isMesh) return;
    const m = inv.clone().multiply(o.matrixWorld), pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(m).clone());
  });
  const far = Math.max(...pts.map(p => p.distanceTo(A))), c = new V3();
  let n = 0;
  for (const p of pts) if (p.distanceTo(A) > far * 0.7) { c.add(p); n++; }
  return n ? c.multiplyScalar(1 / n).sub(A).normalize() : new V3(0, 0, 1);
}

// one loose 7.92 mm round for the Kar98's single-round reload, the size of the clip's rounds (model space): a brass case (57 mm, 11.9 mm
// at the base, 9 mm at the neck) and a gilding-metal bullet (25 mm, pointed), lying along the gun with the bullet forward (-z).
// The group's origin is the round's middle where the clip fist holds it (its rounds' middle, z -0.02 in the gun); hidden until used
function k98Round(o) {
  const g = new THREE.Group(); g.visible = false;
  const brass = mat(T.brass, o), jacket = mat(T.brass, { ...o, tint: [0.95, 0.62, 0.45] });
  const caseM = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.006, 0.057, 8), brass);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0041, 0.025, 8), jacket);
  caseM.rotation.x = tip.rotation.x = -Math.PI / 2;   // the cylinders' top (+y) turned to -z: neck and point forward
  caseM.position.z = 0.0105; tip.position.z = -0.0305;   // case from +0.039 (rim end) to -0.018, bullet from -0.018 to -0.043
  g.add(caseM, tip);
  return g;
}

export const G = {};   // ejected brass: mesh, velocity, remaining life
export const WEAPONS = WEAPON_DEFS;   // stats live in core/config.js; runtime fields (m, ammo, reserve) are added to these objects

function buildGuns() {
  const o = { lights: gunL, fog: false, snap: false, affine: 0 };
  const muzzleTex = new THREE.TextureLoader().load(muzzleSheet, t => { flashCentres = measureFlashCentres(t.image); });   // sharp pixels, no mipmaps: keeps the PS1 look
  muzzleTex.magFilter = muzzleTex.minFilter = THREE.NearestFilter; muzzleTex.generateMipmaps = false;
  const fm = mat(muzzleTex, { ...o, additive: true, emis: 1 });
  worldFlashMat = mat(muzzleTex, { additive: true, emis: 1, snap: false, side: THREE.DoubleSide });   // the same flash sheet for enemy guns, drawn in the world scene
  // a hand and forearm from a baked hands model (its 'right' or 'left' part), in a group under root so the game can move it on its own
  // the pack's arm texture (UVs come from the bake); nearest filtering, no mipmaps, keeps the PS1 look
  const handsTex = new THREE.TextureLoader().load(handsColor);
  handsTex.magFilter = handsTex.minFilter = THREE.NearestFilter; handsTex.generateMipmaps = false;
  const handsMat = mat(handsTex, o);
  // the baked hand sits in an inner group moved by HAND_OFFSETS[weapon][key] (gun space, metres; key L / R for the grip hands, bolt / clip / cock
  // for the action hands), so the game can still move and turn the outer group (player/hands.js)
  const hands = (root, data, side, wi, key = side === 'left' ? 'L' : 'R') => {
    const g = new THREE.Group(); root.add(g);
    // pv sits at the grip point (e) plus the offset (d) and turns by the axis-angle r about it; inner puts the baked hand's grip point back on pv
    const e = (HAND_OFFSETS[wi] && HAND_OFFSETS[wi][key]) || { p: [0, 0, 0], d: [0, 0, 0], r: [0, 1, 0, 0] };
    const pv = new THREE.Group(); g.add(pv); g.userData.pv = pv; g.userData.e = e; g.userData.key = key; g.userData.side = side;
    pv.position.set(e.p[0] + e.d[0], e.p[1] + e.d[1], e.p[2] + e.d[2]);
    pv.quaternion.setFromAxisAngle(new THREE.Vector3(e.r[0], e.r[1], e.r[2]).normalize(), e.r[3]);
    pv.scale.setScalar((e.s || 1) / (GUN_SCALE[wi] || 1));   // optional uniform scale about the grip point; the hand keeps its size when the gun is scaled up
    const inner = new THREE.Group(); pv.add(inner); inner.position.set(-e.p[0], -e.p[1], -e.p[2]);
    addBaked({ meshes: data.meshes.filter(m => m.mat === side) }, inner, { right: handsMat, left: handsMat });
    g.userData.fore = forearmDir(g, e);
    if (key !== 'L' && key !== 'R') g.visible = false;   // action hands show only while they work
    return g;
  };
  // y is the flash height on the viewmodel; the planes are FLASH_SIZE x the size they were before (1.5x, then 1.5x again)
  const flashes = (root, z, y = 0.026) => {
    const f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * FLASH_SIZE, 0.3 * FLASH_SIZE), fm); f1.position.set(0, y, z); f1.visible = false; root.add(f1); setFlashFrame(f1, 0);
    const f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.51 * FLASH_SIZE, 0.18 * FLASH_SIZE), fm); f2.position.set(0, y, z); f2.rotation.y = Math.PI / 2; f2.visible = false; root.add(f2); setFlashFrame(f2, 0);
    return [f1, f2];
  };

  // the weapon models' own textures (one atlas per gun); both faces drawn, the steel lifted a little so shadowed faces never go black
  const k98M = mat(T.k98Gun, { ...o, side: THREE.DoubleSide, emis: 0.12 });
  const mp40M = mat(T.mp40Gun, { ...o, side: THREE.DoubleSide, emis: 0.12, tint: [0.6, 0.6, 0.63] });   // the atlas is light grey: darkened to blued steel

  // ---- Karabiner 98k: the baked model with its own bolt (turns and slides) and five-round stripper clip (reload)
  {
    const root = new THREE.Group(); gunScene.add(root); root.scale.setScalar(GUN_SCALE[0]);
    const parts = addBaked(K98_MODEL, root, { body: k98M, bolt: k98M, clip: k98M });
    const bolt = k98Bolt(root, parts);
    const left = hands(root, K98_HANDS, 'left', 0);
    const right = hands(root, K98_HANDS, 'right', 0);
    const boltHand = hands(root, K98_BOLT_HANDS, 'right', 0, 'bolt');   // works the bolt after each shot and on reload
    const clipHand = hands(root, K98_CLIP_HANDS, 'right', 0, 'clip');   // presses the stripper clip down on reload
    const [flash, flash2] = flashes(root, -0.767, 0.004);   // centred on the muzzle tip, measured on the viewmodel; a little lower than before
    // stripper clip: the model's own clip (baked as 'clip', above the receiver), pressed down into the receiver during reload.
    // update.js moves `clip` from 0.13 m down to 0.047 m; clipIn places the baked clip so that end point lands K98_CLIP_SEAT_Y above its baked place.
    const clip = new THREE.Group(); root.add(clip); clip.visible = false;
    const clipIn = new THREE.Group(); clip.add(clipIn); clipIn.position.y = K98_CLIP_SEAT_Y - 0.047;
    partsOf(K98_MODEL, parts, 'clip').forEach(m => clipIn.add(m));
    const round = k98Round(o); root.add(round);   // one loose round, pressed in under the clip fist when the magazine is not empty
    WEAPONS[0].m = { root, bolt, left, right, boltHand, clipHand, flash, flash2, clip, round };
  }

  // ---- MP40: the baked model; its cocking knob ('bolt') slides back on each shot, its magazine drops out and a fresh one goes in on reload
  {
    const root = new THREE.Group(); gunScene.add(root); root.visible = false; root.scale.setScalar(GUN_SCALE[1]);
    const parts = addBaked(MP40_MODEL, root, { body: mp40M, bolt: mp40M, mag: mp40M });
    const bolt = partsOf(MP40_MODEL, parts, 'bolt')[0];   // at its rest position in the model
    const mag = partsOf(MP40_MODEL, parts, 'mag')[0];
    const magNew = mag.clone(); root.add(magNew); magNew.visible = false;   // fresh magazine that is inserted during reload
    const left = hands(root, MP40_HANDS, 'left', 1);
    const right = hands(root, MP40_HANDS, 'right', 1);
    const cockHand = hands(root, MP40_COCK_HANDS, 'left', 1, 'cock');   // pulls the cocking knob back after the fresh magazine is in
    const [flash, flash2] = flashes(root, -0.466, 0.0);   // centred on the muzzle tip, measured on the viewmodel; lowered to the barrel's axis
    WEAPONS[1].m = { root, bolt, mag, magNew, left, right, cockHand, flash, flash2 };
  }

  // ---- Luger P08: the baked model; its toggle (breechblock, front link, rear link with the knobs) breaks upward at the knee on each shot,
  // the magazine drops out of the grip and a fresh one, held in the left hand, goes in on reload. Hands: luger_hands.json (straight right wrist).
  {
    const root = new THREE.Group(); gunScene.add(root); root.visible = false; root.scale.setScalar(GUN_SCALE[2]);
    const lugerM = mat(T.lugerGun, { ...o, side: THREE.DoubleSide, emis: 0.12 });
    const parts = addBaked(LUGER_MODEL, root, { body: lugerM, block: lugerM, link: lugerM, rear: lugerM, mag: lugerM });
    // the toggle linkage: rear link turns about the frame pin (pinB), front link about the breechblock pin (pinA), which slides with the block
    const toggle = lugerToggleParts(root, parts);
    const mag = partsOf(LUGER_MODEL, parts, 'mag')[0];
    const magNew = new THREE.Group(); root.add(magNew); magNew.visible = false;   // the fresh magazine and the left hand holding it
    magNew.add(mag.clone());
    const left = hands(magNew, LUGER_HANDS, 'left', 2);
    const right = hands(root, LUGER_HANDS, 'right', 2);
    const cockHand = hands(root, LUGER_COCK_HANDS, 'left', 2, 'cock');   // pulls the toggle up by its knobs after the fresh magazine is in
    const [flash, flash2] = flashes(root, -0.13, 0.0);   // at the muzzle tip, on the barrel's axis
    WEAPONS[2].m = { root, toggle, mag, magNew, left, right, cockHand, flash, flash2 };
  }

  // ---- Stielhandgranate: wooden handle with a metal canister head, held in the right hand. The throw animation is in player/update.js.
  // bolt, clip and flashes exist only so the shared viewmodel code can drive them; they never show.
  {
    const root = new THREE.Group(); gunScene.add(root); root.visible = false;
    const nade = new THREE.Group(); root.add(nade);
    nade.rotation.x = Math.PI / 2; nade.position.y = -0.11;   // stands upright: head up, the hand grips the handle at f = 0.1 (raised from -0.17 to sit in the hand)
    addBaked(NADE_MODEL, nade, { body: mat(T.nadeGun, { ...o, emis: 0.1 }) });      // the baked grenade, in the same frame (head along -z, handle bottom at f = 0.02)
    const bolt = new THREE.Group(); root.add(bolt);
    const clip = new THREE.Group(); root.add(clip); clip.visible = false;
    const right = hands(root, NADE_HANDS, 'right', 3);
    const left = new THREE.Group(); root.add(left);
    const [flash, flash2] = flashes(root, -0.4);
    WEAPONS[3].m = { root, nade, bolt, left, right, flash, flash2, clip };
  }

  // ---- StG 44: handled as the MP40 (player/update.js drives both alike): the cocking handle ('bolt', on the left) slides back on each
  // round, the magazine drops out and a fresh one goes in on reload. Same hands as the MP40 (the grip is baked where the MP40's is).
  {
    const root = new THREE.Group(); gunScene.add(root); root.visible = false; root.scale.setScalar(GUN_SCALE[4]);
    const stgM = mat(T.stg44Gun, { ...o, side: THREE.DoubleSide, emis: 0.12 });
    const parts = addBaked(STG44_MODEL, root, { body: stgM, bolt: stgM, mag: stgM });
    const bolt = partsOf(STG44_MODEL, parts, 'bolt')[0];
    const mag = partsOf(STG44_MODEL, parts, 'mag')[0];
    const magNew = mag.clone(); root.add(magNew); magNew.visible = false;
    const left = hands(root, MP40_HANDS, 'left', 4);
    const right = hands(root, MP40_HANDS, 'right', 4);
    const cockHand = hands(root, MP40_COCK_HANDS, 'left', 4, 'cock');   // the MP40's cocking fist, on the StG 44's cocking handle
    const [flash, flash2] = flashes(root, -0.55, 0.0);   // the muzzle tip, on the barrel's axis
    WEAPONS[4].m = { root, bolt, mag, magNew, left, right, cockHand, flash, flash2 };
  }

  // ---- MG 42 and MG 34 (player/update.js kind 'mg'): carried, or on the bipod (player/mg.js: the same viewmodel, the legs stay folded in it).
  // Reload: the feed cover ('cover', turning about its front hinge) flips up, the belt drum drops away and a full one comes up, the cover
  // slams shut and the right hand (the Kar98's bolt fist) pulls the cocking handle ('bolt', right side) back. Right hand: the MP40's on the
  // pistol grip; left: the Kar98's, palm up under the belt drum (HAND_OFFSETS[5], [6]).
  for (const [wi, model, tex] of [[5, MG42_MODEL, T.mg42Gun], [6, MG34_MODEL, T.mg34Gun]]) {
    const id = WEAPONS[wi].id;
    const root = new THREE.Group(); gunScene.add(root); root.visible = false; root.scale.setScalar(GUN_SCALE[wi]);
    const m = mat(tex, { ...o, side: THREE.DoubleSide, emis: 0.12 });
    const parts = addBaked(model, root, { body: m, bolt: m, mag: m, cover: m, bipodL: m, bipodR: m });
    const bolt = new THREE.Group(); root.add(bolt); partsOf(model, parts, 'bolt').forEach(x => bolt.add(x));
    const cover = pivotGroup(root, partsOf(model, parts, 'cover'), model.pivots.cover);
    const mag = mgDrum(root, model, parts, id, id === 'mg34' ? mat(T.mg42Gun, { ...o, side: THREE.DoubleSide, emis: 0.12 }) : m);
    const magNew = mag.clone(); root.add(magNew); magNew.visible = false;
    const left = hands(root, K98_HANDS, 'left', wi);
    const right = hands(root, MP40_HANDS, 'right', wi);
    const boltHand = hands(root, K98_BOLT_HANDS, 'right', wi, 'bolt');   // pulls the cocking handle on reload
    const [flash, flash2] = flashes(root, MG_MUZZLE_Z[id], 0.0);   // the side plane shows through the jacket's holes too
    WEAPONS[wi].m = { root, bolt, cover, mag, magNew, left, right, boltHand, flash, flash2 };
  }
  // ---- ray gun (dev weapon, kind 'ray'): the baked model in the Luger's right hand; no moving parts, no reload. Its flash planes never
  // show (player/shooting.js: sparks fly from the muzzle instead), they only mark the muzzle (-0.14, tools/bake_guns.py muzzle_z)
  {
    const root = new THREE.Group(); gunScene.add(root); root.visible = false; root.scale.setScalar(GUN_SCALE[7]);
    addBaked(RAYGUN_MODEL, root, { body: mat(T.raygunGun, { ...o, side: THREE.DoubleSide, emis: 0.2 }) });
    const right = hands(root, LUGER_HANDS, 'right', 7);
    const [flash, flash2] = flashes(root, -0.14, 0.0);
    WEAPONS[7].m = { root, right, flash, flash2 };
  }
  G.brass = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.05), mat(T.brass, o)); G.brass.visible = false; gunScene.add(G.brass);
  G.brassV = new V3(); G.brassLife = 0;
}
buildGuns();

// the gun the player holds: index, timers and animation drivers. ammo/reserve proxy the active weapon.
export const gun = {
  w: 0, next: 0, swapped: false, state: 'idle', t: 0, cool: 0, heat: 0, boltT: 0, ads: 0, kick: 0, flash: 0, swayX: 0, swayY: 0, camKick: 0,
  thrown: false,   // grenade: true once this throw has left the hand
  open: false,     // Luger: the reload started on an empty gun (toggle up until it is cocked)
  rounds: 0,       // Kar98 reload: rounds pressed in one at a time (0 = the whole stripper clip); player/shooting.js tryReload
  closeT: 0,       // Kar98 reload: s in when the bolt starts forward (k98CloseT)
  get ammo() { return WEAPONS[this.w].ammo; }, set ammo(v) { WEAPONS[this.w].ammo = v; },
  get reserve() { return WEAPONS[this.w].reserve; }, set reserve(v) { WEAPONS[this.w].reserve = v; },
};
export const curW = () => WEAPONS[gun.w];

// the weapon in hand at once, no switch animation (a run starting over)
export function setWeapon(i) {
  gun.w = gun.next = i; gun.state = 'idle'; gun.t = 0; gun.swapped = false; gun.open = false;
  WEAPONS.forEach((x, k) => { x.m.root.visible = k === i; });
}
// what the player carries at the start (the level's `loadout`, levels/<id>/data.js): { weapon id: magazines }, the first one loaded,
// the rest in reserve; the first listed is in hand. null = every weapon, full. A dev weapon (the ray gun) only with S.raygun (?raygun,
// the level editor's Raygun box), and then it is in hand. A weapon not carried (owned false) has no rounds and
// cannot be switched to until it is picked up from a body (player/pickup.js).
export function applyLoadout(loadout) {
  for (const w of WEAPONS) {
    const n = w.dev ? (S.raygun ? 1 : 0) : loadout ? loadout[w.id] || 0 : 1;
    w.owned = n > 0; w.dropped = false;
    w.ammo = n > 0 ? w.mag : 0;
    w.reserve = n <= 0 ? 0 : !loadout ? w.max : Math.min(w.max, Math.max(0, n - 1) * w.mag);
  }
  const first = S.raygun ? WEAPONS.findIndex(w => w.dev) : loadout ? WEAPONS.findIndex(w => w.id === Object.keys(loadout)[0]) : 0;
  setWeapon(Math.max(0, first));
}
// the next weapon the player carries after index i (dir -1: before it; mouse wheel), in the weapon keys' order (WEAPON_KEYS); i itself if he has no other
export function nextOwned(i, dir = 1) {
  const order = Object.values(WEAPON_KEYS).map(id => WEAPONS.findIndex(w => w.id === id)).filter(j => j >= 0);
  for (const j of WEAPONS.keys()) if (!order.includes(j)) order.push(j);   // any weapon without a key goes last
  const at = order.indexOf(i);
  for (let k = 1; k <= order.length; k++) { const j = order[(at + k * dir + order.length * k) % order.length]; if (WEAPONS[j].owned) return j; }
  return i;
}
