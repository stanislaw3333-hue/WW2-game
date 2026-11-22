// Hearing: noises the player makes (shots, footsteps, reloads, blasts, a grenade landing) make the soldiers within earshot aware.
// Earshot is HEARING[kind] metres, cut by HEARING.wallMult when no line of sight joins the soldier and the noise.
import { player, enemies } from '../core/state.js';
import { HEARING as H } from '../core/config.js';
import { clearLine } from './sight.js';
import { alertEnemy, makeAware } from './combat.js';

// a noise at (x, z), heard within `radius` m. The soldier turns toward where the player is (shots and steps come from him).
export function noise(x, z, radius, y = 1.4) {
  for (const e of enemies) {
    if (!e.alive || e.alert) continue;
    const d = Math.hypot(e.x - x, e.z - z);
    if (d > radius) continue;
    if (d > radius * H.wallMult && !clearLine(e.x, 1.6, e.z, x, y, z)) continue;
    if (d < H.alertWithin) alertEnemy(e); else makeAware(e, player.x, player.z);
  }
}
// a grenade g landing: soldiers in earshot know where it lies (e.heardNade, read by enemies/tactics.js checkGrenades) and turn toward
// it; close ones are alerted by it. Alerted soldiers hear it too
export function grenadeLandNoise(g) {
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - g.p.x, e.z - g.p.z);
    if (d > H.nadeLand) continue;
    if (d > H.nadeLand * H.wallMult && !clearLine(e.x, 1.6, e.z, g.p.x, g.p.y + 0.3, g.p.z)) continue;
    e.heardNade = g;
    if (d < H.nadeLandAlert) alertEnemy(e); else makeAware(e, g.p.x, g.p.z);
  }
}
export const gunNoise =auto => noise(player.x, player.z, auto ? H.smg : H.rifle);
export const reloadNoise = () => noise(player.x, player.z, H.reload);

// footsteps: called a few times a second; sprinting is loud, walking quiet, crouching silent
export function stepNoise() {
  if (player.crouch > 0.5 || player.air) return;
  const r = player.move > 1.15 ? H.sprint : player.move > 0.3 ? H.walk : 0;
  if (r) noise(player.x, player.z, r, 0.2);
}
