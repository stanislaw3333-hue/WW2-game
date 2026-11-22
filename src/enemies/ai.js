// Enemy AI, per frame: noticing the player (sight, and hearing through enemies/hearing.js), the alerted soldier's
// tactics (enemies/tactics.js: cover, flanking, suppression, grenades), patrols and watch for the others, then
// movement, aiming, kneeling, leaning and the hit flinch. Deaths are enemies/death.js.
import { clamp, lerp, sstep, angLerp } from '../core/util.js';
import { S, player, enemies } from '../core/state.js';
import { ENEMY, ENEMY_SKILL as SK, HEARING } from '../core/config.js';
import { resolve } from '../player/collide.js';
import { poseEnemy } from './soldiers.js';
import { alertEnemy, enemyShoot, tickBurst } from './combat.js';
import { tickWeapon } from './weaponAnim.js';
import { tickGrenadier, updateGrenadeSquad } from './grenadier.js';
import { updateChatter } from './chatter.js';
import { hasLOS, seesBody, clearLine } from './sight.js';
import { stepNoise } from './hearing.js';
import { tactics, checkGrenades, updateSquad } from './tactics.js';
import { tickDeath, poseDead } from './death.js';
import { tickGait } from './gait.js';
import { pathFrame, steer } from './path.js';
import { FLINCH, LEAN } from './poses.js';
import { tickMelee } from './melee.js';
import { LEVEL } from '../levels/index.js';

let stepT = 0;
// an unalerted patroller turning toward heading `face`: if the short way round would sweep his view cone across LEVEL.sneakPoint,
// he turns the long way instead (a target 1 rad round the other side, re-checked every frame until the short way is clear)
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), rnd = ([a, b]) => a + Math.random() * (b - a), MV = ENEMY.move;
function turnAway(e, face) {
  const sp = LEVEL.sneakPoint, d = wrap(face - e.yaw);
  if (!sp || Math.abs(d) < 0.05) return face;
  const s = wrap(Math.atan2(sp.x - e.x, sp.z - e.z) - e.yaw);   // bearing of the point off his current heading
  if (s < Math.min(0, d) - e.sk.halfCone || s > Math.max(0, d) + e.sk.halfCone) return face;
  return e.yaw - Math.sign(d);
}

// a rated 6+ soldier (ENEMY_SKILL.from.suppress) who lost sight of the player within suppressT s (coverFireT while he covers a
// flanker) and can see where he was, while up and shooting
function suppressing(e) {
  const since = S.time - e.seenT;
  return e.spotLos && e.tac !== 'evade' && since > 0.4 && since < (e.covering ? SK.coverFireT : SK.suppressT) && (e.tac === 'open' || (e.tac === 'cover' && e.phase === 'expose'))
    && Math.hypot(e.seenX - e.x, e.seenZ - e.z) < SK.suppressRange;
}

// the soldier's group to where he is now, before he is posed (his legs are solved onto feet planted in the world)
function place(e) { e.g.position.set(e.x, 0, e.z); e.g.rotation.y = e.yaw; e.g.updateWorldMatrix(false, false); }

export function updateEnemies(dt) {
  const live = S.state === 'play';
  updateChatter();
  pathFrame(dt);
  if (live) { if ((stepT -= dt) <= 0) { stepT = 0.25; stepNoise(); } updateSquad(dt); }
  updateGrenadeSquad(dt, live);
  for (const e of enemies) {
    if (e.frozen) { place(e); if (e.death) poseDead(e, 0); else poseEnemy(e); continue; }   // pose editor and line-up (debug/posetune.js)
    const dx = player.x - e.x, dz = player.z - e.z, dist = Math.hypot(dx, dz) || 0.01;
    if (!e.alive) { tickDeath(e, dt, dist); continue; }
    tickWeapon(e, dt, dist);
    tickGrenadier(e, dt, dist);
    if (e.burstLeft > 0) {   // an MP40 burst keeps firing even if he loses sight for a moment, but not once he has turned away
      if (!e.burstBlind && Math.abs(wrap(Math.atan2(dx, dz) - e.yaw)) > MV.fireCone * 1.5) e.burstLeft = 0;
      else tickBurst(e, dt, dist);
    }
    e.eye = 1.6 - 0.52 * e.kneelV;
    e.losT -= dt;
    if (e.losT <= 0) {
      e.losT = 0.18 + Math.random() * 0.12;
      const had = e.los;
      e.los = live && dist < ENEMY.sightRange && hasLOS(e);
      if (live && !e.alert) {
        // he notices the player only inside his view cone and range (both from his AI rating, e.sk), with more than ENEMY_FIRE.minVisible of the body in clear sight (seesBody)
        const facing = (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / dist;
        if (dist < e.sk.notice * (e.awareT > 0 ? HEARING.awareFarMult : 1) && seesBody(e, facing)) alertEnemy(e);
      }
      if (e.los && !had) e.shootT = Math.max(e.shootT, rnd(e.sk.react));
      if (e.los) { e.seenX = player.x; e.seenZ = player.z; e.seenT = S.time; }
      // can he see the spot where he last saw the player? (suppressing fire)
      e.spotLos = e.sk.suppress && !e.los && clearLine(e.x, e.eye, e.z, e.seenX, 1.2, e.seenZ);
      if (live) checkGrenades(e);
    }
    let mvx = 0, mvz = 0, speed = 0, face = e.yaw, aim = 0;
    e.kneel = 0; e.lean = 0; e.ready = 0;
    let fire = 0;   // this frame he shoots: 1 at the player, 2 at where he last saw him (suppressing fire)
    if (e.alert && live) {
      ({ mvx, mvz, speed, face, aim } = tactics(e, dt, dist, dx, dz));
      if (e.los && e.tac !== 'evade') fire = 1;
      else if (suppressing(e)) {
        // lost sight of him a moment ago: keeps firing at that spot to pin him down (the rounds cannot hit)
        face = Math.atan2(e.seenX - e.x, e.seenZ - e.z); aim = 1; fire = 2;
      }
    } else if (e.awareT > 0 && live) {
      // on watch: stops where he is and looks toward the noise, gun at the ready
      e.awareT -= dt;
      face = Math.atan2(e.heardX - e.x, e.heardZ - e.z); aim = 0.5;
    } else if (e.patrol) {
      if (e.waitT > 0) e.waitT -= dt;
      else {
        const p = e.patrol[e.pi], tx = p[0] - e.x, tz = p[1] - e.z, tl = Math.hypot(tx, tz);
        if (tl < 0.4) { e.pi = (e.pi + 1) % e.patrol.length; e.waitT = 1.5 + Math.random() * 2; }
        else {
          const s = steer(e, p[0], p[1]), sx = s.x - e.x, sz = s.z - e.z, sl = Math.hypot(sx, sz) || 1;   // round anything placed on his route
          mvx = sx / sl; mvz = sz / sl; speed = ENEMY.patrolSpeed; face = turnAway(e, Math.atan2(sx, sz));
        }
      }
    } else face = e.home.yaw + Math.sin(S.time * 0.4 + e.home.x) * 0.5;
    // throwing: he stands where he is and faces the player
    if (e.gT >= 0) { mvx = mvz = speed = 0; face = Math.atan2(dx, dz); e.kneel = 0; e.lean = 0; e.ready = 0; }
    // the player within reach in front of him: a blow with his gun (enemies/melee.js); he stands, faces him and holds his fire while he swings
    if (e.alert && live && tickMelee(e, dt, dist, dx, dz)) { mvx = mvz = speed = 0; face = Math.atan2(dx, dz); e.kneel = 0; e.lean = 0; e.ready = 0; fire = 0; }
    // stuck against something while running: veer off to one side for a moment
    if (speed > 0 && e.sideT > 0) { e.sideT -= dt; const s = e.sideDir, ax = mvx * 0.25 - mvz * s, az = mvz * 0.25 + mvx * s, al = Math.hypot(ax, az) || 1; mvx = ax / al; mvz = az / al; }
    // he runs only forward (ENEMY.move): needing more speed than a side-step or backing off allows (running to cover, after the
    // player), he turns and runs that way with his gun lowered, and comes back round onto the player once he is there
    if (speed > MV.sideMax) {
      e.runTurn = Math.abs(wrap(Math.atan2(mvx, mvz) - face)) > MV.fwdCone + (e.runTurn ? -0.15 : 0.15);
      if (e.runTurn) { face = Math.atan2(mvx, mvz); aim = Math.min(aim, MV.runAim); }
    } else e.runTurn = false;
    // he stands up before he moves; a leg hit slows him for a moment
    if (e.limpT > 0) { e.limpT -= dt; speed *= 0.45; }
    speed *= clamp(1 - e.kneelV * 1.5, 0, 1);
    // sideways he side-steps and backwards he backs off, both at a walk (and slowed while he turns into a run)
    if (speed > 0) {
      const rel = Math.abs(wrap(Math.atan2(mvx, mvz) - e.yaw));
      if (rel > MV.fwdCone) speed = Math.min(speed, rel < MV.sideAt ? lerp(Math.max(speed, MV.sideMax), MV.sideMax, sstep(MV.fwdCone, MV.sideAt, rel))
        : rel < Math.PI / 2 ? MV.sideMax : lerp(MV.sideMax, MV.backMax, (rel - Math.PI / 2) / (Math.PI / 2)));
    }
    let moved = 0;
    if (speed > 0) {
      const ox = e.x, oz = e.z;
      e.x += mvx * speed * dt; e.z += mvz * speed * dt; resolve(e, e);
      moved = Math.hypot(e.x - ox, e.z - oz) / Math.max(dt, 1e-4);
      if (speed > 2 && moved < speed * 0.35) { e.stuckT += dt; if (e.stuckT > 0.3 && e.sideT <= 0) { e.sideT = 0.9 + Math.random() * 0.8; e.sideDir = Math.random() < 0.5 ? -1 : 1; e.stuckT = 0; } }
      else e.stuckT = 0;
    }
    e.mv = lerp(e.mv, clamp(moved / 3, 0, 1), 1 - Math.exp(-dt * 10));
    e.yaw = angLerp(e.yaw, face, 1 - Math.exp(-dt * 7));
    e.aim = lerp(e.aim, aim, 1 - Math.exp(-dt * 8));
    // he fires only with his gun up and on his target (not while turned away running), a moment after he has come round onto it
    if (fire) {
      e.shootT -= dt;
      const bearing = fire === 1 ? Math.atan2(dx, dz) : Math.atan2(e.seenX - e.x, e.seenZ - e.z);
      if (e.aim < 0.55 || Math.abs(wrap(bearing - e.yaw)) > MV.fireCone) e.shootT = Math.max(e.shootT, rnd(MV.settleT));
      else if (e.shootT <= 0) enemyShoot(e, dist, speed > 2, fire === 2);
    }
    e.kneelV = lerp(e.kneelV, e.kneel, 1 - Math.exp(-dt * 7));
    e.leanV = lerp(e.leanV, e.lean, 1 - Math.exp(-dt * (Math.abs(e.lean) > Math.abs(e.leanV) ? LEAN.out : LEAN.back)));   // out quickly, back a little slower
    e.readyV = lerp(e.readyV, e.ready, 1 - Math.exp(-dt * 6));
    e.flinch = Math.max(0, e.flinch - dt * 3.5);
    e.body.rotation.x = -e.flinch * (e.hitPart ? FLINCH[e.hitPart].rock : 0.2);
    tickGait(e, dt);   // the feet step to keep up with where he is now (enemies/gait.js)
    place(e);
    poseEnemy(e);
    if (e.flash > 0) e.flash -= dt;
    e.flashM.visible = e.flash > 0;
  }
}
