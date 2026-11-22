// Imported models (tools/import_model.mjs -> src/models/props/): place any of them by name. A prop's materials are made on first use,
// one per picture (nearest filtering, no mipmaps, no vertex snap or affine warp: the model quality level, docs/baking.md). Collision:
// 'circles' a row of pillars along the footprint's longer side (turns with the model, and gives soldiers cover); 'walls' the wall
// lines the import cut through the model 1 m up (walk-in buildings, planes), as line walls up to its height; 'none'.
// Only models some layout places are in the bundle (PROPS[name].model); any other one shows as a grey box until the next build.
import * as THREE from 'three';
import { circles, segs, shootables } from '../core/state.js';
import { scene, mat } from '../render/renderer.js';
import { addBaked } from '../render/baked.js';
import { PROPS } from '../models/props/index.js';

export const MODEL_NAMES = Object.keys(PROPS);
const made = {};
function materials(name) {
  if (made[name]) return made[name];
  const P = PROPS[name], out = {};
  for (const [k, src] of Object.entries(P.tex)) {
    const t = new THREE.TextureLoader().load(src); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    out[k] = mat(t, { affine: 0, snap: false, side: P.alpha[k] ? THREE.DoubleSide : THREE.FrontSide });
  }
  return (made[name] = out);
}
let ghostMat = null;

// a prop at (x, y, z) turned rot about the vertical (its own +X, the longer side if it was imported along it, turns to (cos rot, -sin rot)),
// scaled; returns the group, or null for an unknown name
export function placeModel(name, x, y, z, rot = 0, scale = 1) {
  const P = PROPS[name];
  if (!P) { console.warn('placeModel: no imported model called', name); return null; }
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rot; g.scale.setScalar(scale); scene.add(g);
  const [sx, sy, sz] = P.size.map(v => v * scale);
  if (P.model) for (const m of addBaked(P.model, g, materials(name))) shootables.push(m);
  else {   // not in this build yet (no layout placed it when it was bundled): its size as a grey box
    ghostMat ||= new THREE.MeshBasicMaterial({ color: 0x777777, wireframe: true });
    const b = new THREE.Mesh(new THREE.BoxGeometry(...P.size), ghostMat); b.position.y = P.size[1] / 2; g.add(b);
  }
  if (P.collide === 'walls' && P.model?.walls) {
    const c = Math.cos(rot), s = Math.sin(rot), w = (px, pz) => [x + (px * c + pz * s) * scale, z + (-px * s + pz * c) * scale];
    for (const [ax, az, bx, bz] of P.model.walls) {
      const [a0, a1] = w(ax, az), [b0, b1] = w(bx, bz);
      segs.push({ ax: a0, az: a1, bx: b0, bz: b1, r: 0.05, y0: y, y1: y + sy });
    }
  } else if (P.collide !== 'none' && P.collide !== 'walls' && sy > 0.3 && y < 0.5) {
    const long = Math.max(sx, sz), r = Math.max(0.15, Math.min(sx, sz) / 2 * 0.9), ax = sx >= sz ? [Math.cos(rot), -Math.sin(rot)] : [Math.sin(rot), Math.cos(rot)];
    const n = Math.max(1, Math.ceil((long - 2 * r) / (r * 1.2)) + 1);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : -(long / 2 - r) + (long - 2 * r) * i / (n - 1);
      circles.push({ cx: x + ax[0] * t, cz: z + ax[1] * t, r });
    }
  }
  return g;
}
