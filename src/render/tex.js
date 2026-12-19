// Picture files (app/assets/, tools/build.mjs) as lazy textures: nothing is fetched or decoded until a material that is drawn asks
// for it (renderer.js mat(): the map uniform calls useTex), or game.js warms every texture the built level uses. So a level only
// loads its own pictures: other levels' props, soldier sheets of types it has no soldiers of, etc. stay on disk.
// Sharp pixels, no mipmaps (the PS1 look). One decoded image per file, shared by every texture made from it.
import * as THREE from 'three';

const IMAGES = new Map();   // src -> Promise<HTMLImageElement>
const SHARED = new Map();   // src + options -> texture (fileTex(..., true))
const loader = new THREE.ImageLoader();

// o: { repeat (wrap both ways), linear (smooth filtering), turn (quarter turns to the right, 0-3), flip (mirrored after the turn) };
// shared: one texture (one GPU upload) for every caller with this file + options
export function fileTex(src, o = {}, shared = false) {
  const key = src + (o.repeat ? '|r' : '') + (o.linear ? '|l' : '') + (o.turn ? '|t' + o.turn : '') + (o.flip ? '|f' : '');
  if (shared && SHARED.has(key)) return SHARED.get(key);
  const t = new THREE.Texture();
  t.magFilter = t.minFilter = o.linear ? THREE.LinearFilter : THREE.NearestFilter; t.generateMipmaps = false;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.lazySrc = src;           // own property: Texture.clone() does not copy it (clones share the loaded image)
  if (o.turn || o.flip) t.lazyTurn = { turn: o.turn || 0, flip: !!o.flip };
  if (shared) SHARED.set(key, t);
  return t;
}

// start loading a lazy texture (once); a texture without a file (canvas, data) is returned as it is
export function useTex(t) {
  const src = t && t.lazySrc;
  if (!src) return t;
  t.lazySrc = null;
  let p = IMAGES.get(src);
  if (!p) { p = loader.loadAsync(src); IMAGES.set(src, p); p.catch(e => console.warn('texture failed to load:', src, e)); }
  const tw = t.lazyTurn;
  p.then(img => { t.image = tw ? turned(img, tw.turn, tw.flip) : img; t.needsUpdate = true; }, () => {});
  return t;
}

// a picture turned k quarter turns to the right and then (flip) mirrored, as a canvas: a texture ID's "~r1m" (tools/texlib.mjs)
function turned(img, k, flip) {
  const w = img.width, h = img.height, c = document.createElement('canvas');
  [c.width, c.height] = k % 2 ? [h, w] : [w, h];
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
  x.translate(c.width / 2, c.height / 2); if (flip) x.scale(-1, 1); x.rotate(k * Math.PI / 2);
  x.drawImage(img, -w / 2, -h / 2);
  return c;
}

// a map uniform that loads its texture the first time it is drawn
export function lazyMap(t) {
  return { get value() { if (t && t.lazySrc) useTex(t); return t; }, set value(v) { t = v; } };
}

// settles once every picture asked for so far has loaded (or failed): game.js then uploads them to the GPU (renderer.js warmGPU)
export const texturesLoaded = () => Promise.allSettled([...IMAGES.values()]);

// load every texture the objects under root use now (after the level is built), so turning round never shows a blank one
export function warmTextures(root) {
  root.traverse(o => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.uniforms && m.uniforms.map) useTex(m.uniforms.map.value);
      if (m.map) useTex(m.map);
    }
  });
}
