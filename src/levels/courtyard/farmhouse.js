// Ruined farmhouse on the east track (sketch cells x 51..64, z -36..-27; sketch notes: "decrepit textures, holes in the walls in some places
// as well as the roof; wall as stone, roof is wooden", "rough looking floorboards", "kitchen"). Two storeys: the ground floor
// (living room, kitchen to the east), stairs up the west wall, and the upper floor (three rooms). The upper floor is walkable:
// its slab and the stair ramp go to `surfaces`, walls and furniture are height-banded blocks (player/collide.js).
import * as THREE from 'three';
import { boxes, surfaces } from '../../core/state.js';
import { M } from '../../render/materials.js';
import { addBox, wallQuad, win, tri, DECO } from '../../world/geo.js';
import { Batch } from '../../world/batch.js';
import { placeFurniture } from '../../world/furniture.js';

const X0 = 51.5, X1 = 64.5, Z0 = -35.5, Z1 = -26.5;   // outer wall centre lines
const TO = 0.6, TI = 0.24;                           // outer / inner wall thickness
const FL = 2.8, EAVES = 5.4, RIDGE = 8.0, RZ = (Z0 + Z1) / 2;   // upper floor level, wall top, roof ridge (along x at RZ)
const IX0 = X0 + TO / 2, IX1 = X1 - TO / 2, IZ0 = Z0 + TO / 2, IZ1 = Z1 - TO / 2;   // inside faces
const hash = (a, b) => { const s = Math.sin(a * 91.3 + b * 47.1) * 24634.6345; return s - Math.floor(s); };
const BAND = { band: true };

// a wall along `axis` ('x': runs along x at z = c; 'z': runs along z at x = c) from a to b, between heights y0 and y1, t thick.
// holes: [{at, w, y0, y1}] openings centred `at` along the wall (doors, windows, broken holes). ragged: the top is broken off by up
// to this much, in 0.6-1 m chunks. Every piece is a height-banded block, so it only stops bodies at its own height.
function wall(axis, c, a, b, y0, y1, t, mat, holes = [], ragged = 0) {
  const piece = (s, e, py0, py1) => {
    if (e - s < 0.02 || py1 - py0 < 0.02) return;
    const m = (s + e) / 2, len = e - s;
    if (axis === 'x') addBox(m, py0, c, len, py1 - py0, t, mat, { ...BAND, tile: 2.4 }); else addBox(c, py0, m, t, py1 - py0, len, mat, { ...BAND, tile: 2.4 });
  };
  const full = (s, e) => {
    if (!ragged) { piece(s, e, y0, y1); return; }
    for (let p = s; p < e - 0.01;) { const q = Math.min(e, p + 0.6 + hash(p, c) * 0.4); piece(p, q, y0, y1 - hash(c, p) * ragged); p = q; }
  };
  let s = a;
  for (const h of [...holes].sort((p, q) => p.at - q.at)) {
    const h0 = h.at - h.w / 2, h1 = h.at + h.w / 2;
    full(s, h0);
    piece(h0, h1, y0, Math.max(y0, h.y0));
    if (h.y1 < y1) piece(h0, h1, h.y1, y1 - (ragged ? hash(c, h.at) * ragged : 0));
    // timber lintel over doors and windows (not over broken holes)
    if (!h.broken && !h.win && h.y1 < y1) { if (axis === 'x') addBox(h.at, h.y1, c, h.w + 0.3, 0.14, t + 0.04, M.planks, DECO); else addBox(c, h.y1, h.at, t + 0.04, 0.14, h.w + 0.3, M.planks, DECO); }
    s = h1;
  }
  full(s, b);
}

export function buildFarmhouse() {
  // --- outer walls: ground floor and upper floor (the upper storey's long walls have a broken top)
  const W = { y0: 0.9, y1: 2.0, win: true }, UW = { y0: 3.7, y1: 4.8, win: true };
  wall('x', Z1, X0 - TO / 2, X1 + TO / 2, 0, FL, TO, M.rubble, [{ at: 54.5, w: 1.0, y0: 0, y1: 2.1 }, { at: 58, w: 1.6, ...W }, { at: 62.3, w: 0.7, y0: 0.5, y1: 1.3, broken: true }]);
  wall('x', Z1, X0 - TO / 2, X1 + TO / 2, FL, EAVES, TO, M.rubble, [{ at: 53.5, w: 0.9, ...UW }, { at: 61.5, w: 0.9, ...UW }], 0.7);
  wall('x', Z0, X0 - TO / 2, X1 + TO / 2, 0, FL, TO, M.rubble, [{ at: 59.5, w: 0.9, ...W }]);
  wall('x', Z0, X0 - TO / 2, X1 + TO / 2, FL, EAVES, TO, M.rubble, [{ at: 55, w: 1.4, y0: 3.5, y1: EAVES, broken: true }], 0.9);
  wall('z', X0, IZ0, IZ1, 0, FL, TO, M.rubble, [{ at: -28.5, w: 0.8, y0: 1.0, y1: 1.8, broken: true }]);
  wall('z', X0, IZ0, IZ1, FL, EAVES, TO, M.rubble, [{ at: -34.5, w: 0.9, ...UW }]);
  wall('z', X1, IZ0, IZ1, 0, FL, TO, M.rubble, [{ at: -28.5, w: 0.9, ...W }]);
  wall('z', X1, IZ0, IZ1, FL, EAVES, TO, M.rubble, [{ at: -33.5, w: 0.9, ...UW }, { at: -29.5, w: 1.0, y0: 3.4, y1: 4.3, broken: true }]);
  // windows (sketch 'n'): a broken see-through window (frame, cross bars, a few shards) with sill, lintel and side frames (shutters on the wide one)
  const O = TO / 2 + 0.01;
  for (const [axis, c, at, w, h] of [['x', Z1, 58, 1.6, W], ['x', Z1, 53.5, 0.9, UW], ['x', Z1, 61.5, 0.9, UW], ['x', Z0, 59.5, 0.9, W], ['z', X0, -34.5, 0.9, UW], ['z', X1, -28.5, 0.9, W], ['z', X1, -33.5, 0.9, UW]]) {
    const out = axis === 'x' ? (c === Z1 ? 'S' : 'N') : (c === X0 ? 'W' : 'E'), sgn = (out === 'S' || out === 'E') ? 1 : -1;
    const px = axis === 'x' ? at : c + sgn * O, pz = axis === 'x' ? c + sgn * O : at;
    win(out, px, pz, w, h.y0, h.y1, M.winFrame);   // broken panes: the frame is drawn both sides and the room shows through
  }
  // gable ends up to the ridge, both faces
  for (const [x, s] of [[X0 - TO / 2, -1], [X1 + TO / 2, 1]]) for (const f of [0, TO]) {
    const xx = x - s * f, a = [xx, EAVES, Z0 - TO / 2], b = [xx, EAVES, Z1 + TO / 2], r = [xx, RIDGE, RZ];
    tri(a, r, b, M.rubble, 2.4); tri(b, r, a, M.rubble, 2.4);   // both windings: one of them faces out
  }

  // --- inside walls: the kitchen wall downstairs; upstairs one wall north-south and one east-west, a door in each
  wall('z', 60.5, IZ0, -29, 0, FL - 0.2, TI, M.plaster);
  wall('z', 56.5, IZ0, IZ1, FL, EAVES, TI, M.plaster, [{ at: -30.5, w: 0.9, y0: FL, y1: FL + 2.1 }]);
  wall('x', -31.5, 56.5 + TI / 2, IX1, FL, EAVES, TI, M.plaster, [{ at: 57.5, w: 0.9, y0: FL, y1: FL + 2.1 }]);

  // --- floors. Downstairs: worn flagstones. Upstairs: a rough plank slab (walkable) with the stairwell left open by the west wall
  { const b = new Batch(); for (let z = IZ0; z < IZ1 - 0.01; z += 1) for (let x = IX0; x < IX1 - 0.01; x += 1) b.floor(x, z, 1, 0.006, 2); b.mesh(M.stone, { shoot: true }); }   // squares past the inside face end under the walls
  const SW = { x0: IX0, x1: 53.0, z0: -33, z1: -29 };   // stairwell
  for (const r of [{ x0: SW.x1, x1: IX1, z0: IZ0, z1: IZ1 }, { x0: IX0, x1: SW.x1, z0: IZ0, z1: SW.z0 }, { x0: IX0, x1: SW.x1, z0: SW.z1, z1: IZ1 }]) {
    addBox((r.x0 + r.x1) / 2, FL - 0.2, (r.z0 + r.z1) / 2, r.x1 - r.x0, 0.2, r.z1 - r.z0, M.floorRough, { solid: false, tile: 1.6, wood: true });
    surfaces.push({ ...r, y: FL });
  }
  // a beam under the upper floor every 1.6 m
  for (let x = SW.x1 + 0.8; x < IX1; x += 1.6) addBox(x, FL - 0.38, RZ, 0.16, 0.18, IZ1 - IZ0, M.bark, DECO);

  // --- stairs: up the west wall from z -29 (south, floor) to z -33 (north, upper floor); a ramp to walk on, steps to see
  {
    // steps with world-space texture (planks running on unbroken down the side), a dark board on each tread's front edge
    const n = 14, run = (SW.z1 - SW.z0) / n, rise = FL / n, nose = new Batch();
    for (let i = 0; i < n; i++) {
      addBox((SW.x0 + SW.x1) / 2, 0, SW.z1 - (i + 0.5) * run, SW.x1 - SW.x0, (i + 1) * rise, run, M.planks, { solid: false, wood: true, tile: 1.6 });
      nose.geo(new THREE.BoxGeometry(SW.x1 - SW.x0 + 0.02, 0.04, 0.05), (SW.x0 + SW.x1) / 2, (i + 1) * rise - 0.02, SW.z1 - i * run - 0.02);
    }
    nose.mesh(M.bark, { shoot: true, wood: true });
    surfaces.push({ ...SW, ya: FL, yb: 0, axis: 'z' });
    // under the high end of the stairs, a body on the floor is stopped (one standing on the stairs is above this block)
    boxes.push({ x0: SW.x0, x1: SW.x1, z0: SW.z0, z1: -30.1, y0: 0, y1: 0.5 });
    // upstairs: a rail round the open side and the south end of the stairwell
    addBox(SW.x1 + 0.05, FL, (SW.z0 + SW.z1) / 2, 0.1, 1.0, SW.z1 - SW.z0, M.planks, { ...BAND, wood: true, fit: true });
    addBox((SW.x0 + SW.x1) / 2, FL, SW.z1 + 0.05, SW.x1 - SW.x0 + 0.1, 1.0, 0.1, M.planks, { ...BAND, wood: true, fit: true });
  }

  // --- roof: grey boards on rafters, gaps where boards are gone (a whole strip on the north slope, the top half of two strips on the south)
  {
    const boards = new Batch(), rafters = new Batch(), ex0 = X0 - 0.6, ex1 = X1 + 0.6, ez0 = Z0 - 0.5, ez1 = Z1 + 0.5, ey = EAVES - 0.1;
    const missing = { n: x => x >= 54 && x < 56, s: x => x >= 59 && x < 61 };
    for (let x = ex0; x < ex1 - 0.01; x += 1) {
      const x2 = Math.min(ex1, x + 1);
      if (!missing.n(x)) boards.quad([x, ey, ez0], [x, RIDGE, RZ], [x2, RIDGE, RZ], [x2, ey, ez0], [[x / 2, 0], [x / 2, 2.8], [x2 / 2, 2.8], [x2 / 2, 0]]);
      const half = missing.s(x), tz = half ? (ez1 + RZ) / 2 : RZ, ty = half ? (ey + RIDGE) / 2 : RIDGE;
      boards.quad([x2, ey, ez1], [x2, ty, tz], [x, ty, tz], [x, ey, ez1], [[x2 / 2, 0], [x2 / 2, 2.8], [x / 2, 2.8], [x / 2, 0]]);
    }
    const run = RZ - ez0, len = Math.hypot(run, RIDGE - ey), ang = Math.atan2(RIDGE - ey, run);
    for (let x = ex0 + 0.3; x < ex1; x += 1.2) {
      rafters.geo(new THREE.BoxGeometry(0.1, 0.14, len), x, (ey + RIDGE) / 2 - 0.1, (ez0 + RZ) / 2, 0, -ang);
      rafters.geo(new THREE.BoxGeometry(0.1, 0.14, len), x, (ey + RIDGE) / 2 - 0.1, (ez1 + RZ) / 2, 0, ang);
    }
    rafters.geo(new THREE.BoxGeometry(ex1 - ex0, 0.18, 0.18), (ex0 + ex1) / 2, RIDGE - 0.12, RZ);
    boards.mesh(M.roofBoards, { shoot: true, wood: true }); rafters.mesh(M.bark, { shoot: true, wood: true });
  }

  // --- front door, open into the room; poster on the front wall; logs and rubble outside
  // the leaf hangs on the west jamb (54.0, inside face) and stands open 1.25 rad into the room: its +x edge points (cos, -sin)
  { const a = 1.25, d = addBox(0, 0, 0, 0.9, 2.05, 0.06, M.barnDoor, { solid: false, fit: true, wood: true }); d.rotation.y = a; d.position.set(54.0 + Math.cos(a) * 0.45, 1.025, IZ1 - Math.sin(a) * 0.45); }
  wallQuad('S', 59.5, Z1 + TO / 2 + 0.01, 0.7, 1.1, 2.1, M.poster);
  for (const [x, y, z, s, r] of [[55.2, 0, -36.4, 0.5, 0.3], [55.8, 0, -36.6, 0.35, 1.1], [54.6, 0, -36.2, 0.3, 2], [55, FL, -34.6, 0.4, 0.6], [52.6, 0, -27.9, 0.3, 0.4], [62.3, 0, -26, 0.32, 1.4]]) {
    addBox(x, y, z, s * 1.4, s, s, M.rubble, { ...DECO, rotY: r, fit: true });
  }

  // --- downstairs (models from the House pack, world/furniture.js): one big cabinet in the dining area, the dining table with four identical
  // chairs, the blue cupboard in the kitchen, a small side table
  placeFurniture('bookcase', 54.1, 0, IZ0 + 0.32);   // the one big cabinet in the dining area
  placeFurniture('table', 56.5, 0, -30.2);
  for (const [x, z, yaw] of [[55.9, -31.05, -Math.PI / 2], [57.1, -31.05, -Math.PI / 2], [55.9, -29.35, Math.PI / 2], [57.1, -29.35, Math.PI / 2]]) placeFurniture('chair', x, 0, z, yaw);   // the same chair, all facing the table
  placeFurniture('kitchen_cabinet', IX1 - 0.34, 0, -32.3, -Math.PI / 2);   // the blue cupboard
  // abandoned furniture (Ruins pack): a sideboard on the east wall beside the cupboard, a narrow chest on the north wall
  placeFurniture('abandoned_a', IX1 - 0.36, 0, -30.35, Math.PI);
  placeFurniture('abandoned_b', 62.4, 0, IZ0 + 0.16, -Math.PI / 2);
  placeFurniture('table_small', 59.5, 0, IZ1 - 0.4, Math.PI);
  // curtains by the east window downstairs and the west window upstairs
  for (const s of [-1, 1]) {
    wallQuad('W', IX1 - 0.05, -28.5 + s * 0.6, 0.45, 0.7, 2.3, M.curtain);
    wallQuad('E', IX0 + 0.05, -34.5 + s * 0.6, 0.45, FL + 0.6, FL + 2.3, M.curtain);
  }

  // --- upstairs: one bed (the wooden bed model) in the north-east room, a wardrobe, two paintings on the north wall
  placeFurniture('bed', 59, FL, -34.4, Math.PI / 2);
  placeFurniture('wardrobe', 56.06, FL, -28.1, Math.PI);   // wardrobe against the upstairs wall
  wallQuad('S', 60.3, IZ0 + 0.01, 0.8, FL + 0.8, FL + 1.6, M.paintShip);
  wallQuad('S', 61.7, IZ0 + 0.01, 1.2, FL + 0.95, FL + 1.55, M.paintStill);
}
