// Tree lines: a forest edge drawn along smooth lines, shared by the sketch-built east approach (levels/courtyard/east.js) and the
// layout compiler (world/layout/build.js). Two layers of undergrowth, two of crowns, trunks, branches and leaf clumps sticking out
// toward the open side, and an opaque dark wall at the back so nothing shows through.
import * as THREE from 'three';
import { M } from '../render/materials.js';
import { Batch } from './batch.js';

// a repeatable pseudo-random number in 0..1 for a place (and an optional channel k)
export const hash = (x, z, k = 0) => { const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };

// lines: polylines [[x, z], ...] in world metres along the forest's edge. o:
//   into(x, z, nx, nz, line): true when the normal (nx, nz) at (x, z) on that line points into the forest (else it is flipped);
//                            the normal offered is the piece's left-hand one, (-dz, dx) along the line's direction
//   heightAt(x, z): ground height under the edge (default 0)
//   skip(x, z): leave out the edge piece whose middle is here (default none)
//   clear(x, z): no whole trees and no trunks or branches here, e.g. right by a building (default none)
export function treeLines(lines, o) {
  const heightAt = o.heightAt || (() => 0), skip = o.skip || (() => false), clear = o.clear || (() => false);
  const cards = M.treeCards.map(() => new Batch());
  const L = { hedge: new Batch(), hedge2: new Batch(), crowns: new Batch(), crowns2: new Batch(), back: new Batch(), back2: new Batch(), wall: new Batch(), wallTop: new Batch(), trunks: new Batch(), branch: new Batch(), clump: new Batch() };
  for (const l of lines) {
    let s = 0;
    for (let k = 0; k < l.length - 1; k++) {
      const [ax, az] = l[k], [bx, bz] = l[k + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-4 || skip((ax + bx) / 2, (az + bz) / 2)) { s += len; continue; }
      let nx = -(bz - az) / len, nz = (bx - ax) / len;   // normal; flipped to point into the forest
      if (!o.into((ax + bx) / 2, (az + bz) / 2, nx, nz, l)) { nx = -nx; nz = -nz; }
      const ya = heightAt(ax, az), yb = heightAt(bx, bz), r = hash(Math.round(ax * 2), Math.round(az * 2));
      const layer = (bt, d, lo, hi, tile, vTop, uOff = 0) => {
        const u0 = s / tile + uOff, u1 = (s + len) / tile + uOff;
        bt.quad([ax + nx * d, ya + lo, az + nz * d], [bx + nx * d, yb + lo, bz + nz * d], [bx + nx * d, yb + hi, bz + nz * d], [ax + nx * d, ya + hi, az + nz * d], [[u0, 0], [u1, 0], [u1, vTop], [u0, vTop]]);
      };
      layer(L.hedge, 0.05, -0.3, 2.4 + r * 1.2, 1.8, 1.4);
      layer(L.hedge2, 0.7, -0.3, 3.4 + r, 2.4, 1.4, 0.37);
      // the upper forest: thick almost everywhere, thinner (lower, fewer layers) in a few short stretches
      const thin = hash(Math.round(ax / 6), Math.round(az / 6), 5) < 0.15, top = thin ? 0.7 : 1;
      layer(L.crowns, 0.45, 1.6, (9.5 + r * 2.5) * top, 4, 2);
      if (!thin) layer(L.crowns2, 1.0, 4, 13 + hash(ax, az, 7) * 3, 4.5, 2.5, 0.31);
      layer(L.back, 1.4, 3.5, (13 + hash(ax, az, 9) * 4) * top, 6, 1.4);
      if (!thin) layer(L.back2, 1.9, 6, 16 + hash(ax, az, 8) * 4, 7, 1.4, 0.53);
      layer(L.wall, 2.3, -0.5, 7.5, 4, 1);
      layer(L.wallTop, 2.25, 6.5, (13.5 + r * 2) * top, 5, 1.6);
      // now and then a whole tree of another kind stands in the hedge line, its crown above and in front of the rest
      const nT = Math.floor((s + len) / 4.5) - Math.floor(s / 4.5);
      for (let q = 0; q < nT; q++) {
        const t = (q + 0.5) / nT, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + (yb - ya) * t, h3 = hash(px, pz, 11);
        if (h3 > 0.7 || clear(px, pz)) continue;
        const kind = Math.floor(hash(px, pz, 12) * cards.length), w = 3.5 + hash(px, pz, 13) * 3, hgt = 6 + hash(px, pz, 14) * 5, d = 0.2 + h3 * 0.8;
        const cx = px + nx * d, cz = pz + nz * d, tx = (bx - ax) / len * w / 2, tz = (bz - az) / len * w / 2, ox = -nx * w * 0.35, oz = -nz * w * 0.35;
        const bt = cards[kind], y0 = py + 0.2;
        bt.quad([cx - tx, y0, cz - tz], [cx + tx, y0, cz + tz], [cx + tx, y0 + hgt, cz + tz], [cx - tx, y0 + hgt, cz - tz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        bt.quad([cx + nx * 0.6 - ox * 0, y0, cz + nz * 0.6], [cx + ox, y0, cz + oz], [cx + ox, y0 + hgt, cz + oz], [cx + nx * 0.6, y0 + hgt, cz + nz * 0.6], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
      // every ~0.7 m of edge: now and then a trunk, a branch or a clump of leaves reaching out of the hedge
      const n = Math.max(1, Math.round(len / 0.7));
      for (let q = 0; q < n; q++) {
        const t = (q + 0.5) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + (yb - ya) * t, h1 = clear(px, pz) ? 1 : hash(px, pz, 1), h2 = hash(px, pz, 2);
        if (h1 < 0.11) L.trunks.geo(new THREE.CylinderGeometry(0.13, 0.24, 8, 6, 1, true), px + nx * 0.95, py + 3.7, pz + nz * 0.95);
        else if (h1 < 0.42) {   // a branch: an upright card reaching out of the hedge, crossed by a second one tilted along the edge
          const out = 0.7 + h2 * 1.0, y0 = py + 0.3 + h2 * 1.9, hh = 0.9 + hash(px, pz, 3) * 0.8, ex = px - nx * out, ez = pz - nz * out, sx = px + nx * 0.4, sz = pz + nz * 0.4;
          L.branch.quad([sx, y0, sz], [ex, y0 - 0.15, ez], [ex, y0 + hh, ez], [sx, y0 + hh, sz], [[1, 0], [0, 0], [0, 1], [1, 1]]);   // picture flipped: its stem is on the right
          const tx = (bx - ax) / len * 0.5, tz = (bz - az) / len * 0.5, mx = (sx + ex) / 2, mz = (sz + ez) / 2;
          L.branch.quad([mx - tx, y0 + hh * 0.2, mz - tz], [mx + tx, y0 + hh * 0.2, mz + tz], [mx + tx - nx * 0.3, y0 + hh * 0.9, mz + tz - nz * 0.3], [mx - tx - nx * 0.3, y0 + hh * 0.9, mz - tz - nz * 0.3], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        } else if (h1 < 0.62) {   // a clump of leaves bulging out: two crossed cards
          const out = 0.5 + h2 * 0.7, y0 = py + h2 * 1.6, hh = 0.9 + h2 * 0.6, cx = px - nx * out * 0.5, cz = pz - nz * out * 0.5, tx = (bx - ax) / len * 0.6, tz = (bz - az) / len * 0.6;
          L.clump.quad([cx - tx, y0, cz - tz], [cx + tx, y0, cz + tz], [cx + tx, y0 + hh, cz + tz], [cx - tx, y0 + hh, cz - tz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
          L.clump.quad([px + nx * 0.3, y0, pz + nz * 0.3], [px - nx * out, y0, pz - nz * out], [px - nx * out, y0 + hh, pz - nz * out], [px + nx * 0.3, y0 + hh, pz + nz * 0.3], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        }
      }
      s += len;
    }
  }
  L.hedge.mesh(M.hedge, { shoot: true, wood: true }); L.hedge2.mesh(M.hedge, { shoot: true, wood: true });
  L.crowns.mesh(M.leaves); L.crowns2.mesh(M.leaves); L.back.mesh(M.foliage); L.back2.mesh(M.foliage);
  cards.forEach((b, k) => b.mesh(M.treeCards[k])); L.wall.mesh(M.forestBack, { shoot: true, wood: true }); L.wallTop.mesh(M.forestTop);
  L.trunks.mesh(M.bark, { shoot: true, wood: true }); L.branch.mesh(M.branch); L.clump.mesh(M.leafClump);
}
