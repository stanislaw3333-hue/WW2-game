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
import { sandbagWall, roundBale } from '../../world/props.js';
import { placeProp } from '../../world/vehicles.js';
import { Batch } from '../../world/batch.js';
import { contours, fills, sample, chaikin, resample, cellChains } from '../../world/lines.js';
import { treeLines, hash } from '../../world/foliage.js';
import { fenceLines } from '../../world/fences.js';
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

  // --- tree lines along the smoothed forest edge, on top of the banks in the valley (world/foliage.js)
  {
    const lines = contours(wallF, W, H, 0.4).map(l => chaikin(l.map(toWorld), 2));
    const into = (x, z, nx, nz) => sample(wallF, W, H, x + nx * 0.7 - X0, z + nz * 0.7 - Z0) >= sample(wallF, W, H, x - nx * 0.7 - X0, z - nz * 0.7 - Z0);
    treeLines(lines, { into, heightAt: bankAt, skip: x => x < EAST_X + 0.3, clear: nearHouse });
  }

  // --- fences: smoothed lines through the fence cells (world/fences.js); each end runs on to the forest edge or the next fence
  {
    const cells = [];
    for (let z = Z0; z <= Z1; z++) for (let x = EAST_X; x <= X1; x++) if (at(x, z) === 'f') cells.push([x, z]);
    // short stray pieces (a couple of cells left where the widened track meets a field) are dropped: they doubled the main fence or hung loose
    const pathLen = l => l.reduce((t, p, k) => k ? t + Math.hypot(p[0] - l[k - 1][0], p[1] - l[k - 1][1]) : 0, 0);
    fenceLines(cellChains(cells).filter(c => c.length >= 2).map(c => chaikin(c, 3)).filter(l => pathLen(l) >= 4), { snapTo: edges, gate: GATE });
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
