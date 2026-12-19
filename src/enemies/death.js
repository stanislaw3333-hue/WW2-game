// Enemy deaths: a fall picked at random (ENEMY_DEATH weights; one whose head end would go through a wall is skipped): onto his back,
// onto his face, spun round onto his back, or down onto his knees and then forward (DEATH in enemies/poses.js). The body group turns
// from standing to its lying turn about the fall's pivot, faster as he goes, while soldiers.js deathStance lays the limp pose over
// him: the knees buckle, the hands let go and fly out. His gun drops out of his hands, falls and lands flat on its side (dropGun).
// Once he is down the body is fitted to the floor: the lowest of his torso, head and headgear vertices rests on it, and the hands
// and ankles are laid on it (arm and leg IK onto floor points). After ENEMY_DEATH.settleT s the pose is left as it is.
import * as THREE from 'three';
import { V3, sstep, lerp, springTo } from '../core/util.js';
import { ENEMY_DEATH as ED } from '../core/config.js';
import { SFX, heardFrom } from '../audio/audio.js';
import { scene } from '../render/renderer.js';
import { DEATH, FLOOR, EASE } from './poses.js';
import { poseEnemy, tickHits } from './soldiers.js';
import { solveArmWorld, solveLeg, layHand } from './rig.js';
import { clearLine } from './sight.js';
import { groundAt } from '../player/collide.js';

const HALF_PI = Math.PI / 2, rnd = ([a, b]) => a + Math.random() * (b - a);
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new V3(), T = new V3(), P = new V3(), ONE = new THREE.Quaternion();

// the body group's lying turn for fall `kind`, deathSide `side`, spin `mag` rad: over onto his side (roll), onto his back or face
// (pitch), then turned about the up axis (spin); side gives roll and spin their sign
const endTurn = (kind, side, mag, out) => { const D = DEATH[kind]; return out.setFromEuler(_e.set(D.pitch * HALF_PI, side * mag, (D.roll || 0) * side * HALF_PI)); };
// room for a fall ending in turn q? Nothing solid along his lying body, ENEMY_DEATH.fallRoom m from his feet toward his head
function room(e, q) {
  _v.set(0, 1, 0).applyQuaternion(q);   // the way his head goes, in his own frame
  const l = Math.hypot(_v.x, _v.z) || 1, lx = _v.x / l, lz = _v.z / l, c = Math.cos(e.yaw), s = Math.sin(e.yaw), L = ED.fallRoom;
  const y = (e.y || 0) + 0.4;
  return clearLine(e.x, y, e.z, e.x + (lx * c + lz * s) * L, y, e.z + (-lx * s + lz * c) * L);
}
// this death's fall weights (ENEMY_DEATH.weights x bias): by where the killing shot came from (e.hitFw, e.hitLf: combat.js hitEnemy),
// a head or leg hit, and how fast he was running. None goes to zero, so any fall can still happen
function fallWeights(e) {
  const B = ED.bias, w = { ...ED.weights }, fw = e.hitFw || 0;
  const mul = (m, k) => { if (k > 0) for (const n in m) if (n in w) w[n] *= lerp(1, m[n], k); };
  mul(B.front, Math.max(0, -fw)); mul(B.behind, Math.max(0, fw)); mul(B.side, Math.abs(e.hitLf || 0));
  mul(B[e.hitPart] || {}, 1); mul(B.run, sstep(0.35, 0.85, e.mv));
  return w;
}
function pickFall(e) {
  const w = fallWeights(e), left = Object.keys(w);
  e.endQ ||= new THREE.Quaternion();
  while (left.length) {
    let r = Math.random() * left.reduce((a, k) => a + w[k], 0), k = left[left.length - 1];
    for (const n of left) if ((r -= w[n]) <= 0) { k = n; break; }
    // which way, `away` of the time: a side fall away from the shot (onto his right side when it travelled toward his right), a spun
    // fall turned by it (hit on his left from in front, he spins to his left); otherwise either way
    const want = k === 'side' ? (e.hitLf < 0 ? 1 : -1) : k === 'spun' ? (e.hitSide || 1) * ((e.hitFw || 0) > 0 ? -1 : 1) : 0;
    const s0 = want && Math.random() < ED.bias.away ? want : Math.random() < 0.5 ? -1 : 1, mag = rnd(DEATH[k].spin);
    for (const side of [s0, -s0]) if (room(e, endTurn(k, side, mag, e.endQ))) { e.death = k; e.deathSide = side; return; }
    left.splice(left.indexOf(k), 1);
  }
  e.death = 'knees'; e.deathSide = 1; endTurn('knees', 1, 0, e.endQ);   // hemmed in all round: he folds up where he stands
}

// what eases out as he dies: [weight, its spring speed, lowest value]
const EASE_OUT = [['aim', 'aimVel', 0], ['kneelV', 'kneelVel', 0], ['leanV', 'leanVel', -1], ['readyV', 'readyVel', 0], ['blindV', 'blindVel', 0], ['dropD', 'dropVel', 0]];
export function startDeath(e) {
  // where his feet are now: the legs go from there toward where they will lie
  e.deadFeet = { R: e.rig.legs.R.foot.getWorldPosition(new V3()), L: e.rig.legs.L.foot.getWorldPosition(new V3()) };
  e.fromQ = (e.fromQ || new THREE.Quaternion()).copy(e.body.quaternion);   // he goes over from the lean a hit gave him, not from upright
  pickFall(e);
  // his kneel, lean, ready crouch, blind fire and the hips' drop ease out as he goes down (tickDeath), so nothing snaps first
  Object.assign(e, { fall: 0, fallV: e.death === 'knees' ? 0 : ED.fallV, dieT: 0, kneelD: 0, thud: false, landT: 0, fitY: 0, mv: 0, lean: 0, ready: 0, bounce: 0,
    dropD: e.gait && e.gait.on ? e.gait.drop : 0, dropVel: 0 });
  if (e.gait) e.gait.on = false;
  dropGun(e);
}
// debug line-up (__g.act 'dead'): soldier e (standing, his group placed) falls `kind` to deathSide `side` and is laid out, gun by him
export function deathPreview(e, kind = 'back', side = 1) {
  poseEnemy(e); startDeath(e);
  const D = DEATH[kind] || DEATH.back;
  e.death = DEATH[kind] ? kind : 'back'; e.deathSide = side < 0 ? -1 : 1; e.fallV = e.death === 'knees' ? 0 : ED.fallV;
  endTurn(e.death, e.deathSide, (D.spin[0] + D.spin[1]) / 2, e.endQ);
  for (let n = 0; n < 190; n++) tickDeath(e, 1 / 60, 99);
}

// called every frame for a dead soldier (dist: to the player, for the thud's and the gun's sound)
export function tickDeath(e, dt, dist) {
  if (e.gunLoose) tickGun(e, dt, dist);
  if (e.landT > ED.settleT) return;   // down and laid out: left as he is
  const knees = e.death === 'knees';
  e.dieT += dt;
  e.kneelD = knees ? sstep(0, ED.kneelT, e.dieT) : 0;
  if (e.fall < HALF_PI && (!knees || e.dieT >= ED.kneelT + ED.kneelHold)) {   // the knees fall: down, a moment there, then over
    e.fallV += ED.gravity * dt;
    // the last landSoft rad: the floor takes him over a few frames (shoulder, hip, head in turn), not all at once in one
    const L = ED.land; if (HALF_PI - e.fall < L.soft) e.fallV = Math.max(L.minV, e.fallV * Math.exp(-L.damp * dt));
    e.fall = Math.min(HALF_PI, e.fall + e.fallV * dt);
    if (e.fall >= HALF_PI && !e.thud) { e.thud = true; heardFrom(e, () => SFX.thud(dist)); }
  } else if (e.fall >= HALF_PI) e.landT += dt;
  // landing he settles: stopped by the floor, his weight rises off it a little and comes down again (ENEMY_DEATH.rebound). sin² so the
  // rise starts from rest (a plain sine flung the fall straight into rising in one frame: the head jolted ~0.1 m/frame²)
  const RB = ED.rebound; e.bounce = e.fall >= HALF_PI && e.landT < RB.t ? RB.share * Math.sin(Math.PI * e.landT / RB.t) ** 2 : 0;
  tickHits(e, dt, false);   // the killing hit's jolt plays on into the fall
  for (const [k, vk, lo] of EASE_OUT) springTo(e, k, vk, 0, EASE.dead, dt, lo, 1);
  poseDead(e, dt);
}

// the dead pose for this frame (also the pose editor's frozen line-up: dt 0)
export function poseDead(e, dt) {
  const D = DEATH[e.death], b = e.body, f = Math.min(1, e.fall / HALF_PI) - (e.bounce || 0);   // less the landing bounce
  // the body group: turned toward lying about the pivot (position = pivot - turn * pivot), slid along his facing, raised by the fit
  b.quaternion.slerpQuaternions(e.fromQ || ONE, e.endQ, f);
  P.set(...D.pivot); T.copy(P).applyQuaternion(b.quaternion);
  const by = P.y - T.y;
  b.position.set(P.x - T.x, by + e.fitY, P.z - T.z + (D.slide || 0) * f);
  const st = poseEnemy(e);   // the limp pose, the hands on their way out (soldiers.js deathStance)
  layLimbs(e, st, f, false);
  // fitted to the floor: while falling he only ever comes up out of it; once down, his lowest point rests on it
  const raw = lowest(e) - e.fitY - (e.y || 0);   // (his floor: e.y)
  if (e.fall < HALF_PI) e.fitY = Math.max(0, -raw);
  else e.fitY = e.fitY < -raw || !dt ? -raw : lerp(e.fitY, -raw, 1 - Math.exp(-dt * 18));
  b.position.y = by + e.fitY; b.updateMatrixWorld(true);
  layLimbs(e, st, f, true);   // again from where the body now lies, each hand and foot then touching the floor
}
// the hands and ankles toward their floor points over the end of the fall (never under it); the hands laid flat (palm up when he
// lies on his back). fit: each hand and foot then moved so its lowest point is on the floor (up out of it always; down onto it once lying)
function layLimbs(e, st, f, fit) {
  const D = DEATH[e.death], b = e.body, m = e.deathSide, lay = sstep(FLOOR.from, 1, f), up = D.pitch < 0, fy = e.y || 0;   // fy: his floor
  for (const s of ['R', 'L']) {
    b.localToWorld(T.copy(st.hands[s])); T.y = lerp(Math.max(T.y, fy + FLOOR.hand), fy + FLOOR.hand, lay);
    b.localToWorld(P.copy(st.poles[s]));
    solveArmWorld(e.rig, s, T, P, st.twist[s]); layHand(e.rig, s, lay, up);
    if (fit && touch(e, 'hand' + s, lay)) { solveArmWorld(e.rig, s, T, P, st.twist[s]); layHand(e.rig, s, lay, up); }
  }
  // the legs: from where the feet stood to their lying spots (the knees fall: folded under him by their own turns while he kneels)
  const w = D.kneel ? sstep(0.2, 1, f) : 1;
  if (w <= 0) return;
  for (const s of ['R', 'L']) {
    const o = m > 0 ? s : s === 'R' ? 'L' : 'R', ft = D.feet[o], kn = D.knees[o];   // mirrored: his right leg takes the pose's left
    b.localToWorld(T.set(ft[0] * m, ft[1], ft[2] || 0));
    if (!D.kneel) T.lerp(e.deadFeet[s], 1 - sstep(0, 0.85, f));   // from where the foot stood
    T.y = lerp(Math.max(T.y, fy + FLOOR.ankle), fy + FLOOR.ankle, lay);
    b.localToWorld(P.set(kn[0] * m, kn[1], kn[2]));
    solveLeg(e.rig, s, T, P, w);
    if (fit && w >= 1 && touch(e, 'foot' + s, lay)) solveLeg(e.rig, s, T, P);
  }
}
// moves target T so limb part `key` (handR / handL / footR / footL) just touches the floor; true if T moved
function touch(e, key, lay) {
  const lo = lowestOf(e.rig.body, key) - (e.y || 0), d = lo < 0 ? -lo : -lo * lay;
  if (Math.abs(d) < 0.003) return false;
  T.y += d; return true;
}

// ---- fitting to the floor: samples of the uniform's vertices by the bone that moves each most, skinned to where they are now.
// 'torso': his torso, thighs, head and headgear (the whole body is raised or lowered on it); handR / handL: one hand and its forearm;
// footR / footL: one foot
const PARTS = {
  torso: n => ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'HeadTop_End', 'LeftShoulder', 'RightShoulder', 'LeftUpLeg', 'RightUpLeg'].includes(n),
  handR: n => n.startsWith('RightHand') || n === 'RightForeArm', handL: n => n.startsWith('LeftHand') || n === 'LeftForeArm',
  footR: n => n === 'RightFoot' || n.startsWith('RightToe'), footL: n => n === 'LeftFoot' || n.startsWith('LeftToe'),
};
const fitIdx = new WeakMap();
function fitVerts(sm, key) {
  const g = sm.geometry, byKey = fitIdx.get(g) || fitIdx.set(g, {}).get(g);
  if (!byKey[key]) {
    const j = g.attributes.skinIndex, w = g.attributes.skinWeight, bones = sm.skeleton.bones, all = [], test = PARTS[key];
    for (let i = 0; i < j.count; i++) {
      let bi = j.getX(i), bw = w.getX(i);
      if (w.getY(i) > bw) { bw = w.getY(i); bi = j.getY(i); }
      if (w.getZ(i) > bw) { bw = w.getZ(i); bi = j.getZ(i); }
      if (w.getW(i) > bw) bi = j.getW(i);
      if (test(bones[bi].name)) all.push(i);
    }
    const step = Math.max(1, Math.ceil(all.length / (key === 'torso' ? 250 : 60)));
    byKey[key] = all.filter((_, k) => k % step === 0);
  }
  return byKey[key];
}
// world height of the lowest sampled vertex of part `key` on skinned mesh sm
function lowestOf(sm, key) {
  let lo = Infinity;
  for (const i of fitVerts(sm, key)) { sm.getVertexPosition(i, _v); _v.applyMatrix4(sm.matrixWorld); if (_v.y < lo) lo = _v.y; }
  return lo;
}
// world height of the lowest point of his torso, head and headgear
export function lowest(e) {
  const r = e.rig; let lo = Infinity;
  for (const sm of [r.body, r.face, r.kit, r.helmet, r.cap]) if (sm.visible) lo = Math.min(lo, lowestOf(sm, 'torso'));
  return lo;
}

// ---- his gun: out of his hands into the world, falling, landing on its side (ENEMY_DEATH.gun); back in his hands on a restart (holdGun)
const corner = new V3();
function dropGun(e) {
  const g = e.rifle, C = ED.gun;
  if (e.gunLoose) return;
  g.updateWorldMatrix(true, false); scene.attach(g); g.visible = true;
  // out to one side (further for a fall onto his face, so it does not end up under him), a little forward, up; and his own way
  const face = DEATH[e.death].pitch > 0, c = Math.cos(e.yaw), s = Math.sin(e.yaw);
  const out = rnd(C.out) * (face ? 1.4 : 1) * (Math.random() < 0.5 ? -1 : 1), fwd = C.fwd * (face ? 0.3 : 1), G = e.gait;
  const L = e.gunLoose = { v: new V3(out * c + fwd * s + (G ? G.vx * 0.5 : 0), C.up, -out * s + fwd * c + (G ? G.vz * 0.5 : 0)),
    t: 0, t0: 0, q0: g.quaternion.clone(), q1: new THREE.Quaternion(), restY: 0, tf: 0.4, bounced: false, rest: false };
  // lying on one side or the other, along the way it pointed (turned a little)
  _v.set(0, 0, 1).applyQuaternion(g.quaternion);
  L.q1.setFromEuler(_e.set(0, Math.atan2(_v.x, _v.z) + (Math.random() * 2 - 1) * C.turn, (Math.random() < 0.5 ? -1 : 1) * HALF_PI));
  // how high its grip sits when it lies like that: the lowest corner of its box on the floor
  const B = e.gunBox; let lo = Infinity;
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? B.max.x : B.min.x, i & 2 ? B.max.y : B.min.y, i & 4 ? B.max.z : B.min.z).applyQuaternion(L.q1);
    lo = Math.min(lo, corner.y);
  }
  L.restY = 0.003 - lo + groundAt(g.position.x + L.v.x * 0.5, g.position.z + L.v.z * 0.5, e.y || 0);   // on the floor where it lands
  const h = Math.max(0, g.position.y - L.restY);
  L.tf = 0.9 * (C.up + Math.sqrt(C.up * C.up + 2 * 9.8 * h)) / 9.8;   // turns flat as it falls, just before it lands
}
function tickGun(e, dt, dist) {
  const L = e.gunLoose, g = e.rifle;
  if (L.rest) return;
  L.t += dt; L.v.y -= 9.8 * dt;
  g.position.addScaledVector(L.v, dt);
  g.quaternion.slerpQuaternions(L.q0, L.q1, sstep(L.t0, L.t0 + L.tf, L.t));
  if (g.position.y > L.restY) return;
  g.position.y = L.restY;
  if (!L.bounced) {   // first strike: a small bounce, and it finishes turning flat
    L.bounced = true; L.v.y = -L.v.y * ED.gun.bounce; L.v.x *= 0.4; L.v.z *= 0.4;
    L.q0.copy(g.quaternion); L.t0 = L.t; L.tf = 0.12;
    heardFrom(e, () => SFX.clatter(dist));
  } else { L.rest = true; g.quaternion.copy(L.q1); heardFrom(e, () => SFX.clatter(dist, 0.35)); }
}
