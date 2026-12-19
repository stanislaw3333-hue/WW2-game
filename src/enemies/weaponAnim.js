// Enemy weapon handling, mirroring the player's: the Kar98 cycles its bolt after every shot and both guns reload when empty.
// The body moves through the reload stances in enemies/poses.js (ANIMS); his hands follow the bolt and magazine moved here.
// As the player's hands do, his right fist leaves the grip to work the Kar98's bolt after each shot, and his left fist pulls an
// MP40 / StG 44's cocking knob back after a reload: e.workR / e.workL (0 = the stance's hand .. 1 = on the part) and e.workRp /
// e.workLp (the point, gun-group space, riding with the part), laid over the stance by enemies/soldiers.js currentStance.
import { clamp, sstep } from '../core/util.js';
import { ENEMY_WEAPON, K98_CLIP_IN_T, RELOAD, FIRE, ENEMY_GRIPS } from '../core/config.js';
import { SFX, heardFrom } from '../audio/audio.js';
import { lugerToggle } from '../weapons/guns.js';

export const MAG_RAKE = 0.707;   // Luger magazine: m it moves back (+z in the model) per m it moves down, along the raked grip

function boltCycle(u) { // same curve as the player's bolt: [rotation 0..1, pulled back 0..1]
  return [sstep(0, 0.22, u) - sstep(0.78, 1, u), sstep(0.22, 0.45, u) - sstep(0.55, 0.78, u)];
}
export function resetWeapon(e) {
  e.ammo = ENEMY_WEAPON[e.weapon].mag; e.cyc = -1; e.rel = -1; e.boltT = 0; e.reloading = false;
  e.workR = e.workL = 0; e.workRp = [0, 0, 0]; e.workLp = [0, 0, 0];
  applyParts(e, 0, 0, 0, 0);
}
// a point in the gun model's space (ENEMY_GRIPS, muzzle -z) -> the enemy gun group's (the model is turned round and moved 0.08 m: soldiers.js)
const toGroup = (p, out) => { out[0] = -p[0]; out[1] = p[1]; out[2] = -p[2] + 0.08; return out; };
// automatic weapons (MP40, StG 44, MG 42, MG 34): the cocking handle slides back on each round, the same magazine (belt drum) swap
const isAuto = e => e.weapon === 'mp40' || e.weapon === 'stg44' || e.weapon === 'mg42' || e.weapon === 'mg34';
// moves the visible gun parts: bolt (Kar98: turns and slides; MP40 / StG 44: slides) and the magazine
function applyParts(e, rot, back, magY, magShow) {
  e.boltBack = back; e.magY = magY;   // read by poseEnemy: reload hands follow the bolt and the magazine
  if (e.weapon === 'luger') {
    // back = toggle opening 0..1; the magazine slides along the raked grip (MAG_RAKE m back per m down, in the model's own axes)
    lugerToggle(e.toggle, back);
    e.mag.position.set(0, magY, -magY * MAG_RAKE); e.mag.visible = magShow !== 1;
    return;
  }
  if (!e.bolt) return;
  if (isAuto(e)) {
    e.bolt.position.z = back * 0.08;
    e.mag.position.y = magY; e.mag.visible = magShow !== 1;   // the baked magazine rests at position 0
  } else { e.bolt.rotation.z = rot * 1.45; e.bolt.position.z = -0.045 + back * 0.085; }
}
// called when a round has been fired: the Kar98 starts its between-shot bolt cycle
export function roundFired(e) {
  e.ammo--;
  if (isAuto(e)) e.boltT = 0.1; else if (e.weapon === 'luger') e.boltT = FIRE.pistolToggleT; else e.cyc = 0;
}
export function tickWeapon(e, dt, dist) {
  let rot = 0, back = 0, magY = 0, magHide = 0, cock = 0;
  e.workR = e.workL = 0;
  if (e.weapon === 'k98' && e.cyc >= 0) {
    const p = e.cyc; e.cyc += dt;
    const u = clamp((e.cyc - 0.3) / 0.85, 0, 1); [rot, back] = boltCycle(u);
    if (p < 0.32 && e.cyc >= 0.32) heardFrom(e, () => SFX.ebolt(dist, e.snd));
    // the right fist goes from the grip to the bolt knob (the player's timing), rides with it through the cycle and goes back
    e.workR = sstep(0.18, 0.3, e.cyc) - sstep(1.1, 1.19, e.cyc);
    if (e.cyc > 1.2) e.cyc = -1;
  } else if (e.rel < 0 && (e.ammo <= 0 || e.wantReload)) {
    // empty (or topping up behind cover: e.wantReload, enemies/tactics.js) and the bolt cycle is over: reload (an empty Luger's toggle is up)
    e.rel = 0; e.burstLeft = 0; e.openRel = e.ammo <= 0; e.wantReload = false; heardFrom(e, () => SFX.ereload(e.weapon, dist, e.snd));
  }
  if (e.rel >= 0) {
    const p = e.rel, t = (e.rel += dt), W = ENEMY_WEAPON[e.weapon];
    if (e.weapon === 'k98') {
      rot = sstep(0.35, 0.5, t) - sstep(1.95, 2.1, t); back = sstep(0.5, 0.7, t) - sstep(1.75, 1.95, t);
      if (p < K98_CLIP_IN_T && t >= K98_CLIP_IN_T) heardFrom(e, () => SFX.eclipIn(dist, e.snd));
      if (p < 1.35 && t >= 1.35) e.ammo = W.mag;
    } else if (e.weapon === 'luger') {
      // the player's Luger timing (RELOAD.luger): magazine out on the clip's out click, the fresh one in on the in click, then the toggle cocked
      const R = RELOAD.luger;
      magY = -0.2 * sstep(R.magT + 0.15, R.magT + 0.45, t) + (t >= R.magT + 0.5 ? 0.2 * sstep(R.magT + 0.6, R.refillT, t) : 0);
      magHide = t >= R.magT + 0.45 && t < R.magT + 0.5 ? 1 : 0;
      if (p < R.refillT && t >= R.refillT) e.ammo = W.mag;
      if (p < R.cockT && t >= R.cockT) heardFrom(e, () => SFX.epistolCock(dist, e.snd));
      cock = Math.max(t < R.cockT && e.openRel ? 1 : 0, sstep(R.cockT, R.cockT + 0.15, t) - sstep(R.cockT + 0.34, R.cockT + 0.42, t));
    } else {
      // the player's timing (RELOAD[weapon], on the reload sound): the old magazine drops out, the fresh one rises into the well, then
      // the left fist pulls the cocking knob back and lets go, and the bolt snaps forward
      const R = RELOAD[e.weapon] || RELOAD.stg44;   // the MGs: the StG 44's timing
      magY = -0.3 * sstep(R.dropT[0], R.dropT[1], t) + (t >= R.riseT[0] ? 0.3 * sstep(R.riseT[0], R.riseT[1], t) : 0);
      magHide = t >= R.dropT[1] && t < R.riseT[0] ? 1 : 0;
      if (p < R.refillT && t >= R.refillT) e.ammo = W.mag;
      if (p < R.chargeT && t >= R.chargeT) e.boltT = 0.1;
      const pull = t < R.chargeT ? sstep(R.pullT[0], R.pullT[1], t) : 1;   // the fist stays back once it has let go
      if (t < R.chargeT) cock = pull;
      e.workL = sstep(R.pullT[0] - 0.24, R.pullT[0] - 0.06, t) - sstep(R.chargeT + 0.05, R.chargeT + 0.23, t);
      const G = ENEMY_GRIPS[e.weapon].cock;
      toGroup(G, e.workLp); e.workLp[2] -= pull * 0.08;   // the knob slides back (+z in the model, -z in the gun group)
    }
    e.shootT = Math.max(e.shootT, 0.4);
    if (t > W.reloadT) e.rel = -1;
  }
  e.reloading = e.rel >= 0;
  if (isAuto(e)) { e.boltT = Math.max(0, e.boltT - dt); back = Math.max(e.boltT / 0.1, e.reloading ? cock : 0); }
  if (e.workR > 0) {
    // the Kar98 fist on the knob: the knob point turned about the bolt's axis as the handle lifts and slid back with the bolt
    const G = ENEMY_GRIPS.k98.bolt, px = e.bolt.position.x, py = e.bolt.position.y, th = rot * 1.45, c = Math.cos(th), s = Math.sin(th);
    const kx = G[0] - px, ky = G[1] - py;
    toGroup([px + kx * c - ky * s, py + kx * s + ky * c, G[2] + back * 0.085], e.workRp);
  }
  if (e.weapon === 'luger') {   // toggle: up after each shot, held up on an empty magazine, cocked during the reload
    e.boltT = Math.max(0, e.boltT - dt);
    back = e.reloading ? cock : Math.max(e.ammo <= 0 ? 1 : 0, e.boltT / FIRE.pistolToggleT);
  }
  applyParts(e, rot, back, magY, magHide);
}
