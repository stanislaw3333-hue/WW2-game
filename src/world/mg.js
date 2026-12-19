// Machine guns standing in the level (MG in core/config.js): a layout's model point named after one (MG.guns: mg42, mg34) is built here
// from the gun's own baked model (tools/bake_guns.py, the one the viewmodel uses), not the imported prop: its bipod legs turned down
// and spread apart (MG.rest; carried, they stay folded), their feet at the point (y = the top of what it rests on), the muzzle the way the editor's turning dot points (the point's +Z), and the gun tipped about the feet until
// its stock rests on the floor below; when the floor is too far down for that (more than MG.rest.maxTilt nose up: on a crate or a sill),
// the stock rests on what the bipod stands on instead. A point with stock: 'ground' (bipod on a sandbag wall top) may tip as far as
// MG.rest.groundTilt, so its stock rests on the ground behind the wall. player/mg.js puts the player on it, or takes it away.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { MG } from '../core/config.js';
import { S, interactables } from '../core/state.js';
import { scene, mat } from '../render/renderer.js';
import { T } from '../render/materials.js';
import { addBaked, pivotGroup } from '../render/baked.js';
import { groundAt } from '../player/collide.js';
import { MG42_MODEL, MG34_MODEL, partsOf, mgDrum } from '../weapons/guns.js';

const MODELS = { mg42: MG42_MODEL, mg34: MG34_MODEL };
// every machine gun the layout placed: { def (MG.guns entry), model, g (its group, turned about the bipod's feet), gun (the gun's own
// group in it), yaw (the way it was set up, as player.yaw), hinge (the bipod's hinge, world, the gun turning about it while used),
// hingeGS (the same in gun space), floor (the floor behind it), spot (its interactable), mid (m from the feet back to the spot), taken,
// user (a soldier on it or going to it: enemies/mgman.js), heat / hot / shotT (MG.overheat) }
export const mounts = [];
export const isMG = name => !!MG.guns[name];
const mats = {};
const P = new V3();

// pid / label: the layout point's id and name (a soldier's `mount` finds his gun by them: enemies/mgman.js). Placed again (the level
// logic's show of a hidden one, after a hide or a restart: world/layout/build.js placeShape) the same gun comes back into the scene
export function placeMG(name, x, y, z, rot = 0, pid = null, label = null, stock = null) {
  const old = pid && mounts.find(m => m.id === pid);
  if (old) { scene.add(old.g); if (!interactables.includes(old.spot)) interactables.push(old.spot); return old.g; }
  const def = MG.guns[name], id = def.weapon, model = MODELS[id];
  const m = (mats[id] ||= mat(id === 'mg42' ? T.mg42Gun : T.mg34Gun, { affine: 0, snap: false, side: THREE.DoubleSide }));
  const yaw = rot + Math.PI;   // three.js turn of a gun whose muzzle is -Z: it then faces (-sin yaw, -cos yaw) = (sin rot, cos rot), as player.yaw
  const outer = new THREE.Group(); outer.position.set(x, y, z); outer.rotation.y = yaw; scene.add(outer);
  const tilt = new THREE.Group(); outer.add(tilt);   // nose up about the bipod's feet
  const gun = new THREE.Group(); tilt.add(gun);
  const parts = addBaked(model, gun, { body: m, bolt: m, mag: m, cover: m, bipodL: m, bipodR: m });
  mgDrum(gun, model, parts, id, (mats.mg42 ||= mat(T.mg42Gun, { affine: 0, snap: false, side: THREE.DoubleSide })));
  // the legs turn down about their hinge (folded they lie back along the barrel), then out to each side about the bore's line (the
  // left one to -x); each foot ends L m from the hinge, the pair standing `down` m under it
  const H = new V3().fromArray(model.pivots.bipod), legL = partsOf(model, parts, 'bipodL');
  legL[0].geometry.computeBoundingBox();
  const L = legL[0].geometry.boundingBox.max.z - H.z, a = MG.rest.legs, sp = MG.rest.spread, down = L * Math.sin(a) * Math.cos(sp);
  for (const [side, k] of [['bipodL', -1], ['bipodR', 1]]) {
    const g = pivotGroup(gun, partsOf(model, parts, side), model.pivots.bipod);
    g.rotation.order = 'ZYX'; g.rotation.set(a, 0, k * sp);   // down about x first, then out about the bore's line
  }
  const foot = new V3(H.x, H.y - down, H.z + L * Math.cos(a));
  gun.position.copy(foot).negate();
  // the stock's lowest point at its butt (the body's last 4 cm), from the feet: dy up, dz back
  const pos = partsOf(model, parts, 'body')[0].geometry.attributes.position;
  let zmax = -Infinity, ylow = Infinity;
  for (let i = 0; i < pos.count; i++) zmax = Math.max(zmax, pos.getZ(i));
  for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > zmax - 0.04) ylow = Math.min(ylow, pos.getY(i));
  const dy = ylow - foot.y, dz = zmax - foot.z, R = Math.hypot(dy, dz), phi = Math.atan2(dz, dy);
  // tipped by th (nose up) the butt is at height dy cos th - dz sin th and dz' = dy sin th + dz cos th back; it should rest on the floor
  // under it (found where it lands, twice over: the tilt moves it)
  const tiltTo = h => Math.acos(Math.max(-1, Math.min(1, h / R))) - phi;   // nose up so the butt is h below the feet
  let th = tiltTo(0), floor = groundAt(x, z, y);
  for (let k = 0; k < 3; k++) {
    const back = dy * Math.sin(th) + dz * Math.cos(th);
    floor = groundAt(x + Math.sin(yaw) * back, z + Math.cos(yaw) * back, y);
    th = tiltTo(floor - y);
    if (th > (stock === 'ground' ? MG.rest.groundTilt : MG.rest.maxTilt)) { th = tiltTo(0); break; }   // out of reach: on the top it stands on
  }
  th = Math.max(MG.rest.minTilt, th);
  tilt.rotation.x = th;
  // used from behind its grip: the spot is half way back to the butt, on the floor there
  const mid = (dy * Math.sin(th) + dz * Math.cos(th)) * 0.6;
  P.set(x + Math.sin(yaw) * mid, floor, z + Math.cos(yaw) * mid);
  const mt = { name, id: pid, label, def, model, g: outer, gun, mid, yaw, hinge: new V3(x, y + down, z), hingeGS: H, floor, taken: false };
  mt.spot = { x: P.x, y: P.y, z: P.z, action: 'mg', mg: mt, prompt: MG.prompt };
  interactables.push(mt.spot);
  mounts.push(mt);
  return outer;
}

// drawn at its place (on), or not (the player is on it, or it was taken)
export function showMount(mt, on) { mt.g.visible = on && !mt.taken; }
export function resetMounts() { for (const mt of mounts) { mt.taken = false; mt.g.visible = true; mt.user = null; mt.heat = 0; mt.hot = false; if (mt.flash) mt.flash.visible = false; aimMount(mt, mt.yaw); } }
// turned on its bipod's feet to face yaw (as player.yaw; a soldier on it, enemies/mgman.js)
export function aimMount(mt, yaw) { mt.g.rotation.y = yaw; }
// a little over its hinge (world): where a soldier on it sees from (enemies/mgman.js)
export function mgEye(mt, out) { out.x = mt.hinge.x; out.y = mt.hinge.y + 0.15; out.z = mt.hinge.z; return out; }

// ---- the barrel's heat (MG.overheat): each gun its own, used by the player (player/mg.js) or a soldier (enemies/mgman.js)
// one round fired: true when this one overheated it (no firing until it has cooled to 0)
export function heatMount(mt) {
  const O = MG.overheat;
  mt.heat = Math.min(1, (mt.heat || 0) + O.perShot); mt.shotT = S.time;
  if (mt.heat >= 1 && !mt.hot) { mt.hot = true; return true; }
  return false;
}
// once per frame: every gun cools, used or not
export function coolMounts(dt) {
  const O = MG.overheat;
  for (const h of mounts) {
    if (!h.heat || (!h.hot && S.time - (h.shotT ?? -99) < O.coolDelay)) continue;
    h.heat = Math.max(0, h.heat - dt * O.cool * (h.hot ? O.lockCool : 1));
    if (!h.heat) h.hot = false;
  }
}
