// A steel helmet knocked off by a round that glanced off it (player/shooting.js, ENEMY.helmetOff): the rig's helmet (and its emblems)
// is hidden and a plain copy of it, placed where it sat on his head, flies off along the shot, tumbling, bounces once and comes to
// rest on its rim or upside down. He fights on bare-headed (e.helmet false: his next head hit kills). A restart puts it back on.
import * as THREE from 'three';
import { V3, sstep } from '../core/util.js';
import { ENEMY } from '../core/config.js';
import { player } from '../core/state.js';
import { scene } from '../render/renderer.js';
import { SFX, heardFrom } from '../audio/audio.js';
import { groundAt } from '../player/collide.js';
import { setLook } from './rig.js';
import { clearLine } from './sight.js';

const rnd = ([a, b]) => a + Math.random() * (b - a), loose = [];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), corner = new V3();
const boxes = new WeakMap();   // the helmet geometry's box in rest space (shared by every soldier with that geometry)
const boxOf = g => boxes.get(g) || boxes.set(g, new THREE.Box3().setFromBufferAttribute(g.attributes.position)).get(g);

// knocks soldier e's helmet off (he has been posed this frame: the head bone is where he is drawn)
export function knockHelmet(e) {
  const r = e.rig, H = ENEMY.helmetOff;
  if (!e.helmet || e.helmLoose) return;
  e.helmet = false;
  // where the helmet is drawn: head bone (world) x its bone inverse (the rig is bound with an identity bind matrix, enemies/rig.js)
  const bi = r.skeleton.bones.indexOf(r.bones.Head);
  r.bones.Head.updateWorldMatrix(true, false);
  _m.multiplyMatrices(r.bones.Head.matrixWorld, r.skeleton.boneInverses[bi]);
  const box = boxOf(r.helmet.geometry), c = box.getCenter(new V3());
  // a pivot at the helmet's centre, so it tumbles about it; the meshes inside it offset back by the centre
  const pivot = new THREE.Group();
  _m.multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z)).decompose(pivot.position, pivot.quaternion, pivot.scale);
  for (const sm of [r.helmet, r.decal]) {
    if (!sm.visible) continue;
    const m = new THREE.Mesh(sm.geometry, sm.material); m.position.set(-c.x, -c.y, -c.z); pivot.add(m);
  }
  scene.add(pivot);
  setLook(r, { hat: 'none' });
  // away along the shot (e.hitX, e.hitZ: combat.js hitEnemy) and up; little sideways if a wall is close behind him
  const back = rnd(H.back), v = new V3(e.hitX * back + (Math.random() - 0.5) * 0.6, rnd(H.up), e.hitZ * back + (Math.random() - 0.5) * 0.6);
  const p = pivot.position;
  if (!clearLine(p.x, p.y, p.z, p.x + v.x * 0.8, p.y, p.z + v.z * 0.8)) { v.x *= 0.15; v.z *= 0.15; }
  // lying: on its rim (as worn), or upside down, turned any way, a little tilted
  const up = Math.random() < H.upsideDown, q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler((up ? Math.PI : 0) + (Math.random() - 0.5) * 0.25,
    Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.25, 'YXZ'));
  // how far below its centre it reaches lying like that: the lowest corner of its box
  let lo = Infinity;
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c).multiply(pivot.scale).applyQuaternion(q1);
    lo = Math.min(lo, corner.y);
  }
  e.helmLoose = { pivot, v, axis: new V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), spin: rnd(H.spin) * (Math.random() < 0.5 ? -1 : 1),
    q0: new THREE.Quaternion(), q1, lo: 0.003 - lo, floor: e.y || 0, t: 0, t0: 0, bounced: false, rest: false };
  loose.push(e.helmLoose);
}

// every loose helmet, every frame (enemies/ai.js)
export function tickHelmets(dt) {
  for (const L of loose) if (!L.rest) tickHelmet(L, dt);
}
function tickHelmet(L, dt) {
  const g = L.pivot, p = g.position;
  L.t += dt; L.v.y -= 9.8 * dt;
  p.addScaledVector(L.v, dt);
  if (!L.bounced) g.quaternion.premultiply(_q.setFromAxisAngle(L.axis, L.spin * dt));   // tumbling through the air
  else g.quaternion.slerpQuaternions(L.q0, L.q1, sstep(L.t0, L.t0 + 0.15, L.t));       // after the bounce it turns to how it will lie
  const restY = Math.max(groundAt(p.x, p.z, L.floor + 0.3), L.floor - 6) + L.lo;
  if (p.y > restY) return;
  p.y = restY;
  const dist = Math.hypot(p.x - player.x, p.y - player.y, p.z - player.z);
  if (!L.bounced) {   // first strike: a small bounce, and it settles the way it will lie
    L.bounced = true; L.v.y = -L.v.y * ENEMY.helmetOff.bounce; L.v.x *= 0.4; L.v.z *= 0.4;
    L.q0.copy(g.quaternion); L.t0 = L.t;
    heardFrom(p, () => SFX.grenadeDrop(dist, ENEMY.helmetOff.gain));   // the grenade's landing sound, quieter (ENEMY.helmetOff)
  } else { L.rest = true; g.quaternion.copy(L.q1); heardFrom(p, () => SFX.grenadeDrop(dist, ENEMY.helmetOff.gain * ENEMY.helmetOff.bounceGain)); }
}

// settles e's loose helmet at once (a loaded save: it lies where it would have landed)
export function landHelmet(e) {
  const L = e.helmLoose;
  for (let n = 0; n < 300 && L && !L.rest; n++) tickHelmet(L, 1 / 60);
}
// shown or hidden with him (out of the world: logic/world.js)
export function showHelmet(e, on) { if (e.helmLoose) e.helmLoose.pivot.visible = on; }
// a restart: the helmet back on his head (enemies/soldiers.js resetEnemy)
export function helmetBack(e) {
  if (e.helmLoose) {
    scene.remove(e.helmLoose.pivot); loose.splice(loose.indexOf(e.helmLoose), 1);
    e.helmLoose = null;
  }
  e.helmet = e.hat === 'helmet';
  if (e.rig.look.hat !== e.hat) setLook(e.rig, { hat: e.hat });
}
