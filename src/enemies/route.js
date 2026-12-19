// A soldier's plan from the level logic (docs/logic.md, "Soldiers that arrive later"): a named route line (layout lines of kind
// `route`) he goes along once, at a walk or a run (pace), then what he does at its end (atEnd): `patrol` (walks it back and forth),
// `hold` (stays there on guard), `attack` (hunts the player) or `search` (looks for the player round there, not knowing where he is:
// seekStep). `alerted`: he comes in on edge (e.wary: knows the player is about, not where; ENEMY_WARY); `combat`: he arrives
// knowing where the player is, and leaves the route to fight once he sees him; `stick`: he keeps to the route whatever happens. Set from his layout point on every reset
// (enemies/soldiers.js resetEnemy), a spawn action's words over that, or the goto action (a one-point route to a marker).
// The steps are taken in enemies/ai.js; e.wantAlert is turned into the hunt there (combat.js huntPlayer).
import { ENEMY, ENEMY_KNOW as KN } from '../core/config.js';
import { sstep } from '../core/util.js';
import { S } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { steer } from './path.js';
import { nextSearchSpot } from './know.js';

const MV = ENEMY.move, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), rnd = ([a, b]) => a + Math.random() * (b - a);
// a route line's points [x, z, y] by its shape id or name, or null
export const routeOf = n => { const r = (LEVEL.routes || []).find(x => x.id === n || x.name === n); return r ? r.pts : null; };

// plan: { route (a name), pace, atEnd, stick, alerted, combat } (any may be missing)
export function startPlan(e, plan) {
  e.route = null; e.holdYaw = null; e.wantAlert = false; e.seek = null; e.wary = !!(plan && (plan.alerted || plan.combat));
  if (!plan) return;
  const pts = plan.route ? routeOf(plan.route) : null;
  if (pts && pts.length) setRoute(e, pts, plan);
  else if (plan.atEnd === 'search') seekAt(e, e.x, e.z, e.y || 0);   // no route: he looks for the player round where he stands
  else if (plan.atEnd === 'attack') e.wantAlert = true;
  if (plan.combat) e.wantAlert = true;
}
// he goes along pts ([x, z, y?] each) from the first; a first point within 1 m of him is where he stands already
export function setRoute(e, pts, plan = {}) {
  e.route = { pts, i: Math.hypot(pts[0][0] - e.x, pts[0][1] - e.z) < 1 && pts.length > 1 ? 1 : 0, pace: plan.pace || 'walk', atEnd: plan.atEnd || 'patrol', stick: !!plan.stick, hunt: !!plan.combat };
  e.patrol = null; e.holdYaw = null; e.seek = null;
}
// one frame along his route: where he wants to go and how fast ({ mvx, mvz, speed, face }); at its end, routeEnd. A point he cannot
// get nearer to for ENEMY.routeStall s (in a wood, inside a wall, taken by another man) counts as reached
export function routeStep(e, dt) {
  const R = e.route, near = R.pace === 'run' ? 0.7 : 0.4;
  let p = R.pts[R.i];
  const d = p ? Math.hypot(p[0] - e.x, p[1] - e.z) : 0;
  if (p && (R.best === undefined || d < R.best - 0.3)) { R.best = d; R.stall = 0; }
  else if (p && (R.stall += dt) > ENEMY.routeStall) { p = R.pts[++R.i]; R.best = undefined; }
  while (p && Math.hypot(p[0] - e.x, p[1] - e.z) < near && Math.abs((p[2] ?? e.y ?? 0) - (e.y || 0)) < 0.8) { p = R.pts[++R.i]; R.best = undefined; }
  if (!p) { routeEnd(e); return { mvx: 0, mvz: 0, speed: 0, face: e.yaw }; }
  const s = steer(e, p[0], p[1], p[2]), sx = s.x - e.x, sz = s.z - e.z, sl = Math.hypot(sx, sz) || 1, dir = Math.atan2(sx, sz);   // round anything in the way
  // he turns toward the next leg before he goes on at full pace (as on a patrol)
  const off = Math.abs(wrap(dir - e.yaw)), top = R.pace === 'run' ? ENEMY.routeRun : ENEMY.routeWalk;
  return { mvx: sx / sl, mvz: sz / sl, speed: top * (1 - sstep(MV.fwdCone * 0.5, MV.fwdCone * 1.6, off)), face: dir };
}
// at the route's last point: patrol it back and forth (as a patrol: a pause at each point), hold there, hunt the player, or look for him
export function routeEnd(e) {
  const R = e.route; if (!R) return;
  e.route = null;
  if (R.atEnd === 'attack') e.wantAlert = true;
  else if (R.atEnd === 'search') seekAt(e, e.x, e.z, e.y || 0);
  else if (R.atEnd === 'patrol' && R.pts.length > 1) { const p = R.pts; e.patrol = [...p.slice(0, -1).reverse(), ...p.slice(1)]; e.pi = 0; e.waitT = 1 + Math.random() * 2; }
  else e.holdYaw = e.yaw;
}

// ---- atEnd search: he looks for the player round (x, z) on floor y without knowing where he is (he is not alerted: he still has to
// spot or hear him, and fights once he does, ai.js). Spot after spot round it, each further out (know.js nextSearchSpot, ENEMY_KNOW
// seekR; after seekSpots he starts again close in), gun at the ready, looking round at each (lookT, lookSweep), at seekSpeed
export function seekAt(e, x, z, y) {
  e.seek = { x, z, y, spot: null, moveT: 0, lookT: rnd(KN.lookT) * 0.6, lookYaw: e.yaw };   // a first look round where he stands
  e.sx = x; e.sz = z; e.sy = y; e.sN = 0;
  e.patrol = null; e.holdYaw = null;
}
// one frame of it: { mvx, mvz, speed, face, aim }
export function seekStep(e, dt) {
  const Q = e.seek, m = e.sk.search || 1, o = { mvx: 0, mvz: 0, speed: 0, face: e.yaw, aim: 0.6 };
  if (Q.lookT > 0) {   // standing, looking round: a slow sweep each way of where he faces
    Q.lookT -= dt;
    o.face = Q.lookYaw + Math.sin(S.time * 1.1 * m + e.home.x) * KN.lookSweep;
    if (Q.lookT <= 0) {
      e.sx = Q.x; e.sz = Q.z; e.sy = Q.y; if ((e.sN || 0) >= KN.seekSpots) e.sN = 0;   // (an alerted search may have used them meanwhile)
      Q.spot = nextSearchSpot(e, KN.seekR); Q.moveT = 0;
      if (!Q.spot) Q.lookT = rnd(KN.lookT) / m;
    }
    return o;
  }
  const c = Q.spot;
  if (!c) { Q.lookT = rnd(KN.lookT) / m; return o; }
  Q.moveT += dt;
  if (Math.hypot(c.x - e.x, c.z - e.z) < 0.7 || Q.moveT > KN.moveGiveUpT) {   // there (or he cannot get there): look round, facing out from the middle
    Q.lookT = rnd(KN.lookT) / m; Q.lookYaw = Math.atan2(c.x - Q.x, c.z - Q.z); Q.spot = null;
    return o;
  }
  const st = steer(e, c.x, c.z, c.y), sx = st.x - e.x, sz = st.z - e.z, sl = Math.hypot(sx, sz) || 1, dir = Math.atan2(sx, sz);
  o.mvx = sx / sl; o.mvz = sz / sl; o.face = dir;
  o.speed = KN.seekSpeed * m * (1 - sstep(MV.fwdCone * 0.5, MV.fwdCone * 1.6, Math.abs(wrap(dir - e.yaw))));   // turns toward it first
  return o;
}
