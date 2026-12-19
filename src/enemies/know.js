// What an alerted soldier knows of where the player is (ENEMY_KNOW in core/config/enemy.js). While he sees the player he knows exactly.
// Out of sight he works from his belief: the last thing he knew (his own sighting, a squadmate's call-out, a shot or steps he heard),
// carried forward along the player's last seen motion for up to his rating's `predict` seconds, never through a wall. Cover
// (enemies/cover.js), chasing (enemies/nav.js), flanking and kicks (enemies/tactics.js) and grenades (enemies/grenadier.js) all aim at
// target(e): the player while he is seen, the belief otherwise. Reaching the believed spot with nothing newer, he searches round it
// (tactics.js search, spots from nextSearchSpot here).
//   e.kx, e.ky, e.kz, e.kT: the last thing he knew and when (kT < 0: nothing yet); e.kvx, e.kvz: the player's motion as last seen
//   e.bx, e.by, e.bz: where he believes the player is now (believe); e.kHeardT: when he last placed the player by ear
import { S, player, enemies } from '../core/state.js';
import { ENEMY_KNOW as K } from '../core/config.js';
import { camera } from '../render/renderer.js';
import { clearLine, walkable } from './sight.js';

const P = { x: 0, y: 0, z: 0, ex: 0, ey: 0, ez: 0 };
// the point soldier e fights against, with the eye to hide from: the player himself (eye: the camera) while e sees him, or when e has
// no knowledge yet; else his belief, eye 1.5 m above it. One shared object: read it before the next call
export function target(e) {
  if (e.los || !(e.kT >= 0)) {
    P.x = player.x; P.y = player.y; P.z = player.z; P.ex = camera.position.x; P.ey = camera.position.y; P.ez = camera.position.z;
  } else { P.x = e.bx; P.y = e.by; P.z = e.bz; P.ex = e.bx; P.ey = e.by + 1.5; P.ez = e.bz; }
  return P;
}

// new knowledge: the player is at (x, y, z) now, moving (vx, vz) m/s as far as e can tell (0 when unknown)
export function tell(e, x, y, z, vx = 0, vz = 0) {
  e.kx = e.bx = x; e.ky = e.by = y; e.kz = e.bz = z; e.kT = S.time; e.kvx = vx; e.kvz = vz; e.kSeen = false;
}
// e sees the player (ai.js, a few times a second): exact, and from two sightings close together, which way he is going
export function sighted(e) {
  const dt = S.time - e.kT;
  let vx = 0, vz = 0;
  if (e.kSeen && dt > 0.05 && dt < 1) {
    vx = (player.x - e.kx) / dt; vz = (player.z - e.kz) / dt;
    const v = Math.hypot(vx, vz); if (v > K.maxSpeed) { vx *= K.maxSpeed / v; vz *= K.maxSpeed / v; }
    vx = (e.kvx + vx) / 2; vz = (e.kvz + vz) / 2;   // eased over sightings: a jink does not swing it at once
  }
  tell(e, player.x, player.y, player.z, vx, vz);
  e.kSeen = true;
}
// out of sight (ai.js, a few times a second): the belief moves on along the last seen motion for up to his rating's predict s,
// stopping at the last point he could walk to in a straight line from where he last knew (it never goes through a wall)
export function believe(e) {
  if (!(e.kT >= 0) || e.bDone === e.kT) return;
  const t = Math.min(S.time - e.kT, e.sk.predict || 0);
  if (t >= (e.sk.predict || 0)) e.bDone = e.kT;   // fully carried forward: nothing more to work out until he learns something new
  if (!(Math.hypot(e.kvx, e.kvz) * t > 0.3)) return;
  const x = e.kx + e.kvx * t, z = e.kz + e.kvz * t, y = (e.ky || 0) + 1;
  if (walkable(e.kx, e.kz, x, z, e.ky || 0) && clearLine(e.kx, y, e.kz, x, y, z)) { e.bx = x; e.bz = z; }
}
// a noise of the player's that alerted soldier e heard, d m off: he places it with an error of his rating's hearErr m per 10 m
export function heard(e, x, z, d) {
  if (S.time - (e.kHeardT ?? -99) < K.hearGap || (e.kSeen && S.time - e.kT < 0.5)) return;   // a sighting this fresh is better
  e.kHeardT = S.time;
  const r = (e.sk.hearErr || 0) * d / 10 * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
  tell(e, x + Math.sin(a) * r, player.y, z + Math.cos(a) * r);
}

// squad call-outs, every shareEvery s: an alerted soldier who cannot see the player takes the position (and heading) from one in
// earshot who can: shareRadius x (0.8 + 0.04 x the caller's rating), x shareWalls when a wall stands between them
let shareT = 0;
export function shareSightings(dt) {
  if ((shareT -= dt) > 0) return;
  shareT = K.shareEvery;
  for (const e of enemies) {
    if (!e.alive || !e.alert || e.los) continue;
    for (const o of enemies) {
      if (o === e || !o.alive || !o.alert || !o.los) continue;
      const r = K.shareRadius * (0.8 + 0.04 * (o.skill || 3)), d = Math.hypot(o.x - e.x, o.z - e.z);
      if (d > r || (d > r * K.shareWalls && !clearLine(o.x, (o.y || 0) + 1.6, o.z, e.x, (e.y || 0) + 1.6, e.z))) continue;
      tell(e, player.x, player.y, player.z, o.kvx || 0, o.kvz || 0);
      break;
    }
  }
}

// the next spot soldier e checks while searching round (e.sx, e.sz) on floor e.sy: each one reaches further (searchR, searchGrow,
// x his rating's search); some lie the way the player was last seen heading (searchAhead). Only spots he could walk to in a straight
// line from the search's centre. R: the reach [first, furthest] (searchR; a route's atEnd search: seekR). Returns {x, z, y}, or null when none was found this time (he looks round again)
export function nextSearchSpot(e, R = K.searchR) {
  const m = e.sk.search || 1, r = Math.min(R[1], R[0] * K.searchGrow ** (e.sN || 0)) * m;
  e.sN = (e.sN || 0) + 1;
  const heading = Math.hypot(e.kvx, e.kvz) > 0.5, head = Math.atan2(e.kvx, e.kvz);
  for (let i = 0; i < 8; i++) {
    const a = heading && Math.random() < K.searchAhead ? head + (Math.random() * 2 - 1) * 0.9 : Math.random() * Math.PI * 2;
    const d = r * (0.45 + Math.random() * 0.55), x = e.sx + Math.sin(a) * d, z = e.sz + Math.cos(a) * d;
    if (Math.hypot(x - e.x, z - e.z) < 1.5 || !walkable(e.sx, e.sz, x, z, e.sy)) continue;
    return { x, z, y: e.sy };
  }
  return null;
}
