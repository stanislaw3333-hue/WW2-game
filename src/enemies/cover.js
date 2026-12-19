// Cover for soldiers, on every floor. Cover points are made once from the level's collision blocks, pillars and line walls (a ring
// of points just outside each block and pillar, a row along both faces of each wall), one for each floor height there where a body
// can stand and the obstacle reaches him (enemies/path.js floorsAt), so any solid prop is cover with no level data, and so are the
// walls of a building's upper storeys (beside a window, by a doorway). Whether a point is cover is decided against where the player
// is right now (as the soldier knows him), with line-of-sight rays from points over a body at the point's floor (c.y) up:
//   low cover  - ducked he is hidden all over (ENEMY_TACTICS.hideKneel) and he can see over it kneeling, half-crouched or standing
//   high cover - he cannot see over it; he steps out sideways only as far as his leaned head needs (peekSteps, leanEye) and leans
//                out to shoot (lean = +1 his left, -1 his right)
//   blind      - hidden but he cannot shoot from it (used only when nothing else is near)
// High cover he can lean out of on both sides keeps the other side in `alt` (a rated soldier swaps sides: ENEMY_SKILL.from.peekSwap).
import { boxes, circles, segs, enemies } from '../core/state.js';
import { ENEMY_TACTICS as T, ENEMY_PATH, ENEMY_SKILL as SK, ENEMY_SPREAD as SP } from '../core/config.js';
import { clearLine, walkable, segHitsBox, segHitsCircle } from './sight.js';
import { zoneOf } from './nav.js';
import { routeLength, findPath, floorsAt, standable } from './path.js';
import { touches, circleTouches } from '../player/collide.js';
import { target } from './know.js';

let POINTS = null, builtFor = '';
const sig = () => `${boxes.length},${circles.length},${segs.length}`;
// how high above floor y obstacle src reaches (a low wall shorter than 0.9 m is no cover worth the name standing)
const reaches = (src, y) => src.box ? touches(src.box, y) : src.circle ? circleTouches(src.circle, y) : touches(src.seg, y) && (src.seg.y1 === undefined || src.seg.y1 - y > 0.9);

function build() {
  const raw = [], o = T.offset;
  let src = null;   // the obstacle the points being made belong to
  const line = (x0, z0, x1, z1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / T.spacing)); for (let i = 0; i <= n; i++) raw.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, src]); };
  for (const b of boxes) {
    if (Math.max(b.x1 - b.x0, b.z1 - b.z0) < T.minSize) continue;
    src = { box: b };
    const x0 = b.x0 - o, x1 = b.x1 + o, z0 = b.z0 - o, z1 = b.z1 + o;
    line(x0, z0, x1, z0); line(x1, z0, x1, z1); line(x1, z1, x0, z1); line(x0, z1, x0, z0);
  }
  for (const c of circles) {
    if (c.r * 2 < T.minSize) continue;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; raw.push([c.cx + Math.sin(a) * (c.r + o), c.cz + Math.cos(a) * (c.r + o), { circle: c }]); }
  }
  // line walls: a row of points along each face, offset + its half thickness out
  for (const s of segs) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, L = Math.hypot(dx, dz);
    if (L < T.minSize) continue;
    const nx = -dz / L * (o + s.r), nz = dx / L * (o + s.r);
    src = { seg: s };
    for (const k of [1, -1]) line(s.ax + nx * k, s.az + nz * k, s.bx + nx * k, s.bz + nz * k);
  }
  const seen = new Set(); POINTS = [];
  for (const [x, z, s] of raw) for (const y of floorsAt(x, z)) {
    if (!reaches(s, y)) continue;   // the obstacle is not there at this floor (an upper wall over the ground, a post below a floor)
    const key = Math.round(x / 0.4) + ',' + Math.round(z / 0.4) + ',' + Math.round(y);
    if (seen.has(key)) continue;
    seen.add(key); POINTS.push({ x, z, y, zone: zoneOf(x, z), ...s });
  }
  builtFor = sig();
}
export function coverPoints() { if (!POINTS || builtFor !== sig()) build(); return POINTS; }

// is the point taken by another soldier (his chosen cover, or he stands on it)? (on the same floor)
const near = (a, b, r) => Math.hypot(a.x - b.x, a.z - b.z) < r && Math.abs((a.y || 0) - (b.y || 0)) < 1.2;
// how crowded cover point c is for soldier e: m short of ENEMY_SPREAD.cover from each squadmate on its floor (or the cover he is going to)
function crowd(c, e) {
  const r = SP.cover[e.def && e.def.aggressive ? 1 : 0];
  let n = 0;
  for (const o of enemies) {
    if (o === e || !o.alive || !o.alert || Math.abs((o.y || 0) - c.y) > 1.5) continue;
    const t = o.cover || o, d = Math.hypot(t.x - c.x, t.z - c.z);
    if (d < r) n += r - d;
  }
  return n;
}
const claimed = (c, e) => enemies.some(o => o !== e && o.alive && ((o.cover && near(o.cover, c, 1.2)) || near(o, c, 0.9)));
export const angDiff = (a, b) => { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

// what kind of cover point c is against the player right now (P: where soldier e knows him to be, enemies/know.js target), or null if it is no cover
const seesFrom = (P, x, z, h) => clearLine(x, h, z, P.ex, P.ey, P.ez);
// are all of a body's points (ENEMY_TACTICS.hideKneel / hideStand: [height, to his side, forward]) at (x, z) on floor y hidden from P?
// The head point comes first: most points that are no cover fail on it
function hiddenAt(P, x, z, y, pts) {
  const fx = P.x - x, fz = P.z - z, fl = Math.hypot(fx, fz) || 1, ux = fx / fl, uz = fz / fl;   // (ux, uz) toward P; his left (uz, -ux)
  for (const [h, s, f] of pts) if (seesFrom(P, x + uz * s + ux * f, z - ux * s + uz * f, y + h)) return false;
  return true;
}
// low cover:  he is hidden ducked (hideKneel) and sees over it from one of ENEMY_TACTICS.eyes: aim = 'kneel' | 'crouch' | 'stand',
//             the lowest that does (he shoots from there)
// high cover: he cannot see over it standing. For each side, the first of peekSteps m he can step out to (his left = (lx, lz))
//             from where his head, leaned out leanEye m further, sees the player: px, pz, lean (+1 his left, -1 his right), lowPeek
//             (his head sees kneeling there too). hideLow: standing he is not hidden, so between peeks he kneels
function evaluate(c, P) {
  const y = c.y, E = T.eyes;
  if (!hiddenAt(P, c.x, c.z, y, T.hideKneel)) return null;
  const fx = P.x - c.x, fz = P.z - c.z, fl = Math.hypot(fx, fz) || 1, lx = fz / fl, lz = -fx / fl;
  const base = { x: c.x, z: c.z, y, lx, lz, px: c.x, pz: c.z, lean: 0, lowPeek: false };
  for (const aim of ['kneel', 'crouch', 'stand']) if (seesFrom(P, c.x, c.z, y + E[aim])) return { ...base, low: true, aim };
  const hideLow = !hiddenAt(P, c.x, c.z, y, T.hideStand);
  const first = Math.random() < 0.5 ? 1 : -1, sides = [];
  for (const s of [first, -first]) {
    for (const o of T.peekSteps) {
      const px = c.x + lx * s * o, pz = c.z + lz * s * o;
      if (!standable(px, pz, y) || !walkable(c.x, c.z, px, pz, y)) break;   // no further this way
      const le = T.leanEye - T.peekMargin, ex = px + lx * s * le, ez = pz + lz * s * le;   // (his head, a margin short of where it goes)
      if (seesFrom(P, ex, ez, y + E.stand - 0.05)) { sides.push({ px, pz, lean: s, lowPeek: seesFrom(P, ex, ez, y + E.kneel - 0.05) }); break; }
    }
  }
  if (sides.length) return { ...base, low: false, hideLow, ...sides[0], alt: sides[1] || null };
  return { ...base, low: false, hideLow, blind: true };
}
// does soldier e's chosen cover still hide him from the player (as he knows him: out of sight, a flank he has not seen or heard goes
// unnoticed)? Ducked behind low cover (or high cover he must kneel behind), standing behind high cover
export function coverHolds(e) {
  const c = e.cover; if (!c) return false;
  const P = target(e);
  if (Math.hypot(c.x - P.x, c.z - P.z, (c.y || 0) - P.y) < T.minPlayerDist * 0.8) return false;
  return hiddenAt(P, c.x, c.z, c.y || 0, c.low || c.hideLow ? T.hideKneel : T.hideStand);
}

// share of the way from soldier e to point c (straight, or his route round things) that the player can see, sampled every 2 m at chest height
function seenAlong(e, c, P) {
  const ey0 = e.y || 0, straight = walkable(e.x, e.z, c.x, c.z, ey0) && Math.abs(ey0 - c.y) < 0.6;
  const pts = [{ x: e.x, z: e.z, y: ey0 }, ...(straight ? [c] : findPath(e.x, e.z, c.x, c.z, 3000, ey0, c.y) || [c])], ey = { x: P.ex, y: P.ey, z: P.ez };
  let n = 0, seen = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], m = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 2));
    for (let i = 1; i <= m; i++) { const t = i / m; n++; if (clearLine(a.x + (b.x - a.x) * t, (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t + 1.2, a.z + (b.z - a.z) * t, ey.x, ey.y, ey.z)) seen++; }
  }
  return n ? seen / n : 0;
}
// does the line from (ax, az) to (bx, bz) cross wall s (grown by r)?
function segCross(ax, az, bx, bz, s, r) {
  const ex = s.bx - s.ax, ez = s.bz - s.az, el = Math.hypot(ex, ez) || 1, gx = ex / el * r, gz = ez / el * r;
  const px = s.ax - gx, pz = s.az - gz, qx = s.bx + gx, qz = s.bz + gz;
  const d = (bx - ax) * (qz - pz) - (bz - az) * (qx - px);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / d, u = ((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}
// picks cover for soldier e. mode: 'any' (best nearby), 'advance' (closer to the player than he is now; with the player in sight
// and already within his fighting distance, a new spot will do; out of sight it must be closer, or he shuffles between two),
// 'flank' (toward e.flankBearing, the bearing from the player he is swinging round to). Returns a cover object or null.
// Distances count a floor's height difference x1.5 (stairs are a longer way round than the straight line).
export function chooseCover(e, mode, maxDist = T.searchRadius) {
  const P = target(e), pts = coverPoints(), ze = zoneOf(e.x, e.z), ey = e.y || 0, py = P.y;
  const d3 = (x, z, y, X, Z, Y) => Math.hypot(x - X, z - Z) + Math.abs(y - Y) * 1.5;
  const dEP = d3(e.x, e.z, ey, P.x, P.z, py);
  const cands = [];
  for (const c of pts) {
    if (c.zone !== ze) continue;
    const dE = d3(c.x, c.z, c.y, e.x, e.z, ey); if (dE > maxDist) continue;
    const dP = d3(c.x, c.z, c.y, P.x, P.z, py); if (dP < T.minPlayerDist) continue;
    // cheap first test: its own obstacle (or one at its corner, grown a little) must lie between it and the player
    if (c.box ? !segHitsBox(c.x, c.z, P.x, P.z, c.box, 0.1) : c.circle ? !segHitsCircle(c.x, c.z, P.x, P.z, c.circle, 0.05) : !segCross(c.x, c.z, P.x, P.z, c.seg, 0.3)) continue;
    const R = e.fightR ?? e.range;   // his fighting distance (tactics.js fightRange)
    let s = -Math.abs(dP - R) * 0.6 - dE * 0.25 - crowd(c, e) * SP.coverCost;   // (away from his squadmates: ENEMY_SPREAD)
    if (mode === 'advance') {
      if (dE < 1.5) continue;
      if (dEP > R || !e.los) { if (dP > dEP - 2) continue; s += (dEP - dP) * 0.3; }
    } else if (mode === 'flank') {
      if (dE < 1.5) continue;
      s -= Math.abs(angDiff(Math.atan2(c.x - P.x, c.z - P.z), e.flankBearing)) * 8;
    }
    cands.push([s, c]);
  }
  cands.sort((a, b) => b[0] - a[0]);
  let blind = null, tried = 0, routed = 0;
  // he can run to it straight, or round something (up or down stairs) by a route not much longer (a few short routes per search at most)
  const reach = c => (Math.abs(c.y - ey) < 0.6 && walkable(e.x, e.z, c.x, c.z, ey)) || (routed++ < 4 && routeLength(e.x, e.z, c.x, c.z, 3000, ey, c.y) < d3(c.x, c.z, c.y, e.x, e.z, ey) * ENEMY_PATH.coverDetour + 2);
  for (const [, c] of cands) {
    if (tried >= 10) break;
    if (claimed(c, e) || !reach(c)) continue;
    tried++;
    if (mode === 'flank' && e.sk.hiddenFlank && seenAlong(e, c, P) > SK.hiddenFlankMax) continue;   // an elite flanks only out of the player's sight
    const ev = evaluate(c, P);
    if (!ev) continue;
    if (!ev.blind) return ev;
    blind ||= ev;
  }
  return mode === 'any' ? blind : null;
}
