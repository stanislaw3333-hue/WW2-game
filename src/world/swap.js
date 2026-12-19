// Pieces of the world that can be taken out and put back while the game runs: what a build function added to the scene, the
// collision (boxes, circles, line walls, floors), the shootable meshes, the lights and the F spots (a placed machine gun's, a model's
// INTERACT one). Layout points use it (world/layout/build.js
// placeShape / removeShape: the level logic's show / hide, wrecks, taken things), and hand-built gates (gates in core/state.js).
// The ray grid and the walk grid notice the changed arrays by themselves (world/raygrid.js, enemies/path.js).
import { scene } from '../render/renderer.js';
import { boxes, circles, segs, surfaces, shootables, lightDefs, interactables } from '../core/state.js';

const ARRS = { boxes, circles, segs, surfaces, shoot: shootables, lights: lightDefs, spots: interactables };

// runs build() and returns what it added: { objs, boxes, circles, segs, surfaces, shoot, lights, out: false }
export function capture(build) {
  const objs0 = scene.children.length, n = Object.fromEntries(Object.entries(ARRS).map(([k, a]) => [k, a.length]));
  build();
  const part = { objs: scene.children.slice(objs0), out: false };
  for (const k in ARRS) part[k] = ARRS[k].slice(n[k]);
  return part;
}
// out of the world (scene, collision, shootables, lights)
export function takeOut(part) {
  if (part.out) return;
  for (const o of part.objs) scene.remove(o);
  for (const k in ARRS) {
    const gone = new Set(part[k] || []), a = ARRS[k];
    if (gone.size) for (let i = a.length - 1; i >= 0; i--) if (gone.has(a[i])) a.splice(i, 1);
  }
  part.out = true;
}
// back in, as it was
export function putBack(part) {
  if (!part.out) return;
  for (const o of part.objs) scene.add(o);
  for (const k in ARRS) for (const x of part[k] || []) ARRS[k].push(x);
  part.out = false;
}
