// The aircraft models the sky uses (effects/flyover.js overhead passes, formation.js far off, raid.js air raid waves, shootdown.js the
// fighter the meadow's flak gun brings down): all near-black and unfogged, each in a group whose length runs along +X, nose at +X.
//   stuka: the Ju 87 (src/models/ju87.json)   bomber: the Ju 52 (ju52.json)   spitfire: the imported prop SKY_CRAFT.spitfire
//   (src/models/props; bundled because tools/import_model.mjs usedModels names it; nose at +Z there, turned here)
import * as THREE from 'three';
import { SKY_CRAFT } from '../core/config.js';
import { mat } from '../render/renderer.js';
import { T } from '../render/materials.js';
import { addBaked } from '../render/baked.js';
import { PROPS } from '../models/props/index.js';
import JU87_MODEL from '../models/ju87.json';
import JU52_MODEL from '../models/ju52.json';

// unfogged: the aircraft fly far past the fog's end; fogged they would be fog colour and fog culling (world/cull.js) would hide them
export const SKY_MAT = mat(T.white, { tint: SKY_CRAFT.tint, fog: false });
const BAKED = { stuka: JU87_MODEL, bomber: JU52_MODEL };

// the meshes of aircraft `kind` added under group g (its scale and turn are the caller's); returns g
export function addCraft(kind, g) {
  const prop = SKY_CRAFT[kind] && PROPS[SKY_CRAFT[kind]];
  if (prop && prop.model) {   // an imported prop: nose +Z, bottom at y 0 -> nose +X, middle at the group's origin
    const inner = new THREE.Group(); inner.rotation.y = Math.PI / 2; inner.position.y = -prop.size[1] / 2; g.add(inner);
    const all = new Proxy({}, { get: () => SKY_MAT });   // every material of it the same near-black
    addBaked(prop.model, inner, all);
    return g;
  }
  addBaked(BAKED[kind] || BAKED.stuka, g, { metal: SKY_MAT });   // (the Ju 87 too if the prop is missing)
  return g;
}
