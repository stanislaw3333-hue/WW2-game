// Enemy combat: shouts, alerting, damage taken by enemies, damage dealt to the player, enemy gunfire.
import { clamp } from '../core/util.js';
import { S, player, enemies } from '../core/state.js';
import { ENEMY, ENEMY_SKILL as SK, ENEMY_FIRE as F, ENEMY_SUPPRESS as SUP, ENEMY_TACTICS as TAC, ENEMY_GRENADE, AIM_PUNCH as AP, HEARING, VOICE_RADIUS, DEATH_CRY_CHANCE, DIFFICULTY } from '../core/config.js';
import { startDeath } from './death.js';
const rnd = ([a, b]) => a + Math.random() * (b - a);
import { SFX, stopVoice, stopBag } from '../audio/audio.js';
import { gun, randomizeFlash } from '../weapons/guns.js';
import { refreshEnemyParts } from './soldiers.js';
import { stopConversation } from './chatter.js';
import { roundFired } from './weaponAnim.js';
import { rollDrop } from '../player/pickup.js';

// German callouts: a random clip from the sampled shout pool (no text to speech; silent if the clips are not loaded).
// A shared cooldown keeps several soldiers from talking over each other. The word is only a label for the reader.
let lastShout = -9;
export function shoutFrom(e, word, prob = 1) {
  if (!e.alive || Math.random() > prob || S.time - lastShout < F.shoutCooldown) return;
  const d = Math.hypot(e.x - player.x, e.z - player.z);
  if (d > VOICE_RADIUS) return;   // out of earshot: no callout
  lastShout = S.time;
  e.voice = SFX.shout(d);
  if (e.voice) { const v = e.voice; v.node.onended = () => { if (e.voice === v) e.voice = null; }; }
}
// a soldier who spots the player alerts the ones near him (they join the fight) and makes those further out aware
// voice false: he joins the fight without a callout (a soldier killed by the hit that alerted him)
export function alertEnemy(e, spread = true, voice = true) {
  if (!e.alive) return;
  if (!e.alert) { e.alert = true; e.awareT = 0; e.nadeCd = ENEMY_GRENADE.firstDelay; e.shootT = rnd(e.sk.react) + 0.1; stopConversation(); if (voice) shoutFrom(e, 'Achtung!'); }
  if (spread) for (const o of enemies) {
    if (o === e || o.alert || !o.alive) continue;
    const d = Math.hypot(o.x - e.x, o.z - e.z);
    if (d < ENEMY.alertRadius) alertEnemy(o, false);
    else if (d < ENEMY.awareRadius) makeAware(o, player.x, player.z);
  }
}
// heard something (or was told): he turns toward (x, z) and watches for HEARING.awareT seconds
export function makeAware(e, x, z) {
  if (!e.alive || e.alert) return;
  if (e.awareT <= 0) stopConversation();
  e.awareT = HEARING.awareT; e.heardX = x; e.heardZ = z;
}
// a player round passed or struck within ENEMY_SUPPRESS.radius: d = how far from him (m)
export function suppressEnemy(e, d) {
  if (!e.alive) return;
  e.supp = Math.min(1, e.supp + SUP.add * e.sk.suppTake * (1 - 0.6 * d / SUP.radius));
  alertEnemy(e);
}
// part: hit box class (head / body / arm / leg); side: +1 left, -1 right, 0 centre (the hit box's bone side);
// glance: a head hit that glanced off his steel helmet (player/shooting.js): ENEMY.helmetMult instead of headMult, and a ping
export function hitEnemy(e, part, dmg, side = 0, glance = false) {
  e.hp -= dmg * (glance ? ENEMY.helmetMult : part === 'head' ? ENEMY.headMult : part === 'body' ? ENEMY.bodyMult : ENEMY.limbMult);
  e.flinch = 1; e.hitPart = part; e.hitSide = side || (Math.random() < 0.5 ? -1 : 1); if (glance) SFX.ping(); else SFX.hit(); alertEnemy(e, true, e.hp > 0);
  if (part === 'leg') e.limpT = 0.8;
  if (part === 'arm') e.shootT = Math.max(e.shootT, 0.5);
  if (e.tac === 'cover' && e.phase === 'expose' && Math.random() < 0.5) e.phaseT = 0;   // hit while up: often ducks back down
  if (e.hp > 0) { shoutFrom(e, 'Getroffen!', 0.35); return; }
  if (e.voice) { stopVoice(e.voice); e.voice = null; }   // killed mid-line: the line cuts off
  stopBag(e.snd);                                        // and his gun sounds (burst, shots, reload) stop with him
  if (Math.random() < DEATH_CRY_CHANCE) SFX.death();     // death cry (a death clip, not a regular callout), whether or not he was mid-line
  e.alive = false; e.flash = 0; e.flashM.visible = false; e.gT = -1; e.throwPose = null; S.kills++; refreshEnemyParts();
  e.drop = rollDrop(e.weapon);   // ammo left on the body for the player (player/pickup.js)
  startDeath(e);
  const all = S.kills >= enemies.length;
  if (all) SFX.done();
}
// knocks the player's aim off (AIM_PUNCH): k = 1 for a full hit. The view is thrown up and to one side (player/update.js lands it
// over a few frames), then wobbles and his shots spread wider while it fades (player/shooting.js)
export function punchAim(k) {
  if (k <= 0 || S.state !== 'play') return;
  S.punchP += (AP.pitch[0] + Math.random() * (AP.pitch[1] - AP.pitch[0])) * k;
  S.punchY += (Math.random() * 2 - 1) * AP.yaw * k;
  S.shake = Math.min(1, Math.max(S.shake, k));
}
// a round cracks past the player: the whiz, and a small knock
function nearMiss() { SFX.whiz(); punchAim(AP.nearMiss); }
// d damage; (fx, fz) is where it came from, for the compass flash (omitted: flashes straight ahead)
export function hurtPlayer(d, fx, fz) {
  punchAim(clamp(d / AP.fullAt, AP.minScale, 1));
  S.dmgT = S.time;
  if (fx === undefined) { S.dmgDx = -Math.sin(player.yaw); S.dmgDz = -Math.cos(player.yaw); }
  else { S.dmgDx = fx - player.x; S.dmgDz = fz - player.z; }
  if (!S.god) player.hp -= d * (DIFFICULTY[S.difficulty] || DIFFICULTY.normal).dmg;   // difficulty (main menu)
  player.hurt = 1; player.lastHit = S.time; SFX.hurt(); gun.camKick = Math.max(gun.camKick, 0.7);
  if (player.hp <= 0) { player.hp = 0; S.state = 'dead'; S.deadT = 0; S.fireHeld = S.adsHeld = false; S.messageT = 0; }
}
const BURST_GAP = F.burstGap;
// chance that one aimed shot by soldier e hits the player, from his AI rating (e.sk.hit, capped at e.sk.cap), distance,
// movement, suppression and kneeling. A higher rating leads a running player better (e.sk.run).
function hitChance(e, dist, moving) {
  const m = e.sk.hit;
  let p = clamp((F.hitBase - dist * F.hitFalloff) * m, F.hitMin * m, Math.min(F.hitMax * m, e.sk.cap));
  if (player.move > 0.9) p *= e.sk.run;
  else if (player.move < F.stillMove) p = Math.min(p * F.hitPlayerStill, e.sk.cap);   // a player standing still is an easy mark
  if (dist <= F.closeDist) p = Math.min(p * F.closeMult, e.sk.cap + F.closeCapAdd, F.closeMax);   // point blank: above his usual cap
  if (player.crouch > 0.5) p *= F.hitPlayerCrouched;
  if (moving) p *= F.hitWhileMoving;
  p *= 1 - SUP.accuracy * e.supp;
  if (e.kneelV > 0.7) p *= TAC.kneelHitMult;
  return p;
}
// blind: suppressing fire at the spot where he last saw the player (e.seenX, e.seenZ). It cannot hit, but cracks past a player still near it
const nearSpot = e => Math.hypot(player.x - e.seenX, player.z - e.seenZ) < 3;
export function enemyShoot(e, dist, moving, blind = false) {
  if (e.reloading || e.ammo <= 0) { e.shootT = 0.3; return; }   // empty or mid-reload: no shot
  shoutFrom(e, ['Feuer!', 'Halt!', 'Hier!'][(Math.random() * 3) | 0], 0.3);
  e.burstBlind = blind;
  const rof = e.sk.rof * (e.covering ? SK.coverFireGap : 1);   // a higher rating fires more often; covering a flanker, more often still
  if (e.weapon === 'mp40' || e.weapon === 'stg44') {
    // a long burst: the rounds are fired by tickBurst over the length of the burst sound, then a short pause (the StG 44: its own round gap and harder hits)
    const stg = e.weapon === 'stg44', gap = stg ? F.stgBurstGap : BURST_GAP, len = SFX.eburst(dist, e.weapon, e.snd);
    e.burstGap = gap; e.burstDmg = stg ? F.stgBurstDmg : F.burstDmg;
    e.burstLeft = len ? Math.max(6, Math.round(len / gap)) : 10; e.burstT = 0; e.burstMoving = moving;
    if (!len) SFX.eshot(dist, e.weapon, e.snd);
    e.shootT = e.burstLeft * gap + rnd(F.burstPause) * rof;
    return;
  }
  // aimed single shot: the Kar98 (bolt cycle between shots) or the Luger (quicker, a little less accurate, lighter hits)
  const pistol = e.weapon === 'luger';
  e.shootT = rnd(pistol ? F.pistolGap : F.rifleGap) * rof; roundFired(e);
  e.flash = 0.075; randomizeFlash(e.flashM);
  SFX.eshot(dist, e.weapon, e.snd);
  if (blind) { if (nearSpot(e) && Math.random() < 0.6) nearMiss(); }
  else if (Math.random() < hitChance(e, dist, moving) * (pistol ? F.pistolHitMult : 1)) hurtPlayer(rnd(pistol ? F.pistolDmg : F.rifleDmg), e.x, e.z);
  else if (Math.random() < 0.6) nearMiss();
}
// advances an MP40 or StG 44 burst: one round (muzzle flash and a small chance to hit) every e.burstGap seconds
export function tickBurst(e, dt, dist) {
  e.burstT -= dt;
  while (e.burstLeft > 0 && e.burstT <= 0) {
    if (e.ammo <= 0) { e.burstLeft = 0; break; }   // magazine empty: the burst stops and he reloads
    e.burstLeft--; e.burstT += e.burstGap || BURST_GAP; roundFired(e);
    e.flash = 0.05; randomizeFlash(e.flashM);
    if (e.burstBlind) { if (nearSpot(e) && Math.random() < 0.08) nearMiss(); }
    else if (Math.random() < hitChance(e, dist, e.burstMoving) * F.burstHitMult) hurtPlayer(rnd(e.burstDmg || F.burstDmg), e.x, e.z);
    else if (Math.random() < 0.08) nearMiss();
  }
}
