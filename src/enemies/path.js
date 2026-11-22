// Soldiers' pathfinding on the ground. A grid over LEVEL.bounds (ENEMY_PATH.cell m squares) marks where a soldier's body cannot
// stand: collision blocks and line walls at ground height, pillars, the blocked 1 m cells and pits (player/collide.js has the same
// lists). Squares near an obstacle cost more, so routes keep off walls where there is room. A* finds a route over it, which is
// then pulled straight from corner to corner. steer() is what the AI calls: it goes straight when it can and only routes when
// something is in the way. The grid is rebuilt when the collision lists change (the in-game edit mode places props).
import { S, boxes, circles, segs, blockGrid, pits } from '../core/state.js';
import { ENEMY_PATH as P } from '../core/config.js';
import { LEVEL } from '../levels/index.js';
import { pointInPoly } from '../world/layout/curve.js';

const NEAR = 1, BLOCK = 2, SQ2 = Math.SQRT2;
const G = { x0: 0, z0: 0, w: 0, h: 0, cells: null, sig: '' }, stats = { expanded: 0 };
let gArr, par, seen, done, gen = 0, budget = 0, sigT = 0;

// does a block or line wall reach a body standing on the ground (feet at 0, head at 1.6)? as `touches` in player/collide.js
const atGround = c => !((c.y1 !== undefined && c.y1 <= 0.05) || (c.y0 !== undefined && c.y0 >= 1.6));
function signature() {
  let s = 0;
  for (const b of boxes) s += b.x0 * 3 + b.z1;
  for (const c of circles) s += c.cx * 3 + c.cz;
  return `${boxes.length},${circles.length},${segs.length},${pits.length},${blockGrid.w}x${blockGrid.h},${s.toFixed(2)}`;
}
function build() {
  const B = LEVEL.bounds, c = P.cell, R = P.margin;
  G.x0 = B.x0; G.z0 = B.z0; G.w = Math.ceil((B.x1 - B.x0) / c); G.h = Math.ceil((B.z1 - B.z0) / c);
  const w = G.w, h = G.h, n = w * h, cells = G.cells = new Uint8Array(n);
  gArr = new Float32Array(n); par = new Int32Array(n); seen = new Uint32Array(n); done = new Uint32Array(n); gen = 0;
  // every square whose centre lies within `margin` of a shape (bounding box x0..z1, distance function dist) is marked
  const shape = (x0, x1, z0, z1, dist) => {
    const i0 = Math.max(0, Math.floor((x0 - R - G.x0) / c)), i1 = Math.min(w - 1, Math.floor((x1 + R - G.x0) / c));
    const j0 = Math.max(0, Math.floor((z0 - R - G.z0) / c)), j1 = Math.min(h - 1, Math.floor((z1 + R - G.z0) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = dist(G.x0 + (i + 0.5) * c, G.z0 + (j + 0.5) * c), k = j * w + i;
      const v = d <= P.clear ? BLOCK : d <= R ? NEAR : 0;
      if (v > cells[k]) cells[k] = v;
    }
  };
  const rect = (x0, x1, z0, z1) => shape(x0, x1, z0, z1, (x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  for (const b of boxes) if (atGround(b)) rect(b.x0, b.x1, b.z0, b.z1);
  for (const q of circles) shape(q.cx - q.r, q.cx + q.r, q.cz - q.r, q.cz + q.r, (x, z) => Math.hypot(x - q.cx, z - q.cz) - q.r);
  for (const s of segs) {
    if (!atGround(s)) continue;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1e-9;
    shape(Math.min(s.ax, s.bx) - s.r, Math.max(s.ax, s.bx) + s.r, Math.min(s.az, s.bz) - s.r, Math.max(s.az, s.bz) + s.r, (x, z) => {
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.r;
    });
  }
  const BG = blockGrid;
  if (BG.cells) for (let j = 0; j < BG.h; j++) for (let i = 0; i < BG.w; i++) if (BG.cells[j * BG.w + i] === 1) rect(BG.x0 + i, BG.x0 + i + 1, BG.z0 + j, BG.z0 + j + 1);
  for (const p of pits) {   // no ground to stand on
    for (let j = Math.max(0, Math.floor((p.z0 - G.z0) / c)); j <= Math.min(h - 1, Math.floor((p.z1 - G.z0) / c)); j++)
      for (let i = Math.max(0, Math.floor((p.x0 - G.x0) / c)); i <= Math.min(w - 1, Math.floor((p.x1 - G.x0) / c)); i++)
        if (pointInPoly(G.x0 + (i + 0.5) * c, G.z0 + (j + 0.5) * c, p.poly)) cells[j * w + i] = BLOCK;
  }
}
function grid() { if (!G.cells) { G.sig = signature(); build(); } return G; }
// once per frame (enemies/ai.js): the route budget, and a rebuild when the collision lists have changed
export function pathFrame(dt) {
  budget = P.perFrame;
  if (G.cells && (sigT -= dt) <= 0) { sigT = 0.25; const s = signature(); if (s !== G.sig) { G.sig = s; build(); } }   // checked 4x a second
}

const cellI = x => Math.floor((x - G.x0) / P.cell), cellJ = z => Math.floor((z - G.z0) / P.cell);
const open = (i, j) => i >= 0 && j >= 0 && i < G.w && j < G.h && G.cells[j * G.w + i] !== BLOCK;
const centre = k => ({ x: G.x0 + (k % G.w + 0.5) * P.cell, z: G.z0 + ((k / G.w | 0) + 0.5) * P.cell });

// can a soldier walk straight from (ax, az) to (bx, bz)? Blocked squares within 0.45 m of either end are let through (a body
// pressed against a wall stands on a blocked square; so may the player)
export function gridClear(ax, az, bx, bz) {
  grid();
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), n = Math.ceil(L / (P.cell * 0.5));
  for (let s = 1; s < n; s++) {
    const t = s / n, d = t * L;
    if (d < 0.45 || L - d < 0.45) continue;
    if (!open(cellI(ax + dx * t), cellJ(az + dz * t))) return false;
  }
  return true;
}
// the open square nearest square (i, j), searching rings out to 8 squares (2 m), or -1
function nearestOpen(i, j) {
  if (open(i, j)) return j * G.w + i;
  for (let r = 1; r <= 8; r++) for (let a = -r; a <= r; a++) for (const [u, v] of [[i + a, j - r], [i + a, j + r], [i - r, j + a], [i + r, j + a]]) if (open(u, v)) return v * G.w + u;
  return -1;
}

// binary heap of square indices by f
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

// a walking route from (ax, az) to (bx, bz): the corner points to head for in turn (not the start), ending at the goal
// (or the open square nearest it), or null when there is none within maxExpand squares
export function findPath(ax, az, bx, bz, maxExpand = P.maxExpand) {
  grid();
  const w = G.w, s = nearestOpen(cellI(ax), cellJ(az)), t = nearestOpen(cellI(bx), cellJ(bz));
  if (s < 0 || t < 0) return null;
  const ti = t % w, tj = t / w | 0, cells = G.cells;
  const heur = k => { const di = Math.abs(k % w - ti), dj = Math.abs((k / w | 0) - tj); return (Math.max(di, dj) + (SQ2 - 1) * Math.min(di, dj)) * P.heurWeight; };
  if (++gen === 0xffffffff) { seen.fill(0); done.fill(0); gen = 1; }
  hk.length = hf.length = 0;
  seen[s] = gen; gArr[s] = 0; par[s] = -1; push(s, heur(s));
  let found = false, expanded = 0;
  while (hk.length) {
    const k = pop();
    if (done[k] === gen) continue;
    done[k] = gen;
    if (k === t) { found = true; break; }
    if (++expanded > maxExpand) break;
    const i = k % w, j = k / w | 0;
    for (const [di, dj, step] of DIRS) {
      const u = i + di, v = j + dj;
      if (!open(u, v) || (di && dj && (!open(i + di, j) || !open(i, j + dj)))) continue;   // no cutting a blocked corner
      const n = v * w + u; if (done[n] === gen) continue;
      const g = gArr[k] + step * (cells[n] === NEAR ? P.nearCost : 1);
      if (seen[n] === gen && g >= gArr[n]) continue;
      seen[n] = gen; gArr[n] = g; par[n] = k; push(n, g + heur(n));
    }
  }
  stats.expanded = expanded;
  if (!found) return null;
  const cellsOnRoute = [];
  for (let k = t; k !== -1; k = par[k]) cellsOnRoute.push(k);
  cellsOnRoute.reverse();
  const pts = cellsOnRoute.map(centre);
  pts[0] = { x: ax, z: az };
  if (t === cellJ(bz) * w + cellI(bx)) pts[pts.length - 1] = { x: bx, z: bz };
  // pull it straight: from each corner, on to the furthest point still in a clear straight line
  const out = [];
  for (let k = 0; k < pts.length - 1;) {
    let j = k + 1;
    while (j + 1 < pts.length && gridClear(pts[k].x, pts[k].z, pts[j + 1].x, pts[j + 1].z)) j++;
    out.push(pts[j]); k = j;
  }
  return out.length ? out : [pts[pts.length - 1]];
}
// length of the walking route between two points (Infinity when there is none within maxExpand squares)
export function routeLength(ax, az, bx, bz, maxExpand) {
  if (gridClear(ax, az, bx, bz)) return Math.hypot(bx - ax, bz - az);
  const r = findPath(ax, az, bx, bz, maxExpand); if (!r) return Infinity;
  let L = 0, px = ax, pz = az; for (const p of r) { L += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z; }
  return L;
}

// where soldier e should head for now to get to (tx, tz): the target itself when the way is clear (or no route is known),
// else the next corner of his route. The route (e.path) is redone when the target moves, every replanT, or when he is stuck.
export function steer(e, tx, tz) {
  if (gridClear(e.x, e.z, tx, tz)) { e.path = null; return { x: tx, z: tz }; }
  let r = e.path;
  const stale = !r || Math.hypot(r.gx - tx, r.gz - tz) > P.goalMove || S.time > r.t || e.stuckT > 0.25;
  if (stale && budget > 0) {
    budget--;
    r = e.path = { pts: findPath(e.x, e.z, tx, tz), i: 0, gx: tx, gz: tz, t: S.time + P.replanT * (0.8 + Math.random() * 0.4) };
  }
  if (!r || !r.pts) return { x: tx, z: tz };   // no route: straight at it (the stuck sidestep in enemies/ai.js still helps)
  const pts = r.pts;
  while (r.i < pts.length - 1 && (Math.hypot(pts[r.i].x - e.x, pts[r.i].z - e.z) < 0.5 || gridClear(e.x, e.z, pts[r.i + 1].x, pts[r.i + 1].z))) r.i++;
  return pts[r.i];
}
// ?test: the grid and the last route of each soldier, for checks in the browser console (__g.path)
export const pathDebug = { G, stats, findPath, gridClear, routeLength };
