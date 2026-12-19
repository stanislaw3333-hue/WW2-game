// Ambience (audio/audio.js starts it): wind, the air siren, the D-Day loop, distant flak and explosions, aircraft flybys (all on the
// background bus), and the German radio sets (one loop that plays from the set nearest the listener; setListener moves it).
import * as THREE from 'three';
import { LEVEL } from '../levels/index.js';
import { radioSpots, radioDead } from '../core/state.js';
import { AMBIENT_DDAY_GAIN, FLAK, RADIO_RANGE, RADIO_SETS } from '../core/config.js';
import { AC, bgOut, world, noiseBuf, BUF, ear } from './core.js';

let radioPanner = null;
const SIREN_GAIN = 0.375;   // background air siren level under the drone (raised 25% from 0.3)
const RADIO_GAIN = 1.1;   // German radio set level at its reference distance

// wind: filtered noise, slowly swelling
export function startWind() {
    const w = AC.createBufferSource(); w.buffer = noiseBuf; w.loop = true;
    const wl = AC.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 260;
    const wg = AC.createGain(); wg.gain.value = 0.16;
    const lfo = AC.createOscillator(); lfo.frequency.value = 0.13; const lg = AC.createGain(); lg.gain.value = 0.08;
    lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    w.connect(wl); wl.connect(wg); wg.connect(bgOut('wind')); w.start();
}
// looping air siren sits under the drone as background; it is heard only outdoors (see setSirenOutdoors)
let sirenGain = null, sirenOutdoors = 1;
export function startSiren() {
  const s = AC.createBufferSource(); s.buffer = BUF.siren; s.loop = true;
  sirenGain = AC.createGain(); sirenGain.gain.value = sirenOutdoors * SIREN_GAIN;
  s.connect(sirenGain); sirenGain.connect(bgOut('siren')); s.start();
}
// fades the siren out when the player goes indoors and back in outdoors (outdoors: 1 outside, 0 inside, between near an open
// doorway to the outside); only acts on a change
export function setSirenOutdoors(outdoors) {
  const v = +outdoors;
  if (v === sirenOutdoors || (Math.abs(v - sirenOutdoors) < 0.03 && v > 0 && v < 1)) return;
  sirenOutdoors = v;
  if (sirenGain && AC) sirenGain.gain.setTargetAtTime(v * SIREN_GAIN, AC.currentTime, 0.3);
}
// the D-Day flak and machine-gun ambience loops for the whole game, quietly (AMBIENT_DDAY_GAIN)
export function startAmbientDday() {
  const s = AC.createBufferSource(); s.buffer = BUF.ambientDday; s.loop = true;
  const g = AC.createGain(); g.gain.value = AMBIENT_DDAY_GAIN;
  s.connect(g); g.connect(bgOut('battle')); s.start();
}
// a flak gun firing far away at (x, y, z): the clip through a low-pass filter, from a point (linear falloff 60..400 m), rate < 1 for the heavier variant
export function playFlakSound(rate, x, y, z) {
  if (!AC || !BUF.flakGun) return;
  const s = AC.createBufferSource(); s.buffer = BUF.flakGun; s.playbackRate.value = rate;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = FLAK.muffleHz;
  const p = AC.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.refDistance = 60; p.maxDistance = 400; p.rolloffFactor = 0.8;
  p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
  const g = AC.createGain(); g.gain.value = FLAK.soundGain;
  s.connect(f); f.connect(p); p.connect(g); g.connect(bgOut('flak')); s.start();
}
// the distant explosion that goes with each sky flash
export function playDistantExplosion(gain) {
  if (!AC || !BUF.distantExplosion) return false;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = BUF.distantExplosion; g.gain.value = gain;
  s.connect(g); g.connect(bgOut('blasts')); s.start();
  return true;
}
// every radio set in the level: the placed radio models (radioSpots, RADIO_SETS) and the level's own RADIO (levels/<id>/data.js)
// (not a set broken by the player: radioDead)
const radioLive = r => !radioDead.some(d => Math.hypot(d.x - r.x, d.z - r.z) < 1.5);
export const radioList = () => (LEVEL.RADIO ? [LEVEL.RADIO, ...radioSpots] : radioSpots).filter(radioLive);
// ONE radio loop for all of them: it plays from the set nearest the listener (moved each frame by setListener), so sets side by side never stack
function nearestRadio(x, y, z) {
  let best = null, bd = Infinity;
  for (const r of radioList()) { const d = (r.x - x) ** 2 + (r.y - y) ** 2 + (r.z - z) ** 2; if (d < bd) { bd = d; best = r; } }
  return best;
}
let radioAt = null, radioGain = null;   // the set the loop plays from now; its level (silent once every set is broken)
export function startRadio() {
  const s = AC.createBufferSource(); s.buffer = BUF.radio; s.loop = true;
  radioPanner = AC.createPanner();
  // linear falloff: full level at 2 m, silent at RADIO_RANGE (the inverse model never reaches zero, so the radio was still audible at spawn)
  radioPanner.panningModel = 'HRTF'; radioPanner.distanceModel = 'linear';
  radioPanner.refDistance = 2; radioPanner.maxDistance = RADIO_RANGE; radioPanner.rolloffFactor = 1;
  const R = radioAt = radioList()[0] || { x: 0, y: -999, z: 0 }; radioPanner.positionX.value = R.x; radioPanner.positionY.value = R.y + 0.2; radioPanner.positionZ.value = R.z;
  const g = radioGain = AC.createGain(); g.gain.value = RADIO_GAIN;
  s.connect(radioPanner); radioPanner.connect(g); g.connect(world); s.start();
}
// propeller flyover: plays the named clip (BUF key: planeFlyby or bomberFlyby) from a point that the caller moves with
// the aircraft each frame. cfg is that aircraft's config (refDist, maxDist, soundGain). The falloff is linear, so the
// sound is loudest when the plane is overhead. Returns { move(x, y, z), done(), rate(r), stop() }, or null if not loaded. The clip plays
// to its end (done() turns true then); the caller keeps moving it until then.
export function playFlyby(name, cfg, x, y, z) {
  if (!AC || !BUF[name]) return null;
  const s = AC.createBufferSource(); s.buffer = BUF[name];
  let ended = false;
  s.onended = () => { ended = true; };
  const p = AC.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'linear';
  p.refDistance = cfg.refDist; p.maxDistance = cfg.maxDist; p.rolloffFactor = 1;
  const g = AC.createGain(); g.gain.value = cfg.soundGain;
  s.connect(p); p.connect(g); g.connect(bgOut('aircraft'));
  const move = (px, py, pz) => { p.positionX.value = px; p.positionY.value = py; p.positionZ.value = pz; };
  move(x, y, z);
  s.start();
  // rate(r): its pitch and speed (a diving plane's engine screams up: effects/shootdown.js); vol(k): k x as loud; stop(): silent at once
  const rate = r => { s.playbackRate.setTargetAtTime(r, AC.currentTime, 0.05); };
  const vol = k => { g.gain.setTargetAtTime(cfg.soundGain * k, AC.currentTime, 0.05); };
  const stop = () => { if (ended) return; ended = true; try { s.stop(); } catch { /* not started */ } };
  return { move, done: () => ended, rate, vol, stop };
}
// keeps the audio listener on the camera each frame so the radio pans and fades with the player's view
const fwd = new THREE.Vector3();
export function setListener(camera) {
  ear.x = camera.position.x; ear.y = camera.position.y; ear.z = camera.position.z;
  if (!AC) return;
  const L = AC.listener, p = camera.position;
  camera.updateMatrixWorld();
  camera.getWorldDirection(fwd);
  if (L.positionX) {
    L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
    L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z;
    L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
  } else {
    L.setPosition(p.x, p.y, p.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
  }
  const R = radioPanner && nearestRadio(p.x, p.y, p.z);
  if (radioGain) radioGain.gain.setTargetAtTime(R ? RADIO_GAIN : 0, AC.currentTime, 0.05);   // every set broken: the loop falls silent
  if (R && R !== radioAt && radioPanner.positionX) {   // the loop moves to the nearer set, gliding there (no second loop)
    radioAt = R; const t = AC.currentTime, k = RADIO_SETS.glide / 3;
    radioPanner.positionX.setTargetAtTime(R.x, t, k); radioPanner.positionY.setTargetAtTime(R.y + 0.2, t, k); radioPanner.positionZ.setTargetAtTime(R.z, t, k);
  }
}
