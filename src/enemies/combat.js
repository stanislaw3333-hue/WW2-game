// Enemy combat: shouts, alerting, damage taken by enemies, damage dealt to the player, enemy gunfire.
import { clamp, lerp } from '../core/util.js';
import { S, player, enemies, markLoud } from '../core/state.js';
import { PLAYER, ENEMY, ENEMY_CALL, ENEMY_SKILL as SK, ENEMY_FIRE as F, ENEMY_SUPPRESS as SUP, ENEMY_TACTICS as TAC, ENEMY_GRENADE, AIM_PUNCH as AP, HEARING, VOICE_RADIUS, DEATH_CRY_CHANCE, DIFFICULTY, WHIZ, ENEMY_MG as EMG } from '../core/config.js';
import { startDeath } from './death.js';
import { clearLine, voiceThrough, lineOfFire } from './sight.js';
const rnd = ([a, b]) => a + Math.random() * (b - a);
// the moment he first notices the player (goes into combat, or turns to him) is his surprise (e.surpriseT): a short while open to a
// one-hit sneak blow, the shorter the higher his rating (MELEE.sneak, player/melee.js). Alerted (ENEMY_WARY): never caught off guard
function surprise(e) {
  if (!e.wary) e.surpriseT = S.time;
}
import { SFX, stopVoice, stopBag, heardFrom } from '../audio/audio.js';
import { gun, randomizeFlash } from '../weapons/guns.js';
import { refreshEnemyParts } from './soldiers.js';
import { stopConversation } from './chatter.js';
import { roundFired } from './weaponAnim.js';
import { rollDrop, nadeDrop } from '../player/pickup.js';
import { tell } from './know.js';
import { heatMount } from '../world/mg.js';
import { dropMG } from './mgman.js';
import { knockHelmet } from './helmet.js';
import { seekAt } from './route.js';

// German callouts: a random clip from the sampled shout pool (no text to speech; silent if the clips are not loaded).
// A shared cooldown keeps several soldiers from talking over each other. The word is only a label for the reader.
let lastShout = -9;
export function shoutFrom(e, word, prob = 1) {
  if (!e.alive || Math.random() > prob || S.time - lastShout < F.shoutCooldown) return;
  const d = Math.hypot(e.x - player.x, e.z - player.z);
  if (d > VOICE_RADIUS) return;   // out of earshot: no callout
  lastShout = S.time;
  e.voice = heardFrom(e, () => SFX.shout(d), voiceThrough(e));   // (muffled through a wall, more through a floor)
  if (e.voice) { const v = e.voice; v.node.onended = () => { if (e.voice === v) e.voice = null; }; }
}
// a soldier who spots the player alerts the ones near him (they join the fight) and makes those further out aware; with a wall
// between them only much closer (ENEMY.spreadWalls)
// voice false: he joins the fight without a callout (a soldier killed by the hit that alerted him)
// stay put (a soldier's def.stay, the editor's Stay put): until he is alerted himself by the player (sees him, is hit by him, the player
// brushing him, the level logic) he keeps to his spot and what he is doing. What would alert another (a shot or steps close by, a
// comrade's call-out, a near miss, a blast nearby, a grenade landing) only puts him on edge (e.wary: a wider view cone, ENEMY_WARY) and
// turns him toward it where he stands (makeAware); a grenade he spots leaves him be. Once alerted he fights as any other
export const staysPut = e => !e.alert && !!(e.def && e.def.stay);
export function alertEnemy(e, spread = true, voice = true) {
  if (!e.alive || S.passive) return;   // passive mode (?passive): nobody notices the player
  // crept up on while not yet on watch: his surprise (a moment open to a sneak blow)
  // he knows where the player is at the moment he is alerted: he saw him, or heard him close, or was told (enemies/know.js)
  if (!e.alert) { if (e.awareT <= 0) surprise(e); tell(e, player.x, player.y, player.z); e.alert = true; e.awareT = 0; e.nadeCd = ENEMY_GRENADE.firstDelay; e.shootT = rnd(e.sk.react) + 0.1; stopConversation(); if (voice) shoutFrom(e, 'Achtung!'); }
  if (spread) for (const o of enemies) {
    if (o === e || o.alert || !o.alive) continue;
    const d = Math.hypot(o.x - e.x, o.z - e.z);
    if (d >= ENEMY.awareRadius) continue;
    const k = d < ENEMY.awareRadius * ENEMY.spreadWalls || clearLine(e.x, (e.y || 0) + 1.6, e.z, o.x, (o.y || 0) + 1.6, o.z) ? 1 : ENEMY.spreadWalls;
    // not at once: his call reaches each the later the further off, the sooner the higher his level (ENEMY_CALL; heedCall)
    const alert = d < ENEMY.alertRadius * k && !staysPut(o);   // (stay put: on edge instead, makeAware)
    if (!alert && d >= ENEMY.awareRadius * k) continue;
    const C = ENEMY_CALL, lv = Math.min(1, Math.max(0, ((o.sk?.skill ?? 5) - 1) / 9)), t = S.time + (C.base + C.perM * d) * (C.lv1 + (C.lv10 - C.lv1) * lv);
    if (!o.call || t < o.call.t || (alert && !o.call.alert)) o.call = { t, alert, x: player.x, y: player.y, z: player.z };
  }
}
// a comrade's call has reached him (alertEnemy's spread, ENEMY_CALL): he joins the fight knowing where the player was called out, or
// turns toward it (makeAware). Every frame from enemies/ai.js while a call is on its way
export function heedCall(e) {
  const c = e.call;
  if (!c || S.time < c.t) return;
  e.call = null;
  if (!e.alive || e.alert) return;
  if (c.alert) { alertEnemy(e, false); tell(e, c.x, c.y, c.z); }
  else makeAware(e, c.x, c.z);
}
// the level logic's alert (an alert action, a soldier spawned alerted, a route's atEnd attack): he joins the fight knowing where the
// player is now, without spreading it to the others round him
export function huntPlayer(e) {
  if (!e.alive || S.passive) return;
  alertEnemy(e, false);
  Object.assign(e, { seenX: player.x, seenZ: player.z, seenY: player.y, seenT: S.time });
  tell(e, player.x, player.y, player.z);
}
// heard something (or was told): he turns toward (x, z) and watches for HEARING.awareT seconds, stopped where he is (enemies/ai.js).
// A stay-put soldier goes on edge as well (ENEMY_WARY) and stays so: only the player himself alerts him. Once he has done looking he
// keeps watching that way from his spot (holdYaw: his on-edge sweep is round it), so the player is easier for him to spot there
export function makeAware(e, x, z) {
  if (!e.alive || e.alert || S.passive) return;
  if (staysPut(e)) { e.wary = true; if (!e.patrol && !e.route && !e.seek) e.holdYaw = Math.atan2(x - e.x, z - e.z); }
  if (e.awareT <= 0) { stopConversation(); surprise(e); }
  e.awareT = HEARING.awareT; e.heardX = x; e.heardZ = z;
}
// he has found a dead comrade (body b: sight.js spotBody, ENEMY_BODY): on edge (ENEMY_WARY), a call-out, and he searches round the body
// for the player (route.js seekAt, as a route's atEnd search), his walk (a route the level logic set and stuck to excepted) left off.
// A stay-put soldier keeps to his spot
export function foundBody(e, b) {
  if (!e.alive || e.alert || S.passive || (e.def && e.def.stay)) return;
  e.wary = true; e.awareT = 0; stopConversation();
  shoutFrom(e, 'Alarm!');
  if (e.route && !e.route.stick) e.route = null;
  if (!e.route) seekAt(e, b.x, b.z, b.y || 0);
}
// a player round passed or struck within ENEMY_SUPPRESS.radius: d = how far from him (m)
export function suppressEnemy(e, d) {
  if (!e.alive) return;
  e.supp = Math.min(1, e.supp + SUP.add * e.sk.suppTake * (1 - 0.6 * d / SUP.radius));
  e.shotAtT = S.time;   // he may side-step (tactics.js, ENEMY_DODGE)
  if (!staysPut(e)) alertEnemy(e); else makeAware(e, player.x, player.z);   // (stay put: a near miss, perhaps through a doorway, does not show him the player: on edge)
}
// part: hit box class (head / body / arm / leg); side: +1 left, -1 right, 0 centre (the hit box's bone side);
// glance: a head hit that glanced off his steel helmet (player/shooting.js): ENEMY.helmetMult instead of headMult, and a ping;
// from: where the round or blast came from ({x, z}; the player by default): his flinch, stagger and fall go away from it;
// alert false: not the player's doing (a crashing plane's blast, effects/grenade.js explode): it hurts him but alerts nobody
export function hitEnemy(e, part, dmg, side = 0, glance = false, from = player, alert = true) {
  e.hp -= dmg * (glance ? ENEMY.helmetMult : part === 'head' ? ENEMY.headMult : part === 'body' ? ENEMY.bodyMult : ENEMY.limbMult);
  if (part === 'head' && !glance && ENEMY.headKill) e.hp = Math.min(e.hp, 0);   // a head hit that does not glance off a helmet kills
  // the way it travelled: world (hitX, hitZ), and in his own frame hitFw along his facing (+1: from behind) and hitLf toward his left (+1: from his right)
  const ux = e.x - from.x, uz = e.z - from.z, ul = Math.hypot(ux, uz) || 1, sy = Math.sin(e.yaw), cy = Math.cos(e.yaw);
  e.hitX = ux / ul; e.hitZ = uz / ul; e.hitFw = e.hitX * sy + e.hitZ * cy; e.hitLf = e.hitX * cy - e.hitZ * sy;
  if (glance && Math.random() < ENEMY.helmetOff.chance) knockHelmet(e);   // the glance knocks his helmet off (enemies/helmet.js)
  e.hitPart = part; e.hitSide = side || (Math.random() < 0.5 ? -1 : 1);
  e.hits.unshift({ part, side: e.hitSide, fw: e.hitFw, lf: e.hitLf, t: 0, wi: 0, wp: 0 }); if (e.hits.length > 3) e.hits.length = 3;   // his flinch (soldiers.js tickHits)
  if (glance) SFX.ping(); else SFX.hit();
  if (alert) alertEnemy(e, true, e.hp > 0);
  if (part === 'leg') e.limpT = 0.8;
  if (part === 'arm') e.shootT = Math.max(e.shootT, 0.5);
  if (e.tac === 'cover' && e.phase === 'expose' && Math.random() < 0.5) e.phaseT = 0;   // hit while up: often ducks back down
  if (e.hp > 0) {
    if (from === player) e.shotAtT = S.time;   // he may side-step (tactics.js, ENEMY_DODGE)
    // knocked back a little, away from the shot (ENEMY.stagger; ai.js slides him, his feet step after him)
    const d = (ENEMY.stagger[part] || 0) * (1 - e.kneelV);
    if (d > 0.01) { e.stagX = e.hitX; e.stagZ = e.hitZ; e.stagD = d; e.stagT = ENEMY.stagger.t; }
    shoutFrom(e, 'Getroffen!', 0.35); return;
  }
  if (e.voice) { stopVoice(e.voice); e.voice = null; }   // killed mid-line: the line cuts off
  stopBag(e.snd);                                        // and his gun sounds (burst, shots, reload) stop with him
  if (Math.random() < DEATH_CRY_CHANCE) SFX.death({ x: e.x, y: (e.y || 0) + 1.5, z: e.z });     // death cry (a death clip, not a regular callout), whether or not he was mid-line
  dropMG(e);   // killed on a machine gun: it is free again
  e.alive = false; e.flash = 0; e.flashM.visible = false; e.gT = -1; e.throwPose = null; S.kills++; refreshEnemyParts();
  e.drop = rollDrop(e.weapon);   // ammo left on the body for the player (player/pickup.js)
  e.dropNades = nadeDrop(e);     // and a grenade, if he still had any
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
// (the whizz clip is panned toward the shooter, and one soldier gets one only every WHIZ.shooterGap s: several soldiers firing overlap)
function nearMiss(e) {
  const since = S.time - (e.whizT ?? -99);   // (negative after a restart reset the clock)
  if (since >= WHIZ.shooterGap || since < 0) {
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
    if (SFX.whiz((dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / d)) e.whizT = S.time;
  }
  punchAim(AP.nearMiss);
}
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
// movement, suppression, kneeling and how settled his aim is (settle: false for blind fire, he is not looking). A higher rating
// leads a running player better (e.sk.run).
function hitChance(e, dist, moving, settle = true) {
  const m = e.sk.hit;
  let p = clamp((F.hitBase - dist * F.hitFalloff) * m, F.hitMin * m, Math.min(F.hitMax * m, e.sk.cap));
  if (player.move > 0.9) p *= e.sk.run;
  else if (player.move < F.stillMove) p = Math.min(p * F.hitPlayerStill, e.sk.cap);   // a player standing still is an easy mark
  if (dist <= F.closeDist) p = Math.min(p * F.closeMult, e.sk.cap + F.closeCapAdd, F.closeMax);   // point blank: above his usual cap
  if (player.crouch > 0.5) p *= F.hitPlayerCrouched;
  p *= lerp(1, PLAYER.lean.hitMult, Math.abs(player.lean));   // leaning: a narrower, moving target
  p *= lerp(F.cover.hitMin, 1, e.expo ?? 1);   // only part of him showing (cover, leaning round a corner; sight.js exposure): harder to hit
  if (moving) p *= F.hitWhileMoving;
  p *= 1 - SUP.accuracy * e.supp;
  if (e.kneelV > 0.7) p *= TAC.kneelHitMult;
  if (settle) p *= lerp(F.warmFrom, 1, clamp(e.sightT / e.sk.warm, 0, 1));   // his aim settles while he keeps the player in sight (ai.js e.sightT)
  return Math.min(p * rangeMult(e.weapon, dist), F.closeMax);
}
// a hit on a player only partly showing is less often in a vital spot: damage x this (ENEMY_FIRE.cover)
const coverDmg = e => lerp(F.cover.dmgMin, 1, e.expo ?? 1);
// how well his weapon does at this distance (ENEMY_FIRE.rangeMult; 1 for a weapon not listed)
function rangeMult(w, d) {
  const c = F.rangeMult[w];
  if (!c) return 1;
  if (d <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) if (d < c[i][0]) return lerp(c[i - 1][1], c[i][1], (d - c[i - 1][0]) / (c[i][0] - c[i - 1][0]));
  return c[c.length - 1][1];
}
// mode: 1 aimed at the player; 2 suppressing fire at the spot where he last saw him (e.seenX, e.seenZ): it cannot hit, but cracks past a
// player still near it; 3 blind fire over cover at that spot: as 2, but a player still near it is hit F.blindHitMult as often as by aimed fire
const nearSpot = e => Math.hypot(player.x - e.seenX, player.z - e.seenZ) < 3;
export function enemyShoot(e, dist, moving, mode = 1) {
  // on a machine gun standing in the level (enemies/mgman.js): its belt never runs out, but it can overheat
  const on = e.mgOn ? e.mgMt : null, w = on ? on.def.weapon : e.weapon;
  if (on ? on.hot : e.reloading || e.ammo <= 0) { e.shootT = 0.3; return; }   // empty, mid-reload or too hot: no shot
  shoutFrom(e, ['Feuer!', 'Halt!', 'Hier!'][(Math.random() * 3) | 0], 0.3);
  e.burstMode = mode;
  const rof = e.sk.rof * (e.covering ? SK.coverFireGap : 1);   // a higher rating fires more often; covering a flanker, more often still
  const mg = w === 'mg42' || w === 'mg34';
  if (w === 'mp40' || w === 'stg44' || mg) {
    // a long burst: the rounds are fired by tickBurst over the length of the burst sound, then a short pause (the StG 44 and the MGs:
    // their own round gap and harder hits; an MG's burst runs F.mgBurstT s, at most what is left in its drum)
    const stg = w === 'stg44', gap = mg ? F.mgBurstGap[w] : stg ? F.stgBurstGap : BURST_GAP;
    const len = heardFrom(e, () => SFX.eburst(dist, w, e.snd, mg ? Math.min(rnd(F.mgBurstT), on ? 9 : e.ammo * gap) : 0));
    e.burstGap = gap; e.burstDmg = mg ? F.mgBurstDmg : stg ? F.stgBurstDmg : F.burstDmg;
    e.burstLeft = len ? Math.max(6, Math.round(len / gap)) : 10; e.burstT = 0; e.burstMoving = moving;
    if (!len) heardFrom(e, () => SFX.eshot(dist, w, e.snd));
    e.shootT = e.burstLeft * gap + rnd(F.burstPause) * rof;
    return;
  }
  // aimed single shot: the Kar98 (bolt cycle between shots) or the Luger (quicker, a little less accurate, lighter hits)
  const pistol = e.weapon === 'luger';
  e.shootT = rnd(pistol ? F.pistolGap : F.rifleGap) * rof; roundFired(e);
  e.flash = 0.075; randomizeFlash(e.flashM);
  heardFrom(e, () => SFX.eshot(dist, e.weapon, e.snd));   // from outside the player's building: muffled
  const pm = pistol ? F.pistolHitMult : 1;
  if ((mode === 1 || nearSpot(e)) && !lineOfFire(e)) return;   // a wall or a shut door between: the round stops in it (sight.js)
  if (mode === 1 ? Math.random() < hitChance(e, dist, moving) * pm : mode === 3 && nearSpot(e) && Math.random() < hitChance(e, dist, moving, false) * pm * (e.sk.blindHit ?? F.blindHitMult)) hurtPlayer(rnd(pistol ? F.pistolDmg : F.rifleDmg) * coverDmg(e), e.x, e.z);
  else if ((mode === 1 || nearSpot(e)) && Math.random() < 0.6) nearMiss(e);
}
// advances an MP40 or StG 44 burst: one round (muzzle flash and a small chance to hit) every e.burstGap seconds
export function tickBurst(e, dt, dist) {
  e.burstT -= dt;
  while (e.burstLeft > 0 && e.burstT <= 0) {
    const on = e.mgOn ? e.mgMt : null;   // on a placed machine gun (enemies/mgman.js): no magazine, the barrel heats instead
    if (on ? on.hot : e.ammo <= 0) { e.burstLeft = 0; break; }   // magazine empty (he reloads) or the barrel too hot: the burst stops
    e.burstLeft--; e.burstT += e.burstGap || BURST_GAP;
    if (on) heatMount(on); else roundFired(e);
    if (on || /^mg/.test(e.weapon)) markLoud(e.x, e.z, 'mg');   // a machine gun firing: soldiers round him hear the player less (hearing.js)
    e.flash = 0.05; randomizeFlash(e.flashM);
    const m = e.burstMode;
    // a wall or a shut door between (the player has stepped behind one, or shut it, mid-burst): the round stops in it
    // (aimed: seen is not enough, a gap round a door or the cover may show only part of him; the round needs a clear line to his head or chest)
    if (m === 1 ? !e.los || !lineOfFire(e) : nearSpot(e) && !lineOfFire(e)) continue;
    if (m === 1 ? Math.random() < hitChance(e, dist, e.burstMoving) * F.burstHitMult * (on ? EMG.hitMult : 1) : m === 3 && nearSpot(e) && Math.random() < hitChance(e, dist, e.burstMoving, false) * F.burstHitMult * (e.sk.blindHit ?? F.blindHitMult)) hurtPlayer(rnd(e.burstDmg || F.burstDmg) * coverDmg(e), e.x, e.z);
    else if ((m === 1 || nearSpot(e)) && Math.random() < 0.08) nearMiss(e);
  }
}
