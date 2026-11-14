// East approach, built from the level sketch (sketch.js, exported by tools/sketch_map.mjs): the player starts at the far end of a
// forest track by the cobbled main road, follows the track west past the ruined farmhouse (farmhouse.js), crosses the field by the
// pond and goes through the passage in the stable into the manor yard.
// The sketch is read cell by cell, then reworked before building:
//   - dirt tracks are widened into the forest (each to about three times its drawn width), the main road to three times its width;
//   - stair-step diagonals are smoothed: tree lines, ground edges, the pond and fences follow smooth lines (world/lines.js),
//     and so does their collision (segs: player/collide.js);
//   - the first stretch of track from the start runs in a valley: dirt banks rise either side with the forest on top.
// Props are placed by hand at fixed positions (no R).
import * as THREE from 'three';
import { blockGrid, circles, boxes, segs } from '../../core/state.js';
import { M } from '../../render/materials.js';
import { addBox, DECO } from '../../world/geo.js';
import { sandbagWall } from '../../world/props.js';
import { placeProp } from '../../world/vehicles.js';
import { Batch } from '../../world/batch.js';
import { contours, fills, sample, chaikin, resample, cellChains } from '../../world/lines.js';
import { grid } from './sketch.js';

const EAST_X = 26;                                     // cells from here east are built from the sketch (west of it: the stable and the yards)
const HOUSE = { x0: 51, x1: 64, z0: -36, z1: -27 };    // farmhouse cells (farmhouse.js builds them)
const ROAD_X = 140;                                    // cobbles east of this are the main road: seen, never entered
const ROAD_WIDEN = [5, 10];                            // the road is copied this far east (5 m drawn -> 15 m)
const TRACK_WIDEN_MAX = 4;                             // a track widens by its own width on each side, at most this many cells
// the valley: tracks east of x VX0 and north of z VZ1 run between banks (full height from VX0 + 4 / VZ1 - 4, fading out toward VX1)
const VX0 = 124, VX1 = 149, VZ1 = -27, BANK_H = 2.2, BANK_RUN = 2.6;
// the main road runs on out of sight: straight north to the window's edge, and south it bends away east behind the trees
const ROAD = { x0: 150, x1: 165, bendZ: -18, bend: 0.045 };   // drawn road (after widening) x0..x1; south of bendZ its middle moves east by bend * dz^2
const GATE = [52.5, -22.5];                            // a closed farm gate in the fence outside the farmhouse (nearest fence span)
const X0 = 14, X1 = 232, Z0 = -200, Z1 = 22;           // the cell window built here (wide enough for the road to run out of sight)
const W = X1 - X0 + 1, H = Z1 - Z0 + 1;
const hash = (x, z, k = 0) => { const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
const sst = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const inHouse = (x, z) => x >= HOUSE.x0 && x <= HOUSE.x1 && z >= HOUSE.z0 && z <= HOUSE.z1;
const nearHouse = (x, z) => x > HOUSE.x0 - 1.5 && x < HOUSE.x1 + 2.5 && z > HOUSE.z0 - 1.5 && z < HOUSE.z1 + 2.5;   // world point within 1.5 m of the farmhouse

// ------------------------------------------------------------------ the reworked cell map
const C = new Array(W * H).fill('.');
const id = (x, z) => (z - Z0) * W + (x - X0);
const at = (x, z) => (x < X0 || x > X1 || z < Z0 || z > Z1) ? '.' : C[id(x, z)];
const set = (x, z, c) => { if (x >= X0 && x <= X1 && z >= Z0 && z <= Z1) C[id(x, z)] = c; };
const isTree = (x, z) => x >= EAST_X && !inHouse(x, z) && (at(x, z) === '.' || at(x, z) === 'h');
{
  const G = grid[0];
  G.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) set(G.x0 + i, G.z0 + j, 'vpe'.includes(r[i]) && G.x0 + i >= EAST_X ? 'd' : r[i]); });   // sandbag and marker squares on the track count as track
  // the main road: copied east so it is three times as wide
  const road = [];
  for (let z = Z0; z <= Z1; z++) for (let x = ROAD_X; x <= X1; x++) if (at(x, z) === 'c') road.push([x, z]);
  for (const [x, z] of road) for (const k of ROAD_WIDEN) if (isTree(x + k, z)) set(x + k, z, 'c');
  let rz0 = 0, rz1 = -1e9;
  for (const [, z] of road) { rz0 = Math.min(rz0, z); rz1 = Math.max(rz1, z); }
  for (let z = Z0; z < rz0; z++) for (let x = ROAD.x0; x < ROAD.x1; x++) set(x, z, 'c');   // on north to the edge
  for (let z = ROAD.bendZ; z <= Z1; z++) {   // and south, bending east
    const dz = z + 0.5 - ROAD.bendZ, mid = (ROAD.x0 + ROAD.x1) / 2 + ROAD.bend * dz * dz, half = (ROAD.x1 - ROAD.x0) / 2 * Math.hypot(1, 2 * ROAD.bend * dz);
    for (let x = Math.floor(mid - half); x < mid + half; x++) if (isTree(x, z) || at(x, z) === 'c') set(x, z, 'c');
  }
  // tracks: each track cell spreads into the forest by the track's own width there (its shorter run across), so a track ends up about
  // three times as wide. Fields, fences, the farmhouse and the road are left as drawn.
  const isD = (x, z) => at(x, z) === 'd', grow = [];
  // a widened cell right next to a field (grass, crops, crater, pond) becomes fence instead of track, so the field stays closed off
  const field = (x, z) => 'gmas'.includes(at(x, z));
  for (let z = Z0; z <= Z1; z++) for (let x = EAST_X; x <= X1; x++) {
    if (!isD(x, z)) continue;
    let a = x, b = x, c = z, d = z;
    while (isD(a - 1, z)) a--; while (isD(b + 1, z)) b++; while (isD(x, c - 1)) c--; while (isD(x, d + 1)) d++;
    const r = Math.min(TRACK_WIDEN_MAX, b - a + 1, d - c + 1);
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r + 0.5 && isTree(x + dx, z + dz)) grow.push([x + dx, z + dz]);
  }
  const fence = grow.filter(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dz]) => field(x + dx, z + dz)));
  for (const [x, z] of grow) set(x, z, 'd');
  for (const [x, z] of fence) set(x, z, 'f');
}

// distance (m) from each cell to the nearest open (not forest) cell: two-pass chamfer
const D = new Float32Array(W * H);
{
  for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) D[id(x, z)] = isTree(x, z) ? 1e4 : 0;
  const pass = (xs, zs, nb) => { for (const z of zs) for (const x of xs) { const k = id(x, z); for (const [dx, dz, w] of nb) { const n = at(x + dx, z + dz) === undefined ? 1e4 : (x + dx < X0 || x + dx > X1 || z + dz < Z0 || z + dz > Z1 ? 1e4 : D[id(x + dx, z + dz)]); if (n + w < D[k]) D[k] = n + w; } } };
  const xsF = [...Array(W).keys()].map(i => X0 + i), zsF = [...Array(H).keys()].map(j => Z0 + j);
  pass(xsF, zsF, [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]);
  pass([...xsF].reverse(), [...zsF].reverse(), [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]]);
}
// how much of the valley applies here (0 outside .. 1 inside), and the forest's edge distance there (1 = the track edge, 4 = up the bank)
const valley = (x, z) => sst(VX0, VX0 + 4, x) * sst(VZ1, VZ1 - 4, z) * sst(VX1 + 1, VX1 - 2, x);
const edgeK = (x, z) => 1 + 3 * valley(x, z);

// corner fields (index space: corner (i, j) is world (X0 + i, Z0 + j))
const corner = fn => {
  const f = new Float32Array((W + 1) * (H + 1));
  for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
    let s = 0;
    for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) s += fn(X0 + a, Z0 + b);
    f[j * (W + 1) + i] = s / 4;
  }
  return f;
};
const toWorld = ([i, j]) => [X0 + i, Z0 + j];

export function buildEast() {
  const blockF = corner((x, z) => x < EAST_X ? 0 : (x > X1 || z < Z0 || z > Z1) ? 1 : isTree(x, z) ? 1 : 0);   // west of EAST_X: the stable and yards, never forest
  // (west of EAST_X counts as forest here, so no tree line faces the stable and the yards)
  const wallF = corner((x, z) => (x < EAST_X || x > X1 || z < Z0 || z > Z1) ? 1 : (isTree(x, z) && D[id(x, z)] >= edgeK(x + 0.5, z + 0.5) - 0.01) ? 1 : 0);
  // bank height at corners: rises from 0 at the track edge to BANK_H, scaled by how much of the valley applies
  const bankF = new Float32Array((W + 1) * (H + 1));
  for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
    let d = 1e4;
    for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { const x = X0 + a, z = Z0 + b; if (x >= X0 && x <= X1 && z >= Z0 && z <= Z1) d = Math.min(d, D[id(x, z)]); }
    bankF[j * (W + 1) + i] = BANK_H * valley(X0 + i, Z0 + j) * sst(0, BANK_RUN, Math.min(d, 20));
  }
  const bankAt = (x, z) => sample(bankF, W, H, x - X0, z - Z0);

  // --- collision: the forest edge as smooth lines; the road's cells stay blocked whole
  const edges = contours(blockF, W, H, 0.4).map(l => chaikin(l.map(toWorld), 2));
  for (const l of edges) for (let k = 0; k < l.length - 1; k++) segs.push({ ax: l[k][0], az: l[k][1], bx: l[k + 1][0], bz: l[k + 1][1], r: 0.05 });
  Object.assign(blockGrid, { x0: X0, z0: Z0, w: W, h: H, cells: new Uint8Array(W * H) });
  for (let z = Z0; z <= Z1; z++) for (let x = ROAD_X; x <= X1; x++) if (at(x, z) === 'c') blockGrid.cells[id(x, z)] = 1;

  // --- ground: grass everywhere, then smooth-edged areas of forest floor, dirt, track, cobbles, the dark road and water on top
  {
    const b = new Batch();
    for (let z = Z0 - 8; z < Z1 + 4; z += 4) for (let x = 24; x < X1 + 12; x += 4) b.floor(x, z, 4, -0.01, 4);
    b.mesh(M.grass, { shoot: true });
  }
  const KEY = (x, z) => {
    if (x < EAST_X) return '';
    if (isTree(x, z)) return 'forestFloor';
    if (inHouse(x, z)) return '';   // the farmhouse lays its own floor
    const c = at(x, z);
    return c === 'd' ? 'ruts' : c === 'c' ? (x >= ROAD_X ? 'roadDark' : 'cobble') : c === 'a' ? 'water' : (c === 'm' || c === 's') ? 'dirt' : '';
  };
  for (const [k, y, tile, mk = k, asp = 1] of [['forestFloor', 0.004, 3], ['dirt', 0.008, 2.5], ['ruts', 0.012, 3, 'trackDirt'], ['cobble', 0.012, 2.5], ['roadDark', 0.012, 3], ['water', 0.03, 3]]) {
    const f = corner((x, z) => KEY(x, z) === k ? 1 : 0), b = new Batch();
    fills(f, W, H, 0.5, poly => {
      const p = poly.map(toWorld);
      const uv = q => [q[0] / tile / asp, -q[1] / tile];
      for (let n = 1; n < p.length - 1; n++) b.quad([p[0][0], y, p[0][1]], [p[n + 1][0], y, p[n + 1][1]], [p[n][0], y, p[n][1]], [p[n][0], y, p[n][1]], [uv(p[0]), uv(p[n + 1]), uv(p[n]), uv(p[n])]);
    });
    b.mesh(M[mk], { shoot: true });
  }

  // --- valley banks: a height field over the forest cells by the valley's tracks
  {
    const b = new Batch(), T3 = 3;
    // texture coordinates run along the ground plus along the slope (the height is added in the slope's direction), so steep sides stay unstretched
    const uvAt = (x, z, h) => {
      const gx = bankAt(x + 0.5, z) - bankAt(x - 0.5, z), gz = bankAt(x, z + 0.5) - bankAt(x, z - 0.5), g = Math.hypot(gx, gz);
      return g < 1e-3 ? [x / T3, -z / T3] : [(x + h * gx / g) / T3, (-z - h * gz / g) / T3];
    };
    for (let z = Z0; z < Z1; z++) for (let x = X0; x < X1; x++) {
      const i = x - X0, j = z - Z0, h = [bankF[j * (W + 1) + i], bankF[j * (W + 1) + i + 1], bankF[(j + 1) * (W + 1) + i + 1], bankF[(j + 1) * (W + 1) + i]];
      if (Math.max(...h) < 0.02) continue;
      b.quad([x, h[3] + 0.02, z + 1], [x + 1, h[2] + 0.02, z + 1], [x + 1, h[1] + 0.02, z], [x, h[0] + 0.02, z],
        [uvAt(x, z + 1, h[3]), uvAt(x + 1, z + 1, h[2]), uvAt(x + 1, z, h[1]), uvAt(x, z, h[0])]);
    }
    b.mesh(M.bankDirt, { shoot: true });
  }

  // --- tree lines along the smoothed forest edge (on top of the banks in the valley): two layers of undergrowth, two of crowns,
  // trunks, branches and leaf clumps sticking out toward the open side, and an opaque dark wall at the back so nothing shows through
  {
    const cards = M.treeCards.map(() => new Batch());
    const L = { hedge: new Batch(), hedge2: new Batch(), crowns: new Batch(), crowns2: new Batch(), back: new Batch(), back2: new Batch(), wall: new Batch(), wallTop: new Batch(), trunks: new Batch(), branch: new Batch(), clump: new Batch() };
    const lines = contours(wallF, W, H, 0.4).map(l => chaikin(l.map(toWorld), 2));
    const into = (x, z, nx, nz) => sample(wallF, W, H, x + nx * 0.7 - X0, z + nz * 0.7 - Z0) >= sample(wallF, W, H, x - nx * 0.7 - X0, z - nz * 0.7 - Z0);
    for (const l of lines) {
      let s = 0;
      for (let k = 0; k < l.length - 1; k++) {
        const [ax, az] = l[k], [bx, bz] = l[k + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-4 || (ax + bx) / 2 < EAST_X + 0.3) { s += len; continue; }
        let nx = -(bz - az) / len, nz = (bx - ax) / len;   // normal; flipped to point into the forest
        if (!into((ax + bx) / 2, (az + bz) / 2, nx, nz)) { nx = -nx; nz = -nz; }
        const ya = bankAt(ax, az), yb = bankAt(bx, bz), r = hash(Math.round(ax * 2), Math.round(az * 2));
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
          if (h3 > 0.7 || nearHouse(px, pz)) continue;
          const kind = Math.floor(hash(px, pz, 12) * cards.length), w = 3.5 + hash(px, pz, 13) * 3, hgt = 6 + hash(px, pz, 14) * 5, d = 0.2 + h3 * 0.8;
          const cx = px + nx * d, cz = pz + nz * d, tx = (bx - ax) / len * w / 2, tz = (bz - az) / len * w / 2, ox = -nx * w * 0.35, oz = -nz * w * 0.35;
          const bt = cards[kind], y0 = py + 0.2;
          bt.quad([cx - tx, y0, cz - tz], [cx + tx, y0, cz + tz], [cx + tx, y0 + hgt, cz + tz], [cx - tx, y0 + hgt, cz - tz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
          bt.quad([cx + nx * 0.6 - ox * 0, y0, cz + nz * 0.6], [cx + ox, y0, cz + oz], [cx + ox, y0 + hgt, cz + oz], [cx + nx * 0.6, y0 + hgt, cz + nz * 0.6], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        }
        // every ~0.7 m of edge: now and then a trunk, a branch or a clump of leaves reaching out of the hedge
        const n = Math.max(1, Math.round(len / 0.7));
        for (let q = 0; q < n; q++) {
          const t = (q + 0.5) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + (yb - ya) * t, h1 = nearHouse(px, pz) ? 1 : hash(px, pz, 1), h2 = hash(px, pz, 2);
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

  // --- fences: smoothed lines through the fence cells, a post every ~2 m, two rails between posts; solid along the line
  {
    const cells = [];
    for (let z = Z0; z <= Z1; z++) for (let x = EAST_X; x <= X1; x++) if (at(x, z) === 'f') cells.push([x, z]);
    const b = new Batch(), gate = new Batch();
    // the nearest point to (x, z), within 3.5 m, on the forest edge or on another fence line (not `self`)
    // short stray pieces (a couple of cells left where the widened track meets a field) are dropped: they doubled the main fence or hung loose
    const pathLen = l => l.reduce((t, p, k) => k ? t + Math.hypot(p[0] - l[k - 1][0], p[1] - l[k - 1][1]) : 0, 0);
    const fenceLines = cellChains(cells).filter(c => c.length >= 2).map(c => chaikin(c, 3)).filter(l => pathLen(l) >= 4);
    const nearEdge = (x, z, self) => {
      let best = null, bd = 3.5;
      for (const l of [...edges, ...fenceLines.filter(f => f !== self)]) for (let k = 0; k < l.length - 1; k++) {
        const [ax, az] = l[k], [bx, bz] = l[k + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(x - qx, z - qz);
        if (d < bd) { bd = d; best = [qx, qz]; }
      }
      return best;
    };
    let gateDone = false;
    for (const own of fenceLines) {
      let line = own;
      // run each end on to the forest edge or the next fence, so there is no gap the player could slip through
      const e0 = nearEdge(...line[0], own), e1 = nearEdge(...line[line.length - 1], own);
      if (e0) line = [e0, ...line];
      if (e1) line = [...line, e1];
      const p = resample(line, 2.0);
      // the span nearest GATE becomes the gate
      let gk = -1, gd = 2.5;
      if (!gateDone) for (let k = 0; k < p.length - 1; k++) { const d = Math.hypot((p[k][0] + p[k + 1][0]) / 2 - GATE[0], (p[k][1] + p[k + 1][1]) / 2 - GATE[1]); if (d < gd) { gd = d; gk = k; } }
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
    b.mesh(M.planks, { shoot: true, wood: true }); gate.mesh(M.planks, { shoot: true, wood: true });
  }

  // --- pond: smooth bank (solid), reeds along it; crops in their rows
  {
    const pondF = corner((x, z) => at(x, z) === 'a' ? 1 : 0), reeds = new Batch(), crops = new Batch();
    for (const l of contours(pondF, W, H, 0.5).map(q => chaikin(q.map(toWorld), 2))) {
      for (let k = 0; k < l.length - 1; k++) segs.push({ ax: l[k][0], az: l[k][1], bx: l[k + 1][0], bz: l[k + 1][1], r: 0.25 });
      for (const [x, z] of resample(l, 0.6)) {
        const a = hash(x, z) * Math.PI, c = Math.cos(a) * 0.55, s = Math.sin(a) * 0.55, h = 1.2 + hash(x, z, 4) * 0.6;
        reeds.wall(x - c, z - s, x + c, z + s, 0, h, 0, 1); reeds.wall(x + s, z - c, x - s, z + c, 0, h, 0, 1);
      }
    }
    for (let z = Z0; z <= Z1; z++) for (let x = EAST_X; x <= X1; x++) {
      if (at(x, z) !== 'm') continue;
      const a = hash(x, z, 1) * Math.PI, c = Math.cos(a) * 0.58, s = Math.sin(a) * 0.58, cx = x + 0.5, cz = z + 0.5, h = 0.9 + hash(x, z, 2) * 0.35;
      crops.wall(cx - c, cz - s, cx + c, cz + s, 0, h, 0, 1); crops.wall(cx + s, cz - c, cx - s, cz + c, 0, h, 0, 1);
    }
    reeds.mesh(M.reeds); crops.mesh(M.wheat);
  }

  // --- shell craters: one scorched crater over each group of crater cells
  {
    const seen = new Set();
    for (let z = Z0; z <= Z1; z++) for (let x = EAST_X; x <= X1; x++) {
      if (at(x, z) !== 's' || seen.has(x + ',' + z)) continue;
      const stack = [[x, z]], cells = []; seen.add(x + ',' + z);
      while (stack.length) {
        const [cx, cz] = stack.pop(); cells.push([cx, cz]);
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const k = (cx + dx) + ',' + (cz + dz);
          if (!seen.has(k) && at(cx + dx, cz + dz) === 's') { seen.add(k); stack.push([cx + dx, cz + dz]); }
        }
      }
      const mx = cells.reduce((a, c) => a + c[0], 0) / cells.length + 0.5, mz = cells.reduce((a, c) => a + c[1], 0) / cells.length + 0.5;
      const s = Math.sqrt(cells.length) + 1.6, b = new Batch();
      b.quad([mx - s / 2, 0.02, mz + s / 2], [mx + s / 2, 0.02, mz + s / 2], [mx + s / 2, 0.02, mz - s / 2], [mx - s / 2, 0.02, mz - s / 2], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      b.mesh(M.crater);
      for (let i = 0; i < 6; i++) {   // clods thrown out round the rim
        const a = i * 1.05 + hash(x, z, i), r = s * 0.48;
        addBox(mx + Math.cos(a) * r, 0, mz + Math.sin(a) * r, 0.35, 0.14, 0.25, M.dirt, { ...DECO, rotY: a });
      }
    }
  }

  // --- the field by the stable: hay bales and a hay cart (sketch note: "add some hay bales and other possible farm equipment")
  for (const [x, z, r] of [[33.6, -7.6, 0.3], [35.4, -8.3, 1.25], [34.6, -5.0, 0.75], [39.5, -3.2, 0.1]]) roundBale(x, z, r);
  for (const [x, y, z, r] of [[37.2, 0, -5.4, 0.2], [37.25, 0, -4.4, 0.2], [37.2, 0.5, -4.9, 0.2], [38.3, 0, -5.0, 1.75]]) addBox(x, y, z, 1.0, 0.5, 0.48, M.hay, { rotY: r, solid: y === 0, tile: 1 });
  hayCart(30.8, -3.6, 0.35);
  placeProp('tractor', 40.6, -7.6, 0.4);   // the Ferguson TE20 parked by the bales
  placeProp('car', 141.5, -51.2, 0.25);    // a wrecked car on the verge of the track, near the start
  // log pile against the farmhouse front
  addBox(56.4, 0, -25.8, 1.7, 0.9, 0.8, M.logs, { fit: true, wood: true });


  // --- where the track meets the road: barbed wire right across the (widened) track mouth, sandbags on the road side
  {
    let za = 1e9, zb = -1e9;
    for (let z = -70; z <= -30; z++) if (at(148, z) === 'd') { za = Math.min(za, z); zb = Math.max(zb, z + 1); }
    const b = new Batch(), z0 = za - 1.6, z1 = zb + 1.6;
    for (const [wx, off] of [[148.85, 0], [149.75, 0.4]]) {   // two rows of coils, the second staggered
      for (let z = z0 + off; z < z1; z += 0.8) {
        b.wall(wx - 0.4, z, wx + 0.4, z + 0.8, 0, 1.2, 0, 1); b.wall(wx + 0.4, z, wx - 0.4, z + 0.8, 0, 1.2, 0, 1);
        b.wall(wx, z - 0.1, wx, z + 0.9, 0.05, 1.1, 0, 1);
      }
      for (let z = z0; z <= z1; z += 1.6) addBox(wx, 0, z, 0.06, 1.35, 0.06, M.iron, { solid: false, shoot: false });
    }
    b.mesh(M.wire);
    boxes.push({ x0: 148.4, x1: 150.25, z0: z0, z1: z1 });
    sandbagWall([[150.7, za + 0.4], [151.1, (za + zb) / 2], [150.7, zb - 0.4]]);
  }
}

// a round hay bale lying on its side (axis turned rot about the vertical)
function roundBale(x, z, rot) {
  const b = new Batch();
  b.geo(new THREE.CylinderGeometry(0.62, 0.62, 1.15, 10), x, 0.62, z, rot, Math.PI / 2);
  b.mesh(M.hay, { shoot: true });
  circles.push({ cx: x, cz: z, r: 0.66 });
}
// a two-wheeled hay cart: bed on two wheels, shafts resting on the ground, a load of hay
function hayCart(x, z, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), P = (a, b) => [x + a * c + b * s, z - a * s + b * c];   // (across, along) -> world
  const wood = new Batch(), wheels = new Batch();
  { const [px, pz] = P(0, 0); wood.geo(new THREE.BoxGeometry(1.5, 0.1, 2.6), px, 0.82, pz, rot); }
  for (const side of [-0.72, 0.72]) { const [px, pz] = P(side, 0); wood.geo(new THREE.BoxGeometry(0.06, 0.38, 2.6), px, 1.06, pz, rot); }
  for (const side of [-0.45, 0.45]) { const [px, pz] = P(side, 2.05); wood.geo(new THREE.BoxGeometry(0.08, 0.08, 1.9), px, 0.45, pz, rot, -0.42); }
  for (const side of [-0.84, 0.84]) { const [px, pz] = P(side, 0.15); wheels.geo(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 10), px, 0.55, pz, rot + Math.PI / 2, Math.PI / 2); }
  wood.mesh(M.planks, { shoot: true, wood: true }); wheels.mesh(M.bark, { shoot: true, wood: true });
  { const hay = new Batch(), [px, pz] = P(0, -0.1); hay.geo(new THREE.BoxGeometry(1.35, 0.6, 2.2), px, 1.16, pz, rot + 0.04); hay.mesh(M.hay, { shoot: true }); }
  for (const a of [-0.9, 0, 0.9]) { const [px, pz] = P(0, a); circles.push({ cx: px, cz: pz, r: 0.85 }); }
}
