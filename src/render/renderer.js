// Renderer, scenes, cameras, the PS1 material factory, and the window-fit resize.
import * as THREE from 'three';
import { V3, LOW_H, TEST, clamp } from '../core/util.js';
import { S } from '../core/state.js';
import { HUD_RES, WARM_GPU } from '../core/config.js';
import { VERT, FRAG } from './shaders.js';
import { lazyMap } from './tex.js';

export const canvas = document.getElementById('game');
export const hudCanvas = document.getElementById('hud');
export const hud = hudCanvas.getContext('2d');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.setPixelRatio(1);
renderer.autoClear = false;
renderer.info.autoReset = false;   // game.js resets it once a frame: draw calls and triangles count both scenes (__g.perf)
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

export const scene = new THREE.Scene();
export const gunScene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(62, 4 / 3, 0.08, 900);   // far: the distant aircraft lanes (core/config.js OUTER_LANES) are up to ~800 m away
camera.rotation.order = 'YXZ';
export const gunCam = new THREE.PerspectiveCamera(52, 4 / 3, 0.01, 5);

// upload everything the scenes draw to the GPU (textures, meshes, shader programs) so that a place seen for the first time does not
// stall that frame: every texture with its picture (the carried guns not in hand too), then each mesh drawn once into a tiny target
// whatever the camera sees (frustum culling off, fog-culled ones too), a chunk at a time on a layer of its own (WARM_LAYER). In slices of
// WARM_GPU.budgetMs a tick, so the title screen keeps running. Called by game.js once the level's pictures have loaded (render/tex.js)
const WARM_LAYER = 31;
export function warmGPU() {
  const tex = new Set(), objs = [];
  for (const [sc, cam] of [[scene, camera], [gunScene, gunCam]]) sc.traverse(o => {
    if (!o.material) return;
    objs.push([o, sc, cam]);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const u of Object.values(m.uniforms || {})) if (u && u.value && u.value.isTexture) tex.add(u.value);
      if (m.map) tex.add(m.map);
    }
  });
  const tl = [...tex], rt = new THREE.WebGLRenderTarget(4, 4), cams = new Map();
  const camFor = c => { if (!cams.has(c)) { const w = c.clone(); w.layers.set(WARM_LAYER); cams.set(c, w); } return cams.get(c); };
  let ti = 0, oi = 0;
  const slice = () => {
    const t0 = performance.now(), over = () => performance.now() - t0 > WARM_GPU.budgetMs;
    while (ti < tl.length && !over()) { const t = tl[ti++]; if (t.image) renderer.initTexture(t); }
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    while (ti >= tl.length && oi < objs.length && !over()) {
      const chunk = objs.slice(oi, oi += WARM_GPU.chunk), sc = chunk[0][1], kept = chunk.filter(c => c[1] === sc);
      oi -= chunk.length - kept.length;   // (a chunk stays in one scene)
      const saved = kept.map(([o]) => [o, o.layers.mask, o.frustumCulled]);
      for (const [o] of kept) { o.layers.enable(WARM_LAYER); o.frustumCulled = false; }
      renderer.render(sc, camFor(kept[0][2]));
      for (const [o, mask, fc] of saved) { o.layers.mask = mask; o.frustumCulled = fc; }
    }
    renderer.setRenderTarget(prev);
    if (oi < objs.length) setTimeout(slice, 0); else rt.dispose();
  };
  slice();
}

export const FOG_COL = [12 / 255, 18 / 255, 34 / 255];
export const FOG = [5, 50];
export function makeLights() {
  return {
    uAmbient: { value: new V3() }, uSunDir: { value: new V3(0, 1, 0) }, uSunCol: { value: new V3() },
    uLPos: { value: [0, 1, 2, 3, 4].map(() => new V3()) }, uLCol: { value: [0, 1, 2, 3, 4].map(() => new V3()) },
    uFogCol: { value: new V3(...FOG_COL) }, uSnap: { value: new THREE.Vector2(160, 120) },
  };
}
export const worldL = makeLights(), gunL = makeLights();

// PS1 material. o: tint, emis, fog, affine, snap, shade, side, additive, decal, depthWrite, lights
export function mat(map, o = {}) {
  const L = o.lights || worldL;
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...L, map: lazyMap(map),   // a picture file loads the first time a material using it is drawn (render/tex.js)
      uTint: { value: new V3(...(o.tint || [1, 1, 1])) }, uEmis: { value: o.emis || 0 },
      uFog: { value: new THREE.Vector2(...(o.fog === false ? [1e6, 2e6] : FOG)) },
      uAffine: { value: o.affine === undefined ? 0.3 : o.affine }, uSnapOn: { value: o.snap === false ? 0 : 1 },
      uUvOff: { value: new THREE.Vector2() }, uMud: { value: new THREE.Vector4(...(o.mud || [0, 0, 0, 0])) }, uMudCol: { value: new V3(...(o.mudCol || [0, 0, 0])) }, uMudB: { value: new V3(...(o.mudBlob || [0.3, 0.35, 0.5])) }, uShadeOn: { value: o.shade ? 1 : 0 }, uShade: { value: new V3(...(o.shade || [1, 0, 1])) }, uCut: { value: o.additive ? 0.01 : 0.5 }, uAdd: { value: o.additive ? 1 : 0 },
    },
    vertexShader: VERT, fragmentShader: FRAG, side: o.side || THREE.FrontSide,
  });
  if (o.additive) { m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; }
  if (o.decal) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -6; }
  if (o.depthWrite === false) m.depthWrite = false;
  return m;
}

// fit the low-res buffers to the window; the pixel size stays the same at any aspect ratio
export function resize() {
  const asp = clamp(innerWidth / Math.max(1, innerHeight), 1, 2.4);
  S.lowW = Math.round(LOW_H * asp / 2) * 2;
  // S.renderScale (Options: ui/menu.js): 0 = the window's resolution (at most 1200 rows), else LOW_H x that many rows, shown with sharp pixels
  const pr = Math.min(window.devicePixelRatio || 1, 2), rh = Math.min(Math.round(innerHeight * pr), 1200, S.renderScale ? LOW_H * S.renderScale : Infinity);
  renderer.setSize(Math.max(2, Math.round(rh * innerWidth / Math.max(1, innerHeight))), Math.max(2, rh), false);
  // HUD_RES x the detail; the HUD still draws in low-res HUD pixels through the transform
  hudCanvas.width = S.lowW * HUD_RES; hudCanvas.height = LOW_H * HUD_RES; hud.setTransform(HUD_RES, 0, 0, HUD_RES, 0, 0); hud.imageSmoothingEnabled = false;
  camera.aspect = gunCam.aspect = S.lowW / LOW_H; gunCam.updateProjectionMatrix();
  worldL.uSnap.value.set(S.lowW, LOW_H); gunL.uSnap.value.set(S.lowW, LOW_H);
}
