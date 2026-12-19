// Enemy legs: the feet stay planted on the ground while he walks, runs, side-steps, backs off or turns on the spot. Each foot keeps
// the spot it was put down on until its turn to step; the step swings it in an arc to where it should land (ahead of its hip by the
// way he is really moving), so every stride matches his speed and direction and nothing slides. poseEnemy (soldiers.js) lowers the
// hips by e.gait.drop and turns them by e.gait.hipYaw, then gaitLegs() solves both legs onto the feet (two-bone IK, rig.js).
// Kneeling, the grenade kick and a leg flinch blend back to the stance's own leg turns. Tunables: GAIT in enemies/poses.js.
import * as THREE from 'three';
import { clamp, lerp, sstep, angLerp, spring } from '../core/util.js';
import { GAIT as A, EASE } from './poses.js';
import { LEGS, solveLeg, setFootWorld } from './rig.js';
import { footAt } from '../player/collide.js';
import { surfaceAt } from '../world/surface.js';
import { SFX } from '../audio/audio.js';

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const table = (t, v) => {
  if (v <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (v < t[i][0]) return lerp(t[i - 1][1], t[i][1], (v - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
  return t[t.length - 1][1];
};
// did the cycle phase pass s going from a to b (both 0..1, wrapping)?
const crossed = (a, b, s) => (b >= a ? s > a && s <= b : s > a || s <= b);
const foot = () => ({ x: 0, z: 0, y: 0, fy: 0, ty: 0, yaw: 0, lift: 0, pitch: 0, sw: -1, dur: 0, fx: 0, fz: 0, fyaw: 0, tx: 0, tz: 0, liftH: 0, gait: false });
// e.gait: feet [left, right] in world metres (y: the floor or stair tread under the foot, collide.js footAt); ph: step cycle 0..1 (the left foot lifts at 0, the right at 0.5); v: his smoothed
// velocity; drop: how far the hips go down; hipYaw: the hips' turn off his facing; w: how much the legs follow the feet (kneeling: 0)
export function resetGait(e) {
  e.gait = { on: false, init: false, w: 1, feet: [foot(), foot()], ph: 0, moving: false, vx: 0, vz: 0, lx: 0, lz: 0, spd: 0, run: 0, drop: 0, dropVel: 0, hipYaw: 0, hipYawVel: 0 };
}

const H = { x: 0, z: 0, yaw: 0 };
// the spot of foot i (0 left, 1 right) under soldier e right now: world x, z and yaw, into out
function home(e, i, out) {
  const G = e.gait, sx = i ? -1 : 1, mk = sstep(0.1, 0.8, G.spd), ak = e.throwPose ? 0 : e.aim * (1 - mk);
  const yaw = e.yaw + G.hipYaw, lx = sx * lerp(A.width.stand, A.width.move, mk), lz = ak * (i ? -A.aim.back : A.aim.fwd);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.x = e.x + lx * c + lz * s; out.z = e.z - lx * s + lz * c; out.yaw = yaw + sx * A.toeOut + ak * A.aim.yaw;
  return out;
}
// the floor under a foot of his at (x, z): a gunner fixed to a gun (enemies/mgman.js; a vehicle's bed has no walkable floor) stands on his own
const floorAt = (e, x, z) => e.def && e.def.mount ? e.y || 0 : footAt(x, z, (e.y || 0) + 0.1);
function plant(e, i) { const f = e.gait.feet[i]; home(e, i, H); Object.assign(f, { x: H.x, z: H.z, y: floorAt(e, H.x, H.z), yaw: H.yaw, lift: 0, pitch: 0, sw: -1 }); }
// starts a step; gait: a walking / running step, whose length in time follows his speed from frame to frame
function lift(f, dur, h, gait = false) { f.sw = 0; f.dur = Math.max(0.08, dur); f.fx = f.x; f.fz = f.z; f.fy = f.y; f.fyaw = f.yaw; f.liftH = h; f.gait = gait; }

// once a frame for a living soldier, after he has moved (enemies/ai.js)
export function tickGait(e, dt) {
  const G = e.gait; G.on = true;
  if (!G.init || Math.hypot(e.x - G.lx, e.z - G.lz) > 1.5 || Math.abs((e.y || 0) - G.ly) > 1) {   // first frame, or put somewhere new
    Object.assign(G, { init: true, lx: e.x, lz: e.z, ly: e.y || 0, vx: 0, vz: 0, ph: 0, moving: false, hipYaw: 0, hipYawVel: 0 });
    plant(e, 0); plant(e, 1);
  }
  const k = 1 - Math.exp(-dt * 10), inv = 1 / Math.max(dt, 1e-4);
  G.vx = lerp(G.vx, (e.x - G.lx) * inv, k); G.vz = lerp(G.vz, (e.z - G.lz) * inv, k); G.lx = e.x; G.lz = e.z; G.ly = e.y || 0;
  const spd = G.spd = Math.hypot(G.vx, G.vz), run = G.run = sstep(A.run.from, A.run.to, spd);
  // on stairs: the slope he is climbing (+) or going down (-), 1 at a flight's 0.7 rise a metre, eased (poseEnemy leans him with it)
  const slope = spd > 0.2 ? clamp(((e.y || 0) - (G.ly0 ?? (e.y || 0))) * inv / spd / 0.7, -1, 1) : 0; G.ly0 = e.y || 0;
  G.climb = lerp(G.climb || 0, slope, 1 - Math.exp(-dt * A.stair.climbEase));
  // the hips turn toward the way he is going (backing off: toward the way he faces), less while he aims
  let hy = 0;
  if (spd > 0.25) {
    const rel = wrap(Math.atan2(G.vx, G.vz) - e.yaw), d = Math.abs(rel) > A.twist.backAt ? wrap(rel - Math.PI) : rel, m = lerp(A.twist.free, A.twist.aim, e.aim);
    hy = clamp(d, -m, m) * sstep(0.25, 0.9, spd);
  }
  spring(G, 'hipYaw', 'hipYawVel', hy, EASE.hipYaw, dt);
  // kneeling: the stance's own leg turns take over and the feet wait under him
  G.w = 1 - sstep(A.kneelW[0], A.kneelW[1], Math.max(e.kneelV, e.sitV || 0));   // (seated too: SIT's own leg turns)
  if (G.w < 0.05) { plant(e, 0); plant(e, 1); G.moving = false; spring(G, 'drop', 'dropVel', 0, EASE.hipUp, dt); return; }   // (eased out: zeroed, the hips jumped)
  // his velocity across the hips (side-stepping): the steps get shorter and quicker the more of it there is
  const yaw = e.yaw + G.hipYaw, c = Math.cos(yaw), s = Math.sin(yaw), lat = spd > 0.05 ? Math.abs(G.vx * c - G.vz * s) / spd : 0;
  // on a flight the steps quicken toward one tread each (A.stair.step m, at most A.stair.maxCadence steps a second): at his flat-ground
  // stride every foot went down two treads at once, swinging round in a big loop
  const hz0 = table(A.cadence, spd) / 2 * lerp(1, A.side.cadence, lat), onStairs = sstep(0.15, 0.4, Math.abs(G.climb));
  const moving = spd > 0.15, hz = lerp(hz0, Math.max(hz0, Math.min(A.stair.maxCadence / 2, spd / (2 * A.stair.step))), onStairs);
  const swing = lerp(lerp(A.swing.walk, A.swing.run, run), A.side.swing, lat), stance = (1 - swing) / hz;
  const F = G.feet, side = i => (i ? -1 : 1) * ((F[i].x - e.x) * c - (F[i].z - e.z) * s);   // how far foot i is out on its own side
  if (moving) {
    if (!G.moving) {   // setting off: the foot further behind (along the way he goes) steps first
      const behind = i => { home(e, i, H); return -((F[i].x - H.x) * G.vx + (F[i].z - H.z) * G.vz); };
      const first = F[0].sw >= 0 ? 1 : F[1].sw >= 0 ? 0 : behind(0) >= behind(1) ? 0 : 1;
      G.ph = (first * 0.5 + 0.999) % 1;
    }
    const p0 = G.ph; G.ph = (G.ph + dt * hz) % 1;
    for (let i = 0; i < 2; i++) {
      if (F[i].sw >= 0) continue;
      home(e, i, H);
      // its turn in the cycle; or it has been left behind (speeding up, a sharp turn), or a side-step has carried it to his centre
      // line or out too wide: it steps now and the cycle carries on from it. Out of turn, it waits until the other foot is lateGap
      // through its step, so the two never swing together (setting off at a sprint left both behind at once: he hopped)
      const late = Math.hypot(F[i].x - H.x, F[i].z - H.z) > spd * stance * (1 - A.ahead) + 0.15
        || side(i) < A.minGap * 0.5 || side(i) > A.side.out + 0.02;
      const o = F[1 - i], wait = o.sw >= 0 && o.sw < A.lateGap;
      if ((crossed(p0, G.ph, i * 0.5) && !wait) || (late && !wait)) { lift(F[i], swing / hz, lerp(A.lift.walk, A.lift.run, run), true); if (late) G.ph = i * 0.5; }
    }
  } else if (F[0].sw < 0 && F[1].sw < 0) {
    // standing: a foot off its spot (or turned away from it as he turns on the spot) steps back under him, one at a time
    let best = -1, bs = 1;
    for (let i = 0; i < 2; i++) {
      home(e, i, H);
      const off = Math.max(Math.hypot(F[i].x - H.x, F[i].z - H.z) / A.stand.dist, Math.abs(wrap(F[i].yaw - H.yaw)) / A.stand.turn);
      if (off > bs) { bs = off; best = i; }
    }
    if (best >= 0) lift(F[best], A.stand.stepT / Math.min(1.5, Math.sqrt(bs)), A.stand.lift);
  }
  G.moving = moving;
  const toe =lerp(A.toe.walk, A.toe.run, run), pk = lerp(A.lift.peak.walk, A.lift.peak.run, run);
  for (let i = 0; i < 2; i++) {
    const f = F[i]; if (f.sw < 0) continue;
    if (f.gait && moving) f.dur = swing / hz;   // a stride keeps time with his speed as it changes
    f.sw = Math.min(1, f.sw + dt / f.dur);
    const rem = (1 - f.sw) * f.dur, sx = i ? -1 : 1; home(e, i, H);
    // it lands under its hip as the hip will be then, plus `ahead` of the ground the planted foot covers before its next step
    const lead = moving ? rem + stance * A.ahead : 0;
    let tx = H.x + G.vx * lead, tz = H.z + G.vz * lead;
    // on its own side of his centre line (measured from where he will be when it lands), and not out wide: a side-step opens and closes
    const cx = e.x + G.vx * rem, cz = e.z + G.vz * rem, lx = (tx - cx) * c - (tz - cz) * s;
    const dl = sx * clamp(lx * sx, A.minGap, A.side.out) - lx;
    if (dl) { tx += dl * c; tz -= dl * s; }
    f.tx = tx; f.tz = tz; f.ty = floorAt(e, tx, tz);   // the tread it lands on (on stairs: a step up or down)
    const u = f.sw * f.sw * (3 - 2 * f.sw), rise = f.ty - f.fy;
    f.x = lerp(f.fx, tx, u); f.z = lerp(f.fz, tz, u); f.yaw = angLerp(f.fyaw, H.yaw, u);
    // up a step the foot rises early in the swing, clearing the edge; down a step it reaches forward and down together (A.stair.downT)
    f.y = f.fy + rise * (rise > 0 ? sstep(0, 0.6, f.sw) : sstep(A.stair.downT[0], A.stair.downT[1], f.sw));
    const q = f.sw < pk ? 0.5 * f.sw / pk : 0.5 + 0.5 * (f.sw - pk) / (1 - pk);   // highest at pk of the way through
    // on stairs the knee comes up higher: much higher going up, hardly going down
    f.lift = Math.sin(Math.PI * q) * (f.liftH + Math.min(0.5, Math.abs(rise)) * (rise > 0 ? A.stair.lift.up : A.stair.lift.down));
    f.pitch = toe * Math.sin(Math.PI * f.sw) * (1 - 2 * f.sw) * Math.min(1, f.liftH / A.lift.walk);   // toe down pushing off, up landing
    if (f.sw >= 1) {   // landed: a walking or running step is heard (SFX.enemyStep, ENEMY_STEP), on the surface it lands on
      if (f.gait && moving) SFX.enemyStep(surfaceAt(tx, f.ty, tz), { x: tx, y: f.ty, z: tz }, run > 0.5);
      Object.assign(f, { sw: -1, lift: 0, pitch: 0, x: tx, z: tz, y: f.ty });
    }
  }
  // the hips: as low as the planted legs need to reach their feet (and a landing foot as it comes down), plus a crouch on the move
  let need = 0;
  const R = A.reach * LEGS.len;
  for (let i = 0; i < 2; i++) {
    const f = F[i], sx = i ? -1 : 1;
    let wgt = 1, px = f.x, pz = f.z, py = f.y, ahead = 0;
    if (f.sw >= 0) { wgt = sstep(0.45, 1, f.sw); px = f.tx; pz = f.tz; py = f.ty; ahead = (1 - f.sw) * f.dur; }
    else if (moving) wgt = sstep(0, A.toeOff, ((i * 0.5 - G.ph) % 1 + 1) % 1);   // about to push off: it no longer holds the hips down
    if (wgt <= 0) continue;
    const hx = e.x + sx * LEGS.hipX * c + G.vx * ahead, hz = e.z - sx * LEGS.hipX * s + G.vz * ahead, h = Math.hypot(px - hx, pz - hz);
    // a planted foot behind the hip comes up onto its ball (gaitLegs) before the hips have to go down for it
    const heel = f.sw < 0 && moving && (px - hx) * G.vx + (pz - hz) * G.vz < 0 ? A.heel : 0;
    need = Math.max(need, (LEGS.hipY - LEGS.ankleY + ((e.y || 0) - py) - heel - Math.sqrt(Math.max(0, R * R - h * h))) * wgt);   // a foot on a lower tread: further down
  }
  need += lerp(A.crouch.walk, A.crouch.run, run) * sstep(0.15, 0.8, spd);
  // down when a leg needs it, quickly but no faster than A.dropRate (all at once it popped by up to 5 cm), back up on a spring
  if (need > G.drop) { G.drop = Math.min(need, G.drop + A.dropRate * dt); G.dropVel = 0; }
  else spring(G, 'drop', 'dropVel', need, EASE.hipUp, dt);
}

// heel off: a foot pivoting on its ball so the ankle rises r m. The ankle sits TOE[0] m above and TOE[1] m behind the ball of the foot
// (the rig's toe joint); returns the foot's tip (rad, toe down) and how far the ankle moves forward as it goes up round the ball (m)
const TOE = [0.07, 0.11], TOE_R = Math.hypot(TOE[0], TOE[1]), TOE_A = Math.atan2(TOE[1], TOE[0]);
const heelOff = { tip: 0, fwd: 0 };
function heelUp(r) {
  const t = Math.max(0, TOE_A - Math.acos(Math.min(1, (TOE[0] + r) / TOE_R)));
  heelOff.tip = t; heelOff.fwd = TOE[0] * Math.sin(t) - TOE[1] * Math.cos(t) + TOE[1];
  return heelOff;
}

const T = new THREE.Vector3(), P = new THREE.Vector3(), HP = new THREE.Vector3(), FQ = new THREE.Quaternion(), FE = new THREE.Euler(0, 0, 0, 'YXZ');
// solves both legs onto the feet (after applyStance); wl / wr: how much each leg follows its foot (a kick or leg flinch: less)
export function gaitLegs(e, wl = 1, wr = 1) {
  const G = e.gait;
  for (let i = 0; i < 2; i++) {
    const w = (i ? wr : wl) * G.w; if (w < 0.002) continue;
    const f = G.feet[i], s = i ? 'R' : 'L', fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    T.set(f.x, f.y + LEGS.ankleY + f.lift, f.z);
    e.rig.legs[s].up.getWorldPosition(HP);
    let pitch = f.pitch;
    if (f.sw < 0 && G.moving && (f.x - HP.x) * G.vx + (f.z - HP.z) * G.vz < 0) {
      // planted behind the hip: the heel comes up (the ball of the foot stays put) as far as the leg needs to reach it straight
      const R = A.reach * LEGS.len, d2 = (f.x - HP.x) ** 2 + (f.z - HP.z) ** 2;
      const r = clamp(HP.y - f.y - Math.sqrt(Math.max(0, R * R - d2)) - LEGS.ankleY, 0, A.heel);
      if (r > 0.002) { const H2 = heelUp(r); T.x += fx * H2.fwd; T.z += fz * H2.fwd; T.y += r; pitch = H2.tip; }
    }
    P.set(HP.x + fx, HP.y - 0.4, HP.z + fz);   // the knee points the way the foot does
    solveLeg(e.rig, s, T, P, w);
    setFootWorld(e.rig, s, FQ.setFromEuler(FE.set(pitch, f.yaw, 0)), w);
  }
}

// debug line-up (__g.act 'walk' / 'run'): the feet as they would be after walking straight ahead at `speed` m/s for t s, ending where he stands
export function gaitPreview(e, speed, t = 1.3) {
  resetGait(e);
  const x0 = e.x, z0 = e.z, fx = Math.sin(e.yaw), fz = Math.cos(e.yaw), dt = 1 / 60;
  tickGait(e, dt);
  for (let n = 0; n < t / dt; n++) { e.x += fx * speed * dt; e.z += fz * speed * dt; tickGait(e, dt); }
  const ox = x0 - e.x, oz = z0 - e.z, G = e.gait;
  for (const f of G.feet) { f.x += ox; f.z += oz; f.fx += ox; f.fz += oz; f.tx += ox; f.tz += oz; }
  e.x = x0; e.z = z0; G.lx = x0; G.lz = z0;
  e.mv = clamp(speed / 3, 0, 1);
}

// a foot the pose has put into the floor is lifted back onto it (soldiers.js poseEnemy, living soldiers): kneeling down or getting up
// the kneel's leg turns blend in straight while the hips drop straight, and halfway the feet dipped up to 9 cm into the ground. The
// leg is re-solved (two-bone IK, knee forward) to the same spot raised just enough that the ankle stays A.floor.ankle and the toe
// A.floor.toe m above his floor; the foot keeps the turn it had
const FT = new THREE.Vector3(), TT = new THREE.Vector3(), HT = new THREE.Vector3(), PT = new THREE.Vector3(), FQW = new THREE.Quaternion();
export function floorFeet(e) {
  const fl = e.y || 0, F = A.floor, fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
  for (const s of ['L', 'R']) {
    const L = e.rig.legs[s], toe = e.rig.bones[(s === 'R' ? 'Right' : 'Left') + 'ToeBase'];
    L.foot.getWorldPosition(FT); toe.getWorldPosition(TT);
    const d = Math.max(fl + F.ankle - FT.y, fl + F.toe - TT.y);
    if (d < F.min) continue;
    L.foot.getWorldQuaternion(FQW);
    L.up.getWorldPosition(HT); PT.set(HT.x + fx, HT.y - 0.4, HT.z + fz);
    FT.y += d;
    solveLeg(e.rig, s, FT, PT, 1);
    setFootWorld(e.rig, s, FQW, 1);
  }
}
