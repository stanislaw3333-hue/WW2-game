// Imported models (tools/import_model.mjs -> src/models/props/): place any of them by name. A prop's materials are made on first use,
// one per picture (nearest filtering, no mipmaps, no vertex snap or affine warp: the model quality level, docs/baking.md). Collision:
// 'circles' a row of pillars along the footprint's longer side (turns with the model, and gives soldiers cover); 'walls' the wall
// lines the import cut through the model 1 m up (walk-in buildings, planes), as line walls up to its height; 'trunk' one thin pillar at its
// middle (trees: MODEL_TRUNK); 'none'. Pillars only for a model standing on a floor (any storey; see onFloor).
// Only models some layout places are in the bundle (PROPS[name].model); any other one shows as a grey box until the next build.
import * as THREE from 'three';
import { circles, segs, shootables, radioSpots } from '../core/state.js';
import { RADIO_SETS, MODEL_MUD, MODEL_TRUNK } from '../core/config.js';
import { scene, mat } from '../render/renderer.js';
import { addBaked } from '../render/baked.js';
import { fileTex } from '../render/tex.js';
import { M } from '../render/materials.js';
import { PROPS } from '../models/props/index.js';
import { FOLIAGE_CATS, MODEL_KINK, MODEL_CAT_SCALE, MODEL_TINT, MODEL_TWO_SIDED, lieAxis, laidSize, tippedSize } from './layout/kinds.js';
import { groundAt } from '../player/collide.js';

// a model standing on a floor (the ground, a storey's floor, a crate's top; not up on a table or another model) gets collision,
// so the player and the soldiers' walk grid (enemies/path.js) go round it on every storey
const onFloor = (x, y, z) => y - groundAt(x, z, y + 0.3) < 0.5;

export const MODEL_NAMES = Object.keys(PROPS);
const made = {}, pics = {};
// a model's materials: its own pictures, or in their place the pictures set in the editor: the model's defaults (P.over, every
// placement) and one placement's own (mats on the layout point), each a texture ID (texture library, tools/texlib.mjs) or material name
// mud: [density, y0, y1, speck] for a muddy placement (MODEL_MUD), else null
// dark: 0..1 how much darker this placement is drawn (the editor's Darkness slider), on top of MODEL_TINT
function materials(name, mats, mud = null, dark = 0) {
  const P = PROPS[name], over = { ...P.over, ...mats }, key = name + JSON.stringify(over) + (mud ? mud.join() : '') + (dark ? 'd' + dark : '');
  const mo = mud ? { mud, mudCol: MODEL_MUD.color, mudBlob: [MODEL_MUD.blob, MODEL_MUD.grime, MODEL_MUD.wet] } : {};
  if (made[key]) return made[key];
  const out = {}, t0 = (MODEL_TINT[name] || 1) * (1 - Math.min(0.95, Math.max(0, dark))), tv = t0 !== 1 ? t0 : 0, tint = tv ? [tv, tv, tv] : undefined;   // darker or lighter than its pictures (kinds.js MODEL_TINT, the placement's dark)
  for (const [k, src] of Object.entries(P.tex)) {
    const side = P.alpha[k] || MODEL_TWO_SIDED.includes(name) ? THREE.DoubleSide : THREE.FrontSide, pic = over[k] && M[over[k]]?.uniforms?.map;
    if (pic) { out[k] = pics[over[k] + side + (tv || '') + (mud ? mud.join() : '')] ||= mat(pic.value, { affine: 0, snap: false, side, tint, ...mo }); continue; }
    const t = fileTex(src, { repeat: true }, true);   // shared: models with the same picture file share one texture (render/tex.js)
    out[k] = mat(t, { affine: 0, snap: false, side, tint, ...mo });
  }
  return (made[key] = out);
}
let ghostMat = null;

// a prop at (x, y, z) turned rot about the vertical (its own +X, the longer side if it was imported along it, turns to (cos rot, -sin rot)),
// scaled (null: the model's own default size, PROPS scale, set in the editor); mats: pictures in place of its own ({ matKey: texture ID or
// material }); mud: mud on its lower side (MODEL_MUD); tip / roll: turned about its own X (over its long side) / Z (up on one end),
// radians, then set back on the floor by its lowest point; dark: 0..1 drawn that much darker; mud / dark null: the model's own
// defaults (PROPS mud / dark, set in the editor); kink: {deg, at} broken across its length, the back bent toward the ground (kinked);
// returns the group, or null for an unknown name
const tipBox = new THREE.Box3();
// kink (a model point's kink / kinkAt, degrees and the share of its length from the nose; MODEL_KINK): the model broken across its
// length (its own Z) that far from its front end and the part behind bent by deg straight toward the ground as it lies (whichever way up
// it lies), stopping where the tail end reaches the ground: a crashed plane's tail. The front end is the one nearer
// where it is widest (a plane's wing tips). The meshes get geometry of their own
function kinked(meshes, kink, tip, roll, gx, gz) {
  const v = new THREE.Vector3(), ps = meshes.map(m => m.geometry.attributes.position);
  let z0 = Infinity, z1 = -Infinity;
  for (const a of ps) for (let i = 0; i < a.count; i++) { const z = a.getZ(i); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const L = z1 - z0;
  let x0 = Infinity, x1 = -Infinity;
  for (const a of ps) for (let i = 0; i < a.count; i++) { const x = a.getX(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  let wide = -1, zw = (z0 + z1) / 2;   // (where it is widest: a plane's wing tips, nearer the nose than the tail)
  for (const a of ps) for (let i = 0; i < a.count; i++) { const o = Math.abs(a.getX(i) - (x0 + x1) / 2); if (o > wide) { wide = o; zw = a.getZ(i); } }
  const t = z1 - zw >= zw - z0 ? 1 : -1, cut = t > 0 ? z0 + L * (kink.at ?? MODEL_KINK.at) : z1 - L * (kink.at ?? MODEL_KINK.at);   // (t: the way to the tail)
  let xs = 0, ys = 0, n = 0;
  for (const a of ps) for (let i = 0; i < a.count; i++) if (Math.abs(a.getZ(i) - cut) < MODEL_KINK.near * L) { xs += a.getX(i); ys += a.getY(i); n++; }
  const px = n ? xs / n : 0, py = n ? ys / n : 0;
  // the way to the ground as it lies, across its length (its own x, y): the tail bends straight down whichever way up it lies
  const dn = new THREE.Vector3(0, -1, 0).transformDirection(new THREE.Matrix4().copy(meshes[0].matrixWorld).invert());
  let nl = Math.hypot(dn.x, dn.y), nx = nl > 0.05 ? dn.x / nl : 0, ny = nl > 0.05 ? dn.y / nl : (Math.cos(tip) * Math.cos(roll) >= 0 ? -1 : 1);
  const bend = (out, vx, vy, vz, c, sn) => {
    const d = (vz - cut) * t; if (d <= 0) return out.set(vx, vy, vz);
    const u = (vx - px) * nx + (vy - py) * ny, u2 = u * c + d * sn, d2 = d * c - u * sn;   // (u: toward the ground; turned in the d-u plane)
    return out.set(vx + (u2 - u) * nx, vy + (u2 - u) * ny, cut + t * d2);
  };
  // how far: kink.deg at most, less when the tail end reaches the ground under the model first (as it lies: the meshes' world matrices)
  const ground = groundAt(gx, gz, 1e3), tail = [];
  meshes.forEach((m, k) => { const a = ps[k], step = Math.max(1, Math.floor(a.count / 300)); for (let i = 0; i < a.count; i += step) if ((a.getZ(i) - cut) * t > 0) tail.push([m, a.getX(i), a.getY(i), a.getZ(i)]); });
  let th = 0;
  for (let deg = MODEL_KINK.step; deg <= kink.deg + 1e-6; deg += MODEL_KINK.step) {
    const r = deg * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
    th = r;
    if (tail.some(([m, x, y, z]) => bend(v, x, y, z, c, sn).applyMatrix4(m.matrixWorld).y <= ground)) break;
  }
  const c = Math.cos(th), sn = Math.sin(th);
  meshes[0].parent.userData.kink = { deg: Math.round(th * 180 / Math.PI), ground };   // (what it came to: ?test checks)
  for (const m of meshes) {
    const g = m.geometry = m.geometry.clone(), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      bend(v, a.getX(i), a.getY(i), a.getZ(i), c, sn); a.setXYZ(i, v.x, v.y, v.z);
    }
    a.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
  }
  return meshes;
}
export function placeModel(name, x, y, z, rot = 0, scale = null, mats = null, mud = null, tip = 0, roll = 0, dark = null, kink = null) {
  const P = PROPS[name];
  if (!P) { console.warn('placeModel: no imported model called', name); return null; }
  mud = mud ?? !!P.mud; dark = dark ?? P.dark ?? 0;
  scale = (scale ?? P.scale ?? 1) * (MODEL_CAT_SCALE[P.cat] || 1);   // furniture drawn a little bigger (kinds.js)
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rot; g.scale.setScalar(scale); scene.add(g);
  const laid = laidSize(P.size, P.cat), [sx, sy, sz] = tippedSize(laid, tip, roll).map(v => v * scale);
  if (RADIO_SETS.models.includes(name)) radioSpots.push({ x, y: y + sy / 2, z });   // a radio set: the radio loop may play from here (audio/audio.js)
  // laid down (kinds.js MODEL_LIE_CATS): the model turns on its long axis inside g, its bottom back at g's floor and its footprint centred
  const lie = lieAxis(P.size, P.cat), [ox, oy, oz] = P.size;
  let into = g, tg = null;
  if (tip || roll) {   // tipped over: turned about its middle, then lowered so its lowest corner is back on g's floor
    tg = new THREE.Group(); tg.position.y = tippedSize(laid, tip, roll)[1] / 2; tg.rotation.set(tip, 0, roll); g.add(tg);
    into = new THREE.Group(); into.position.y = -laid[1] / 2; tg.add(into);
  }
  if (lie) {
    const lg = new THREE.Group(); into.add(lg); into = lg;
    if (lie === 'x') { into.rotation.z = Math.PI / 2; into.position.set(oy / 2, ox / 2, 0); }
    else { into.rotation.x = Math.PI / 2; into.position.set(0, oz / 2, -oy / 2); }
  }
  const muddy = mud ? [MODEL_MUD.density, y, y + sy * MODEL_MUD.height, MODEL_MUD.speck] : null;
  const built = P.model ? addBaked(P.model, into, materials(name, mats, muddy, dark)) : [];
  for (const m of built) { m.userData.model = true; shootables.push(m); if (FOLIAGE_CATS.includes(P.cat)) m.userData.foliage = true; else if (P.cat !== 'structures') m.userData.free = true; }   // (sound: trees and bushes, props and vehicles let it through partly, world/raygrid.js soundOpen)
  if (!P.model) {   // not in this build yet (no layout placed it when it was bundled): its size as a grey box
    ghostMat ||= new THREE.MeshBasicMaterial({ color: 0x777777, wireframe: true });
    const b = new THREE.Mesh(new THREE.BoxGeometry(...laid), ghostMat); b.position.y = laid[1] / 2; into.add(b);
  }
  if (tg) {   // tipped: its box's lowest corner can be well under the model (a plane rolled on a wing: the box is the tail's height out
    // at the wing tip), so set it down by its real lowest point instead
    g.updateMatrixWorld(true); const low = tipBox.setFromObject(tg, true).min.y;
    tg.position.y += (y - low) / scale; g.updateMatrixWorld(true);
  }
  if (kink?.deg && built.length) { g.updateMatrixWorld(true); kinked(built, kink, tip, roll, x, z); }   // (after it is set down: the bend stops at the ground)
  if (P.collide === 'walls' && P.model?.walls) {
    const c = Math.cos(rot), s = Math.sin(rot), w = (px, pz) => [x + (px * c + pz * s) * scale, z + (-px * s + pz * c) * scale];
    for (const [ax, az, bx, bz] of P.model.walls) {
      const [a0, a1] = w(ax, az), [b0, b1] = w(bx, bz);
      segs.push({ ax: a0, az: a1, bx: b0, bz: b1, r: 0.05, y0: y, y1: y + sy });
    }
  } else if (P.collide === 'trunk') {
    if (onFloor(x, y, z)) circles.push({ cx: x, cz: z, r: MODEL_TRUNK.r * scale, y0: y, y1: y + sy });
  } else if (P.collide !== 'none' && P.collide !== 'walls' && sy > 0.3 && onFloor(x, y, z)) {
    const long = Math.max(sx, sz), r = Math.max(0.15, Math.min(sx, sz) / 2 * 0.9), ax = sx >= sz ? [Math.cos(rot), -Math.sin(rot)] : [Math.sin(rot), Math.cos(rot)];
    const n = Math.max(1, Math.ceil((long - 2 * r) / (r * 1.2)) + 1);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : -(long / 2 - r) + (long - 2 * r) * i / (n - 1);
      circles.push({ cx: x + ax[0] * t, cz: z + ax[1] * t, r, y0: y, y1: y + sy });
    }
  }
  return g;
}
