// Baked Blender models (src/models/*.json, made by tools/bake_models.py): base64 Float32 positions,
// normals and uvs per material key. They are already in metres with the muzzle along -Z.
import * as THREE from 'three';

// decodes a baked mesh once; every mesh that uses it shares the geometry
export function bakedGeo(m) {
  if (m.geo) return m.geo;
  const f32 = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Float32Array(a.buffer); };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(f32(m.pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(f32(m.nrm), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(f32(m.uv), 2));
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
