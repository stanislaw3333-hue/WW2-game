// Health pickups (medkit, canteen): imported models a layout places (model point) whose name is a key of PICKUPS in core/config.js.
// Each gets a white disc with a red cross stuck on its surface (found with rays against the model), is not shootable, and is taken
// by player/pickup.js; resetPickups puts every one back when the level restarts (session.js).
import * as THREE from 'three';
import { shootables } from '../core/state.js';
import { PICKUPS } from '../core/config.js';
import { mat } from '../render/renderer.js';
import { placeModel } from './models.js';
import { PROPS } from '../models/props/index.js';

export const pickups = [];   // { name, def, x, y, z, g, taken }
export const isPickup = name => !!(PICKUPS[name] && PICKUPS[name].heal);

let crossMat = null;
function crossMaterial() {
  if (crossMat) return crossMat;
  const L = PICKUPS.crossLook, n = 32, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n), a = n * L.bar, b = n * 0.36;   // bar half width and half length (px)
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);   // fixed seed: the same worn picture every run
  const blot = Array.from({ length: 6 }, () => [rnd() * n, rnd() * n, 2 + rnd() * 5]);   // a few dark smudges
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x + 0.5 - n / 2, dy = y + 0.5 - n / 2, r = Math.hypot(dx, dy) / (n / 2), i = (y * n + x) * 4;
    if (r > 1) continue;   // outside the disc: transparent
    const red = (Math.abs(dx) < a && Math.abs(dy) < b) || (Math.abs(dy) < a && Math.abs(dx) < b);
    let k = 1 - L.grime * (0.45 * rnd() + 0.55 * r * r);   // speckle, darker towards the rim
    for (const [bx, by, br] of blot) { const d = Math.hypot(x - bx, y - by) / br; if (d < 1) k *= 1 - L.grime * 0.6 * (1 - d); }
    const col = red ? L.red : L.disc;
    img.data[i] = col[0] * k; img.data[i + 1] = col[1] * k; img.data[i + 2] = col[2] * k * 0.95; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return (crossMat = mat(t, { affine: 0, snap: false, decal: true }));
}

// the cross on side `deg` (about the vertical from the model's +Z) of group g, at share y of its height, size m across (model units)
const ray = new THREE.Raycaster(); ray.layers.enableAll();
function addCross(g, size3, cross, deg) {
  const a = deg * Math.PI / 180, d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), r = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
  const R = Math.hypot(size3[0], size3[2]) + 0.5, yh = size3[1] * cross.y, h = cross.size / 2;
  const q = g.quaternion.clone(), qi = q.clone().invert(), sc = g.scale.x, meshes = [];
  g.updateMatrixWorld(true); g.traverse(o => { if (o.isMesh) meshes.push(o); });
  let tmin = Infinity; const nrm = new THREE.Vector3();
  for (const [u, v] of [[0, 0], [-h, -h], [h, -h], [-h, h], [h, h]]) {   // the centre and the four corners: the disc sits on the outermost
    const o = new THREE.Vector3(0, yh + v, 0).addScaledVector(d, R).addScaledVector(r, u);
    ray.set(g.localToWorld(o), d.clone().negate().applyQuaternion(q)); ray.far = R * 2 * sc;
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) continue;
    tmin = Math.min(tmin, hit.distance / sc);
    if (hit.face) nrm.add(hit.face.normal.clone().transformDirection(hit.object.matrixWorld).applyQuaternion(qi));
  }
  if (tmin === Infinity) tmin = R - Math.abs(d.x * size3[0] + d.z * size3[2]) / 2;   // not in this build: the box face
  nrm.y = 0; if (nrm.lengthSq() < 1e-6 || nrm.normalize().dot(d) < 0.5) nrm.copy(d);   // stand upright, facing out
  const m = new THREE.Mesh(new THREE.PlaneGeometry(cross.size, cross.size), crossMaterial());
  m.position.set(0, yh, 0).addScaledVector(d, R - tmin + 0.004);
  m.lookAt(m.position.clone().add(nrm));
  g.add(m);
}

// a pickup at (x, y, z) turned rot (same arguments as placeModel)
export function placePickup(name, x, y, z, rot = 0, scale = 1) {
  const n = shootables.length, g = placeModel(name, x, y, z, rot, scale);
  if (!g) return null;
  shootables.length = n;   // bullets pass through pickups (they vanish when taken)
  const def = PICKUPS[name];
  if (def.cross) for (const s of def.cross.sides) addCross(g, PROPS[name].size, def.cross, s);
  pickups.push({ name, def, x, y, z, g, taken: false });
  return g;
}

export function takePickup(p) { p.taken = true; p.g.visible = false; }
export function resetPickups() { for (const p of pickups) { p.taken = false; p.g.visible = true; } }
