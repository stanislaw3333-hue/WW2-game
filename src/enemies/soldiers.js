// Enemy soldiers: the rigged German soldier (enemies/rig.js) with his gun, hit boxes that ride on his bones, and poseEnemy,
// which picks the stance (carry / aim blend, reload and grenade animations from enemies/poses.js) every frame.
import * as THREE from 'three';
import { V3, sstep, lerp } from '../core/util.js';
import { enemies, enemyParts } from '../core/state.js';
import { scene } from '../render/renderer.js';
import { SM, M } from '../render/materials.js';
import { addBaked } from '../render/baked.js';
import { ENEMY, ENEMY_GRENADE, ENEMY_GRIPS, ENEMY_EVADE } from '../core/config.js';
import { LEVEL } from '../levels/index.js';
import { resetWeapon, MAG_RAKE } from './weaponAnim.js';
import { makeWorldFlash, K98_MODEL, MP40_MODEL, LUGER_MODEL, STG44_MODEL, partsOf, k98Bolt, addNade, lugerToggleParts } from '../weapons/guns.js';
import { makeRig, applyStance, resolveStance, blendStances, sampleAnim, handPoint, palmOnto, shiftStance, gunToBody } from './rig.js';
import { SOLDIER_TYPES } from './uniforms.js';
import { skillOf, skillStats } from './skill.js';
import { STANCES, ANIMS, NADE_TILT, GAIT, KNEEL, HUNCH, LEAN, READY, FLINCH, DEATH, FLOOR, KICK, MELEE_SWING } from './poses.js';
import { meleePhase } from './melee.js';
import { resetGait, gaitLegs } from './gait.js';

// hit boxes on the bones: part = damage class (head / body / arm / leg, ENEMY hit multipliers). size [x, y, z] and at
// (centre, bone space) in metres; limb boxes with only `thick` run from the bone to its child bone.
const HITBOXES = [
  { bone: 'Head', part: 'head', size: [0.18, 0.23, 0.21], at: [0, 0.1, 0.01] },   // a real head's size: the helmet brim beyond it is a miss
  { bone: 'Spine2', part: 'body', size: [0.42, 0.24, 0.26], at: [0, 0.1, 0] },
  { bone: 'Spine1', part: 'body', size: [0.38, 0.15, 0.24], at: [0, 0.07, 0] },
  { bone: 'Spine', part: 'body', size: [0.36, 0.13, 0.24], at: [0, 0.06, 0] },
  { bone: 'Hips', part: 'body', size: [0.36, 0.16, 0.24], at: [0, -0.02, 0] },
  ...['Left', 'Right'].flatMap(s => [
    { bone: s + 'Arm', part: 'arm', thick: 0.11 }, { bone: s + 'ForeArm', part: 'arm', thick: 0.09 },
    { bone: s + 'UpLeg', part: 'leg', thick: 0.16 }, { bone: s + 'Leg', part: 'leg', thick: 0.12 },
    { bone: s + 'Foot', part: 'leg', size: [0.11, 0.1, 0.26], at: [0, -0.03, 0.06] },
  ]),
];
const HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });
const hitGeoCache = {};
function hitBox(rig, h) {
  const b = rig.bones[h.bone]; if (!b) return null;
  let size = h.size, at = h.at;
  if (!size) {   // limb: from this bone's head to its child's, thickness across
    const c = b.children.find(o => o.isBone); const d = c ? c.position : new V3(0, -0.2, 0);
    size = [Math.max(Math.abs(d.x), h.thick), Math.max(Math.abs(d.y), h.thick), Math.max(Math.abs(d.z), h.thick)];
    at = [d.x / 2, d.y / 2, d.z / 2];
  }
  const key = size.join(',');
  const m = new THREE.Mesh(hitGeoCache[key] ||= new THREE.BoxGeometry(...size), HIT_MAT);
  m.position.set(...at); b.add(m);
  return m;
}

const rnd = ([a, b]) => a + Math.random() * (b - a);
export function refreshEnemyParts() { enemyParts.length = 0; for (const e of enemies) if (e.alive) enemyParts.push(...e.parts); }
export function resetEnemy(e) {
  Object.assign(e, {
    x: e.home.x, z: e.home.z, yaw: e.home.yaw, hp: ENEMY.maxHp, alive: true, alert: false, los: false, losT: Math.random() * 0.3,
    shootT: 1, walk: 0, mv: 0, aim: 0, fall: 0, fallV: 0, thud: false, flash: 0, grenades: e.home.grenades, gT: -1, nadeCd: ENEMY_GRENADE.firstDelay, throwPose: null, nadeReleased: false, burstLeft: 0, burstT: 0, snd: [], burstMoving: false, stuckT: 0, sideT: 0, sideDir: 1, flinch: 0, path: null,
    kickTry: false, kickTo: null, kickT: -1, kicked: false, meleeT: -1, meleeCd: 0, meleeHit: false,   // kicking a grenade away (enemies/tactics.js evade)
    drop: 0,   // ammo on his body once he is dead (player/pickup.js)
    pi: 0, waitT: Math.random() * 2, posed: null,
    range: rnd(e.weapon === 'mp40' ? ENEMY.rangeMP40 : e.weapon === 'stg44' ? ENEMY.rangeSTG44 : e.weapon === 'luger' ? ENEMY.rangeLuger : ENEMY.rangeK98),
    // hearing (enemies/hearing.js): seconds left on watch, and where the noise came from
    awareT: 0, heardX: 0, heardZ: 0,
    // tactics (enemies/tactics.js): tac = 'none' | 'move' | 'cover' | 'open' | 'chase' | 'evade'; cover = the chosen cover point
    tac: 'none', cover: null, phase: 'hide', phaseT: 0, coverT: 0, thinkT: Math.random() * 0.5, moveT: 0, noLosT: 0,
    role: null, covering: false, flankSide: 0, roleT: 0, supp: 0, evadeG: null, evadeT: 0, heardNade: null, eye: 1.6,
    // where and when he last saw the player (suppressing fire, rushes), a rush's time left, a top-up reload wanted
    seenX: e.home.x, seenZ: e.home.z, seenT: -99, rushT: 0, blindT: 0, wantReload: false,
    kneel: 0, kneelV: 0, lean: 0, leanV: 0, ready: 0, readyV: 0, runTurn: false,
    // hit reaction and death (enemies/death.js)
    hitPart: null, hitSide: 0, limpT: 0, death: null, deathSide: 1, dieT: 0, kneelD: 0, fitY: 0, landT: 0,
  });
  e.body.rotation.set(0, 0, 0); e.body.position.set(0, 0, 0);
  resetGait(e); holdGun(e);
  resetWeapon(e);
}
// puts his gun back in his hands (he drops it when he dies: enemies/death.js)
export function holdGun(e) {
  if (e.rifle.parent !== e.body) e.body.add(e.rifle);
  e.gunLoose = null; e.rifle.visible = true;
}

// the rig look of a soldier type (enemies/uniforms.js): uniform sheet and layout, belt kit, helmet or cap; face = index of SM.faces
export function typeLook(type, face) {
  const t = SOLDIER_TYPES[type] || SOLDIER_TYPES.infantry;
  return { layout: t.layout, body: SM.types[type], face: SM.faces[face % SM.faces.length], kit: SM.kit, helmet: SM.helmets[type] || SM.helmet, helmetUv: t.helmetUv || null, cap: SM.caps[type], capModel: t.capModel || 'cap', showKit: !!t.kit, hat: t.hat || 'helmet' };
}
// the weapon a spawn of type t carries when the level gives none: one of t.weapons at random by t.weaponMix, else the first, else the Kar98
function typeWeapon(t) {
  const ws = t.weapons || [], mix = t.weaponMix;
  if (mix && ws.length) {
    let r = Math.random() * mix.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ws.length; i++) if ((r -= mix[i] || 0) < 0) return ws[i];
  }
  return ws[0] || 'k98';
}

// type = a key of SOLDIER_TYPES (enemies/uniforms.js): uniform sheet and layout; officer = the level's officer flag (no look of its own)
// skill: the spawn's AI rating (1-10; omitted = the type's, enemies/skill.js)
function addEnemy(x, z, yaw, patrol, officer, type = 'infantry', weapon, grenades, skill) {
  const g = new THREE.Group(); scene.add(g);
  const body = new THREE.Group(); g.add(body);
  if (!SOLDIER_TYPES[type]) type = 'infantry';
  weapon ||= typeWeapon(SOLDIER_TYPES[type]);   // the level's weapon, else one of the type's (enemies/uniforms.js), else the Kar98
  const e = { g, body, home: { x, z, yaw, grenades }, patrol: patrol || null, parts: [], officer, type };
  e.skill = skillOf(skill, type); e.sk = skillStats(e.skill);   // AI rating and what it gives him (ENEMY_SKILL)
  if (grenades == null) e.home.grenades = Math.floor(e.sk.nades + 1e-6);   // no count in the level data: his rating's (ENEMY_SKILL nades)
  e.helmet = (SOLDIER_TYPES[type].hat || 'helmet') === 'helmet';   // steel helmet: head hits can glance off (ENEMY.helmetFrom)
  e.face = Math.floor(Math.random() * SM.faces.length);
  e.rig = makeRig(body, typeLook(type, e.face));
  for (const h of HITBOXES) { const m = hitBox(e.rig, h); if (m) { m.userData = { enemy: e, part: h.part, side: h.bone.startsWith('Left') ? 1 : h.bone.startsWith('Right') ? -1 : 0 }; e.parts.push(m); } }
  // the gun: the same baked model as the player's, turned to point +z, with the grip at the gun group's origin
  e.rifle = new THREE.Group(); e.rifle.rotation.order = 'YXZ'; body.add(e.rifle);
  const rifleM = new THREE.Group(); rifleM.rotation.y = Math.PI; rifleM.position.z = 0.08; e.rifle.add(rifleM);
  e.weapon = ['mp40', 'luger', 'stg44'].includes(weapon) ? weapon : 'k98';
  const stg = e.weapon === 'stg44', mp40 = e.weapon === 'mp40' || stg, luger = e.weapon === 'luger';   // the StG 44 is built and moved as the MP40
  // hand points on this gun in gun-group space: the player's grip points, turned with rifleM (ENEMY_GRIPS in core/config.js)
  const G = ENEMY_GRIPS[e.weapon];
  e.grips = { R: [-G.R[0], G.R[1], -G.R[2] + 0.08], L: [-G.L[0], G.L[1], -G.L[2] + 0.08] };
  // the Kar98 model also carries the stripper clip (player reload only): the enemy rifle leaves it out
  const gunModel = stg ? STG44_MODEL : mp40 ? MP40_MODEL : luger ? LUGER_MODEL : { meshes: K98_MODEL.meshes.filter(m => m.mat !== 'clip') };
  const gunParts = addBaked(gunModel, rifleM, stg ? { body: M.estg44, bolt: M.estg44, mag: M.estg44 } : mp40 ? { body: M.emp40, bolt: M.emp40, mag: M.emp40 }
    : luger ? { body: M.eluger, block: M.eluger, link: M.eluger, rear: M.eluger, mag: M.eluger } : { body: M.ek98, bolt: M.ek98 });
  if (luger) {
    // the toggle breaks up on each shot and cocks on reload; the magazine drops out of the grip and is replaced (weaponAnim.js)
    e.toggle = lugerToggleParts(rifleM, gunParts);
    e.mag = partsOf(gunModel, gunParts, 'mag')[0];
  } else if (mp40) {
    // the baked cocking knob moves back on each round; the baked magazine drops out and is replaced on reload (weaponAnim.js)
    e.bolt = partsOf(gunModel, gunParts, 'bolt')[0];
    e.mag = partsOf(gunModel, gunParts, 'mag')[0];
  } else {
    // the baked bolt turns and slides about its own axis (weaponAnim.js), as the player's does
    e.bolt = k98Bolt(rifleM, partsOf(gunModel, gunParts, 'bolt'));
  }
  e.gunBox = new THREE.Box3().setFromObject(rifleM);   // the gun's size in its own group's space (built at the origin): where it rests when dropped
  e.flashM = makeWorldFlash(e.rifle,mp40 ? 0.03 : luger ? 0 : 0.058, stg ? 0.63 : mp40 ? 0.55 : luger ? 0.21 : 0.86, luger ? 0.6 : 1);   // Luger: muzzle 0.13 m ahead of the model origin; StG 44: 0.55
  // the grenade in his throwing hand (the baked Stielhandgranate), placed at the fist by poseEnemy; he grips the bottom of the handle
  e.nade = new THREE.Group(); e.nade.visible = false; body.add(e.nade);
  addNade(e.nade, M.grenade, 0.06);
  enemies.push(e); resetEnemy(e);
}
for (const d of LEVEL.enemies) addEnemy(d.x, d.z, d.yaw, d.patrol, d.officer, d.type, d.weapon, d.grenades, d.skill);
refreshEnemyParts();

// the stance this soldier shows right now, resolved and blended (also used by the pose editor through e.posed)
export function currentStance(e) {
  if (e.posed) return e.posed(e);   // debug/posetune.js override
  const set = e.throwPose ? 'nade' : e.weapon;
  // the Luger's magazine slides along its raked grip (back as it goes down: -z in gun-group space, the model is turned round)
  const parts = { bolt: [0, 0, -(e.boltBack || 0) * 0.085], mag: [0, e.magY || 0, e.weapon === 'luger' ? (e.magY || 0) * MAG_RAKE : 0] };
  const get = name => resolveStance(STANCES[set][name], e.grips, parts);
  let st = e.throwPose ? sampleAnim(ANIMS.nade.throw, e.gT, get)
    : e.reloading ? sampleAnim(ANIMS[e.weapon].reload, e.rel, get)
    : blendStances(get('carry'), get('aim'), sstep(0.3, 0.85, e.aim));
  // working the gun (enemies/weaponAnim.js): the right fist on the Kar98's bolt knob after a shot, the left fist on an MP40 / StG 44's
  // cocking knob after a reload; the hand goes there from wherever the stance has it and closes into a fist (st is this call's own copy)
  if (st.gun && !e.throwPose) {
    if (e.workR > 0) workHand(st, 'R', e.workR, e.workRp);
    if (e.workL > 0) workHand(st, 'L', e.workL, e.workLp);
  }
  // kneeling (behind low cover, or a rifleman shooting at range), hunched down while he is not aiming
  if (e.kneelV > 0.01) {
    st = shiftStance(st, 0, KNEEL.drop * e.kneelV, KNEEL.bones, e.kneelV);
    const h = e.kneelV * (1 - sstep(0.3, 0.85, e.aim)); if (h > 0.01) st = shiftStance(st, 0, 0, HUNCH.bones, h);
  }
  // waiting behind high cover for his turn to lean out: knees bent, gun at the ready
  if (e.readyV > 0.01) st = shiftStance(st, 0, READY.drop * e.readyV, READY.bones, e.readyV);
  // leaning round high cover: + to his left, - to his right; the hips go that way too (poseEnemy), so the gun and hands go with them
  if (Math.abs(e.leanV) > 0.01) st = shiftStance(st, (LEAN.shift + LEAN.hip) * e.leanV, LEAN.drop * Math.abs(e.leanV), LEAN.bones, e.leanV);
  if (e.death) st = deathStance(e, st);
  return st;
}
// hand s of resolved stance st moved w (0..1) of the way to gun-group point p, its fingers and thumb closing into a fist
const _wk = new V3();
function workHand(st, s, w, p) {
  st.hands = { ...st.hands, [s]: st.hands[s].clone().lerp(gunToBody(st.gun, p, _wk), w) };
  st.curl = { ...st.curl, [s]: lerp(st.curl[s], 1, w) }; st.thumb = { ...st.thumb, [s]: lerp(st.thumb[s], 1, w) };
}
// a DEATH pose for deathSide m: +1 as written, -1 mirrored (left and right swapped, turns about y and z negated)
const swapLR = n => n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n;
const mirrorBones = (bones, m) => {
  if (m > 0) return bones;
  const out = {}; for (const n in bones) out[swapLR(n)] = [bones[n][0], -bones[n][1], -bones[n][2]];
  return out;
};
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// the limp pose as he goes down (enemies/death.js turns the body group and lays the limbs on the floor): the knees buckle, the
// hands let go of the gun and fly out toward where they will lie, the fingers open; the knees fall drops onto both knees first
function deathStance(e, st) {
  const D = DEATH[e.death], f = Math.min(1, e.fall / (Math.PI / 2)), m = e.deathSide, knees = e.death === 'knees';
  const kd = knees ? e.kneelD * (1 - sstep(0.3, 1, f)) : 0;
  if (knees) {
    // kneeling: hips down onto the heels; as he tips over the hips come back up along his body (the legs stretch out behind him)
    st = shiftStance(st, 0, D.kneel.drop * kd, mirrorBones(D.kneel.bones, m), kd);
    st = shiftStance(st, 0, 0, D.kneel.upper, e.kneelD * (1 - f));   // slumped while he kneels, straightening as he goes down
    // as he pitches forward about the knees the shins stay flat on the ground: the knees open by the fall angle
    st = shiftStance(st, 0, 0, { LeftLeg: [-1, 0, 0], RightLeg: [-1, 0, 0] }, e.fall);
  }
  st = shiftStance(st, 0, (D.crumple || 0) * Math.sin(Math.PI * f), mirrorBones(D.bones, m), Math.max(f, knees ? e.kneelD * 0.5 : 0));
  // the hands let go: straight toward where they will lie, or (on his knees) first dropping to hang loose by his sides
  const H = knees && D.kneel.hands, k0 = H ? sstep(0, 0.35, e.dieT) : 0;
  const k = H ? sstep(0.05, 0.95, f) : Math.max(0.35 * sstep(0, 0.25, e.dieT), sstep(0.05, 0.95, f)), kg = Math.max(k, k0);
  const out = { ...st, gun: null, hands: {}, poles: {}, curl: {}, thumb: {}, twist: {}, wrist: {} };
  for (const s of ['R', 'L']) {
    const o = m > 0 ? s : s === 'R' ? 'L' : 'R', h = D.hands[o], p = D.elbows[o];   // mirrored: his right hand takes the pose's left
    let hs = st.hands[s], ps = st.poles[s];
    if (H) {   // hanging by his sides, down with his hips as he sinks onto his knees
      const hh = H[o], hp = D.kneel.elbows[o], dy = D.kneel.drop * kd;
      hs = hs.clone().lerp(_dv.set(hh[0] * m, hh[1] - dy, hh[2]), k0); ps = ps.clone().lerp(_dv.set(hp[0] * m, hp[1] - dy, hp[2]), k0);
    }
    out.hands[s] = hs.clone().lerp(_dv.set(h[0] * m, h[1], h[2] || 0), k);
    out.poles[s] = ps.clone().lerp(_dv.set(p[0] * m, p[1], p[2]), k);
    out.curl[s] = lerp(st.curl[s], FLOOR.grip, kg); out.thumb[s] = lerp(st.thumb[s], FLOOR.grip, kg);
    out.twist[s] = lerp(st.twist[s], 0, kg); out.wrist[s] = lerp3(st.wrist[s], [0, 0, 0], kg);
  }
  return out;
}
const _hp = new V3(), _dv = new V3();
// 0 walking .. 1 running, from his speed (GAIT.run)
export const runBlend = e => (e.death ? 0 : sstep(GAIT.run.from, GAIT.run.to, e.mv * 3));
// poses soldier e for this frame (stance, hip turn, flinch, kick; legs onto his planted feet while he is up); returns the stance used
export function poseEnemy(e) {
  let st = currentStance(e);
  const extra = {}, G = e.gait, gait = !!(G && G.on && !e.death), run = runBlend(e);
  const add = (n, v, m) => { const a = extra[n] || [0, 0, 0]; extra[n] = [a[0] + v[0] * m, a[1] + v[1] * m, a[2] + v[2] * m]; };
  if (gait) {
    // the hips go down as far as the legs need to reach the planted feet (and the gun and hands with them)
    st = shiftStance(st, 0, G.drop, {}, 0);
    // the hips turn toward the way he is going; the spine turns back so his chest (and the gun) stay on his aim
    if (Math.abs(G.hipYaw) > 0.002) { add('Hips', [0, G.hipYaw, 0], 1); add('Spine', [0, -0.45, 0], G.hipYaw); add('Spine1', [0, -0.35, 0], G.hipYaw); add('Spine2', [0, -0.2, 0], G.hipYaw); }
    // the hips turn and roll with the steps, the shoulders back against them; leaning into a run
    const mk = sstep(0.15, 1.2, G.spd);
    if (mk > 0.01) {
      const ph = G.ph * 2 * Math.PI, tw = -Math.sin(ph) * GAIT.hips.tw * mk, roll = Math.cos(ph) * GAIT.hips.sway * mk * (1 - run * 0.5);
      add('Hips', [0, tw, roll], 1); add('Spine', [0, -tw * 0.8, -roll * 0.7], 1);
      for (const n in GAIT.lean) add(n, GAIT.lean[n], run);
    }
  }
  // flinch by where he was hit (FLINCH in poses.js): head snaps back, body doubles over, the hit shoulder twists back, the hit leg buckles
  let drop = 0, wl = 1, wr = 1;
  if (e.flinch > 0 && e.hitPart) {
    const F = FLINCH[e.hitPart], k = Math.sin(Math.min(1, e.flinch) * Math.PI / 2);
    for (const n in F.bones || {}) add(n, F.bones[n], k);
    for (const n in F.sided || {}) add(n, F.sided[n], k * e.hitSide);
    if (F.legBones) {
      const s = e.hitSide > 0 ? 'Left' : 'Right'; for (const n in F.legBones) add(s + n, F.legBones[n], k);
      if (s === 'Left') wl = 1 - 0.8 * k; else wr = 1 - 0.8 * k;   // the hit leg gives way: its own turns, not the planted foot
    }
    drop = (F.drop || 0) * k * (1 - e.kneelV);
  }
  // kicking a grenade away (KICK): the right leg swings up to the kick and back down
  if (e.kickT >= 0 && !e.death) { const k = Math.sin(Math.min(1, e.kickT / ENEMY_EVADE.kickT) * Math.PI); for (const n in KICK.bones) add(n, KICK.bones[n], k); wr = Math.min(wr, 1 - k); }
  // a melee blow (enemies/melee.js): the chest turns to his left to draw the gun back, then swings across to his right
  if (e.meleeT >= 0 && !e.death) { const [w, s] = meleePhase(e.meleeT); for (const n in MELEE_SWING.wind) add(n, MELEE_SWING.wind[n], w); for (const n in MELEE_SWING.strike) add(n, MELEE_SWING.strike[n], s); }
  applyStance(e.rig, e.gunLoose ? null : e.rifle, st, { bones: extra, drop, shiftX: e.death ? 0 : LEAN.hip * e.leanV });
  // the Luger hand's wrist is turned (straight in line with the forearm), which swings the palm off the grip: put the palm on it
  if (e.weapon === 'luger' && st.gun && !e.gunLoose && !e.throwPose && !e.death) palmOnto(e.rig, 'R', e.rig.root.parent.localToWorld(gunToBody(st.gun, e.grips.R, _hp)), st);
  if (gait) gaitLegs(e, wl, wr);
  // the grenade sits in the throwing fist until it is released
  const showNade = !!e.throwPose && !e.nadeReleased;
  e.nade.visible = showNade;
  if (showNade) { e.body.worldToLocal(handPoint(e.rig, 'R', _hp)); e.nade.position.copy(_hp); e.nade.rotation.set(NADE_TILT[e.throwPose] || 0, 0, 0); }
  return st;
}
