// Builds the current level once at import (levels/index.js picks it), then the sky, searchlights, fixed lighting
// and the player's start. Level geometry lives in src/levels/<id>/; this file stays level-neutral.
import * as THREE from 'three';
import { scene, worldL, gunL, mat } from '../render/renderer.js';
import { addBaked } from '../render/baked.js';
import { PROPS } from '../models/props/index.js';
import { M } from '../render/materials.js';
import { player } from '../core/state.js';
import { LEVEL, LAYOUT, buildLevel } from '../levels/index.js';
import { buildSearchlights, buildSmallSearchlights } from '../effects/searchlight.js';

buildLevel();
// --- sky: the night-sky sphere, or the sky-dome model the layout names ("sky": an imported model of category sky, docs/models.md),
// unlit and scaled to the sphere's size; either way it follows the camera (world/update.js)
export const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 20, 12), M.sky);
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
const dome = LAYOUT?.sky && PROPS[LAYOUT.sky];
if (dome?.model) {
  sky.geometry = new THREE.BufferGeometry();
  const mats = {};
  for (const [k, src] of Object.entries(dome.tex)) {
    const t = new THREE.TextureLoader().load(src); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    mats[k] = mat(t, { emis: 1, fog: false, affine: 0, snap: false, side: THREE.DoubleSide, depthWrite: false });
  }
  const g = new THREE.Group(), [sx, sy, sz] = dome.size, s = 580 / Math.max(sx, sz);   // just inside the camera's far plane
  g.scale.setScalar(s); g.position.y = -Math.min(20, sy * s * 0.05);   // its rim a little below the horizon
  for (const m of addBaked(dome.model, g, mats)) { m.renderOrder = -10; m.frustumCulled = false; }
  sky.add(g);
} else if (LAYOUT?.sky) console.warn('sky: no bundled sky model called', LAYOUT.sky);
if (LEVEL.searchlights) buildSearchlights(LEVEL.searchlights);   // three beams far off on the side opposite the moon
if (LEVEL.searchlights && LEVEL.flak) buildSmallSearchlights(LEVEL.flak);   // a small beam by each flak gun, where the airbursts are

// ------------------------------------------------------------------ fixed lighting
const L = LEVEL.light;
worldL.uAmbient.value.set(...L.ambient);
worldL.uSunDir.value.set(...L.sunDir).normalize();
worldL.uSunCol.value.set(...L.sunCol);
gunL.uSunDir.value.set(...L.gunSunDir).normalize();

// player start
Object.assign(player, { x: LEVEL.spawn.x, z: LEVEL.spawn.z, yaw: LEVEL.spawn.yaw });
