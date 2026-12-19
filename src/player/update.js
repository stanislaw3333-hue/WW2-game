// Per-frame player update: look, movement, weapon state machine, reload and switch animation, and the viewmodel pose.
import { V3, clamp, lerp, sstep, springTo } from '../core/util.js';
import { S, say, player, keys } from '../core/state.js';
import { PLAYER, FIRE, RELOAD, GRENADE, K98_CLIP_IN_T, K98_SINGLE, AIM_PUNCH as AP, AIM_SWAY as SW, RECOIL, HAND_ACTION as HA, LUGER_TOGGLE, RELOAD_POSE as RP, BIG_BLAST, MG, AMMO_DROP } from '../core/config.js';
import { camera } from '../render/renderer.js';
import { SFX } from '../audio/audio.js';
import { G, WEAPONS, gun, curW, lugerToggle, nextOwned } from '../weapons/guns.js';
import { resolve, groundAt, ceilingAt, STEP } from './collide.js';
import { fire, startThrow } from './shooting.js';
import { launchGrenade } from '../effects/grenade.js';
import { Quaternion } from 'three';
import { anchor, restHand, holdHand, swapHands } from './hands.js';
import { startSwing, tickSwing, swingPose } from './melee.js';
import { mgLook, mgEye, mgPlace, mgHot } from './mg.js';
import { surfaceAt } from '../world/surface.js';

// scratch for the viewmodel hands: each hand's own offset and turn at its place (it moves with the part it holds); the axes parts turn about
const OFF = { right: new V3(), left: new V3(), boltHand: new V3(), clipHand: new V3(), cockHand: new V3() };
const TURN = { right: new Quaternion(), left: new Quaternion(), boltHand: new Quaternion(), clipHand: new Quaternion(), cockHand: new Quaternion() };
const AX = new V3(1, 0, 0), AZ = new V3(0, 0, 1), ka = new V3(), ca = new V3();
const CLIP_OFF = new V3(), ROUND_AT = new V3();   // Kar98 reload: the clip fist's offset from its baked place (on the clip or a round), scratch
// a magazine reload's tilt (RELOAD_POSE): tipped right from the start, bumped up as the magazine seats at seatT, back in the shooting
// position before the cocking at cockT. Returns [tilt 0..1, bump 0..1]
function reloadPose(t, seatT, cockT) {
  const tilt = sstep(0, RP.inT, t) * (1 - sstep(seatT + 0.02, cockT - RP.backBy, t));
  const bump = sstep(seatT - RP.bumpT[0], seatT, t) * (1 - sstep(seatT, seatT + RP.bumpT[1], t));
  return [tilt, bump];
}
const leanP = { x: 0, y: 0, z: 0 };   // leaning: where the head would go, pushed out of walls (camera, below)
// the hands of gm on one side: grip hand `side` and its action hands `keys`. With no travel on, the grip hand is drawn at its place
// (+ OFF, turned by TURN) and the action hands are hidden; while hand a travels to hand b (u 0..1) those two are on their way, each
// heading for its own place + OFF, turned by TURN, and the others are hidden. The caller sets OFF and TURN of every key it names, every frame.
function poseHands(gm, side, keys, a, b, u) {
  for (const k of [side, ...keys]) {
    if (k === a || k === b) continue;
    if (k === side && !a) holdHand(gm[k], OFF[k], TURN[k]); else restHand(gm[k], false);
  }
  if (a && b) swapHands(gm[a], gm[b], u, OFF[a], OFF[b], TURN[a], TURN[b]);
}

// the surface under the player for his footsteps (world/surface.js: the level's `footsteps` entries)
const stepSurface = () => surfaceAt(player.x, player.y, player.z);

function boltCycle(u) { // u 0..1 -> [rotation 0..1, pulled back 0..1]
  return [sstep(0, 0.22, u) - sstep(0.78, 1, u), sstep(0.22, 0.45, u) - sstep(0.55, 0.78, u)];
}
export function update(dt) {
  S.time += dt;
  // look
  const sens = PLAYER.mouseSens * lerp(1, PLAYER.adsSensMult, gun.ads);
  player.yaw -= S.mdx * sens; player.pitch = clamp(player.pitch - S.mdy * sens, -1.35, 1.35);
  const turn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
  player.yaw += turn * 1.9 * dt;
  gun.swayX = lerp(gun.swayX, clamp(S.mdx * 0.0006 + turn * -0.012, -0.03, 0.03), 1 - Math.exp(-dt * 9));
  gun.swayY = lerp(gun.swayY, clamp(S.mdy * 0.0006, -0.03, 0.03), 1 - Math.exp(-dt * 9));
  S.mdx = S.mdy = 0;
  // aim knocked by a hit (AIM_PUNCH, enemies/combat.js punchAim): the knock lands over a few frames, the wobble fades
  const pk = 1 - Math.exp(-dt * AP.snap);
  player.pitch = clamp(player.pitch + S.punchP * pk, -1.35, 1.35); player.yaw += S.punchY * pk; S.punchP *= 1 - pk; S.punchY *= 1 - pk;
  S.shake = Math.max(0, S.shake - dt / AP.shakeT);
  S.quake = Math.max(0, S.quake - dt / BIG_BLAST.quakeT);   // a big explosion's shake fades (effects/grenade.js)
  // recoil (RECOIL, player/shooting.js): the kick lands fast, the part that does not stay settles back slower
  const rk = 1 - Math.exp(-dt * RECOIL.snap), rs = 1 - Math.exp(-dt * RECOIL.settle);
  player.pitch = clamp(player.pitch + S.recoilP * rk + S.settleP * rs, -1.35, 1.35); player.yaw += S.recoilY * rk + S.settleY * rs;
  S.recoilP *= 1 - rk; S.recoilY *= 1 - rk; S.settleP *= 1 - rs; S.settleY *= 1 - rs;
  if (S.mg) mgLook();   // on a machine gun: the view kept within its arc (player/mg.js)
  // move
  // (on a machine gun he does not walk, crouch or lean: his body stays behind it, where the eye is, player/mg.js)
  let mx = S.mg ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), mz = S.mg ? 0 : (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const ml = Math.hypot(mx, mz); if (ml > 0) { mx /= ml; mz /= ml; }
  const crouching = !S.mg && (keys.KeyC || keys.ControlLeft);
  if (S.mg) mgPlace(); else player.crouch = lerp(player.crouch, crouching ? 1 : 0, 1 - Math.exp(-dt * 10));
  const leanIn = S.mg ? 0 : (keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0), LN = PLAYER.lean;   // Q left, E right (PLAYER.lean)
  const sprint = (keys.ShiftLeft || keys.ShiftRight) && mz > 0 && !crouching && gun.ads < 0.3 && !leanIn;
  const speed = (sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed) * lerp(1, 0.5, player.crouch) * lerp(1, 0.6, gun.ads) * lerp(1, LN.moveMult, Math.abs(player.lean))
    * (curW().kind === 'mg' ? MG.carry.speed : 1);   // a machine gun carried is heavy
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
  const ox = player.x, oz = player.z;
  player.x += (-s * mz + c * mx) * speed * dt; player.z += (-c * mz - s * mx) * speed * dt;
  if (!S.mg) resolve(player);
  const moved = Math.hypot(player.x - ox, player.z - oz) / Math.max(dt, 1e-4);
  player.move = lerp(player.move, clamp(moved / 3.3, 0, 1.6), 1 - Math.exp(-dt * 10));
  S.sprintAgo = sprint && moved > 2 ? 0 : S.sprintAgo + dt;
  S.fatigue = clamp(S.fatigue + (sprint && moved > 2 ? SW.fatigueUp : -SW.fatigueDown) * dt, 0, 1);   // sprinting tires him: the sights sway more (AIM_SWAY)
  // height: player.y is the feet's height (there is no jump). The floor under him (groundAt: raised floors, stairs) can rise by up to STEP
  // and he walks up onto it; when it falls away by no more than STEP (down a stair) he stays on it, further and he drops
  const gy = groundAt(player.x, player.z, player.y), wasDown = !player.air;
  player.vy -= PLAYER.gravity * dt; player.y += player.vy * dt;
  if (player.y <= gy || (wasDown && player.vy <= 0 && player.y - gy <= STEP)) { player.y = gy; player.vy = 0; }
  const ceil = ceilingAt(player.x, player.z, player.y);
  if (player.y + 1.8 > ceil) { player.y = Math.max(gy, ceil - 1.8); player.vy = Math.min(player.vy, 0); }
  player.air = player.y > gy + 0.01;
  const pb = player.bob; player.bob += moved * dt * 1.75;
  if (!player.air && moved > 0.5 && Math.floor(pb / Math.PI) !== Math.floor(player.bob / Math.PI)) { player.stepAlt = !player.stepAlt; SFX.step(player.stepAlt, sprint, stepSurface()); }

  // weapon state
  const w = curW();
  gun.t += dt; gun.cool -= dt; gun.heat = Math.max(0, gun.heat - dt * FIRE.heatDecay); gun.boltT = Math.max(0, gun.boltT - dt);
  // out of rounds for it (none loaded, none spare): he drops it and takes up the next weapon he carries (none other: he keeps it). Found
  // again on a body (player/pickup.js) it is carried, but not put in his hands (w.dropped)
  if (gun.state === 'idle' && !S.mg && w.kind !== 'grenade' && w.ammo <= 0 && w.reserve <= 0) {
    const j = nextOwned(gun.w);
    if (j !== gun.w) { w.owned = false; w.dropped = true; S.wantW = j; S.pickW = -1; S.pickMsg = w.name + '  dropped'; S.pickT = AMMO_DROP.msgT; }
  }
  if (S.pickW >= 0 && gun.state === 'idle') { S.wantW = S.pickW; S.pickW = -1; }   // a weapon just picked up (player/pickup.js)
  if (S.wantW >= 0 && !(WEAPONS[S.wantW] && WEAPONS[S.wantW].owned)) S.wantW = -1;   // a weapon he does not carry (applyLoadout)
  if (S.mg) S.wantW = -1;   // on a machine gun: no other weapon until he gets off
  if (S.wantW >= 0) {
    if (gun.state === 'idle' && S.wantW !== gun.w) { gun.state = 'switch'; gun.t = 0; gun.next = S.wantW; gun.swapped = false; S.wantW = -1; }
    else if (gun.state !== 'fire') S.wantW = -1;
  }
  const want = S.adsHeld && gun.state !== 'reload' && gun.state !== 'switch' && gun.state !== 'melee' && !sprint && w.kind !== 'grenade';
  gun.ads = lerp(gun.ads, want ? 1 : 0, 1 - Math.exp(-dt * 12));
  const hot = mgHot();   // on a machine gun's bipod, overheated: it will not fire until cooled (player/mg.js)
  if ((S.firePressed || (w.auto && S.fireHeld)) && gun.state === 'idle' && gun.cool <= 0) {
    if (hot) { if (S.firePressed) SFX.click(0, 900); }
    else if (w.ammo > 0 || S.mg) { if (w.kind === 'grenade') startThrow(); else fire(); }   // (on a machine gun: endless rounds)
    else if (S.firePressed) { SFX.click(0, 3200); say(w.reserve > 0 ? 'PRESS R TO RELOAD' : 'OUT OF AMMO', 2.5); }   // no auto-reload: R does it
  }
  S.firePressed = false;
  // melee (V, player/melee.js): the held weapon swings across to the right; the blow lands part way through
  if (S.meleePressed && gun.state === 'idle' && !S.mg) startSwing();
  S.meleePressed = false;
  if (gun.state === 'melee') tickSwing();
  // automatic fire sound runs while the trigger is held and the gun can actually fire
  SFX.autoFire(w.auto && S.fireHeld && gun.state === 'idle' && !hot && (w.ammo > 0 || !!S.mg), w.id);
  let rot = 0, back = 0, cyc = 0, low = 0, rTilt = 0, rBump = 0, mDrop = 0, mRise = 0, mSwap = false, clipOn = false, clipY = 0, thr = 0, whip = 0, tog = 0;
  // hands: hand key ha travels to hand key hb (hu 0..1; none when ha is ''); roundOn = a single Kar98 round under the clip fist,
  // lDown = the left hand down with the magazines, pull = the cocking knob held back, togHand = the toggle where the hand holds it, away = the hand dropping away
  let ha = '', hb = '', hu = 0, roundOn = false, lDown = 0, pull = 0, togHand = 0, away = 0, cov = 0;
  CLIP_OFF.set(0, 0, 0);
  if (gun.state === 'switch') {
    const t = gun.t;
    low = t < 0.26 ? sstep(0, 0.24, t) : 1 - sstep(0.28, 0.52, t);
    if (!gun.swapped && t >= 0.26) { gun.swapped = true; gun.w = gun.next; WEAPONS.forEach((x, i) => { x.m.root.visible = i === gun.w; }); }
    if (t > 0.52) gun.state = 'idle';
  } else if (gun.state === 'throw') {
    // stielhandgranate: wind back, whip forward, let go at the release frame, then the next grenade is readied from reserve
    const t = gun.t;
    // slow raise (thr: 1 = arm up and back), then the swing forward (whip: 1 = arm out in front); the grenade leaves just as the arm starts to come down, and the short swing ends soon after
    const swing = sstep(GRENADE.windT, GRENADE.windT + GRENADE.swingT, t);
    thr = sstep(0, GRENADE.windT, t) * (1 - swing);
    whip = swing * (1 - sstep(GRENADE.throwT - 0.3, GRENADE.throwT, t));
    if (!gun.thrown && t >= GRENADE.releaseT) { gun.thrown = true; launchGrenade(); SFX.grenadeThrow(); }
    if (t >= GRENADE.throwT) { gun.state = 'idle'; const n = Math.min(w.mag - w.ammo, w.reserve); w.ammo += n; w.reserve -= n; }
  } else if (w.kind === 'pistol') {
    // Luger: the toggle snaps up on each shot and stays up on an empty magazine
    tog = Math.max(w.ammo === 0 ? 1 : 0, gun.boltT / FIRE.pistolToggleT);
    if (gun.state === 'reload') {
      const t = gun.t, p = t - dt, R = RELOAD.luger;
      if (p <= 1e-6) gun.open = w.ammo === 0;   // reloading an empty gun: the toggle stays up until it is cocked
      [rTilt, rBump] = reloadPose(t, R.refillT, R.cockT);
      if (p < R.magT && t >= R.magT) SFX.pistolMag();
      // old magazine slides out of the grip, the left hand brings the fresh one up into it
      // timed to the clip: it drops on the out click, seats on the in click (refillT)
      mDrop = sstep(R.magT + 0.15, R.magT + 0.45, t); mSwap = t >= R.magT + 0.5; mRise = sstep(R.magT + 0.6, R.refillT, t);
      if (p < R.refillT && t >= R.refillT) { const n = Math.min(w.mag - w.ammo, w.reserve); w.ammo += n; w.reserve -= n; }
      if (p < R.cockT && t >= R.cockT) SFX.pistolCock();
      // cocking: the knee is pulled up into the triangle (or is already up), let go, and it snaps back flat, on the clip's two sounds
      tog = Math.max(t < R.cockT && gun.open ? 1 : 0, sstep(R.cockT, R.cockT + 0.15, t) - sstep(R.cockT + 0.34, R.cockT + 0.42, t));
      // left hand: from the seated magazine up to the toggle, closing over its knobs palm down (the cock hand); it pulls the knee up,
      // lets go (the hand stays up as the toggle snaps shut) and drops away out of sight before the reload ends
      ha = 'left'; hb = 'cockHand'; hu = sstep(R.refillT + 0.02, R.cockT - 0.03, t);
      togHand = t < R.cockT + 0.34 ? tog : 1;
      away = sstep(R.cockT + 0.45, R.endT - 0.05, t);
      if (t > R.endT) gun.state = 'idle';
    }
  } else if (w.kind === 'ray') {
    // the ray gun (dev weapon): no moving parts, no reload
  } else if (w.kind === 'mg') {
    // MG 42 / MG 34 carried (RELOAD.mg): tipped over as the autos; the feed cover flips up, the empty drum drops away with the left hand
    // and a full one comes up and hooks on, the cover slams shut, then the right fist pulls the cocking handle back and lets it go
    if (gun.state === 'reload') {
      const t = gun.t, p = t - dt, R = RELOAD.mg;
      [rTilt, rBump] = reloadPose(t, R.refillT, R.pullT[0]);
      cov = sstep(R.coverOpen[0], R.coverOpen[1], t) * (1 - sstep(R.coverShut[0], R.coverShut[1], t));
      mDrop = sstep(R.dropT[0], R.dropT[1], t); mRise = sstep(R.riseT[0], R.riseT[1], t); mSwap = t >= R.riseT[0];
      if (p < R.refillT && t >= R.refillT) { const n = Math.min(w.mag - w.ammo, w.reserve); w.ammo += n; w.reserve -= n; }
      lDown = mDrop * (1 - mRise);
      ha = 'right'; hb = 'boltHand'; hu = sstep(R.pullT[0] - 0.24, R.pullT[0] - 0.06, t) - sstep(R.chargeT + 0.05, R.chargeT + 0.23, t);
      pull = t < R.chargeT ? sstep(R.pullT[0], R.pullT[1], t) : 0;
      if (t > R.endT) gun.state = 'idle';
    }
  } else if (!w.auto) {
    if (gun.state === 'fire') {
      const u = clamp((gun.t - 0.3) / 0.85, 0, 1); [rot, back] = boltCycle(u); cyc = Math.sin(u * Math.PI);
      // the right hand leaves the grip for the bolt knob (closing round it palm up: the bolt hand), works the bolt and goes back
      ha = 'right'; hb = 'boltHand'; hu = sstep(0.18, 0.3, gun.t) - sstep(1.1, 1.19, gun.t);
      const p = gun.t - dt;
      if (p < 0.32 && gun.t >= 0.32) SFX.bolt();
      if (p < 0.5 && gun.t >= 0.5) { G.brass.visible = true; G.brassLife = 0.5; G.brass.scale.setScalar(1); G.brass.position.copy(w.m.root.position).add(new V3(0.03, 0.06, 0.05)); G.brassV.set(0.9 + Math.random() * 0.4, 1.3, 0.2); }
      if (gun.t > FIRE.rifleCycleT) gun.state = 'idle';
    } else if (gun.state === 'reload') {
      // n = rounds pressed in one at a time (0: the whole stripper clip, the magazine was empty); Tb = the bolt starts forward
      // (player/shooting.js tryReload). The reload sample (started there) carries the bolt sounds, its second part at Tb.
      const t = gun.t, p = t - dt, n = gun.rounds, Tb = gun.closeT;
      low = sstep(0, 0.35, t) - sstep(Tb + 0.55, Tb + 0.9, t);
      rot = sstep(0.35, 0.5, t) - sstep(Tb + 0.2, Tb + 0.35, t); back = sstep(0.5, 0.7, t) - sstep(Tb, Tb + 0.2, t);
      // right hand: grip -> bolt knob, palm up (opens the bolt) -> over the receiver, palm down, bringing the stripper clip or the rounds
      // (presses them down) -> bolt knob (shuts the bolt) -> grip
      if (t < 0.7) { ha = 'right'; hb = 'boltHand'; hu = sstep(0.15, 0.33, t); }
      else if (t < Tb - 0.35) { ha = 'boltHand'; hb = 'clipHand'; hu = sstep(0.7, 0.79, t); }
      else if (t < Tb + 0.37) { ha = 'clipHand'; hb = 'boltHand'; hu = sstep(Tb - 0.35, Tb - 0.15, t); }
      else { ha = 'boltHand'; hb = 'right'; hu = sstep(Tb + 0.37, Tb + 0.55, t); }
      if (!n) {
        if (p < RELOAD.k98.refillT && t >= RELOAD.k98.refillT) { const k = Math.min(w.mag - w.ammo, w.reserve); w.ammo += k; w.reserve -= k; }
        if (p < K98_CLIP_IN_T && t >= K98_CLIP_IN_T) SFX.clipIn();
        // stripper clip: it comes in under the fist as the fist takes over, is pressed down onto the open receiver, the rounds drop in,
        // the fist lifts off and the clip is discarded
        clipOn = t > 0.745 && t < 1.38;
        clipY = 0.13 - sstep(0.79, 1.08, t) * 0.083;
        CLIP_OFF.set(0, clipY - 0.13 + sstep(1.2, 1.38, t) * 0.025, 0);
      } else {
        // one round at a time (K98_SINGLE): each cycle the fist brings a round in over the open receiver (the first straight from the
        // bolt knob, the others from down by his belt), presses it down into the magazine (one more round in) and goes back for the next;
        // after the last it lifts a little and goes to the bolt
        const K = K98_SINGLE, i = clamp(Math.floor((t - K.startT) / K.roundT), 0, n - 1), tau = t - K.startT - i * K.roundT, last = i === n - 1;
        const a = i === 0 ? 1 : sstep(0, 0.14, tau), pr = sstep(0.16, 0.28, tau), aw = last ? 0 : sstep(0.32, K.roundT, tau);
        // over the receiver the round's top is 0.023 below where the fist was baked (the top of the stripper clip), pressed in 0.022 lower
        const oy = -0.023 - 0.022 * pr + (last ? sstep(0.3, 0.42, tau) * 0.02 : 0);
        CLIP_OFF.fromArray(HA.k98Fetch).lerp(ROUND_AT.set(0, oy, 0), a).lerp(ROUND_AT.fromArray(HA.k98Fetch), aw);
        roundOn = tau < 0.28 && (i > 0 || t > 0.745);
        if (tau - dt < 0.28 && tau >= 0.28 && w.reserve > 0 && w.ammo < w.mag) { w.ammo++; w.reserve--; SFX.roundIn(); }
      }
      if (t > Tb + 0.9) gun.state = 'idle';
    }
  } else {
    // MP40 and StG 44: the cocking handle slides back on each round; the same magazine swap, timed by RELOAD[id]
    back = gun.boltT / 0.1;
    if (gun.state === 'reload') {
      const t = gun.t, p = t - dt, R = RELOAD[w.id];
      [rTilt, rBump] = reloadPose(t, R.refillT, R.pullT[0]);
      // magazine swap: old magazine drops out, the fresh one rises into the well, then the bolt is charged
      mDrop = sstep(R.dropT[0], R.dropT[1], t); mRise = sstep(R.riseT[0], R.riseT[1], t); mSwap = t >= R.riseT[0];   // the fresh magazine stays in until the reload ends (then the rest one is back at its place)
      if (p < R.refillT && t >= R.refillT) { const n = Math.min(w.mag - w.ammo, w.reserve); w.ammo += n; w.reserve -= n; }
      // left hand: down with the old magazine, back up with the fresh one, then to the cocking knob (a fist, palm up: the cock hand),
      // pulls it back on the cocking sound (pullT), lets go at chargeT (the bolt snaps forward) and goes back to the magazine housing
      lDown = mDrop * (1 - mRise);
      ha = 'left'; hb = 'cockHand'; hu = sstep(R.pullT[0] - 0.24, R.pullT[0] - 0.06, t) - sstep(R.chargeT + 0.05, R.chargeT + 0.23, t);
      pull = t < R.chargeT ? sstep(R.pullT[0], R.pullT[1], t) : 1;
      if (t < R.chargeT) back = Math.max(back, pull);
      if (p < R.chargeT && t >= R.chargeT) gun.boltT = 0.1;
      if (t > R.endT) gun.state = 'idle';
    }
  }
  const cw = curW(), gm = cw.m;
  gun.kick = Math.max(0, gun.kick - dt * (cw.auto ? 9 : 6.5)); gun.camKick = Math.max(0, gun.camKick - dt * 5); gun.flash -= dt;
  const k = gun.kick * gun.kick, a = gun.ads, mv = player.move * (1 - a * 0.85);
  const hp = S.mg && cw.mount ? cw.mount : cw.hip;   // on a machine gun: the gun in front of him, not at his hip
  const bx = Math.cos(player.bob) * 0.009 * mv, by = -Math.abs(Math.sin(player.bob)) * 0.01 * mv;
  const breathe = Math.sin(S.time * 1.4) * 0.0025 * (1 - a * 0.6);
  gm.root.position.set(
    lerp(hp[0], 0, a) + bx + gun.swayX * (1 - a * 0.7) + cyc * 0.01,
    lerp(hp[1], cw.adsY, a) + by + breathe + gun.swayY * (1 - a * 0.7) - cyc * 0.018 - low * 0.05 - rTilt * RP.dip + rBump * RP.bump - (sprint ? 0.03 : 0) * (1 - a),
    lerp(hp[2], cw.adsZ, a) + k * cw.kz);
  gm.root.rotation.set(lerp(0.035, 0, a) + k * cw.kr - low * 0.25 - rTilt * RP.pitch + rBump * RP.bumpPitch + cyc * 0.03, lerp(S.mg ? 0 : cw.hipYaw, 0, a) + gun.swayX * 1.5 + low * 0.2 + rTilt * RP.yaw,
    -cyc * 0.22 + low * 0.3 + rTilt * RP.roll - gun.swayX * 2);
  // aim down sights: the back of the gun is lifted by adsTilt about the muzzle, so the muzzle (the flash point) stays where it is
  const tilt = -(cw.adsTilt || 0) * a;   // negative x turns the +Z (back) end up
  const fy = gm.flash.position.y, fz = gm.flash.position.z, cs = Math.cos(tilt), sn = Math.sin(tilt);
  gm.root.rotation.x += tilt;
  gm.root.position.y += fy - (fy * cs - fz * sn);
  gm.root.position.z += fz - (fy * sn + fz * cs);
  // then the whole gun turns up about the eye by adsAim, putting the front sight on the screen centre
  const pa = (cw.adsAim || 0) * a;
  if (gun.state === 'melee') swingPose(gm.root);
  if (pa) { const py = gm.root.position.y, pz = gm.root.position.z, c2 = Math.cos(pa), s2 = Math.sin(pa); gm.root.position.y = py * c2 - pz * s2; gm.root.position.z = py * s2 + pz * c2; gm.root.rotation.x += pa; }
  if (cw.kind === 'grenade') {
    // overarm throw: the arm is raised high and back on the windup (head tipped back), then swings forward and down over the top through the release
    // the whole viewmodel turns about the bottom of the arm (GRENADE.pivot, in grenade space), like an arm swinging from the shoulder: up and back on the windup, forward on the swing
    const q0 = gm.root.quaternion.clone();
    gm.root.rotation.x += thr * GRENADE.raiseAng - whip * GRENADE.forwardAng; gm.root.rotation.y -= whip * 0.2;
    const pv = new V3(...GRENADE.pivot);
    gm.root.position.add(pv.clone().applyQuaternion(q0)).sub(pv.clone().applyQuaternion(gm.root.quaternion));
    gm.nade.visible = gun.state === 'throw' ? !gun.thrown : w.ammo > 0;   // the grenade in hand; gone once released
  } else if (cw.kind === 'pistol') {
    lugerToggle(gm.toggle, tog);
    // the magazine moves along its own raked axis (down and back, the line of the grip)
    const MY = -0.82, MZ = 0.58, out = 0.2;
    gm.mag.position.set(0, mDrop * out * MY, mDrop * out * MZ); gm.mag.visible = !mSwap;
    gm.magNew.visible = mSwap; gm.magNew.position.set(0, (1 - mRise) * out * MY, (1 - mRise) * out * MZ);
    // the cock hand rides on the toggle knobs: carried round the rear link's frame pin (B) as the knee comes up, turning part of the way
    // with the link, then away. The left hand with the magazine rides in magNew (at its place once the magazine is in)
    const B = gm.toggle.B, th = togHand * LUGER_TOGGLE.lift, c = Math.cos(th), s = Math.sin(th);
    anchor(gm.cockHand, ka); const dy = ka.y - B[1], dz = ka.z - B[2];
    OFF.cockHand.set(HA.lugerAway[0] * away, dy * c - dz * s - dy + HA.lugerAway[1] * away, dy * s + dz * c - dz + HA.lugerAway[2] * away);
    TURN.cockHand.setFromAxisAngle(AX, th * HA.lugerToggleTurn);
    OFF.left.set(0, 0, 0); TURN.left.identity();
    poseHands(gm, 'left', ['cockHand'], ha, hb, hu);
  } else if (cw.kind === 'ray') {
    OFF.right.set(0, 0, 0); TURN.right.identity();   // the ray gun: the right hand on its grip, nothing moves
    poseHands(gm, 'right', [], '', '', 0);
  } else if (cw.kind === 'mg') {
    // the cocking handle back with the fist on it; the cover turned up about its front hinge; the drums down and up as the MP40's
    // magazine, the left hand (under the drum) down and up with it
    gm.bolt.position.z = pull * MG.pull;
    gm.cover.rotation.x = -cov * MG.coverOpen;
    gm.mag.position.set(-mDrop * 0.04, -mDrop * 0.35, 0); gm.mag.rotation.z = mDrop * 0.4; gm.mag.visible = !mSwap;
    gm.magNew.visible = mSwap; gm.magNew.position.y = -0.35 + mRise * 0.35;
    OFF.left.set(-lDown * 0.04, -lDown * 0.35, 0); TURN.left.identity();
    poseHands(gm, 'left', [], '', '', 0);
    OFF.right.set(0, 0, 0); TURN.right.identity(); OFF.boltHand.set(0, 0, pull * MG.pull); TURN.boltHand.identity();
    poseHands(gm, 'right', ['boltHand'], ha, hb, hu);
  } else if (!cw.auto) {
    gm.bolt.rotation.z = rot * 1.45; gm.bolt.position.z = -0.045 + back * 0.085;
    // the bolt fist rides on the knob: carried round the bolt's axis as the handle lifts (turning part of the way with it) and back with the bolt
    const bp = gm.bolt.position, th = rot * 1.45, c = Math.cos(th), s = Math.sin(th);
    anchor(gm.boltHand, ka); const kx = ka.x - bp.x, ky = ka.y - bp.y;
    OFF.boltHand.set(kx * c - ky * s - kx, kx * s + ky * c - ky, back * 0.085);
    TURN.boltHand.setFromAxisAngle(AZ, th * HA.k98BoltTurn);
    OFF.clipHand.copy(CLIP_OFF); TURN.clipHand.identity();   // the clip fist on the top of the clip (baked at clipY 0.13) or of a round
    OFF.right.set(0, 0, 0); TURN.right.identity();
    poseHands(gm, 'right', ['boltHand', 'clipHand'], ha, hb, hu);
    // the clip or the round under the fist (ca = where the fist's anchor is now): on the fist's way in it is carried with the fist,
    // then pressed down with it
    const g = gm.clipHand; anchor(g, ka); ca.copy(ka).applyQuaternion(g.quaternion).add(g.position);
    gm.clip.visible = clipOn; gm.clip.position.set(0, clipY, 0);
    if (clipOn) gm.clip.position.add(ca).sub(ka).sub(OFF.clipHand);
    gm.round.visible = roundOn; gm.round.position.set(ca.x, ca.y - 0.006, ca.z);   // its top under the curled fingers (6 mm radius)
  } else {
    gm.bolt.position.z = back * 0.08;   // the baked bolt (slide) rests at its model position and slides back on each shot
    gm.mag.position.y = -mDrop * 0.35; gm.mag.rotation.x = mDrop * 0.3; gm.mag.visible = !mSwap;
    gm.magNew.visible = mSwap; gm.magNew.position.y = -0.35 + mRise * 0.35;
    // left hand down with the magazines; the cock fist on the cocking knob, back with it while it is pulled
    OFF.left.set(0, -lDown * 0.16, lDown * 0.03); TURN.left.identity();
    OFF.cockHand.set(0, 0, pull * 0.08); TURN.cockHand.identity();
    poseHands(gm, 'left', ['cockHand'], ha, hb, hu);
  }
  // hand tuning (debug/handtune.js, ?test): the action hand being tuned is drawn at its place instead of its grip hand
  const ht = S.handTune && gm[S.handTune];
  if (ht && ht.userData.key !== 'L' && ht.userData.key !== 'R') { restHand(ht); if (gm[ht.userData.side]) gm[ht.userData.side].visible = false; }
  gm.flash.visible = gm.flash2.visible = gun.flash > 0;
  if (G.brassLife > 0) { G.brassLife -= dt; G.brassV.y -= 9 * dt; G.brass.position.addScaledVector(G.brassV, dt); G.brass.rotation.x += dt * 20; G.brass.rotation.z += dt * 13; if (G.brassLife <= 0) G.brass.visible = false; }

  // health: slow recovery once nobody has hit you for a while
  player.hurt = Math.max(0, player.hurt - dt * 2.2);
  if (PLAYER.regenRate > 0 && player.hp < PLAYER.maxHp && S.time - player.lastHit > PLAYER.regenDelay) player.hp = Math.min(PLAYER.maxHp, player.hp + PLAYER.regenRate * dt);
  // hints as you move between the yards
  // objective cycle

  // camera
  // leaning (PLAYER.lean): out to the side on a spring, cut short by a wall that way (the head pushed out of walls as the body is)
  const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);   // the player's right
  const roomTo = s => {   // share of the full lean there is room for on side s (+1 right, -1 left)
    leanP.x = player.x + rx * s * LN.dist; leanP.z = player.z + rz * s * LN.dist; leanP.y = player.y;
    resolve(leanP);
    return clamp(((leanP.x - player.x) * rx + (leanP.z - player.z) * rz) * s / LN.dist, 0, 1);
  };
  springTo(player, 'lean', 'leanVel', S.state === 'play' && leanIn ? leanIn * roomTo(leanIn) : 0, LN.ease, dt, -1, 1);
  const side = Math.sign(player.lean), room = side ? roomTo(side) : 1;
  if (Math.abs(player.lean) > room) { player.lean = side * room; player.leanVel = 0; }   // never into the wall
  const la = Math.abs(player.lean);
  const eye = lerp(1.68, 1.05, player.crouch) + player.y + Math.abs(Math.sin(player.bob)) * 0.045 * player.move - la * LN.drop;
  camera.position.set(player.x + rx * player.lean * LN.dist, eye, player.z + rz * player.lean * LN.dist);
  if (S.mg) mgEye(camera.position);   // on a machine gun: behind it, turning about its bipod (player/mg.js)
  const wob = S.shake * S.shake * AP.wobble;   // the wobble after a hit moves the view, so it moves where shots go too
  // the sights drift while aiming (AIM_SWAY): more when tired, hurt or walking, less crouched; it moves the view, so it moves where shots go
  // a machine gun carried sways far more, standing (MG.carry: only crouched is it steady), and from the hip too; one on its bipod hardly at all
  const mgC = cw.kind === 'mg' && !S.mg, aimK = mgC ? lerp(MG.carry.hipSway, 1, a) : a;
  const sw = aimK * SW.base * (1 + SW.sprint * S.fatigue) * (1 + SW.hurt * (1 - player.hp / PLAYER.maxHp)) * (1 + SW.walk * Math.min(1, player.move)) * lerp(1, SW.crouch, player.crouch)
    * (mgC ? lerp(MG.carry.sway, MG.carry.swayCrouch, player.crouch) : S.mg ? MG.mount.sway : 1);
  const t = S.time, swP = sw * (Math.sin(t * 1.3) + 0.6 * Math.sin(t * 0.71 + 2)) / 1.6, swY = sw * (Math.sin(t * 0.9 + 1) + 0.6 * Math.sin(t * 1.97)) / 1.6;
  camera.rotation.set(player.pitch + gun.camKick * gun.camKick * 0.035 + wob * Math.sin(t * 9.1) + swP, player.yaw + wob * Math.sin(t * 6.7 + 1.3) + swY, Math.cos(player.bob) * 0.004 * player.move - player.lean * LN.roll);
  camera.fov = lerp(62, cw.fov, a);
  if (S.quake > 0) {   // shaken by a big explosion: the view jolts about, fast and uneven, the eye bobs (it does not move where shots go)
    const q = S.quake * S.quake * BIG_BLAST.quake;
    camera.rotation.x += q * (Math.sin(t * 47) + 0.5 * Math.sin(t * 83 + 1)); camera.rotation.y += q * 0.8 * Math.sin(t * 39 + 2); camera.rotation.z += q * 0.6 * Math.sin(t * 31 + 0.5);
    camera.position.y += q * 1.5 * Math.sin(t * 53);
  }
}
