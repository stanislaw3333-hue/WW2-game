// Baked Blender models (src/models/*.json, made by tools/bake_models.py): positions, normals and uvs per material key, in metres
// with the muzzle along -Z. The build (tools/build.mjs) moves each mesh's arrays into a binary file: m.bin = { url, vc (vertices),
// ic (indices), big (u32 indices), p / n / u / i (byte offsets) }, loaded before the game starts (render/bins.js). Meshes the build
// leaves alone (the skinned soldier rig) keep their base64 Float32 arrays (pos, nrm, uv).
import * as THREE from 'three';
import { BINS } from './bins.js';

// decodes a baked mesh once; every mesh that uses it shares the geometry
export function bakedGeo(m) {
  if (m.geo) return m.geo;
  const g = new THREE.BufferGeometry();
  if (m.bin) {
    const b = m.bin, buf = BINS.get(b.url);
    if (!buf) throw new Error('model data not loaded: ' + b.url);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, b.p, b.vc * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, b.n, b.vc * 3), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, b.u, b.vc * 2), 2));
    g.setIndex(new THREE.BufferAttribute(b.big ? new Uint32Array(buf, b.i, b.ic) : new Uint16Array(buf, b.i, b.ic), 1));
  } else {
    const f32 = s => { const x = atob(s), a = new Uint8Array(x.length); for (let i = 0; i < x.length; i++) a[i] = x.charCodeAt(i); return new Float32Array(a.buffer); };
    g.setAttribute('position', new THREE.BufferAttribute(f32(m.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(f32(m.nrm), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(f32(m.uv), 2));
  }
  m.geo = g;
  return g;
}
// a moving part that turns about its own axis: the outer group sits at the pivot (x, y) and at z0 along the gun, the inner one
// puts the baked meshes back at their place, so outer.position.z = z0 is the part at rest and outer.rotation.z turns it about the pivot
export function pivotGroup(parent, meshes, pivot, z0 = pivot[2]) {
  const outer = new THREE.Group(), inner = new THREE.Group();
  outer.position.set(pivot[0], pivot[1], z0); inner.position.set(-pivot[0], -pivot[1], -z0);
  parent.add(outer); outer.add(inner); meshes.forEach(m => inner.add(m));
  return outer;
}
// adds each baked mesh under parent, with the material that matches its key; returns the meshes
export function addBaked(data, parent, mats) {
  return data.meshes.map(m => { const mesh = new THREE.Mesh(bakedGeo(m), mats[m.mat]); parent.add(mesh); return mesh; });
}
