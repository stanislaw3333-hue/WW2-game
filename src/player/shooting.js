// Firing and reloading: spread, hit resolution against enemies, targets and the level, and the gunfire alert.
import * as THREE from 'three';
import { V3, lerp, clamp } from '../core/util.js';
import { FIRE, ENEMY, ENEMY_SUPPRESS, AIM_PUNCH, RECOIL, K98_SINGLE, K98_RELOAD_COCK_T, HIP_SPREAD as HS, MG, RAYGUN } from '../core/config.js';
import { S, enemies, enemyParts, player } from '../core/state.js';
import { castShootables } from '../world/raygrid.js';
import { scene, camera } from '../render/renderer.js';
import { M } from '../render/materials.js';
import { SFX } from '../audio/audio.js';
import { G, gun, curW, setFlashFrame, FLASH_FRAMES } from '../weapons/guns.js';
import { hitEnemy, suppressEnemy } from '../enemies/combat.js';
import { gunNoise, reloadNoise } from '../enemies/hearing.js';
import { spawnParts, placeDecal } from '../effects/fx.js';
import { sparkJet, sparkBurst } from '../effects/sparks.js';
import { heatShot } from './mg.js';

const ray = new THREE.Raycaster(); ray.far = 200; ray.layers.enableAll();   // fog-culled meshes (world/cull.js) are still hit
const tmpN = new V3(), tmpP = new V3(), tmpH = new V3(), tmpM = new V3(), tmpD = new V3();

export function fire() {
  const w = curW(), m = w.m;
  const sinceShot = S.time - S.lastShotT;   // taken before this shot sets it
  // full-auto burst: rounds since the last pause (RECOIL.burstGap); control drops as it grows
  S.burstN = w.auto && sinceShot < RECOIL.burstGap ? S.burstN + 1 : 0;
  const isRay = w.kind === 'ray';   // the dev ray gun: no spread, no recoil, no brass, no flash (sparks from its muzzle instead)
  if (!S.god && !S.mg && !w.endless) w.ammo--;   // godmode, on a machine gun's bipod (player/mg.js) or the ray gun: endless rounds
  if (S.mg) heatShot();   // on its bipod the barrel heats (MG.overheat)
  gun.flash = isRay ? 0 : w.auto ? 0.05 : 0.075; S.lastShotT = S.time;
  if (isRay) {
    gun.cool = w.cooldown; gun.kick = Math.min(1, gun.kick + 0.5);   // the gun kicks in the hand; the view stays still
    if (!SFX.autoFireReady(w.id)) SFX.smg(w.id);   // fallback only: the held-trigger loop plays its sound otherwise
  } else if (w.auto) {
    gun.cool = w.cooldown || FIRE.autoCooldown; gun.kick = Math.min(1, gun.kick + 0.55); gun.camKick = Math.max(gun.camKick, 0.5); gun.boltT = 0.1;
    G.brass.visible = true; G.brassLife = 0.4; G.brass.scale.setScalar(0.4); G.brass.position.copy(m.root.position).add(tmpP.set(0.03, 0.04, -0.1)); G.brassV.set(0.9 + Math.random() * 0.5, 1.1, 0.1);
    if (!SFX.autoFireReady(w.id)) SFX.smg(w.id);   // fallback only: the held-trigger loop plays the gun's firing sound otherwise
  } else if (w.kind === 'pistol') {
    // semi-automatic: no fire state, the next click fires once the cooldown has run; the toggle snaps up and the case flies out of the top
    gun.cool = FIRE.pistolCooldown; gun.kick = 1; gun.camKick = 0.6; gun.boltT = FIRE.pistolToggleT; SFX.pistol();
    G.brass.visible = true; G.brassLife = 0.45; G.brass.scale.setScalar(0.4); G.brass.position.copy(m.root.position).add(tmpP.set(0.01, 0.04, 0.0)); G.brassV.set(0.7 + Math.random() * 0.4, 1.5, 0.2);
  } else { gun.state = 'fire'; gun.t = 0; gun.kick = 1; gun.camKick = 1; SFX.shot(); }
  // recoil the view keeps (RECOIL): kicked up and to one side, part of it settles back (player/update.js applies both);
  // harder from the hip, and in a long full-auto burst it grows and settles back less
  const rc = RECOIL[w.id], burst = rc && rc.burstFull ? Math.min(1, S.burstN / rc.burstFull) : 0;
  // a machine gun: x MG.mount.recoil on its bipod; carried, x MG.carry.recoilStand standing (x 1 crouched)
  const mgK = w.kind !== 'mg' ? 1 : S.mg ? MG.mount.recoil : lerp(MG.carry.recoilStand, 1, player.crouch);
  if (rc) {
    const hip = lerp(RECOIL.hip, 1, gun.ads) * mgK;
    const up = (rc.up[0] + Math.random() * (rc.up[1] - rc.up[0])) * (w.auto ? 1 + gun.heat : 1) * hip * (1 + (rc.burstUp || 0) * burst)
      * (w.auto && S.burstN === 0 ? RECOIL.tap : 1);   // a lone round (tapping the trigger) still kicks
    const side = (Math.random() * 2 - 1) * rc.side * hip * (1 + (rc.burstSide || 0) * burst);
    const keep = lerp(rc.keep, rc.burstKeep ?? rc.keep, burst), keepSide = lerp(rc.keepSide ?? rc.keep, rc.burstKeep ?? rc.keep, burst);
    S.recoilP += up; S.recoilY += side; S.settleP -= up * (1 - keep); S.settleY -= side * (1 - keepSide);
  }
  m.flash.rotation.z = Math.random() * 6.28; m.flash.scale.setScalar(0.8 + Math.random() * 0.5);
  const frame = (Math.random() * FLASH_FRAMES) | 0; setFlashFrame(m.flash, frame); setFlashFrame(m.flash2, frame);
  // hip fire: wider when moving, just after a sprint, in the air; tighter crouched and for the first shot after a pause (HIP_SPREAD)
  const hipK = (1 + HS.move * Math.min(1, player.move) + HS.sprint * (1 - clamp(S.sprintAgo / HS.sprintT, 0, 1)) + (player.air ? HS.air : 0)
    - HS.crouch * player.crouch) * (sinceShot > HS.firstGap ? HS.first : 1);
  const spread = isRay ? 0 : w.kind === 'mg' ? mgSpread(w, rc, burst) : lerp(Math.max(0.2, hipK), 1, gun.ads) * (w.auto ? lerp(FIRE.autoSpreadHip, FIRE.autoSpreadAds, gun.ads) * (1 + gun.heat * FIRE.heatSpread) * (1 + (rc?.burstSpread || 0) * burst)
    : w.kind === 'pistol' ? lerp(FIRE.pistolSpreadHip, FIRE.pistolSpreadAds, gun.ads) : FIRE.rifleSpreadHip * (1 - gun.ads)) + AIM_PUNCH.spread * S.shake * S.shake;   // shaken by a hit: wider
  if (w.auto) gun.heat = Math.min(1, gun.heat + FIRE.heatPerShot);
  gunNoise(w.auto);   // soldiers within earshot (HEARING) become aware
  scene.updateMatrixWorld();
  ray.setFromCamera(new THREE.Vector2((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread), camera);
  const list = castShootables(ray, enemyParts);   // the shootables along the shot (world/raygrid.js) and the soldiers' hit boxes
  let hitE = null, len = ray.far;
  for (const h of list) {
    const ud = h.object.userData;
    if (ud.round && h.uv && Math.hypot(h.uv.x - 0.5, h.uv.y - 0.5) > 0.5) continue;
    len = h.distance;
    tmpN.copy(h.face.normal).transformDirection(h.object.matrixWorld);
    if (tmpN.dot(ray.ray.direction) > 0) tmpN.negate();
    tmpP.copy(h.point).addScaledVector(tmpN, 0.03);
    if (ud.enemy) {
      hitE = ud.enemy; spawnParts(tmpP, tmpN, M.puff, 12);
      let dmg = w.dmg;
      if (w.falloff) { const [n, f, k] = w.falloff; dmg *= 1 - (1 - k) * Math.min(1, Math.max(0, (h.distance - n) / (f - n))); }   // weaker at range
      // a steel helmet: a small-calibre hit on its upper part may glance off (ENEMY.helmetStops / helmetFrom / helmetGlance)
      let glance = false;
      // (never on a soldier who has not noticed the player: a sneak head shot always kills, ENEMY.sneakHeadKill)
      if (ud.part === 'head' && hitE.helmet && ENEMY.helmetStops.includes(w.id) && !(ENEMY.sneakHeadKill && !hitE.alert)) {
        const geo = h.object.geometry.parameters, y = h.object.worldToLocal(tmpH.copy(h.point)).y / geo.height + 0.5;
        glance = y > ENEMY.helmetFrom && Math.random() < ENEMY.helmetGlance;
      }
      hitEnemy(hitE, ud.part, dmg, ud.side, glance);
      break;
    }
    if (ud.item) ud.item.struck = true;   // a thing of the level logic: a fragile one breaks (logic/items.js)
    spawnParts(tmpP, tmpN, ud.wood, w.auto ? 10 : 16);
    placeDecal(tmpP, tmpN);
    (ud.wood ? SFX.wood : SFX.stone)();
    break;
  }
  suppressAlong(ray.ray, len, hitE);
  if (isRay) raySparks(w.m, len, len < ray.far);
}
// the ray gun's sparks (RAYGUN): shot out of its muzzle toward where the round struck (len m along the shot), and a few there. The
// viewmodel is drawn by the gun camera, which sits at the eye facing the same way: its muzzle in the world is the same point off the eye
function raySparks(m, len, hit) {
  m.root.updateMatrixWorld(true); m.flash.getWorldPosition(tmpM);
  tmpM.applyQuaternion(camera.quaternion).add(camera.position);
  tmpD.copy(ray.ray.origin).addScaledVector(ray.ray.direction, Math.min(len, 60)).sub(tmpM).normalize();
  sparkJet(tmpM, tmpD, RAYGUN.n, RAYGUN);
  if (hit) sparkBurst(tmpP, RAYGUN.hit);
}
// a machine gun's spread (MG): on its bipod tight, wider as it heats; carried, only crouched and still is it any use
function mgSpread(w, rc, burst) {
  const heat = 1 + gun.heat * (S.mg ? MG.mount.heat : MG.carry.heat), C = MG.carry;
  const s = S.mg ? lerp(MG.mount.spreadHip, MG.mount.spreadAds, gun.ads) * heat
    : lerp(C.spreadHip, C.spreadAds, gun.ads) * (lerp(C.stand, 1, player.crouch) + C.move * Math.min(1, player.move) + (player.air ? C.air : 0))
      * heat * (1 + (rc?.burstSpread || 0) * burst);
  return s + AIM_PUNCH.spread * S.shake * S.shake;   // shaken by a hit: wider
}
// suppression: every other living soldier whose chest is within ENEMY_SUPPRESS.radius of the round's path (up to where it struck)
function suppressAlong(r, len, hitE) {
  for (const e of enemies) {
    if (!e.alive || e === hitE) continue;
    tmpP.set(e.x, (e.eye || 1.6) - 0.35, e.z).sub(r.origin);
    const t = Math.max(0, Math.min(len, tmpP.dot(r.direction)));
    const d = tmpP.addScaledVector(r.direction, -t).length();
    if (d < ENEMY_SUPPRESS.radius) suppressEnemy(e, d);
  }
}
// pull the pin and start the throw: the grenade leaves the hand at its release frame (update.js), the next one is readied after
export function startThrow() {
  const w = curW();
  if (!S.god) w.ammo--;   // godmode: infinite grenades
  gun.state = 'throw'; gun.t = 0; gun.thrown = false; S.lastShotT = S.time;
  SFX.click(0, 1400);
}
export function tryReload() {
  const w = curW();
  if (S.mg || w.kind === 'grenade' || gun.state !== 'idle' || w.ammo >= w.mag || w.reserve <= 0) return;
  // Kar98: rounds left in the magazine -> the missing ones go in one at a time (gun.rounds of them), an empty one takes the whole clip
  // (rounds 0); closeT = when the bolt goes forward, which the reload sound's second part follows
  gun.rounds = w.id === 'k98' && w.ammo > 0 ? Math.min(w.mag - w.ammo, w.reserve) : 0;
  gun.closeT = k98CloseT(gun.rounds);
  gun.state = 'reload'; gun.t = 0; SFX.reload(w.id, gun.closeT); reloadNoise();
}
// s into a Kar98 reload when the bolt starts forward: the clip reload's K98_RELOAD_COCK_T, or after the last of n single rounds (K98_SINGLE)
export function k98CloseT(n) {
  return n ? K98_SINGLE.startT + (n - 1) * K98_SINGLE.roundT + 0.67 : K98_RELOAD_COCK_T;
}
