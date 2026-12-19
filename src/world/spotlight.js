// The searchlight a layout places (model point `searchlight`; SPOTLIGHT in core/config.js): the imported stand, and on it the imported
// head (both baked in place from one download: tools/import_model.py whole=1) turned SPOTLIGHT.tilt degrees up about its middle, so its
// lens aims into the sky the way the point is turned (the editor's facing line). A beam of light from the lens (soft sides, a brighter
// core, fading along its length, dust drifting through it), a glare on the lens (brightest looking into it) and a light tinting what
// stands near it (lightDefs, as the lamps). The beam and glare are not solid and not shot.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { lightDefs } from '../core/state.js';
import { SPOTLIGHT as SP } from '../core/config.js';
import { scene, camera } from '../render/renderer.js';
import { placeModel } from './models.js';
import { PROPS } from '../models/props/index.js';

export const isSpotlight = name => name === SP.model;

const UP = new THREE.Vector3(0, 1, 0), lamps = [], _v = new THREE.Vector3();
let beamMat = null, glowTex = null;

const VERT = `
  uniform float uLen;
  varying float vT; varying float vU; varying vec3 vN; varying vec3 vV;
  void main() {
    vT = position.y / uLen; vU = uv.x;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalMatrix * normal; vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  uniform vec3 uCol; uniform float uAlpha, uEdge, uCore, uDust, uTime;
  varying float vT; varying float vU; varying vec3 vN; varying vec3 vV;
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));          // 1 through the middle of the shaft, 0 at its sides
    float shaft = pow(facing, uEdge) + uCore * pow(facing, uEdge * 5.0);
    float along = (1.0 - vT); along *= along;                          // brightest at the lens, gone at the far end
    float dust = 1.0 + uDust * sin(vT * 38.0 - uTime * 0.7 + vU * 18.85) * sin(vT * 11.0 + uTime * 0.31 + vU * 6.28);
    float a = uAlpha * shaft * along * dust * smoothstep(0.0, 0.015, vT);
    gl_FragColor = vec4(uCol * a, 1.0);
  }`;
function beamMaterial() {
  return beamMat ||= new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uLen: { value: SP.len }, uCol: { value: new THREE.Color(...SP.col) }, uAlpha: { value: SP.alpha }, uEdge: { value: SP.edge },
      uCore: { value: SP.core }, uDust: { value: SP.dust }, uTime: { value: 0 } },
  });
}
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,255,255,0.8)'); g.addColorStop(0.45, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (glowTex = new THREE.CanvasTexture(c));
}

// a searchlight standing at (x, y, z), turned rot (its lens toward (sin rot, cos rot) before the tilt), scaled (null: the model's default)
export function placeSpotlight(x, y, z, rot = 0, scale = null, dark = null) {
  scale ??= PROPS[SP.model]?.scale ?? null;   // (a default size set on the searchlight in the editor sizes both pieces)
  dark ??= PROPS[SP.model]?.dark ?? SP.dark;
  y -= SP.base * (scale ?? 1);   // the turntable on the ground (or the crate), its cable hidden below
  const stand = placeModel(SP.stand, x, y, z, rot, scale, null, null, 0, 0, dark), head = placeModel(SP.head, x, y, z, rot, scale, null, null, 0, 0, dark);
  if (!stand || !head) return null;
  // the head turned up about the middle of its own bounds
  const box = new THREE.Box3();
  for (const m of head.children) if (m.geometry) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrix)); }
  if (box.isEmpty()) return null;   // (not in this build yet: a grey box)
  const c = box.getCenter(new THREE.Vector3()), pivot = new THREE.Group();
  pivot.position.copy(c); head.add(pivot);
  for (const m of [...head.children]) if (m !== pivot) { pivot.add(m); m.position.sub(c); }
  pivot.rotation.x = -SP.front * SP.tilt * Math.PI / 180;
  head.updateMatrixWorld(true);
  const lens = pivot.localToWorld(new THREE.Vector3(0, 0, (SP.front > 0 ? box.max.z : box.min.z) - c.z));
  const dir = new THREE.Vector3(0, 0, SP.front).transformDirection(pivot.matrixWorld);
  // the beam: a cone from the lens, narrow end there
  const g = new THREE.CylinderGeometry(SP.r1, SP.r0, SP.len, 28, 1, true); g.translate(0, SP.len / 2, 0);
  const beam = new THREE.Mesh(g, beamMaterial());
  beam.position.copy(lens); beam.quaternion.setFromUnitVectors(UP, dir); beam.frustumCulled = false; scene.add(beam);
  // the glare on the lens
  const gm = new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(...SP.col), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(SP.glow, SP.glow), gm);
  glow.position.copy(lens).addScaledVector(dir, 0.04); scene.add(glow);
  lightDefs.push({ pos: new V3().copy(lens).addScaledVector(dir, 0.4), col: SP.spill });
  lamps.push({ glow, dir });
  return { stand, head, beam, glow };
}

// every frame: the dust drifts, each glare faces the camera, brighter the more the camera looks down the beam
export function updateSpotlights(time) {
  if (!lamps.length) return;
  beamMat.uniforms.uTime.value = time;
  for (const l of lamps) {
    if (!l.glow.parent) continue;   // (taken out of the world: a hidden point)
    l.glow.quaternion.copy(camera.quaternion);
    const into = Math.max(0, _v.subVectors(camera.position, l.glow.position).normalize().dot(l.dir));
    l.glow.material.opacity = 0.35 + 0.65 * into * into;
  }
}
