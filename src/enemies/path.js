// Soldiers' pathfinding on every floor. A grid over LEVEL.bounds (ENEMY_PATH.cell m squares) holds, for each square, a node for each
// height a body can stand at there (the same rule as player/collide.js groundAt: the ground unless a pit, and each floor, stair flight
// or ramp, keeping only the top of surfaces within STEP of each other); a node with a floor too close over it (under a flight of
// stairs) is closed. Each node is marked where a soldier's body cannot stand: collision blocks, line walls and pillars that reach a
// body standing at that height, the blocked 1 m cells and pits (player/collide.js has the same lists). Nodes near an obstacle cost
// more, so routes keep off walls where there is room. Neighbouring nodes join when their heights differ by no more than ENEMY_PATH.climb
// (walking up a flight of stairs, never off a floor's edge), so A* finds routes up and down stairs, from floor to floor. A route is
// then pulled straight from corner to corner. steer() is what the AI calls: it goes straight when it can and only routes when
// something is in the way. The grid is rebuilt when the collision lists change (the in-game edit mode places props).
// Heights: every call takes the height of the feet it starts from (ay, default 0) and, for a goal, the height of the floor it is on
// (by; omitted: the node there nearest the start's height).
import { S, boxes, circles, segs, blockGrid, pits, surfaces, doors } from '../core/state.js';
import { ENEMY_PATH as P } from '../core/config.js';
import { LEVEL } from '../levels/index.js';
import { pointInPoly } from '../world/layout/curve.js';
import { STEP, BODY_H, surfH, touches, circleTouches } from '../player/collide.js';

const NEAR = 1, BLOCK = 2, SQ2 = Math.SQRT2;
// G: the grid; first[cell] = its lowest node (or -1); node arrays: cell, h (feet height), next (the next node up in the same cell, or -1), st (0 / NEAR / BLOCK)
const G = { x0: 0, z0: 0, w: 0, h: 0, first: null, cell: null, nh: null, next: null, st: null, n: 0, sig: '' }, stats = { expanded: 0, nodes: 0 };
let gArr, par, seen, done, gen = 0, budget = 0, sigT = 0;

// a shut door that is not locked is no obstacle to a route: a soldier opens it as he comes to it (enemies/ai.js). So opening one
// changes nothing here (no rebuild); locking or unlocking one does
const doorSegs = () => new Set(doors.filter(d => !d.locked).map(d => d.seg));
function signature() {
  let s = 0;
  for (const b of boxes) s += b.x0 * 3 + b.z1;
  for (const c of circles) s += c.cx * 3 + c.cz;
  const open = doors.filter(d => d.open).length, locked = doors.filter(d => d.locked).length;   // an opened door leaves segs: the sum stays
  return `${boxes.length},${circles.length},${segs.length + open},L${locked},${pits.length},${surfaces.length},${blockGrid.w}x${blockGrid.h},${s.toFixed(2)}`;
}
function build() {
  const B = LEVEL.bounds, c = P.cell, R = P.margin;
  G.x0 = B.x0; G.z0 = B.z0; G.w = Math.ceil((B.x1 - B.x0) / c); G.h = Math.ceil((B.z1 - B.z0) / c);
  const w = G.w, h = G.h, n = w * h, cx = i => G.x0 + (i + 0.5) * c, cz = j => G.z0 + (j + 0.5) * c;
  // the heights in each square: the ground (0, or none over a pit) and every surface over its centre
  const extra = new Map();   // cell -> heights of surfaces over it
  const noGround = new Uint8Array(n);
  const span = (x0, x1, z0, z1, f) => {
    for (let j = Math.max(0, Math.floor((z0 - G.z0) / c)); j <= Math.min(h - 1, Math.floor((z1 - G.z0) / c)); j++)
      for (let i = Math.max(0, Math.floor((x0 - G.x0) / c)); i <= Math.min(w - 1, Math.floor((x1 - G.x0) / c)); i++) f(i, j, j * w + i);
  };
  for (const p of pits) span(p.x0, p.x1, p.z0, p.z1, (i, j, k) => { if (pointInPoly(cx(i), cz(j), p.poly)) noGround[k] = 1; });
  for (const s of surfaces) span(s.x0, s.x1, s.z0, s.z1, (i, j, k) => {
    const y = surfH(s, cx(i), cz(j));
    if (y > -Infinity) { let a = extra.get(k); if (!a) extra.set(k, a = []); a.push(y); }
  });
  // nodes: of each square's heights, those a body would stand on (no other within STEP above it); closed under a low floor
  const first = G.first = new Int32Array(n).fill(-1), cellA = [], hA = [], stA = [];
  const one = [0];
  for (let k = 0; k < n; k++) {
    const ex = extra.get(k);
    if (!ex) { if (!noGround[k]) { first[k] = cellA.length; cellA.push(k); hA.push(0); stA.push(0); } continue; }
    const hs = noGround[k] ? ex.slice() : (one[0] = 0, ex.concat(one));
    hs.sort((a, b) => a - b);
    for (let q = 0; q < hs.length; q++) {
      const y = hs[q];
      if (q + 1 < hs.length && hs[q + 1] - y <= STEP) continue;   // a surface a step up from it: a body stands on that one
      if (q > 0 && hs[q - 1] === y) continue;
      const low = hs.some(o => o > y + STEP && o < y + BODY_H + 0.2);   // a floor or flight over his head
      if (first[k] < 0) first[k] = cellA.length;
      cellA.push(k); hA.push(y); stA.push(low ? BLOCK : 0);
    }
  }
  const N = G.n = stats.nodes = cellA.length;
  G.cell = Int32Array.from(cellA); G.nh = Float32Array.from(hA); G.st = Uint8Array.from(stA); G.next = new Int32Array(N).fill(-1);
  for (let a = 0; a + 1 < N; a++) if (G.cell[a + 1] === G.cell[a]) G.next[a] = a + 1;
  gArr = new Float32Array(N); par = new Int32Array(N); seen = new Uint32Array(N); done = new Uint32Array(N); gen = 0;
  // every node whose square's centre lies within `margin` of a shape that reaches its height (bounding box x0..z1, distance function dist)
  const st = G.st, nh = G.nh, nx = G.next;
  const shape = (x0, x1, z0, z1, reach, dist) => span(x0 - R, x1 + R, z0 - R, z1 + R, (i, j, k) => {
    let d = null;
    for (let a = first[k]; a >= 0; a = nx[a]) {
      if (!reach(nh[a])) continue;
      if (d === null) d = dist(cx(i), cz(j));
      const v = d <= P.clear ? BLOCK : d <= R ? NEAR : 0;
      if (v > st[a]) st[a] = v;
    }
  });
  const rect = (x0, x1, z0, z1, reach) => shape(x0, x1, z0, z1, reach, (x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  for (const b of boxes) rect(b.x0, b.x1, b.z0, b.z1, y => touches(b, y));
  for (const q of circles) shape(q.cx - q.r, q.cx + q.r, q.cz - q.r, q.cz + q.r, y => circleTouches(q, y), (x, z) => Math.hypot(x - q.cx, z - q.cz) - q.r);
  const passable = doorSegs();
  for (const s of segs) {
    if (passable.has(s)) continue;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1e-9;
    shape(Math.min(s.ax, s.bx) - s.r, Math.max(s.ax, s.bx) + s.r, Math.min(s.az, s.bz) - s.r, Math.max(s.az, s.bz) + s.r, y => touches(s, y), (x, z) => {
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.r;
    });
  }
  const BG = blockGrid;   // the blocked 1 m cells are on the ground
  if (BG.cells) for (let j = 0; j < BG.h; j++) for (let i = 0; i < BG.w; i++) if (BG.cells[j * BG.w + i] === 1) rect(BG.x0 + i, BG.x0 + i + 1, BG.z0 + j, BG.z0 + j + 1, y => y < STEP);
}
function grid() { if (!G.first) { G.sig = signature(); build(); } return G; }
// once per frame (enemies/ai.js): the route budget, and a rebuild when the collision lists have changed
export function pathFrame(dt) {
  budget = P.perFrame;
  if (G.first && (sigT -= dt) <= 0) { sigT = 0.25; const s = signature(); if (s !== G.sig) { G.sig = s; build(); } }   // checked 4x a second
}

const cellI = x => Math.floor((x - G.x0) / P.cell), cellJ = z => Math.floor((z - G.z0) / P.cell);
const inGrid = (i, j) => i >= 0 && j >= 0 && i < G.w && j < G.h;
const centre = a => { const k = G.cell[a]; return { x: G.x0 + (k % G.w + 0.5) * P.cell, z: G.z0 + ((k / G.w | 0) + 0.5) * P.cell, y: G.nh[a] }; };
// the node a body with feet at y stands on in square (i, j): the highest no more than STEP above y (as groundAt), else the lowest; -1 if none
function standAt(i, j, y) {
  if (!inGrid(i, j)) return -1;
  let best = -1;
  for (let a = G.first[j * G.w + i]; a >= 0; a = G.next[a]) if (G.nh[a] <= y + STEP + 0.05) best = a; else if (best < 0) best = a;
  return best;
}
// the node of square (i, j) a walker at height y steps onto (within ENEMY_PATH.climb), or -1
function stepTo(i, j, y) {
  if (!inGrid(i, j)) return -1;
  let best = -1, bd = P.climb;
  for (let a = G.first[j * G.w + i]; a >= 0; a = G.next[a]) { const d = Math.abs(G.nh[a] - y); if (d <= bd) { bd = d; best = a; } }
  return best;
}
const openNode = a => a >= 0 && G.st[a] !== BLOCK;

// can a soldier with feet at ay walk straight from (ax, az) to (bx, bz)? Blocked nodes within 0.45 m of either end are let through (a
// body pressed against a wall stands on a blocked square; so may the player). Up or down a flight of stairs is straight walking too;
// off a floor's edge is not. last.y: the height he arrives at
const last = { y: 0 };
export function gridClear(ax, az, bx, bz, ay = 0) {
  grid();
  let a = standAt(cellI(ax), cellJ(az), ay);
  if (a < 0) return false;
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), n = Math.ceil(L / (P.cell * 0.5));
  let y = G.nh[a];
  for (let s = 1; s <= n; s++) {
    const t = s / n, d = t * L;
    a = stepTo(cellI(ax + dx * t), cellJ(az + dz * t), y);
    if (a < 0) return false;
    y = G.nh[a];
    if (d < 0.45 || L - d < 0.45) continue;
    if (!openNode(a)) return false;
  }
  last.y = y;
  return true;
}
// the open node nearest square (i, j) at height y, searching rings out to 8 squares (2 m), or -1
function nearestOpen(i, j, y) {
  const at = (u, v) => { const a = standAt(u, v, y); return openNode(a) && Math.abs(G.nh[a] - y) < 1.2 ? a : -1; };
  let a = at(i, j); if (a >= 0) return a;
  for (let r = 1; r <= 8; r++) for (let s = -r; s <= r; s++) for (const [u, v] of [[i + s, j - r], [i + s, j + r], [i - r, j + s], [i + r, j + s]]) if ((a = at(u, v)) >= 0) return a;
  return -1;
}

// binary heap of node indices by f
const hk = [], hf = [];
function push(k, f) {
  let i = hk.length; hk.push(k); hf.push(f);
  while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hk[i] = hk[p]; hf[i] = hf[p]; i = p; }
  hk[i] = k; hf[i] = f;
}
function pop() {
  const top = hk[0], k = hk.pop(), f = hf.pop(), n = hk.length;
  if (n) {
    let i = 0;
    for (;;) { const l = 2 * i + 1, r = l + 1; let m = i, mf = f; if (l < n && hf[l] < mf) { m = l; mf = hf[l]; } if (r < n && hf[r] < mf) m = r; if (m === i) break; hk[i] = hk[m]; hf[i] = hf[m]; i = m; }
    hk[i] = k; hf[i] = f;
  }
  return top;
}
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQ2], [1, -1, SQ2], [-1, 1, SQ2], [-1, -1, SQ2]];

// a walking route from (ax, az) (feet at ay) to (bx, bz) on the floor at by (omitted: the one nearest ay there): the corner points
// {x, z, y} to head for in turn (not the start), ending at the goal (or the open node nearest it), or null when there is none
// within maxExpand nodes
export function findPath(ax, az, bx, bz, maxExpand = P.maxExpand, ay = 0, by = ay) {
  grid();
  const w = G.w, s = nearestOpen(cellI(ax), cellJ(az), ay), t = nearestOpen(cellI(bx), cellJ(bz), by);
  if (s < 0 || t < 0) return null;
  const tk = G.cell[t], ti = tk % w, tj = tk / w | 0, st = G.st, nh = G.nh;
  const heur = a => { const k = G.cell[a], di = Math.abs(k % w - ti), dj = Math.abs((k / w | 0) - tj); return (Math.max(di, dj) + (SQ2 - 1) * Math.min(di, dj) + Math.abs(nh[a] - nh[t]) / P.cell) * P.heurWeight; };
  if (++gen === 0xffffffff) { seen.fill(0); done.fill(0); gen = 1; }
  hk.length = hf.length = 0;
  seen[s] = gen; gArr[s] = 0; par[s] = -1; push(s, heur(s));
  let found = false, expanded = 0;
  while (hk.length) {
    const a = pop();
    if (done[a] === gen) continue;
    done[a] = gen;
    if (a === t) { found = true; break; }
    if (++expanded > maxExpand) break;
    const k = G.cell[a], i = k % w, j = k / w | 0, y = nh[a];
    for (const [di, dj, step] of DIRS) {
      const b = stepTo(i + di, j + dj, y);
      // diagonal steps go between blocked squares too: a doorway in a wall at an angle to the grid is a one-square chain of them, and
      // every obstacle's blocked band is at least 2 x ENEMY_PATH.clear wide, so no diagonal slips through a wall
      if (!openNode(b)) continue;
      if (done[b] === gen) continue;
      const g = gArr[a] + step * (st[b] === NEAR ? P.nearCost : 1);
      if (seen[b] === gen && g >= gArr[b]) continue;
      seen[b] = gen; gArr[b] = g; par[b] = a; push(b, g + heur(b));
    }
  }
  stats.expanded = expanded;
  if (!found) return null;
  const nodes = [];
  for (let a = t; a !== -1; a = par[a]) nodes.push(a);
  nodes.reverse();
  const pts = nodes.map(centre);
  pts[0] = { x: ax, z: az, y: nh[s] };
  if (standAt(cellI(bx), cellJ(bz), by) === t) pts[pts.length - 1] = { x: bx, z: bz, y: nh[t] };
  // pull it straight: from each corner, on to the furthest point still in a clear straight line from it
  const out = [];
  for (let k = 0; k < pts.length - 1;) {
    let j = k + 1;
    while (j + 1 < pts.length && gridClear(pts[k].x, pts[k].z, pts[j + 1].x, pts[j + 1].z, pts[k].y) && Math.abs(last.y - pts[j + 1].y) < 0.3) j++;
    out.push(pts[j]); k = j;
  }
  return out.length ? out : [pts[pts.length - 1]];
}
// length of the walking route between two points (Infinity when there is none within maxExpand nodes); heights as findPath
export function routeLength(ax, az, bx, bz, maxExpand, ay = 0, by = ay) {
  if (gridClear(ax, az, bx, bz, ay) && Math.abs(last.y - by) < 0.6) return Math.hypot(bx - ax, bz - az);
  const r = findPath(ax, az, bx, bz, maxExpand, ay, by); if (!r) return Infinity;
  let L = 0, px = ax, pz = az; for (const p of r) { L += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z; }
  return L;
}
// the floor height a body would stand on at (x, z) coming from height y (the walk grid's node; y itself when off the grid)
export function floorAt(x, z, y = 0) { grid(); const a = standAt(cellI(x), cellJ(z), y); return a < 0 ? y : G.nh[a]; }
// the heights of the floors at (x, z) a body can stand on (open nodes; enemies/cover.js makes a cover point on each)
export function floorsAt(x, z) {
  grid(); const i = cellI(x), j = cellJ(z), out = [];
  if (inGrid(i, j)) for (let a = G.first[j * G.w + i]; a >= 0; a = G.next[a]) if (G.st[a] !== BLOCK) out.push(G.nh[a]);
  return out;
}
// can a body stand at (x, z) on the floor at y? (an open node there within 0.3 m of y)
export function standable(x, z, y = 0) { grid(); const a = standAt(cellI(x), cellJ(z), y); return openNode(a) && Math.abs(G.nh[a] - y) < 0.3; }

// where soldier e should head for now to get to (tx, tz) on the floor at ty (omitted: his own floor, or the nearest to it there): the
// target itself when the way is clear (or no route is known), else the next corner of his route. The route (e.path) is redone when
// the target moves, every replanT, or when he is stuck.
export function steer(e, tx, tz, ty) {
  const ey = e.y || 0, gy = ty ?? ey;
  if (gridClear(e.x, e.z, tx, tz, ey) && (ty === undefined || Math.abs(last.y - ty) < 0.6)) { e.path = null; return { x: tx, z: tz }; }
  let r = e.path;
  const stale = !r || Math.hypot(r.gx - tx, r.gz - tz) > P.goalMove || Math.abs(r.gy - gy) > 1 || S.time > r.t || e.stuckT > 0.25;
  if (stale && budget > 0) {
    budget--;
    r = e.path = { pts: findPath(e.x, e.z, tx, tz, P.maxExpand, ey, gy), i: 0, gx: tx, gz: tz, gy, t: S.time + P.replanT * (0.8 + Math.random() * 0.4) };
  }
  if (!r || !r.pts) return { x: tx, z: tz };   // no route: straight at it (the stuck sidestep in enemies/ai.js still helps)
  const pts = r.pts;
  // on to the next corner once the way to it is straight (and arrives at its floor), or once he is right on this one (within 0.2 m)
  const onTo = k => gridClear(e.x, e.z, pts[k].x, pts[k].z, ey) && Math.abs(last.y - pts[k].y) < 0.3;
  while (r.i < pts.length - 1 && ((Math.hypot(pts[r.i].x - e.x, pts[r.i].z - e.z) < 0.2 && Math.abs(pts[r.i].y - ey) < 0.6) || onTo(r.i + 1))) r.i++;
  return pts[r.i];
}
// ?test: the grid and the last route of each soldier, for checks in the browser console (__g.path)
export const pathDebug = { G, stats, findPath, gridClear, routeLength, floorAt };
