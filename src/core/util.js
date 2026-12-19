// Small math helpers and build-wide constants. No game state here.
import * as THREE from 'three';

export const V3 = THREE.Vector3;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const angLerp = (a, b, t) => { const d = (((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * t; };
// critically damped spring, one step: o[k] eases toward target, its speed o[vk] kept on o between calls, so a move starts gently and
// a new target never jerks it (no overshoot from rest). omega 1/s: about 90% of the way in 3.9 / omega s. Stable for any dt.
export function spring(o, k, vk, target, omega, dt) {
  const w = omega * dt, ex = 1 / (1 + w + 0.48 * w * w + 0.235 * w * w * w), ch = o[k] - target, tmp = (o[vk] + omega * ch) * dt;
  o[vk] = (o[vk] - omega * tmp) * ex; o[k] = target + (ch + tmp) * ex;
  return o[k];
}
// spring() whose speed may change by no more than maxAcc a second (and never pass maxVel): a big change of target no longer jolts it
// to full speed in one frame (a spring's acceleration is greatest the moment its target moves). No overshoot at the rates used
export function springCapped(o, k, vk, target, omega, dt, maxAcc, maxVel) {
  const y0 = o[k], v0 = o[vk];
  spring(o, k, vk, target, omega, dt);
  const v1 = clamp(v0 + clamp(o[vk] - v0, -maxAcc * dt, maxAcc * dt), -maxVel, maxVel);
  o[vk] = v1; o[k] = y0 + (v0 + v1) / 2 * dt;
  return o[k];
}
// spring() kept within [lo, hi] (pose weights): at an end its speed stops
export function springTo(o, k, vk, target, omega, dt, lo = 0, hi = 1) {
  const v = spring(o, k, vk, target, omega, dt);
  if (v < lo || v > hi) { o[k] = clamp(v, lo, hi); o[vk] = 0; }
  return o[k];
}
export const TEST = location.search.includes('test');   // ?test: keeps the canvas readable and exposes window.__g
export const LOW_H = 240;                                // height of the low-res HUD and render buffers
// true when (x, z) lies in area {x0, x1, z0, z1}; a missing side is open. Used by level data (nav zones, alert areas).
export const inArea = (a, x, z) => x >= (a.x0 ?? -1e9) && x <= (a.x1 ?? 1e9) && z >= (a.z0 ?? -1e9) && z <= (a.z1 ?? 1e9);
