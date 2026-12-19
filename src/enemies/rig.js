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
import { CAP2_FIT, FACE_SKIN } from '../core/config.js';
import { LAYOUTS, DECALS } from './uniforms.js';
import { ANIM_DRIFT } from './poses.js';

export const BONE_NAMES = RIG.bones.map(b => b.name);
const f32 = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Float32Array(a.buffer); };
const REST = RIG.bones.map(b => new V3(...b.pos));   // rest head positions in body space
const IDX = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
const childOf = i => RIG.bones.findIndex(b => b.parent === i);

// ---------------------------------------------------------------- geometry (decoded once, shared by every soldier)
const clampTo = (a, lo, hi) => Math.min(hi, Math.max(lo, a));
// The baked model (tools/bake_rig.py) has five meshes: 'uniform' (body, hands, collar), 'face' (head skin, its own UVs on a
// face picture with the top in shadow), 'kit' (belt pouches, shovel, bayonet: shown per soldier type), 'helmet' and 'cap'.
// The uniform is textured from a uniform sheet by position; the source's own UVs are not used. Each triangle is given one body
// part (uniformUV below), then its corners are mapped by where they sit in the rest pose (T-pose, facing +z) onto the sheet
// region drawn for that part. The regions of each sheet are LAYOUTS in enemies/uniforms.js (sheet pixels); BODY is this model's measurements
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
// the leg's axis (x, z) at height y on side s: through the hip, knee and ankle joints (the angle round the leg is taken about it)
const legAxisAt = (s, y) => {
  const h = REST[IDX[s + 'UpLeg']], k = REST[IDX[s + 'Leg']], a = REST[IDX[s + 'Foot']];
  const [p, q] = y > k.y ? [h, k] : [k, a], t = clampTo((y - p.y) / (q.y - p.y), 0, 1);
  return [p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t];
};
const domPart = (j, w, i) => { const n = BONE_NAMES[w.getX(i) >= w.getY(i) ? j.getX(i) : j.getY(i)]; return [part(n), SIDE(n)]; };
// a point on a strip (uniforms.js): t along the limb, u round it, both 0..1 -> sheet pixel
const onStrip = (S, t, u) => {
  const al = lerpTo(S.along[0], S.along[1], t), ar = lerpTo(S.around[0], S.around[1], u);
  return S.dir === 'h' ? [al, ar] : [ar, al];
};
// Each TRIANGLE gets one region of the sheet (the mesh is not indexed: every triangle has its own three corners), and all
// three corners are mapped in that region. Mapped corner by corner, a triangle with corners in two regions (torso and sleeve
// at the shoulder, thigh and boot at the knee, the tunic front and back on his side) or on both sides of a limb's seam smeared
// the whole stretch of sheet between them across the body.
//   region: hands = the hand piece; legs: trousers down to where the leg narrows (BOOT_SPLIT), boot below; the tunic piece: sleeve out past
//   the shoulder joint (ARM_X), else the tunic front or back block by the angle of the triangle's centre.
const ARM_X = BODY.shoulderX ?? 0.2;   // |x| of a tunic triangle's centre past which it is sleeve (the shoulder joint is at 0.185)
// trousers -> boots where the lower leg narrows: the trouser leg (radius 10 cm) runs from the knee down to y 0.30, tucks in and
// the boot shaft (5 cm) starts at 0.285 (rings of the leg mesh; nothing between the knee at 0.48 and 0.32). Trouser strips run
// from the hip to BOOT_TOP, boot strips from BOOT_TOP to the sole; a leg triangle whose centre is above BOOT_SPLIT is trouser
// (the tuck under the trouser leg included), below it boot. A split between two rings would cut through triangles (saw teeth).
const BOOT_TOP = 0.29, BOOT_SPLIT = 0.27;
// the angle round a limb of each corner, kept on the same side of the limb's seam as the triangle's centre (else clamped)
const unwrap = (u, uc) => clampTo(u + Math.round(uc - u), 0, 1);
// Torso triangles cut along level planes (heights, metres). A triangle maps its piece of the sheet evenly between its three
// corners, so where the sheet rows bend (the belt, a layout's pinned rows) inside a triangle the picture sheared and
// stretched (the torso's rings of corners are 12-17 cm apart: pockets came out bent and long). Cut there, every bend lies on
// corners. tag(i) for the triangle whose first corner is i: 0 / 1 = torso front / back block (cut, and its pieces keep it),
// -1 = left whole (its region decided as before). New corners lie on the triangle's edges, interpolated from the edge's two
// ends taken lower first: the neighbour across the edge gets the same corner (no cracks), skin weights blended (four
// strongest bones kept). Returns { geo, piece (per corner, or null), tags (per triangle) }.
function cutTorso(src, piece, heights, tag) {
  const A = src.attributes, names = Object.keys(A), P = A.position;
  const corner = i => { const c = {}; for (const n of names) { const a = A[n], s = a.itemSize; c[n] = Array.from(a.array.subarray(i * s, i * s + s)); } return c; };
  const between = (c0, c1, h) => {
    const [a, b] = c0.position[1] <= c1.position[1] ? [c0, c1] : [c1, c0], t = (h - a.position[1]) / (b.position[1] - a.position[1]), c = {};
    for (const n of names) {
      if (n === 'skinIndex') continue;
      if (n === 'skinWeight' && a.skinIndex) {
        const m = new Map();
        for (const [q, f] of [[a, 1 - t], [b, t]]) for (let k = 0; k < 4; k++) if (q.skinWeight[k] > 0) m.set(q.skinIndex[k], (m.get(q.skinIndex[k]) || 0) + q.skinWeight[k] * f);
        const top = [...m].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0);
        while (top.length < 4) top.push([0, 0]);
        c.skinIndex = top.map(x => x[0]); c.skinWeight = top.map(x => x[1] / sum);
        continue;
      }
      c[n] = a[n].map((v, k) => v + (b[n][k] - v) * t);
    }
    return c;
  };
  const split = (tri, h) => {
    const s = tri.map(c => { const d = c.position[1] - h; return d > 1e-5 ? 1 : d < -1e-5 ? -1 : 0; });
    if (!s.includes(1) || !s.includes(-1)) return [tri];
    const up = [], dn = [];
    for (let k = 0; k < 3; k++) {
      const c = tri[k], k2 = (k + 1) % 3;
      if (s[k] >= 0) up.push(c);
      if (s[k] <= 0) dn.push(c);
      if (s[k] * s[k2] < 0) { const m = between(c, tri[k2], h); up.push(m); dn.push(m); }
    }
    return [up, dn].flatMap(g => g.length === 3 ? [g] : [[g[0], g[1], g[2]], [g[0], g[2], g[3]]]);
  };
  const tris = [], pieces = [], tags = [];
  for (let i = 0; i < P.count; i += 3) {
    const t = tag(i), tri = [corner(i), corner(i + 1), corner(i + 2)];
    if (t < 0) { tris.push(tri); pieces.push(piece ? [piece[i], piece[i + 1], piece[i + 2]] : null); tags.push(-1); continue; }
    let parts = [tri];
    for (const h of heights) parts = parts.flatMap(q => split(q, h));
    for (const q of parts) { tris.push(q); pieces.push(piece ? [0, 0, 0] : null); tags.push(t); }
  }
  const g = new THREE.BufferGeometry(), n3 = tris.length * 3;
  for (const n of names) {
    const a = A[n], s = a.itemSize, arr = new a.array.constructor(n3 * s);
    tris.forEach((tri, ti) => tri.forEach((c, k) => arr.set(c[n], (ti * 3 + k) * s)));
    g.setAttribute(n, new THREE.BufferAttribute(arr, s, a.normalized));
  }
  return { geo: g, piece: piece ? Float32Array.from(pieces.flat()) : null, tags };
}
function uniformUV(src, L) {
  const B = BODY, P0 = src.attributes.position;
  const F = L.front, K = L.back, fc = F.centre ?? (F.faceRight + F.faceLeft) / 2, kc = (K.left + K.right) / 2;
  // torso: the height terms of a point (sheet rows follow the collar line; see below)
  const topAt = x => B.shoulderY == null ? B.collar : lerpTo(B.collar, B.shoulderY, clampTo((Math.abs(x) - B.neckX) / (B.shoulderX - B.neckX), 0, 1));
  const twAt = (x, y) => { const t0 = B.topWidenFrom == null ? 0 : clampTo((y - B.topWidenFrom) / (topAt(x) - B.topWidenFrom), 0, 1); return t0 * t0 * (3 - 2 * t0); };
  const sideAt = (x, y) => B.sideDeg + (B.topSide || 0) * twAt(x, y);
  const phiAt = (x, z) => Math.atan2(x / B.halfW, (z - B.cz) / B.halfD) / DEG;
  // 0 at the neck, 1 over the shoulders (from neckX out to halfway to shoulderX): where the shoulder tops are flat
  const padAt = x => { const t = clampTo((Math.abs(x) - B.neckX) / ((B.shoulderX - B.neckX) / 2), 0, 1); return t * t * (3 - 2 * t); };
  const pinned = R => R.rows.map(([row, h]) => [h, row]).sort((a, b) => a[0] - b[0]);   // a block's rows as [height, row], rising
  // a torso point on the front block (back = false) or the back block
  const torso = (x, y, z, back) => {
    // sheet row for this height: hem -> belt -> top, each stretch on its own. The top row (shoulder straps) follows the
    // top of the body: the collar at the neck, sloping down to the shoulder tops (BODY neckX / shoulderX / shoulderY)
    const top = topAt(x);
    // near the top only (topWidenFrom -> top) the front picture is spread topWiden times wider and wraps topSide degrees
    // further round towards the back, and its rows keep climbing as the surface runs back over the flat shoulder tops
    // (topBack metres of row height per metre back, behind the torso's centre only): its upper corners (collar patches) lie on
    // top of the shoulders while the chest below keeps its shape. In front of the centre it used to pull the rows down instead,
    // which blew the collar part of the picture up about 1.7 times over the front of the neck (big collars and top buttons).
    // Over the shoulders only (padAt: 0 at the neck) the rows run over the flat shoulder tops instead of stopping at their
    // edge: the front picture's drop padFront metres of row height per metre in front of the centre (a layout's front.padFront
    // overrides it), the back picture's padBack per metre behind it. The sheets draw the shoulder straps / boards in the front
    // picture's top band as seen from above: that band lies on the shoulder tops, from their front edge back to the ridge
    // (it used to run down the front of the chest: straps low and to the front), and the back picture's top band covers
    // the rest of the shoulder tops (it used to be one row of the sheet smeared across them).
    const tw = twAt(x, y), pad = tw * padAt(x);
    const ysF = y + (B.topBack || 0) * tw * Math.max(0, B.cz - z) - (F.padFront ?? B.padFront ?? 0) * pad * Math.max(0, z - B.cz);
    const ysK = y - (K.padBack ?? B.padBack ?? 0) * pad * Math.max(0, B.cz - z);
    // hem -> belt -> top: one even stretch each, or a layout's rows ([sheet row, height], see uniforms.js) pinned on the way,
    // each stretch between them even (the torso is cut at those heights: cutTorso). The sheets paint the collar and upper
    // chest larger than the chest below, so one stretch from belt to collar put the breast pockets 10 cm and more too low.
    const rowAt = (R, s) => {
      const P = [[B.hem, R.hem], [B.belt, R.belt], ...(R.rows ? pinned(R) : []), [top, R.top]].sort((a, b) => a[0] - b[0]);   // [height, row], rising
      if (s < B.belt && !R.rows?.some(([, h]) => h < B.belt)) return lerpTo(R.hem, R.belt, clampTo((s - B.hem) / (B.belt - B.hem), 0, 1));
      let k = 1; while (k < P.length - 1 && s >= P[k][0]) k++;
      return lerpTo(P[k - 1][1], P[k][1], clampTo((s - P[k - 1][0]) / (P[k][0] - P[k - 1][0]), 0, 1));
    };
    const phi = phiAt(x, z), a = Math.abs(phi), left = phi > 0, side = sideAt(x, y);
    if (!back) {
      const face = left ? F.faceLeft : F.faceRight, edge = left ? F.left : F.right;
      const af = a / (1 + (B.topWiden || 0) * tw);
      let px = af <= B.faceDeg ? lerpTo(fc, face, af / B.faceDeg) : lerpTo(face, edge, clampTo((af - B.faceDeg) / (side - B.faceDeg), 0, 1));
      // the flat shoulder tops: seen from above, the angle round the body runs front to back there, so the columns come
      // from how far out he is instead (topPx sheet pixels per metre from the centre line), blended in towards the top
      // A layout's front.topLeft / topRight (optional) is the column where the sheet's cloth ends at his shoulder seam (|x| =
      // shoulderX) on the top rows: the columns run out to it and stop there (past it is background, or the boards were cut short).
      // With front.topTo (a sheet row) every column above that row stops there too (the side of the chest up under the arm)
      const end = left ? F.topLeft : F.topRight, row = rowAt(F, ysF);
      if (B.topPx) {
        const col = end != null ? fc + (end - fc) * Math.min(1, Math.abs(x) / B.shoulderX) : fc + Math.sign(face - fc) * Math.abs(x) * B.topPx;
        px = lerpTo(px, clampTo(col, Math.min(fc, edge), Math.max(fc, edge)), tw);
      }
      if (end != null && F.topTo != null) {
        const lim = lerpTo(end, edge, clampTo((row - F.topTo) / 20, 0, 1));   // eased back out to the side edge over 20 rows
        px = clampTo(px, Math.min(fc, lim), Math.max(fc, lim));
      }
      return [px, row];
    }
    // back.topWiden (optional, per layout): the back picture is spread that much wider at the top, blended in from the belt
    // up (it takes fewer sheet columns there, so a sheet whose back narrows towards the collar still covers his shoulders)
    const kw = K.topWiden ? 1 + K.topWiden * clampTo((ysK - B.belt) / (top - B.belt), 0, 1) : 1;
    return [kc + (lerpTo(left ? K.left : K.right, kc, clampTo((a - side) / (180 - side), 0, 1)) - kc) / kw, rowAt(K, ysK)];
  };
  // the region of a triangle whose first corner is i: [part, side 'Left' | 'Right']
  // piece: per corner, the source body piece (0 = torso, arms, head; 1 = legs; 2 = hands), or null
  const regionOf = (g, piece, i, cx, cy) => {
    const s = cx > 0 ? 'Left' : 'Right';
    if (piece) return [piece[i] === 2 ? 'hand' : piece[i] === 1 ? (cy > BOOT_SPLIT ? 'thigh' : 'shin') : Math.abs(cx) > ARM_X ? 'arm' : 'torso', s];
    // an older bake without pieces: the part most of its corners ride (the tunic skirt rides the thighs but is tunic)
    const ks = [0, 1, 2].map(c => domPart(g.attributes.skinIndex, g.attributes.skinWeight, i + c)[0]), k = ks[1] === ks[2] ? ks[1] : ks[0];
    return [k === 'foot' ? 'shin' : k === 'head' ? 'torso' : k, s];
  };
  const centre = (p, i) => [(p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3];
  // torso triangles cut where the rows bend (the belt and every pinned height), each keeping its front / back block
  const heights = [...new Set([B.belt, ...[F, K].flatMap(R => (R.rows || []).map(([, h]) => h))])];
  const cut = cutTorso(src, UNIFORM_PIECE, heights, i => {
    const [cx, cy, cz] = centre(P0, i);
    return regionOf(src, UNIFORM_PIECE, i, cx, cy)[0] !== 'torso' ? -1 : Math.abs(phiAt(cx, cz)) > sideAt(cx, cy) ? 1 : 0;
  });
  const geo = cut.geo, piece = cut.piece, p = geo.attributes.position, uv = geo.attributes.uv;
  const set = (i, [px, py]) => uv.setXY(i, px / 1024, 1 - py / 1024);
  for (let i = 0; i < p.count; i += 3) {
    const [cx, cy, cz] = centre(p, i), tag = cut.tags[i / 3];
    const [k, s] = tag >= 0 ? ['torso', cx > 0 ? 'Left' : 'Right'] : regionOf(geo, piece, i, cx, cy), sd = s === 'Left' ? 'L' : 'R';
    if (k === 'arm' || k === 'hand') {
      // arms are straight out sideways in the rest pose: along = distance from the shoulder joint, round = angle about the arm
      const sh = REST[IDX[s + 'Arm']], wr = REST[IDX[s + 'Hand']], dw = Math.abs(wr.x - sh.x), uc = round(cy - sh.y, cz - sh.z);
      for (let c = i; c < i + 3; c++) {
        const d = Math.abs(p.getX(c) - sh.x), u = unwrap(round(p.getY(c) - sh.y, p.getZ(c) - sh.z), uc);
        set(c, k === 'arm' ? onStrip(L.sleeve[sd], clampTo(d / dw, 0, 1), u) : onStrip(L.hand[sd], clampTo((d - dw) / B.handLen, 0, 1), u));
      }
    } else if (k === 'thigh' || k === 'shin') {
      const thigh = k === 'thigh';
      const around = (x, y, z) => { const [ax, az] = legAxisAt(s, y), u = (Math.atan2(x - ax, z - az) + Math.PI) / (2 * Math.PI); return s === 'Left' ? 1 - u : u; };   // mirrored: both legs alike
      const uc = around(cx, cy, cz);
      for (let c = i; c < i + 3; c++) {
        const y = p.getY(c), t = thigh ? clampTo((B.hip - y) / (B.hip - BOOT_TOP), 0, 1) : clampTo((BOOT_TOP - y) / BOOT_TOP, 0, 1);
        set(c, onStrip(L[k][sd], t, unwrap(around(p.getX(c), y, p.getZ(c)), uc)));
      }
    } else {
      const back = tag >= 0 ? tag === 1 : Math.abs(phiAt(cx, cz)) > sideAt(cx, cy);
      for (let c = i; c < i + 3; c++) set(c, torso(p.getX(c), p.getY(c), p.getZ(c), back));
    }
  }
  uv.needsUpdate = true;
  return geo;
}
// thinner sleeves (a layout's armScale < 1): the tunic out past the shoulder is drawn in toward the arm's axis (both arms lie
// straight out at the shoulder joint's height in the rest pose), blended in over the shoulder and kept off the torso's side
// below the armpit; hands and legs keep their size. Moved by position only, so corners shared by two triangles stay together.
function thinArms(geo, k) {
  if (!k || k === 1) return;
  const p = geo.attributes.position, piece = UNIFORM_PIECE, sh = REST[IDX.LeftArm];
  const ss = (a, b, x) => { const t = clampTo((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    if (piece && piece[i] !== 0) continue;
    const dy = p.getY(i) - sh.y, dz = p.getZ(i) - sh.z;
    const f = 1 - (1 - k) * ss(sh.x + 0.005, sh.x + 0.085, Math.abs(p.getX(i))) * (1 - ss(0.11, 0.16, Math.hypot(dy, dz)));
    p.setY(i, sh.y + dy * f); p.setZ(i, sh.z + dz * f);
  }
  p.needsUpdate = true;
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
{ // the face above the chin rides the Head bone alone (FACE_SKIN): no lower face left behind when the head turns
  const g = GEO.face, P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, hi = IDX.Head, hy = REST[hi].y;
  for (let i = 0; i < P.count; i++) {
    const k = clampTo((P.getY(i) - hy - FACE_SKIN.from) / (FACE_SKIN.to - FACE_SKIN.from), 0, 1);
    if (k <= 0) continue;
    const w = [0, 1, 2, 3].map(a => SW.getComponent(i, a) * (1 - k));
    let slot = [0, 1, 2, 3].find(a => SI.getComponent(i, a) === hi);
    if (slot === undefined) { slot = w.indexOf(Math.min(...w)); w[slot] = 0; SI.setComponent(i, slot, hi); }
    w[slot] += k;
    const sum = w.reduce((t, x) => t + x, 0);
    for (let a = 0; a < 4; a++) SW.setComponent(i, a, w[a] / sum);
  }
}
GEO.cap2 = skinnedGeo(CAP2);   // old-style officer cap (tools/bake_cap2.py), swapped in by a look's capModel
{ // fit it a little looser and further forward (CAP2_FIT): every vertex rides the Head bone, so a plain move is enough
  const g = GEO.cap2, c = new THREE.Vector3(); g.computeBoundingBox(); g.boundingBox.getCenter(c);
  g.translate(-c.x, -c.y, -c.z); g.scale(CAP2_FIT.scale, CAP2_FIT.scale, CAP2_FIT.scale); g.translate(c.x, c.y + CAP2_FIT.dy, c.z + CAP2_FIT.dz);
}
// helmet emblems (DECALS in uniforms.js; d = a type's decals { L, R, mirrorR }): on each side, the helmet's own triangles that
// face that side, clipped to the square the picture covers there and lifted off the steel a little (outward along x), so the emblem follows the
// curve of the helmet. Seen from his side the picture reads the right way round (its left towards his front on his left side,
// towards his back on his right side; mirrorR turns the right one round). One geometry per set of emblems, shared.
const DECAL_GEOS = {};
// Sutherland-Hodgman: the part of a polygon where f(corner) >= 0; corners carry p (position), n (normal), u, v, cut corners interpolated
const lerpCorner = (a, b, t) => ({ p: a.p.map((v, i) => v + (b.p[i] - v) * t), n: a.n.map((v, i) => v + (b.n[i] - v) * t), u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
function clipPoly(poly, f) {
  const out = [];
  poly.forEach((a, k) => {
    const b = poly[(k + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) out.push(lerpCorner(a, b, fa / (fa - fb)));
  });
  return out;
}
export function decalGeo(d) {
  const key = [d.L, d.R, d.mirrorR ? 1 : 0].join();
  if (DECAL_GEOS[key]) return DECAL_GEOS[key];
  const D = DECALS, P = GEO.helmet.attributes.position, N = GEO.helmet.attributes.normal, SI = GEO.helmet.attributes.skinIndex, SW = GEO.helmet.attributes.skinWeight;
  const [cols, rows] = D.atlas, pos = [], nrm = [], uvs = [], si = [], sw = [];
  for (const side of [1, -1]) {
    const name = side > 0 ? d.L : d.R; if (!name) continue;
    const [cx, cy] = D.cells[name], flip = side < 0 && d.mirrorR;
    for (let i = 0; i < P.count; i += 3) {
      if ((N.getX(i) + N.getX(i + 1) + N.getX(i + 2)) / 3 * side < D.facing) continue;
      let poly = [i, i + 1, i + 2].map(j => {
        const z = P.getZ(j), u = (side > 0 ? D.z - z : z - D.z) / D.size + 0.5;
        return { p: [P.getX(j), P.getY(j), z], n: [N.getX(j), N.getY(j), N.getZ(j)], u: flip ? 1 - u : u, v: (P.getY(j) - D.y) / D.size + 0.5 };
      });
      for (const f of [c => c.u, c => 1 - c.u, c => c.v, c => 1 - c.v]) if (poly.length) poly = clipPoly(poly, f);
      for (let k = 1; k + 1 < poly.length; k++) for (const c of [poly[0], poly[k], poly[k + 1]]) {
        const l = Math.hypot(...c.n) || 1;
        pos.push(c.p[0] + side * D.out, c.p[1], c.p[2]); nrm.push(...c.n.map(v => v / l));   // lifted sideways: the helmet's faces have normals of their own, and lifting each corner along its face's normal split the emblem along the edges
        uvs.push((cx + clampTo(c.u, 0, 1)) / cols, 1 - (cy + 1 - clampTo(c.v, 0, 1)) / rows);
        for (let a = 0; a < 4; a++) { si.push(SI.getComponent(i, a)); sw.push(SW.getComponent(i, a)); }   // the helmet rides the head bone alone
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return (DECAL_GEOS[key] = g);
}
const BODY_GEOS = {}, RIGS = [];
// the uniform mesh mapped with one sheet layout; built once per layout and shared
const UNIFORM_PIECE = MESH.uniform.part ? f32(MESH.uniform.part) : null;
export function bodyGeo(layoutName) {
  if (!BODY_GEOS[layoutName]) { const L = LAYOUTS[layoutName], g = skinnedGeo(MESH.uniform); thinArms(g, L.armScale); BODY_GEOS[layoutName] = uniformUV(g, L); }
  return BODY_GEOS[layoutName];
}
const BONE_INV = REST.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));

// ---------------------------------------------------------------- one soldier's rig
// parent: the soldier's body group (body space). look: { layout (key of LAYOUTS), body, face, kit, helmet, cap (materials),
// showKit (belt kit on / off), helmetUv (patch of the uniform sheet the helmet is painted from, or null), hat ('helmet' | 'cap' | null),
// decal (the helmet emblems' material), decals (the type's { L, R, mirrorR } emblems, or null) }. Returns the rig object used by applyStance.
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
  const helmet = skin(GEO.helmet, look.helmet), cap = skin(GEO.cap, look.cap), decal = skin(decalGeo(look.decals || {}), look.decal);
  const meshes = [body, face, kit, helmet, cap, decal];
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
  const rig = { root: bones[0], bones: by, skeleton, meshes, body, face, kit, helmet, cap, decal, look: {}, arms: { R: arm('R'), L: arm('L') }, legs: { R: leg('R'), L: leg('L') } };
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
// changes a rig's look: any of { layout, body, face, kit, helmet, cap, decal, decals, showKit, hat } (see makeRig); returns the previous look
export function setLook(rig, look) {
  const prev = { ...rig.look };
  Object.assign(rig.look, look);
  const L = rig.look;
  if (look.layout) rig.body.geometry = bodyGeo(L.layout);
  for (const k of ['body', 'face', 'kit', 'helmet', 'cap', 'decal']) if (look[k]) rig[k].material = look[k];
  if (look.decals !== undefined) rig.decal.geometry = decalGeo(look.decals || {});
  if (look.capModel) rig.cap.geometry = GEO[look.capModel];
  if (look.helmetUv !== undefined) rig.helmet.geometry = look.helmetUv ? helmetGeo(look.helmetUv) : GEO.helmet;
  rig.kit.visible = !!L.showKit;
  rig.helmet.visible = L.hat === 'helmet'; rig.cap.visible = L.hat === 'cap'; rig.decal.visible = rig.helmet.visible && !!L.decals;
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
const easeIn = u => u * u * (2 - u), easeOut = u => 1 - easeIn(1 - u);   // eased at one end only, at full speed (1) at the other
// anim: { keys: [[time, stanceName], ...] } (poses.js ANIMS) at time t -> [stance a, stance b, blend 0..1]. A move between two stances
// eases where it stops (a held stance, the start, the end) and goes straight on through a key it only passes; a held stance (keys in
// a row with the same stance) drifts ANIM_DRIFT of the way toward the stance after it while it is held, and the move starts from there
export function animAt(anim, t) {
  const k = anim.keys, n = k.length;
  if (t <= k[0][0]) return [k[0][1], k[0][1], 0];
  if (t >= k[n - 1][0]) return [k[n - 1][1], k[n - 1][1], 0];
  let i = 0; while (i < n - 2 && t >= k[i + 1][0]) i++;
  const a = k[i][1], b = k[i + 1][1];
  if (a === b) {   // held: the whole run of keys with this stance drifts toward the next one (none after it: held still to the end)
    let i0 = i, i1 = i + 1; while (i0 > 0 && k[i0 - 1][1] === a) i0--; while (i1 < n - 1 && k[i1 + 1][1] === a) i1++;
    return i1 >= n - 1 ? [a, a, 0] : [a, k[i1 + 1][1], ANIM_DRIFT * smooth((t - k[i0][0]) / (k[i1][0] - k[i0][0]))];
  }
  const u = (t - k[i][0]) / (k[i + 1][0] - k[i][0]), held = i > 0 && k[i - 1][1] === a;
  const stopIn = i === 0 || held, stopOut = i + 2 >= n || k[i + 2][1] === b;
  const w = stopIn && stopOut ? smooth(u) : stopIn ? easeIn(u) : stopOut ? easeOut(u) : u, from = held ? ANIM_DRIFT : 0;
  return [a, b, from + (1 - from) * w];
}
// the stance at time t of anim (animAt); get(name) resolves a stance by name
export function sampleAnim(anim, t, get) { const [a, b, w] = animAt(anim, t); return w > 0 ? blendStances(get(a), get(b), w) : get(a); }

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
