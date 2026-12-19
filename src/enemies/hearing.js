// Hearing: noises the player makes (shots, footsteps, reloads, blasts, a grenade landing) make the soldiers within earshot aware.
// Earshot is HEARING[kind] metres x the soldier's rating (HEARING.skillHear), cut by HEARING.wallMult (a blast: blastWalls) when no
// line of sight joins the soldier and the noise.
import { S, player, enemies, loudSpots } from '../core/state.js';
import { HEARING as H, HEARING_MASK as HM, ENEMY_KNOW as KN, ENEMY_WARY as WARY } from '../core/config.js';
import { LEVEL } from '../levels/index.js';
import { radioList } from '../audio/audio.js';
import { raidOn } from '../effects/raid.js';
import { pointInPoly, nearestOnLine } from '../world/layout/curve.js';
import { chatting } from './chatter.js';
import { soundOpen } from '../world/raygrid.js';
import { alertEnemy, makeAware, staysPut } from './combat.js';
import { heard } from './know.js';

// how much further than the base earshot a soldier hears, by his rating 1..10, cut by the loud things round him (earMask)
export const earMult = e => (H.skillHear[0] + (H.skillHear[1] - H.skillHear[0]) * ((e.skill || 3) - 1) / 9) * (e.wary && !e.alert ? WARY.hear : 1) * earMask(e);   // on edge: listening

// a background sound's level at (x, z) from the level's sound focus areas (SOUND_FOCUS, as world/update.js has it for the player): full in
// one, falling off over its fade m to its quiet share, times its dB for that sound (at most 1); 1 everywhere without focus areas
function focusAt(x, z, key) {
  const F = LEVEL.soundFoci;
  if (!F || !F.length) return 1;
  let best = 0;
  for (const f of F) {
    const d = pointInPoly(x, z, f.line) ? 0 : nearestOnLine(x, z, f.line).d;
    best = Math.max(best, (f.quiet + (1 - f.quiet) * Math.max(0, 1 - d / f.fade)) * 10 ** ((f.db[key] || 0) / 20));
  }
  return Math.min(1, best);
}
const indoors = e => LEVEL.indoors.some(b => e.x >= b.x0 && e.x <= b.x1 && e.z >= b.z0 && e.z <= b.z1);
// the share of his usual earshot a soldier has now (HEARING_MASK): a firing flak gun or machine gun near him, a playing radio, a blast
// that left him half-deaf, talking with a comrade, and outdoors (subtly, as loud as they are where he stands) an air raid and the siren
export function earMask(e) {
  let k = 1;
  const cut = (c, f) => { if (f > 0) k *= 1 - c * Math.min(1, f); };
  // 1 at the spot (out to full m), 0 from r m out
  const near = (x, z, r, full = 0) => Math.max(0, Math.min(1, 1 - (Math.hypot(e.x - x, e.z - z) - full) / (r - full)));
  for (const l of loudSpots) if (l.until > S.time) cut(HM[l.kind].cut, near(l.x, l.z, HM[l.kind].r, HM[l.kind].full));
  for (const r of radioList()) cut(HM.radio.cut, near(r.x, r.z, HM.radio.r));
  if (e.deafUntil > S.time) cut(HM.blast.cut, (e.deafUntil - S.time) / HM.blast.fade);
  if (chatting(e)) cut(HM.chat, 1);
  if (!indoors(e)) {
    if (raidOn()) cut(HM.raid, focusAt(e.x, e.z, 'aircraft'));
    cut(HM.siren, focusAt(e.x, e.z, 'siren'));
  }
  return Math.max(HM.floor, k);
}

// the share of his earshot left through what stands between: walls x it through a wall, all of it in the clear, and between those
// through trees or a free-standing wall (open: world/raygrid.js soundOpen, SOUND_THROUGH)
const through = (walls, open) => walls + (1 - walls) * open;
// a noise at (x, z), heard within `base` m x his earMult. The soldier turns toward where the player is (shots and steps come from him).
// awareOnly: it never alerts him outright, however close. An alerted soldier who cannot see the player listens for him: within
// ENEMY_KNOW.combatHear x the earshot he places the player by it (enemies/know.js heard: off by his rating's hearErr)
// fromPlayer: the noise comes from the player himself (shots, steps, a reload), so it tells where he is; a blast does not
// walls: x the earshot through a wall (HEARING.wallMult; a blast passes HEARING.blastWalls)
export function noise(x, z, base, y = 1.4, awareOnly = false, minSkill = 0, fromPlayer = true, walls = H.wallMult) {
  for (const e of enemies) {
    if (!e.alive || (e.skill || 3) < minSkill) continue;
    const d = Math.hypot(e.x - x, e.z - z), radius = base * earMult(e);
    if (e.alert) {
      const r = radius * KN.combatHear;
      if (fromPlayer && !e.los && d <= r && (d <= r * KN.hearWalls || d <= r * through(KN.hearWalls, soundOpen(e.x, (e.y || 0) + 1.6, e.z, x, y, z)))) heard(e, x, z, d);
      continue;
    }
    if (d > radius) continue;
    if (d > radius * walls && d > radius * through(walls, soundOpen(e.x, (e.y || 0) + 1.6, e.z, x, y, z))) continue;
    if (d < H.alertWithin && !awareOnly && !staysPut(e)) alertEnemy(e); else makeAware(e, player.x, player.z);   // (stay put: on edge only, combat.js)
  }
}
// a grenade g landing: soldiers in earshot know where it lies (e.heardNade, read by enemies/tactics.js checkGrenades) and turn toward
// it; close ones are alerted by it. Alerted soldiers hear it too
export function grenadeLandNoise(g) {
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - g.p.x, e.z - g.p.z), r = H.nadeLand * earMult(e);
    if (d > r) continue;
    if (d > r * H.wallMult && d > r * through(H.wallMult, soundOpen(e.x, (e.y || 0) + 1.6, e.z, g.p.x, g.p.y + 0.3, g.p.z))) continue;
    if (staysPut(e)) { makeAware(e, g.p.x, g.p.z); continue; }   // stay put: on edge, looking at it, but he keeps to his spot (combat.js)
    e.heardNade = g;
    if (d < H.nadeLandAlert) alertEnemy(e); else makeAware(e, g.p.x, g.p.z);
  }
}
export const gunNoise =auto => noise(player.x, player.z, auto ? H.smg : H.rifle);
export const reloadNoise = () => noise(player.x, player.z, H.reload);

// footsteps: called a few times a second; sprinting is loud, walking quiet, crouching heard only by high ratings up close.
// Brushing against a soldier not yet alerted alerts him, crouched or not (HEARING.touch)
export function stepNoise() {
  for (const e of enemies) {
    if (e.alive && !e.alert && Math.abs((e.y || 0) - player.y) < 1.4 && Math.hypot(e.x - player.x, e.z - player.z) < H.touch) alertEnemy(e);
  }
  if (player.air) return;
  if (player.crouch > 0.5) { if (player.move > 0.3) noise(player.x, player.z, H.crouch, 0.2, true, H.crouchFrom); return; }
  const r = player.move > 1.15 ? H.sprint : player.move > 0.3 ? H.walk : 0;
  if (r) noise(player.x, player.z, r, 0.2);
}
