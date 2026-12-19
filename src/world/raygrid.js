// Ray casts against the level's shootable meshes through a flat grid: each mesh sits in the CELL m squares its bounds cover, and a ray
// only tests the meshes in the squares it passes over (a 2D walk from its start to its end), not every shootable in the level
// (a soldier's line of sight used to test them all: ~0.5 ms a ray on a big level). Same results as raycaster.intersectObjects(shootables).
// The grid is rebuilt when the shootables list changes (meshes are placed once; the in-game edit mode adds and removes them).
// Inside a mesh, a bounding-volume tree (three-mesh-bvh) finds the triangles a ray can hit: built with the grid for every shootable
// with more than BVH_MIN triangles (mesh raycasts everywhere use it: Mesh.prototype.raycast is the accelerated one).
import * as THREE from 'three';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const BVH_MIN = 48;
import { shootables } from '../core/state.js';
import { SOUND_THROUGH } from '../core/config.js';

const CELL = 8;
let cells = new Map(), built = { n: -1, first: null, last: null }, stamp = 0;
const box = new THREE.Box3();
const key = (i, k) => i * 100003 + k;

function rebuild() {
  cells = new Map();
  for (const m of shootables) {
    m.updateWorldMatrix(true, false);
    const g = m.geometry;
    if (!g.boundsTree && (g.index ? g.index.count : g.attributes.position.count) / 3 > BVH_MIN) g.computeBoundsTree();
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
    const i0 = Math.floor(box.min.x / CELL), i1 = Math.floor(box.max.x / CELL), k0 = Math.floor(box.min.z / CELL), k1 = Math.floor(box.max.z / CELL);
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      const c = key(i, k); let l = cells.get(c); if (!l) cells.set(c, l = []); l.push(m);
    }
  }
  built = { n: shootables.length, first: shootables[0], last: shootables[shootables.length - 1] };
}

const found = [];
// the shootable meshes in the squares along the ray from near to far (far capped at 400 m)
function candidates(ray, near, far) {
  if (shootables.length !== built.n || shootables[0] !== built.first || shootables[shootables.length - 1] !== built.last) rebuild();
  found.length = 0; stamp++;
  const o = ray.origin, d = ray.direction, len = Math.min(far, 400);
  const x0 = o.x + d.x * near, z0 = o.z + d.z * near, x1 = o.x + d.x * len, z1 = o.z + d.z * len;
  let i = Math.floor(x0 / CELL), k = Math.floor(z0 / CELL);
  const i1 = Math.floor(x1 / CELL), k1 = Math.floor(z1 / CELL), dx = x1 - x0, dz = z1 - z0;
  const si = Math.sign(dx), sk = Math.sign(dz);
  const tdx = dx ? Math.abs(CELL / dx) : Infinity, tdz = dz ? Math.abs(CELL / dz) : Infinity;
  let tx = dx ? ((si > 0 ? (i + 1) * CELL - x0 : x0 - i * CELL) / Math.abs(dx)) : Infinity;
  let tz = dz ? ((sk > 0 ? (k + 1) * CELL - z0 : z0 - k * CELL) / Math.abs(dz)) : Infinity;
  for (let guard = 0; guard < 4000; guard++) {
    const l = cells.get(key(i, k));
    if (l) for (const m of l) if (m.userData._ray !== stamp) { m.userData._ray = stamp; found.push(m); }
    if (i === i1 && k === k1) break;
    if (tx < tz) { tx += tdx; i += si; } else { tz += tdz; k += sk; }
  }
  return found;
}

// build the grid and the meshes' trees now (game.js, at load: ~0.1 s on a big level), not on the first shot or sight check
export function warmRayGrid() { rebuild(); }

// raycaster.intersectObjects(shootables + extra), sorted nearest first
export function castShootables(raycaster, extra = null) {
  const list = candidates(raycaster.ray, raycaster.near, raycaster.far);
  if (extra) list.push(...extra);
  return raycaster.intersectObjects(list, false);
}
// true when the ray hits nothing shootable between near and far
export function rayClear(raycaster) {
  return raycaster.intersectObjects(candidates(raycaster.ray, raycaster.near, raycaster.far), false).length === 0;
}

// how open the line from (ax, ay, az) to (bx, by, bz) is for sound: 1 clear, else the least open of what it goes through
// (SOUND_THROUGH: meshes tagged foliage; meshes tagged free, walls and props standing in the open, both by their height there (heightOpen);
// 0 anything else: a building). The first near m and the last 0.2 m left out (the sound's own thing, the one hearing it). Every sound
// tested for walls uses it
const soundRay = new THREE.Raycaster(), sa = new THREE.Vector3(), sd = new THREE.Vector3();
soundRay.layers.enableAll();   // (fog-culled walls still block)
const tallRay = new THREE.Raycaster(), ta = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
tallRay.layers.enableAll();
// a free-standing thing h hit (a wall, sandbags, a truck, a hedge, trees): how high it stands there, from its top (a ray down onto it
// alone) to the ground under the hit (the first other thing a ray down from it meets); short or less lets sound by, tall or more counts
// `block` open (SOUND_THROUGH.wall or .foliage)
function heightOpen(h, block) {
  const T = SOUND_THROUGH, p = h.point;
  ta.set(p.x - sd.x * 0.05, p.y + 12, p.z - sd.z * 0.05); tallRay.set(ta, DOWN); tallRay.near = 0; tallRay.far = 24;
  const top = tallRay.intersectObject(h.object, false)[0]?.point.y ?? p.y;
  ta.y = p.y; tallRay.set(ta, DOWN); tallRay.far = 12;
  const g = castShootables(tallRay).find(q => q.object !== h.object), high = top - (g ? g.point.y : p.y - T.tall);
  return high <= T.short ? 1 : high >= T.tall ? block : 1 - (1 - block) * (high - T.short) / (T.tall - T.short);
}
export function soundOpen(ax, ay, az, bx, by, bz, near = 0.3, log = null) {   // (log: an array the hits are listed into, ?test __g.sound)
  sa.set(ax, ay, az); sd.set(bx - ax, by - ay, bz - az);
  const len = sd.length(); if (len < Math.max(0.5, near + 0.25)) return 1;
  soundRay.set(sa, sd.divideScalar(len)); soundRay.near = near; soundRay.far = len - 0.2;
  const hits = castShootables(soundRay);
  let open = 1;
  for (const h of hits) {
    const u = h.object.userData, o = u.foliage ? heightOpen(h, SOUND_THROUGH.foliage) : u.free ? heightOpen(h, SOUND_THROUGH.wall) : 0;
    if (log) log.push({ at: h.point.toArray().map(v => +v.toFixed(2)), d: +h.distance.toFixed(1), tag: u.foliage ? 'foliage' : u.free ? 'free' : 'solid', open: +o.toFixed(2), mat: h.object.material?.name || '' });
    if (o < open) { open = o; if (!o && !log) break; }
  }
  return open;
}
