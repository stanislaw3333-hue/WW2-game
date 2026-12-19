// ?test only: pictures of the built-in layout props (POINTS kinds with prop: true) and of the other point kinds that build something
// to see (SHOWN: trees, craters, bulbs) for the level editor's picker and Point list. Each prop is placed
// far outside the level, everything else is hidden, fog is turned off on its materials, and it is drawn from a three-quarter view
// into a square picture with a clear background; the colour is lifted and warmed (gain per red, green, blue) because the level is lit for a blue night.
// __g.thumbs() saves every one through the dev server (PUT /api/thumbs/<kind> -> tools/editor/thumbs/<kind>.png); __g.thumb(kind)
// returns one as a data URL. Each is cropped so the prop fills its square. Pictures load lazily (render/tex.js), so each waits for its own pictures before it is drawn.
import * as THREE from 'three';
import { renderer, scene } from '../render/renderer.js';
import { placeShape, removeShape } from '../world/layout/build.js';
import { POINTS } from '../world/layout/kinds.js';
import { useTex } from '../render/tex.js';

export async function thumb(kind, size = 128, gain = [2.5, 2.35, 1.95]) {
  const t = placeShape({ id: '__thumb', type: 'point', kind, x: 3000, z: 3000, rot: 0.5 });
  const maps = [];   // its pictures, loaded before drawing (an unloaded one draws nothing)
  for (const o of t.objs) o.traverse(m => { for (const mt of [m.material].flat()) { const tx = mt?.uniforms?.map?.value || mt?.map; if (tx) maps.push(useTex(tx)); } });
  for (let i = 0; i < 100 && maps.some(tx => !tx.image); i++) await new Promise(r => setTimeout(r, 30));
  const own = new Set(t.objs), box = new THREE.Box3();
  for (const o of t.objs) box.expandByObject(o);
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 || 1;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  cam.position.copy(c).add(new THREE.Vector3(1, 0.75, 1.15).normalize().multiplyScalar(r / Math.sin(15 * Math.PI / 180) * 1.05));
  cam.lookAt(c); cam.layers.enableAll();
  const hidden = scene.children.filter(o => !own.has(o) && o.visible);
  hidden.forEach(o => { o.visible = false; });
  const fogs = [];
  for (const o of t.objs) o.traverse(m => { const u = m.material?.uniforms?.uFog; if (u) { fogs.push([u, u.value.clone()]); u.value.set(1e6, 2e6); } });
  const rt = new THREE.WebGLRenderTarget(size, size), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), bg = scene.background;
  scene.background = null; renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
  const px = new Uint8Array(size * size * 4); renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
  // crop to the prop: the square round what was drawn (a little margin), drawn again through that part of the view only
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (px[(y * size + x) * 4 + 3] > 8) { const t = size - 1 - y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (t < y0) y0 = t; if (t > y1) y1 = t; }
  if (x1 >= x0) {
    const side = Math.max(x1 - x0 + 1, y1 - y0 + 1) * 1.08, cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
    cam.setViewOffset(size, size, cx - side / 2, cy - side / 2, side, side); cam.updateProjectionMatrix();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
  }
  renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha); scene.background = bg; rt.dispose();
  for (const [u, v] of fogs) u.value.copy(v);
  hidden.forEach(o => { o.visible = true; });
  removeShape('__thumb');
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d'), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size * 4; x++) {   // flipped upright, lifted by gain
    const v = px[(size - 1 - y) * size * 4 + x]; img.data[y * size * 4 + x] = x % 4 === 3 ? v : Math.min(255, v * gain[x % 4]);
  }
  g.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

const SHOWN = ['tree', 'crater', 'bulb'];
export async function thumbs(size = 128, gain = [2.5, 2.35, 1.95]) {
  const done = [];
  for (const [k, K] of Object.entries(POINTS)) {
    if (!K.prop && !SHOWN.includes(k)) continue;
    const r = await fetch('/api/thumbs/' + k, { method: 'PUT', body: await thumb(k, size, gain) });
    done.push(k + (r.ok ? '' : ' FAILED ' + r.status));
  }
  return done;
}
