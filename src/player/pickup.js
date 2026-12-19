// Ammo pickups from dead soldiers: each carries e.drop rounds for the weapon he held (set when he dies, enemies/combat.js).
// Health pickups (medkit, canteen; world/pickups.js): within PICKUPS.radius m one is taken if the player is hurt, healing heal x maxHp
// (times the difficulty's heal: more on Easy, less on Hard).
// Walking over the body takes as much as fits under the weapon's max (WEAPON_DEFS); the rest stays on him. A weapon the player does not
// carry yet (the level's loadout, weapons/guns.js applyLoadout) is taken instead: loaded, plus AMMO_DROP.newMags magazines, and put in his hands (not one he dropped when it ran dry, player/update.js). A soldier who
// still had grenades leaves AMMO_DROP.grenades (the player carries at most 3: the grenade's mag + max). Numbers: AMMO_DROP in core/config.js.
import { S, player, enemies } from '../core/state.js';
import { AMMO_DROP as D, PICKUPS, PLAYER, DIFFICULTY } from '../core/config.js';
import { WEAPONS, curW, gun } from '../weapons/guns.js';
import { SFX } from '../audio/audio.js';
import { pickups, takePickup } from '../world/pickups.js';

// rounds a soldier who held weapon id leaves on his body
export function rollDrop(id) {
  const r = D[id];
  return r ? r[0] + Math.floor(Math.random() * (r[1] - r[0] + 1)) : 0;
}

// grenades a soldier leaves on his body: AMMO_DROP.grenades if he still had any when he died
export const nadeDrop = e => (e.grenades > 0 ? D.grenades : 0);

// a grenade from a body: taken while the player carries fewer than the grenade's mag + max (3); straight into his hand when it is empty
function takeGrenades(e) {
  const g = WEAPONS.find(x => x.kind === 'grenade');
  const n = g ? Math.min(e.dropNades, g.mag + g.max - (g.owned ? g.ammo + g.reserve : 0)) : 0;
  if (n <= 0) return;                         // carrying all he can: it stays on the body
  if (!g.owned) { g.owned = true; g.ammo = 0; g.reserve = 0; }
  g.reserve += n; e.dropNades -= n;
  if (g.ammo < g.mag && !(curW() === g && gun.state === 'throw')) { const k = Math.min(g.mag - g.ammo, g.reserve); g.ammo += k; g.reserve -= k; }
  S.pickMsg = n === 1 ? 'Grenade  +1' : 'Grenades  +' + n; S.pickT = D.msgT;
  SFX.ammoPickup(S.time);
}

// once per frame in play
export function updatePickups(dt) {
  if (S.pickT > 0) S.pickT -= dt;
  for (const e of enemies) {
    if (e.alive || !(e.drop > 0 || e.dropNades > 0) || Math.hypot(e.x - player.x, e.z - player.z) > D.radius || Math.abs((e.y || 0) - player.y) > 1) continue;
    if (e.dropNades > 0) takeGrenades(e);
    if (!(e.drop > 0)) continue;
    const w = WEAPONS.find(x => x.id === e.weapon);
    if (w && !w.owned) {   // a weapon he does not carry yet: his gun, loaded, and newMags spare magazines; the loose rounds go with it
      w.owned = true; w.ammo = w.mag; w.reserve = Math.min(w.max, D.newMags * w.mag); e.drop = 0;
      if (e.gunLoose) e.rifle.visible = false;   // gone from the floor (back in his hands on a restart, soldiers.js)
      // and into his hands once the gun is idle (player/update.js); one he dropped empty stays slung, and so does every gun while he
      // holds the dev ray gun (?raygun): it stays in his hands
      if (!w.dropped && !curW().dev) S.pickW = WEAPONS.indexOf(w);
      w.dropped = false;
      S.pickMsg = w.name + '  picked up'; S.pickT = D.msgT;
      SFX.ammoPickup(S.time);
      continue;
    }
    const n = w ? Math.min(e.drop, w.max - w.reserve) : 0;
    if (n <= 0) continue;                       // carrying all he can of it: it stays on the body
    w.reserve += n; e.drop -= n;
    S.pickMsg = w.name + '  +' + n + (n === 1 ? ' round' : ' rounds'); S.pickT = D.msgT;
    SFX.ammoPickup(S.time);
  }
  if (player.hp <= 0 || player.hp >= PLAYER.maxHp) return;   // full health: health pickups stay where they are
  for (const p of pickups) {
    const r = p.y - player.y > PICKUPS.raised ? PICKUPS.reach : PICKUPS.radius;   // on a crate or table: within arm's reach
    if (p.taken || Math.hypot(p.x - player.x, p.z - player.z) > r || Math.abs(p.y - player.y) > 1.2) continue;
    takePickup(p);
    player.hp = Math.min(PLAYER.maxHp, player.hp + p.def.heal * (DIFFICULTY[S.difficulty] || DIFFICULTY.normal).heal * PLAYER.maxHp);
    S.pickMsg = p.def.msg; S.pickT = PICKUPS.msgT;
    SFX.itemPickup(p.def.sound, p.def.gain);
    if (player.hp >= PLAYER.maxHp) break;
  }
}
