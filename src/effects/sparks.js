// Sparks flying out of a thing that breaks (a radio: logic/items.js effect sparks), from the sparks asset's picture (courtyard-assets
// models/Effects/sparks.zip: six white streaks side by side, effects/sparks.png). A fixed pool of streaks, each one of the six, glowing
// orange-yellow (added light), flying out with gravity, laid along the way it flies and fading out. SPARKS in core/config.js.
import * as THREE from 'three';
import { SPARKS } from '../core/config.js';
import { scene, camera } from '../render/renderer.js';
import { fileTex, useTex } from '../render/tex.js';
import SHEET from './sparks.png';

const tex = useTex(fileTex(SHEET, {}, true));   // (drawn outside mat(): loaded here, render/tex.js)
const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffb050, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
// one quad per streak of the picture (1 x 1, the streak upright), so a spark picks its look without its own texture
const GEOS = Array.from({ length: 6 }, (_, i) => {
  const g = new THREE.PlaneGeometry(0.35, 1), uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 6);
  return g;
});
const pool = [];
for (let i = 0; i < 90; i++) {
  const m = new THREE.Mesh(GEOS[i % 6], mat.clone()); m.visible = false; m.frustumCulled = false; scene.add(m);
  pool.push({ m, v: new THREE.Vector3(), life: 0, t0: 1 });
}
let next = 0;
const rnd = ([a, b]) => a + Math.random() * (b - a);
const emitters = [];   // { p, t (s left), gap }

// n sparks from p (V3) at once
export function sparkBurst(p, n = SPARKS.n) {
  for (let i = 0; i < n; i++) {
    const q = pool[next++ % pool.length], a = Math.random() * Math.PI * 2, up = 0.2 + Math.random() * 0.9, sp = rnd(SPARKS.speed);
    q.v.set(Math.cos(a) * (1 - up * 0.5), up, Math.sin(a) * (1 - up * 0.5)).normalize().multiplyScalar(sp);
    q.m.position.copy(p); q.life = q.t0 = rnd(SPARKS.life); q.m.visible = true;
    q.m.scale.setScalar(SPARKS.size * (0.6 + Math.random() * 0.8));
  }
}
// n sparks shot out of p along dir (a unit V3), each up to o.cone rad off it, at o.speed m/s, living o.life s, o.size big (the ray gun:
// RAYGUN, player/shooting.js)
export function sparkJet(p, dir, n, o) {
  for (let i = 0; i < n; i++) {
    const q = pool[next++ % pool.length], c = o.cone;
    q.v.set(dir.x + (Math.random() * 2 - 1) * c, dir.y + (Math.random() * 2 - 1) * c, dir.z + (Math.random() * 2 - 1) * c).normalize().multiplyScalar(rnd(o.speed));
    q.m.position.copy(p).addScaledVector(q.v, Math.random() * 0.015);   // spread a little along the way, not all from one point
    q.life = q.t0 = rnd(o.life); q.m.visible = true;
    q.m.scale.setScalar(o.size * (0.6 + Math.random() * 0.8));
  }
}
// sparks flying from p for t s (a burst of SPARKS.first at once, then one every SPARKS.gap s)
export function sparksAt(p, t = SPARKS.t) {
  sparkBurst(p, SPARKS.first);
  emitters.push({ p: p.clone(), t, gap: 0 });
}
const _d = new THREE.Vector3(), _q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
// every frame (world/update.js)
export function updateSparks(dt) {
  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i];
    if ((e.t -= dt) <= 0) { emitters.splice(i, 1); continue; }
    if ((e.gap -= dt) <= 0) { e.gap = SPARKS.gap * (0.5 + Math.random()); sparkBurst(e.p, 1 + (Math.random() * SPARKS.n * Math.min(1, e.t) | 0)); }
  }
  for (const q of pool) {
    if (q.life <= 0) continue;
    q.life -= dt; q.v.y -= 9.8 * dt; q.v.multiplyScalar(1 - dt * 0.8);
    q.m.position.addScaledVector(q.v, dt);
    if (q.life <= 0 || q.m.position.y < 0.01) { q.m.visible = false; q.life = 0; continue; }
    // facing the camera, its streak along the way it flies (on screen)
    q.m.quaternion.copy(camera.quaternion);
    _d.copy(q.v).applyQuaternion(_q.copy(camera.quaternion).invert());
    q.m.rotateOnAxis(Z, Math.atan2(_d.y, _d.x) - Math.PI / 2);
    const k = q.life / q.t0; q.m.material.opacity = k; q.m.material.color.setRGB(1, 0.55 + 0.35 * k, 0.2 + 0.3 * k * k);
  }
}
// a run starts over: none flying
export function clearSparks() { emitters.length = 0; for (const q of pool) { q.life = 0; q.m.visible = false; } }
