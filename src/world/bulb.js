// A light bulb hanging from the ceiling (layout `bulb` point; BULB in core/config.js): a thin flex from the ceiling, a small socket, a
// bright bulb with a glare round it, and a point light like the courtyard lamps (lightDefs; world/update.js uses the nearest ones).
// Not solid and not shootable.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { lightDefs } from '../core/state.js';
import { BULB } from '../core/config.js';
import { scene } from '../render/renderer.js';
import { M } from '../render/materials.js';
import { addBox, addCyl, addGlow } from './geo.js';

let bulbMat = null, flexMat = null;   // the lit glass: plain bright colour, no shading; the flex: black
// x, z: where it hangs; o.ceiling: m to the ceiling; o.cord: m of flex; o.off: unlit (no light, dull glass)
export function placeBulb(x, z, o = {}) {
  const top = o.ceiling || BULB.ceiling, cord = o.cord ?? BULB.cord, r = BULB.r, sock = 0.06;
  const y = top - cord - sock - r;   // the bulb's middle
  flexMat ||= new THREE.MeshBasicMaterial({ color: 0x080808 });
  addBox(x, top - cord, z, 0.012, cord, 0.012, flexMat, { solid: false, shoot: false, fit: true });   // the flex
  addCyl(x, top - cord - sock, z, r * 0.62, sock, M.iron, { sides: 8, solid: false, shoot: false });    // the socket
  bulbMat ||= new THREE.MeshBasicMaterial({ color: 0xfff1c8 });
  const g = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), o.off ? M.iron : bulbMat);
  g.position.set(x, y, z); g.scale.y = 1.25; scene.add(g);
  if (o.off) return;
  addGlow(x, y, z, BULB.glow, 0);
  lightDefs.push({ pos: new V3(x, y, z), col: BULB.col });
}
