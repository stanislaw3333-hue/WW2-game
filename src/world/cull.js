// Fog culling: fogged scenery past the fog's end (render/renderer.js FOG) is all fog colour, so it is not drawn: each frame every
// fogged mesh further than that from the camera is moved to layer HIDDEN, which the cameras do not see. Tall meshes (tree lines,
// buildings: core/config.js CULL.skylineHeight) still draw out to CULL.skylineFar, so the skyline keeps its dark shapes. Low
// see-through cards (grass tufts, crops) go sooner, past CULL.grassFar, and furniture inside a building (imported models in a
// LEVEL.indoors box) whenever the camera is more than CULL.indoorFar from that building.
// Not culled: unfogged materials (sky, beams, flak, aircraft), meshes with frustumCulled = false (skinned soldiers), and everything in
// the in-game edit mode. Raycasts see HIDDEN too (sight.js, shooting.js and edit.js enable every layer), so culling never changes
// what soldiers can see or bullets can hit.
import { S } from '../core/state.js';
import { CULL } from '../core/config.js';
import { FOG } from '../render/renderer.js';
import { LEVEL } from '../levels/index.js';
import { DoubleSide } from 'three';

export const HIDDEN = 1;            // layer of culled meshes (the cameras see layer 0 only)
const SHOWN_MASK = 1, HIDDEN_MASK = 1 << HIDDEN;
let list = [], seenChildren = -1, frame = 0;
const stats = { meshes: 0, hidden: 0 };

const fogged = m => m && !Array.isArray(m) && m.uniforms && m.uniforms.uFog && m.uniforms.uFog.value.y < 1000;
function collect(scene) {
  list = [];
  scene.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.frustumCulled === false || !fogged(o.material)) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    list.push(o);
    // its kind for the nearer rules: a low card (o.cullGrass), or furniture in a building (o.cullRoom: that building's box)
    const e = o.matrixWorld.elements, sc = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]), b = g.boundingBox;
    o.cullGrass = !o.userData.model && o.material.side === DoubleSide && (b.max.y - b.min.y) * sc < CULL.grassHeight;   // (not a part of an imported model: the rest of it would still show)
    const c = g.boundingSphere.center, x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
    o.cullRoom = (o.userData.model && (LEVEL.indoors || []).find(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) || null;
  });
  stats.meshes = list.length;
}

// show every mesh again (edit mode, the top-down map render, or culling turned off)
export function uncullAll() { for (const o of list) o.layers.mask = SHOWN_MASK; stats.hidden = 0; }

export function cullFrame(scene, camera) {
  // the list is refreshed when the scene's top level changes, and twice a second anyway (meshes added inside groups)
  if (scene.children.length !== seenChildren || ++frame % 30 === 0) { seenChildren = scene.children.length; collect(scene); }
  if (S.state === 'edit' || S.noCull) { uncullAll(); return; }
  const far = FOG[1] + CULL.margin, cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
  let hidden = 0;
  for (const o of list) {
    const e = o.matrixWorld.elements, s = o.geometry.boundingSphere, b = o.geometry.boundingBox;
    const sc = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);   // the object's scale (uniform in this game)
    const x = e[0] * s.center.x + e[4] * s.center.y + e[8] * s.center.z + e[12];
    const y = e[1] * s.center.x + e[5] * s.center.y + e[9] * s.center.z + e[13];
    const z = e[2] * s.center.x + e[6] * s.center.y + e[10] * s.center.z + e[14];
    const d = Math.hypot(x - cx, y - cy, z - cz) - s.radius * sc;
    const r = o.cullRoom;   // (furniture: the camera's distance to its building's footprint)
    const show = r ? Math.hypot(Math.max(r.x0 - cx, 0, cx - r.x1), Math.max(r.z0 - cz, 0, cz - r.z1)) < CULL.indoorFar && d < far
      : o.cullGrass ? d < CULL.grassFar
        : d < far || (d < CULL.skylineFar && (b.max.y - b.min.y) * sc >= CULL.skylineHeight);
    o.layers.mask = show ? SHOWN_MASK : HIDDEN_MASK;
    if (!show) hidden++;
  }
  stats.hidden = hidden;
}
export const cullStats = () => ({ ...stats });
