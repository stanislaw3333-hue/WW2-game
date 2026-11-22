// Push-out collision for the player and soldiers against level blocks, pillars, blocked grid cells, other soldiers and the player,
// and the walkable height under a point (raised floors and stairs).
import { clamp } from '../core/util.js';
import { player, enemies, boxes, circles, surfaces, blockGrid, segs, pits } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { pointInPoly } from '../world/layout/curve.js';

export const STEP = 0.55;   // m: the highest rise a body walks up onto without jumping (stair ramps rise less than this per step)
const BODY_H = 1.6;         // m: a block whose bottom is above feet + this does not touch the body (upper-storey walls over a ground-floor body)

// height of surface s at (x, z), or -Infinity if (x, z) is outside it (floors may lie below 0 over a pit)
function surfH(s, x, z) {
  if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) return -Infinity;
  if (s.poly && (!pointInPoly(x, z, s.poly) || (s.holes && s.holes.some(h => pointInPoly(x, z, h))))) return -Infinity;
  if (s.dir) {   // a ramp at any angle: from (from) along unit dir for len, half wide either side
    const px = x - s.from[0], pz = z - s.from[1], t = px * s.dir[0] + pz * s.dir[1], a = -px * s.dir[1] + pz * s.dir[0];
    return t < 0 || t > s.len || Math.abs(a) > s.half ? -Infinity : s.ya + (s.yb - s.ya) * t / s.len;
  }
  if (s.y !== undefined) return s.y;
  const t = s.axis === 'x' ? (x - s.x0) / (s.x1 - s.x0) : (z - s.z0) / (s.z1 - s.z0);
  return s.ya + (s.yb - s.ya) * t;
}
// the floor under a body at (x, z) whose feet are at y: the highest surface not more than STEP above the feet (0 = the ground, unless in a pit)
export function groundAt(x, z, y = 0) {
  let g = pits.length && pits.some(p => x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1 && pointInPoly(x, z, p.poly)) ? -1e4 : 0;   // no ground over a pit
  for (const s of surfaces) { const h = surfH(s, x, z); if (h > g && h <= y + STEP) g = h; }
  return g;
}
// the lowest ceiling over a body at (x, z) whose feet are at y (a surface more than STEP above the feet; its slab is 0.2 m thick)
export function ceilingAt(x, z, y = 0) {
  let c = Infinity;
  for (const s of surfaces) { const h = surfH(s, x, z); if (h > y + STEP && h - 0.2 < c) c = h - 0.2; }
  return c;
}
// does block c reach the height band of a body with feet at y?
const touches = (c, y) => !((c.y1 !== undefined && y >= c.y1 - 0.05) || (c.y0 !== undefined && y + BODY_H <= c.y0));

function pushBox(p, x0, x1, z0, z1, Rr) {
  const nx = clamp(p.x, x0, x1), nz = clamp(p.z, z0, z1);
  const dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
  if (d2 >= Rr * Rr) return;
  if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + dx / d * Rr; p.z = nz + dz / d * Rr; }
  else {
    const l = p.x - x0, r = x1 - p.x, t = p.z - z0, b = z1 - p.z, m = Math.min(l, r, t, b);
    if (m === l) p.x = x0 - Rr; else if (m === r) p.x = x1 + Rr; else if (m === t) p.z = z0 - Rr; else p.z = z1 + Rr;
  }
}
export const cellBlocked = (cx, cz) => {
  const G = blockGrid, i = cx - G.x0, j = cz - G.z0;
  return !!G.cells && i >= 0 && j >= 0 && i < G.w && j < G.h && G.cells[j * G.w + i] === 1;
};

// line walls (segs) in 4 m buckets, rebuilt when the list grows
const CELL = 4, segHash = new Map(); let hashedN = -1;
function hashSegs() {
  segHash.clear(); hashedN = segs.length;
  for (const s of segs) {
    const r = s.r + 0.5;
    for (let i = Math.floor((Math.min(s.ax, s.bx) - r) / CELL); i <= Math.floor((Math.max(s.ax, s.bx) + r) / CELL); i++)
      for (let j = Math.floor((Math.min(s.az, s.bz) - r) / CELL); j <= Math.floor((Math.max(s.az, s.bz) + r) / CELL); j++) {
        const k = i * 100003 + j; if (!segHash.has(k)) segHash.set(k, []); segHash.get(k).push(s);
      }
  }
}
function pushSegs(p, Rr, py) {
  if (hashedN !== segs.length) hashSegs();
  const list = segHash.get(Math.floor(p.x / CELL) * 100003 + Math.floor(p.z / CELL));
  if (!list) return;
  for (const s of list) {
    if (!touches(s, py)) continue;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? clamp(((p.x - s.ax) * dx + (p.z - s.az) * dz) / l2, 0, 1) : 0;
    const qx = s.ax + dx * t, qz = s.az + dz * t, ex = p.x - qx, ez = p.z - qz, d = Math.hypot(ex, ez), rr = Rr + s.r;
    if (d < rr && d > 1e-6) { p.x = qx + ex / d * rr; p.z = qz + ez / d * rr; }
  }
}

// p: {x, z, y?} body to move. self: the soldier being resolved (skips itself; also pushes away from the player)
export function resolve(p, self) {
  const Rr = self ? 0.36 : 0.42, py = p.y || 0;
  for (let it = 0; it < 3; it++) {
    for (const c of boxes) if (touches(c, py)) pushBox(p, c.x0, c.x1, c.z0, c.z1, Rr);
    if (blockGrid.cells) {
      const cx = Math.floor(p.x), cz = Math.floor(p.z);
      for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) if (cellBlocked(i, j)) pushBox(p, i, i + 1, j, j + 1, Rr);
    }
    if (segs.length) pushSegs(p, Rr, py);
    for (const c of circles) {
      const dx = p.x - c.cx, dz = p.z - c.cz, d = Math.hypot(dx, dz), rr = c.r + Rr;
      if (d < rr) { if (d < 1e-5) { p.x += rr; } else { p.x = c.cx + dx / d * rr; p.z = c.cz + dz / d * rr; } }
    }
    // other bodies: living soldiers, and the player when resolving a soldier
    for (const e of enemies) if (e.alive && e !== self) {
      const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz), rr = Rr + 0.3;
      if (d < rr && d > 1e-5) { p.x = e.x + dx / d * rr; p.z = e.z + dz / d * rr; }
    }
    if (self) {
      const dx = p.x - player.x, dz = p.z - player.z, d = Math.hypot(dx, dz), rr = Rr + 0.4;
      if (d < rr && d > 1e-5) { p.x = player.x + dx / d * rr; p.z = player.z + dz / d * rr; }
    }
  }
  const B = LEVEL.bounds;
  p.x = clamp(p.x, B.x0, B.x1); p.z = clamp(p.z, B.z0, B.z1);
}
