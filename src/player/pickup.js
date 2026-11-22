// Ammo pickups from dead soldiers: each carries e.drop rounds for the weapon he held (set when he dies, enemies/combat.js).
// Walking over the body takes as much as fits under the weapon's max (WEAPON_DEFS); the rest stays on him. Numbers: AMMO_DROP in core/config.js.
import { S, player, enemies } from '../core/state.js';
import { AMMO_DROP as D } from '../core/config.js';
import { WEAPONS } from '../weapons/guns.js';
import { SFX } from '../audio/audio.js';

// rounds a soldier who held weapon id leaves on his body
export function rollDrop(id) {
  const r = D[id];
  return r ? r[0] + Math.floor(Math.random() * (r[1] - r[0] + 1)) : 0;
}

// once per frame in play
export function updatePickups(dt) {
  if (S.pickT > 0) S.pickT -= dt;
  for (const e of enemies) {
    if (e.alive || !(e.drop > 0) || Math.hypot(e.x - player.x, e.z - player.z) > D.radius) continue;
    const w = WEAPONS.find(x => x.id === e.weapon);
    const n = w ? Math.min(e.drop, w.max - w.reserve) : 0;
    if (n <= 0) continue;                       // carrying all he can of it: it stays on the body
    w.reserve += n; e.drop -= n;
    S.pickMsg = w.name + '  +' + n + (n === 1 ? ' round' : ' rounds'); S.pickT = D.msgT;
    SFX.ammoPickup(S.time);
  }
}
