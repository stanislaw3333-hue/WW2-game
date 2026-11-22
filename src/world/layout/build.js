// Builds a level from its layout (src/levels/<id>/layout.json, drawn in the level editor: tools/editor/, docs/level-editor.md).
// Shapes are built in list order; later shapes lie a hair higher, so a road drawn after a field covers it. Kinds: world/layout/kinds.js.
//   areas  - ground fills cut into <= 4 m pieces (the vertex lighting stays even); forest: tree line round the edge and blocked;
//            water: reeds round a solid bank; field: wheat rows. An area's or ground line's `mat` (a ground material or texture
//            library slot) replaces its kind's texture; the layout's `ground` may be an area kind or such a material
//   lines  - roads and tracks as strips with the texture running along them; fences, stone walls, hedges, tree lines, sandbags, wire
//   buildings - footprint polygons made into buildings by world/building.js, with the door and stairs points that belong to them
//   points - props (crates, bales, vehicles, lamps, craters); spawn / enemy / note points are data only (world/layout/data.js)
// Collision comes from the shapes: line walls (segs) for edges and walls, pillars (circles) where soldiers should find cover.
import { segs, circles, boxes, surfaces, shootables } from '../../core/state.js';
import { scene } from '../../render/renderer.js';
import { M } from '../../render/materials.js';
import { addBox, addLampPost, DECO } from '../geo.js';
import { Batch } from '../batch.js';
import { crate, crateLong, crateAmmo, sandbagWall, roundBale } from '../props.js';
import { placeTruck, placeProp } from '../vehicles.js';
import { placeModel } from '../models.js';
import { treeLines, hash } from '../foliage.js';
import { fenceLines } from '../fences.js';
import { resample } from '../lines.js';
import { AREAS, LINES } from './kinds.js';
import { shapeLine, offsetLine, pointInPoly } from './curve.js';
import { face, faceFine, polyFill, UP } from './mesh.js';
import { buildBuilding, buildingSettings, footprint, wallAt } from '../building.js';

const PIECE = 4;          // m: the base ground's corners sit on this grid
const LAYER = 0.0004;     // m: each shape lies this much above the one before it
const TILE = { grass: 4, grassDark: 4, forestFloor: 3, cobble: 2.5, roadDark: 3, trackDirt: 3, water: 3 };   // m per texture repeat (default 2.5)
const tileOf = k => M[k]?.userData.tile || TILE[k] || 2.5;   // a texture library slot sets its own
const matOr = (k, d) => k && M[k] ? k : d;   // a shape's own texture (`mat`: any ground material or library slot), else its kind's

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

  const forestEdges = [], fences = [], reeds = new Batch(), crops = new Batch(), walls = new Batch(), hedges = new Batch(), wire = new Batch();
  const treeEdges = [];   // [line, inside(x, z) for an area's edge | +1 forest on the left / -1 on the right for a drawn tree line]
  shapes.forEach((s, order) => {
    if (s.type === 'area' && AREAS[s.kind] && s.pts.length >= 3) {
      const line = shapeLine(s), mat = s.kind === 'water' ? AREAS.water.mat : matOr(s.mat, AREAS[s.kind].mat), y = 0.004 + order * LAYER + (s.kind === 'water' ? 0.026 : 0);
      polyFill(batch(mat), line, sunk, y, tileOf(mat), UP, 2);
      if (s.kind === 'forest') {
        forestEdges.push(line); solidLine(line, 0.05, 0);
        treeEdges.push([line, (x, z) => pointInPoly(x, z, line)]);   // into the forest = into the area
      } else if (s.kind === 'water') {
        solidLine(line, 0.25, 0);
        for (const [x, z] of resample(line, 0.6)) {
          const a = hash(x, z) * Math.PI, c = Math.cos(a) * 0.55, sn = Math.sin(a) * 0.55, h = 1.2 + hash(x, z, 4) * 0.6;
          reeds.wall(x - c, z - sn, x + c, z + sn, 0, h, 0, 1); reeds.wall(x + sn, z - c, x - sn, z + c, 0, h, 0, 1);
        }
      } else if (s.kind === 'field') {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (let z = Math.floor(z0); z < z1; z++) for (let x = Math.floor(x0); x < x1; x++) {
          const cx = x + 0.5, cz = z + 0.5;
          if (!pointInPoly(cx, cz, line)) continue;
          const a = hash(x, z, 1) * Math.PI, c = Math.cos(a) * 0.58, sn = Math.sin(a) * 0.58, h = 0.9 + hash(x, z, 2) * 0.35;
          crops.wall(cx - c, cz - sn, cx + c, cz + sn, 0, h, 0, 1); crops.wall(cx + sn, cz - c, cx - sn, cz + c, 0, h, 0, 1);
        }
      }
    } else if (s.type === 'line' && LINES[s.kind] && s.pts.length >= 2) {
      const K = LINES[s.kind], w = s.width || K.width, line = shapeLine(s);
      if (K.ground) { const m = matOr(s.mat, K.mat); strip(batch(m), line, w, 0.006 + order * LAYER, tileOf(m)); }
      else if (s.kind === 'fence') fences.push(line);
      else if (s.kind === 'wall') { const d = densify(line, 0.75); band(walls, d, w, 0, s.height || K.height, 2, true); solidLine(d, w / 2, 1.0); }
      else if (s.kind === 'hedge') { const d = densify(line, 1.0); band(hedges, d, w, -0.2, s.height || K.height, 1.8, false); solidLine(d, w / 2, 1.0); }
      else if (s.kind === 'treeline') { treeEdges.push([line, s.flip ? -1 : 1]); solidLine(line, 0.05, 0); }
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
    } else if (s.type === 'point') placeShape(s);
  });

  // buildings: a door belongs to the building it stands in, else to the one whose wall it is nearest (within 1.5 m);
  // stairs and inner walls (by their first piece's middle) to the building they stand in
  const houses = shapes.filter(s => s.type === 'building' && s.pts.length >= 3), pts = shapes.filter(s => s.type === 'point');
  const inside = (b, x, z) => pointInPoly(x, z, b.pts);
  const ownerOf = p => houses.find(b => inside(b, p.x, p.z)) || houses.reduce((best, o) => { const w = wallAt(footprint(o.pts), p.x, p.z); return w && (!best.w || w.d < best.w.d) ? { o, w } : best; }, {}).o;
  const inners = shapes.filter(s => s.type === 'line' && s.kind === 'inner' && s.pts.length >= 2);
  for (const b of houses) {
    const doors = pts.filter(p => p.kind === 'door' && ownerOf(p) === b);
    const stairs = pts.filter(p => p.kind === 'stairs' && inside(b, p.x, p.z));
    const walls = inners.filter(w => inside(b, (w.pts[0][0] + w.pts[1][0]) / 2, (w.pts[0][1] + w.pts[1][1]) / 2));
    buildBuilding(b, doors, stairs, walls, batch);
  }

  for (const [key, b] of batches) b.mesh(M[key] || M.plaster, { shoot: true });
  // tree lines: an area's edge faces out of the area; a drawn tree line has its forest on its left (flip: right)
  // (treeLines offers the piece's left-hand normal first, so a drawn tree line keeps it unless flipped)
  const edgeOf = new Map(treeEdges);
  treeLines(treeEdges.map(e => e[0]), { into: (x, z, nx, nz, l) => { const e = edgeOf.get(l); return typeof e === 'function' ? e(x + nx * 0.7, z + nz * 0.7) : e > 0; } });
  fenceLines(fences);
  reeds.mesh(M.reeds); crops.mesh(M.wheat);
  walls.mesh(M.stone, { shoot: true }); hedges.mesh(M.hedge, { shoot: true, wood: true }); wire.mesh(M.wire);
}

// ------------------------------------------------------------------ points, each tracked so the in-game edit mode (debug/edit.js) can take it out again
// built.get(id) = what placing that point added: scene objects, collision blocks, pillars, line walls, floors, shootable meshes
export const built = new Map();
export function placeShape(p) {
  const n = [scene.children.length, boxes.length, circles.length, segs.length, surfaces.length, shootables.length];
  placePoint(p);
  built.set(p.id, { objs: scene.children.slice(n[0]), boxes: boxes.slice(n[1]), circles: circles.slice(n[2]), segs: segs.slice(n[3]), surfaces: surfaces.slice(n[4]), shoot: shootables.slice(n[5]) });
  return built.get(p.id);
}
// take a placed point out of the world again (its meshes, collision and floors)
export function removeShape(id) {
  const t = built.get(id); if (!t) return;
  const drop = (arr, gone) => { const g = new Set(gone); for (let i = arr.length - 1; i >= 0; i--) if (g.has(arr[i])) arr.splice(i, 1); };
  for (const o of t.objs) scene.remove(o);
  drop(boxes, t.boxes); drop(circles, t.circles); drop(segs, t.segs); drop(surfaces, t.surfaces); drop(shootables, t.shoot);
  built.delete(id);
}

function placePoint(p) {
  const { x, z } = p, r = p.rot || 0, y = p.y || 0;
  switch (p.kind) {
    case 'crate': crate(x, y, z, p.size || 1, r); break;
    case 'crate2': crate(x, y, z, p.size || 1, r, M.crateB); break;
    case 'crate3': crate(x, y, z, p.size || 1, r, M.crateX); break;
    case 'crate4': crate(x, y, z, p.size || 1, r, M.crateE); break;
    case 'crateLong': crateLong(x, y, z, r); break;
    case 'crateAmmo': crateAmmo(x, y, z, r); break;
    case 'bale': roundBale(x, z, r); break;
    case 'truck': case 'truckCanopy': placeTruck(p.kind === 'truck' ? 'polish' : 'canopy', x, z, Math.round(r / (Math.PI / 2)) * Math.PI / 2); break;
    case 'car': case 'tractor': case 'bike': placeProp(p.kind, x, z, r); break;
    case 'lamp': addLampPost(x, z); break;
    case 'model': if (p.model) placeModel(p.model, x, y, z, r, p.scale || 1); break;
    case 'crater': {
      const s = p.size || 3, b = new Batch();
      b.quad([x - s / 2, 0.02, z + s / 2], [x + s / 2, 0.02, z + s / 2], [x + s / 2, 0.02, z - s / 2], [x - s / 2, 0.02, z - s / 2], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      b.mesh(M.crater);
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + hash(x, z, i); addBox(x + Math.cos(a) * s * 0.48, 0, z + Math.sin(a) * s * 0.48, 0.35, 0.14, 0.25, M.dirt, { ...DECO, rotY: a }); }
      break;
    }
    default: break;   // spawn, enemy, note: data (world/layout/data.js)
  }
}
