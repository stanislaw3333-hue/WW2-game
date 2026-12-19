// Builds a level from its layout (src/levels/<id>/layout.json, drawn in the level editor: tools/editor/, docs/level-editor.md).
// Shapes are built in list order; later ground shapes lie a hair higher, so a road drawn after a field covers it, and points stand on
// the ground drawn under them (groundUnder). Kinds: world/layout/kinds.js.
//   areas  - ground fills cut into <= 4 m pieces (the vertex lighting stays even); forest: tree line round the edge and blocked;
//            water: reeds round a solid bank; field: wheat rows. An area's or ground line's `mat` (a ground material or texture
//            library slot) replaces its kind's texture; the layout's `ground` may be an area kind or such a material
//   lines  - roads and tracks as strips with the texture running along them; fences, stone walls, custom walls and plant walls (any `mat`, height,
//            `tile` m per repeat), hedges, tree lines, sandbags, wire
//   buildings - footprint polygons made into buildings by world/building.js, with the door and stairs points that belong to them
//   points - props (crates, vehicles, lamps, craters); spawn / enemy / note points are data only (world/layout/data.js)
// Collision comes from the shapes: line walls (segs) for edges and walls, pillars (circles) where soldiers should find cover.
import { Box3 } from 'three';
import { segs, circles, boxes, interactables, items } from '../../core/state.js';
import { INTERACT, ITEMS, GROUND_LAYER } from '../../core/config.js';
import { M } from '../../render/materials.js';
import { addBox, addLampPost, DECO } from '../geo.js';
import { Batch } from '../batch.js';
import { capture, takeOut } from '../swap.js';
import { crate, crateLong, crateAmmo, sandbagWall } from '../props.js';
import { placeTruck, placeProp } from '../vehicles.js';
import { placeModel, MODEL_NAMES } from '../models.js';
import { placeTree } from '../tree.js';
import { placeBulb } from '../bulb.js';
import { placePickup, isPickup } from '../pickups.js';
import { placeMG, isMG } from '../mg.js';
import { placeSpotlight, isSpotlight } from '../spotlight.js';
import { placeFlakGun, isFlakGun } from '../flakgun.js';
import { treeLines, hash, picMat, picAspect } from '../foliage.js';
import { fenceLines } from '../fences.js';
import { resample } from '../lines.js';
import { AREAS, LINES, HILL, POSTER, SIGN, MAP, MODEL_USE, FOREST_SIZES, FOREST_STYLES, WOODS_STYLE } from './kinds.js';
import { shapeLine, offsetLine, pointInPoly, nearestOnLine } from './curve.js';
import { face, faceFine, polyFill, UP } from './mesh.js';
import { buildBuilding, buildingSettings, footprint, wallAt, doorWall } from '../building.js';

const PIECE = 4;          // m: the base ground's corners sit on this grid
const LAYER = GROUND_LAYER.step;   // m: each ground shape (area fill, road strip) lies this much above the one drawn before it
// a ground shape's batch: its material, and for every one after the first its place in the drawing order (drawn with its own depth offset)
const groundKey = (m, n) => n ? m + '#' + n : m;
const layerMats = new Map();
function layerMat(base, n) {   // the material pulled n places toward the camera (GROUND_LAYER); its uniforms shared with the base
  const key = base.uuid + n;
  if (!layerMats.has(key)) {
    const k = Math.min(n, GROUND_LAYER.max), m = base.clone();
    m.uniforms = base.uniforms; m.userData = base.userData;
    m.polygonOffset = true; m.polygonOffsetFactor = -GROUND_LAYER.factor * k; m.polygonOffsetUnits = -GROUND_LAYER.units * k;
    layerMats.set(key, m);
  }
  return layerMats.get(key);
}
const WALL_DOOR = 0.6;    // m: a door point this near a free-standing wall line opens a doorway in it (doorWall)
const STAND_R = 0.5;      // m: a point stands on the highest ground at its middle and this far round it (its footprint, roughly)

// the ground drawn where (set by buildLayout): each area fill and road strip at its height, each hill's height field: (x, z) -> height,
// or -1 where it is not. groundUnder(x, z): the highest of them under a point (0 where none: the base ground), what a point on the
// ground storey stands on (pointY), so no prop is sunk into a fill drawn a little above the ground or into a hill
const grounds = [];
export function groundUnder(x, z) {
  let g = 0;
  for (const [dx, dz] of [[0, 0], [STAND_R, 0], [-STAND_R, 0], [0, STAND_R], [0, -STAND_R]]) for (const f of grounds) { const h = f(x + dx, z + dz); if (h > g) g = h; }
  return g;
}
// a point's height: its own y (a height above the ground: 0 on it, a crate's height on top of a crate) over the ground under it; on an
// upper storey (storey set) y is the height itself, as the floors there are the building's own
export const pointY = p => (p.y || 0) + (p.storey ? 0 : groundUnder(p.x, p.z));
const boundsOf = line => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { x0, x1, z0, z1 }; };
function fillGround(line, y) {   // a flat fill at height y over the polygon
  const b = boundsOf(line);
  grounds.push((x, z) => x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || !pointInPoly(x, z, line) ? -1 : y);
}
function stripGround(line, w, y) {   // a strip w m wide along the line at height y
  const b = boundsOf(line), r = w / 2;
  grounds.push((x, z) => x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r || nearestOnLine(x, z, line).d > r ? -1 : y);
}
const TILE = { grass: 4, grassDark: 4, forestFloor: 3, cobble: 2.5, roadDark: 3, trackDirt: 3, water: 3 };   // m per texture repeat (default 2.5)
const tileOf = k => M[k]?.userData.tile || TILE[k] || 2.5;   // a texture library slot sets its own
const matOr = (k, d) => k && M[k] ? k : d;   // a shape's own texture (`mat`: any ground material or library slot), else its kind's

// posters' walls (set by buildLayout), and the nearest wall face to a poster at (x, z) turned r: { x, z, rot } on the face, facing out
// to the side the poster stands on (on the wall's middle line: the side it faces), or null when no wall is within POSTER.snap m.
// Hand-built walls count too: line walls (segs) and blocks (boxes) already built
const posterWalls = [];
function posterOnWall(x, z, r) {
  let best = null;
  const fx0 = Math.sin(r), fz0 = Math.cos(r);
  const take = (gap, px, pz, nx, nz) => { if (gap <= POSTER.snap && (!best || gap < best.gap)) best = { gap, x: px + nx * POSTER.gap, z: pz + nz * POSTER.gap, rot: Math.atan2(nx, nz) }; };
  const piece = (ax, az, bx, bz, half) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; if (l2 < 1e-6) return;
    const t = ((x - ax) * dx + (z - az) * dz) / l2; if (t < 0 || t > 1) return;
    const cx = ax + dx * t, cz = az + dz * t, d = Math.hypot(x - cx, z - cz), l = Math.sqrt(l2);
    let nx = -dz / l, nz = dx / l;
    if (d > 0.05) { nx = (x - cx) / d; nz = (z - cz) / d; } else if (nx * fx0 + nz * fz0 < 0) { nx = -nx; nz = -nz; }
    take(Math.abs(d - half), cx + nx * half, cz + nz * half, nx, nz);
  };
  for (const w of posterWalls) for (let k = 0; k < w.line.length - 1; k++) piece(w.line[k][0], w.line[k][1], w.line[k + 1][0], w.line[k + 1][1], w.half);
  for (const s of segs) piece(s.ax, s.az, s.bx, s.bz, s.r || 0);
  for (const b of boxes) {   // a block: the nearest point of its outline; from inside it, the nearest face
    if (x < b.x0 - POSTER.snap || x > b.x1 + POSTER.snap || z < b.z0 - POSTER.snap || z > b.z1 + POSTER.snap) continue;
    const inside = x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
    if (inside) {
      const f = [[x - b.x0, b.x0, z, -1, 0], [b.x1 - x, b.x1, z, 1, 0], [z - b.z0, x, b.z0, 0, -1], [b.z1 - z, x, b.z1, 0, 1]].sort((p, q) => p[0] - q[0])[0];
      take(...f);
    } else {
      const cx = Math.max(b.x0, Math.min(b.x1, x)), cz = Math.max(b.z0, Math.min(b.z1, z)), d = Math.hypot(x - cx, z - cz);
      if (d > 1e-4 && (cx === x || cz === z)) take(d, cx, cz, (x - cx) / d, (z - cz) / d);   // beside a face, not off a corner
    }
  }
  return best;
}

// a strip w metres wide along the line at height y: u across (in metres / tile), v along; cut into <= 1.5 m wide lanes
function strip(b, line, w, y, tile) {
  const n = Math.max(1, Math.ceil(w / 1.5)), sides = [];
  for (let i = 0; i <= n; i++) sides.push(offsetLine(line, w / 2 - w * i / n));
  let s = 0;
  for (let k = 0; k < line.length - 1; k++) {
    const len = Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
    for (let i = 0; i < n; i++) {
      const a = sides[i], c = sides[i + 1], u0 = w * i / n / tile, u1 = w * (i + 1) / n / tile;
      face(b, [[a[k][0], y, a[k][1]], [c[k][0], y, c[k][1]], [c[k + 1][0], y, c[k + 1][1]], [a[k + 1][0], y, a[k + 1][1]]],
        [[u0, s / tile], [u1, s / tile], [u1, (s + len) / tile], [u0, (s + len) / tile]], UP);
    }
    s += len;
  }
}

// a hill area's surface: cells of HILL.cell m over the polygon (HILL.thinCell where it is narrow), each corner raised by how far it is
// inside the edge: a smooth rise over HILL.run m up to h, flat on top. Where the hill is narrower than two rises the rise is measured
// against its own width there (its distance to the edge plus how far the far edge is straight on), so a thin hill still reaches h
// along its middle with a rounded top instead of a lower, sharp crest that the grid cuts into a zig-zag; then HILL.smooth passes of
// a blur even it out. Corners outside stay on the ground. Picture in world space, tile m per repeat.
function hill(b, line, h, tile) {
  let area = 0, per = 0;
  for (let k = 0; k < line.length - 1; k++) { const [ax, az] = line[k], [bx, bz] = line[k + 1]; area += ax * bz - bx * az; per += Math.hypot(bx - ax, bz - az); }
  const thin = Math.abs(area) / (per || 1) < 2 * HILL.run;   // mean width (2 area / perimeter: area here is twice the area) under two rises
  const c = thin ? HILL.thinCell : HILL.cell;
  const H = (x, z) => {
    if (!pointInPoly(x, z, line)) return -1;
    const { d, ux, uz } = edgeAway(x, z, line), half = (d + rayToEdge(x, z, ux, uz, line)) / 2;
    const t = Math.min(1, d / Math.min(HILL.run, HILL.top * half || HILL.run));
    return h * t * t * (3 - 2 * t);
  };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  x0 = Math.floor(x0 / c) * c - c; z0 = Math.floor(z0 / c) * c - c;
  const nx = Math.ceil((x1 - x0) / c) + 1, nz = Math.ceil((z1 - z0) / c) + 1, W = nx + 1;
  let Y = new Float32Array(W * (nz + 1));
  const inside = new Uint8Array(W * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const v = H(x0 + i * c, z0 + j * c); inside[j * W + i] = v >= 0; Y[j * W + i] = Math.max(0, v); }
  for (let p = 0; p < HILL.smooth; p++) {   // 3x3 blur of the corners inside (those outside stay 0 and pull the edge down)
    const N = new Float32Array(Y.length);
    for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) {
      const k = j * W + i; if (!inside[k]) continue;
      N[k] = (4 * Y[k] + 2 * (Y[k - 1] + Y[k + 1] + Y[k - W] + Y[k + W]) + Y[k - W - 1] + Y[k - W + 1] + Y[k + W - 1] + Y[k + W + 1]) / 16;
    }
    Y = N;
  }
  const G = Y;   // what points stand on (groundUnder): the surface between the corners, as drawn
  grounds.push((x, z) => {
    const fi = (x - x0) / c, fj = (z - z0) / c, i = Math.floor(fi), j = Math.floor(fj);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return -1;
    const u = fi - i, v = fj - j, k = j * W + i;
    return (G[k] * (1 - u) + G[k + 1] * u) * (1 - v) + (G[k + W] * (1 - u) + G[k + W + 1] * u) * v;
  });
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = Y[j * (nx + 1) + i], bb = Y[j * (nx + 1) + i + 1], d = Y[(j + 1) * (nx + 1) + i], e = Y[(j + 1) * (nx + 1) + i + 1];
    if (!(a || bb || d || e)) continue;   // flat on the ground: the area's own fill shows there
    const x = x0 + i * c, z = z0 + j * c, u = v => v / tile;
    b.quad([x, d, z + c], [x + c, e, z + c], [x + c, bb, z], [x, a, z], [[u(x), -u(z + c)], [u(x + c), -u(z + c)], [u(x + c), -u(z)], [u(x), -u(z)]]);
  }
}
// distance from (x, z) to the nearest point of the line, and the way from that point to (x, z)
function edgeAway(x, z, line) {
  let best = Infinity, ux = 0, uz = 0;
  for (let k = 0; k < line.length - 1; k++) {
    const [ax, az] = line[k], [bx, bz] = line[k + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = x - ax - dx * t, pz = z - az - dz * t, d = Math.hypot(px, pz);
    if (d < best) { best = d; ux = px / (d || 1); uz = pz / (d || 1); }
  }
  return { d: best, ux, uz };
}
// how far from (x, z) along (ux, uz) the line is first met (0 if never)
function rayToEdge(x, z, ux, uz, line) {
  let best = Infinity;
  for (let k = 0; k < line.length - 1; k++) {
    const [ax, az] = line[k], [bx, bz] = line[k + 1], ex = bx - ax, ez = bz - az, den = ux * ez - uz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const s = ((ax - x) * ez - (az - z) * ex) / den, v = ((ax - x) * uz - (az - z) * ux) / den;
    if (s > 1e-6 && v >= 0 && v <= 1 && s < best) best = s;
  }
  return best === Infinity ? 0 : best;
}

// the line with extra points so no piece is longer than step (its corners kept)
function densify(line, step) {
  const out = [line[0]];
  for (let k = 1; k < line.length; k++) {
    const [ax, az] = line[k - 1], [bx, bz] = line[k], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 1; i <= n; i++) out.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
  }
  return out;
}

// solid along a line: line walls, and pillars every `every` m so soldiers find cover behind it (enemies/cover.js reads circles)
function solidLine(line, r, every) {
  for (let k = 0; k < line.length - 1; k++) segs.push({ ax: line[k][0], az: line[k][1], bx: line[k + 1][0], bz: line[k + 1][1], r });
  if (every) for (const [x, z] of resample(line, every)) circles.push({ cx: x, cz: z, r: Math.max(0.3, r) });
}

// a shrub wall (line kind shrubwall): a picture with a ragged top on both faces of a band t thick and h high, one picture high (tiled along
// at its own width / height), a lower middle face, and a leafy top just under the ragged edge so it does not look hollow from above
function shrubWall(line, t, h, pic) {
  const m = picMat(pic, [0.95, 1, 0.92]) || M.hedge, b = new Batch(), tile = h * picAspect(pic), L = offsetLine(line, t / 2), R = offsetLine(line, -t / 2), C = line;
  let s = 0;
  for (let k = 0; k < line.length - 1; k++) {
    const len = Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]), u0 = s / tile, u1 = (s + len) / tile;
    const side = (S, y0, y1, uo) => b.quad([S[k][0], y0, S[k][1]], [S[k + 1][0], y0, S[k + 1][1]], [S[k + 1][0], y1, S[k + 1][1]], [S[k][0], y1, S[k][1]], [[u0 + uo, 0], [u1 + uo, 0], [u1 + uo, 1], [u0 + uo, 1]]);
    side(L, -0.1, h, 0); side(R, -0.1, h, 0.43); side(C, -0.1, h * 0.92, 0.21);
    const yt = h * 0.8;   // the top: the same leaves seen from above
    b.quad([L[k][0], yt, L[k][1]], [L[k + 1][0], yt, L[k + 1][1]], [R[k + 1][0], yt, R[k + 1][1]], [R[k][0], yt, R[k][1]], [[u0, 0.1], [u1, 0.1], [u1, 0.1 + t / h], [u0, 0.1 + t / h]]);
    s += len;
  }
  b.mesh(m, { shoot: true, wood: true, foliage: true });
}

// smooth value noise in 0..1: along a line (noise1) and over a surface (noise2), from the foliage hash (repeatable)
const ease = t => t * t * (3 - 2 * t);
const noise1 = (x, k) => { const i = Math.floor(x), f = ease(x - i); return hash(i, 0, k) * (1 - f) + hash(i + 1, 0, k) * f; };
const noise2 = (x, y, k) => {
  const i = Math.floor(x), j = Math.floor(y), fx = ease(x - i), fy = ease(y - j), row = jj => hash(i, jj, k) * (1 - fx) + hash(i + 1, jj, k) * fx;
  return row(j) * (1 - fy) + row(j + 1) * fy;
};
// a plant wall (line kind plantWall): a rounded band of bushes / trees along the line, w wide and h high, as one smooth sheet: each
// cross-section bulges out above a tucked-in base and rounds over the top; its width and height swell and dip along the line and its
// surface is lumpy (noise), and an open line ends in a dome. Texture: u along the line, v round the cross-section, tile m per repeat
const PLANT = { step: 0.5, around: 14, tuck: 0.6, full: 2.6, mid: 0.42, sink: 0.1, swellW: 0.16, swellH: 0.14, lump: 0.12, lumpCell: 0.8, cap: 5 };
function plantWall(b, line, w, h, tile) {
  const P = PLANT, d = densify(line, P.step), O = offsetLine(d, 1), n = d.length - 1, seed = Math.floor(hash(d[0][0], d[0][1], 9) * 997);
  const closed = n > 1 && d[0][0] === d[n][0] && d[0][1] === d[n][1];
  const sp = v => Math.sign(v) * Math.abs(v) ** (2 / P.full);   // a fuller (squarer) curve than a circle
  // the base cross-section: x across (-1..1 of the half width), y up (0..1 of the height), from the tucked-in base on one side over the top
  const yc = P.mid, prof = [], arc = [0];
  for (let j = 0; j <= P.around; j++) {
    const f = -P.tuck + (Math.PI + 2 * P.tuck) * j / P.around, s = Math.sin(f);
    prof.push([sp(Math.cos(f)), s >= 0 ? yc + (1 - yc) * sp(s) : yc * (1 + sp(s) / sp(Math.sin(P.tuck)))]);
    if (j) arc.push(arc[j - 1] + Math.hypot((prof[j][0] - prof[j - 1][0]) * w / 2, (prof[j][1] - prof[j - 1][1]) * h));
  }
  // a ring of corners round centre (cx, cz), offset unit (ox, oz) across, at distance s along the line, scaled by k (the end domes)
  const ring = (cx, cz, ox, oz, s, k) => {
    const sw = 1 + P.swellW * (2 * noise1(s / 1.7, seed) - 1), sh = 1 + P.swellH * (2 * noise1(s / 2.3, seed + 1) - 1) + 0.06 * (2 * noise1(s / 0.9, seed + 2) - 1);
    return prof.map(([x, y], j) => {
      const nx = x, ny = (y - yc) * h / (w / 2), nl = Math.hypot(nx, ny) || 1;   // out of the middle, for the lumps
      const bump = P.lump * (2 * noise2(s / P.lumpCell, arc[j] / P.lumpCell, seed + 3) - 1) * Math.min(1, y * 3);
      const X = (x * w / 2 * sw + bump * nx / nl) * k, Y = ((y * h * sh + bump * ny / nl) * k) - P.sink;
      return [cx + ox * X, Y, cz + oz * X];
    });
  };
  const rows = [], uvs = [], uvRow = s => arc.map(a => [s / tile, a / tile]);
  const cap = (end, s0) => {   // a dome past the end: rings shrinking to a point
    const k0 = end ? n : 0, k1 = end ? n - 1 : 1, dx = d[k0][0] - d[k1][0], dz = d[k0][1] - d[k1][1], l = Math.hypot(dx, dz) || 1;
    const ox = O[k0][0] - d[k0][0], oz = O[k0][1] - d[k0][1], ol = Math.hypot(ox, oz) || 1, out = [];
    for (let c = 1; c <= P.cap; c++) {
      const a = c / P.cap * Math.PI / 2, e = w / 2 * 0.9 * Math.sin(a), s = end ? s0 + e : -e;
      out.push([ring(d[k0][0] + dx / l * e, d[k0][1] + dz / l * e, ox / ol, oz / ol, s, Math.cos(a)), uvRow(s)]);
    }
    return out;
  };
  if (!closed) for (const [r, u] of cap(false, 0).reverse()) { rows.push(r); uvs.push(u); }
  let s = 0;
  for (let k = 0; k <= n; k++) {
    if (k) s += Math.hypot(d[k][0] - d[k - 1][0], d[k][1] - d[k - 1][1]);
    rows.push(ring(d[k][0], d[k][1], O[k][0] - d[k][0], O[k][1] - d[k][1], closed && k === n ? 0 : s, 1)); uvs.push(uvRow(s));   // a loop's last ring as its first
  }
  if (!closed) for (const [r, u] of cap(true, s)) { rows.push(r); uvs.push(u); }
  // face out: the top's normal must point up
  const i0 = closed ? 0 : P.cap, jm = P.around >> 1, A = rows[i0][jm], B = rows[i0 + 1][jm], C = rows[i0][jm + 1];
  const up = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
  b.grid(rows, uvs, up < 0);
  return d;
}

// spots in a jittered grid every `every` m over the polygon (repeatable: the same layout gives the same spots), each with a hash in 0..1
function gridSpots(poly, every, ch) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const out = [];
  for (let gz = Math.floor(z0 / every); gz * every < z1; gz++) for (let gx = Math.floor(x0 / every); gx * every < x1; gx++) {
    const x = (gx + 0.15 + hash(gx, gz, ch) * 0.7) * every, z = (gz + 0.15 + hash(gx, gz, ch + 1) * 0.7) * every;
    if (pointInPoly(x, z, poly)) out.push([x, z, hash(gx, gz, ch + 2)]);
  }
  return out;
}

// an upright band (both faces) of thickness t and height h along the line: stone walls and hedges
function band(b, line, t, y0, h, tile, top) {
  const L = offsetLine(line, t / 2), R = offsetLine(line, -t / 2);
  let s = 0;
  for (let k = 0; k < line.length - 1; k++) {
    const len = Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]), u0 = s / tile, u1 = (s + len) / tile, v = h / tile;
    const dx = (line[k + 1][0] - line[k][0]) / (len || 1), dz = (line[k + 1][1] - line[k][1]) / (len || 1);
    for (const [S, sgn] of [[L, 1], [R, -1]]) {
      faceFine(b, [[S[k][0], y0, S[k][1]], [S[k + 1][0], y0, S[k + 1][1]], [S[k + 1][0], y0 + h, S[k + 1][1]], [S[k][0], y0 + h, S[k][1]]],
        [[u0, 0], [u1, 0], [u1, v], [u0, v]], [-dz * sgn, 0, dx * sgn]);
    }
    if (top) face(b, [[L[k][0], y0 + h, L[k][1]], [L[k + 1][0], y0 + h, L[k + 1][1]], [R[k + 1][0], y0 + h, R[k + 1][1]], [R[k][0], y0 + h, R[k][1]]],
      [[u0, 0], [u1, 0], [u1, t / tile], [u0, t / tile]], UP);
    s += len;
  }
  if (top) {   // end caps on open lines
    const n = line.length - 1, closed = n > 1 && line[0][0] === line[n][0] && line[0][1] === line[n][1];
    if (!closed) for (const k of [0, n]) {   // facing out of the end
      const k2 = k ? k - 1 : 1, dx = line[k][0] - line[k2][0], dz = line[k][1] - line[k2][1], l = Math.hypot(dx, dz) || 1;
      face(b, [[L[k][0], y0, L[k][1]], [R[k][0], y0, R[k][1]], [R[k][0], y0 + h, R[k][1]], [L[k][0], y0 + h, L[k][1]]],
        [[0, 0], [t / tile, 0], [t / tile, h / tile], [0, h / tile]], [dx / l, 0, dz / l]);
    }
  }
}

export function buildLayout(layout, opts = {}) {   // opts.base false: no base ground (a layout drawn over a hand-built level)
  const shapes = layout.shapes || [], B = layout.bounds || { x0: -50, x1: 50, z0: -50, z1: 50 };
  const batches = new Map(), batch = key => { if (!batches.has(key)) batches.set(key, new Batch()); return batches.get(key); };

  // where buildings have basements the ground is cut away (their outer wall faces)
  const sunk = shapes.filter(s => s.type === 'building' && s.pts.length >= 3 && buildingSettings(s).basements > 0).map(s => {
    const C = footprint(s.pts); return offsetLine([...C, C[0]], -buildingSettings(s).thick / 2).slice(0, -1);
  });
  // base ground under everything, reaching 40 m past the bounds so the edge is never seen
  if (opts.base !== false) {
    const gm = AREAS[layout.ground]?.mat || matOr(layout.ground, 'grass'), x0 = Math.floor((B.x0 - 40) / PIECE) * PIECE, z0 = Math.floor((B.z0 - 40) / PIECE) * PIECE, x1 = B.x1 + 40, z1 = B.z1 + 40;
    polyFill(batch(gm), [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], sunk, -0.01, tileOf(gm), UP, 2);
  }

  // the walls posters hang on (kinds.js POSTER): building outer walls, inner walls and stone walls, as centre lines and half thicknesses
  posterWalls.length = 0;
  for (const s of shapes) {
    if (s.type === 'building' && s.pts.length >= 3) { const C = footprint(s.pts); posterWalls.push({ line: [...C, C[0]], half: buildingSettings(s).thick / 2 }); }
    else if (s.type === 'line' && s.kind === 'inner' && s.pts.length >= 2) posterWalls.push({ line: s.pts, half: (s.width || 0.15) / 2 });
    else if (s.type === 'line' && (s.kind === 'wall' || s.kind === 'customWall') && s.pts.length >= 2) posterWalls.push({ line: shapeLine(s), half: (s.width || LINES[s.kind].width) / 2 });
  }

  const forestEdges = [], fences = [], reeds = new Batch(), crops = new Batch(), walls = new Batch(), hedges = new Batch(), wire = new Batch();
  const treeEdges = [];   // [line, inside(x, z) for an area's edge | +1 forest on the left / -1 on the right for a drawn tree line]
  const treeSize = new Map();   // line -> its trees' height multiplier (the shape's `trees`: FOREST_SIZES)
  const treeStyle = new Map();   // line -> its forest style (the shape's `style`: FOREST_STYLES)
  const fills = [], fields = [];   // every area fill's outline in drawing order; crop fields: [outline, its place in fills]
  const planted = [];   // [area outline, its kind, shape]: meadow, scrub and woods, planted once the buildings and roads are known (plantArea)
  const style = s => FOREST_STYLES[s.style] || null;
  const toPlace = [];   // points, placed once the buildings stand (a model on an upper floor finds that floor: world/models.js onFloor)
  grounds.length = 0;
  let layer = 0;   // ground shapes drawn so far: each lies LAYER above the last (only these count, so props and walls added never raise them)
  // each ground shape's depth offset (GROUND_LAYER, layerMat): one place over the highest of the shapes drawn before it that it overlaps
  // (bounding boxes), so it stays small however many shapes the level has (a running count reached GROUND_LAYER.max and two late
  // shapes then drew at the same offset, flickering where they meet)
  const drawnBoxes = [];
  // door points on free-standing wall lines (wall, customWall): within WALL_DOOR m of the line, not inside a building nor nearer one of its
  // walls; built with that wall (doorWall), not with a building
  const freeWalls = shapes.filter(q => q.type === 'line' && (q.kind === 'wall' || q.kind === 'customWall') && q.pts.length >= 2);
  const housesAll = shapes.filter(q => q.type === 'building' && q.pts.length >= 3), onFreeWall = new Map();
  for (const p of shapes) {
    if (p.type !== 'point' || p.kind !== 'door' || housesAll.some(b => pointInPoly(p.x, p.z, b.pts))) continue;
    let best = null;
    for (const q of freeWalls) { const h = nearestOnLine(p.x, p.z, shapeLine(q)); if (h.d < WALL_DOOR && (!best || h.d < best.d)) best = { d: h.d, q }; }
    if (best && !housesAll.some(b => { const hw = wallAt(footprint(b.pts), p.x, p.z); return hw && hw.d < best.d; })) onFreeWall.set(p, best.q);
  }
  const wallDoors = s => [...onFreeWall].filter(([, q]) => q === s).map(([p]) => p);
  const offsetOf = (line, pad = 0) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of line) { x0 = Math.min(x0, x - pad); x1 = Math.max(x1, x + pad); z0 = Math.min(z0, z - pad); z1 = Math.max(z1, z + pad); }
    let lv = 0;
    for (const b of drawnBoxes) if (x0 < b[1] && x1 > b[0] && z0 < b[3] && z1 > b[2]) lv = Math.max(lv, b[4] + 1);
    drawnBoxes.push([x0, x1, z0, z1, lv]);
    return lv;
  };
  shapes.forEach(s => {
    if (s.type === 'area' && AREAS[s.kind] && !AREAS[s.kind].logic && s.pts.length >= 3) {   // (zones: logic only, nothing built)
      const n = layer++, line = shapeLine(s), mat = s.kind === 'water' ? AREAS.water.mat : matOr(s.mat, AREAS[s.kind].mat), y = 0.004 + n * LAYER + (s.kind === 'water' ? 0.026 : 0);
      const lv = offsetOf(line);
      fills.push(line);
      polyFill(batch(groundKey(mat, lv)), line, sunk, y, s.tile || tileOf(mat), UP, 2);   // `tile`: its own metres per repeat (custom floors)
      if (s.kind !== 'water') fillGround(line, y);   // (nothing stands in water)
      if (s.kind === 'forest') {
        forestEdges.push(line); solidLine(line, 0.05, 0);
        treeEdges.push([line, (x, z) => pointInPoly(x, z, line)]);   // into the forest = into the area
        treeSize.set(line, FOREST_SIZES[s.trees] || 1); if (style(s)) treeStyle.set(line, style(s));
      } else if (AREAS[s.kind].tufts || s.kind === 'woods') { planted.push([line, s.kind, s]);
      } else if (s.kind === 'water') {
        solidLine(line, 0.25, 0);
        for (const [x, z] of resample(line, 0.6)) {
          const a = hash(x, z) * Math.PI, c = Math.cos(a) * 0.55, sn = Math.sin(a) * 0.55, h = 1.2 + hash(x, z, 4) * 0.6;
          reeds.wall(x - c, z - sn, x + c, z + sn, 0, h, 0, 1); reeds.wall(x + sn, z - c, x - sn, z + c, 0, h, 0, 1);
        }
      } else if (s.kind === 'hill') {   // raised land: a height field rising from the edge, solid round its edge
        hill(batch(groundKey(mat, lv)), line, s.height || HILL.height, tileOf(mat)); solidLine(line, 0.05, 0);
      } else if (s.kind === 'field') fields.push([line, fills.length - 1]);   // (its wheat once every fill is known: plantCrops)
    } else if (s.type === 'line' && LINES[s.kind] && s.pts.length >= 2) {
      const K = LINES[s.kind], w = s.width || K.width, line = shapeLine(s);
      if (K.ground) { const n = layer++, m = matOr(s.mat, K.mat), y = 0.006 + n * LAYER; strip(batch(groundKey(m, offsetOf(line, w / 2))), line, w, y, tileOf(m)); stripGround(line, w, y); }
      else if (s.kind === 'fence') fences.push(line);
      else if ((s.kind === 'wall' || s.kind === 'customWall') && wallDoors(s).length) {   // door points on it: doorways in it (building.js doorWall)
        const m = s.kind === 'wall' ? matOr(s.mat, null) : matOr(s.mat, K.mat), tile = s.kind === 'wall' ? (m ? tileOf(m) : 2) : s.tile || tileOf(m);
        doorWall(densify(line, 0.75), w, s.height || K.height, m ? batch(m + '|free') : walls, wallDoors(s), batch, tile);
      }
      else if (s.kind === 'wall') { const d = densify(line, 0.75), m = matOr(s.mat, null); band(m ? batch(m + '|free') : walls, d, w, 0, s.height || K.height, m ? tileOf(m) : 2, true); solidLine(d, w / 2, 1.0); }   // `mat`: its own texture
      else if (s.kind === 'customWall') { const d = densify(line, 0.75), m = matOr(s.mat, K.mat); band(batch(m + '|free'), d, w, 0, s.height || K.height, s.tile || tileOf(m), true); solidLine(d, w / 2, 1.0); }   // any texture, height, thickness
      else if (s.kind === 'hedge') { const d = densify(line, 1.0); band(hedges, d, w, -0.2, s.height || K.height, 1.8, false); solidLine(d, w / 2, 1.0); }
      else if (s.kind === 'plantWall') { const m = matOr(s.mat, K.mat), d = plantWall(batch(m + '|foliage'), line, w, s.height || K.height, s.tile || tileOf(m)); solidLine(d, w * 0.42, 1.0); }   // rounded bushes / trees, any texture
      else if (s.kind === 'shrubwall') { const d = densify(line, 1.0); shrubWall(d, w, s.height || K.height, K.pic); solidLine(d, w / 2, 1.0); }
      else if (s.kind === 'treeline') { treeEdges.push([line, s.flip ? -1 : 1]); treeSize.set(line, FOREST_SIZES[s.trees] || 1); if (style(s)) treeStyle.set(line, style(s)); solidLine(line, 0.05, 0); }
      else if (s.kind === 'sandbags') sandbagWall(s.smooth ? line : densify(line, 0.4));
      // (inner walls are built with their building, below)
      else if (s.kind === 'wire') {
        for (const [ax, az, bx, bz] of resample(line, 0.8).map((p, k, a) => k ? [...a[k - 1], ...p] : null).filter(Boolean)) {
          const mx = (ax + bx) / 2, mz = (az + bz) / 2, l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l * 0.4, nz = (bx - ax) / l * 0.4;
          wire.wall(ax + nx, az + nz, bx - nx, bz - nz, 0, 1.2, 0, 1); wire.wall(ax - nx, az - nz, bx + nx, bz + nz, 0, 1.2, 0, 1);
          wire.wall(ax, az, bx, bz, 0.05, 1.1, 0, 1);
          if (hash(mx, mz) < 0.5) addBox(mx, 0, mz, 0.06, 1.35, 0.06, M.iron, { solid: false, shoot: false });
        }
        solidLine(line, 0.5, 0);
      }
    } else if (s.type === 'point') { points.set(s.id, s); if (!s.hidden || s.kind === 'enemy') toPlace.push(s); }
  });

  // buildings: a door belongs to the building it stands in, else to the one whose wall it is nearest (within 1.5 m);
  // stairs and inner walls (by their first piece's middle) to the building they stand in
  const houses = shapes.filter(s => s.type === 'building' && s.pts.length >= 3), pts = shapes.filter(s => s.type === 'point' && !onFreeWall.has(s));   // (a door on a free-standing wall: built with it)
  const inside = (b, x, z) => pointInPoly(x, z, b.pts);
  const ownerOf = p => houses.find(b => inside(b, p.x, p.z)) || houses.reduce((best, o) => { const w = wallAt(footprint(o.pts), p.x, p.z); return w && (!best.w || w.d < best.w.d) ? { o, w } : best; }, {}).o;
  const inners = shapes.filter(s => s.type === 'line' && s.kind === 'inner' && s.pts.length >= 2);
  for (const b of houses) {
    const doors = pts.filter(p => (p.kind === 'door' || p.kind === 'window') && ownerOf(p) === b);   // windows: placed openings (building.js)
    const stairs = pts.filter(p => p.kind === 'stairs' && inside(b, p.x, p.z));
    const walls = inners.filter(w => inside(b, (w.pts[0][0] + w.pts[1][0]) / 2, (w.pts[0][1] + w.pts[1][1]) / 2));
    buildBuilding(b, doors, stairs, walls, batch);
  }
  for (const s of toPlace) placeShape(s);

  for (const [key, b] of batches) {   // (a ground shape's key: material#place, GROUND_LAYER; |free / |foliage: sound passes it, world/raygrid.js soundOpen)
    const [base, tag] = key.split('|'), [k, n] = base.split('#'), m = M[k] || M.plaster;
    b.mesh(n ? layerMat(m, +n) : m, { shoot: true, free: tag === 'free', foliage: tag === 'foliage' });
  }
  // tree lines: an area's edge faces out of the area; a drawn tree line has its forest on its left (flip: right)
  // (treeLines offers the piece's left-hand normal first, so a drawn tree line keeps it unless flipped)
  const edgeOf = new Map(treeEdges);
  const into = (x, z, nx, nz, l) => { const e = edgeOf.get(l); return typeof e === 'function' ? e(x + nx * 0.7, z + nz * 0.7) : e > 0; };
  treeLines(treeEdges.map(e => e[0]), { into, size: l => treeSize.get(l) || 1, style: l => treeStyle.get(l) || null });
  // meadow, scrub and woods: nothing planted in a building, on a road or track, or by the player's start
  const roads = shapes.filter(s => s.type === 'line' && LINES[s.kind]?.ground && s.pts.length >= 2).map(s => [shapeLine(s), (s.width || LINES[s.kind].width) / 2 + 0.8]);
  const starts = shapes.filter(s => s.type === 'point' && s.kind === 'spawn');
  const blocked = (x, z) => houses.some(b => pointInPoly(x, z, b.pts)) || roads.some(([l, r]) => nearestOnLine(x, z, l).d < r) || starts.some(p => Math.hypot(p.x - x, p.z - z) < 3);
  const known = list => (list || []).filter(n => MODEL_NAMES.includes(n));   // (a model deleted since: left out)
  const taken = new Set();   // spots planted already: overlapping areas share the world grid (gridSpots), so the second would plant the same tuft or bush in the same place (flickering)
  for (const [line, kind, sh] of planted) plantArea(line, kind, sh, blocked, known, taken);
  fenceLines(fences);
  plantCrops(fields, fills, crops);
  reeds.mesh(M.reeds); crops.mesh(M.wheat);
  walls.mesh(M.stone, { shoot: true, free: true }); hedges.mesh(M.hedge, { shoot: true, wood: true, foliage: true }); wire.mesh(M.wire);
}

// crop fields: two crossed wheat cards on every 1 m cell of the field, but not where an area drawn after it covers it (that area's ground
// is on top there: scrub or a meadow laid over a field would otherwise grow wheat up through its own bushes and tufts)
function plantCrops(fields, fills, crops) {
  for (const [line, i] of fields) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const over = fills.slice(i + 1);
    for (let z = Math.floor(z0); z < z1; z++) for (let x = Math.floor(x0); x < x1; x++) {
      const cx = x + 0.5, cz = z + 0.5;
      if (!pointInPoly(cx, cz, line) || over.some(l => pointInPoly(cx, cz, l))) continue;
      const a = hash(x, z, 1) * Math.PI, c = Math.cos(a) * 0.58, sn = Math.sin(a) * 0.58, h = 0.9 + hash(x, z, 2) * 0.35;
      crops.wall(cx - c, cz - sn, cx + c, cz + sn, 0, h, 0, 1); crops.wall(cx + sn, cz - c, cx - sn, cz + c, 0, h, 0, 1);
    }
  }
}

// meadow, scrub and woods areas (kinds.js AREAS tufts / models): grass cards over the area, and imported models stood about it
// (woods: its Style's trees, one every Spacing m, default the kind's every; scrub: its bushes)
function plantArea(line, kind, sh, blocked, known, taken) {
  const once = (what, x, z) => { const key = what + (x * 100 | 0) + ',' + (z * 100 | 0); if (taken.has(key)) return false; taken.add(key); return true; };
  const A = AREAS[kind], T = A.tufts;
  if (T) {
    const mats = T.pics.map(p => picMat(p, [0.85, 0.92, 0.8])).filter(Boolean), bs = mats.map(() => new Batch());
    if (mats.length) for (const [x, z, h] of gridSpots(line, T.every, 40)) {
      if (h > T.share || blocked(x, z) || !once('t' + T.every + ':', x, z)) continue;
      const k = Math.floor(hash(x, z, 43) * mats.length) % mats.length, hh = T.h[0] + (T.h[1] - T.h[0]) * hash(x, z, 44), a = hash(x, z, 45) * Math.PI, w = hh * 0.9;
      const c = Math.cos(a) * w, sn = Math.sin(a) * w;
      bs[k].wall(x - c, z - sn, x + c, z + sn, -0.05, hh, 0, 1); bs[k].wall(x + sn, z - c, x - sn, z + c, -0.05, hh, 0, 1);
    }
    bs.forEach((b, k) => b.mesh(mats[k]));
  }
  const names = known(kind === 'woods' ? (FOREST_STYLES[sh.style] || FOREST_STYLES[WOODS_STYLE])?.trees : A.models);
  const every = kind === 'woods' ? (sh.spacing || A.every) : A.every, K = FOREST_SIZES[sh.trees] || 1;
  if (names.length) for (const [x, z, h] of gridSpots(line, every, 50)) {
    if (h < (kind === 'woods' ? 0.12 : 0.4) || blocked(x, z) || !once('m' + every + ':', x, z)) continue;
    placeModel(names[Math.floor(hash(x, z, 53) * names.length) % names.length], x, 0, z, hash(x, z, 54) * Math.PI * 2, K * (0.8 + 0.4 * hash(x, z, 55)));
  }
}

// ------------------------------------------------------------------ points, each tracked so the in-game edit mode (debug/edit.js) can take it out again
// built.get(id) = what placing that point added: scene objects, collision blocks, pillars, line walls, floors, shootable meshes
export const built = new Map();
export function placeShape(p) {
  built.set(p.id, capture(() => placePoint(p)));
  if (p.use || modelUse(p)) useItem(p, built.get(p.id));
  return built.get(p.id);
}
// an imported model that is a thing to use wherever it is placed (MODEL_USE: the documents to pick up): its use, and its prompt, message
// and sound (ITEMS.models)
const modelUse = p => (p.kind === 'model' && MODEL_USE[p.model]) || null;
const modelItem = p => (p.kind === 'model' && ITEMS.models[p.model]) || {};
// the layout's points by id as drawn, hidden ones too (`hidden`: not placed at the start; the level logic's show places them: logic/world.js)
export const points = new Map();
// a point with `use` (the level logic: logic/items.js, docs/logic.md): something the player uses with F, reached from within ITEMS.reach m
// of its footprint (what placing it added). Placed again (a reset, the edit mode): the same item, moved
const ITEM_KEYS = ['use', 'prompt', 'hold', 'fuse', 'wreck', 'needs', 'fragile', 'effect', 'blast', 'bomb'];
function useItem(p, t) {
  const bb = new Box3(); for (const o of t.objs) bb.expandByObject(o);
  const x = p.x, z = p.z, y = pointY(p);
  const box = bb.isEmpty() ? null : { x0: bb.min.x, x1: bb.max.x, z0: bb.min.z, z1: bb.max.z };   // its footprint (none: a built-in prop in a merged batch)
  const h = bb.isEmpty() ? 0.6 : bb.max.y - y;   // its height (where sparks and sounds come from)
  let it = items.find(i => i.id === p.id);
  if (it) Object.assign(it, { p, x, y, z, h }), Object.assign(it.spot, { x, y, z, box });
  else {
    it = { id: p.id, name: p.name || null, p, x, y, z, h, state: p.use === 'switch' ? 'off' : 'idle', t: 0, uses: 0 };
    const d = modelItem(p);
    for (const k of ITEM_KEYS) it[k] = p[k] ?? d[k] ?? null;
    it.use ??= modelUse(p);
    it.msg = d.msg || null; it.sound = d.sound || null; it.gain = d.gain ?? 1;   // said and played when taken (logic/items.js)
    it.spot = { x, y, z, box, reach: ITEMS.reach, action: 'item', item: it, prompt: '' };   // its prompt: logic/items.js itemPrompt (player/interact.js)
    items.push(it); interactables.push(it.spot);
  }
  for (const m of t.shoot) m.userData.item = it;   // a shot that hits it (player/shooting.js): a fragile thing breaks
}
// take a placed point out of the world again (its meshes, collision and floors)
export function removeShape(id) {
  const t = built.get(id); if (!t) return;
  takeOut(t);
  built.delete(id);
}

// a poster's or sign's picture corners (bottom left, bottom right, top right, top left): `turn` quarter turns, `flip` mirrored
function picUV(p) {
  const k = ((p.turn || 0) % 4 + 4) % 4, uv = [[0, 0], [1, 0], [1, 1], [0, 1]], out = uv.map((_, i) => uv[(i + k) % 4]);
  return p.flip ? [out[1], out[0], out[3], out[2]] : out;
}

function placePoint(p) {
  const { x, z } = p, r = p.rot || 0, y = pointY(p);   // (standing on the ground drawn under it: groundUnder)
  switch (p.kind) {
    // square crates: their face picture, or a texture picked in the editor (mat: a texture ID or material)
    case 'crate': crate(x, y, z, p.size || 1, r, M[p.mat] || M.crate); break;
    case 'crate2': crate(x, y, z, p.size || 1, r, M[p.mat] || M.crateB); break;
    case 'crate3': crate(x, y, z, p.size || 1, r, M[p.mat] || M.crateX); break;
    case 'crate4': crate(x, y, z, p.size || 1, r, M[p.mat] || M.crateE); break;
    case 'crateLong': crateLong(x, y, z, r); break;
    case 'crateAmmo': crateAmmo(x, y, z, r); break;
    case 'truck': case 'truckCanopy': placeTruck(p.kind === 'truck' ? 'polish' : 'canopy', x, z, Math.round(r / (Math.PI / 2)) * Math.PI / 2); break;
    case 'car': case 'tractor': case 'bike': placeProp(p.kind, x, z, r); break;
    case 'lamp': addLampPost(x, z); break;
    case 'bulb': placeBulb(x, z, { ceiling: p.y, cord: p.cord, off: p.off }); break;
    case 'tree': placeTree(x, z, { height: p.h, rot: r, bed: p.bed }); break;
    case 'model': if (p.model) {
      if (isMG(p.model)) placeMG(p.model, x, y, z, r, p.id, p.name || null, p.stock);   // a machine gun on its bipod, to be used or taken (world/mg.js)
      else if (isSpotlight(p.model)) placeSpotlight(x, y, z, r, p.scale ?? null, p.dark ?? null);   // a searchlight shining into the sky (world/spotlight.js)
      else if (p.fire && isFlakGun(p.model)) placeFlakGun(p.model, x, y, z, r, p.scale ?? null, p.mud ?? null, p.dark ?? null, p.id, p.name || null, !!p.stay);   // firing into the sky while its crew sits on it (world/flakgun.js)
      else (isPickup(p.model) ? placePickup : placeModel)(p.model, x, y, z, r, p.scale ?? null, p.mats, p.mud ?? null, p.tip || 0, p.roll || 0, p.dark ?? null, p.kink ? { deg: p.kink, at: p.kinkAt } : null);
      const use = INTERACT.models[p.model];   // used with F (player/interact.js)
      if (use) interactables.push({ x, y, z, action: use.action, prompt: use.prompt });
    } break;
    case 'poster': {   // a flat picture (`mat`, default the poster) facing +z turned by rot, bottom edge at y (POSTER.y unless set); `both`: seen from
      // behind too (a free-standing sign); else hung flat on the nearest wall, POSTER.gap off its face (posterOnWall)
      const hung = !p.both && posterOnWall(p.x, p.z, p.rot || 0), x = hung ? hung.x : p.x, z = hung ? hung.z : p.z, r = hung ? hung.rot : (p.rot || 0), y = (p.y ?? (p.both ? 0 : POSTER.y)) + (p.storey ? 0 : groundUnder(p.x, p.z));
      const w = p.w || 0.8, h = p.h || 1.1, c = Math.cos(r), sn = Math.sin(r), rx = c * w / 2, rz = -sn * w / 2, m = M[p.mat] || M.poster, b = new Batch();
      for (const sg of p.both ? [1, -1] : [1]) {
        const ox = x + sn * (hung ? 0 : 0.02) * sg, oz = z + c * (hung ? 0 : 0.02) * sg, L = [ox - rx * sg, oz - rz * sg], R = [ox + rx * sg, oz + rz * sg];
        b.quad([L[0], y, L[1]], [R[0], y, R[1]], [R[0], y + h, R[1]], [L[0], y + h, L[1]], picUV(p));
      }
      b.mesh(m);
      break;
    }
    case 'map': {   // a sheet lying flat (MAP in kinds.js), its picture `mat` up, read from the +z side (turned by rot); y: the top of what it lies on
      const w = p.w || MAP.w, d = p.d || MAP.d, yy = y + MAP.lift, c = Math.cos(r), sn = Math.sin(r), b = new Batch();
      const at = (u, v) => [x + c * u + sn * v, yy, z - sn * u + c * v];   // u across it (local x), v toward its reading side (local z)
      b.quad(at(-w / 2, d / 2), at(w / 2, d / 2), at(w / 2, -d / 2), at(-w / 2, -d / 2), picUV(p));
      b.mesh(M[p.mat] || M[MAP.mat] || M.poster);
      break;
    }
    case 'signpost': {   // a wooden board on posts (SIGN in kinds.js): the picture `mat` on its front (+z turned by rot), wood (`woodMat`) elsewhere
      const S = SIGN, w = p.w || S.w, h = p.h || S.h, t = S.thick, b0 = y + (p.lift ?? S.lift), c = Math.cos(r), sn = Math.sin(r);
      const wood = M[p.woodMat] || M[S.wood] || M.planks, pic = M[p.mat] || M[S.mat] || M.poster;
      addBox(x, b0, z, w, h, t, wood, { rotY: r, solid: false, wood: true, tile: 1 });
      const posts = (p.posts ?? S.posts) === 2 ? [-(w / 2 - S.post), w / 2 - S.post] : [0], back = -(t / 2 + S.post / 2);
      for (const u of posts) addBox(x + c * u + sn * back, y - S.sink, z - sn * u + c * back, S.post, b0 + h + S.top - y + S.sink, S.post, wood, { rotY: r, wood: true, tile: 1 });
      const pb = new Batch();
      for (const sg of p.both ? [1, -1] : [1]) {   // the picture just off the board's face (and its back when both)
        const off = t / 2 + 0.004, ox = x + sn * off * sg, oz = z + c * off * sg, rx = c * w / 2 * sg, rz = -sn * w / 2 * sg;
        pb.quad([ox - rx, b0, oz - rz], [ox + rx, b0, oz + rz], [ox + rx, b0 + h, oz + rz], [ox - rx, b0 + h, oz - rz], picUV(p));
      }
      pb.mesh(pic);
      break;
    }
    case 'crater': {
      const s = p.size || 3, b = new Batch();
      const cy = y + 0.02;   // (over the ground under it)
      b.quad([x - s / 2, cy, z + s / 2], [x + s / 2, cy, z + s / 2], [x + s / 2, cy, z - s / 2], [x - s / 2, cy, z - s / 2], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      b.mesh(M.crater);
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + hash(x, z, i); addBox(x + Math.cos(a) * s * 0.48, y, z + Math.sin(a) * s * 0.48, 0.35, 0.14, 0.25, M.dirt, { ...DECO, rotY: a }); }
      break;
    }
    default: break;   // spawn, enemy, note, marker: data (world/layout/data.js)
  }
}
