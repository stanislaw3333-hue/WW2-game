// Melee blows by the soldiers: an alerted soldier with the player within reach in front of him swings his gun across to the right
// (the same swing and timing as the player's, MELEE in core/config.js; posed in soldiers.js poseEnemy with MELEE_SWING from poses.js).
// meleePhase is shared with the player's swing (player/melee.js).
import { sstep } from '../core/util.js';
import { MELEE } from '../core/config.js';
import { hurtPlayer } from './combat.js';
import { lineOfFire } from './sight.js';
import { SFX } from '../audio/audio.js';

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), rnd = ([a, b]) => a + Math.random() * (b - a);

// t s into a swing -> [wind 0..1 (drawn back to the left), strike 0..1 (swung across to the right)]
export function meleePhase(t) {
  const M = MELEE, s = sstep(M.windT, M.hitT, t);
  return [sstep(0, M.windT, t) * (1 - s), s * (1 - sstep(M.hitT + 0.06, M.endT, t))];
}

// soldier e (alerted, the player dist m away along dx, dz) this frame: starts a swing when he can, plays it out; true while he swings
// (ai.js then holds him still, facing the player, and he does not shoot)
export function tickMelee(e, dt, dist, dx, dz) {
  if (e.meleeCd > 0) e.meleeCd -= dt;
  const off = Math.abs(wrap(Math.atan2(dx, dz) - e.yaw));
  if (e.meleeT < 0) {
    if (e.meleeCd > 0 || dist > MELEE.enemyReach || off > MELEE.enemyCone || e.reloading || e.gT >= 0 || e.tac === 'evade' || e.kickT >= 0 || !lineOfFire(e)) return false;   // (a wall or a shut door between: no swing)
    e.meleeT = 0; e.meleeHit = false; SFX.swing(0.7);
  }
  e.meleeT += dt;
  if (!e.meleeHit && e.meleeT >= MELEE.hitT) {
    e.meleeHit = true;
    // (a door shut in his face mid-swing: the blow hits the door)
    if (dist < MELEE.enemyReach + 0.4 && off < MELEE.enemyCone * 1.5 && lineOfFire(e)) { SFX.meleeHit(); hurtPlayer(MELEE.enemyDmg, e.x, e.z); }
  }
  if (e.meleeT >= MELEE.endT) { e.meleeT = -1; e.meleeCd = rnd(MELEE.enemyCd); return false; }
  return true;
}
