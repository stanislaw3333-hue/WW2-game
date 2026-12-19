// Building generator: a footprint polygon (the walls' centre line, from a layout: world/layout/build.js) becomes a building with
// thick walls, doorways and windows cut through them, a floor per storey, stairs, a roof, and, if ruined, broken wall tops and rubble.
// Settings: BUILDINGS presets in world/layout/kinds.js, overridden per building. Doors and stairs are layout points matched to it.
//   walls   - built in columns along the walls; each column is solid from the ground to its top except where an opening crosses it,
//             so openings, ragged ruin tops and reveals all come from one rule. Outside: the wall material; inside: plaster.
//   floors  - the ground floor, and a slab per upper storey (walkable: `surfaces`) with a hole over each flight of stairs
//   stairs  - a straight flight from its point, up one storey in its facing direction (a ramp in `surfaces`; its open sides stop
//             bodies from walking underneath)
//   roof    - gable or hip on a four-corner footprint (along its longer side), flat otherwise (a parapet round it); none when ruined
//   collision - each wall is a line wall (segs) with gaps at open doors (bodies upstairs are still stopped there), plus pillars for cover
import * as THREE from 'three';
import { segs, circles, surfaces, pits, shootables, interactables, outDoorways } from '../core/state.js';
import { scene } from '../render/renderer.js';
import { addDoor, panelSeg } from './doors.js';
import { M } from '../render/materials.js';
import { hash } from './foliage.js';
import { offsetLine, nearestOnLine, pointInPoly } from './layout/curve.js';
import { BUILDINGS, BUILDING_PICTURES, WALL_MATS, ROOF_MATS, FLOORS, STAIR, DOOR, WINDOW, SLIT } from './layout/kinds.js';
import { DOOR as DOOR_SWING } from '../core/config.js';
import { worldUV } from './geo.js';
import { face, faceFine, triFine, slab, bbox, UP, DOWN, FINE } from './layout/mesh.js';

const TILE = 2.4;   // m per wall texture repeat, unless the material sets its own (texture library: userData.tile)
const tileOf = (key, d) => M[key]?.userData.tile || d;

// the building's settings: its preset, overridden by what is set on the shape, plus the optional pictures (BUILDING_PICTURES in kinds.js:
// inside walls, ceilings, and the default for its doors and windows), which no preset sets
export function buildingSettings(b) {
  const P = BUILDINGS[b.kind] || BUILDINGS.house, o = {};
  for (const k of Object.keys(P)) o[k] = b[k] !== undefined ? b[k] : P[k];
  for (const k of BUILDING_PICTURES) if (b[k]) o[k] = b[k];
  return o;
}

// the footprint turned so its inside is on the left of each wall (positive area), without a repeated last point
export function footprint(pts) {
  let a = 0;
  for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a < 0 ? pts.slice().reverse() : pts.slice();
}

// which wall a point is on (within `near` m): { k, s (m along wall k), d }
export function wallAt(C, x, z, near = 1.5) {
  const n = C.length, line = [...C, C[0]], h = nearestOnLine(x, z, line);
  if (h.d > near) return null;
  const a = C[h.seg], b = C[(h.seg + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { k: h.seg, s: Math.max(0, Math.min(L, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (L || 1))), d: h.d };
}

// the corners of a flight of stairs from its foot point: [foot left, foot right, top right, top left], and its run
export function stairCorners(p, storeyH) {
  const r = p.rot || 0, dx = Math.sin(r), dz = Math.cos(r), w = (p.width || STAIR.width) / 2, len = storeyH / STAIR.slope;
  const ax = dz * w, az = -dx * w;   // across
  return { len, pts: [[p.x - ax, p.z - az], [p.x + ax, p.z + az], [p.x + ax + dx * len, p.z + az + dz * len], [p.x - ax + dx * len, p.z - az + dz * len]] };
}

// b: the building shape; doors / stairs: its door and stairs points; inners: its inner walls (lines: pts, width, storey, every);
// bat(materialKey): the shared Batch for a material
export function buildBuilding(b, doors, stairs, inners, bat) {
  const o = buildingSettings(b), C = footprint(b.pts), n = C.length, h = o.storeyH, t = o.thick;
  const ft = Math.max(0.2, t);   // m: an upper floor slab is as thick as the walls (its ceiling below by ft; its edges round the stairwells)
  if (n < 3) return;
  const BS = Math.max(0, Math.round(o.basements || 0)), bottom = -BS * h;   // storeys below ground: -BS .. -1
  // noFloor: storeys built without a floor, so the one below runs up through them (a hangar or hall); 0 with no basement: bare ground inside
  const noFloor = new Set(Array.isArray(b.noFloor) ? b.noFloor.map(Number) : []);
  const hasFloor = st => !noFloor.has(st);
  const ruined = o.ruin >= 0.35, roof = ruined ? 'none' : o.roof;
  const flatRoof = roof === 'flat' || ((roof === 'gable' || roof === 'hip') && n !== 4);
  const H = o.storeys * h + (flatRoof ? 0.5 : 0);   // wall top (a flat roof has a parapet)
  const closed = [...C, C[0]], I = offsetLine(closed, t / 2), O = offsetLine(closed, -t / 2);
  // inside: plastered for houses; timber, stone and concrete walls show their own face
  // per-surface pictures (layout fields innerMat / ceilMat: a material or texture library slot), else the kind's walls / inside walls
  const wallMat = M[WALL_MATS[o.wall] || o.wall] ? (WALL_MATS[o.wall] || o.wall) : 'plaster';
  const innerDef = ['plaster', 'brick', 'facade'].includes(o.wall) ? 'plaster' : wallMat;
  const innerKey = o.innerMat && M[o.innerMat] ? o.innerMat : innerDef;
  const outer = bat(wallMat), inner = bat(innerKey), ceil = o.ceilMat && M[o.ceilMat] ? bat(o.ceilMat) : inner;
  const asp = M[wallMat].userData.aspect || 1, wTile = tileOf(wallMat, TILE);
  const L = [], S = [0];
  for (let k = 0; k < n; k++) { L.push(Math.hypot(C[(k + 1) % n][0] - C[k][0], C[(k + 1) % n][1] - C[k][1])); S.push(S[k] + L[k]); }
  const seed = hash(C[0][0], C[0][1], 3) * 50;

  // ---------------------------------------------------------------- openings per wall: { s0, s1, y0, y1, pane, open }
  // each door goes into the nearest wall on its storey: an outer wall (within 1.5 m) or an inner wall (within 0.6 m)
  const holes = C.map(() => []), inHoles = new Map();   // inner wall -> [{ k, st, s0, s1, h, door, open }]
  for (const d of doors) {
    if (d.kind === 'window') {   // a placed window (layout window point): outer walls only; shut = its pane picture, open = a hole
      const w = wallAt(C, d.x, d.z); if (!w) continue;
      const st = d.storey || 0, half = (d.width || WINDOW.w) / 2, s = Math.max(half + 0.15, Math.min(L[w.k] - half - 0.15, w.s));
      const y0 = st * h + (d.sill ?? WINDOW.sill), y1 = Math.min(y0 + (d.height || WINDOW.h), (st + 1) * h - 0.2);
      if (y1 > y0 + 0.2) holes[w.k].push({ s0: s - half, s1: s + half, y0, y1, pane: d.open ? null : (d.mat && M[d.mat] ? d.mat : d.lit ? 'winLit' : o.winMat && M[o.winMat] ? o.winMat : 'winDark') });
      continue;
    }
    const st = d.storey || 0, half = (d.width || DOOR.width) / 2, dh = Math.min(d.height || DOOR.height, h - 0.3);
    const w = wallAt(C, d.x, d.z);
    let best = w ? { d: w.d, k: w.k, s: w.s, len: L[w.k] } : null;
    for (const iw of inners) {
      if (!(iw.every || (iw.storey || 0) === st)) continue;
      for (let k = 0; k < iw.pts.length - 1; k++) {
        const a = iw.pts[k], c = iw.pts[k + 1], len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const u = Math.max(0, Math.min(1, ((d.x - a[0]) * (c[0] - a[0]) + (d.z - a[1]) * (c[1] - a[1])) / (len * len)));
        const dist = Math.hypot(d.x - a[0] - (c[0] - a[0]) * u, d.z - a[1] - (c[1] - a[1]) * u);
        if (dist < 0.6 && (!best || dist < best.d)) best = { d: dist, wall: iw, k, s: u * len, len };
      }
    }
    if (!best) continue;
    const s = Math.max(half + 0.15, Math.min(best.len - half - 0.15, best.s)), q = { s0: s - half, s1: s + half, door: true, open: d.open !== false && !d.ajar, ajar: !!d.ajar, id: d.id, name: d.name || null, needs: d.needs || null, locked: !!d.locked, barn: !!d.barn, swing: d.swing === 'out' ? 'out' : 'in', mat: d.mat || (d.barn ? null : o.doorMat) };
    if (!best.wall) holes[best.k].push({ ...q, y0: st * h, y1: st * h + dh });
    else { if (!inHoles.has(best.wall)) inHoles.set(best.wall, []); inHoles.get(best.wall).push({ ...q, k: best.k, st, h: dh }); }
  }
  const WIN = o.slits ? SLIT : WINDOW;   // (above ground only)
  if (o.windows > 0) for (let k = 0; k < n; k++) {
    if (L[k] < WIN.w + 1.2) continue;
    const m = Math.max(1, Math.round(L[k] / o.windows));
    for (let i = 0; i < m; i++) for (let st = 0; st < o.storeys; st++) {
      const s = L[k] * (i + 0.5) / m, s0 = s - WIN.w / 2, s1 = s + WIN.w / 2, y0 = st * h + WIN.sill, y1 = Math.min(y0 + WIN.h, (st + 1) * h - 0.35);
      if (s0 < 0.6 || s1 > L[k] - 0.6 || holes[k].some(q => q.door && s1 > q.s0 - 0.3 && s0 < q.s1 + 0.3 && y1 > q.y0 && y0 < q.y1)) continue;
      const r = hash(k * 7 + i, st, 9 + seed);
      holes[k].push({ s0, s1, y0, y1, pane: o.slits || (o.ruin > 0 && r < o.ruin * 1.6) ? null : (hash(k, i * 3 + st, 4 + seed) < o.lit ? 'winLit' : 'winDark') });
    }
  }

  // ---------------------------------------------------------------- outer walls
  const colW = o.ruin > 0 ? 0.6 : FINE;
  const top = (k, s) => {
    if (!(o.ruin > 0)) return H;
    const g = S[k] + s, corner = Math.min(s, L[k] - s);
    const nz = Math.max(0, Math.min(1, 0.55 + 0.3 * Math.sin(g * 0.45 + seed) + 0.2 * Math.sin(g * 1.37 + seed * 2) + 0.18 * (hash(Math.round(g / colW), 1, seed) - 0.5)));
    return Math.max(0.35, H - o.ruin * H * nz * (0.35 + 0.65 * Math.min(1, corner / 2.5)));
  };
  wallRun(closed, true, t, holes, top, { right: outer, left: inner, cap: outer, bat, asp, colW, cover: true, y0: bottom, tile: wTile });
  // its doorways to the outside: the outside is heard unmuffled near an open one (world/update.js, INDOOR_MUFFLE.door)
  for (let k = 0; k < n; k++) for (const q of holes[k]) if (q.door) {
    const s = (q.s0 + q.s1) / 2, a = C[k], c = C[(k + 1) % n];
    outDoorways.push({ x: a[0] + (c[0] - a[0]) * s / L[k], z: a[1] + (c[1] - a[1]) * s / L[k], y: q.y0, poly: C, door: q.shut || null, ajar: q.ajar });
  }

  // the slab of the floor at height y: ft thick, thinner (down to 0.1) where a door or window of the storey below reaches higher
  const slabT = y => {
    let topY = -Infinity;
    for (const q of holes.flat()) if (q.y1 > y - h + 0.01 && q.y1 <= y + 0.01) topY = Math.max(topY, q.y1);
    for (const per of inHoles.values()) for (const q of per) { const y1 = q.st * h + q.h; if (y1 > y - h + 0.01 && y1 <= y + 0.01) topY = Math.max(topY, y1); }
    return Math.max(0.1, Math.min(ft, y - topY - 0.02));
  };
  // ---------------------------------------------------------------- inner walls: one storey high (or on every storey), doorways where doors are
  for (const w of inners) {
    const line = w.pts, tw = w.width || 0.15, per = inHoles.get(w) || [];
    for (let st = -BS; st < o.storeys; st++) {
      if (!(w.every || (w.storey || 0) === st)) continue;
      if (o.ruin >= 0.6 && st === o.storeys - 1) continue;   // the top floor is gone
      const base = st * h, ceil = (st + 1) * h - (st + 1 < o.storeys && hasFloor(st + 1) ? slabT((st + 1) * h) : 0);
      const wTop = (k, s) => {
        if (!(o.ruin > 0)) return ceil;
        const a = line[k], b = line[k + 1], u = s / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1), x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u;
        const nz = Math.max(0, Math.min(1, 0.5 + 0.35 * Math.sin(x * 0.7 + seed) + 0.3 * Math.sin(z * 0.9 + seed * 2)));
        return Math.max(base + 0.3, ceil - o.ruin * (ceil - base) * nz * 1.3);
      };
      const hl = line.slice(1).map((p, k) => per.filter(q => q.k === k && q.st === st).map(q => ({ ...q, y0: base, y1: base + q.h })));
      wallRun(line, false, tw, hl, wTop, { right: inner, left: inner, cap: inner, bat, asp: 1, colW: o.ruin > 0 ? 0.6 : FINE, y0: base, y1: ceil, tile: tileOf(innerKey, TILE) });
    }
  }

  // ---------------------------------------------------------------- floors, stairs, ceilings
  const inside = I.slice(0, -1), box = bbox(inside), fm = M[FLOORS[o.floor] || o.floor] ? (FLOORS[o.floor] || o.floor) : 'floorRough', upper = o.floor === 'planks' ? 'planks' : 'floorRough';
  if (BS || hasFloor(0)) slab(bat(fm), inside, [], bottom + 0.02, tileOf(fm, 1.6), UP);   // the lowest floor (the ground floor, or the deepest basement)
  if (BS) { surfaces.push({ ...box, y: bottom, poly: inside }); pits.push({ ...box, poly: inside }); }   // the ground is cut away over a basement
  const wells = {};   // per storey: the stairwell holes cut in its slab
  for (const p of stairs) {
    const st = p.storey || 0;
    if (st >= o.storeys - 1 || st < -BS) continue;
    const { len, pts } = stairCorners(p, h), dx = Math.sin(p.rot || 0), dz = Math.cos(p.rot || 0), w = p.width || STAIR.width, y0 = st * h;
    (wells[st + 1] = wells[st + 1] || []).push(pts);
    const steps = Math.max(2, Math.round(h / 0.2)), sb = bat(p.mat && M[p.mat] ? p.mat : 'planks');   // its own picture (`mat` on the stairs point) or planks
    for (let i = 0; i < steps; i++) {
      const hi = h * (i + 1) / steps, c = len * (i + 0.5) / steps;
      sb.geo(new THREE.BoxGeometry(w, hi, len / steps, 2, Math.max(1, Math.ceil(hi / 0.5)), 1), p.x + dx * c, y0 + hi / 2, p.z + dz * c, p.rot || 0);
    }
    surfaces.push({ ...bbox(pts), ya: y0, yb: y0 + h, from: [p.x, p.z], dir: [dx, dz], len, half: w / 2, steps });   // steps: feet land on the treads (collide.js footAt)
    // the open sides and the top end stop a body on the floor below from walking in under the flight; each piece reaches 0.3 m
    // below the steps at its low end, so a body on the steps (always higher) passes
    for (const side of [0, 1]) {
      const [ax, az] = pts[side], N = 8;
      for (let i = 2; i < N; i++) {
        const s0 = len * i / N, s1 = len * (i + 1) / N;
        segs.push({ ax: ax + dx * s0, az: az + dz * s0, bx: ax + dx * s1, bz: az + dz * s1, r: 0.04, y0, y1: y0 + h * i / N - 0.3 });
      }
    }
    segs.push({ ax: pts[2][0], az: pts[2][1], bx: pts[3][0], bz: pts[3][1], r: 0.04, y0, y1: y0 + 1.0 });
  }
  for (let st = -BS + 1; st < o.storeys; st++) {
    if (st === 0 && !BS) continue;   // no basement: the ground floor is the ground
    if (!hasFloor(st)) continue;   // left open: the storey below reaches up through it
    const y = st * h, hl = wells[st] || [], ft = slabT(y);
    if (o.ruin >= 0.6 && st === o.storeys - 1) continue;   // a badly ruined house has lost its top floor
    slab(bat(st > 0 ? upper : fm), inside, hl, y + (st === 0 ? 0.02 : 0), tileOf(st > 0 ? upper : fm, 1.6), UP);
    slab(ceil, inside, hl, y - ft, 1.6, DOWN);
    // the slab's edge round each stairwell (it is as thick as the walls: ft)
    for (const w of hl) {
      const cx = w.reduce((a, q) => a + q[0], 0) / w.length, cz = w.reduce((a, q) => a + q[1], 0) / w.length;
      w.forEach((a, i) => {
        const c = w[(i + 1) % w.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (L < 0.01) return;
        face(ceil, [[a[0], y - ft, a[1]], [c[0], y - ft, c[1]], [c[0], y, c[1]], [a[0], y, a[1]]], [[0, 0], [L / 1.6, 0], [L / 1.6, ft / 1.6], [0, ft / 1.6]], [cx - (a[0] + c[0]) / 2, 0, cz - (a[1] + c[1]) / 2]);
      });
    }
    surfaces.push({ ...box, y, poly: inside, holes: hl, thick: ft });
  }
  // the top ceiling: under a flat roof, and over the top storey of a house (a one-storey barn or shed is open to its roof)
  if (!ruined && roof !== 'none' && (flatRoof || o.storeys > 1)) slab(ceil, inside, [], o.storeys * h, 1.6, DOWN);

  // ---------------------------------------------------------------- roof
  const rmKey = M[ROOF_MATS[o.roofMat] || o.roofMat] ? (ROOF_MATS[o.roofMat] || o.roofMat) : 'roof', rm = bat(rmKey), rTile = tileOf(rmKey, 2);
  if (flatRoof) slab(rm, inside, [], o.storeys * h + 0.01, rTile, UP);
  else if (roof === 'gable' || roof === 'hip') {
    // the footprint's own frame: a along its longer side, c across, centred
    const cx = C.reduce((s, p) => s + p[0], 0) / 4, cz = C.reduce((s, p) => s + p[1], 0) / 4;
    const e0 = [C[1][0] - C[0][0], C[1][1] - C[0][1]], e1 = [C[2][0] - C[1][0], C[2][1] - C[1][1]];
    const along = Math.hypot(...e0) >= Math.hypot(...e1) ? e0 : e1, al = Math.hypot(...along), ua = [along[0] / al, along[1] / al], uc = [-ua[1], ua[0]];
    let Ao = 0, Co = 0;
    for (const p of O.slice(0, -1)) { Ao = Math.max(Ao, Math.abs((p[0] - cx) * ua[0] + (p[1] - cz) * ua[1])); Co = Math.max(Co, Math.abs((p[0] - cx) * uc[0] + (p[1] - cz) * uc[1])); }
    const over = 0.4, A = Ao + over, Cw = Co + over, E = o.storeys * h, R = E + 0.62 * Co, drop = (R - E) / Co;   // eaves, ridge, fall per metre
    const Wp = (a, c, y) => [cx + ua[0] * a + uc[0] * c, y, cz + ua[1] * a + uc[1] * c];
    const yAt = c => R - drop * Math.abs(c), slope = Math.hypot(1, drop);
    const roofQuad = (pts, want) => {   // pts: [a, c] corners; texture along a, and down the slope
      const P = pts.map(([a, c]) => Wp(a, c, yAt(c))), uv = pts.map(([a, c]) => [a / rTile, (Cw - Math.abs(c)) * slope / rTile]);
      faceFine(rm, P, uv, want); faceFine(rm, P, uv, [-want[0], -want[1], -want[2]]);   // underside too (seen from below the eaves)
    };
    const upOut = sg => { const nx = uc[0] * sg * drop, nz = uc[1] * sg * drop; return [nx, 1, nz]; };
    const ra = roof === 'hip' ? Math.max(0, A - Cw) : A;   // ridge half length
    for (const sg of [1, -1]) roofQuad([[-A, sg * Cw], [A, sg * Cw], [ra, 0], [-ra, 0]], upOut(sg));
    if (roof === 'hip') for (const sa of [1, -1]) {
      const P = [[sa * A, -Cw], [sa * A, Cw], [sa * ra, 0], [sa * ra, 0]].map(([a, c]) => Wp(a, c, a === sa * A ? E - drop * over : R));
      const want = [ua[0] * sa * drop, 1, ua[1] * sa * drop], uv = [[0, 0], [Cw, 0], [Cw / 2, A - ra], [Cw / 2, A - ra]];
      triFine(rm, P.slice(0, 3), uv.slice(0, 3), want); triFine(rm, P.slice(0, 3), uv.slice(0, 3), [-want[0], -want[1], -want[2]]);
    } else for (const sa of [1, -1]) {   // gable ends: the end wall carried up to the roof, both faces
      const a = sa * Ao, P5 = [[-Co, E], [Co, E], [Co, yAt(Co)], [0, R], [-Co, yAt(Co)]].map(([c, y]) => Wp(a, c, y));
      const uv = P5.map(p => [((p[0] - cx) * uc[0] + (p[2] - cz) * uc[1]) / wTile, p[1] * asp / wTile]);
      const N = [ua[0] * sa, 0, ua[1] * sa];
      for (const [b2, want] of [[outer, N], [inner, [-N[0], 0, -N[2]]]]) { faceFine(b2, [P5[0], P5[1], P5[2], P5[4]], [uv[0], uv[1], uv[2], uv[4]], want); triFine(b2, [P5[4], P5[2], P5[3]], [uv[4], uv[2], uv[3]], want); }
    }
  }

  // ---------------------------------------------------------------- rubble round a ruin
  if (o.ruin > 0) {
    const rb = bat('rubble'), total = S[n], count = Math.round(total * o.ruin * 0.6);
    for (let i = 0; i < count; i++) {
      const g = hash(i, 5, seed) * total; let k = 0; while (k < n - 1 && S[k + 1] < g) k++;
      const s = g - S[k], a = C[k], b2 = C[(k + 1) % n], u = s / (L[k] || 1), px = a[0] + (b2[0] - a[0]) * u, pz = a[1] + (b2[1] - a[1]) * u;
      const N = [(b2[1] - a[1]) / (L[k] || 1), 0, -(b2[0] - a[0]) / (L[k] || 1)], side = hash(i, 6, seed) < 0.5 ? 1 : -1, d = t / 2 + 0.3 + hash(i, 7, seed) * 1.1;
      const w = 0.6 + hash(i, 8, seed) * 1.0, hh = 0.15 + hash(i, 9, seed) * 0.35 * o.ruin;
      rb.geo(new THREE.BoxGeometry(w, hh, w * 0.7), px + N[0] * d * side, hh / 2, pz + N[2] * d * side, hash(i, 10, seed) * 3);
    }
  }
}

// does the building (its footprint) hold the point
export const holds = (b, x, z) => pointInPoly(x, z, b.pts);

// A wall t thick along a centre line (closed: a loop whose last point repeats the first), built in columns from y0 up to top(k, s)
// (k: the line's piece, s: metres along it): solid except where an opening crosses it. holes[k]: openings on piece k
// { s0, s1, y0, y1, door, open, pane }. right / left: batches for the faces right / left of the line's direction (a footprint turned
// by footprint() has its outside on the right); cap: tops, sills and reveals. Panes and shut doors sit in the middle of the
// thickness. Collision: line walls (banded y0..y1 when y1 is given) with gaps at open doors; cover pillars every 1.6 m when cover.
// [y0, y1] cut where it crosses the shared height grid (every FINE m), so the faces stay small and line up across columns
function rows(y0, y1) {
  const out = [];
  let a = y0;
  for (let g = (Math.floor(y0 / FINE) + 1) * FINE; g < y1 - 0.02; g += FINE) { if (g - a > 0.02) { out.push([a, g]); a = g; } }
  out.push([a, y1]);
  return out;
}

// a shut door (doors.js): a thin panel across the doorway, shootable, with the collision piece that blocks it; F opens it when it is not locked.
// An ajar door (q.ajar, no seg): the panel stands DOOR.ajar of the way open, swung into the building (the left of a -> b), with no collision
// and nothing to use, so it can be walked through
// A barn door (q.barn, the layout door's `barn: true`): planks with two cross boards, as the courtyard gates (world/geo.js addGate)
function shutDoor(q, seg, a, b) {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]), h = q.y1 - q.y0;
  let mesh;
  if (q.barn) {
    const pw = w - 0.02, geo = new THREE.BoxGeometry(pw, h, 0.09, Math.max(1, Math.round(pw / 0.5)), Math.max(1, Math.round(h / 0.5)), 1);
    worldUV(geo, 1.6, 0, h / 2, 0, M.gateWood.userData.aspect || 1); geo.translate(pw / 2 + 0.01, 0, 0);
    mesh = new THREE.Mesh(geo, M[q.mat] || M.gateWood);   // its own picture, if given, on the planks
    for (const y of [0.35, h - 0.65]) {   // the cross boards, proud of both faces; they swing with the panel
      const bg = new THREE.BoxGeometry(pw, 0.28, 0.17, Math.max(1, Math.round(pw / 0.9)), 1, 1);
      worldUV(bg, 0.9, 0, 0, 0, M.gateBars.userData.aspect || 1);
      const bar = new THREE.Mesh(bg, M.gateBars); bar.position.set(pw / 2 + 0.01, y + 0.14 - h / 2, 0); mesh.add(bar);
    }
    mesh.userData.wood = true;
  } else {
    const geo = new THREE.BoxGeometry(w - 0.02, h, 0.07); geo.translate((w - 0.02) / 2 + 0.01, 0, 0);   // hinged at a: it swings about that edge
    // the front face (+z, the 5th of the box's 6) shows the picture mirrored, so the handle (on the right of a door picture) is on the edge away from the hinge from both sides
    const uv = geo.attributes.uv; for (let i = 16; i < 20; i++) uv.setX(i, 1 - uv.getX(i));
    mesh = new THREE.Mesh(geo, M[q.mat] || M.barnDoor);   // its own picture (`mat` on the layout door or the building's doorMat) or the plain shut door
  }
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  mesh.position.set(a[0], (q.y0 + q.y1) / 2, a[1]); mesh.rotation.y = rot;
  scene.add(mesh); shootables.push(mesh);
  if (q.ajar) { mesh.rotation.y = rot - DOOR_SWING.ajar * DOOR_SWING.openDeg * Math.PI / 180; segs.push(panelSeg(mesh, w, { y0: q.y0, y1: q.y1 })); return; }
  const d = q.shut = addDoor({ id: q.id, name: q.name, needs: q.needs, locked: q.locked, mesh, seg, rot, mx, mz, w, dir: q.swing === 'out' ? 1 : -1 });   // (swing: one way only)
  interactables.push({ x: mx, y: q.y0, z: mz, action: 'door', door: d, get prompt() { return d.locked && d.lockedUntil > performance.now() / 1000 ? 'Locked' : d.open ? 'Press F to close' : 'Press F to open'; } });   // locked: says so only once tried (player/interact.js)
}
// a free-standing wall line (a layout `wall` / `customWall`) with door points on it (world/layout/build.js wallDoors): built as an inner
// wall is, a doorway at each door (width / height as the point says, no taller than the wall), its door shut, ajar or open as the point
// says (open, the default: a gap), the wall above it where the wall is taller. line: its centre line; t thick, H high; batch: where its
// faces go (tile m a repeat of the picture); collision with gaps at open doors, cover pillars along it
const DOOR_WALL_R = 0.15;   // m: the most a doorWall's collision reaches out from its middle line
export function doorWall(line, t, H, batch, doors, bat, tile) {
  // each doorway gets a straight piece of its own: the line cut at the door's two sides (its width apart along the line) and joined
  // straight between them (on a curved line too), so the opening and its door are one piece of the wall
  let pts = line.map(p => [p[0], p[1]]);
  const along = (P, d) => {   // where on line P door point d is: metres along it, and its length
    let best = null, S = 0;
    for (let k = 0; k < P.length - 1; k++) {
      const a = P[k], c = P[k + 1], len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1e-9;
      const u = Math.max(0, Math.min(1, ((d.x - a[0]) * (c[0] - a[0]) + (d.z - a[1]) * (c[1] - a[1])) / (len * len)));
      const dist = Math.hypot(d.x - a[0] - (c[0] - a[0]) * u, d.z - a[1] - (c[1] - a[1]) * u);
      if (!best || dist < best.d) best = { d: dist, s: S + u * len };
      S += len;
    }
    return { s: best ? best.s : 0, L: S };
  };
  const pointAt = (P, s) => {
    let S = 0;
    for (let k = 0; k < P.length - 1; k++) {
      const a = P[k], c = P[k + 1], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (S + len >= s || k === P.length - 2) { const u = len ? Math.max(0, Math.min(1, (s - S) / len)) : 0; return [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u]; }
      S += len;
    }
    return P[P.length - 1];
  };
  const cut = (P, s0, s1) => {   // P with the stretch s0..s1 made one straight piece; returns [the new line, that piece's index]
    const out = [P[0]]; let S = 0, k0 = -1;
    for (let k = 0; k < P.length - 1; k++) {
      const len = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]);
      if (S + len > s0 && k0 < 0) { if (s0 > S + 1e-3) out.push(pointAt(P, s0)); k0 = out.length - 1; out.push(pointAt(P, s1)); }
      if (S + len > s1 + 1e-3 && k0 >= 0) out.push(P[k + 1]);
      else if (k0 < 0) out.push(P[k + 1]);
      S += len;
    }
    return [out, k0];
  };
  const placed = [];
  for (const d of doors) {
    const { s, L } = along(pts, d), half = Math.min((d.width || DOOR.width) / 2, L / 2 - 0.05);
    if (half < 0.3) continue;   // (a wall too short for a doorway)
    const m = Math.max(half, Math.min(L - half, s));
    if (placed.some(q => Math.abs(q.m - m) < q.half + half)) continue;   // (on another doorway)
    [pts] = cut(pts, m - half, m + half);
    placed.push({ d, m, half });
  }
  const holes = pts.slice(1).map(() => []);
  for (const { d, m: s } of placed) {   // (on the final line: each doorway is the piece round its middle)
    let S = 0, k = 0;
    for (; k < pts.length - 2; k++) { const len = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]); if (S + len >= s) break; S += len; }
    const len = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    holes[k].push({ s0: 0, s1: len, y0: 0, y1: Math.min(d.height || DOOR.height, H), door: true, open: d.open !== false && !d.ajar, ajar: !!d.ajar,
      id: d.id, name: d.name || null, needs: d.needs || null, locked: !!d.locked, barn: !!d.barn, swing: d.swing === 'out' ? 'out' : 'in', mat: d.mat || null });
  }
  // (collision no thicker than DOOR_WALL_R, so a body gets through the doorway of a thick stone wall)
  wallRun(pts, false, t, holes, () => H, { right: batch, left: batch, cap: batch, bat, asp: 1, colW: FINE, y0: 0, cover: true, tile, segR: Math.min(t / 2, DOOR_WALL_R) });
}
function wallRun(line, closed, t, holes, top, o) {
  const { right, left, cap, bat, asp = 1, colW = 1.5, y0: base = 0, y1: band, cover, tile = TILE, segR = t / 2 } = o;   // segR: the collision pieces' half thickness
  const n = line.length - 1, Rt = offsetLine(line, -t / 2), Lf = offsetLine(line, t / 2), L = [], S = [0];
  for (let k = 0; k < n; k++) { L.push(Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1])); S.push(S[k] + L[k]); }
  const cols = [];   // in order along the line: { k, s0, s1, solid: [[y0, y1], ...] }
  for (let k = 0; k < n; k++) {
    if (L[k] < 1e-3) continue;
    const cuts = new Set([0, L[k]]);
    for (const q of holes[k] || []) { cuts.add(Math.max(0, q.s0)); cuts.add(Math.min(L[k], q.s1)); }
    const sorted = [...cuts].sort((a, c) => a - c);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], c = sorted[i + 1], m = Math.max(1, Math.ceil((c - a) / colW));
      for (let j = 0; j < m; j++) {
        const s0 = a + (c - a) * j / m, s1 = a + (c - a) * (j + 1) / m, mid = (s0 + s1) / 2;
        if (s1 - s0 < 1e-3) continue;
        let solid = [[base, top(k, mid)]];
        for (const q of holes[k] || []) if (mid > q.s0 && mid < q.s1) solid = solid.flatMap(([p, r]) => [[p, Math.min(r, q.y0)], [Math.max(p, q.y1), r]]).filter(([p, r]) => r - p > 0.01);
        cols.push({ k, s0, s1, solid });
      }
    }
  }
  const at = (P, k, s) => { const a = P[k], b = P[k + 1], u = s / L[k]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
  const rightN = k => { const dx = line[k + 1][0] - line[k][0], dz = line[k + 1][1] - line[k][1], l = L[k] || 1; return [dz / l, 0, -dx / l]; };
  const tan = k => { const dx = line[k + 1][0] - line[k][0], dz = line[k + 1][1] - line[k][1], l = L[k] || 1; return [dx / l, 0, dz / l]; };
  for (const c of cols) {
    const r0 = at(Rt, c.k, c.s0), r1 = at(Rt, c.k, c.s1), l0 = at(Lf, c.k, c.s0), l1 = at(Lf, c.k, c.s1), N = rightN(c.k), g0 = S[c.k] + c.s0, g1 = S[c.k] + c.s1;
    for (const [ya, yb] of c.solid) {
      for (const [y0, y1] of rows(ya, yb)) {
        const ruv = [[g0 / tile, y0 * asp / tile], [g1 / tile, y0 * asp / tile], [g1 / tile, y1 * asp / tile], [g0 / tile, y1 * asp / tile]];
        face(right, [[r0[0], y0, r0[1]], [r1[0], y0, r1[1]], [r1[0], y1, r1[1]], [r0[0], y1, r0[1]]], ruv, N);
        face(left, [[l0[0], y0, l0[1]], [l1[0], y0, l1[1]], [l1[0], y1, l1[1]], [l0[0], y1, l0[1]]], ruv, [-N[0], 0, -N[2]]);
      }
      const lid = (y, want) => face(cap, [[r0[0], y, r0[1]], [r1[0], y, r1[1]], [l1[0], y, l1[1]], [l0[0], y, l0[1]]], [[g0 / tile, 0], [g1 / tile, 0], [g1 / tile, t / tile], [g0 / tile, t / tile]], want);
      lid(yb, UP);
      if (ya > base + 0.01) lid(ya, DOWN);
    }
  }
  // reveals: where one column is solid and the next is not, close the wall across its thickness (and the two ends of an open line)
  const minus = (A, B) => A.flatMap(([a, c]) => { let parts = [[a, c]]; for (const [p, q] of B) parts = parts.flatMap(([x, y]) => [[x, Math.min(y, p)], [Math.max(x, q), y]]).filter(([x, y]) => y - x > 0.01); return parts; });
  const side = (rp, lp, g, ivs, want) => { for (const [ya, yb] of ivs.flatMap(([a, c]) => rows(a, c))) face(cap, [[rp[0], ya, rp[1]], [lp[0], ya, lp[1]], [lp[0], yb, lp[1]], [rp[0], yb, rp[1]]], [[g / tile, ya * asp / tile], [(g + t) / tile, ya * asp / tile], [(g + t) / tile, yb * asp / tile], [g / tile, yb * asp / tile]], want); };
  for (let i = 0; i < cols.length; i++) {
    const A = cols[i], last = i === cols.length - 1, B = last ? (closed ? cols[0] : null) : cols[i + 1], atEnd = A.s1 >= L[A.k] - 1e-6;
    const rp = atEnd ? Rt[A.k + 1] : at(Rt, A.k, A.s1), lp = atEnd ? Lf[A.k + 1] : at(Lf, A.k, A.s1), g = S[A.k] + A.s1;
    side(rp, lp, g, minus(A.solid, B ? B.solid : []), tan(A.k));
    if (B) { const tb = tan(B.k); side(rp, lp, g, minus(B.solid, A.solid), [-tb[0], 0, -tb[2]]); }
  }
  if (!closed && cols.length) { const c = cols[0], tb = tan(c.k); side(Rt[c.k], Lf[c.k], 0, c.solid, [-tb[0], 0, -tb[2]]); }
  // panes and shut doors, set in the middle of the wall's thickness, seen from both sides
  for (let k = 0; k < n; k++) for (const q of holes[k] || []) {
    const key = q.door ? null : q.pane;   // shut doors are meshes of their own (below), so E can open them
    if (!key || top(k, (q.s0 + q.s1) / 2) < q.y1) continue;
    const a = at(line, k, q.s0), b = at(line, k, q.s1), N = rightN(k), pb = bat(key);
    for (const sg of [1, -1]) {
      const e = 0.01 * sg, P = [[a[0] + N[0] * e, q.y0, a[1] + N[2] * e], [b[0] + N[0] * e, q.y0, b[1] + N[2] * e], [b[0] + N[0] * e, q.y1, b[1] + N[2] * e], [a[0] + N[0] * e, q.y1, a[1] + N[2] * e]];
      faceFine(pb, P, sg > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[1, 0], [0, 0], [0, 1], [1, 1]], [N[0] * sg, 0, N[2] * sg], 0.5);
    }
  }
  // collision: line walls with gaps at open doors (a body above or below the doorway is still stopped), pillars for cover
  const B0 = band === undefined ? {} : { y0: base, y1: band };
  for (let k = 0; k < n; k++) {
    if (L[k] < 1e-3) continue;
    const a = line[k], b = line[k + 1], P = s => [a[0] + (b[0] - a[0]) * s / L[k], a[1] + (b[1] - a[1]) * s / L[k]];
    const gaps = (holes[k] || []).filter(q => q.door).sort((p, q) => p.s0 - q.s0);
    let s = 0;
    const piece = (s0, s1, bandOf) => { if (s1 - s0 < 0.02) return null; const [ax, az] = P(s0), [bx, bz] = P(s1), sg = { ax, az, bx, bz, r: segR, ...bandOf }; segs.push(sg); return sg; };
    for (const q of gaps) {
      piece(s, q.s0, B0);
      piece(q.s0, q.s1, band === undefined ? { y0: q.y1 } : { y0: q.y1, y1: band });   // above the doorway
      if (q.y0 > base) piece(q.s0, q.s1, { y0: base, y1: q.y0 });                       // below an upstairs doorway
      if (!q.open && top(k, (q.s0 + q.s1) / 2) >= q.y1) shutDoor(q, q.ajar ? null : piece(q.s0, q.s1, B0), P(q.s0), P(q.s1));   // a shut door: its panel and its wall piece, both taken out when it is opened (an ajar one: no wall piece)
      s = q.s1;
    }
    piece(s, L[k], B0);
    if (cover) for (let c = 0.8; c < L[k] - 0.8; c += 1.6) if (!gaps.some(q => c > q.s0 - 0.6 && c < q.s1 + 0.6)) { const [x, z] = P(c); circles.push({ cx: x, cz: z, r: Math.max(0.3, t / 2) }); }
  }
}
