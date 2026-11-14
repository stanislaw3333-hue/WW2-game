// Shared level helpers: the seeded RNG (call order is fixed: yard1, yard2, detail), crate shorthand.
import { rng } from '../textures.js';
import { M } from '../render/materials.js';
import { addBox } from './geo.js';

export const R = rng(77);
export const crate = (x, y, z, s, rot = 0, m = M.crate) => addBox(x, y, z, s, s, s, m, { fit: true, rotY: rot, wood: true, solid: y === 0 });
// long crate with the eagle stamp (the same picture on every face): 2.0 x 0.9 x 1.0 m, the size of the wide crate by the tower
export const crateLong = (x, y, z, rot = 0) => addBox(x, y, z, 2.0, 0.9, 1.0, M.crateWide, { fit: true, rotY: rot, wood: true, solid: y === 0 });
// long ammo crate with the sheet crate_ammo_atlas.png laid out per face (pixel boxes of the 512 x 512 sheet): stencilled lid text on one long
// side, the eagle on the other, plain plank ends and top. 2.0 x 0.9 x 1.0 m.
const AT = { front: [62, 130, 330, 262], back: [62, 4, 330, 120], end: [0, 285, 135, 410], top: [140, 392, 405, 512] };
export function crateAmmo(x, y, z, rot = 0) {
  const m = addBox(x, y, z, 2.0, 0.9, 1.0, M.crateAmmo, { fit: true, rotY: rot, wood: true, solid: y === 0, seg: 100 });
  const uv = m.geometry.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; each face's 4 corners run top-left, top-right, bottom-left, bottom-right
  const face = (i, [x0, y0, x1, y1]) => {
    const u0 = x0 / 512, u1 = x1 / 512, v0 = 1 - y0 / 512, v1 = 1 - y1 / 512;
    uv.setXY(i * 4, u0, v0); uv.setXY(i * 4 + 1, u1, v0); uv.setXY(i * 4 + 2, u0, v1); uv.setXY(i * 4 + 3, u1, v1);
  };
  face(0, AT.end); face(1, AT.end); face(2, AT.top); face(3, AT.top); face(4, AT.front); face(5, AT.back);
  uv.needsUpdate = true;
  return m;
}
// grey cross-braced crate, the same picture on every side
export const crateX = (x, y, z, s, rot = 0) => crate(x, y, z, s, rot, M.crateX);
