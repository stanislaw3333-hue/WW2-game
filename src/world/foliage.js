// Tree lines: a forest edge drawn along smooth lines, shared by the sketch-built east approach (levels/courtyard/east.js) and the
// layout compiler (world/layout/build.js). Two layers of undergrowth, two of crowns, trunks, branches and leaf clumps sticking out
// toward the open side, and an opaque dark wall at the back so nothing shows through.
import * as THREE from 'three';
import { M } from '../render/materials.js';
import { mat } from '../render/renderer.js';
import { Batch } from './batch.js';
import { TREE_EDGE } from '../core/config.js';

// a picture (a texture ID: render/materials.js M, from the texture library) as a double-sided cut-out material in a colour; null when
// this build lacks the picture (the MOH folder was missing): the caller falls back to its built-in material. No affine warp: these pictures sit on big cards, which would swim as the view turns
const picMats = new Map();
export function picMat(id, tint = [1, 1, 1]) {
  const key = id + '|' + tint.join();
  if (!picMats.has(key)) picMats.set(key, M[id]?.uniforms?.map ? mat(M[id].uniforms.map.value, { side: THREE.DoubleSide, tint, affine: 0 }) : null);
  return picMats.get(key);
}
export const picAspect = id => M[id]?.userData?.aspect || 1;   // its width / height

// a repeatable pseudo-random number in 0..1 for a place (and an optional channel k)
export const hash = (x, z, k = 0) => { const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };

// lines: polylines [[x, z], ...] in world metres along the forest's edge. o:
//   into(x, z, nx, nz, line): true when the normal (nx, nz) at (x, z) on that line points into the forest (else it is flipped);
//                            the normal offered is the piece's left-hand one, (-dz, dx) along the line's direction
//   heightAt(x, z): ground height under the edge (default 0)
//   skip(x, z): leave out the edge piece whose middle is here (default none)
//   clear(x, z): no whole trees and no trunks or branches here, e.g. right by a building (default none)
//   size(line): how tall that line's trees grow, a multiplier on every height (layout kinds.js FOREST_SIZES; default 1)
//   backRows(line): how many of the two tallest rows of trees behind the crowns it keeps (2 back, back2 / 1 back / 0 none; default TREE_EDGE.backRows)
//   style(line): its forest style (kinds.js FOREST_STYLES entry) or null for the built-in look: the layers take the style's pictures
//                (one picture high, so their ragged tops show), tinted; a picture this build lacks keeps the built-in one. A styled
//                line has no bare trunks, no branches and no dark silhouettes over its back wall
export function treeLines(lines, o) {
  const heightAt = o.heightAt || (() => 0), skip = o.skip || (() => false), clear = o.clear || (() => false);
  const cards = M.treeCards.map(() => new Batch());
  const L = { hedge: new Batch(), hedge2: new Batch(), crowns: new Batch(), crowns2: new Batch(), back: new Batch(), back2: new Batch(), wall: new Batch(), wallTop: new Batch(), trunks: new Batch(), branch: new Batch(), clump: new Batch() };
  const styled = new Map();   // material -> its batch, for the styled lines' pictures
  const sb = m => { if (!styled.has(m)) styled.set(m, new Batch()); return styled.get(m); };
  const pick = (list, h, tint) => { if (!list?.length) return null; const id = list[Math.floor(h * list.length) % list.length]; const m = picMat(id, tint); return m ? { m, id } : null; };
  for (const l of lines) {
    let s = 0;
    const K = o.size ? o.size(l) : 1;   // this line's tree height
    const St = o.style ? o.style(l) : null, tint = St?.tint || [1, 1, 1];
    const rows = o.backRows ? o.backRows(l) : TREE_EDGE.backRows;   // the tallest rows behind the crowns
    for (let k = 0; k < l.length - 1; k++) {
      const [ax, az] = l[k], [bx, bz] = l[k + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-4 || skip((ax + bx) / 2, (az + bz) / 2)) { s += len; continue; }
      let nx = -(bz - az) / len, nz = (bx - ax) / len;   // normal; flipped to point into the forest
      if (!o.into((ax + bx) / 2, (az + bz) / 2, nx, nz, l)) { nx = -nx; nz = -nz; }
      const ya = heightAt(ax, az), yb = heightAt(bx, bz), r = hash(Math.round(ax * 2), Math.round(az * 2));
      // one layer of the edge; with a style: picture `list` (picked per 6 m stretch, channel ch), one picture high, `nom` m its nominal height
      const layer = (bt, d, lo, hi, tile, vTop, uOff = 0, list = null, ch = 0, nom = 0) => {
        const P = St && list ? pick(list, hash(Math.round(ax / 6), Math.round(az / 6), 20 + ch), tint) : null;
        if (P) { bt = sb(P.m); vTop = 1; tile = Math.max(0.5, nom * K * picAspect(P.id)); }
        lo *= lo > 0 ? K : 1; hi *= K;
        const u0 = s / tile + uOff, u1 = (s + len) / tile + uOff;
        bt.quad([ax + nx * d, ya + lo, az + nz * d], [bx + nx * d, yb + lo, bz + nz * d], [bx + nx * d, yb + hi, bz + nz * d], [ax + nx * d, ya + hi, az + nz * d], [[u0, 0], [u1, 0], [u1, vTop], [u0, vTop]]);
      };
      layer(L.hedge, 0.05, -0.3, 2.4 + r * 1.2, 1.8, 1.4, 0, St?.under, 0, 3);
      layer(L.hedge2, 0.7, -0.3, 3.4 + r, 2.4, 1.4, 0.37, St?.under, 1, 3.8);
      // the upper forest: thick almost everywhere, thinner (lower, fewer layers) in a few short stretches
      const thin = hash(Math.round(ax / 6), Math.round(az / 6), 5) < 0.15, top = thin ? 0.7 : 1;
      layer(L.crowns, 0.45, 1.6, (9.5 + r * 2.5) * top, 4, TREE_EDGE.crownRepeat, 0, St?.crowns, 2, 9);
      if (!thin && TREE_EDGE.upperCrowns) layer(L.crowns2, 1.0, 4, 13 + hash(ax, az, 7) * 3, 4.5, 2.5, 0.31, St?.crowns, 3, 10);
      if (rows > 0) layer(L.back, 1.4, 3.5, (13 + hash(ax, az, 9) * 4) * top, 6, 1.4, 0, St?.back, 4, 11);
      if (!thin && rows > 1) layer(L.back2, 1.9, 6, 16 + hash(ax, az, 8) * 4, 7, 1.4, 0.53, St?.back, 5, 11);
      layer(L.wall, 2.3, -0.5, St ? 5 : TREE_EDGE.wall * top, 4, 1);   // (styled: lower, so its flat top stays under the treetops)
      if (!St && TREE_EDGE.silhouettes) layer(L.wallTop, 2.25, 6.5, (13.5 + r * 2) * top, 5, 1.6);   // (a style leaves out the near-black tree silhouettes over the back wall)
      // now and then a whole tree of another kind stands in the hedge line, its crown above and in front of the rest
      const nT = Math.floor((s + len) / 4.5) - Math.floor(s / 4.5);
      for (let q = 0; q < nT; q++) {
        const t = (q + 0.5) / nT, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + (yb - ya) * t, h3 = hash(px, pz, 11);
        if (h3 > 0.7 || clear(px, pz)) continue;
        const P = St && pick(St.cards, hash(px, pz, 12), tint);
        const kind = Math.floor(hash(px, pz, 12) * cards.length), w = (3.5 + hash(px, pz, 13) * 3) * Math.sqrt(K), hgt = (6 + hash(px, pz, 14) * 5) * K, d = 0.2 + h3 * 0.8;
        const cx = px + nx * d, cz = pz + nz * d, tx = (bx - ax) / len * w / 2, tz = (bz - az) / len * w / 2, ox = -nx * w * 0.35, oz = -nz * w * 0.35;
        const bt = P ? sb(P.m) : cards[kind], y0 = py + 0.2;
        bt.quad([cx - tx, y0, cz - tz], [cx + tx, y0, cz + tz], [cx + tx, y0 + hgt, cz + tz], [cx - tx, y0 + hgt, cz - tz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        bt.quad([cx + nx * 0.6 - ox * 0, y0, cz + nz * 0.6], [cx + ox, y0, cz + oz], [cx + ox, y0 + hgt, cz + oz], [cx + nx * 0.6, y0 + hgt, cz + nz * 0.6], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
      // every ~0.7 m of edge: now and then a trunk, a branch or a clump of leaves reaching out of the hedge
      const n = Math.max(1, Math.round(len / 0.7));
      for (let q = 0; q < n; q++) {
        const t = (q + 0.5) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + (yb - ya) * t, h1 = clear(px, pz) ? 1 : hash(px, pz, 1), h2 = hash(px, pz, 2);
        if (h1 < 0.11) { if (!St) L.trunks.geo(new THREE.CylinderGeometry(0.13, 0.24, 8 * K, 6, 1, true), px + nx * 0.95, py + 3.7 * K, pz + nz * 0.95); }   // (a style: no bare trunks)
        else if (h1 < 0.42) {   // a branch: an upright card reaching out of the hedge, crossed by a second one tilted along the edge (a style: none)
          if (St) continue;
          const out = 0.7 + h2 * 1.0, y0 = py + 0.3 + h2 * 1.9, hh = 0.9 + hash(px, pz, 3) * 0.8, ex = px - nx * out, ez = pz - nz * out, sx = px + nx * 0.4, sz = pz + nz * 0.4;
          L.branch.quad([sx, y0, sz], [ex, y0 - 0.15, ez], [ex, y0 + hh, ez], [sx, y0 + hh, sz], [[1, 0], [0, 0], [0, 1], [1, 1]]);   // picture flipped: its stem is on the right
          const tx = (bx - ax) / len * 0.5, tz = (bz - az) / len * 0.5, mx = (sx + ex) / 2, mz = (sz + ez) / 2;
          L.branch.quad([mx - tx, y0 + hh * 0.2, mz - tz], [mx + tx, y0 + hh * 0.2, mz + tz], [mx + tx - nx * 0.3, y0 + hh * 0.9, mz + tz - nz * 0.3], [mx - tx - nx * 0.3, y0 + hh * 0.9, mz - tz - nz * 0.3], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        } else if (h1 < 0.62) {   // a clump of leaves bulging out: two crossed cards
          const out = 0.5 + h2 * 0.7, y0 = py + h2 * 1.6, hh = 0.9 + h2 * 0.6, cx = px - nx * out * 0.5, cz = pz - nz * out * 0.5, tx = (bx - ax) / len * 0.6, tz = (bz - az) / len * 0.6;
          const P = St && pick(St.clump, hash(px, pz, 6), tint), cb = P ? sb(P.m) : L.clump;
          cb.quad([cx - tx, y0, cz - tz], [cx + tx, y0, cz + tz], [cx + tx, y0 + hh, cz + tz], [cx - tx, y0 + hh, cz - tz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
          cb.quad([px + nx * 0.3, y0, pz + nz * 0.3], [px - nx * out, y0, pz - nz * out], [px - nx * out, y0 + hh, pz - nz * out], [px + nx * 0.3, y0 + hh, pz + nz * 0.3], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        }
      }
      s += len;
    }
  }
  L.hedge.mesh(M.hedge, { shoot: true, wood: true, foliage: true }); L.hedge2.mesh(M.hedge, { shoot: true, wood: true, foliage: true });
  L.crowns.mesh(M.leaves); L.crowns2.mesh(M.leaves); L.back.mesh(M.foliage); L.back2.mesh(M.foliage);
  cards.forEach((b, k) => b.mesh(M.treeCards[k])); L.wall.mesh(M.forestBack, { shoot: true, wood: true, foliage: true }); L.wallTop.mesh(M.forestTop);
  L.trunks.mesh(M.bark, { shoot: true, wood: true, foliage: true }); L.branch.mesh(M.branch); L.clump.mesh(M.leafClump);
  for (const [m, b] of styled) b.mesh(m, { shoot: true, wood: true, foliage: true });   // (foliage: sound passes, world/flakgun.js)
}
