// House furniture baked by tools/bake_furniture.py (src/models/furniture.json): each item stands on y = 0 with its footprint centred and
// its front toward +z. `yaw` turns it (0 faces +z, PI/2 faces +x, PI faces -z, -PI/2 faces -x); y is the floor level it stands on.
// Solid for bodies at its own height (a height-banded block, like the other farmhouse furniture), shootable.
import * as THREE from 'three';
import { boxes, shootables } from '../core/state.js';
import { scene } from '../render/renderer.js';
import { M } from '../render/materials.js';
import { addBaked } from '../render/baked.js';
import FURN from '../models/furniture.json';

export function placeFurniture(name, x, y, z, yaw = 0, o = {}) {
  const it = FURN.items[name], [sx, sy, sz] = it.size;
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; scene.add(g);
  for (const m of addBaked(it, g, M.furn)) { shootables.push(m); m.userData.wood = true; }
  if (o.solid !== false) {
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)), hx = (sx * c + sz * s) / 2, hz = (sx * s + sz * c) / 2;
    boxes.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, y0: y, y1: y + sy });
  }
  return it.size;
}
