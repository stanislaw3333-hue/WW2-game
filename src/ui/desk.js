// The main menu's desk: a dark room, a Victorian writing desk under a lamp, drawn instead of the level on the title screens (game.js). On it:
// an ashtray with a burning cigarette (Exit), the TOP SECRET mission folder with a photograph clipped to it (Missions), a 1930s
// typewriter (Settings), and a Luger with its spare magazine beside it (decoration). The three menu items glow faintly yellow when picked
// (ui/menu.js S.menuSel, DESK_ITEMS order); ui/hud.js writes the item's name at the top and draws the paper menus.
// The desk, the typewriter and the ashtray are imported models (src/models/props: desk_victorian, desk_typewriter, desk_ashtray; the radio is radio_tornister, also the radio set of the enemy yard); every
// name given to deskModel() here is bundled (tools/import_model.mjs usedModels). The Luger is the game's weapon model; the folder,
// the cigarette and its smoke are built here from boxes and canvas pictures. Tunables DESK in core/config.js.
import * as THREE from 'three';
import { S } from '../core/state.js';
import { DESK } from '../core/config.js';
import { LOW_H, TEST } from '../core/util.js';
import { renderer, makeLights, mat } from '../render/renderer.js';
import { T } from '../render/materials.js';
import { bakedGeo, addBaked } from '../render/baked.js';
import { fileTex } from '../render/tex.js';
import { PROPS } from '../models/props/index.js';
import LUGER_MODEL from '../models/luger.json';
import photoPng from './desk_photo.png';   // courtyard-assets/MOH sorted/Faces/tex1_32x32_584c62f7b00ee6bb_14.png

const deskScene = new THREE.Scene();
deskScene.background = new THREE.Color(0x070504);
const deskCam = new THREE.PerspectiveCamera(DESK.fov, 4 / 3, 0.02, 12);
const deskL = makeLights();
deskL.uAmbient.value.set(...DESK.ambient); deskL.uSunDir.value.set(...DESK.sunDir).normalize(); deskL.uSunCol.value.set(...DESK.sunCol);
const M = (tex, o = {}) => mat(tex, { lights: deskL, fog: false, affine: 0, ...o });

// an imported model (src/models/props) under a new group, lit by the desk's lamp; no PS1 vertex snap or warp (the model quality level)
function deskModel(name) {
  const P = PROPS[name], g = new THREE.Group();
  if (!P || !P.model) { console.warn('desk: model not bundled:', name); return g; }
  const mats = {};
  for (const [k, src] of Object.entries(P.tex)) mats[k] = M(fileTex(src, { repeat: true }, true), { snap: false, side: P.alpha[k] ? THREE.DoubleSide : THREE.FrontSide });
  addBaked(P.model, g, mats);
  return g;
}

// ---- canvas pictures (fixed random seed: the desk looks the same every time)
let seed = 1234567;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function canvasTex(w, h, draw, linear = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = linear ? THREE.LinearFilter : THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace;
  return t;
}
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
function speckle(g, w, h, n, col, size = 1) {
  g.fillStyle = col;
  for (let i = 0; i < n; i++) g.fillRect((rnd() * w) | 0, (rnd() * h) | 0, size, size);
}
function stains(g, w, h, n, col, rMin, rMax) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rMin + rnd() * (rMax - rMin), gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}

// the floor far below and beyond the desk: dark planks, the lamp's pool baked in
const floorTex = canvasTex(1024, 640, (g, w, h) => {
  const im = g.createImageData(w, h), d = im.data, ph = 72, tones = [], phases = [];
  for (let i = 0; i < 12; i++) { tones.push(0.82 + rnd() * 0.3); phases.push(rnd() * 100); }
  for (let y = 0; y < h; y++) {
    const p = Math.floor((y + 20) / ph), py = (y + 20) % ph, tone = tones[p], f = phases[p];
    for (let x = 0; x < w; x++) {
      const grain = Math.sin(x * 0.011 + f + Math.sin(y * 0.07 + x * 0.002 + f) * 2.6 + Math.sin(x * 0.0031 + f * 2) * 4) * 0.5 + 0.5;
      const fine = Math.sin(y * 0.9 + Math.sin(x * 0.05 + f) * 3) * 0.5 + 0.5;
      let k = tone * (0.78 + grain * 0.22 + fine * 0.06) * (0.94 + rnd() * 0.08);
      if (py < 2) k *= 0.35; else if (py < 4) k *= 0.8;   // the seam between planks
      // the lamp's pool of light: brightest left of centre, falling off to the table's far corners
      const dx = (x - w * 0.47) / (w * 0.42), dy = (y - h * 0.5) / (h * 0.5), L = 0.28 + 0.95 * Math.exp(-(dx * dx + dy * dy) * 1.3);
      k *= L;
      const i = (y * w + x) * 4;
      d[i] = 96 * k; d[i + 1] = 60 * k; d[i + 2] = 38 * k; d[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  g.lineWidth = 1;
  for (let i = 0; i < 70; i++) {   // scratches
    const x = rnd() * w, y = rnd() * h, a = (rnd() - 0.5) * 0.6, l = 8 + rnd() * 50;
    g.strokeStyle = rgb(190, 150, 110, 0.06 + rnd() * 0.1);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  stains(g, w, h, 10, 'rgba(20,10,4,0.25)', 10, 40);
  g.strokeStyle = 'rgba(30,16,8,0.35)'; g.lineWidth = 3;   // an old cup ring
  g.beginPath(); g.ellipse(w * 0.64, h * 0.74, 26, 25, 0, 0.3, 5.9); g.stroke();
});


const plain = (r, g2, b, n = 60) => canvasTex(16, 16, (g, w, h) => { g.fillStyle = rgb(r, g2, b); g.fillRect(0, 0, w, h); speckle(g, w, h, n, 'rgba(0,0,0,0.12)'); });
const glowTex = canvasTex(32, 32, (g, w, h) => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,200,120,1)'); gr.addColorStop(0.3, 'rgba(255,110,30,0.6)'); gr.addColorStop(1, 'rgba(255,60,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, true);
const smokeTex = canvasTex(32, 32, (g, w, h) => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, true);

// ---- the ashtray (Exit): the imported model, and a cigarette resting on its rim, its lit end over the bowl
let ember = null, emberGlow = null;
const smoke = [];
function ashtray() {
  const G = deskModel('desk_ashtray'), H = PROPS.desk_ashtray.size[1];
  const cig = new THREE.Group(); cig.position.set(0.032, H + 0.004, 0.004); cig.rotation.set(0, 0.25, 0.12); G.add(cig);
  const seg = (x0, x1, m) => { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, x1 - x0, 10).rotateZ(Math.PI / 2), m); g.position.x = (x0 + x1) / 2; cig.add(g); return g; };
  seg(-0.008, 0.046, M(plain(236, 232, 220, 20)));
  seg(-0.02, -0.008, M(plain(120, 118, 112, 120)));
  ember = seg(-0.0235, -0.02, M(plain(255, 120, 40, 0), { emis: 1 }));
  emberGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.02), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  emberGlow.position.x = -0.022; emberGlow.userData.noHull = true; emberGlow.raycast = () => {}; cig.add(emberGlow);
  for (let i = 0; i < DESK.smoke.count; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, depthWrite: false, color: 0xb4b8c0, opacity: 0 }));
    m.renderOrder = 4; m.raycast = () => {}; m.visible = false;
    smoke.push({ m, t: (i / DESK.smoke.count) * DESK.smoke.life, ph: rnd() * 6.3 });
    deskScene.add(m);
  }
  return G;
}

// ---- the mission folder (Missions): manila card with a red TOP SECRET stamp, papers sticking out, a photograph under a clip
const manila = canvasTex(384, 512, (g, w, h) => {
  g.fillStyle = rgb(214, 190, 122); g.fillRect(0, 0, w, h);
  speckle(g, w, h, 4000, 'rgba(120,90,40,0.1)');
  stains(g, w, h, 16, 'rgba(160,110,40,0.16)', 14, 60);
  const e = g.createLinearGradient(0, 0, w, 0); e.addColorStop(0, 'rgba(90,60,20,0.25)'); e.addColorStop(0.06, 'rgba(0,0,0,0)'); e.addColorStop(0.94, 'rgba(0,0,0,0)'); e.addColorStop(1, 'rgba(90,60,20,0.3)');
  g.fillStyle = e; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(60,50,30,0.7)';   // the stitched spine
  for (let y = 4; y < h; y += 7) { g.fillRect(36, y, 1, 4); g.fillRect(40, y, 1, 4); }
  for (const y of [0.18, 0.55, 0.82]) g.fillRect(14, h * y, 26, 2);
  g.strokeStyle = 'rgba(80,60,30,0.45)';   // the lines for writing
  for (let i = 0; i < 4; i++) { g.setLineDash([2, 3]); g.beginPath(); g.moveTo(110, 150 + i * 34); g.lineTo(340, 150 + i * 34); g.stroke(); }
  g.setLineDash([]);
  // the stamp, worn: red frame and letters with flecks of card showing through
  g.save(); g.translate(225, 86); g.rotate(-0.03);
  g.strokeStyle = rgb(186, 36, 30, 0.9); g.lineWidth = 4; g.strokeRect(-112, -24, 224, 48);
  g.fillStyle = rgb(186, 36, 30, 0.9); g.font = 'bold 36px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TOP SECRET', 0, 2);
  g.restore();
  g.fillStyle = rgb(214, 190, 122, 0.8);
  for (let i = 0; i < 260; i++) g.fillRect(110 + rnd() * 230, 60 + rnd() * 54, 1 + rnd() * 2, 1 + rnd() * 2);
  g.fillStyle = rgb(60, 40, 20); g.font = 'bold 15px "Courier New", monospace'; g.fillText('OPERATIONSAKTE  Nr. 44/17', 112, 476);
  g.fillStyle = rgb(10, 6, 2, 0.5); g.fillRect(w - 18, 0, 18, 22); g.fillRect(0, h - 10, 30, 10);   // worn corners
});
const sheet = (lines, seedOff) => canvasTex(256, 352, (g, w, h) => {
  g.fillStyle = rgb(236, 230, 210); g.fillRect(0, 0, w, h);
  speckle(g, w, h, 1500, 'rgba(120,100,60,0.08)'); stains(g, w, h, 4 + seedOff, 'rgba(170,140,80,0.12)', 10, 40);
  g.fillStyle = 'rgba(40,34,26,0.75)';
  for (let i = 0; i < lines; i++) g.fillRect(24, 26 + i * 13, 120 + ((rnd() * 90) | 0), 3);
});
const photoTex = canvasTex(128, 144, (g, w, h) => {
  g.fillStyle = rgb(232, 228, 214); g.fillRect(0, 0, w, h);
  g.fillStyle = rgb(30, 30, 30); g.fillRect(9, 9, w - 18, w - 18);
});
const photoImg = new Image();
photoImg.onload = () => {   // the face, grey and a little sepia, nearest-neighbour up into the white border
  const c = photoTex.image, g = c.getContext('2d');
  g.imageSmoothingEnabled = false; g.drawImage(photoImg, 9, 9, c.width - 18, c.width - 18);
  const im = g.getImageData(9, 9, c.width - 18, c.width - 18), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; d[i] = l * 1.04 + 8; d[i + 1] = l * 0.96 + 4; d[i + 2] = l * 0.82; }
  g.putImageData(im, 9, 9);
  photoTex.needsUpdate = true;
};
photoImg.src = photoPng;

function folder() {
  const G = new THREE.Group(), W = 0.23, D = 0.3;
  const flat = (w, d, tex, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), M(tex)); m.position.set(x, y, z); m.rotation.y = ry; G.add(m); return m; };
  flat(0.215, 0.29, sheet(20, 1), 0.016, 0.0006, -0.026, 0.045);
  flat(0.205, 0.30, sheet(14, 3), 0.03, 0.0012, -0.008, -0.035);
  const edge = M(plain(150, 120, 70));
  const card = new THREE.Mesh(new THREE.BoxGeometry(W, 0.003, D), [edge, edge, M(manila), edge, edge, edge]); card.position.y = 0.0032; G.add(card);
  flat(0.074, 0.083, photoTex, -0.03, 0.0052, 0.075, 0.07);
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.006, 0.034), M(plain(74, 98, 108, 30))); clip.position.set(-0.068, 0.0065, 0.05); clip.rotation.y = 0.07; G.add(clip);
  return G;
}

// ---- the Luger and a spare magazine: the game's baked model, lying on its left side
function luger(magOnly) {
  const lm = M(T.lugerGun, { side: THREE.DoubleSide, emis: 0.05 }), inner = new THREE.Group();
  LUGER_MODEL.meshes.forEach(m => { if (!magOnly || m.mat === 'mag') inner.add(new THREE.Mesh(bakedGeo(m), lm)); });
  inner.rotation.z = Math.PI / 2;
  return inner;
}


// puts obj on a surface y high at (x, z), turned by yaw: centred on its footprint, its lowest point on the surface
function place(obj, x, z, yaw, y = DESK_TOP()) {
  const outer = new THREE.Group(), mid = new THREE.Group();
  outer.add(mid); mid.add(obj); outer.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(mid), c = b.getCenter(new THREE.Vector3());
  mid.position.set(-c.x, -b.min.y, -c.z);
  outer.position.set(x, y, z); outer.rotation.y = yaw;
  deskScene.add(outer);
  return outer;
}
const DESK_TOP = () => PROPS.desk_victorian.size[1] + DESK.topLift;

// ---- the hover glow: a few slightly larger copies of the item in faint additive yellow, drawn over the table but under every item
// (renderOrder 1, no depth test; the items draw after it at renderOrder 2), so only a soft rim shows round the item's outline
function hulls(item) {
  item.updateMatrixWorld(true);
  const b = new THREE.Box3(), meshes = [];
  item.traverse(o => { if (o.isMesh && !o.userData.noHull) { meshes.push(o); b.expandByObject(o); } });
  const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
  return DESK.glow.widths.map(w => {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: DESK.glow.col, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    const k = new THREE.Vector3(1 + 2 * w / size.x, 1 + 2 * w / Math.max(size.y, 0.05), 1 + 2 * w / size.z);
    g.matrixAutoUpdate = false;
    g.matrix.makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeScale(k.x, k.y, k.z)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    for (const o of meshes) { const h = new THREE.Mesh(o.geometry, m); h.matrixAutoUpdate = false; h.matrix.copy(o.matrixWorld); h.renderOrder = 1; h.raycast = () => {}; g.add(h); }
    g.visible = false; deskScene.add(g);
    return { g, m };
  });
}


// the menu items, in ui/menu.js DESK_ITEMS order: exit (ashtray), missions (folder), settings (typewriter)
const items = [];
let built = false, time = 0;
function build() {
  built = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 4).rotateX(-Math.PI / 2), M(floorTex, { tint: [0.45, 0.42, 0.4] })); floor.position.z = -1; deskScene.add(floor);
  const D = DESK.at, desk = place(deskModel('desk_victorian'), D.desk[0], D.desk[1], D.desk[2], 0);
  const at = k => place(k === 'ashtray' ? ashtray() : k === 'folder' ? folder() : deskModel('desk_typewriter'), ...D[k]);
  const objs = [at('ashtray'), at('folder'), at('typewriter')];
  const radio = deskModel('radio_tornister'); radio.scale.setScalar(DESK.radioScale); place(radio, ...D.radio);   // decoration, left at the back
  place(luger(false), ...D.luger);
  place(luger(true), ...D.mag);
  deskScene.traverse(o => { if (o.isMesh && o.renderOrder === 0 && o !== floor && !desk.getObjectById(o.id)) o.renderOrder = 2; });
  for (const o of objs) items.push({ o, hulls: hulls(o), glow: 0 });
  const y = DESK_TOP();
  deskCam.position.set(DESK.cam[0], DESK.cam[1] + y, DESK.cam[2]); deskCam.lookAt(DESK.look[0], DESK.look[1] + y, DESK.look[2]); deskCam.updateMatrixWorld(true);
}

const _v = new THREE.Vector3();
// DESK.fov is the vertical view at 16:9; a narrower window keeps that width of desk in view (a taller view) so nothing falls off the sides
function fitCam() {
  const a = S.lowW / LOW_H, ref = 16 / 9, f = THREE.MathUtils.degToRad(DESK.fov);
  deskCam.aspect = a;
  deskCam.fov = a >= ref ? DESK.fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(f / 2) * ref / a));
  deskCam.updateProjectionMatrix();
}
// draws the desk with the game's renderer (instead of the level) and animates it: the hover glow, the ember, the smoke
export function renderDesk(dt) {
  if (!built) build();
  time += dt;
  fitCam();
  deskL.uSnap.value.set(S.lowW, LOW_H);
  const sel = S.menu === 'main' ? S.menuSel : -1, G = DESK.glow, ease = 1 - Math.exp(-dt * G.ease);
  items.forEach((it, i) => {
    it.glow += ((i === sel ? 1 : 0) - it.glow) * ease;
    const k = it.glow * (1 - G.pulse + G.pulse * Math.sin(time * 3));
    it.hulls.forEach((h, j) => { h.g.visible = it.glow > 0.01; h.m.opacity = G.alphas[j] * k; });
  });
  // the ember breathes; smoke rises from it, thin at first, then spreading and curling as it fades
  const breathe = 0.75 + 0.25 * Math.sin(time * 1.7) * Math.sin(time * 0.63 + 1);
  emberGlow.material.opacity = breathe; emberGlow.quaternion.copy(deskCam.quaternion);
  emberGlow.parent.updateMatrixWorld(true);
  emberGlow.quaternion.premultiply(emberGlow.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
  ember.getWorldPosition(_v);
  const Sm = DESK.smoke;
  for (const p of smoke) {
    p.t += dt;
    if (p.t > Sm.life) { p.t -= Sm.life; p.ph = Math.random() * 6.3; }
    const u = p.t / Sm.life, h = p.t * Sm.rise;
    p.m.visible = true;
    p.m.position.set(_v.x + Math.sin(p.t * 0.9 + p.ph) * 0.012 * u + h * 0.25, _v.y + 0.004 + h, _v.z + Math.cos(p.t * 0.7 + p.ph) * 0.009 * u);
    p.m.scale.setScalar(0.006 + 0.05 * u);
    p.m.quaternion.copy(deskCam.quaternion);
    p.m.material.opacity = Sm.alpha * Math.min(1, p.t / 0.5) * (1 - u) * (1 - u);
  }
  renderer.render(deskScene, deskCam);
}

// index (DESK_ITEMS order) of the menu item under page position (cx, cy), or -1
const ray = new THREE.Raycaster();
export function deskItemAt(cx, cy) {
  if (!built) build();
  fitCam();
  ray.setFromCamera(new THREE.Vector2(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1), deskCam);
  let best = -1, bestD = Infinity;
  items.forEach((it, i) => { const h = ray.intersectObject(it.o, true)[0]; if (h && h.distance < bestD) { bestD = h.distance; best = i; } });
  return best;
}
// ?test: the desk scene for checks in the browser console (window.__desk)
if (TEST) window.__desk = { scene: deskScene, cam: deskCam, items, THREE };
