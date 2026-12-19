// The crew of the firing flak guns (world/flakgun.js; FLAK_GUN in core/config.js): a soldier (LEVEL.enemies entry with `seat`: the gun
// point's id, world/layout/data.js) sits on its seat (SIT in enemies/poses.js, his gun put away) and the gun fires while he does. Once he
// is alerted (he sees the player, is shot at, a fight is called out to him, the level logic sends him in alerted) he hops off over
// FLAK_GUN.hop s to the ground beside the gun and fights like any soldier with his own gun; the gun falls silent. Not on a gun that
// stays for a shoot-down (layout point `stay`) until it has fired at the plane (effects/shootdown.js sets shot), nor while it is firing
// at it: he stays on the seat, only killing him stops it. Killed on the seat
// he falls where he sits. A restart puts him back on it (his home is the seat: resetEnemy).
import { FLAK_GUN as FG } from '../core/config.js';
import { enemies } from '../core/state.js';
import { lerp, sstep } from '../core/util.js';
import { flakGuns } from '../world/flakgun.js';
import { groundAt } from '../player/collide.js';
import { SIT } from './poses.js';

const gunOf = e => (e.def && e.def.seat ? flakGuns.find(f => f.id === e.def.seat) || null : null);

// a crew soldier's home: on his gun's seat (his floor SIT.seat m under his hip joints), facing the way the seat does. Before resetEnemy
export function seatHome(e) {
  const f = gunOf(e); if (!f) return;
  e.home.x = f.seat.x; e.home.z = f.seat.z; e.home.y = f.seat.y - SIT.seat; e.home.yaw = f.yaw;
}

// every frame before the soldiers think: which guns are manned; a crew man killed on his seat drops to the ground under him
export function tickCrew(dt) {
  for (const f of flakGuns) f.manned = false;
  for (const e of enemies) {
    if (!e.seated) continue;
    if (!e.alive) { e.seated = false; e.hopT = -1; e.y = groundAt(e.x, e.z, e.y); continue; }
    const f = gunOf(e);
    if (f && e.hopT < 0 && f.g.parent) f.manned = true;
  }
  for (const e of enemies) if (!e.seated && e.sitV > 0) e.sitV = Math.max(0, e.sitV - dt * 4);   // (eased out: dead, or just landed)
}

// soldier e on his seat this frame (live): sat still facing the seat's way; alerted, the hop down to the ground beside the gun.
// Returns his plan as the AI loop wants it ({ mvx, mvz, speed, face, aim, fire })
export function seatStep(e, dt) {
  const f = gunOf(e), out = { mvx: 0, mvz: 0, speed: 0, face: f ? f.yaw : e.yaw, aim: 0, fire: 0 };
  if (e.hopT < 0 && (e.alert || !f) && !(f && (f.held || (f.stay && !f.shot)))) {   // (firing at the level's plane, or waiting for it)
    const to = f ? f.off : { x: e.x, z: e.z };
    e.hopT = 0; e.hop = { x0: e.x, y0: e.y, z0: e.z, x1: to.x, z1: to.z, y1: groundAt(to.x, to.z, e.y + 0.5) };
  }
  if (e.hopT >= 0) {
    const H = e.hop, u = Math.min(1, (e.hopT += dt) / FG.hop), k = sstep(0, 1, u);
    e.x = lerp(H.x0, H.x1, k); e.z = lerp(H.z0, H.z1, k); e.y = lerp(H.y0, H.y1, k) + Math.sin(u * Math.PI) * 0.2;
    e.sitV = 1 - sstep(0, 0.5, u);
    out.face = Math.atan2(H.x1 - H.x0, H.z1 - H.z0);
    if (u >= 1) { e.seated = false; e.hopT = -1; e.y = H.y1; e.sitV = 0; }
  } else { e.x = e.home.x; e.z = e.home.z; e.y = e.home.y; e.sitV = 1; }
  return out;
}
