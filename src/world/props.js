// Shared level helpers: the seeded RNG (call order is fixed: yard1, yard2, detail), crate shorthand.
import * as THREE from 'three';
import { rng } from '../textures.js';
import { M } from '../render/materials.js';
import { addBox } from './geo.js';
import { Batch } from './batch.js';
import { circles, surfaces } from '../core/state.js';
import SANDBAG from '../models/sandbag.json';   // three single sandbags (tools/bake_sandbag.py), long side along x, bottom at y = 0
import { bakedGeo } from '../render/baked.js';
import { cellChains } from './lines.js';
import { SANDBAG_WALL } from './layout/kinds.js';

export const R = rng(77);
// crates block only up to their top (a height-banded block: bodies and grenades above it pass), with a floor on top (surfaces)
const lid = (x, y, z, w, h, d) => surfaces.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y: y + h });
export const crate = (x, y, z, s, rot = 0, m = M.crate) => { lid(x, y, z, s, s, s); return addBox(x, y, z, s, s, s, m, { fit: true, rotY: rot, wood: true, band: true }); };
// long crate with the eagle stamp (the same picture on every face): 2.0 x 0.9 x 1.0 m, the size of the wide crate by the tower
export const crateLong = (x, y, z, rot = 0) => { lid(x, y, z, 2.0, 0.9, 1.0); return addBox(x, y, z, 2.0, 0.9, 1.0, M.crateWide, { fit: true, rotY: rot, wood: true, band: true }); };
// long ammo crate with the sheet crate_ammo_atlas.png laid out per face (pixel boxes of the 512 x 512 sheet): stencilled lid text on one long
// side, the eagle on the other, plain plank ends and top. 2.0 x 0.9 x 1.0 m.
const AT = { front: [62, 130, 330, 262], back: [62, 4, 330, 120], end: [0, 285, 135, 410], top: [140, 392, 405, 512] };
export function crateAmmo(x, y, z, rot = 0) {
  lid(x, y, z, 2.0, 0.9, 1.0);
  const m = addBox(x, y, z, 2.0, 0.9, 1.0, M.crateAmmo, { fit: true, rotY: rot, wood: true, band: true, seg: 100 });
  const uv = m.geometry.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; each face's 4 corners run top-left, top-right, bottom-left, bottom-right
  const face = (i, [x0, y0, x1, y1]) => {
    const u0 = x0 / 512, u1 = x1 / 512, v0 = 1 - y0 / 512, v1 = 1 - y1 / 512;
    uv.setXY(i * 4, u0, v0); uv.setXY(i * 4 + 1, u1, v0); uv.setXY(i * 4 + 2, u0, v1); uv.setXY(i * 4 + 3, u1, v1);
  };
  face(0, AT.end); face(1, AT.end); face(2, AT.top); face(3, AT.top); face(4, AT.front); face(5, AT.back);
  uv.needsUpdate = true;
  return m;
}
// grey cross-braced crate, the same picture on every side
export const crateX = (x, y, z, s, rot = 0) => crate(x, y, z, s, rot, M.crateX);

// a sandbag wall along a world polyline [[x, z], ...] (smoothed first): the baked bags (src/models/sandbag.json, tools/bake_sandbag.py)
// laid lengthwise in three rows, every other row shifted half a bag, each bag turned a little. Solid (a row of pillars along the line,
// which also gives the soldiers cover points), shootable.
// the sketch cells give a stair-stepped path: resample it every 0.4 m and relax it (each point moves toward the mean of its neighbours,
// the two ends stay put) so the stairs and corners become long arcs, semicircle-like for a U
function softPath(pts) {
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.4));
    for (let i = 1; i <= n; i++) out.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
  }
  for (let it = 0; it < 60; it++) for (let k = 1; k < out.length - 1; k++) {
    out[k] = [out[k][0] * 0.5 + (out[k - 1][0] + out[k + 1][0]) * 0.25, out[k][1] * 0.5 + (out[k - 1][1] + out[k + 1][1]) * 0.25];
  }
  return out;
}
const { bag: BAG, rows: ROWS } = SANDBAG_WALL;
export function sandbagWall(pts) {
  const line = pts.length > 2 ? softPath(pts) : pts, L = [0];
  for (let k = 1; k < line.length; k++) L.push(L[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
  const total = L[L.length - 1];
  const at = s => {   // point and direction at arc length s
    let k = 1; while (k < line.length - 1 && L[k] < s) k++;
    const [ax, az] = line[k - 1], [bx, bz] = line[k], t = (s - L[k - 1]) / Math.max(1e-6, L[k] - L[k - 1]);
    return [ax + (bx - ax) * t, az + (bz - az) * t, bx - ax, bz - az];
  };
  const b = new Batch();
  ROWS.forEach((y, r) => {
    // bags end to end, spread evenly over the wall's length; each row starts half a bag further in and has one bag fewer than the row
    // below, so every bag rests on two below it and the ends step down (no bag hangs over the end of the row beneath)
    const n = Math.round(total / BAG) - r, span = total - BAG * (1 + r);
    if (n < 1) return;
    for (let k = 0; k < n; k++) {
      const s = n === 1 ? total / 2 : BAG * (0.5 + r * 0.5) + k * span / (n - 1);
      const [x, z, dx, dz] = at(s), j = Math.sin(x * 12.9 + z * 78.2 + r * 3.1);
      b.geo(bakedGeo(SANDBAG.meshes[(k + r) % 3]).clone(), x, y, z, Math.atan2(-dz, dx) + j * 0.06);
    }
  });
  b.mesh(M.bag, { shoot: true, free: true });
  for (let s = 0.2; s <= total - 0.2 + 1e-6; s += 0.45) { const [x, z] = at(s); circles.push({ cx: x, cz: z, r: 0.3 }); }
}
// a sandbag wall through sketch cells [[x, z], ...] (each the 1 m square x..x+1, z..z+1): one smoothed wall per chain of cells
export function sandbagLine(cells) {
  for (const l of cellChains(cells)) sandbagWall(l.length > 1 ? l : [[l[0][0] - 0.45, l[0][1]], [l[0][0] + 0.45, l[0][1]]]);
}

// a round hay bale lying on its side (axis turned rot about the vertical)
export function roundBale(x, z, rot) {
  const b = new Batch();
  b.geo(new THREE.CylinderGeometry(0.62, 0.62, 1.15, 10), x, 0.62, z, rot, Math.PI / 2);
  b.mesh(M.hay, { shoot: true, free: true });
  circles.push({ cx: x, cz: z, r: 0.66 });
}
