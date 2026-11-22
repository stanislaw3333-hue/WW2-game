// The player's melee blow (V): the held weapon swings across to the right (MELEE in core/config.js). The blow lands at MELEE.hitT on
// the nearest living soldier within reach and in front, with nothing solid between; two blows kill a soldier at full health.
import { S, player, enemies } from '../core/state.js';
import { MELEE, ENEMY } from '../core/config.js';
import { gun } from '../weapons/guns.js';
import { SFX } from '../audio/audio.js';
import { hitEnemy } from '../enemies/combat.js';
import { clearLine } from '../enemies/sight.js';
import { meleePhase } from '../enemies/melee.js';

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function startSwing() {
  gun.state = 'melee'; gun.t = 0; gun.meleeHit = false;
  SFX.swing();
}
// per frame while gun.state is 'melee' (gun.t already advanced): the blow, then back to idle
export function tickSwing() {
  if (!gun.meleeHit && gun.t >= MELEE.hitT) { gun.meleeHit = true; strike(); }
  if (gun.t >= MELEE.endT) gun.state = 'idle';
}
function strike() {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), eye = player.y + 1.3;
  let best = null, bd = Infinity;
  for (const e of enemies) {
    if (!e.alive) continue;
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
    if (d > MELEE.reach || d >= bd) continue;
    if (Math.abs(wrap(Math.atan2(dx, dz) - Math.atan2(fx, fz))) > MELEE.cone) continue;
    if (!clearLine(player.x, eye, player.z, e.x, 1.2, e.z)) continue;
    best = e; bd = d;
  }
  if (!best) return;
  SFX.meleeHit(); gun.camKick = Math.max(gun.camKick, 0.45);
  hitEnemy(best, 'body', ENEMY.maxHp * MELEE.dmgFrac / ENEMY.bodyMult, 0);
  S.lastShotT = S.time;
}
// the viewmodel during a swing (gun.t s in): drawn back to the left, then swung across to the right, muzzle turning right
export function swingPose(root) {
  const [w, s] = meleePhase(gun.t);
  root.position.x += -0.07 * w + 0.15 * s; root.position.y += 0.03 * w - 0.025 * s; root.position.z += 0.04 * w - 0.1 * s;
  root.rotation.x += 0.1 * w - 0.05 * s; root.rotation.y += 0.55 * w - 0.8 * s; root.rotation.z += -0.35 * w + 0.5 * s;
}
