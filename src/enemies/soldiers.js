// Enemy soldiers: the rigged German soldier (enemies/rig.js) with his gun, hit boxes that ride on his bones, and poseEnemy,
// which picks the stance (carry / aim blend, reload and grenade animations from enemies/poses.js) every frame.
import * as THREE from 'three';
import { V3, sstep, lerp, clamp } from '../core/util.js';
import { enemies, enemyParts } from '../core/state.js';
import { scene } from '../render/renderer.js';
import { SM, M } from '../render/materials.js';
import { addBaked } from '../render/baked.js';
import { ENEMY, ENEMY_GRENADE, ENEMY_GRIPS, ENEMY_EVADE } from '../core/config.js';
import { LEVEL } from '../levels/index.js';
import { resetWeapon, MAG_RAKE } from './weaponAnim.js';
import { makeWorldFlash, K98_MODEL, MP40_MODEL, LUGER_MODEL, STG44_MODEL, MG42_MODEL, MG34_MODEL, MG_MUZZLE_Z, mgDrum, partsOf, k98Bolt, addNade, lugerToggleParts } from '../weapons/guns.js';
import { mgGrip } from './mgman.js';
import { makeRig, applyStance, resolveStance, blendStances, sampleAnim, animAt, handPoint, palmOnto, shiftStance, gunToBody } from './rig.js';
import { SOLDIER_TYPES } from './uniforms.js';
import { skillOf, skillStats } from './skill.js';
import { STANCES, ANIMS, ANIM_BLEND, NADE_TILT, GAIT, KNEEL, HUNCH, DUCK, CROUCH, MG_HUNCH, SIT, LEAN, READY, BLIND, BLIND_SIDE, FLINCH, DEATH, FLOOR, KICK, MELEE_SWING } from './poses.js';
import { meleePhase } from './melee.js';
import { resetGait, gaitLegs, floorFeet } from './gait.js';
import { groundAt } from '../player/collide.js';
import { startPlan } from './route.js';
import { helmetBack, showHelmet } from './helmet.js';
import { seatHome } from './flakcrew.js';

// hand points on gun w in gun-group space: the player's grip points, turned with the model (rifleM; ENEMY_GRIPS in core/config.js)
const GRIPS = {};
const gunGrips = w => GRIPS[w] ||= (G => ({ R: [-G.R[0], G.R[1], -G.R[2] + 0.08], L: [-G.L[0], G.L[1], -G.L[2] + 0.08] }))(ENEMY_GRIPS[w]);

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
  if (e.ownFlash) { e.flashM.visible = false; e.flashM = e.ownFlash; e.rifle.children[0].visible = true; }   // he was on a placed machine gun (enemies/mgman.js)
  e.mgMt = null; e.mgOn = false; e.mgIdea = null;
  Object.assign(e, {
    seated: !!(e.def && e.def.seat), sitV: e.def && e.def.seat ? 1 : 0, hopT: -1, hop: null,   // on a firing flak gun's seat (enemies/flakcrew.js)
    x: e.home.x, z: e.home.z, y: e.home.y, vy: 0, yaw: e.home.yaw, hp: ENEMY.maxHp, alive: true, alert: false, los: false, losT: Math.random() * 0.3,
    shootT: 1, walk: 0, mv: 0, aim: 0, fall: 0, fallV: 0, thud: false, flash: 0, grenades: e.home.grenades, gT: -1, nadeCd: ENEMY_GRENADE.firstDelay, throwPose: null, nadeReleased: false, burstLeft: 0, burstT: 0, snd: [], burstMoving: false, stuckT: 0, sideT: 0, sideDir: 1, hits: [], path: null,
    kickTry: false, kickTo: null, kickT: -1, kicked: false, meleeT: -1, meleeCd: 0, meleeHit: false,   // kicking a grenade away (enemies/tactics.js evade)
    drop: 0, dropNades: 0,   // ammo and grenades on his body once he is dead (player/pickup.js; e.nade is his grenade mesh)
    pi: 0, waitT: Math.random() * 2, posed: null,
    range: rnd(e.weapon === 'mp40' ? ENEMY.rangeMP40 : e.weapon === 'stg44' ? ENEMY.rangeSTG44 : e.weapon === 'mg42' || e.weapon === 'mg34' ? ENEMY.rangeMG : e.weapon === 'luger' ? ENEMY.rangeLuger : ENEMY.rangeK98),
    // hearing (enemies/hearing.js): seconds left on watch, and where the noise came from
    awareT: 0, heardX: 0, heardZ: 0, noticeK: 0, noticeAt: null,   // noticeK: how far he is to noticing the player by sight (sight.js noticeStep)
    // tactics (enemies/tactics.js): tac = 'none' | 'move' | 'cover' | 'open' | 'chase' | 'evade'; cover = the chosen cover point
    tac: 'none', cover: null, phase: 'hide', phaseT: 0, coverT: 0, thinkT: Math.random() * 0.5, moveT: 0, noLosT: 0,
    role: null, covering: false, flankSide: 0, roleT: 0, supp: 0, evadeG: null, evadeT: 0, heardNade: null, eye: 1.6,
    // where and when he last saw the player (suppressing fire, rushes), a rush's time left, a top-up reload wanted
    seenX: e.home.x, seenZ: e.home.z, seenY: e.home.y, seenT: -99, rushT: 0, blindT: 0, wantReload: false,
    pinT: -99, pinRollT: -99, pinRolled: false, pinBlind: false, blindUp: 0,   // pinned down: when, and whether he fires back blind this time (tactics.js inCover)
    // how long he has kept the player in sight, and since when he has not seen him (his aim settles: ENEMY_FIRE.warm*)
    sightT: 0, unseenT: 9,
    // what he knows of where the player is, once alerted (enemies/know.js): kT < 0 = nothing yet; search state (tactics.js search)
    kx: 0, ky: 0, kz: 0, kT: -1, kvx: 0, kvz: 0, kSeen: false, bx: 0, by: 0, bz: 0, bDone: -1, kHeardT: -99,
    sx: 0, sz: 0, sy: 0, sN: 0, sFrom: -1, sSpot: null, sLookT: 0, sLookYaw: 0, sMoveT: 0,
    kneel: 0, kneelV: 0, mgV: 0, mgVel: 0, lean: 0, leanV: 0, ready: 0, readyV: 0, crouch: 0, crouchV: 0, duck: 0, duckV: 0, runTurn: false,
    yawVel: 0, aimVel: 0, kneelVel: 0, leanVel: 0, readyVel: 0, blindVel: 0, crouchVel: 0, duckVel: 0,   // the speeds of their springs (EASE in poses.js; ai.js)
    dropD: 0, dropVel: 0, bounce: 0,   // a dying soldier's hip drop easing out, his bounce as he lands (death.js)
    blindFiring: false, blindSide: 0, blindV: 0, burstMode: 1,   // blind fire over cover (tactics.js inCover; BLIND pose), how his burst aims (combat.js)
    // hit reaction and death (enemies/death.js)
    hitPart: null, hitSide: 0, hitX: 0, hitZ: 0, hitFw: 0, hitLf: 0, limpT: 0, death: null, deathSide: 1, dieT: 0, kneelD: 0, fitY: 0, landT: 0,
    stagT: 0, stagX: 0, stagZ: 0, stagD: 0,   // knocked back by a hit (ai.js)
    shotAtT: -99, dodgeT: 0, dodgeCd: 0, dodgeSeen: null, dodgeDir: 1, dodgeLen: 1,   // side-stepping the player's fire (tactics.js dodge)
    expo: 1, boosted: false, surpriseT: -99, call: null,   // an officer's +1 rating (tactics.js updateSquad), a surprised moment open to a sneak blow (player/melee.js)
    clearAt: null,   // a spawned copy's body: when it may be cleared away (logic/world.js)
  });
  if ('basePatrol' in e) e.patrol = e.basePatrol;   // (a route's end may have given him another)
  startPlan(e, e.basePlan);   // the level logic's route, pace, alerted (enemies/route.js)
  if (e.sk && e.sk.skill !== e.skill) e.sk = skillStats(e.skill);   // an officer's boost from the last life ends
  e.body.rotation.set(0, 0, 0); e.body.position.set(0, 0, 0);
  resetGait(e); holdGun(e); helmetBack(e);   // a helmet knocked off (enemies/helmet.js) back on his head
  resetWeapon(e);
}
// puts his gun back in his hands (he drops it when he dies: enemies/death.js)
export function holdGun(e) {
  if (e.rifle.parent !== e.body) e.body.add(e.rifle);
  e.gunLoose = null; e.rifle.visible = true;
}

// the rig look of a soldier type (enemies/uniforms.js): uniform sheet and layout, belt kit, helmet (with its emblems) or cap;
// face = index of SM.faces; armband: the type's armband uniform (armbandSheet) instead of the plain one; hat: his headgear
// ('helmet' | 'cap' | 'none'; default the type's hat)
export function typeLook(type, face, armband, hat) {
  const t = SOLDIER_TYPES[type] || SOLDIER_TYPES.infantry;
  return { layout: t.layout, body: (armband && SM.armbands[type]) || SM.types[type], decal: SM.decal, decals: t.decals || null, face: SM.faces[face % SM.faces.length], kit: SM.kit, helmet: SM.helmets[type] || SM.helmet, helmetUv: t.helmetUv || null, cap: SM.caps[type], capModel: t.capModel || 'cap', showKit: !!t.kit, hat: hat || t.hat || 'helmet' };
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
function addEnemy(x, z, yaw, patrol, officer, type = 'infantry', weapon, grenades, skill, y = 0) {
  const g = new THREE.Group(); scene.add(g);
  const body = new THREE.Group(); g.add(body);
  if (!SOLDIER_TYPES[type]) type = 'infantry';
  weapon ||= typeWeapon(SOLDIER_TYPES[type]);   // the level's weapon, else one of the type's (enemies/uniforms.js), else the Kar98
  const e = { g, body, home: { x, z, yaw, grenades, y: groundAt(x, z, y + 0.3) }, patrol: patrol || null, parts: [], officer, type };
  e.skill = skillOf(skill, type); e.sk = skillStats(e.skill);   // AI rating and what it gives him (ENEMY_SKILL)
  // no count in the level data: his type's (SOLDIER_TYPES grenades, enemies/uniforms.js), else his rating's (ENEMY_SKILL nades)
  if (grenades == null) e.home.grenades = SOLDIER_TYPES[type].grenades ?? Math.floor(e.sk.nades + 1e-6);
  e.face = Math.floor(Math.random() * SM.faces.length);
  // every other soldier of the types with an armband uniform (the SS) wears the armband, of those with an altHat (the pilot) that hat;
  // counted in spawn order, the first one included
  const t = SOLDIER_TYPES[type], everyOther = k => !!t[k] && soldiers.filter(o => SOLDIER_TYPES[o.type][k]).length % 2 === 0;
  e.armband = everyOther('armbandSheet');
  e.hat = everyOther('altHat') ? t.altHat : t.hat || 'helmet';
  e.helmet = e.hat === 'helmet';   // steel helmet: head hits can glance off (ENEMY.helmetFrom)
  e.rig = makeRig(body, typeLook(type, e.face, e.armband, e.hat));
  for (const h of HITBOXES) { const m = hitBox(e.rig, h); if (m) { m.userData = { enemy: e, part: h.part, side: h.bone.startsWith('Left') ? 1 : h.bone.startsWith('Right') ? -1 : 0 }; e.parts.push(m); } }
  // the gun: the same baked model as the player's, turned to point +z, with the grip at the gun group's origin
  e.rifle = new THREE.Group(); e.rifle.rotation.order = 'YXZ'; body.add(e.rifle);
  const rifleM = new THREE.Group(); rifleM.rotation.y = Math.PI; rifleM.position.z = 0.08; e.rifle.add(rifleM);
  e.weapon = ['mp40', 'luger', 'stg44', 'mg42', 'mg34'].includes(weapon) ? weapon : 'k98';
  // the StG 44 and the MGs are built and moved as the MP40 (cocking handle, magazine / belt drum)
  const mg = e.weapon === 'mg42' || e.weapon === 'mg34', stg = e.weapon === 'stg44', mp40 = e.weapon === 'mp40' || stg || mg, luger = e.weapon === 'luger';
  e.grips = gunGrips(e.weapon);
  // the Kar98 model also carries the stripper clip (player reload only): the enemy rifle leaves it out
  const gunModel = mg ? (e.weapon === 'mg42' ? MG42_MODEL : MG34_MODEL) : stg ? STG44_MODEL : mp40 ? MP40_MODEL : luger ? LUGER_MODEL : { meshes: K98_MODEL.meshes.filter(m => m.mat !== 'clip') };
  const mgM = mg && M['e' + e.weapon];
  const gunParts = addBaked(gunModel, rifleM, mg ? { body: mgM, bolt: mgM, mag: mgM, cover: mgM, bipodL: mgM, bipodR: mgM } : stg ? { body: M.estg44, bolt: M.estg44, mag: M.estg44 } : mp40 ? { body: M.emp40, bolt: M.emp40, mag: M.emp40 }
    : luger ? { body: M.eluger, block: M.eluger, link: M.eluger, rear: M.eluger, mag: M.eluger } : { body: M.ek98, bolt: M.ek98 });
  if (luger) {
    // the toggle breaks up on each shot and cocks on reload; the magazine drops out of the grip and is replaced (weaponAnim.js)
    e.toggle = lugerToggleParts(rifleM, gunParts);
    e.mag = partsOf(gunModel, gunParts, 'mag')[0];
  } else if (mp40) {
    // the baked cocking knob moves back on each round; the baked magazine drops out and is replaced on reload (weaponAnim.js)
    e.bolt = partsOf(gunModel, gunParts, 'bolt')[0];
    e.mag = mg ? mgDrum(rifleM, gunModel, gunParts, e.weapon, M.emg42) : partsOf(gunModel, gunParts, 'mag')[0];   // the MG 34 hangs the MG 42's drum
  } else {
    // the baked bolt turns and slides about its own axis (weaponAnim.js), as the player's does
    e.bolt = k98Bolt(rifleM, partsOf(gunModel, gunParts, 'bolt'));
  }
  e.gunBox = new THREE.Box3().setFromObject(rifleM);   // the gun's size in its own group's space (built at the origin): where it rests when dropped
  e.flashM = makeWorldFlash(e.rifle,mp40 ? 0.03 : luger ? 0 : 0.058, mg ? 0.08 - MG_MUZZLE_Z[e.weapon] : stg ? 0.63 : mp40 ? 0.55 : luger ? 0.21 : 0.86, luger ? 0.6 : 1);   // Luger: muzzle 0.13 m ahead of the model origin; StG 44: 0.55
  // the grenade in his throwing hand (the baked Stielhandgranate), placed at the fist by poseEnemy; he grips the bottom of the handle
  e.nade = new THREE.Group(); e.nade.visible = false; body.add(e.nade);
  addNade(e.nade, M.grenade, 0.06);
  return e;
}

// every soldier built, in order: the level's (hidden ones too), then the copies the level logic spawned. `enemies` (core/state.js)
// holds those in the world now; the others are out (e.out): hidden ones not yet shown, ones the logic hid, bodies cleared away
// (e.cleared: still counted as killed). Saved games go by the index in this list.
export const soldiers = [];
const planOf = d => ({ route: d.route, pace: d.pace, atEnd: d.atEnd, stick: d.stick, alerted: d.alerted, combat: d.combat });
// a soldier from level data d (a LEVEL.enemies entry); a copy (copyOf: his template's index in soldiers) takes the spawn's words over
// d's own plan. Hidden ones (d.hidden) are built out of the world
function buildSoldier(d, over = null, copyOf = null) {
  const e = addEnemy(d.x, d.z, d.yaw, d.patrol, d.officer, d.type, d.weapon, d.grenades, d.skill, d.y || 0);
  e.sid = d.sid || null; e.name = d.name || null;   // layout shape id and name: the level logic finds him by them
  if (d.mount) e.home.y = d.y || 0;   // fixed to a gun (enemies/mgman.js): on the floor he was placed on (a vehicle's bed: no walkable floor)
  if (d.seat) { e.def = d; seatHome(e); }   // a firing flak gun's crew: on its seat (enemies/flakcrew.js)
  Object.assign(e, { def: d, basePatrol: e.patrol, basePlan: { ...planOf(d), ...over }, copyOf, over });
  e.out = !!d.hidden && copyOf === null; e.came = !e.out; e.cleared = false; e.g.visible = !e.out;   // came: in the world at least once
  soldiers.push(e); if (!e.out) enemies.push(e);
  resetEnemy(e);
  return e;
}
for (const d of LEVEL.enemies) buildSoldier(d);
refreshEnemyParts();

// the level logic's spawn (logic/world.js): a fresh copy of soldier t where t was placed, with the spawn's words (over)
export function spawnCopy(t, over) {
  const e = buildSoldier(t.def, over, soldiers.indexOf(t));
  refreshEnemyParts();
  return e;
}
// into the world (show) / out of it (hide; cleared: a dead copy's body cleared away, still counted as killed)
export function bringIn(e) {
  if (!e.out) return;
  e.out = false; e.came = true; e.cleared = false; e.g.visible = true; if (e.alive) e.rifle.visible = true; showHelmet(e, true);
  enemies.push(e); refreshEnemyParts();
}
export function sendOut(e, cleared = false) {
  if (e.out) return;
  e.out = true; e.cleared = cleared; e.g.visible = false; e.rifle.visible = false; showHelmet(e, false);   // (his gun and a knocked-off helmet too: they lie in the scene)
  enemies.splice(enemies.indexOf(e), 1);
  refreshEnemyParts();
}
// a run starts over (session.js): the copies gone, every soldier back where he was placed, the hidden ones out of the world
export function resetSoldiers() {
  for (let i = soldiers.length - 1; i >= 0; i--) {
    const e = soldiers[i]; if (e.copyOf === null) continue;
    scene.remove(e.g); if (e.rifle.parent) e.rifle.parent.remove(e.rifle);
    soldiers.splice(i, 1);
  }
  enemies.length = 0;
  for (const e of soldiers) {
    e.out = !!(e.def && e.def.hidden); e.came = !e.out; e.cleared = false; e.g.visible = !e.out;
    if (!e.out) enemies.push(e);
    resetEnemy(e);
  }
  refreshEnemyParts();
}

// the stance this soldier shows right now, resolved and blended (also used by the pose editor through e.posed)
// how far into an animation's own stances he is at time t: eased in over ANIM_BLEND s from its start and back out over its last ANIM_BLEND s
export const animIn = (A, t) => { const T = A.keys[A.keys.length - 1][0]; return sstep(0, ANIM_BLEND, t) * (1 - sstep(T - ANIM_BLEND, T, t)); };
const _sitP = new V3();
export function currentStance(e) {
  if (e.posed) return e.posed(e);   // debug/posetune.js override
  // on a machine gun standing in the level (enemies/mgman.js): held the way a soldier carrying that MG holds it (its stances and
  // grips: both arms forward, elbows down); poseEnemy then puts the hands onto the placed gun's grips
  const wp = e.mgOn && e.mgMt && !e.death ? e.mgMt.def.weapon : e.weapon, grips = wp === e.weapon ? e.grips : gunGrips(wp);
  // the Luger's magazine slides along its raked grip (back as it goes down: -z in gun-group space, the model is turned round)
  const parts = { bolt: [0, 0, -(e.boltBack || 0) * 0.085], mag: [0, e.magY || 0, wp === 'luger' ? (e.magY || 0) * MAG_RAKE : 0] };
  const get = (set, name) => resolveStance(STANCES[set][name], grips, parts);
  // his carry / aim blend, and over it the reload or the grenade throw, blended in from it and back out to it (animIn)
  const A = e.throwPose ? ANIMS.nade.throw : e.reloading ? ANIMS[wp].reload : null, at = e.throwPose ? e.gT : e.rel, w = A ? animIn(A, at) : 0;
  let st = w < 1 ? blendStances(get(wp, 'carry'), get(wp, 'aim'), sstep(0.3, 0.85, e.aim)) : null;
  if (w > 0) { const set = e.throwPose ? 'nade' : wp, an = sampleAnim(A, at, n => get(set, n)); st = st ? blendStances(st, an, w) : an; }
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
    // ducked right down behind low cover: sat back on his heel, folded over (DUCK)
    const d = Math.min(e.duckV, e.kneelV); if (d > 0.01) st = shiftStance(st, 0, DUCK.drop * d, DUCK.bones, d);
  }
  // half-crouched over cover he cannot see over kneeling (CROUCH); not while kneeling
  const cr = e.crouchV * (1 - e.kneelV); if (cr > 0.01) st = shiftStance(st, 0, CROUCH.drop * cr, CROUCH.bones, cr);
  // standing at a machine gun (enemies/mgman.js): hunched over it (MG_HUNCH); his hands go onto its grips below
  const mh = e.mgV * (1 - e.kneelV); if (mh > 0.01) st = shiftStance(st, 0, MG_HUNCH.drop * mh, MG_HUNCH.bones, mh);
  // seated on a firing flak gun (enemies/flakcrew.js): hips down onto the seat, thighs forward, both hands held out in front (SIT); his
  // gun put away (shown again once he is half way off it)
  const sv = e.sitV || 0;
  if (sv > 0.01) {
    st = shiftStance(st, 0, SIT.drop * sv, SIT.bones, sv);
    for (const s of ['R', 'L']) { st.hands[s].lerp(_sitP.set(...SIT.hands[s]), sv); st.poles[s].lerp(_sitP.set(...SIT.poles[s]), sv); }
    st.curl = { R: lerp(st.curl.R, SIT.curl, sv), L: lerp(st.curl.L, SIT.curl, sv) };
    if (sv > 0.5) st.gun = null;
  }
  // blind fire: over low cover the gun held up over the top, head ducked (BLIND); round high cover the gun pushed out past the edge,
  // canted, head kept in (BLIND_SIDE; his half lean comes from the lean below)
  if (e.blindV > 0.01 && st.gun) {
    if (e.blindSide) e.blindSideP = e.blindSide; else if (e.blindV < 0.03) e.blindSideP = 0;   // the side stays while the pose eases out
    const p = st.gun.pos, B = BLIND_SIDE, sd = e.blindSideP || 0;
    if (sd) {
      st = moveGun(st, [sd * B.out, B.up, B.fwd], [0, 0, sd * B.cant], e.blindV);
      // one-handed: the left hand lets go of the gun and braces against the cover (body point B.free, mirrored to the far side)
      st.hands.L = st.hands.L.clone().lerp(_bf.set(-sd * B.free[0], B.free[1], B.free[2]), e.blindV);
      st.curl = { ...st.curl, L: lerp(st.curl.L, B.freeCurl, e.blindV) };
      st = shiftStance(st, 0, 0, B.bones, e.blindV);
    }
    else st = shiftStance(moveGun(st, [-p[0] * BLIND.centre, BLIND.y + (e.blindUp || 0) - p[1], BLIND.z - p[2]], BLIND.rot, e.blindV), 0, 0, BLIND.bones, e.blindV);   // (higher over taller cover: e.blindUp, tactics.js)
  }
  // waiting behind high cover for his turn to lean out: knees bent, gun at the ready
  if (e.readyV > 0.01) st = shiftStance(st, 0, READY.drop * e.readyV, READY.bones, e.readyV);
  // leaning round high cover: + to his left, - to his right; the hips go that way too (poseEnemy), so the gun and hands go with them
  if (Math.abs(e.leanV) > 0.01) {
    st = shiftStance(st, (LEAN.shift + LEAN.hip) * e.leanV, LEAN.drop * Math.abs(e.leanV), LEAN.bones, e.leanV);
    if (LEAN.turn) st = shiftStance(st, 0, 0, LEAN.turn, Math.abs(e.leanV));   // (the chest into the gun, either way)
  }
  if (e.death) st = deathStance(e, st);
  return st;
}
// resolved stance st with its gun moved d (body space) and turned by r, both x k; the hands on the gun (within 0.45 m of its grip)
// go with it, their elbows rising with it; a hand elsewhere (the Luger's free hand) stays. Returns a new stance
const _gm = new THREE.Matrix4(), _gi = new THREE.Matrix4(), _ge = new THREE.Euler(0, 0, 0, 'YXZ'), _gq = new THREE.Quaternion(), _gp = new V3(), ONE3 = new V3(1, 1, 1);
const gunMatrix = (g, out) => out.compose(_gp.set(g.pos[0], g.pos[1], g.pos[2]), _gq.setFromEuler(_ge.set(g.rot[0], g.rot[1], g.rot[2])), ONE3);
function moveGun(st, d, r, k) {
  if (!st.gun) return st;
  const g = { pos: [st.gun.pos[0] + d[0] * k, st.gun.pos[1] + d[1] * k, st.gun.pos[2] + d[2] * k], rot: [st.gun.rot[0] + r[0] * k, st.gun.rot[1] + r[1] * k, st.gun.rot[2] + r[2] * k] };
  gunMatrix(st.gun, _gi).invert(); gunMatrix(g, _gm).multiply(_gi);   // old gun placement -> new
  const out = { ...st, gun: g, hands: {}, poles: {} };
  for (const s of ['R', 'L']) {
    const h = st.hands[s], on = Math.hypot(h.x - st.gun.pos[0], h.y - st.gun.pos[1], h.z - st.gun.pos[2]) < 0.45;
    out.hands[s] = on ? h.clone().applyMatrix4(_gm) : h.clone();
    out.poles[s] = st.poles[s].clone(); if (on) out.poles[s].y += d[1] * k;
  }
  return out;
}
// hand s of resolved stance st moved w (0..1) of the way to gun-group point p, its fingers and thumb closing into a fist
const _wk = new V3(), _bf = new V3();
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
// hit reactions (FLINCH in poses.js): a hit's weight on a curve peaking at p s: 0 -> 1 -> back to 0, easing in and out (no snap)
const pulse = (t, p) => { const u = t / p; return u <= 0 ? 0 : u * u * Math.exp(2 - 2 * u); };
// every frame: ages soldier e's hits (e.hits, newest first: combat.js hitEnemy) and weighs them for poseEnemy (h.wi impact, h.wp pain;
// hits close together add up to at most 1.3 of one); while he is up (tilt) his whole body leans with them, tipped by the pain (rock)
// and pushed along the shot (tilt). A dead soldier's body is turned by enemies/death.js instead.
export function tickHits(e, dt, tilt = true) {
  const H = e.hits;
  while (H.length && H[H.length - 1].t > FLINCH.pain * 5) H.pop();
  let si = 0, sp = 0;
  for (const h of H) { h.t += dt; h.wi = pulse(h.t, FLINCH.impact); h.wp = pulse(h.t, FLINCH.pain); si += h.wi; sp += h.wp; }
  const ki = si > 1.3 ? 1.3 / si : 1, kp = sp > 1.3 ? 1.3 / sp : 1;
  let rx = 0, rz = 0;
  for (const h of H) {
    h.wi *= ki; h.wp *= kp;
    const F = FLINCH[h.part]; rx += h.wi * F.tilt * h.fw - h.wp * F.rock; rz -= h.wi * F.tilt * h.lf;
  }
  if (tilt) { e.body.rotation.x = clamp(rx, -0.4, 0.4); e.body.rotation.z = clamp(rz, -0.4, 0.4); }
}
// 0 walking .. 1 running, from his speed (GAIT.run)
export const runBlend = e => (e.death ? 0 : sstep(GAIT.run.from, GAIT.run.to, e.mv * 3));
// poses soldier e for this frame (stance, hip turn, flinch, kick; legs onto his planted feet while he is up); returns the stance used
export function poseEnemy(e) {
  let st = currentStance(e);
  const extra = {}, G = e.gait, gait = !!(G && G.on && !e.death), run = runBlend(e);
  const add = (n, v, m) => { const a = extra[n] || [0, 0, 0]; extra[n] = [a[0] + v[0] * m, a[1] + v[1] * m, a[2] + v[2] * m]; };
  if (gait) {
    // the hips go down as far as the legs need to reach the planted feet (and the gun and hands with them)
    st = shiftStance(st, 0, G.drop * G.w, {}, 0);   // (fading as a kneel takes the legs over: at full it jumped up the moment he knelt)
  } else if (e.death && e.dropD > 0.001) st = shiftStance(st, 0, e.dropD, {}, 0);   // dying: that drop eases out (death.js)
  if (gait) {
    // the hips turn toward the way he is going; the spine turns back so his chest (and the gun) stay on his aim
    if (Math.abs(G.hipYaw) > 0.002) { add('Hips', [0, G.hipYaw, 0], 1); add('Spine', [0, -0.45, 0], G.hipYaw); add('Spine1', [0, -0.35, 0], G.hipYaw); add('Spine2', [0, -0.2, 0], G.hipYaw); }
    // the hips turn and roll with the steps, the shoulders back against them; leaning into a run
    const mk = sstep(0.15, 1.2, G.spd);
    if (mk > 0.01) {
      const ph = G.ph * 2 * Math.PI, tw = -Math.sin(ph) * GAIT.hips.tw * mk, roll = Math.cos(ph) * GAIT.hips.sway * mk * (1 - run * 0.5);
      add('Hips', [0, tw, roll], 1); add('Spine', [0, -tw * 0.8, -roll * 0.7], 1);
      for (const n in GAIT.lean) add(n, GAIT.lean[n], run);
    }
    // on stairs (gait.js G.climb: + going up, - going down, eased): leaning into the climb, or sitting back a little going down
    const cl = G.climb || 0;
    if (Math.abs(cl) > 0.01) { const L = cl > 0 ? GAIT.stair.up : GAIT.stair.down; for (const n in L) add(n, L[n], Math.abs(cl)); }
  }
  // hit reactions (FLINCH in poses.js, weighed by tickHits): jolted along the shot (the head snaps away from it, the chest is thrown
  // back or forward, the hit shoulder twists), then the hurt (the body doubles over, the hit leg buckles)
  let drop = 0, wl = 1, wr = 1;
  for (const h of e.hits) {
    const F = FLINCH[h.part];
    if (h.wi > 0.001) {
      for (const n in F.push) add(n, [F.push[n][0] * h.fw, 0, -F.push[n][1] * h.lf], h.wi);
      for (const n in F.sided || {}) add(n, F.sided[n], h.wi * h.side);
    }
    if (h.wp > 0.001) {
      for (const n in F.bones || {}) add(n, F.bones[n], h.wp);
      if (F.legBones) {
        const s = h.side > 0 ? 'Left' : 'Right'; for (const n in F.legBones) add(s + n, F.legBones[n], h.wp);
        if (s === 'Left') wl = Math.min(wl, 1 - 0.8 * h.wp); else wr = Math.min(wr, 1 - 0.8 * h.wp);   // the hit leg gives way: its own turns, not the planted foot
      }
      drop += (F.drop || 0) * h.wp * (1 - e.kneelV);
    }
  }
  // kicking a grenade away (KICK): the right leg swings up to the kick and back down
  if (e.kickT >= 0 && !e.death) { const k = Math.sin(Math.min(1, e.kickT / ENEMY_EVADE.kickT) * Math.PI); for (const n in KICK.bones) add(n, KICK.bones[n], k); wr = Math.min(wr, 1 - k); }
  // a melee blow (enemies/melee.js): the chest turns to his left to draw the gun back, then swings across to his right
  if (e.meleeT >= 0 && !e.death) { const [w, s] = meleePhase(e.meleeT); for (const n in MELEE_SWING.wind) add(n, MELEE_SWING.wind[n], w); for (const n in MELEE_SWING.strike) add(n, MELEE_SWING.strike[n], s); }
  applyStance(e.rig, e.gunLoose ? null : e.rifle, st, { bones: extra, drop, shiftX: LEAN.hip * e.leanV });   // dying, the lean eases out (death.js)
  // the Luger hand's wrist is turned (straight in line with the forearm), which swings the palm off the grip: put the palm on it
  if (e.weapon === 'luger' && !e.mgOn && st.gun && !e.gunLoose && !e.throwPose && !e.death) palmOnto(e.rig, 'R', e.rig.root.parent.localToWorld(gunToBody(st.gun, e.grips.R, _hp)), st);
  // on a machine gun standing in the level (enemies/mgman.js): his hands on its grip and stock
  if (e.mgOn && !e.death) for (const s of ['R', 'L']) palmOnto(e.rig, s, mgGrip(e, s, _hp), st);
  if (gait) gaitLegs(e, wl, wr);
  if (!e.death && e.alive) floorFeet(e);   // (no foot through the floor: kneeling down, getting up, leaning low)
  // the grenade sits in the throwing fist until it is released (it shows once the hand is most of the way to it), turning with the throw's keys
  const showNade = !!e.throwPose && !e.nadeReleased && animIn(ANIMS.nade.throw, e.gT) > 0.5;
  e.nade.visible = showNade;
  if (showNade) {
    const [a, b, w] = animAt(ANIMS.nade.throw, e.gT);
    e.body.worldToLocal(handPoint(e.rig, 'R', _hp)); e.nade.position.copy(_hp); e.nade.rotation.set(lerp(NADE_TILT[a] || 0, NADE_TILT[b] || 0, w), 0, 0);
  }
  return st;
}
