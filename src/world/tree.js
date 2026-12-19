// A single broadleaf tree, the courtyard kind cleaned up (TREE in core/config.js): a tapered bark trunk with a root flare, a few
// branches leaving it under the crown, and a crown of crossed upright foliage planes (an outer ring and a smaller, higher inner
// ring turned between them) so it looks full from every side. Each tree varies a little by its position (hash), so a row of them
// is not identical. The trunk blocks walking and bullets; the foliage does neither.
// Used by the courtyard (levels/courtyard/yard1.js) and by layout `tree` points (world/layout/build.js).
import * as THREE from 'three';
import { shootables } from '../core/state.js';
import { TREE } from '../core/config.js';
import { scene } from '../render/renderer.js';
import { M } from '../render/materials.js';
import { addBox, addCyl } from './geo.js';
import { Batch } from './batch.js';
import { hash } from './foliage.js';

// x, z: the foot of the trunk. o.height: m to the crown top (default TREE.height); o.rot: radians (turns the crown planes);
// o.bed: a square of bare earth round the foot (as in the courtyard)
export function placeTree(x, z, o = {}) {
  const T = TREE, H = o.height || T.height, s = H / T.height, rot = (o.rot || 0) + hash(x, z, 1) * 0.5;
  const v = k => 1 + (hash(x, z, k) * 2 - 1) * T.vary;   // this tree's own small variation (deterministic)
  if (o.bed) addBox(x, 0, z, T.bed * s, 0.18, T.bed * s, M.dirt, { solid: false });
  // trunk: root flare, then the tapered stem up into the crown
  const r = T.trunkR * s * v(2), trunkH = H * T.trunkH;
  addCyl(x, 0, z, r * 1.6, 0.4 * s, M.treeBark, { sides: 7, rTop: r, solid: false, wood: true });
  addCyl(x, 0, z, r, trunkH, M.treeBark, { sides: 7, rTop: r * 0.5, cr: r + 0.04, wood: true });
  // branches: thin tapered limbs leaving the trunk at crown base height, angled up and out
  for (let k = 0; k < T.branches; k++) {
    const a = rot + k * Math.PI * 2 / T.branches + hash(x, z, 10 + k) * 0.6, len = H * T.branchLen * v(20 + k), y0 = H * T.crown[0] * (0.85 + 0.3 * hash(x, z, 30 + k));
    const g = new THREE.CylinderGeometry(r * 0.18, r * 0.42, len, 5); g.translate(0, len / 2, 0);   // pivot at its root
    const m = new THREE.Mesh(g, M.treeBark);
    m.position.set(x, y0, z); m.rotation.set(0, a, -T.branchTilt, 'YXZ');   // leans away from the trunk along its own +x
    scene.add(m); shootables.push(m); m.userData.wood = true; m.userData.foliage = true;
  }
  // crown: an outer ring of crossed planes, and a narrower, higher inner ring turned between them
  const b = new Batch(), y0 = H * T.crown[0], y1 = H * T.crown[1];
  const ring = (n, half, lo, hi, turn) => {
    for (let k = 0; k < n; k++) {
      const a = rot + turn + k * Math.PI / n, c = Math.cos(a) * half * v(40 + k), sn = Math.sin(a) * half * v(40 + k), top = hi * v(50 + k);
      b.quad([x - c, lo, z - sn], [x + c, lo, z + sn], [x + c, top, z + sn], [x - c, top, z - sn], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  };
  ring(T.planes, H * T.halfW, y0, y1, 0);
  ring(T.inner, H * T.halfW * T.innerW, y0 + (y1 - y0) * 0.2, y1 + H * 0.06, Math.PI / (2 * T.planes));
  b.mesh(M.treeLeaf);
  return { x, z, r };
}
