// Rigged enemy soldier: one skinned body (src/models/soldier_rig.json, baked once by tools/bake_rig.py) posed at runtime.
// A pose ("stance", see enemies/poses.js) says where the gun is, where each hand goes, where the elbows point, and
// how some bones turn. applyStance() places the gun, turns the bones, solves both arms onto their hand targets with
// two-bone IK, and curls the fingers. blendStances() mixes two stances, sampleAnim() plays a keyed list of stances.
//
// Bone frames: every bone's rest frame is aligned with the body axes (x = soldier's left, y = up, z = forward), so a
// rotation [x, y, z] (radians, Euler order YXZ) means the same on every bone: +x pitches the bone's far end forward
// and down... for a bone pointing up (spine, neck, head) +x leans it forward; for a leg (pointing down) +x swings it back.
import * as THREE from 'three';
import { V3, lerp } from '../core/util.js';
import { bakedGeo } from '../render/baked.js';
import RIG from '../models/soldier_rig.json';
import CAP from '../models/soldier_cap.json';
import CAP2 from '../models/soldier_cap2.json';
import { CAP2_FIT } from '../core/config.js';
import { LAYOUTS } from './uniforms.js';

export const BONE_NAMES = RIG.bones.map(b => b.name);
const f32 = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Float32Array(a.buffer); };
const REST = RIG.bones.map(b => new V3(...b.pos));   // rest head positions in body space
const IDX = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
const childOf = i => RIG.bones.findIndex(b => b.parent === i);

// ---------------------------------------------------------------- geometry (decoded once, shared by every soldier)
const clampTo = (a, lo, hi) => Math.min(hi, Math.max(lo, a));
// The baked model (tools/bake_rig.py) has five meshes: 'uniform' (body, hands, collar), 'face' (head skin, its own UVs on a
// face picture with the top in shadow), 'kit' (belt pouches, shovel, bayonet: shown per soldier type), 'helmet' and 'cap'.
// The uniform is textured from a uniform sheet by position; the source's own UVs are not used. Each vertex is sorted by the
// bone that moves it most, then mapped by where it sits in the rest pose (T-pose, facing +z) onto the sheet region drawn for
// that part. The regions of each sheet are LAYOUTS in enemies/uniforms.js (sheet pixels); BODY is this model's measurements
// (written by the bake): torso half width / depth and centre z, hem, belt and collar heights. Angle round the torso: 0 = front,
// 90 = his left side, 180 = his back (ellipse halfW x halfD, so 45 is the front corner). The front block covers up to sideDeg
// each way (its face up to faceDeg), the back block the rest. Legs: hip and knee heights, sole y 0.
const BODY = RIG.body;
const SIDE = s => (s.startsWith('Left') ? 'Left' : s.startsWith('Right') ? 'Right' : '');
const part = n => /Head|Neck/.test(n) ? 'head' : /Hand/.test(n) ? 'hand' : /(Fore)?Arm$/.test(n) ? 'arm'
  : /UpLeg/.test(n) ? 'thigh' : /Leg$/.test(n) ? 'shin' : /Foot|Toe/.test(n) ? 'foot' : 'torso';   // shoulders go with the torso
const lerpTo = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;
// round a limb: 0 at its underside, 0.25 front, 0.5 top / outside, 0.75 back (seam underneath, out of sight)
const round = (dy, dz) => (((Math.atan2(dy, dz) + Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI);
const legAxis = (s, a, b) => { const p0 = REST[IDX[s + a]], p1 = REST[IDX[s + b]]; return [(p0.x + p1.x) / 2, (p0.z + p1.z) / 2]; };
const AX = { thigh: { Left: legAxis('Left', 'UpLeg', 'Leg'), Right: legAxis('Right', 'UpLeg', 'Leg') },
  shin: { Left: legAxis('Left', 'Leg', 'Foot'), Right: legAxis('Right', 'Leg', 'Foot') } };
const domPart = (j, w, i) => { const n = BONE_NAMES[w.getX(i) >= w.getY(i) ? j.getX(i) : j.getY(i)]; return [part(n), SIDE(n)]; };
// a point on a strip (uniforms.js): t along the limb, u round it, both 0..1 -> sheet pixel
const onStrip = (S, t, u) => {
  const al = lerpTo(S.along[0], S.along[1], t), ar = lerpTo(S.around[0], S.around[1], u);
  return S.dir === 'h' ? [al, ar] : [ar, al];
};
function uniformUV(geo, L) {
  const p = geo.attributes.position, uv = geo.attributes.uv, j = geo.attributes.skinIndex, w = geo.attributes.skinWeight, B = BODY;
  const piece = UNIFORM_PIECE;   // per vertex: source body piece (0 = torso, arms, head; 1 = legs; 2 = hands), or null
  const set = (i, [px, py]) => uv.setXY(i, px / 1024, 1 - py / 1024);
  const F = L.front, K = L.back, fc = F.centre ?? (F.faceRight + F.faceLeft) / 2, kc = (K.left + K.right) / 2;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), sd0 = domPart(j, w, i);
    // the tunic skirt is part of the torso piece but rides the thigh bones: map it as the tunic, not as the trouser legs
    const [k, s] = piece && piece[i] === 0 && (sd0[0] === 'thigh' || sd0[0] === 'shin' || sd0[0] === 'foot') ? ['torso', ''] : sd0;
    const sd = s === 'Left' ? 'L' : 'R';
    if (k === 'arm' || k === 'hand') {
      // arms are straight out sideways in the rest pose: along = distance from the shoulder joint, round = angle about the arm
      const sh = REST[IDX[s + 'Arm']], wr = REST[IDX[s + 'Hand']], d = Math.abs(x - sh.x), dw = Math.abs(wr.x - sh.x), u = round(y - sh.y, z - sh.z);
      set(i, d < dw ? onStrip(L.sleeve[sd], d / dw, u) : onStrip(L.hand[sd], clampTo((d - dw) / B.handLen, 0, 1), u));
    } else if (k === 'thigh' || k === 'shin' || k === 'foot') {
      const thigh = k === 'thigh', [cx, cz] = AX[thigh ? 'thigh' : 'shin'][s];
      let u = (Math.atan2(x - cx, z - cz) + Math.PI) / (2 * Math.PI); if (s === 'Left') u = 1 - u;   // mirrored: both legs alike
      const t = thigh ? clampTo((B.hip - y) / (B.hip - B.knee), 0, 1) : clampTo((B.knee - y) / B.knee, 0, 1);
      set(i, onStrip(L[thigh ? 'thigh' : 'shin'][sd], t, u));
    } else {
      // torso; sheet row for this height: hem -> belt -> top, each stretch on its own. The top row (shoulder straps) follows the
      // top of the body: the collar at the neck, sloping down to the shoulder tops (BODY neckX / shoulderX / shoulderY)
      const top = B.shoulderY == null ? B.collar
        : lerpTo(B.collar, B.shoulderY, clampTo((Math.abs(x) - B.neckX) / (B.shoulderX - B.neckX), 0, 1));
      // near the top only (topWidenFrom -> top) the front picture is spread topWiden times wider and wraps topSide degrees
      // further round towards the back, and its rows keep climbing as the surface runs back over the flat shoulder tops
      // (topBack metres of row height per metre back): its upper corners (collar patches) lie on top of the shoulders while
      // the chest below keeps its shape
      const tw0 = B.topWidenFrom == null ? 0 : clampTo((y - B.topWidenFrom) / (top - B.topWidenFrom), 0, 1), tw = tw0 * tw0 * (3 - 2 * tw0);
      const ys = y + (B.topBack || 0) * tw * (B.cz - z);
      const rowAt = R => ys < B.belt ? lerpTo(R.hem, R.belt, clampTo((ys - B.hem) / (B.belt - B.hem), 0, 1))
        : lerpTo(R.belt, R.top, clampTo((ys - B.belt) / (top - B.belt), 0, 1));
      const phi = Math.atan2(x / B.halfW, (z - B.cz) / B.halfD) / DEG, a = Math.abs(phi), left = phi > 0;
      const side = B.sideDeg + (B.topSide || 0) * tw;
      if (a <= side) {
        const face = left ? F.faceLeft : F.faceRight, edge = left ? F.left : F.right;
        const af = a / (1 + (B.topWiden || 0) * tw);
        let px = af <= B.faceDeg ? lerpTo(fc, face, af / B.faceDeg) : lerpTo(face, edge, clampTo((af - B.faceDeg) / (side - B.faceDeg), 0, 1));
        // the flat shoulder tops: seen from above, the angle round the body runs front to back there, so the columns come
        // from how far out he is instead (topPx sheet pixels per metre from the centre line), blended in towards the top
        if (B.topPx) {
          const dir = Math.sign(face - fc), lo = Math.min(fc, edge), hi = Math.max(fc, edge);
          px = lerpTo(px, clampTo(fc + dir * Math.abs(x) * B.topPx, lo, hi), tw);
        }
        set(i, [px, rowAt(F)]);
      } else {
        // back.topWiden (optional, per layout): the back picture is spread that much wider at the top, blended in from the belt
        // up (it takes fewer sheet columns there, so a sheet whose back narrows towards the collar still covers his shoulders)
        const kw = K.topWiden ? 1 + K.topWiden * clampTo((ys - B.belt) / (top - B.belt), 0, 1) : 1;
        set(i, [kc + (lerpTo(left ? K.left : K.right, kc, (a - side) / (180 - side)) - kc) / kw, rowAt(K)]);
      }
    }
  }
  uv.needsUpdate = true;
}
// skinned geometry of a baked mesh (its own UVs kept)
function skinnedGeo(m) {
  const g = bakedGeo(m).clone();
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(f32(m.skin)), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(f32(m.wt), 4));
  return g;
}
const MESH = Object.fromEntries(RIG.meshes.map(m => [m.mat, m]));
// the officer's peaked cap comes from its own bake (tools/bake_cap.py: fresh UVs, 1024 px picture), not the rig's 'cap' mesh
const GEO = { face: skinnedGeo(MESH.face), kit: skinnedGeo(MESH.kit), helmet: skinnedGeo(MESH.helmet), cap: skinnedGeo(CAP) };
// steel helmet painted from a patch of the uniform sheet (a look's helmetUv = [x0, x1, y0, y1] in sheet pixels, y from the top); one geometry per patch
const HELMET_GEOS = {};
const helmetGeo = uv => {
  const key = uv.join();
  if (!HELMET_GEOS[key]) {
    const g = GEO.helmet.clone(), a = g.attributes.uv, [x0, x1, y0, y1] = uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, (x0 + a.getX(i) * (x1 - x0)) / 1024, 1 - (y1 - a.getY(i) * (y1 - y0)) / 1024);
    HELMET_GEOS[key] = g;
  }
  return HELMET_GEOS[key];
};
GEO.cap2 = skinnedGeo(CAP2);   // old-style officer cap (tools/bake_cap2.py), swapped in by a look's capModel
{ // fit it a little looser and further forward (CAP2_FIT): every vertex rides the Head bone, so a plain move is enough
  const g = GEO.cap2, c = new THREE.Vector3(); g.computeBoundingBox(); g.boundingBox.getCenter(c);
  g.translate(-c.x, -c.y, -c.z); g.scale(CAP2_FIT.scale, CAP2_FIT.scale, CAP2_FIT.scale); g.translate(c.x, c.y + CAP2_FIT.dy, c.z + CAP2_FIT.dz);
}
const BODY_GEOS = {}, RIGS = [];
// the uniform mesh mapped with one sheet layout; built once per layout and shared
const UNIFORM_PIECE = MESH.uniform.part ? f32(MESH.uniform.part) : null;
export function bodyGeo(layoutName) {
  if (!BODY_GEOS[layoutName]) { const g = skinnedGeo(MESH.uniform); uniformUV(g, LAYOUTS[layoutName]); BODY_GEOS[layoutName] = g; }
  return BODY_GEOS[layoutName];
}
const BONE_INV = REST.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));

// ---------------------------------------------------------------- one soldier's rig
// parent: the soldier's body group (body space). look: { layout (key of LAYOUTS), body, face, kit, helmet, cap (materials),
// showKit (belt kit on / off), helmetUv (patch of the uniform sheet the helmet is painted from, or null), hat ('helmet' | 'cap' | null) }. Returns the rig object used by applyStance.
// setLook(rig, look) changes any of it afterwards (uniform, kit, headgear, face).
export function makeRig(parent, look) {
  const bones = RIG.bones.map((b, i) => {
    const bone = new THREE.Bone(); bone.name = b.name; bone.rotation.order = 'YXZ';
    const pp = b.parent >= 0 ? REST[b.parent] : new V3();
    bone.position.copy(REST[i]).sub(pp);
    return bone;
  });
  RIG.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent] : parent).add(bones[i]));
  const skeleton = new THREE.Skeleton(bones, BONE_INV.map(m => m.clone()));
  const skin = (geo, material) => { const sm = new THREE.SkinnedMesh(geo, material); sm.frustumCulled = false; parent.add(sm); sm.bind(skeleton, new THREE.Matrix4()); return sm; };
  const body = skin(bodyGeo(look.layout), look.body), face = skin(GEO.face, look.face), kit = skin(GEO.kit, look.kit);
  const helmet = skin(GEO.helmet, look.helmet), cap = skin(GEO.cap, look.cap);
  const meshes = [body, face, kit, helmet, cap];
  const by = Object.fromEntries(bones.map(b => [b.name, b]));
  const arm = s => {
    const P = s === 'R' ? 'Right' : 'Left';
    const up = by[P + 'Arm'], fo = by[P + 'ForeArm'], hand = by[P + 'Hand'];
    const iU = IDX[P + 'Arm'], iF = IDX[P + 'ForeArm'], iH = IDX[P + 'Hand'], tip = childOf(IDX[P + 'HandMiddle1']);
    return {
      up, fo, hand, L1: REST[iF].distanceTo(REST[iU]), L2: REST[iH].distanceTo(REST[iF]),
      handLen: REST[iH].distanceTo(REST[tip >= 0 ? tip : iH]) * 0.6,   // the grip point sits this far past the wrist (mid palm)
      axis: new V3().subVectors(REST[iF], REST[iU]).normalize(),        // rest direction of the arm (straight out sideways)
      fingers: BONE_NAMES.filter(n => n.startsWith(P + 'Hand') && n !== P + 'Hand').map(n => by[n]),
      sign: s === 'R' ? 1 : -1,
    };
  };
  const leg = s => {
    const P = s === 'R' ? 'Right' : 'Left', iU = IDX[P + 'UpLeg'], iK = IDX[P + 'Leg'], iF = IDX[P + 'Foot'];
    return { up: by[P + 'UpLeg'], lo: by[P + 'Leg'], foot: by[P + 'Foot'], L1: REST[iK].distanceTo(REST[iU]), L2: REST[iF].distanceTo(REST[iK]),
      axU: new V3().subVectors(REST[iK], REST[iU]).normalize(), axL: new V3().subVectors(REST[iF], REST[iK]).normalize() };
  };
  const rig = { root: bones[0], bones: by, skeleton, meshes, body, face, kit, helmet, cap, look: {}, arms: { R: arm('R'), L: arm('L') }, legs: { R: leg('R'), L: leg('L') } };
  setLook(rig, look); RIGS.push(rig);
  return rig;
}
// tuning (?test): __g.rig.tuneBody({ collar, shoulderY, faceDeg, ... }) changes the uniform mapping's BODY measurements and
// re-maps every soldier at once; returns BODY. Copy the values into BODY in tools/bake_rig.py to keep them.
// tuning (?test): __g.rig.tuneLayout('panzergrenadier', { front: { faceRight: 580 } }) changes one sheet layout (LAYOUTS in
// enemies/uniforms.js, merged one level deep) and re-maps the soldiers; returns the layout. Copy the values into uniforms.js.
export function tuneLayout(name, o = {}) {
  const L = LAYOUTS[name];
  for (const k in o) L[k] = typeof o[k] === 'object' && !Array.isArray(o[k]) && L[k] ? { ...L[k], ...o[k] } : o[k];
  delete BODY_GEOS[name];
  for (const r of RIGS) if (r.look.layout === name) r.body.geometry = bodyGeo(name);
  return JSON.parse(JSON.stringify(L));
}
export function tuneBody(o = {}) {
  Object.assign(BODY, o);
  for (const k in BODY_GEOS) delete BODY_GEOS[k];
  for (const r of RIGS) r.body.geometry = bodyGeo(r.look.layout);
  return { ...BODY };
}
// changes a rig's look: any of { layout, body, face, kit, helmet, cap, showKit, hat } (see makeRig); returns the previous look
export function setLook(rig, look) {
  const prev = { ...rig.look };
  Object.assign(rig.look, look);
  const L = rig.look;
  if (look.layout) rig.body.geometry = bodyGeo(L.layout);
  for (const k of ['body', 'face', 'kit', 'helmet', 'cap']) if (look[k]) rig[k].material = look[k];
  if (look.capModel) rig.cap.geometry = GEO[look.capModel];
  if (look.helmetUv !== undefined) rig.helmet.geometry = look.helmetUv ? helmetGeo(look.helmetUv) : GEO.helmet;
  rig.kit.visible = !!L.showKit;
  rig.helmet.visible = L.hat === 'helmet'; rig.cap.visible = L.hat === 'cap';
  return prev;
}

// ---------------------------------------------------------------- two-bone arm IK (world space)
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
const vS = new V3(), vT = new V3(), vP = new V3(), vD = new V3(), vE = new V3(), vU = new V3(), vV = new V3(), vN = new V3(), vB = new V3(), vX = new V3();
const REST_FWD = new V3(0, 0, 1);
// basis rotation: maps the rest frame (a = arm axis, f = forward, a x f) onto (u, b, u x b)
const vF = new V3();
function basisQuat(out, a, f, u, b) {
  vF.copy(f).addScaledVector(a, -f.dot(a)).normalize();               // forward made exactly square to the arm axis
  vX.crossVectors(a, vF); _r.makeBasis(a, vF, vX).transpose();        // rest basis, inverted (orthonormal)
  vN.crossVectors(u, b); _m.makeBasis(u, b, vN).multiply(_r);
  return out.setFromRotationMatrix(_m);
}
// sets a bone's local rotation so that its world rotation becomes q (world)
function setWorldQuat(bone, q) { bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(q)); bone.updateMatrixWorld(true); }

// two-bone IK (world space): bones up -> lo; L2 runs from lo's head to the target point (an arm: wrist + hand to the grip).
// T: target, P: pole point (the middle joint goes toward it); axU / axL: rest directions of the two bones and restBend the
// way lo bends at rest, all in body axes (arm: forward, the elbow; leg: back, the knee); twist turns lo about its own axis.
// w < 1 blends from the pose the bones already have (forward kinematics) toward the solved one.
const _fkU = new THREE.Quaternion(), _fkL = new THREE.Quaternion(), REST_BACK = new V3(0, 0, -1);
function solve2(up, lo, L1, L2, axU, axL, restBend, T, P, twist, sign, bodyQ, w = 1) {
  up.updateMatrixWorld(true);
  up.getWorldPosition(vS);
  if (w < 1) { up.getWorldQuaternion(_fkU); lo.getWorldQuaternion(_fkL); }
  vD.subVectors(T, vS); let d = vD.length(); const dm = (L1 + L2) * 0.999;
  if (d > dm) { vD.multiplyScalar(dm / d); d = dm; }
  if (d < 1e-4) return;
  vD.divideScalar(d);
  const a1 = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a1 * a1));
  vP.subVectors(P, vS); vP.addScaledVector(vD, -vP.dot(vD));
  if (vP.lengthSq() < 1e-8) vP.set(0, -1, 0);
  vP.normalize();
  vE.copy(vS).addScaledVector(vD, a1).addScaledVector(vP, h);       // elbow / knee
  vU.subVectors(vE, vS).normalize();                                  // upper bone direction
  vV.copy(vS).addScaledVector(vD, d).sub(vE).normalize();             // lower bone direction
  // bend direction: the lower bone's lean away from the upper one; straight -> away from the pole
  vB.copy(vV).addScaledVector(vU, -vV.dot(vU));
  if (vB.lengthSq() < 1e-6) vB.copy(vP).multiplyScalar(-1);
  vB.normalize();
  // rest frame: bone axis and the rest bend direction, both in world via the body rotation
  const ra = vT.copy(axU).applyQuaternion(bodyQ), rf = new V3().copy(restBend).applyQuaternion(bodyQ);
  // a bone's world rotation at rest is the body's rotation, so the swing (rest -> target, in world) goes on top of it
  basisQuat(_q, ra, rf, vU, vB).multiply(bodyQ);
  setWorldQuat(up, w < 1 ? _fkU.slerp(_q, w) : _q);
  vN.crossVectors(vU, vB);                                            // the hinge stays shared
  const fb = new V3().crossVectors(vN, vV).normalize();
  basisQuat(_q, axL === axU ? ra : new V3().copy(axL).applyQuaternion(bodyQ), rf, vV, fb);
  if (twist) _q.premultiply(new THREE.Quaternion().setFromAxisAngle(vV, twist * sign));
  _q.multiply(bodyQ);
  setWorldQuat(lo, w < 1 ? _fkL.slerp(_q, w) : _q);
}
// hand target T and elbow pole point P are world positions; twist turns the forearm about its own axis (radians)
function solveArm(A, T, P, twist, bodyQ) { solve2(A.up, A.fo, A.L1, A.L2 + A.handLen, A.axis, A.axis, REST_FWD, T, P, twist, A.sign, bodyQ); }
const _bodyQ = new THREE.Quaternion();
// arm s ('R' | 'L') onto a world grip point T, elbow toward world point P (after applyStance; e.g. a dead soldier's hands laid on the floor)
export function solveArmWorld(rig, s, T, P, twist = 0) { rig.root.parent.getWorldQuaternion(_bodyQ); solveArm(rig.arms[s], T, P, twist, _bodyQ); }
// leg s ('R' | 'L'): ankle onto world point T, knee toward world point P; w blends from the leg's present pose (after applyStance)
export function solveLeg(rig, s, T, P, w = 1) {
  const G = rig.legs[s]; rig.root.parent.getWorldQuaternion(_bodyQ);
  solve2(G.up, G.lo, G.L1, G.L2, G.axU, G.axL, REST_BACK, T, P, 0, 1, _bodyQ, w);
}
// lays hand s flat (a dead soldier's hand on the floor): along the forearm's heading, palm down (up: palm up), blended in by k
const _lq = new THREE.Quaternion(), _lr = new THREE.Quaternion();
export function layHand(rig, s, k = 1, up = false) {
  const A = rig.arms[s];
  A.fo.getWorldPosition(vS); A.hand.getWorldPosition(vE);
  vD.subVectors(vE, vS); vD.y = 0; if (vD.lengthSq() < 1e-8 || k <= 0) return;
  _lq.setFromUnitVectors(A.axis, vD.normalize());
  if (up) _lq.multiply(_lr.setFromAxisAngle(A.axis, Math.PI));
  if (k < 1) { A.hand.getWorldQuaternion(_fkU); _lq.copy(_fkU.slerp(_lq, k)); }
  setWorldQuat(A.hand, _lq);
}
// sets foot s to world rotation q (e.g. flat on the ground, turned its own way), blended by w from its present rotation
export function setFootWorld(rig, s, q, w = 1) {
  const f = rig.legs[s].foot;
  if (w < 1) { f.getWorldQuaternion(_fkU); q = _fkU.slerp(q, w); }
  setWorldQuat(f, q);
}
// rest measurements of the legs (body space, metres): hip joint, ankle height, hip-to-ankle length
const iHip = IDX.LeftUpLeg, iKnee = IDX.LeftLeg, iAnk = IDX.LeftFoot;
export const LEGS = { hipX: REST[iHip].x, hipY: REST[iHip].y, hipZ: REST[iHip].z, ankleY: REST[iAnk].y,
  len: REST[iKnee].distanceTo(REST[iHip]) + REST[iAnk].distanceTo(REST[iKnee]) };

// ---------------------------------------------------------------- stances
// A resolved stance (what blend/sample produce) has: gun {pos, rot} | null, hands {R, L} as body-space points,
// poles {R, L} body-space points, bones {name: [x, y, z]}, curl {R, L}, thumb {R, L}, twist {R, L}, wrist {R, L} [x, y, z].
const tmpM = new THREE.Matrix4(), tmpE = new THREE.Euler(0, 0, 0, 'YXZ'), tmpQ = new THREE.Quaternion(), tmpV = new V3();
// gun-space point -> body space for a gun at {pos, rot} (the enemy gun group, rotation order YXZ)
export function gunToBody(gun, p, out = new V3()) {
  tmpE.set(gun.rot[0], gun.rot[1], gun.rot[2]); tmpQ.setFromEuler(tmpE);
  tmpM.compose(tmpV.set(...gun.pos), tmpQ, new V3(1, 1, 1));
  return out.set(p[0], p[1], p[2]).applyMatrix4(tmpM);
}
// the grip point of hand s ('R' | 'L') in the rest pose (T-pose), body space: a stance hand { rest: true } goes here
export function restGrip(s) {
  const P = s === 'R' ? 'Right' : 'Left', h = REST[IDX[P + 'Hand']], m = REST[childOf(IDX[P + 'HandMiddle1'])];
  return new V3().subVectors(m, h).multiplyScalar(0.6).add(h);
}
// turns a stance from enemies/poses.js into a resolved one for this soldier. grips: {R, L} hand points in enemy gun space.
// parts: optional {bolt, mag} offsets in gun space (moving parts the hands can follow during reloads).
export function resolveStance(st, grips, parts = {}) {
  const out = { gun: st.gun ? { pos: [...st.gun.pos], rot: [...st.gun.rot] } : null, hands: {}, poles: {}, bones: { ...(st.bones || {}) }, drop: st.drop || 0,
    curl: { R: 0.8, L: 0.8, ...(st.curl || {}) }, thumb: { R: 0.6, L: 0.6, ...(st.thumb || {}) }, twist: { R: 0, L: 0, ...(st.twist || {}) },
    wrist: { R: [0, 0, 0], L: [0, 0, 0], ...(st.wrist || {}) } };
  for (const s of ['R', 'L']) {
    const h = st.hands ? st.hands[s] : 'grip';
    let p;
    if (h === 'grip' || h == null) p = gunToBody(out.gun, grips[s]);
    else if (h.rest) p = restGrip(s);
    else if (h.body) p = new V3(...h.body);
    else {   // { gun: [x, y, z] } or { bolt | mag: [x, y, z] }: a point in gun space, moved with that part
      const off = h.bolt ? parts.bolt : h.mag ? parts.mag : null, q = h.gun || h.bolt || h.mag;
      p = gunToBody(out.gun, off ? [q[0] + off[0], q[1] + off[1], q[2] + off[2]] : q);
    }
    out.hands[s] = p;
    out.poles[s] = new V3(...(st.poles && st.poles[s] ? st.poles[s] : s === 'R' ? [-0.55, 1.2, 0] : [0.55, 1.2, 0]));
  }
  return out;
}
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// mixes two resolved stances: t = 0 gives a, 1 gives b. A missing gun (grenade) snaps at the halfway point.
export function blendStances(a, b, t) {
  if (t <= 0) return a; if (t >= 1) return b;
  const bones = {};
  for (const k of new Set([...Object.keys(a.bones), ...Object.keys(b.bones)])) bones[k] = lerp3(a.bones[k] || [0, 0, 0], b.bones[k] || [0, 0, 0], t);
  const gun = a.gun && b.gun ? { pos: lerp3(a.gun.pos, b.gun.pos, t), rot: lerp3(a.gun.rot, b.gun.rot, t) } : t < 0.5 ? a.gun : b.gun;
  const two = f => ({ R: f('R'), L: f('L') });
  return {
    gun, bones, drop: lerp(a.drop || 0, b.drop || 0, t),
    hands: two(s => a.hands[s].clone().lerp(b.hands[s], t)), poles: two(s => a.poles[s].clone().lerp(b.poles[s], t)),
    curl: two(s => lerp(a.curl[s], b.curl[s], t)), thumb: two(s => lerp(a.thumb[s], b.thumb[s], t)),
    twist: two(s => lerp(a.twist[s], b.twist[s], t)), wrist: two(s => lerp3(a.wrist[s], b.wrist[s], t)),
  };
}
// a resolved stance moved as a whole: the gun, hands and elbow poles shifted by dx (body x, his left) and down by
// drop (the hips go down with it), plus bone turns scaled by k (e.g. kneeling, leaning round cover). Returns a new stance.
export function shiftStance(st, dx, drop, bones, k) {
  const out = { ...st, bones: { ...st.bones }, drop: (st.drop || 0) + drop, hands: {}, poles: {} };
  if (st.gun) out.gun = { pos: [st.gun.pos[0] + dx, st.gun.pos[1] - drop, st.gun.pos[2]], rot: st.gun.rot };
  for (const s of ['R', 'L']) { out.hands[s] = st.hands[s].clone(); out.hands[s].x += dx; out.hands[s].y -= drop; out.poles[s] = st.poles[s].clone(); out.poles[s].x += dx; out.poles[s].y -= drop; }
  for (const n in bones) { const a = out.bones[n] || [0, 0, 0], b = bones[n]; out.bones[n] = [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
  return out;
}
const smooth = t => t * t * (3 - 2 * t);
// anim: { keys: [[time, stanceName], ...] } (poses.js ANIMS); get(name) resolves a stance by name. Blends between keys.
export function sampleAnim(anim, t, get) {
  const k = anim.keys;
  if (t <= k[0][0]) return get(k[0][1]);
  for (let i = 0; i < k.length - 1; i++) {
    if (t < k[i + 1][0]) return blendStances(get(k[i][1]), get(k[i + 1][1]), smooth((t - k[i][0]) / (k[i + 1][0] - k[i][0])));
  }
  return get(k[k.length - 1][1]);
}

// finger curl about the hand's own axes (rest: fingers straight out sideways, palm down)
const FINGER_MAX = 1.5, THUMB_MAX = 1.0;
const _bq = new THREE.Quaternion(), _hp = new V3(), _wp = new V3();
// poses the whole soldier. rig: makeRig result; gunGroup: the soldier's gun group (placed here); st: a resolved stance.
// extra: { bones, drop, shiftX } added on top (hip turn, flinch, look; drop lowers the hips, shiftX moves them to his left),
// applied before the arms are solved. The legs are solved onto planted feet afterwards (enemies/gait.js).
export function applyStance(rig, gunGroup, st, extra = {}) {
  for (const b of rig.skeleton.bones) b.quaternion.identity();
  rig.root.position.y = REST[0].y - (st.drop || 0) - (extra.drop || 0);   // kneeling lowers the hips (the legs fold under by their bone turns)
  rig.root.position.x = REST[0].x + (extra.shiftX || 0);
  for (const src of [st.bones, extra.bones || {}]) for (const k in src) {
    const b = rig.bones[k]; if (!b) continue;
    tmpE.set(src[k][0], src[k][1], src[k][2]); b.quaternion.multiply(tmpQ.setFromEuler(tmpE));
  }
  if (gunGroup) {
    gunGroup.visible = !!st.gun;
    if (st.gun) { gunGroup.position.set(...st.gun.pos); gunGroup.rotation.set(st.gun.rot[0], st.gun.rot[1], st.gun.rot[2]); }
  }
  const body = rig.root.parent;
  body.updateMatrixWorld(true);
  body.getWorldQuaternion(_bq);
  for (const s of ['R', 'L']) {
    const A = rig.arms[s];
    body.localToWorld(_hp.copy(st.hands[s])); body.localToWorld(_wp.copy(st.poles[s]));
    solveArm(A, _hp, _wp, st.twist[s], _bq);
    const w = st.wrist[s]; tmpE.set(w[0], w[1], w[2]); A.hand.quaternion.setFromEuler(tmpE);
    for (const f of A.fingers) {
      const thumb = f.name.includes('Thumb');
      const amt = thumb ? st.thumb[s] * THUMB_MAX : st.curl[s] * FINGER_MAX * (/[1]$/.test(f.name) ? 0.7 : 0.45);
      if (thumb) f.quaternion.setFromAxisAngle(_hp.set(1, 0, 0), amt * 0.5);
      else f.quaternion.setFromAxisAngle(_hp.set(0, 0, 1), A.sign * amt);   // fingers bend down towards the palm (right: -x -> -y, left: +x -> -y)
    }
  }
  rig.root.updateMatrixWorld(true);
}
// world position of a hand's grip point (for releases, e.g. the grenade); out = V3
export function handPoint(rig, s, out = new V3()) {
  const A = rig.arms[s]; A.hand.updateMatrixWorld(true);
  return out.copy(A.axis).multiplyScalar(A.handLen).applyMatrix4(A.hand.matrixWorld);
}
// after applyStance: re-aims arm s so the palm itself (handPoint) lands on world point W. The arm is solved for a hand straight
// along the forearm; a turned wrist (stance wrist, e.g. the Luger's) swings the palm off that point, so the target is moved by
// the miss and the arm solved again (twice is enough: the miss hardly changes with the small move)
const _ht = new V3(), _hpo = new V3(), _hm = new V3(), _hq = new THREE.Quaternion();
export function palmOnto(rig, s, W, st) {
  const A = rig.arms[s], body = rig.root.parent;
  body.getWorldQuaternion(_hq);
  body.localToWorld(_ht.copy(st.hands[s])); body.localToWorld(_hpo.copy(st.poles[s]));
  for (let i = 0; i < 2; i++) {
    _ht.add(_hm.subVectors(W, handPoint(rig, s, _hm)));
    solveArm(A, _ht, _hpo, st.twist[s], _hq);
    A.up.updateMatrixWorld(true);
  }
}
