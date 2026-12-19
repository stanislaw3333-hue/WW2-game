// Soldiers manning the machine guns standing in the level (world/mg.js mounts). An alerted soldier who sees the chance (think, in
// enemies/tactics.js: a free gun within ENEMY_MG.reach of him, the player as he knows him inside its arc and range, with a clear line
// from the gun to him) runs to it ('mg': e.mgMt, going), gets on it (e.mgOn: his own gun put away, the MG's muzzle flash his) and
// fires it: the gun turns after the player within its arc (MG.mount.yaw), he kneels or stands behind it, long bursts with no reload
// (it heats as the player's does: MG.overheat) that hit more often than from the hip (ENEMY_MG.hitMult). He leaves it when the player
// has been out of its arc or out of its line for leaveT s, comes closer than minDist, or he has to do something else (a grenade).
// Whether he thinks of a gun at all is rolled once per gun (ENEMY_MG.idea: likelier the higher his AI rating). Soldiers only man the
// guns, they never take one away. While a soldier is on it the player cannot use it (player/interact.js); the player getting on it
// first while one is on his way sends him off; once the player is off it again it is free for any soldier who meets the conditions.
// A gunner fixed to a gun (a layout soldier's `mount`: the MG point's id or name; postStep, called from enemies/ai.js instead of his
// usual plan) never leaves his spot: he is on the gun from the start (on watch it sweeps slowly about the way it was set up), fires it
// at the player inside its arc, and once the player has been behind its arc ENEMY_MG.post.leaveT s he lets go of it and fights from
// where he stands with his own gun (a Luger, unless the point gives him another), back on it once the player has been in its arc
// backT s. A gun on a vehicle is any MG point placed up on it: the soldier's `y` is the floor he stands on (the vehicle's bed).
// Tunables: ENEMY_MG in core/config.js.
import { MG, ENEMY_MG as EM, ENEMY_GRIPS } from '../core/config.js';
import { S } from '../core/state.js';
import { V3 } from '../core/util.js';
import { mounts, aimMount, mgEye } from '../world/mg.js';
import { makeWorldFlash, MG_MUZZLE_Z } from '../weapons/guns.js';
import { clearLine } from './sight.js';
import { target } from './know.js';
import { steer } from './path.js';

const wrap = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const E = { x: 0, y: 0, z: 0 }, _sg = new V3();
// the turn (as mt.yaw) that points the gun at P, and how far that is outside its arc (0 inside)
const yawTo = (mt, P) => Math.atan2(mt.g.position.x - P.x, mt.g.position.z - P.z);
const outside = (mt, yaw) => Math.max(0, Math.abs(wrap(yaw - mt.yaw)) - MG.mount.yaw * EM.arc);
// the gun can reach P: inside its range and arc, with a clear line from its eye
function covers(mt, P) {
  const d = Math.hypot(P.x - mt.hinge.x, P.z - mt.hinge.z);
  if (d < EM.minDist || d > EM.range || outside(mt, yawTo(mt, P)) > 0) return false;
  mgEye(mt, E);
  return clearLine(E.x, E.y, E.z, P.x, (P.y || 0) + 1.2, P.z);
}

// a gun soldier e could fight from now, or null (the nearest)
export function mgChance(e) {
  if (!mounts.length) return null;
  const P = target(e);
  let best = null, bd = EM.reach;
  for (const mt of mounts) {
    if (mt.taken || mt.user || S.mg === mt || !mt.g.parent) continue;   // (a hidden one is out of the scene)
    const d = Math.hypot(mt.spot.x - e.x, mt.spot.z - e.z);
    if (d > bd || Math.abs(mt.spot.y - (e.y || 0)) > 1.5) continue;
    // does it come to him that he could use it? Rolled once, the first time it is near and free (his rating: ENEMY_MG.idea)
    const ideas = e.mgIdea ||= new Map();
    if (!ideas.has(mt)) { const [a, b] = EM.idea; ideas.set(mt, Math.random() < a + (b - a) * Math.min(1, Math.max(0, ((e.sk.skill ?? 3) - 1) / 9))); }
    if (!ideas.get(mt)) continue;
    if (Math.hypot(P.x - mt.hinge.x, P.z - mt.hinge.z) < d) continue;   // the player is nearer to it than he is
    if (covers(mt, P)) { best = mt; bd = d; }
  }
  return best;
}
export function manMG(e, mt) { e.tac = 'mg'; e.mgMt = mt; e.mgOn = false; e.mgT = 0; e.mgOffT = 0; e.cover = null; mt.user = e; }
// off the gun (or no longer going to it): his own gun back, the gun free and turned back the way it was set up
export function dropMG(e) {
  const mt = e.mgMt;
  if (!mt) return;
  if (e.mgOn) mountOff(e, mt);
  mt.user = null; if (S.mg !== mt) aimMount(mt, mt.yaw);
  e.mgMt = null; e.mgOn = false; e.burstLeft = 0;
  if (e.tac === 'mg') e.tac = 'open';
}
// where his palm s ('R' | 'L') goes on the gun he is on (world; soldiers.js poseEnemy puts it there): the right on the pistol grip;
// the left on the stock kneeling, standing where a soldier carrying the gun holds it (under the receiver)
export function mgGrip(e, s, out) {
  const mt = e.mgMt, w = mt.def.weapon, p = s === 'R' || !e.kneel ? ENEMY_GRIPS[w][s] : EM.left[w];
  mt.gun.updateWorldMatrix(true, false);
  return mt.gun.localToWorld(out.set(p[0], p[1], p[2]));
}
// think (tactics.js): false when he should get off it
export function mgStay(e, dist) {
  const mt = e.mgMt;
  if (!mt || mt.taken || S.mg === mt) return false;
  if (!e.mgOn) return e.mgT < EM.goT;
  return e.mgOffT < EM.leaveT && dist > EM.minDist * 0.6;
}

// each frame while 'mg': fills out ({ mvx, mvz, speed, face, aim }, tactics.js)
export function mgTac(e, dt, out, toward) {
  const mt = e.mgMt, P = target(e);
  if (S.mg === mt || mt.taken) { dropMG(e); return; }   // the player got on it (or took it) first: he gives it up at once
  e.mgT += dt;
  if (!e.mgOn) {   // on his way: run to the spot behind it
    const sp = mt.spot, tl = Math.hypot(sp.x - e.x, sp.z - e.z);
    if (tl > 0.35) {
      const s = steer(e, sp.x, sp.z, sp.y);
      toward(s.x - e.x, s.z - e.z, tl < 1 ? 1.2 : 3.2);
      out.aim = e.los ? 0.85 : 0.35;
      if (!e.los) out.face = Math.atan2(out.mvx, out.mvz);
      return;
    }
    mt.aimYaw = mt.yaw; mountOn(e, mt);
  }
  // on it: the gun turns after the player (within its arc), he stays behind it, kneeling when it stands low
  const want = yawTo(mt, P), off = outside(mt, want);
  swing(e, mt, want, dt);
  e.mgOffT = off > 0 || !e.los ? e.mgOffT + dt : 0;
  out.mvx = out.mvz = out.speed = 0;
  out.face = gunFace(mt);
  out.aim = 1;
}
const gunFace = mt => Math.atan2(-Math.sin(mt.aimYaw), -Math.cos(mt.aimYaw));   // the way the gun points (as a soldier's yaw)
// his hands onto the gun (his own put away, its muzzle flash his) / back off it
function mountOn(e, mt) {
  e.mgOn = true; e.mgOffT = 0; mt.aimYaw ??= mt.yaw;
  mt.flash ||= makeWorldFlash(mt.gun, 0, MG_MUZZLE_Z[mt.def.weapon], 1);
  e.ownFlash = e.flashM; e.flashM.visible = false; e.flashM = mt.flash; e.rifle.children[0].visible = false;   // (his own gun's model: the rig shows its group)
}
function mountOff(e, mt) {
  mt.flash.visible = false; e.flashM = e.ownFlash; e.rifle.children[0].visible = true;
  e.mgOn = false; e.burstLeft = 0;
}
// the gun turned toward want (as mt.yaw; held within its arc) at ENEMY_MG.turn x k, he behind it, kneeling when it stands low
function swing(e, mt, want, dt, k = 1) {
  const lim = MG.mount.yaw, rel = Math.max(-lim, Math.min(lim, wrap(want - mt.yaw)));
  const step = EM.turn * k * dt, d = wrap(mt.yaw + rel - mt.aimYaw);
  mt.aimYaw += Math.max(-step, Math.min(step, d));
  aimMount(mt, mt.aimYaw);
  e.kneel = mt.hinge.y - mt.floor < EM.standFrom ? 1 : 0;
  // on the gun's line: kneeling, half way back to the butt; standing, EM.stand behind the pistol grip (out in front of him, butt clear of his chest)
  const sx = Math.sin(mt.aimYaw), sz = Math.cos(mt.aimYaw), H = mt.g.position;
  let back = mt.mid;
  if (!e.kneel) { const G = mgGrip(e, 'R', _sg); back = (G.x - H.x) * sx + (G.z - H.z) * sz + EM.stand; }
  e.x = H.x + sx * back; e.z = H.z + sz * back;
}

// ---- a gunner fixed to his gun (see the top)
// the gun soldier e is posted to, while it is in the world (a hidden one comes with show), or null
export function postOf(e) {
  const n = e.def && e.def.mount; if (!n) return null;
  return mounts.find(m => (m.id === n || m.label === n) && m.g.parent) || null;
}
// one frame of him (ai.js, in place of his plan): { mvx, mvz, speed, face, aim, fire }; he never leaves his spot
export function postStep(e, mt, dt) {
  const o = { mvx: 0, mvz: 0, speed: 0, face: e.yaw, aim: 0, fire: 0 }, PE = EM.post;
  const free = !mt.taken && S.mg !== mt;   // the player is on it (or took it): he is off it until it is free again
  if (!free) { if (e.mgMt === mt) dropMG(e); }
  else if (e.mgMt !== mt) { if (e.mgMt) dropMG(e); e.mgMt = mt; e.tac = 'mg'; e.postT = -PE.backT; mt.user = e; mt.aimYaw = mt.yaw; mountOn(e, mt); }
  if (!e.alert) {   // on watch: the gun sweeps slowly about the way it was set up, or turns toward a noise he heard
    let want = mt.yaw + Math.sin(S.time * PE.sweepRate + mt.hinge.x) * PE.sweep * MG.mount.yaw;
    if (e.awareT > 0) { e.awareT -= dt; want = Math.atan2(mt.g.position.x - e.heardX, mt.g.position.z - e.heardZ); }
    if (e.mgOn) { swing(e, mt, want, dt, 0.5); o.face = gunFace(mt); o.aim = PE.watchAim; }
    else o.face = Math.atan2(-Math.sin(want), -Math.cos(want));
    return o;
  }
  // in a fight: on the gun while the player (as he knows him) is inside its arc; behind it leaveT s, off it with his own gun
  const P = target(e), want = yawTo(mt, P), behind = outside(mt, want) > 0;
  e.postT = behind ? Math.max(0, e.postT || 0) + dt : Math.min(0, e.postT || 0) - dt;
  if (e.mgOn && behind && e.postT > PE.leaveT) mountOff(e, mt);
  else if (!e.mgOn && free && e.mgMt === mt && !behind && -e.postT > PE.backT) mountOn(e, mt);
  if (e.mgOn) { swing(e, mt, want, dt); o.face = gunFace(mt); }
  else o.face = Math.atan2(P.x - e.x, P.z - e.z);
  o.aim = 1; o.fire = e.los ? 1 : 0;
  return o;
}
