// Post-and-rail fences along smooth lines, shared by the sketch-built east approach (levels/courtyard/east.js) and the layout
// compiler (world/layout/build.js): a post every ~2 m, two rails between posts, solid along the line (segs), an optional farm gate.
import * as THREE from 'three';
import { segs } from '../core/state.js';
import { M } from '../render/materials.js';
import { Batch } from './batch.js';
import { resample } from './lines.js';
import { hash } from './foliage.js';

// lines: polylines [[x, z], ...] (already smoothed). o:
//   snapTo: other lines (e.g. a forest edge) a fence end runs on to when within 3.5 m, so there is no gap to slip through;
//           the other fences in `lines` count too. Omit for fences that end where drawn.
//   gate: [x, z]: the span nearest this point (within 2.5 m) of the first fence that has one becomes a closed five-bar gate
export function fenceLines(lines, o = {}) {
  const b = new Batch(), gate = new Batch(), snapTo = o.snapTo || null;
  // the nearest point to (x, z), within 3.5 m, on a snapTo line or on another fence line (not `self`)
  const nearEdge = (x, z, self) => {
    let best = null, bd = 3.5;
    for (const l of [...snapTo, ...lines.filter(f => f !== self)]) for (let k = 0; k < l.length - 1; k++) {
      const [ax, az] = l[k], [bx, bz] = l[k + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(x - qx, z - qz);
      if (d < bd) { bd = d; best = [qx, qz]; }
    }
    return best;
  };
  let gateDone = !o.gate;
  for (const own of lines) {
    let line = own;
    if (snapTo) {
      const e0 = nearEdge(...line[0], own), e1 = nearEdge(...line[line.length - 1], own);
      if (e0) line = [e0, ...line];
      if (e1) line = [...line, e1];
    }
    const p = resample(line, 2.0);
    let gk = -1, gd = 2.5;
    if (!gateDone) for (let k = 0; k < p.length - 1; k++) { const d = Math.hypot((p[k][0] + p[k + 1][0]) / 2 - o.gate[0], (p[k][1] + p[k + 1][1]) / 2 - o.gate[1]); if (d < gd) { gd = d; gk = k; } }
    if (gk >= 0) gateDone = true;
    for (let k = 0; k < p.length; k++) {
      const [x, z] = p[k];
      b.geo(new THREE.BoxGeometry(0.13, 1.15, 0.13), x, 0.575, z, hash(x, z) * 0.4);
      if (k === p.length - 1) continue;
      const [x2, z2] = p[k + 1], len = Math.hypot(x2 - x, z2 - z), rot = Math.atan2(x2 - x, z2 - z);
      if (k === gk) {   // a closed five-bar farm gate between two stout posts, with a diagonal brace
        for (const [px, pz] of [[x, z], [x2, z2]]) gate.geo(new THREE.BoxGeometry(0.2, 1.45, 0.2), px, 0.725, pz);
        const mx = (x + x2) / 2, mz = (z + z2) / 2, gl = len - 0.25;
        for (let i = 0; i < 5; i++) gate.geo(new THREE.BoxGeometry(0.05, 0.09, gl), mx, 0.3 + i * 0.22, mz, rot);
        for (const s of [-1, 1]) gate.geo(new THREE.BoxGeometry(0.06, 1.0, 0.09), mx + Math.sin(rot) * s * gl / 2.1, 0.75, mz + Math.cos(rot) * s * gl / 2.1, rot);
        gate.geo(new THREE.BoxGeometry(0.05, 0.08, Math.hypot(gl, 0.88)), mx, 0.74, mz, rot, Math.atan2(0.88, gl));
      } else for (const y of [0.45, 0.92]) b.geo(new THREE.BoxGeometry(0.05, 0.11, len + 0.08), (x + x2) / 2, y, (z + z2) / 2, rot);
      segs.push({ ax: x, az: z, bx: x2, bz: z2, r: 0.08 });
    }
  }
  b.mesh(M.planks, { shoot: true, wood: true, free: true }); gate.mesh(M.planks, { shoot: true, wood: true, free: true });
}
