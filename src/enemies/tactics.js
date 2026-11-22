// How an alerted soldier fights (they fight to the death; there is no search or retreat). Each one is in one of:
//   move   - going to a chosen cover point (enemies/cover.js), round anything in the way (enemies/path.js). With the player in sight
//            he only takes cover within coverWalkMax and walks there facing him, still shooting; out of sight (or flanking) he runs,
//            turned the way he goes, holding his fire, and opens up again once there (ai.js)
//   cover  - at it: ducks (kneels behind low cover) for hideT, then pops up or leans out (high cover) and shoots for exposeT. He keeps
//            cover he can fight from: he moves up only after coverNoSightT s without sight of the player, or when it no longer hides him
//   open   - no cover near: holds his spot and shoots (some kneel when the player is beyond kneelDist, closer they stand); closes in
//            when the player is out of sight or beyond holdRange x his range
//   chase  - the player is in another nav zone and out of sight: follows the level's nav links (enemies/nav.js)
//   evade  - runs from a grenade that landed near him (if he notices it: his rating sets how likely and how fast); rated 4+, he may
//            run to it and kick it away from his squad; 6+, at the player when he can
// Squad rules: while one soldier within leapfrogRadius runs to new cover, the others wait their turn and pop up to give
// covering fire. Every so often one soldier is sent to flank (cover toward a bearing flankAngle round the player); while he does,
// the rated 6+ others cover him (e.covering: quicker fire, longer up, longer suppressing fire at where they last saw the player).
// Suppression (e.supp, from player rounds passing close) keeps him down in cover and spoils his aim (enemies/combat.js).
// His AI rating (e.sk, ENEMY_SKILL; enemies/skill.js) sets how hard suppression pins him, how fast he dodges grenades, and which of these he does:
// flanking (by unseen routes at 8+), leaning out from alternate sides, reloading behind cover,
// and charging a player who is reloading (rush).
// Tunables: ENEMY_TACTICS, ENEMY_SUPPRESS, ENEMY_EVADE, ENEMY_SKILL in core/config.js.
import { S, player, enemies } from '../core/state.js';
import { ENEMY, ENEMY_TACTICS as T, ENEMY_SUPPRESS as SUP, ENEMY_EVADE as EV, ENEMY_SKILL as SK, ENEMY_WEAPON, GRENADE } from '../core/config.js';
import { gun } from '../weapons/guns.js';
import { SFX } from '../audio/audio.js';
import { clearLine } from './sight.js';
import { liveGrenades } from '../effects/grenade.js';
import { chooseCover, coverHolds, angDiff } from './cover.js';
import { zoneOf, navTarget } from './nav.js';
import { alertEnemy } from './combat.js';
import { steer } from './path.js';

const rnd = ([a, b]) => a + Math.random() * (b - a), MV = ENEMY.move;
const out = { mvx: 0, mvz: 0, speed: 0, face: 0, aim: 0 };
const allyMoving = e => enemies.some(o => o !== e && o.alive && o.alert && o.tac === 'move' && Math.hypot(o.x - e.x, o.z - e.z) < T.leapfrogRadius);
const bearing = e => Math.atan2(e.x - player.x, e.z - player.z);

// ---- grenades: checked a few times a second for every living soldier. His AI rating (e.sk) sets how far off he can notice one
// (nadeSee), the chance he does on each look (nadeNotice) and how long he takes to react (evade); before the fight (not alerted)
// he is slower to take it in (ENEMY_EVADE.unaware); see ENEMY_EVADE
export function checkGrenades(e) {
  if (e.tac === 'evade') return;
  const U = e.alert ? null : EV.unaware;
  for (const g of liveGrenades) {
    if (g.p.y > 1 || g.fuse < 0.3) continue;
    const dx = g.p.x - e.x, dz = g.p.z - e.z, d = Math.hypot(dx, dz);
    if (d > e.sk.nadeSee * (U ? U.see : 1)) continue;
    // in front of him and in clear sight, or he heard it land (enemies/hearing.js grenadeLandNoise), or it is at his feet; then only a chance he takes it in
    const inView = d < EV.feel || e.heardNade === g || ((Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / (d || 1) >= e.sk.coneCos && clearLine(e.x, e.eye || 1.6, e.z, g.p.x, g.p.y + 0.15, g.p.z));
    if (!inView || Math.random() > e.sk.nadeNotice * (U ? U.notice : 1)) continue;
    alertEnemy(e);
    e.tac = 'evade'; e.evadeG = g; e.evadeT = rnd(EV.react) * e.sk.evade; e.cover = null; e.rushT = 0;
    e.kickTry = !!e.sk.kick; e.kickTo = null; e.kickT = -1;
    return;
  }
}

// where a soldier standing at the grenade g can kick it. Rated kickBack and up: at the player if he can; otherwise (and below kickBack)
// away from the squad. Returns a landing point {x, z}, or null when no kick lands clear of every soldier (kickSafe) without hitting a wall
const allyClear = (x, z) => enemies.every(o => !o.alive || Math.hypot(o.x - x, o.z - z) >= EV.kickSafe);
const kickLine = (g, x, z) => clearLine(g.p.x, 0.5, g.p.z, x, 0.5, z);
function planKick(e, g) {
  const px = player.x - g.p.x, pz = player.z - g.p.z, pd = Math.hypot(px, pz);
  // rated ENEMY_SKILL.from.kickBack and up: back at the player when he is in range (at least kickDist[0] out, so it clears the squad)
  if (e.sk.kickBack && pd <= EV.kickMax) {
    const r = Math.max(pd, EV.kickDist[0]) / (pd || 1), x = g.p.x + px * r, z = g.p.z + pz * r;
    if (allyClear(x, z) && kickLine(g, x, z)) return { x, z };
  }
  // away: the direction whose landing spot is furthest from every soldier; rated kickBack, leaning toward the player's side.
  // Below kickBack he only gets rid of it: where the player is plays no part (it may still land on him)
  let best = null, bs = -Infinity;
  const dist = rnd(EV.kickDist);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2, x = g.p.x + Math.sin(a) * dist, z = g.p.z + Math.cos(a) * dist;
    if (!allyClear(x, z) || !kickLine(g, x, z)) continue;
    let near = Infinity; for (const o of enemies) if (o.alive) near = Math.min(near, Math.hypot(o.x - x, o.z - z));
    const s = near + (e.sk.kickBack ? 3 : 0) * (Math.sin(a) * px + Math.cos(a) * pz) / (pd || 1);   // only a kickBack-rated soldier aims his away-kick your way
    if (s > bs) { bs = s; best = { x, z }; }
  }
  return best;
}
// the grenade leaves his boot: a low lofted kick that lands on the planned spot after kickFlight s
function kickGrenade(e, g) {
  const T = EV.kickFlight;
  g.v.set((e.kickTo.x - g.p.x) / T, (0.05 - g.p.y) / T + 0.5 * GRENADE.gravity * T, (e.kickTo.z - g.p.z) / T);
  g.p.y = Math.max(g.p.y, 0.15);
  SFX.thud(Math.hypot(player.x - g.p.x, player.z - g.p.z));
}

function evade(e, dt) {
  const g = e.evadeG;
  if (!g || !liveGrenades.includes(g)) { e.tac = 'none'; e.evadeG = null; e.kickTo = null; e.kickT = -1; e.thinkT = 0; return false; }
  const ax = e.x - g.p.x, az = e.z - g.p.z, d = Math.hypot(ax, az) || 0.01;
  e.evadeT -= dt;
  if (e.evadeT > 0) { out.face = Math.atan2(-ax, -az); out.aim = 0.3; return true; }   // sees it, about to run
  // rated to kick (ENEMY_SKILL.from.kick): once he has reacted, a grenade at rest close by with time left on it is kicked, if a safe spot exists
  if (e.kickTry) {
    // still rolling close by, with time on it: he watches it come to rest before he decides (a quick soldier sees it early)
    const rolling = g.v.length() >= EV.kickRest;
    if (rolling && d < EV.kickReach + 1 && g.fuse > EV.kickFuse) { out.face = Math.atan2(-ax, -az); out.aim = 0.3; return true; }
    e.kickTry = false;
    if (!rolling && d < EV.kickReach && g.fuse > EV.kickFuse) e.kickTo = planKick(e, g);
  }
  if (e.kickTo) {
    if (e.kickT < 0) {
      if (g.fuse < 0.4) { e.kickTo = null; return true; }   // too late: he runs
      if (d > 0.6) { out.mvx = -ax / d; out.mvz = -az / d; out.speed = EV.kickSpeed; out.face = Math.atan2(-ax, -az); out.aim = 0.1; return true; }
      e.kickT = 0; e.kicked = false;
    }
    e.kickT += dt; out.aim = 0.1;
    out.face = Math.atan2(e.kickTo.x - e.x, e.kickTo.z - e.z);   // turns to send it where he planned
    if (!e.kicked && e.kickT >= EV.kickAt) { e.kicked = true; kickGrenade(e, g); }
    if (e.kickT >= EV.kickT) { e.kickT = -1; e.kickTo = null; e.tac = 'none'; e.evadeG = null; e.thinkT = 0; return false; }
    return true;
  }
  if (d < EV.safe) { out.mvx = ax / d; out.mvz = az / d; out.speed = EV.speed; out.face = Math.atan2(ax, az); out.aim = 0.1; }
  return true;
}

// ---- flanking: once per frame
let flankT = rnd(T.flankEvery);
export function updateSquad(dt) {
  for (const e of enemies) if (e.role === 'flank') {
    e.roleT += dt;
    if (!e.alive || !e.alert || e.roleT > T.flankMaxT || Math.abs(angDiff(bearing(e), e.flankBearing)) < 0.3) e.role = null;
  }
  // covering fire: while one of them flanks, the rated ones (ENEMY_SKILL.from.coverFire) still fighting pin the player down for him
  const flanking = enemies.some(e => e.role === 'flank');
  for (const e of enemies) e.covering = flanking && e.role !== 'flank' && e.alive && e.alert && e.sk.coverFire;
  if ((flankT -= dt) > 0) return;
  flankT = rnd(T.flankEvery);
  const fighting = enemies.filter(e => e.alive && e.alert && (e.tac === 'cover' || e.tac === 'open'));
  if (fighting.length < 2 || enemies.some(e => e.role === 'flank')) return;
  let sx = 0, sz = 0; for (const e of fighting) { sx += e.x - player.x; sz += e.z - player.z; }
  const base = Math.atan2(sx, sz);
  const able = fighting.filter(e => e.sk.flank); if (!able.length) return;
  const best = able.filter(e => e.sk.hiddenFlank), smg = able.filter(e => e.weapon === 'mp40' || e.weapon === 'stg44'), pool = best.length ? best : smg.length ? smg : able;
  const f = pool[(Math.random() * pool.length) | 0];
  const side = angDiff(bearing(f), base) >= 0 ? 1 : -1;   // swing out further on the side he is already on
  f.role = 'flank'; f.roleT = 0; f.flankBearing = base + side * T.flankAngle; f.thinkT = 0;
}

// ---- decisions, every ENEMY_TACTICS.thinkT seconds
// with the player in sight he only considers cover he can walk to while facing him (coverWalkMax); out of sight, or flanking, any in reach
function pickCover(e, mode) {
  const max = e.los && mode !== 'flank' ? T.coverWalkMax : T.searchRadius;
  let c = chooseCover(e, mode, max);
  if (!c && mode === 'flank') c = chooseCover(e, 'advance');
  if (c) { e.cover = c; e.tac = 'move'; e.moveT = 0; return true; }
  return false;
}
function settle(e) {
  e.tac = 'cover'; e.coverT = 0;
  e.phase = allyMoving(e) || Math.random() < 0.4 ? 'expose' : 'hide';
  e.phaseT = e.phase === 'hide' ? rnd(T.hideT) * 0.6 : rnd(T.exposeT) * e.sk.expose;
}
function think(e, dist) {
  // the player is reloading close by, and he saw him a moment ago: charge him (ENEMY_SKILL.from.rush)
  if (e.sk.rush && e.rushT <= 0 && gun.state === 'reload' && dist < SK.rushDist && dist > T.closeBreak && S.time - e.seenT < 3) {
    e.rushT = SK.rushT; e.tac = 'open'; e.cover = null; return;
  }
  const ze = zoneOf(e.x, e.z), zp = zoneOf(player.x, player.z);
  // the player is in another zone and out of sight: follow the nav links to him
  if (ze !== zp && ze >= 0 && zp >= 0 && !e.los) {
    if (e.tac !== 'chase' && e.noLosT > 0.6) { e.tac = 'chase'; e.cover = null; }
    return;
  }
  if (e.tac === 'chase') e.tac = 'none';
  if (dist < T.closeBreak) { e.tac = 'open'; e.cover = null; return; }
  if (e.tac === 'move') return;
  if (e.tac === 'cover') {
    if (!coverHolds(e)) { if (!pickCover(e, 'any')) { e.tac = 'open'; e.cover = null; } return; }   // outflanked: move now
    // he keeps cover he can fight from: he moves up only once he has not seen the player for coverNoSightT s (a flanker moves on soon)
    const wantMove = e.noLosT > T.coverNoSightT || (e.role === 'flank' && e.coverT > 1.5);
    if (wantMove && !allyMoving(e) && !pickCover(e, e.role === 'flank' ? 'flank' : 'advance') && e.noLosT > T.coverNoSightT * 1.5) {
      e.tac = 'open'; e.cover = null;   // nowhere closer to hide: go at him
    }
    return;
  }
  // in the open with an empty or nearly empty gun: a rated soldier gets behind cover to reload, without waiting his turn
  if (e.sk.coverReload && (e.reloading || e.ammo <= ENEMY_WEAPON[e.weapon].mag * 0.25) && pickCover(e, 'any')) return;
  // just lost sight of the player and can see where he was: a rated 6+ soldier stays up and keeps firing there (enemies/ai.js) before he looks for cover
  if (e.tac === 'open' && e.spotLos && S.time - e.seenT < (e.covering ? SK.coverFireT : SK.suppressT)) return;
  // none / open: get into cover when there is some (in turn with the others, unless he has nothing yet). Out of sight of the
  // player for a while he only takes cover that gets him closer, or he would go back to the cover he just gave up on
  if (e.tac === 'none' || !allyMoving(e)) pickCover(e, e.role === 'flank' ? 'flank' : e.noLosT > T.noLosAdvanceT ? 'advance' : 'any');
  if (e.tac === 'none') e.tac = 'open';
}

// ---- per-frame movement for each state; all set `out` and return it
function toward(tx, tz, speed) { const l = Math.hypot(tx, tz) || 1; out.mvx = tx / l; out.mvz = tz / l; out.speed = speed; }
function chase(e) {
  const t = navTarget(e);
  toward(t.x - e.x, t.z - e.z, ENEMY.chaseSpeed);
  out.aim = e.los ? 0.85 : 0.35;
  if (!e.los) out.face = Math.atan2(out.mvx, out.mvz);
}
// in the open: with the player in sight and within holdRange x his range he holds his spot and shoots (kneeling, if he is one who
// kneels, when the player is beyond kneelDist; standing closer, backing off within 3.5 m); otherwise he closes in
function open(e, dt, dist, dx, dz) {
  if (!(e.los && dist < e.range * T.holdRange)) { chase(e); return; }
  out.aim = 1;
  if (e.kneeler === undefined) e.kneeler = Math.random() < T.kneelShare;
  if (dist < 3.5) toward(-dx, -dz, ENEMY.retreatSpeed);
  else if (e.kneeler && dist > T.kneelDist) e.kneel = 1;
}
function move(e, dt, dist, dx, dz) {
  const c = e.cover, tx = c.x - e.x, tz = c.z - e.z, tl = Math.hypot(tx, tz);
  e.moveT += dt;
  if (tl < 0.3) { settle(e); inCover(e, 0); return; }
  if (e.moveT > T.moveGiveUpT) { e.tac = 'open'; e.cover = null; open(e, dt, dist, dx, dz); return; }
  const s = steer(e, c.x, c.z), mx = s.x - e.x, mz = s.z - e.z;   // round anything in the way
  if (e.los && e.role !== 'flank') {
    // the player in sight: he walks there facing him and keeps shooting (forward a little quicker, sideways and back at a side-step)
    const fwd = Math.abs(angDiff(Math.atan2(mx, mz), Math.atan2(dx, dz))) < MV.fwdCone;
    toward(mx, mz, Math.min(fwd ? T.coverWalkSpeed : MV.sideMax, tl * 2 + 0.2)); out.aim = 1;
    e.moveT -= dt * 0.6;   // a walk takes longer: he gives up on it later
    return;
  }
  toward(mx, mz, ENEMY.chaseSpeed * (tl < 1 ? 0.6 : 1));
  out.aim = e.los ? 0.85 : 0.35;
  if (!e.los) out.face = Math.atan2(out.mvx, out.mvz);
}
function inCover(e, dt) {
  const c = e.cover;
  e.coverT += dt; e.phaseT -= dt;
  const hideAt = e.sk.hideAt;   // suppression that keeps him down: from his AI rating
  if (e.phase === 'hide' && (allyMoving(e) || e.covering) && e.supp < hideAt) e.phaseT = Math.min(e.phaseT, 0.25);   // covering fire
  if (e.phase === 'expose' && (e.reloading || e.supp > hideAt + 0.2)) e.phaseT = 0;                   // duck to reload, or when rounds come too close
  // ducked with a half-empty gun: a rated soldier tops it up now rather than run dry when he is up
  if (e.phase === 'hide' && e.sk.coverReload && !e.reloading && e.ammo < ENEMY_WEAPON[e.weapon].mag * 0.5) e.wantReload = true;
  if (e.phaseT <= 0) {
    if (e.phase === 'hide') {
      if (e.supp < hideAt && !e.reloading && !e.wantReload && !c.blind) {
        e.phase = 'expose'; e.phaseT = rnd(T.exposeT) * e.sk.expose * (e.covering ? SK.coverFireExpose : 1);
        if (e.sk.peekSwap && c.alt) [c.px, c.pz, c.lean, c.alt] = [c.alt.px, c.alt.pz, c.alt.lean, { px: c.px, pz: c.pz, lean: c.lean }];   // the other side this time
      } else e.phaseT = 0.4;
    } else { e.phase = 'hide'; e.phaseT = rnd(T.hideT) * (1 + e.supp); }
  }
  const up = e.phase === 'expose', peek = up && !c.low;
  const tx = (peek ? c.px : c.x) - e.x, tz = (peek ? c.pz : c.z) - e.z, tl = Math.hypot(tx, tz);
  if (tl > 0.08) toward(tx, tz, Math.min(ENEMY.strafeSpeed, tl * 6));
  out.aim = up ? 1 : 0.3;
  e.kneel = c.low && !up ? 1 : 0;
  e.ready = !c.low && !up ? 1 : 0;   // behind high cover between peeks: knees bent, gun at the ready (READY in poses.js)
  e.lean = peek ? c.lean * e.sk.lean : 0;   // a better rated soldier shows less of himself
}

// alerted soldier e: returns { mvx, mvz, speed, face, aim } for this frame (dx, dz, dist: to the player)
export function tactics(e, dt, dist, dx, dz) {
  out.mvx = out.mvz = out.speed = 0; out.face = Math.atan2(dx, dz); out.aim = e.los ? 1 : 0.5;
  e.kneel = 0; e.lean = 0;
  e.supp = Math.max(0, e.supp - SUP.decay * dt);
  e.noLosT = e.los ? 0 : e.noLosT + dt;
  if (e.tac === 'evade' && evade(e, dt)) return out;
  if ((e.thinkT -= dt) <= 0) { e.thinkT = T.thinkT * (0.75 + Math.random() * 0.5); think(e, dist); }
  if (e.rushT > 0) { e.rushT -= dt; if (dist > T.closeBreak) { const s = steer(e, player.x, player.z); toward(s.x - e.x, s.z - e.z, ENEMY.chaseSpeed); out.aim = 0.85; return out; } }
  if (e.tac === 'move') move(e, dt, dist, dx, dz);
  else if (e.tac === 'cover') inCover(e, dt);
  else if (e.tac === 'chase') chase(e);
  else open(e, dt, dist, dx, dz);
  return out;
}
