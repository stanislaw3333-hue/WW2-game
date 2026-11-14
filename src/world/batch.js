// Batch: collects many quads and small solids that share one material into a single mesh (one draw call),
// for large generated areas such as the east approach's ground squares, tree lines, fences and crops.
import * as THREE from 'three';
import { scene } from '../render/renderer.js';
import { shootables } from '../core/state.js';

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

export class Batch {
  constructor() { this.pos = []; this.uv = []; this.idx = []; }
  get count() { return this.pos.length / 3; }
  // a quad a-b-c-d (corners [x, y, z], counter-clockwise seen from the front) with the picture's (u, v) at each corner
  quad(a, b, c, d, uvs) {
    const n = this.count;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (const t of uvs) this.uv.push(t[0], t[1]);
    this.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  // an upright quad from (ax, az) to (bx, bz) between heights y0 and y1; u runs u0..u1 along it, v 0..vTop up it
  wall(ax, az, bx, bz, y0, y1, u0, u1, vTop = 1) {
    this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [[u0, 0], [u1, 0], [u1, vTop], [u0, vTop]]);
  }
  // a flat square on the ground (x..x+s, z..z+s) at height y, the picture tiled every `tile` metres in world space
  floor(x, z, s, y, tile) {
    this.quad([x, y, z + s], [x + s, y, z + s], [x + s, y, z], [x, y, z], [[x / tile, -(z + s) / tile], [(x + s) / tile, -(z + s) / tile], [(x + s) / tile, -z / tile], [x / tile, -z / tile]]);
  }
  // any geometry (e.g. a BoxGeometry), placed at (x, y, z) and turned rotY about the vertical
  geo(g, x, y, z, rotY = 0, rotX = 0) {
    const n = this.count, p = g.attributes.position, t = g.attributes.uv;
    q.setFromEuler(new THREE.Euler(rotX, rotY, 0, 'YXZ')); m4.compose(v.set(x, y, z), q, one);
    for (let i = 0; i < p.count; i++) { const w = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m4); this.pos.push(w.x, w.y, w.z); this.uv.push(t.getX(i), t.getY(i)); }
    const ix = g.index ? g.index.array : [...Array(p.count).keys()];
    for (const i of ix) this.idx.push(n + i);
    g.dispose();
  }
  // build the mesh and add it to the scene. o.shoot: bullets hit it (and it blocks soldiers' sight)
  mesh(material, o = {}) {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, material); scene.add(m);
    if (o.shoot) { shootables.push(m); m.userData.wood = !!o.wood; }
    return m;
  }
}
