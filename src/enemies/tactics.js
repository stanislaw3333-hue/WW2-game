// How an alerted soldier fights (they fight to the death; there is no search or retreat). Each one is in one of:
//   move   - going to a chosen cover point (enemies/cover.js), round anything in the way (enemies/path.js). With the player in sight
//            he only takes cover within coverWalkMax and walks there facing him, still shooting; out of sight (or flanking) he runs,
//            turned the way he goes, holding his fire, and opens up again once there (ai.js)
//   cover  - at it: ducks (right down behind low cover: DUCK) for hideT, then comes up (kneeling, half-crouched or standing: the
//            lowest that sees over it) or leans out round high cover, stepping out no further than his head needs, and shoots for exposeT. He keeps
//            cover he can fight from: he moves up only after coverNoSightT s without sight of the player, or when it no longer hides him.
//            Pinned down he may fire blind instead, at where he last saw the player: the gun held up over low cover, or pushed out
//            round the edge of high cover (rated blindSide)
//   open   - no cover near: holds his spot and shoots (some kneel when the player is beyond kneelDist, closer they stand); closes in
//            when the player is out of sight or beyond holdRange x his range
//   chase  - the player is in another nav zone and out of sight: follows the level's nav links (enemies/nav.js)
//   search - out of sight, at the spot where he believed the player was, with nothing newer (enemies/know.js): he checks spots round
//            it, further out each time (the way the player was heading first, if he saw), looking round at each; anything new ends it
//   mg     - runs to a machine gun standing in the level and fires it while the player is in its arc (enemies/mgman.js)
//   evade  - runs from a grenade that landed near him (if he notices it: his rating sets how likely and how fast); rated 4+, he may
//            run to it and kick it away from his squad; 6+, at the player when he can
// Squad rules: while one soldier within leapfrogRadius runs to new cover, the others wait their turn and pop up to give
// covering fire. Every so often one soldier is sent to flank (cover toward a bearing flankAngle round the player); while he does,
// the rated 6+ others cover him (e.covering: quicker fire, longer up, longer suppressing fire at where they last saw the player).
// Suppression (e.supp, from player rounds passing close) keeps him down in cover and spoils his aim (enemies/combat.js).
// His AI rating (e.sk, ENEMY_SKILL; enemies/skill.js) sets how hard suppression pins him, how fast he dodges grenades, and which of these he does:
// flanking (by unseen routes at 8+), leaning out from alternate sides, reloading behind cover,
// and charging a player who is reloading (rush).
// Out of sight he fights where he believes the player is (enemies/know.js target): cover, flanks, rushes and kicks aim there.
// Tunables: ENEMY_TACTICS, ENEMY_SUPPRESS, ENEMY_EVADE, ENEMY_SKILL, ENEMY_KNOW in core/config.js.
import { S, player, enemies } from '../core/state.js';
import { ENEMY_KNOW as KN, ENEMY, ENEMY_TACTICS as T, ENEMY_SUPPRESS as SUP, ENEMY_EVADE as EV, ENEMY_SKILL as SK, ENEMY_WEAPON, GRENADE, ENEMY_DODGE as DG, ENEMY_OFFICER as OFF, ENEMY_RANGE as RG, ENEMY_AGGRESSIVE as AG, ENEMY_SPREAD as SP } from '../core/config.js';
import { skillStats } from './skill.js';
import { gun } from '../weapons/guns.js';
import { SFX, heardFrom } from '../audio/audio.js';
import { clearLine, walkable } from './sight.js';
import { liveGrenades } from '../effects/grenade.js';
import { chooseCover, coverHolds, angDiff } from './cover.js';
import { zoneOf, navTarget } from './nav.js';
import { alertEnemy, staysPut } from './combat.js';
import { steer } from './path.js';
import { target, nextSearchSpot } from './know.js';
import { BLIND_SIDE } from './poses.js';
import { mgChance, manMG, dropMG, mgStay, mgTac } from './mgman.js';

const rnd = ([a, b]) => a + Math.random() * (b - a), MV = ENEMY.move;
const out = { mvx: 0, mvz: 0, speed: 0, face: 0, aim: 0 };
const agg = e => !!(e.def && e.def.aggressive);   // aggressive: rushes the player (ENEMY_AGGRESSIVE)
const allyMoving = e => enemies.some(o => o !== e && o.alive && o.alert && o.tac === 'move' && Math.hypot(o.x - e.x, o.z - e.z) < T.leapfrogRadius);
const bearing = e => { const P = target(e); return Math.atan2(e.x - P.x, e.z - P.z); };   // his bearing from the player (as he knows him)

// ---- grenades: checked a few times a second for every living soldier. His AI rating (e.sk) sets how far off he can notice one
// (nadeSee), the chance he does on each look (nadeNotice) and how long he takes to react (evade); before the fight (not alerted)
// he is slower to take it in (ENEMY_EVADE.unaware); see ENEMY_EVADE
export function checkGrenades(e) {
  if (e.tac === 'evade' || staysPut(e)) return;   // (stay put: a grenade he sees is not the player)
  const U = e.alert || e.wary ? null : EV.unaware;   // (on edge: as watchful as in a fight)
  for (const g of liveGrenades) {
    if (g.p.y - (e.y || 0) > 1 || g.fuse < 0.3 || Math.abs(g.p.y - (e.y || 0)) > 1.5) continue;   // in flight, or on another floor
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
const kickLine = (g, x, z) => clearLine(g.p.x, g.p.y + 0.4, g.p.z, x, g.p.y + 0.4, z);
function planKick(e, g) {
  const P = target(e), px = P.x - g.p.x, pz = P.z - g.p.z, pd = Math.hypot(px, pz);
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
  heardFrom(g.p, () => SFX.thud(Math.hypot(player.x - g.p.x, player.z - g.p.z)));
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

// ---- an officer in the fight lifts the soldiers fighting near him (ENEMY_OFFICER): their rating + bonus while he is alive and in it
const inFight = e => e.alive && e.alert && S.time - e.seenT < OFF.combatT && S.time >= e.seenT;
let officerT = 0;
function updateOfficers(dt) {
  if ((officerT -= dt) > 0) return;
  officerT = OFF.every;
  const leaders = enemies.filter(o => o.officer && inFight(o));
  for (const e of enemies) {
    const boost = !e.officer && inFight(e) && leaders.some(o => Math.hypot(o.x - e.x, o.z - e.z) < OFF.radius && clearLine(o.x, (o.y || 0) + 1.3, o.z, e.x, (e.y || 0) + 1.3, e.z));
    if (boost === e.boosted) continue;
    e.boosted = boost;
    e.sk = skillStats(boost ? Math.min(10, e.skill + OFF.bonus) : e.skill);
  }
}

// ---- flanking: once per frame
let flankT = rnd(T.flankEvery);
export function updateSquad(dt) {
  updateOfficers(dt);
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
  let sx = 0, sz = 0; for (const e of fighting) { const P = target(e); sx += e.x - P.x; sz += e.z - P.z; }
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
// his fighting distance now (ENEMY_RANGE): his range, x lugerGroup.rangeMult for a Luger soldier with allies close by. Sets e.fightR, e.grouped
function fightRange(e) {
  const G = RG.lugerGroup;
  e.grouped = e.weapon === 'luger' && enemies.filter(o => o !== e && o.alive && o.alert && Math.hypot(o.x - e.x, o.z - e.z) < G.radius).length >= G.allies;
  e.fightR = e.range * (e.grouped ? G.rangeMult : 1);
}
function think(e, dist) {
  fightRange(e);
  // the player is reloading close by, and he saw him a moment ago: charge him (ENEMY_SKILL.from.rush)
  if ((e.sk.rush || agg(e)) && e.rushT <= 0 && gun.state === 'reload' && dist < SK.rushDist * (agg(e) ? AG.rushDist : 1) && dist > T.closeBreak && S.time - e.seenT < 3) {
    e.rushT = SK.rushT; e.tac = 'open'; e.cover = null; return;
  }
  // a machine gun placed in the level (enemies/mgman.js): on it (or on his way) until it no longer pays; or one he can fight from now
  if (e.tac === 'mg') { if (mgStay(e, dist)) return; dropMG(e); }
  else if (!e.role && (e.tac === 'open' || e.tac === 'cover' || e.tac === 'none')) { const mt = mgChance(e); if (mt) { manMG(e, mt); return; } }
  const P = target(e), ze = zoneOf(e.x, e.z), zp = zoneOf(P.x, P.z);
  // out of sight: searching goes on until something new comes in (a sighting, a call-out, a noise); at the believed spot with
  // nothing newer than staleT s, he starts a search (a soldier in cover or on his way to it moves up first: coverNoSightT)
  if (e.tac === 'search') { if (e.los || e.kT > e.sFrom) e.tac = 'none'; else return; }
  if (!e.los && (e.tac === 'open' || e.tac === 'none' || e.tac === 'chase') && e.kT >= 0 && S.time - e.kT > KN.staleT && dist < KN.arrive) { startSearch(e, P); return; }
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
    // aggressive: only a moment in each cover, then the next one closer, or straight at the player
    if (agg(e)) { if (e.coverT > AG.coverT && !pickCover(e, 'advance')) { e.tac = 'open'; e.cover = null; } return; }
    // he keeps cover he can fight from: he moves up only once he has not seen the player for coverNoSightT s (a flanker moves on soon)
    // ...or, with a weapon that fights close (ENEMY_RANGE.advance; not a Luger soldier in a group), while the player in sight is far off
    const adv = !e.grouped && RG.advance[e.weapon];
    if (adv && e.los && dist > e.fightR * adv && e.coverT > RG.advanceT && !allyMoving(e) && pickCover(e, 'advance')) return;
    const wait = T.coverNoSightT * (e.sk.push || 1) * (agg(e) ? AG.wait : 1);   // his rating: a recruit sits tight longer, an elite pushes on sooner
    const wantMove = e.noLosT > wait || (e.role === 'flank' && e.coverT > 1.5);
    if (wantMove && !allyMoving(e) && !pickCover(e, e.role === 'flank' ? 'flank' : 'advance') && e.noLosT > wait * 1.5) {
      e.tac = 'open'; e.cover = null;   // nowhere closer to hide: go at him
    }
    return;
  }
  // in the open with an empty or nearly empty gun: a rated soldier gets behind cover to reload, without waiting his turn
  if (e.sk.coverReload && (e.reloading || e.ammo <= ENEMY_WEAPON[e.weapon].mag * 0.25) && pickCover(e, 'any')) return;
  // just lost sight of the player and can see where he was: a rated 6+ soldier stays up and keeps firing there (enemies/ai.js) before he looks for cover
  if (e.tac === 'open' && e.sk.suppress && e.spotLos && S.time - e.seenT < (e.covering ? SK.coverFireT : SK.suppressT)) return;
  // none / open: get into cover when there is some (in turn with the others, unless he has nothing yet). Out of sight of the
  // player for a while he only takes cover that gets him closer, or he would go back to the cover he just gave up on
  if (agg(e)) { if (Math.random() < AG.cover) pickCover(e, 'advance'); }   // aggressive: mostly in the open, closing in
  else if (e.tac === 'none' || !allyMoving(e)) pickCover(e, e.role === 'flank' ? 'flank' : e.noLosT > T.noLosAdvanceT ? 'advance' : 'any');
  if (e.tac === 'none') e.tac = 'open';
}

// ---- per-frame movement for each state; all set `out` and return it
function toward(tx, tz, speed) { const l = Math.hypot(tx, tz) || 1; out.mvx = tx / l; out.mvz = tz / l; out.speed = speed; }
function chase(e) {
  // his own lane in (ENEMY_SPREAD.lane): a side and a share of it, picked once, so the squad comes in fanned out
  e.laneS ??= Math.random() * 2 - 1;
  const t = navTarget(e, e.laneS * SP.lane[agg(e) ? 1 : 0]);
  toward(t.x - e.x, t.z - e.z, ENEMY.chaseSpeed * (agg(e) ? AG.speed : 1));
  out.aim = e.los ? 0.85 : 0.35;
  if (!e.los) out.face = Math.atan2(out.mvx, out.mvz);
}
// in the open: with the player in sight and within holdRange x his range he holds his spot and shoots (kneeling, if he is one who
// kneels, when the player is beyond kneelDist; standing closer, backing off within 3.5 m); otherwise he closes in
function open(e, dt, dist, dx, dz) {
  const R = e.fightR ?? e.range;
  if (!(e.los && dist < R * (RG.hold[e.weapon] ?? T.holdRange) * (agg(e) ? AG.hold : 1))) { e.dodgeT = 0; chase(e); return; }
  out.aim = 1;
  if (dodge(e, dist, dx, dz)) return;
  if (e.kneeler === undefined) e.kneeler = Math.random() < T.kneelShare;
  const back = RG.backOff[e.weapon];
  if (dist < 3.5 || (back && !agg(e) && dist < R * back && dist > T.closeBreak)) toward(-dx, -dz, ENEMY.retreatSpeed);
  else if (e.kneeler && dist > T.kneelDist) e.kneel = 1;
}
// keeping apart (ENEMY_SPREAD): moving, his way turns away from squadmates closer than gap (never back the way he came); holding his
// spot in the open with one too close, he side-steps away. Not at his cover (the spot is the cover), on a gun, evading or searching
function spread(e) {
  const t = e.tac;
  if (t === 'cover' || t === 'mg' || t === 'evade' || t === 'search') return;
  if (t === 'move' && e.cover && Math.hypot(e.cover.x - e.x, e.cover.z - e.z) < 2) return;   // arriving: right onto it
  const a = agg(e) ? 1 : 0, gap = SP.gap[a], ey = e.y || 0;
  let sx = 0, sz = 0;
  for (const o of enemies) {
    if (o === e || !o.alive || Math.abs((o.y || 0) - ey) > 1.2) continue;
    const dx = e.x - o.x, dz = e.z - o.z, d = Math.hypot(dx, dz);
    if (d >= gap || d < 1e-3) continue;
    const w = (gap - d) / gap; sx += dx / d * w; sz += dz / d * w;
  }
  if (!sx && !sz) return;
  if (out.speed > 0) {
    const dot = sx * out.mvx + sz * out.mvz;
    if (dot < 0) { sx -= dot * out.mvx; sz -= dot * out.mvz; }   // only sideways or on: he still gets where he is going
    const p = SP.push[a], mx = out.mvx + sx * p, mz = out.mvz + sz * p, l = Math.hypot(mx, mz);
    if (l > 1e-3) { out.mvx = mx / l; out.mvz = mz / l; }
  } else if (t === 'open' && Math.hypot(sx, sz) > 1 - SP.holdShare) toward(sx, sz, SP.sideSpeed);
}
// side-step (ENEMY_DODGE): the player stood still and shot at him a moment ago (combat.js e.shotAtT): now and then he steps to one
// side, easing in and out (speed follows half a sine over the step), still facing and aiming at the player. Returns true while stepping
function dodge(e, dist, dx, dz) {
  const since = S.time - (e.shotAtT ?? -99);
  if (!(e.dodgeT > 0) && since >= 0 && since < 0.3 && e.dodgeSeen !== e.shotAtT) {
    e.dodgeSeen = e.shotAtT;
    if (!(e.dodgeCd > 0) && player.move < DG.stillMove && dist > DG.minDist && e.kneelV < 0.3 && !e.reloading
      && Math.random() < DG.chance * (1 + DG.skillMult * (e.sk.skill - 3))) {
      const l = dist || 1, px = -dz / l, pz = dx / l, first = Math.random() < 0.5 ? 1 : -1;   // (px, pz): square to the line to the player
      const fy = (e.y || 0) + 0.5, room = s => clearLine(e.x, fy, e.z, e.x + px * s * DG.clear, fy, e.z + pz * s * DG.clear) && walkable(e.x, e.z, e.x + px * s * DG.clear, e.z + pz * s * DG.clear, e.y || 0);
      const dir = room(first) ? first : room(-first) ? -first : 0;
      if (dir) { e.dodgeDir = dir; e.dodgeLen = e.dodgeT = rnd(DG.t); e.dodgeCd = rnd(DG.cd); }
    }
  }
  if (!(e.dodgeT > 0)) return false;
  const l = dist || 1, k = Math.sin(Math.PI * Math.min(1, 1 - e.dodgeT / e.dodgeLen));
  out.mvx = -dz / l * e.dodgeDir; out.mvz = dx / l * e.dodgeDir; out.speed = DG.speed * Math.max(0.05, k);
  return true;
}
function move(e, dt, dist, dx, dz) {
  const c = e.cover, tx = c.x - e.x, tz = c.z - e.z, tl = Math.hypot(tx, tz) + Math.abs((c.y || 0) - (e.y || 0)) * 2;   // (on its floor: up the stairs is further)
  e.moveT += dt;
  if (tl < 0.3) { settle(e); inCover(e, 0); return; }
  if (e.moveT > T.moveGiveUpT) { e.tac = 'open'; e.cover = null; open(e, dt, dist, dx, dz); return; }
  const s = steer(e, c.x, c.z, c.y), mx = s.x - e.x, mz = s.z - e.z;   // round anything in the way (up or down stairs to it)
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
// pinned down, a rated soldier (ENEMY_SKILL.from.blindFire) who saw the player lately may fire blind at where he saw him (ai.js,
// whether he does is decided in inCover: once each time he is pinned, blindChance), here only whether he can (ai.js,
// combat.js mode 3): behind low cover the gun held up over the top, if up there (ENEMY_TACTICS.blindH) it clears the cover that way;
// behind high cover (rated blindSide) the gun pushed out round its right-hand edge (he holds it on his right: round a left edge his head
// would show as much as the gun), if it clears the edge there (blindSideOut). Sets e.bside: that side's spot
function canBlindFire(e, c) {
  if (!e.sk.blindFire || e.reloading || e.wantReload || e.ammo <= 0 || S.time - e.seenT >= SK.blindSeenT) return false;
  const y = c.y || 0, sy = (e.seenY || 0) + 1.2;
  if (c.low) {   // the gun held up over the top, as high as it must go to clear it (up to blindRaise above blindH)
    for (const r of T.blindRaise) if (clearLine(c.x, y + T.blindH + r - T.blindClear, c.z, e.seenX, sy, e.seenZ)) { e.blindUp = r; return true; }
    return false;
  }
  const s = !e.sk.blindSide ? null : c.lean === -1 ? c : c.alt && c.alt.lean === -1 ? c.alt : null;
  if (!s) return false;
  // where he stands, worked out from where he last saw the player: from his peek spot (in the pose his head is further out than a
  // peek's) he steps in (to his left: the edge is on his right) until his head (blindHide: [m to his right, height]) cannot be seen,
  // then edges out until his upper arm (blindShow) can, never so far his head can: a little of him always shows, never his head.
  // blindSideStep m at a time, up to blindSideMax each way
  const ey = (e.seenY || 0) + 1.55;   // (the player's eye there)
  // (a point side m to his right, h up and fwd m toward the player: forward = (-lz, lx), his left (lx, lz))
  const sees = (x, z, side, h, fwd = 0, ty = ey) => clearLine(x - c.lx * side - c.lz * fwd, y + h, z - c.lz * side + c.lx * fwd, e.seenX, ty, e.seenZ), st = T.blindSideStep;
  const headSeen = (x, z) => T.blindHide.some(([sd, h, f]) => sees(x, z, sd, h, f));
  let px = s.px, pz = s.pz;
  const back = Math.hypot(s.px - c.x, s.pz - c.z) + st;   // (in as far as his cover point)
  for (let o = 0; o < back && headSeen(px, pz); o += st) { px += c.lx * st; pz += c.lz * st; }
  if (headSeen(px, pz)) return false;   // nowhere here keeps his head in
  for (let o = 0; o < T.blindSideMax && !sees(px, pz, T.blindShow[0], T.blindShow[1]); o += st) {
    const nx = px - c.lx * st, nz = pz - c.lz * st;
    if (headSeen(nx, nz) || !walkable(px, pz, nx, nz, y)) break;
    px = nx; pz = nz;
  }
  if (!sees(px, pz, T.blindSideOut, 1.2, 0, sy)) return false;   // the gun must clear the edge toward him
  e.bside = { px, pz };
  return true;
}
function inCover(e, dt) {
  const c = e.cover;
  e.coverT += dt; e.phaseT -= dt;
  const hideAt = e.sk.hideAt;   // suppression that keeps him down: from his AI rating
  if (e.phase === 'hide' && (allyMoving(e) || e.covering) && e.supp < hideAt) e.phaseT = Math.min(e.phaseT, 0.25);   // covering fire
  if (e.phase === 'expose' && (e.reloading || e.supp > hideAt + 0.2)) e.phaseT = 0;                   // duck to reload, or when rounds come too close
  if (e.phase === 'blind' && e.blindV < 0.75) e.phaseT += dt;   // its time runs once the gun is up
  if (e.phase === 'blind' && (e.reloading || e.ammo <= 0)) e.phaseT = Math.min(e.phaseT, 0);   // blind fire ends: empty (he is not looking: a glimpse of the player does not end it)
  // pinned down (suppression at or over hideAt): the response is blind fire, not aimed fire. Each time the player's rounds pin him while
  // he is ducked he decides (blindChance, again every blindPinT s he stays pinned) whether to fire back blind; if so, soon (blindReact s).
  // Otherwise he stays down until the fire lets up, then comes up to aim (the main way he fights). pinT: when he was last pinned
  if (e.supp >= hideAt) e.pinT = S.time;
  if (S.time - (e.pinRollT ?? -99) > SK.blindPinT) e.pinRolled = false;   // a new spell under fire, or still pinned blindPinT s on: he decides again
  if (e.phase === 'hide' && e.supp >= hideAt && e.sk.blindFire && !e.pinRolled) {
    e.pinRolled = true; e.pinRollT = S.time; e.pinBlind = Math.random() < SK.blindChance;
    if (e.pinBlind) e.phaseT = Math.min(e.phaseT, rnd(SK.blindReact));
  }
  // ducked with a half-empty gun: a rated soldier tops it up now rather than run dry when he is up
  if (e.phase === 'hide' && e.sk.coverReload && !e.reloading && e.ammo < ENEMY_WEAPON[e.weapon].mag * 0.5) e.wantReload = true;
  if (e.phaseT <= 0) {
    if (e.phase === 'hide') {
      const underFire = S.time - (e.pinT ?? -99) < SK.blindPinT;
      if (underFire && e.pinBlind && canBlindFire(e, c)) {   // pinned: fires back blind over the top or round the edge, soon after the gun is up (not while a Kar98 bolt still cycles)
        e.phase = 'blind'; e.phaseT = rnd(SK.blindT); e.pinBlind = false;
        e.shootT = Math.min(e.shootT, Math.max(rnd(MV.settleT), e.cyc >= 0 ? 1.25 - e.cyc : 0));
      } else if (e.supp < hideAt && !e.reloading && !e.wantReload && !c.blind) {
        e.phase = 'expose'; e.phaseT = rnd(T.exposeT) * e.sk.expose * (e.covering ? SK.coverFireExpose : 1);
        if (e.sk.peekSwap && c.alt) [c.px, c.pz, c.lean, c.lowPeek, c.alt] = [c.alt.px, c.alt.pz, c.alt.lean, c.alt.lowPeek, { px: c.px, pz: c.pz, lean: c.lean, lowPeek: c.lowPeek }];   // the other side this time
        e.peekLow = !c.low && c.lowPeek && e.sk.peekLow && Math.random() < T.peekLowChance;   // this time round the edge kneeling
      } else e.phaseT = 0.4;   // still pinned: stays down
    } else if (e.phase === 'blind' && e.burstLeft > 0 && !e.reloading) e.phaseT = 0.05;   // his burst runs out before he ducks
    else { if (e.phase === 'blind') e.pinRolled = false; e.phase = 'hide'; e.phaseT = rnd(T.hideT) * (1 + e.supp); }   // (after a blind burst, still pinned: he may decide again)
  }
  const up = e.phase === 'expose', blind = e.phase === 'blind', hide = !up && !blind;
  const peek = up && !c.low, sideBlind = blind && !c.low;   // round high cover: leaning out to shoot, or the gun pushed out blind
  e.blindFiring = blind; e.blindSide = sideBlind ? -1 : 0;   // (round the right-hand edge only: canBlindFire)
  // where he stands: at the edge for a peek (a lower rated soldier steps out further than his head needs: peekOut), at his point to
  // hide behind high cover or fire over low cover, and sat back a little while ducked behind low cover (his head comes forward)
  let tx = c.x, tz = c.z;
  if (peek) { const o = e.sk.peekOut || 0; tx = c.px + c.lx * c.lean * o; tz = c.pz + c.lz * c.lean * o; }
  else if (sideBlind && e.bside) { tx = e.bside.px; tz = e.bside.pz; }
  else if (c.low && hide) { tx = c.x + c.lz * T.duckBack; tz = c.z - c.lx * T.duckBack; }   // back = away from the player: (lz, -lx)
  tx -= e.x; tz -= e.z;
  const tl = Math.hypot(tx, tz);
  if (tl > (sideBlind ? 0.02 : 0.08)) toward(tx, tz, Math.min(ENEMY.strafeSpeed, tl * 6));   // (blind round an edge: right onto his spot, his head is close to showing)
  out.aim = up || blind ? 1 : 0.3;
  if (c.low) {
    // ducked right down to hide (DUCK); up, he shoots from the lowest height that sees over it (rated lowAim; a recruit stands up)
    if (hide) { e.kneel = 1; e.duck = 1; }
    // blind over the top: ducked down (blindDuck of the way: the top of his head, his arms and the gun show), the gun held up above his
    // head (BLIND). Over taller cover the gun goes higher (e.blindUp) and he ducks less to reach it
    else if (blind) { e.kneel = 1; e.duck = T.blindDuck * (1 - (e.blindUp || 0) / Math.max(0.01, T.blindRaise[T.blindRaise.length - 1])); }
    else { const a = e.sk.lowAim ? c.aim : 'stand'; e.kneel = a === 'kneel' ? 1 : 0; e.crouch = a === 'crouch' ? 1 : 0; }
  } else if (hide) { if (c.hideLow) e.kneel = 1; else e.ready = 1; }   // between peeks: at the ready (READY), or kneeling if standing would show him
  else if (peek && e.peekLow) e.kneel = 1;   // a low peek
  e.lean = peek ? c.lean : sideBlind ? -BLIND_SIDE.lean : 0;
}

// ---- searching (enemies/know.js): from the believed spot P, he walks to spot after spot round it, gun up, and looks round at each
function startSearch(e, P) {
  e.tac = 'search'; e.cover = null; e.sx = P.x; e.sz = P.z; e.sy = P.y; e.sN = 0; e.sFrom = e.kT; e.sSpot = null;
  e.sLookT = rnd(KN.lookT) / (e.sk.search || 1) * 0.6; e.sLookYaw = e.yaw;   // a first look round where he stands
}
function search(e, dt) {
  out.aim = 0.7;
  const m = e.sk.search || 1;
  if (e.sLookT > 0) {   // standing, looking round: a slow sweep each way of where he faces
    e.sLookT -= dt;
    out.face = e.sLookYaw + Math.sin(S.time * 1.1 * m + e.home.x) * KN.lookSweep;
    if (e.sLookT <= 0) { e.sSpot = nextSearchSpot(e); e.sMoveT = 0; if (!e.sSpot) e.sLookT = rnd(KN.lookT) / m; }
    return;
  }
  const c = e.sSpot;
  if (!c) { e.sLookT = rnd(KN.lookT) / m; return; }
  e.sMoveT += dt;
  if (Math.hypot(c.x - e.x, c.z - e.z) < 0.7 || e.sMoveT > KN.moveGiveUpT) {   // there (or he cannot get there): look round, facing out from the centre
    e.sLookT = rnd(KN.lookT) / m; e.sLookYaw = Math.atan2(c.x - e.sx, c.z - e.sz); e.sSpot = null;
    return;
  }
  const s = steer(e, c.x, c.z, c.y);
  toward(s.x - e.x, s.z - e.z, KN.searchSpeed * m);
  out.face = Math.atan2(out.mvx, out.mvz);
}

// alerted soldier e: returns { mvx, mvz, speed, face, aim } for this frame (dx, dz, dist: to the player)
export function tactics(e, dt, dist, dx, dz) {
  out.mvx = out.mvz = out.speed = 0; out.face = Math.atan2(dx, dz); out.aim = e.los ? 1 : 0.5;
  e.kneel = 0; e.lean = 0; e.blindFiring = false; e.blindSide = 0;   // inCover sets them while he fires blind
  e.allyMove = allyMoving(e);   // a squadmate near him is running to new cover (covering fire: ai.js suppressing)
  e.supp = Math.max(0, e.supp - SUP.decay * dt);
  e.noLosT = e.los ? 0 : e.noLosT + dt;
  if (e.mgMt && e.tac !== 'mg') dropMG(e);   // something else came first (a grenade, a charge): off the gun
  if (e.tac === 'evade' && evade(e, dt)) return out;
  if ((e.thinkT -= dt) <= 0) { e.thinkT = T.thinkT * (0.75 + Math.random() * 0.5); think(e, dist); }
  if (e.dodgeT > 0) e.dodgeT = e.tac === 'open' ? e.dodgeT - dt : 0;   // a side-step happens only in the open (dodge)
  if (e.dodgeCd > 0) e.dodgeCd -= dt;
  if (e.rushT > 0) { e.rushT -= dt; if (dist > T.closeBreak) { const P = target(e), s = steer(e, P.x, P.z, P.y); toward(s.x - e.x, s.z - e.z, ENEMY.chaseSpeed * (agg(e) ? AG.speed : 1)); out.aim = 0.85; spread(e); return out; } }
  if (e.tac === 'mg') mgTac(e, dt, out, toward);
  else if (e.tac === 'move') move(e, dt, dist, dx, dz);
  else if (e.tac === 'cover') inCover(e, dt);
  else if (e.tac === 'chase') chase(e);
  else if (e.tac === 'search') search(e, dt);
  else open(e, dt, dist, dx, dz);
  spread(e);
  return out;
}
