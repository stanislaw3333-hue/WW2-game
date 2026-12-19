// Distant flak: the guns on the ground sites in levels/<id>/data.js (flak.sites) put small explosions in the sky, a few at a time, in the direction of
// the searchlights. A burst is FLAK.groupMin..Max small orange flashes, one after another (FLAK.gap s apart), scattered round one point
// below the beam tips. Every site bursts on its own timer (FLAK.visualMin..Max); the two flak sounds (FLAK.aEvery, FLAK.bEvery) are also a burst.
import * as THREE from 'three';
import { FLAK } from '../core/config.js';
import { S } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { scene } from '../render/renderer.js';
import { T } from '../render/materials.js';
import { playFlakSound } from '../audio/audio.js';

const FRAMES = 63, COLS = 8, ROWS = 8;   // the Aerial Fire Burst sprite sheet (T.aerialBurst)

let sites = null, siteLevel = null, aT = FLAK.aEvery * 0.5, bT = FLAK.bEvery * 0.5;
const items = [];     // queued and live explosions
const sprites = [];   // pool of additive sprites

function sprite() {
  let s = sprites.find(p => !p.visible);
  if (!s) {
    const map = T.aerialBurst.clone();   // own copy: each explosion shows its own frame
    map.repeat.set(1 / COLS, 1 / ROWS); map.needsUpdate = true;
    s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, transparent: true, fog: false }));
    scene.add(s); sprites.push(s);
  }
  return s;
}

function init() {
  const f = LEVEL.flak; siteLevel = LEVEL;
  sites = f ? f.sites.map(([x, z]) => ({ x, z, wait: Math.random() * FLAK.visualMax })) : [];
}

// a burst over a site: a few small explosions round one point, queued one after another
function burst(site) {
  const cx = site.x + (Math.random() - 0.5) * 12, cz = site.z + (Math.random() - 0.5) * 12;
  const cy = FLAK.burstMinY + Math.random() * (FLAK.burstMaxY - FLAK.burstMinY);
  const n = FLAK.groupMin + Math.floor(Math.random() * (FLAK.groupMax - FLAK.groupMin + 1));
  const k = Math.random() < FLAK.smallChance ? FLAK.smallScale : 1;   // some bursts are even smaller
  burstAt(cx, cy, cz, n, k);
}
// n flak explosions round (x, y, z), one after another, k x the usual size and spread (also a shell bursting by a plane: effects/shootdown.js)
export function burstAt(x, y, z, n = 1, k = 1) {
  const r = () => (Math.random() - 0.5) * 2 * FLAK.spread * k;
  for (let i = 0; i < n; i++) items.push({ t: -i * FLAK.gap, x: x + (i ? r() : 0), y: y + (i ? r() * 0.6 : 0), z: z + (i ? r() : 0), k, s: null });
}

export function updateFlak(dt) {
  if (!sites || siteLevel !== LEVEL) init();   // LEVEL changes when another level is loaded
  for (const st of sites) { st.wait -= dt; if (st.wait <= 0) { st.wait = FLAK.visualMin + Math.random() * (FLAK.visualMax - FLAK.visualMin); burst(st); } }
  if (sites.length && S.state === 'play') {
    aT -= dt; bT -= dt;
    const fire = rate => {
      const st = sites[(Math.random() * sites.length) | 0];
      burst(st); playFlakSound(rate, st.x, 4, st.z);
    };
    if (aT <= 0) { aT = FLAK.aEvery; fire(1); }
    if (bT <= 0) { bT = FLAK.bEvery; fire(FLAK.bPlayRate); }
  }
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]; it.t += dt;
    if (it.t < 0) continue;   // still waiting its turn in the burst
    if (!it.s) { it.s = sprite(); it.s.visible = true; it.s.position.set(it.x, it.y, it.z); }
    const u = Math.min(1, it.t / FLAK.flashT);
    const fr = Math.min(FRAMES - 1, Math.floor(u * FRAMES)), map = it.s.material.map;   // play the sheet over flashT
    map.offset.set((fr % COLS) / COLS, 1 - (Math.floor(fr / COLS) + 1) / ROWS);
    it.s.scale.setScalar(FLAK.size * it.k);
    if (u >= 1) { it.s.visible = false; items.splice(i, 1); }
  }
}

// ?test only (window.__g.flak(i)): fires a burst from site i now
export const testBurst = (i = 0) => { if (!sites) init(); burst(sites[i]); };
