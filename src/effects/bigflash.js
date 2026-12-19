// Big muzzle flashes in the world (the level logic's `flash X [size=N]`, logic/logic.js: a field gun firing): the guns' own flash
// (weapons/guns.js makeWorldFlash: the muzzle sheet, a front starburst and a side streak) scaled up, at a marker or a thing and turned
// the way it faces (its rot: +Z = (sin rot, cos rot)), shown for LOGIC.flashT s. Each flash is made once and kept for the next.
import { scene } from '../render/renderer.js';
import { LOGIC } from '../core/config.js';
import { makeWorldFlash, randomizeFlash } from '../weapons/guns.js';

const made = new Map();   // size -> [{ g, t }]
const live = [];

export function flashAt(x, y, z, rot = 0, size = LOGIC.flashSize) {
  const list = made.get(size) || made.set(size, []).get(size);
  let f = list.find(o => o.t <= 0);
  if (!f) { f = { g: makeWorldFlash(scene, 0, 0, size), t: 0 }; list.push(f); }
  f.g.position.set(x, y, z); f.g.rotation.y = rot;
  randomizeFlash(f.g); f.g.visible = true; f.t = LOGIC.flashT;
  if (!live.includes(f)) live.push(f);
}
// once per frame in play (logic/logic.js updateLogic)
export function tickFlashes(dt) {
  for (let i = live.length - 1; i >= 0; i--) {
    const f = live[i];
    if ((f.t -= dt) <= 0) { f.g.visible = false; live.splice(i, 1); }
  }
}
// a run starting over: none showing
export function clearFlashes() { for (const f of live) { f.t = 0; f.g.visible = false; } live.length = 0; }
