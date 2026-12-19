// Using the machine guns standing in the level (world/mg.js; MG in core/config.js). F on one: the player gets on it (S.mg): he stays
// behind it, the view turning about the bipod's hinge within MG.mount's arc, and fires its viewmodel (weapons/guns.js) with endless
// rounds; F again: off, back to what he held. Holding F (MG.take.holdT): the gun is taken and carried as a weapon of his own (a loaded
// belt drum and MG.take.reserve rounds more), gone from its place until the level restarts. Firing a gun on its bipod heats the barrel
// (MG.overheat): full, it will not fire until it has cooled. Carried, it does not overheat.
import { V3, clamp } from '../core/util.js';
import { MG } from '../core/config.js';
import { S, player, keys } from '../core/state.js';
import { WEAPONS, gun, setWeapon, nextOwned } from '../weapons/guns.js';
import { mounts, showMount, resetMounts, heatMount, coolMounts } from '../world/mg.js';
import { resolve } from './collide.js';
import { SFX } from '../audio/audio.js';

let hold = null;   // F held on a gun: { mt, t }
const D = new V3(), U = new V3();
const weaponOf = mt => WEAPONS.findIndex(w => w.id === mt.def.weapon);

// F pressed on a gun (player/interact.js): a tap gets on or off it, a hold takes it (updateMG)
export function pressMG(mt) { hold = { mt, t: 0 }; }
// the player stands behind the gun (MG.useFrom): at least behind m back from its feet, within cone rad of straight behind it
export function behindMG(mt) {
  const mx = -Math.sin(mt.yaw), mz = -Math.cos(mt.yaw), bx = player.x - mt.hinge.x, bz = player.z - mt.hinge.z;
  const back = -(bx * mx + bz * mz), side = Math.abs(bx * mz - bz * mx);
  return back > MG.useFrom.behind && Math.atan2(side, back) < MG.useFrom.cone;
}
// the hold bar's fill 0..1 (ui/hud.js), or -1: shown once F has been held MG.take.barAfter s (a tap shows none)
export function mgHoldFill() {
  const T = MG.take;
  return hold && hold.t > T.barAfter ? clamp((hold.t - T.barAfter) / (T.holdT - T.barAfter), 0, 1) : -1;
}

// once per frame in play
export function updateMG(dt) {
  coolMounts(dt);
  if (!hold) return;
  const mt = hold.mt;
  if (S.mg !== mt && mt.user && mt.user.mgOn) { hold = null; return; }   // a soldier got on it first (enemies/mgman.js)
  if (!keys.KeyF) { hold = null; if (S.mg === mt) leaveMG(); else if (!mt.taken && !S.mg) mountMG(mt); }
  else if ((hold.t += dt) >= MG.take.holdT) { hold = null; takeMG(mt); }
}

function mountMG(mt) {
  const wi = weaponOf(mt), w = WEAPONS[wi];
  mt.prevW = gun.w; mt.saved = { owned: w.owned, ammo: w.ammo, reserve: w.reserve };   // what he carries of that gun, back when he gets off
  w.owned = true; w.ammo = w.mag;
  // the eye behind the hinge as the viewmodel's aimed place has it: back along the aim, up across it (gun space, the MGs are 1:1)
  mt.back = w.adsZ + mt.hingeGS.z; mt.up = -(w.adsY + mt.hingeGS.y);
  S.mg = mt; showMount(mt, false);
  setWeapon(wi); gun.cool = 0.25;
  S.wantW = S.pickW = -1; S.fireHeld = false;
  player.yaw = mt.yaw; player.pitch = 0; player.lean = player.leanVel = 0;
  SFX.click(0, 1600);
}

export function leaveMG() {
  const mt = S.mg;
  if (!mt) return;
  const w = WEAPONS[weaponOf(mt)];
  Object.assign(w, mt.saved);
  S.mg = null; showMount(mt, true);
  setWeapon(WEAPONS[mt.prevW] && WEAPONS[mt.prevW].owned ? mt.prevW : nextOwned(mt.prevW));
  S.fireHeld = false;
  resolve(player);   // stepping back off it: out of any wall
  SFX.click(0, 1400);
}

function takeMG(mt) {
  if (S.mg === mt) leaveMG();
  mt.taken = true; showMount(mt, false);
  const wi = weaponOf(mt), w = WEAPONS[wi];
  // one he has not got yet: loaded; either way MG.take.reserve rounds more in reserve (up to max: two spare drums)
  if (!w.owned) { w.owned = true; w.ammo = w.mag; w.reserve = 0; }
  w.dropped = false;
  w.reserve = Math.min(w.max, w.reserve + MG.take.reserve);
  if (gun.w === wi) S.pickW = -1; else S.pickW = wi;   // into his hands once the gun in them is idle (player/update.js)
  S.pickMsg = w.name + '  taken'; S.pickT = 2.5;
  SFX.ammoPickup(S.time);
}

// on the gun: the view kept within its arc (after look and recoil, player/update.js)
export function mgLook() {
  const mt = S.mg, M = MG.mount;
  let d = player.yaw - mt.yaw; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
  player.yaw = mt.yaw + clamp(d, -M.yaw, M.yaw);
  player.pitch = clamp(player.pitch, -M.pitchDown, M.pitchUp);
}
// the eye on the gun: the hinge, back along the aim and up across it (mt.back, mt.up, set when he got on)
export function mgEye(out) {
  const mt = S.mg, cp = Math.cos(player.pitch), sp = Math.sin(player.pitch), sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  D.set(-sy * cp, sp, -cy * cp); U.set(sy * sp, cp, cy * sp);
  return out.copy(mt.hinge).addScaledVector(D, mt.back).addScaledVector(U, mt.up);   // (back < 0: behind the hinge)
}
// on the gun: his body where the eye is, standing on the floor behind it, as low as the eye (enemies see and aim at him there)
const E = new V3();
export function mgPlace() {
  const e = mgEye(E);
  player.x = e.x; player.z = e.z; player.y = S.mg.floor; player.vy = 0;
  player.crouch = clamp((1.68 - (e.y - player.y)) / 0.63, 0, 1);
}

// ---- the barrel's heat (MG.overheat, world/mg.js), on the bipod only: the gun he is on
export const mgHeat = () => S.mg ? S.mg.heat || 0 : 0;
export const mgHot = () => !!(S.mg && S.mg.hot);
export function heatShot() { if (S.mg && heatMount(S.mg)) { S.fireHeld = false; SFX.click(0, 900); } }
const coldAll = () => { for (const h of mounts) { h.heat = 0; h.hot = false; } };

// a run starting over: every gun back at its place, nobody on one (session.js)
export function resetMG() { hold = null; S.mg = null; resetMounts(); coldAll(); }
// a save: the guns taken; restoring one puts them away again (save.js)
export const mgSnapshot = () => mounts.map(mt => mt.taken);
export function restoreMG(st) {
  hold = null; S.mg = null; resetMounts();
  mounts.forEach((mt, i) => { mt.taken = !!(st && st[i]); showMount(mt, true); });
}
