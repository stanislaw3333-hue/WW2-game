// Enemy AI, per frame: noticing the player (sight, and hearing through enemies/hearing.js), the alerted soldier's
// tactics (enemies/tactics.js: cover, flanking, suppression, grenades), patrols and watch for the others, then
// movement, aiming, kneeling, leaning and the hit flinch. Deaths are enemies/death.js.
import { clamp, lerp, sstep, springCapped, springTo } from '../core/util.js';
import { S, player, enemies, doors } from '../core/state.js';
import { ENEMY, ENEMY_SKILL as SK, ENEMY_FIRE as EF, ENEMY_TACTICS as TAC, HEARING, DOOR, ENEMY_WARY as WARY } from '../core/config.js';
import { openDoor } from '../world/doors.js';
import { SFX } from '../audio/audio.js';
import { resolve, groundAt, touches } from '../player/collide.js';
import { poseEnemy, tickHits } from './soldiers.js';
import { alertEnemy, huntPlayer, enemyShoot, tickBurst, foundBody, heedCall } from './combat.js';
import { routeStep, seekStep } from './route.js';
import { tickWeapon } from './weaponAnim.js';
import { tickGrenadier, updateGrenadeSquad } from './grenadier.js';
import { updateChatter } from './chatter.js';
import { hasLOS, noticeStep, clearLine, exposure, eyeInWall, spotBody } from './sight.js';
import { stepNoise } from './hearing.js';
import { tactics, checkGrenades, updateSquad } from './tactics.js';
import { tickDeath, poseDead } from './death.js';
import { tickGait, resetGait } from './gait.js';
import { camera, FOG } from '../render/renderer.js';
import { CULL } from '../core/config.js';
import { HIDDEN } from '../world/cull.js';
import { pathFrame, steer } from './path.js';
import { EASE, SIT } from './poses.js';
import { tickMelee } from './melee.js';
import { LEVEL } from '../levels/index.js';
import { target, sighted, believe, shareSightings } from './know.js';
import { postOf, postStep } from './mgman.js';
import { tickCrew, seatStep } from './flakcrew.js';
import { tickHelmets } from './helmet.js';

let stepT = 0;
// an unalerted patroller turning toward heading `face`: if the short way round would sweep his view cone across LEVEL.sneakPoint,
// he turns the long way instead (a target 1 rad round the other side, re-checked every frame until the short way is clear).
// If the long way would sweep it too (the point lies near where he is heading) he just turns the short way: turning back and forth
// between the two used to leave him stuck facing away from his route, walking backwards.
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), rnd = ([a, b]) => a + Math.random() * (b - a), MV = ENEMY.move;
const sweeps = (s, a, b, hc) => [s, s - 2 * Math.PI, s + 2 * Math.PI].some(v => v >= Math.min(a, b) - hc && v <= Math.max(a, b) + hc);
function turnAway(e, face) {
  const sp = LEVEL.sneakPoint, d = wrap(face - e.yaw), hc = e.sk.halfCone;
  if (!sp || Math.abs(d) < 0.05) return face;
  const s = wrap(Math.atan2(sp.x - e.x, sp.z - e.z) - e.yaw);   // bearing of the point off his current heading
  if (!sweeps(s, 0, d, hc) || sweeps(s, 0, d - 2 * Math.PI * Math.sign(d), hc)) return face;
  return e.yaw - Math.sign(d);
}

// keeps firing at where he last saw the player (the rounds cannot hit), while up and shooting and able to see that spot: a rated 6+
// soldier (ENEMY_SKILL.from.suppress) who lost sight of him within suppressT s (coverFireT while he covers a flanker), and a rated 4+
// one (from.moveCover) while a squadmate near him runs to new cover, within moveCoverT s of his last sight of him
function suppressing(e) {
  const since = S.time - e.seenT, moving = e.sk.moveCover && e.allyMove;
  const T = Math.max(moving ? SK.moveCoverT : 0, e.sk.suppress ? (e.covering ? SK.coverFireT : SK.suppressT) : 0);
  return e.spotLos && e.tac !== 'evade' && since > 0.4 && since < T && (e.tac === 'open' || (e.tac === 'cover' && e.phase === 'expose'))
    && Math.hypot(e.seenX - e.x, e.seenZ - e.z) < SK.suppressRange;
}

// level of detail: a soldier past the fog's end (from the camera) is all fog colour, so his skinned body is not drawn (layer HIDDEN,
// world/cull.js; his gun is culled there) and he is not posed or stepped (the costly part: arm and leg IK, skeleton). His AI runs
// as usual. Coming back into the fog his feet are planted afresh (resetGait). Returns true while he is far.
const LOD_FAR = FOG[1] + CULL.margin + 2;
function lodFar(e) {
  const far = Math.hypot(camera.position.x - e.x, camera.position.z - e.z) > LOD_FAR;
  if (far !== !!e.lodFar) {
    e.lodFar = far;
    if (!e.skinned) { e.skinned = []; e.g.traverse(o => { if (o.isSkinnedMesh) e.skinned.push(o); }); }
    for (const m of e.skinned) m.layers.mask = far ? 1 << HIDDEN : 1;
    if (!far && e.alive) resetGait(e);
  }
  return far;
}

// his feet onto the floor under him (player/collide.js groundAt, as the player's): up and down stairs and ramps as he walks, falling
// when he walks off a floor's edge or is pushed into a stairwell (ENEMY.fall m/s^2)
function settle(e, dt) {
  const y = e.y || 0, g = groundAt(e.x, e.z, y);
  if (g >= y - ENEMY.ledge) { e.y = g; e.vy = 0; return; }   // walking down a flight: he stays on it
  e.vy = (e.vy || 0) - ENEMY.fall * dt; e.y = Math.max(g, y + e.vy * dt);
  if (e.y === g) e.vy = 0;
}
// moved to (nx, nz) (and pushed out of what he walks into), but never off a ledge (ENEMY.ledge: the side of a stair flight, a
// stairwell, a floor's edge; squadmates crowding him there too): only the part of the step along the edge, or none.
// Already over a drop (falling), he goes where he is sent
function stepTo(e, nx, nz) {
  const y = e.y || 0, ox = e.x, oz = e.z, ok = (x, z) => groundAt(x, z, y) >= y - ENEMY.ledge;
  if (!ok(ox, oz)) { e.x = nx; e.z = nz; resolve(e, e); return; }
  for (const [x, z] of [[nx, nz], [nx, oz], [ox, nz]]) { e.x = x; e.z = z; resolve(e, e); if (ok(e.x, e.z)) return; }
  e.x = ox; e.z = oz;
}
// a shut door (not locked) he walks up to on his floor, within ENEMY.doorReach m ahead of him: he opens it as the player does (it
// swings away from him); the walk grid already counts it as open (enemies/path.js)
function openDoors(e, mvx, mvz) {
  for (const d of doors) {
    if (d.open || d.locked) continue;
    const ox = d.mx - e.x, oz = d.mz - e.z;
    if (Math.hypot(ox, oz) > ENEMY.doorReach || ox * mvx + oz * mvz <= 0 || !touches(d.seg, e.y || 0)) continue;
    SFX.doorOpen(DOOR.gain, { x: d.mx, y: (e.y || 0) + 1.2, z: d.mz });   // quieter the further it is from the player (SOUND_FALL)
    openDoor(d);
  }
}
// the soldier's group to where he is now, before he is posed (his legs are solved onto feet planted in the world)
function place(e) { e.g.position.set(e.x, e.y || 0, e.z); e.g.rotation.y = e.yaw; e.g.updateWorldMatrix(false, false); }

export function updateEnemies(dt) {
  const live = S.state === 'play';
  updateChatter();
  pathFrame(dt);
  if (live) { if ((stepT -= dt) <= 0) { stepT = 0.25; stepNoise(); } updateSquad(dt); shareSightings(dt); }
  updateGrenadeSquad(dt, live);
  tickHelmets(dt);   // helmets knocked off by a glancing round (enemies/helmet.js)
  tickCrew(dt);   // the firing flak guns' crews: which guns are manned (enemies/flakcrew.js)
  for (const e of enemies) {
    if (e.frozen) { place(e); if (e.death) poseDead(e, 0); else poseEnemy(e); continue; }   // pose editor and line-up (debug/posetune.js)
    // dist: to the player in 3D (on another floor he is further than he looks from above); hd: across the ground
    const dx = player.x - e.x, dz = player.z - e.z, hd = Math.hypot(dx, dz) || 0.01, dist = Math.hypot(hd, player.y - (e.y || 0)) || 0.01;
    const far = lodFar(e);
    if (!e.alive) { tickDeath(e, dt, dist); continue; }
    tickWeapon(e, dt, dist);
    tickGrenadier(e, dt);
    if (e.burstLeft > 0) {   // an MP40 burst keeps firing even if he loses sight for a moment, but not once he has turned away
      if (e.burstMode === 1 && Math.abs(wrap(Math.atan2(dx, dz) - e.yaw)) > MV.fireCone * 1.5) e.burstLeft = 0;
      else tickBurst(e, dt, dist);
    }
    // his eye: height from his floor, standing, half-crouched or kneeling (ENEMY_TACTICS.eyes), and leaned out round cover it goes
    // leanEye m to that side (+ = his left): sight and shots start there (enemies/sight.js)
    // (blind firing round cover his head is turned away and kept in: his eye stays at his middle)
    const EY = TAC.eyes, le = TAC.leanEye * e.leanV * (1 - (e.blindSide ? e.blindV : 0));
    e.eye = (e.y || 0) + EY.stand - (EY.stand - EY.kneel) * e.kneelV - (EY.stand - EY.crouch) * e.crouchV * (1 - e.kneelV) - (EY.kneel - EY.duck) * Math.min(e.duckV, e.kneelV) - SIT.drop * (e.sitV || 0);   // (seated on a flak gun: lower)
    const leanEye = () => { e.eyeX = e.x + Math.cos(e.yaw) * le; e.eyeZ = e.z - Math.sin(e.yaw) * le; };
    leanEye();
    if (e.eyeIn) { e.eyeX = e.x; e.eyeZ = e.z; }   // leaning would put his eye through the wall beside him: kept in (sight.js eyeInWall)
    if (e.call) heedCall(e);   // a comrade's call-out reaching him (combat.js, ENEMY_CALL)
    e.losT -= dt;
    if (e.losT <= 0) {
      e.losT = 0.18 + Math.random() * 0.12;
      leanEye(); e.eyeIn = Math.abs(le) > 0.02 && eyeInWall(e);
      if (e.eyeIn) { e.eyeX = e.x; e.eyeZ = e.z; }
      const had = e.los;
      e.los = live && dist < ENEMY.sightRange && hasLOS(e);
      if (live && !e.alert) {
        // he notices the player only inside his view cone and range (both from his AI rating, e.sk), with more than ENEMY_FIRE.minVisible of the body in clear sight
        const facing = (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / hd;
        // not at once: a meter by how much of him shows, how lit he is and how far (sight.js noticeStep, ENEMY_NOTICE)
        if (noticeStep(e, facing, dist, e.sk.notice * (e.awareT > 0 ? HEARING.awareFarMult : e.wary ? WARY.notice : 1))) alertEnemy(e);   // (on edge: further)
        // not on edge yet: a dead comrade in sight puts him on edge, searching round the body (ENEMY_BODY; stay put: not him)
        if (!e.alert && !e.wary && !(e.awareT > 0) && !(e.def && e.def.stay)) { const b = spotBody(e); if (b) foundBody(e, b); }
      }
      if (e.los && !had) e.shootT = Math.max(e.shootT, rnd(e.sk.react));
      if (e.los) { e.seenX = player.x; e.seenZ = player.z; e.seenY = player.y; e.seenT = S.time; }
      if (e.alert) { if (e.los) sighted(e); else believe(e); }   // what he knows of where the player is (enemies/know.js)
      e.expo = e.los && e.alert ? exposure(e) : 1;   // how much of the player shows (cover, leaning): combat.js hits less often and less badly
      // can he see the spot where he last saw the player? (suppressing fire)
      e.spotLos = (e.sk.suppress || e.sk.moveCover) && !e.los && clearLine(e.eyeX, e.eye, e.eyeZ, e.seenX, (e.seenY || 0) + 1.2, e.seenZ);
      if (live) checkGrenades(e);
    }
    // his aim settles the longer he keeps the player in sight (combat.js hitChance); out of sight over warmForget s, it starts over
    if (e.los) { e.sightT += dt; e.unseenT = 0; } else if ((e.unseenT += dt) > EF.warmForget) e.sightT = 0;
    let mvx = 0, mvz = 0, speed = 0, face = e.yaw, aim = 0;
    e.kneel = 0; e.lean = 0; e.ready = 0; e.crouch = 0; e.duck = 0;
    let fire = 0;   // this frame he shoots: 1 at the player, 2 at where he last saw him (suppressing fire), 3 blind over cover at that spot
    if (e.wantAlert && live) { e.wantAlert = false; huntPlayer(e); }   // the level logic's alerted (enemies/route.js)
    // on a level-logic route (enemies/route.js): alerted, he leaves it to fight once he sees the player (at once if he was not sent in
    // alerted: a patroller who noticed him); with stick he keeps to it, firing when the player is in front of him
    if (e.route && e.alert && !e.route.stick && (e.los || !e.route.hunt)) e.route = null;
    // fixed to a machine gun (a layout soldier's mount, enemies/mgman.js): on it, or off it with his own gun, never off his spot
    // on a firing flak gun's seat (enemies/flakcrew.js): sat still until alerted, then the hop down
    const post = live && !e.seated ? postOf(e) : null;
    if (live && e.seated) ({ mvx, mvz, speed, face, aim, fire } = seatStep(e, dt));
    else if (post) ({ mvx, mvz, speed, face, aim, fire } = postStep(e, post, dt));
    else if (e.route && live && (e.alert || e.route.stick || !(e.awareT > 0))) {
      ({ mvx, mvz, speed, face } = routeStep(e, dt));
      if (e.wary && !e.alert && e.route && e.route.pace !== 'run') speed *= WARY.walk;   // on edge: a careful walk
      if (e.alert && e.los) { aim = 1; fire = 1; }
    } else if (e.alert && live) {
      // he fights the player where he believes him to be (enemies/know.js): the player himself while in sight
      const P = target(e), tx = P.x - e.x, tz = P.z - e.z, td = Math.hypot(Math.hypot(tx, tz), P.y - (e.y || 0)) || 0.01;
      ({ mvx, mvz, speed, face, aim } = tactics(e, dt, td, tx, tz));
      // pinned: blind fire over or round the cover at where he last saw the player (tactics.js); he is not looking, so even with the
      // player in sight it stays blind fire. Otherwise aimed fire whenever he sees the player: his main way of fighting
      if (e.blindFiring) { face = Math.atan2(e.seenX - e.x, e.seenZ - e.z); aim = 1; fire = 3; }
      else if (e.los && e.tac !== 'evade') fire = 1;
      else if (suppressing(e)) {
        // lost sight of him a moment ago: keeps firing at that spot to pin him down (the rounds cannot hit)
        face = Math.atan2(e.seenX - e.x, e.seenZ - e.z); aim = 1; fire = 2;
      }
    } else if (e.awareT > 0 && live) {
      // on watch: stops where he is and looks toward the noise, gun at the ready
      e.awareT -= dt;
      face = Math.atan2(e.heardX - e.x, e.heardZ - e.z); aim = 0.5;
    } else if (e.seek && live) {
      ({ mvx, mvz, speed, face, aim } = seekStep(e, dt));   // looking for the player round where his route ended (enemies/route.js)
    } else if (e.patrol) {
      if (e.waitT > 0) e.waitT -= dt;
      else {
        // a point may carry the height of its floor (p[2]; else his own floor)
        const p = e.patrol[e.pi], tx = p[0] - e.x, tz = p[1] - e.z, tl = Math.hypot(tx, tz);
        if (tl < 0.4 && Math.abs((p[2] ?? e.y ?? 0) - (e.y || 0)) < 0.8) { e.pi = (e.pi + 1) % e.patrol.length; e.waitT = 1.5 + Math.random() * 2; }
        else {
          const s = steer(e, p[0], p[1], p[2]), sx = s.x - e.x, sz = s.z - e.z, sl = Math.hypot(sx, sz) || 1;   // round anything placed on his route
          mvx = sx / sl; mvz = sz / sl; face = turnAway(e, Math.atan2(sx, sz));
          // he turns on the spot before he walks off: only once he faces his route (within move.fwdCone) is he at full walking pace
          const off = Math.abs(wrap(Math.atan2(sx, sz) - e.yaw));
          speed = ENEMY.patrolSpeed * (e.wary ? WARY.walk : 1) * (1 - sstep(MV.fwdCone * 0.5, MV.fwdCone * 1.6, off));
        }
      }
    } else face = (e.holdYaw ?? e.home.yaw) + Math.sin(S.time * (e.wary ? WARY.sweepRate : 0.4) + e.home.x) * (e.wary ? WARY.sweep : 0.5);   // on guard (holdYaw: where a route ended); on edge he looks round more
    if (e.wary && !e.alert && live && !post && !e.seated) aim = Math.max(aim, WARY.aim);   // on edge: gun at the ready
    // throwing: he stands where he is and faces where he throws (the player, or where he believes him to be)
    if (e.gT >= 0) { const P = target(e); mvx = mvz = speed = 0; face = Math.atan2(P.x - e.x, P.z - e.z); e.kneel = 0; e.lean = 0; e.ready = 0; e.crouch = 0; e.duck = 0; }
    // the player within reach in front of him: a blow with his gun (enemies/melee.js); he stands, faces him and holds his fire while he swings
    if (e.alert && live && tickMelee(e, dt, dist, dx, dz)) { mvx = mvz = speed = 0; face = Math.atan2(dx, dz); e.kneel = 0; e.lean = 0; e.ready = 0; e.crouch = 0; e.duck = 0; fire = 0; }
    // stuck against something while running: veer off to one side for a moment
    if (speed > 0 && e.sideT > 0) { e.sideT -= dt; const s = e.sideDir, ax = mvx * 0.25 - mvz * s, az = mvz * 0.25 + mvx * s, al = Math.hypot(ax, az) || 1; mvx = ax / al; mvz = az / al; }
    // he runs only forward (ENEMY.move): needing more speed than a side-step or backing off allows (running to cover, after the
    // player), he turns and runs that way with his gun lowered, and comes back round onto the player once he is there
    const dodging = e.dodgeT > 0;   // a quick side-step (tactics.js dodge): he keeps facing the player, at the step's own speed
    if (speed > MV.sideMax && !dodging) {
      e.runTurn = Math.abs(wrap(Math.atan2(mvx, mvz) - face)) > MV.fwdCone + (e.runTurn ? -0.15 : 0.15);
      if (e.runTurn) { face = Math.atan2(mvx, mvz); aim = Math.min(aim, MV.runAim); }
    } else e.runTurn = false;
    // he stands up before he moves; a leg hit slows him for a moment
    if (e.limpT > 0) { e.limpT -= dt; speed *= 0.45; }
    if (e.gait && Math.abs(e.gait.climb || 0) > 0.25) speed = Math.min(speed, ENEMY.stairSpeed);   // on a flight of stairs: no faster than this
    speed *= clamp(1 - e.kneelV * 1.5, 0, 1);
    // sideways he side-steps and backwards he backs off, both at a walk (and slowed while he turns into a run)
    if (speed > 0 && !dodging) {
      const rel = Math.abs(wrap(Math.atan2(mvx, mvz) - e.yaw));
      if (rel > MV.fwdCone) speed = Math.min(speed, rel < MV.sideAt ? lerp(Math.max(speed, MV.sideMax), MV.sideMax, sstep(MV.fwdCone, MV.sideAt, rel))
        : rel < Math.PI / 2 ? MV.sideMax : lerp(MV.sideMax, MV.backMax, (rel - Math.PI / 2) / (Math.PI / 2)));
    }
    // knocked back by a hit he survived (ENEMY.stagger): slid away from the shot, quick at first; his planted feet then step after him
    if (post || e.seated) e.stagT = 0;   // (a gunner stays where he stands; a crew man on his seat)
    if (e.stagT > 0) {
      const T = ENEMY.stagger.t, step = Math.min(dt, e.stagT), v = 2 * e.stagD / T * (e.stagT / T);
      e.stagT -= dt; stepTo(e, e.x + e.stagX * v * step, e.z + e.stagZ * v * step);
    }
    let moved = 0;
    if (speed > 0) {
      const ox = e.x, oz = e.z;
      stepTo(e, e.x + mvx * speed * dt, e.z + mvz * speed * dt);
      moved = Math.hypot(e.x - ox, e.z - oz) / Math.max(dt, 1e-4);
      if (speed > 2 && moved < speed * 0.35) { e.stuckT += dt; if (e.stuckT > 0.3 && e.sideT <= 0) { e.sideT = 0.9 + Math.random() * 0.8; e.sideDir = Math.random() < 0.5 ? -1 : 1; e.stuckT = 0; } }
      else e.stuckT = 0;
    }
    if (e.seated) { /* on his seat or hopping off it: seatStep sets his height */ } else if (post || (e.def && e.def.mount && postOf(e))) e.y = e.home.y; else settle(e, dt);   // (paused too: never dropped off his vehicle)   // onto the floor where he now stands (stairs, a floor's edge); a gunner on his own
    if (speed > 0 && doors.length) openDoors(e, mvx, mvz);
    e.mv = lerp(e.mv, clamp(moved / 3, 0, 1), 1 - Math.exp(-dt * 10));
    // his turn and aim follow what he wants on springs (EASE in poses.js): they start gently and a change of mind never jerks him
    // (the turn speeds up and slows down at no more than EASE.yawAcc rad/s²: losing sight of the player or a new plan swings where
    // he wants to face at once, and the plain spring jumped to 5 rad/s in one frame)
    springCapped(e, 'yaw', 'yawVel', e.yaw + wrap(face - e.yaw), EASE.yaw, dt, EASE.yawAcc, EASE.yawMax); e.yaw = wrap(e.yaw);
    springTo(e, 'aim', 'aimVel', aim, EASE.aim, dt);
    // he fires only with his gun up and on his target (not while turned away running), a moment after he has come round onto it
    if (fire) {
      e.shootT -= dt;
      const bearing = fire === 1 ? Math.atan2(dx, dz) : Math.atan2(e.seenX - e.x, e.seenZ - e.z);
      if (e.aim < 0.55 || Math.abs(wrap(bearing - e.yaw)) > MV.fireCone || (fire === 3 && e.blindV < 0.75)) e.shootT = Math.max(e.shootT, rnd(MV.settleT));   // blind: once the gun is up
      else if (e.shootT <= 0) enemyShoot(e, dist, speed > 2, fire);
    }
    springTo(e, 'kneelV', 'kneelVel', e.kneel, EASE.kneel, dt);
    springTo(e, 'leanV', 'leanVel', e.lean, Math.abs(e.lean) > Math.abs(e.leanV) ? EASE.leanOut : EASE.leanBack, dt, -1, 1);   // out quickly, back a little slower
    springTo(e, 'readyV', 'readyVel', e.ready, EASE.ready, dt);
    springTo(e, 'crouchV', 'crouchVel', e.crouch, EASE.crouch, dt);   // half-crouched over low cover (CROUCH)
    springTo(e, 'duckV', 'duckVel', e.duck, EASE.duck, dt);           // ducked right down behind it (DUCK)
    springTo(e, 'mgV', 'mgVel', e.mgOn && !e.kneel ? 1 : 0, EASE.crouch, dt);   // hunched over a machine gun he stands at (MG_HUNCH)
    springTo(e, 'blindV', 'blindVel', e.blindFiring && e.alert && live ? 1 : 0, EASE.blind, dt);
    tickHits(e, dt);   // hit reactions ease in and die away (soldiers.js)
    if (far) place(e);   // past the fog: not drawn, so not posed (lodFar)
    else {
      tickGait(e, dt);   // the feet step to keep up with where he is now (enemies/gait.js)
      place(e);
      poseEnemy(e);
    }
    if (e.flash > 0) e.flash -= dt;
    e.flashM.visible = e.flash > 0;
  }
}
