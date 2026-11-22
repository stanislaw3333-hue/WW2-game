// Enemy grenade throwing, to flush out a player who hides: when nobody alerted has seen him for ENEMY_GRENADE.hiddenT s and he
// has not fired for quietT s, the nearest soldier with grenades (spawn `grenades: n`) in range takes a Stielhandgranate from his
// belt, cocks his arm back and lobs it onto him. One throw at a time, then squadCooldown s before the next. The throw is the ANIMS.nade.throw animation (enemies/poses.js), played by poseEnemy from e.gT;
// the grenade then flies, bounces and explodes like the player's (effects/grenade.js). Numbers are ENEMY_GRENADE in core/config.js.
import { V3 } from '../core/util.js';
import { S, player, enemies } from '../core/state.js';
import { ENEMY_GRENADE as G, ENEMY_SKILL as SK, GRENADE } from '../core/config.js';
import { SFX } from '../audio/audio.js';
import { launchGrenadeAt } from '../effects/grenade.js';
import { handPoint } from './rig.js';
import { shoutFrom } from './combat.js';
import { clearLine } from './sight.js';

const p0 = new V3(), v0 = new V3();

// true when no other soldier is within the safe distance of the player (the blast would hit him too)
function allySafe(e) {
  for (const o of enemies) if (o !== e && o.alive && Math.hypot(o.x - player.x, o.z - player.z) < G.allySafe) return false;
  return true;
}

// flight time of a lob over d m at loft k (ENEMY_GRENADE.lofts): longer = a higher, steeper arc
const flightT = (d, k) => Math.min(G.lobMax, Math.min(G.flightMax, Math.max(G.flightMin, d / G.flightSpeed)) * k);
// is a lob from soldier e onto the player at loft k clear? The arc is followed in arcSteps straight pieces: a soldier tucked
// behind high cover would only bounce the grenade off it, back at his own feet
function arcClearAt(e, d, k) {
  const T = flightT(d, k), y0 = 1.9, y1 = 0.6, n = G.arcSteps;
  let px = e.x, py = y0, pz = e.z;
  for (let i = 1; i <= n; i++) {
    const u = i / n, x = e.x + (player.x - e.x) * u, z = e.z + (player.z - e.z) * u;
    const y = y0 + (y1 - y0) * u + 0.5 * GRENADE.gravity * T * T * u * (1 - u);
    if (!clearLine(px, py, pz, x, y, z)) return false;
    px = x; py = y; pz = z;
  }
  return true;
}
// the lowest loft whose arc clears whatever stands between him and the player (walls, the cover he hides behind), or 0 when none does
function arcLoft(e, d) {
  for (const k of G.lofts) if (arcClearAt(e, d, k)) return k;
  return 0;
}

// the grenade leaves the hand: from the throwing fist (where the rig's right hand is now) onto the player with a little scatter
function release(e, dist) {
  handPoint(e.rig, 'R', p0);
  const sc = G.scatter * e.sk.nadeScatter;   // a better rated soldier throws closer (ENEMY_SKILL)
  let tx = player.x + (Math.random() * 2 - 1) * sc, tz = player.z + (Math.random() * 2 - 1) * sc;
  if (Math.hypot(tx - e.x, tz - e.z) < GRENADE.radius + 0.5) { tx = player.x; tz = player.z; }   // scatter never drops it inside his own blast
  const T = flightT(dist, e.nadeLoft || G.lofts[0]);                                     // flight time to the landing point, at the loft picked in updateGrenadeSquad
  v0.set((tx - p0.x) / T, 0, (tz - p0.z) / T);
  v0.y = (0.1 - p0.y + 0.5 * GRENADE.gravity * T * T) / T;                               // lands about on the ground at the target
  // a rated 8+ soldier cooks it: it bursts soon after landing instead of on the full fuse
  launchGrenadeAt(p0, v0, e.sk.cook ? T + SK.cookAfter[0] + Math.random() * (SK.cookAfter[1] - SK.cookAfter[0]) : undefined);
  SFX.grenadeThrow(Math.min(1, Math.max(0.15, 1 / (1 + dist * 0.09))));
  e.nadeReleased = true;
}

// once per frame for the squad: how long the player has been hidden, and whether someone throws now
let hidden = 0, squadCd = 0;
export function resetGrenadeSquad() { hidden = 0; squadCd = 0; }   // a new run (session.js)
export function updateGrenadeSquad(dt, live) {
  squadCd -= dt;
  let alerted = false, seen = false, busy = false;
  for (const e of enemies) if (e.alive) { if (e.alert) { alerted = true; if (e.los) seen = true; } if (e.gT >= 0) busy = true; }
  hidden = alerted && !seen ? hidden + dt : 0;
  if (!live || busy || squadCd > 0 || S.time - S.lastShotT < G.quietT) return;
  let best = null, bd = Infinity, bk = 0;
  for (const e of enemies) {
    // his AI rating: below ENEMY_SKILL.from.grenades he never throws; higher ratings throw sooner (hiddenT x e.sk.nadeHidden)
    if (!e.alive || !e.alert || !e.sk.grenades || hidden < G.hiddenT * e.sk.nadeHidden || e.grenades <= 0 || e.nadeCd > 0 || e.reloading || e.burstLeft > 0 || e.tac === 'evade') continue;
    const d = Math.hypot(player.x - e.x, player.z - e.z);
    if (d < G.minRange || d > G.maxRange || d >= bd || !allySafe(e)) continue;
    const k = arcLoft(e, d);
    if (k) { best = e; bd = d; bk = k; }
  }
  if (!best) return;
  best.gT = 0; best.nadeLoft = bk; best.throwPose = 'hold'; best.nadeReleased = false; squadCd = G.squadCooldown;
  shoutFrom(best, 'Granate!');
}

// called every frame for a living enemy, before poseEnemy: plays out a throw started by updateGrenadeSquad
export function tickGrenadier(e, dt, dist) {
  e.nadeCd -= dt;
  if (e.gT < 0) return;
  e.gT += dt;
  e.shootT = Math.max(e.shootT, 0.5);                                                    // no rifle shots while he throws
  if (e.gT < G.holdT) e.throwPose = 'hold';
  else if (e.gT < G.holdT + G.windT) e.throwPose = 'wind';
  else {
    e.throwPose = 'throw';
    if (!e.nadeReleased) { release(e, dist); e.grenades--; e.nadeCd = e.sk.nadeEvery; }   // his next throw waits his rating's nadeEvery s
    if (e.gT >= G.holdT + G.windT + G.throwT) { e.gT = -1; e.throwPose = null; }
  }
}
