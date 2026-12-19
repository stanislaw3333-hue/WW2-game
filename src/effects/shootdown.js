// A fighter shot down by a flak gun (SHOOTDOWN in core/config/world.js), started by the level logic's custom event through
// EVENT_API.shootdown (logic/logic.js): a near-black Spitfire flies in toward the gun along its barrel's way; the gun fires a burst at
// it (world/flakgun.js fireFlak, its own firing held meanwhile), each shell an air burst by the plane (effects/flak.js burstAt), the
// last one on it. Still manned for that shot, the gun hits it: fire and smoke stream from a wing, it rolls and dives along a curve into
// the crash spot, its engine louder and rising in pitch; there the plane crash sound and a big blast (effects/grenade.js explode), the view shaken, its wreck shown
// (onCrash), the wreck burning a while, then smoking, then smoking thinly. The gunner killed or off the gun before then: it flies on and is gone.
import * as THREE from 'three';
import { SHOOTDOWN as SD, FLYOVER, FLAK_GUN } from '../core/config.js';
import { S, player } from '../core/state.js';
import { V3 } from '../core/util.js';
import { scene } from '../render/renderer.js';
import { T } from '../render/materials.js';
import { playFlyby, playFlakSound, playLogicSound } from '../audio/audio.js';
import { fireFlak, flakGuns } from '../world/flakgun.js';
import { groundAt } from '../player/collide.js';
import { addCraft } from './aircraft.js';
import { burstAt } from './flak.js';
import { explode } from './grenade.js';

const FRAMES = 55, COLS = 8, ROWS = 7;   // the explosion sheet (T.explosionSheet, as effects/grenade.js): fire first, smoke at the end
const rnd = ([a, b]) => a + Math.random() * (b - a);
const ENGINE = { ...FLYOVER, soundGain: FLYOVER.soundGain * SD.gain };

let plane = null;   // the plane's group, built at the first shoot-down
let run = null;     // the shoot-down under way (or its wreck still burning): see shootDown
const puffs = [];   // fire and smoke sprites: { s, t, life, f0, size0, size1, rise }

function puff(x, y, z, life, f0, size0, size1, rise, tint, alpha = 1) {
  let p = puffs.find(q => q.t >= q.life);
  if (!p) {
    const map = T.explosionSheet.clone(); map.repeat.set(1 / COLS, 1 / ROWS); map.needsUpdate = true;   // own copy: its own frame
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
    scene.add(s); p = { s, t: 0, life: 0 }; puffs.push(p);
  }
  Object.assign(p, { t: 0, life, f0, size0, size1, rise });
  p.s.material.color.setRGB(...(tint || [1, 1, 1])); p.s.material.opacity = alpha; p.s.position.set(x, y, z); p.s.visible = true;
  p.s.material.rotation = Math.random() * Math.PI * 2;
}
function updatePuffs(dt) {
  for (const p of puffs) {
    if (p.t >= p.life) continue;
    p.t += dt; const u = Math.min(1, p.t / p.life);
    if (u >= 1) { p.s.visible = false; continue; }
    const f = Math.min(FRAMES - 1, Math.floor(p.f0 + u * (FRAMES - 1 - p.f0)));
    p.s.material.map.offset.set((f % COLS) / COLS, 1 - (Math.floor(f / COLS) + 1) / ROWS);
    p.s.scale.setScalar(p.size0 + (p.size1 - p.size0) * u);
    p.s.position.y += p.rise * dt;
  }
}

// starts a shoot-down by flak gun `gun` (world/flakgun.js flakGuns entry) of a plane that crashes at spot { x, z }; onCrash() when it hits
// the ground (shows its wreck), given how it hit: { x, z, rot (its heading, the way a layout point turns), tip (rad nose down) }. Returns the run: run.done turns true once it has crashed or flown off
export function shootDown(gun, spot, onCrash = () => {}) {
  resetShootdown();
  if (!plane) { plane = new THREE.Group(); plane.rotation.order = 'YZX'; plane.scale.setScalar(SD.scale); scene.add(addCraft('spitfire', plane)); }
  const ux = Math.cos(gun.rot), uz = -Math.sin(gun.rot);   // the barrel's way across the ground
  const gy = groundAt(gun.muzzle.x, gun.muzzle.z, gun.muzzle.y), y = gy + SD.alt;
  const hitDist = Math.max(10, (y - gun.muzzle.y) / Math.tan(FLAK_GUN.elev * Math.PI / 180));   // where the barrel aims at that height
  const H = new V3(gun.muzzle.x + ux * hitDist, y, gun.muzzle.z + uz * hitDist);   // where the last shell gets it
  const cy = groundAt(spot.x, spot.z, 1);
  // its dive: a curve from H, on along its way first, down into the crash spot; measured out so the plane goes along it by distance
  const P1 = new V3(H.x - ux * Math.hypot(spot.x - H.x, spot.z - H.z) * 0.5, y, H.z - uz * Math.hypot(spot.x - H.x, spot.z - H.z) * 0.5);
  const C = new V3(spot.x, cy, spot.z), pts = [], len = [0];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
    pts.push(new V3(a * H.x + b * P1.x + c * C.x, a * H.y + b * P1.y + c * C.y, a * H.z + b * P1.z + c * C.z));
    if (i) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const L = len[40], T = 2 * L / (SD.speed + SD.diveSpeed);
  const shots = Array.from({ length: SD.shots }, (_, i) => ({ at: SD.lead - SD.shellT - (SD.shots - 1 - i) * SD.shotGap, last: i === SD.shots - 1, fired: false, burstT: -1 }));
  gun.held = true;
  run = { gun, ux, uz, H, hitDist, y, C, pts, len, L, T, shots, onCrash, t: 0, phase: 'in', hit: false, sound: null, puffT: 0, roll: 0, fireLeft: 0, smokeLeft: 0, done: false };
  plane.visible = true;
  place(H.x + ux * SD.speed * SD.lead, y, H.z + uz * SD.speed * SD.lead, -ux, 0, -uz, 0);
  run.sound = playFlyby('planeFlyby', ENGINE, plane.position.x, y, plane.position.z);
  return run;
}

// the plane at (x, y, z) heading along (dx, dy, dz), rolled `roll` about its length; its engine sound with it
function place(x, y, z, dx, dy, dz, roll) {
  plane.position.set(x, y, z);
  plane.rotation.set(roll, Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)));
  if (run && run.sound) run.sound.move(x, y, z);
}
// where the dive is after d m along it: position and heading
function along(d, out, dir) {
  const r = run, k = Math.max(0, Math.min(39, r.len.findIndex(v => v >= d) - 1)), u = Math.min(1, Math.max(0, (d - r.len[k]) / Math.max(1e-6, r.len[k + 1] - r.len[k])));
  out.lerpVectors(r.pts[k], r.pts[k + 1], u); dir.subVectors(r.pts[k + 1], r.pts[k]).normalize();
}
const at = new V3(), dir = new V3(), wing = new V3();

// every frame (effects/flyover.js updateFlyover): the plane on its way, the gun's shots and their bursts, the dive, the crash, the wreck's fire
export function updateShootdown(dt) {
  updatePuffs(dt);
  const r = run; if (!r || S.state !== 'play') return;
  r.t += dt;
  if (r.phase === 'in' || r.phase === 'away') {
    const d = SD.speed * r.t;   // m flown from its start, straight toward the gun (and on past it, not hit)
    const sx = r.H.x + r.ux * SD.speed * SD.lead, sz = r.H.z + r.uz * SD.speed * SD.lead;
    const climb = r.phase === 'away' ? (r.t - SD.lead) * 4 : 0;
    place(sx - r.ux * d, r.y + climb, sz - r.uz * d, -r.ux, r.phase === 'away' ? 0.07 : 0, -r.uz, 0);
    for (const s of r.shots) {
      if (!s.fired && r.t >= s.at) {
        s.fired = true;
        if (!r.gun.manned || !r.gun.g.parent) { s.burstT = -1; continue; }   // nobody on the gun now
        fireFlak(r.gun); s.burstT = SD.shellT; s.hit = s.last;
      }
      if (s.burstT > 0 && (s.burstT -= dt) <= 0) {   // the shell bursts by the plane: off it, the last one on it
        const a = Math.random() * Math.PI * 2, m = s.hit ? 1.5 : rnd(SD.miss);
        const bx = plane.position.x + Math.cos(a) * m, by = plane.position.y + (Math.random() - 0.3) * m * 0.6, bz = plane.position.z + Math.sin(a) * m;
        burstAt(bx, by, bz, s.hit ? 3 : 1, SD.burstSize);
        playFlakSound(0.9 + Math.random() * 0.2, bx, by, bz);
        if (s.hit) r.hit = true;
      }
    }
    if (r.phase === 'in' && r.t >= SD.lead) {
      if (r.hit) { r.phase = 'dive'; r.t = 0; r.gun.held = false; r.gun.shot = true; }
      else if (r.shots.every(s => s.fired && s.burstT <= 0)) { r.phase = 'away'; r.gun.held = false; r.gun.shot = true; }
    }
    if (r.phase === 'away' && d > SD.speed * SD.lead + r.hitDist + SD.fly) { plane.visible = false; r.done = true; r.phase = 'over'; }
  } else if (r.phase === 'dive') {
    const u = Math.min(1, r.t / r.T), d = SD.speed * r.t + 0.5 * ((SD.diveSpeed - SD.speed) / r.T) * r.t * r.t;   // from speed to diveSpeed along it
    along(Math.min(d, r.L), at, dir);
    r.roll += SD.roll * dt * (0.4 + u);
    place(at.x, at.y, at.z, dir.x, dir.y, dir.z, r.roll);
    if (r.sound) { r.sound.rate(1 + (SD.pitch - 1) * u ** SD.pitchCurve); r.sound.vol(1 + (SD.diveGain - 1) * u); }
    if ((r.puffT -= dt) <= 0) {   // fire and smoke streaming from the right wing
      r.puffT = SD.puffEvery;
      plane.updateMatrixWorld(true); plane.localToWorld(wing.set(0, 0, SD.wing));
      puff(wing.x, wing.y, wing.z, SD.puffT, 2, SD.puffSize[0], SD.puffSize[1], 1.5);
    }
    if (d >= r.L) crash(r);
  } else if (r.phase === 'wreck') {   // the wreck burning (and smoking), then smoking, then smoking thinly
    r.fireLeft -= dt; r.smokeLeft -= dt; r.thinLeft -= dt; r.puffT -= dt; r.smokeT -= dt;
    const j = () => (Math.random() - 0.5) * 3;
    if (r.fireLeft > 0 && r.puffT <= 0) { r.puffT = SD.fireEvery; puff(r.C.x + j(), r.C.y + 0.8, r.C.z + j(), 1.2, 6, 1.5, 3.5, 2.5); }
    if (r.smokeT <= 0 && r.thinLeft > 0) {
      const thick = r.smokeLeft > 0;
      r.smokeT = thick ? SD.smokeEvery : SD.thinEvery;
      if (thick) puff(r.C.x + j(), r.C.y + 1.5, r.C.z + j(), 4, 34, 2.5, 7, 2, SD.smokeTint);
      else puff(r.C.x + j() * 0.5, r.C.y + 1.2, r.C.z + j() * 0.5, 4, 38, SD.thinSize[0], SD.thinSize[1], 1.5, SD.smokeTint, SD.thinAlpha);
    }
    if (r.thinLeft <= 0) run = null;
  }
}

function crash(r) {
  plane.visible = false;
  if (r.sound) r.sound.stop();
  explode(new V3(r.C.x, r.C.y + 0.5, r.C.z), SD.blast, false);   // (not the player's doing: it alerts nobody, grenade.js)
  playLogicSound('planeCrash', SD.crashGain, 0, { x: r.C.x, y: r.C.y + 1, z: r.C.z });   // the crash itself over the blast
  const dist = Math.hypot(player.x - r.C.x, player.z - r.C.z);
  S.quake = Math.max(S.quake, SD.quake * (1 - Math.min(1, Math.max(0, (dist - SD.quakeNear) / (SD.quakeFar - SD.quakeNear)))));
  // how it went in: at the crash spot, heading and nose down as it dived (dir: its heading at the end of the dive, along), and rolled
  // over as far as it had spun in the dive (the flying plane: rotation YZX (roll, heading, pitch) round a model turned to nose +X; a
  // placed model: heading, then tip about its X and roll about its Z, nose +Z; the same turn)
  r.onCrash({ x: r.C.x, z: r.C.z, rot: Math.atan2(dir.x, dir.z), tip: Math.atan2(-dir.y, Math.hypot(dir.x, dir.z)), roll: Math.atan2(Math.sin(r.roll), Math.cos(r.roll)) });
  r.phase = 'wreck'; r.done = true; r.fireLeft = SD.fireT; r.smokeLeft = SD.fireT + SD.smokeT; r.thinLeft = r.smokeLeft + SD.thinT; r.puffT = r.smokeT = 0;
}

// a restart or a loaded game: no plane, no fire, its gun firing on its own again, waiting for its plane again (save.js restores shot)
export function resetShootdown() {
  for (const f of flakGuns) f.shot = false;
  if (run) { if (run.sound) run.sound.stop(); run.gun.held = false; }
  run = null;
  if (plane) plane.visible = false;
  for (const p of puffs) { p.t = p.life; p.s.visible = false; }
}
// ?test only: where the shoot-down is
export const shootdownState = () => run && { phase: run.phase, t: +run.t.toFixed(2), hit: run.hit, plane: plane.position.toArray().map(v => Math.round(v)) };
