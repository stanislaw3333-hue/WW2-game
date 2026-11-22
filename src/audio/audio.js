// Web Audio: sampled weapon/shout/siren clips (decoded from src/audio/clips.js) with procedural fallbacks,
// the procedural sound effects (noise and tone bursts), the ambient drone and the combat music over it (setMusic; audio/music.js).
import * as THREE from 'three';
import { clamp } from '../core/util.js';
import { LEVEL } from '../levels/index.js';
import { WEAPON_DEFS, FIRE, AMBIENT_DDAY_GAIN, FLAK, RADIO_RANGE, CHATTER_RADIUS, DEATH_GAIN, AMMO_PICKUP_SOUND, K98_RELOAD_SPLIT_T, K98_RELOAD_COCK_T, ENEMY_HANDLING_GAIN, RELOAD, MUSIC, MELEE } from '../core/config.js';
import { CLIPS } from './clips.js';

let AC = null, master, echoIn, noiseBuf, radioPanner = null;
// background bus: wind, siren, the D-Day ambience, distant flak and explosions, aircraft. setBackgroundLevel turns it down (the quiet forest approach)
let bg = null, bgLevel = 1;
// decoded sample buffers; null until loaded (every sound falls back to its procedural version)
let lastAmmoPickup = -99;   // S.time of the last ammo pickup sound (SFX.ammoPickup)
const BUF = { kar98Shot: null, kar98Reload: null, kar98Rechamber: null, mp40Shot: null, mp40Reload: null, stg44Shot: null, stg44Auto: null, stg44Reload: null, siren: null, radio: null, grenade: null, meleePunch: null, roundIn: null, footsteps: { wood: [], dirt: [], concrete: [] }, planeFlyby: null, bomberFlyby: null, flakGun: null, distantExplosion: null, ambientDday: null, convos: [], deaths: [], pickupAmmo: [] };
const STEP_GAIN = { dirt: 0.375, wood: 0.6, concrete: 0.6 };   // footstep level per surface (the clips are levelled to the same peak)
const SIREN_GAIN = 0.375;   // background air siren level under the drone (raised 25% from 0.3)
const RADIO_GAIN = 1.1;   // German radio set level at its reference distance

// call from a user gesture: creates the context on first use and resumes it if the browser suspended it
export function startAudio() {
  initAudio();
  if (AC && AC.state === 'suspended') AC.resume();
}
function initAudio() {
  if (AC) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.85; master.connect(AC.destination);
    bg = AC.createGain(); bg.gain.value = bgLevel; bg.connect(master);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const delay = AC.createDelay(1); delay.delayTime.value = 0.21;
    const fb = AC.createGain(); fb.gain.value = 0.42;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    echoIn = AC.createGain(); echoIn.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(master);
    // wind
    const w = AC.createBufferSource(); w.buffer = noiseBuf; w.loop = true;
    const wl = AC.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 260;
    const wg = AC.createGain(); wg.gain.value = 0.16;
    const lfo = AC.createOscillator(); lfo.frequency.value = 0.13; const lg = AC.createGain(); lg.gain.value = 0.08;
    lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    w.connect(wl); wl.connect(wg); wg.connect(bg); w.start();
    startDrone();
    loadClips();
  } catch { AC = null; }
}
// decodes every sample clip once; each one is independent, so a failed clip only disables its own sound
// Enemy voice lines: ~1000 short mp3s packed in one file (tools/cut_shouts.mjs, index in CLIPS.voice). Only `keep` random lines
// sit decoded at a time: take() hands out one and decodes a fresh random line to replace it. `fixed` are always-ready buffers
// that share the pool (the older death clips).
class LinePool {
  constructor(lines, keep, fixed = []) { this.lines = lines; this.keep = keep; this.fixed = fixed; this.ready = []; this.busy = 0; this.bytes = null; }
  setBytes(b) { this.bytes = b; for (let i = 0; i < this.keep; i++) this.refill(); }
  refill() {
    if (!AC || !this.bytes || !this.lines.length || this.ready.length + this.busy >= this.keep) return;
    const [o, l] = this.lines[(Math.random() * this.lines.length) | 0];
    this.busy++;
    AC.decodeAudioData(this.bytes.slice(o, o + l)).then(b => this.ready.push(b)).catch(() => {}).finally(() => { this.busy--; });
  }
  take() {
    const nf = this.fixed.length, nl = this.bytes ? this.lines.length : 0;
    if (!nf && !this.ready.length) return null;
    if (nf && (!this.ready.length || Math.random() * (nf + nl) < nf)) return this.fixed[(Math.random() * nf) | 0];
    const b = this.ready.splice((Math.random() * this.ready.length) | 0, 1)[0];
    this.refill();
    return b;
  }
}
const SHOUTS = new LinePool(CLIPS.voice.shouts, 12);
const DEATH_VOICES = new LinePool(CLIPS.voice.deaths, 6, BUF.deaths);   // BUF.deaths (the death_xx wavs) fills in as it loads
function loadClips() {
  const load = url => fetch(url).then(r => r.arrayBuffer()).then(b => AC.decodeAudioData(b)).catch(() => null);
  load(CLIPS.kar98Shot).then(b => { BUF.kar98Shot = b; });
  load(CLIPS.kar98Reload).then(b => { BUF.kar98Reload = b; });
  load(CLIPS.mp40Shot).then(b => { BUF.mp40Shot = b; });
  load(CLIPS.mp40Reload).then(b => { BUF.mp40Reload = b; });
  for (const k of ['stg44Shot', 'stg44Auto', 'stg44Reload']) load(CLIPS[k]).then(b => { BUF[k] = b; });
  load(CLIPS.lugerShot).then(b => { BUF.lugerShot = b; });
  load(CLIPS.pistolReloadMag).then(b => { BUF.pistolReloadMag = b; });
  load(CLIPS.pistolReloadCock).then(b => { BUF.pistolReloadCock = b; });
  load(CLIPS.siren).then(b => { if (!b) return; BUF.siren = b; startSiren(); });
  load(CLIPS.radio).then(b => { if (!b || !LEVEL.RADIO) return; BUF.radio = b; startRadio(); });
  load(CLIPS.grenade).then(b => { BUF.grenade = b; });
  load(CLIPS.meleePunch).then(b => { BUF.meleePunch = b; });
  for (const [k, list] of Object.entries(CLIPS.footsteps)) list.forEach(u => load(u).then(b => { if (b) BUF.footsteps[k].push(b); }));
  load(CLIPS.kar98Rechamber).then(b => { BUF.kar98Rechamber = b; });
  load(CLIPS.planeFlyby).then(b => { BUF.planeFlyby = b; });
  load(CLIPS.bomberFlyby).then(b => { BUF.bomberFlyby = b; });
  load(CLIPS.flakGun).then(b => { BUF.flakGun = b; });
  load(CLIPS.distantExplosion).then(b => { BUF.distantExplosion = b; });
  load(CLIPS.ambientDday).then(b => { if (!b) return; BUF.ambientDday = b; startAmbientDday(); });
  // (they load in any order; the first clip is also kept as BUF.roundIn, the Kar98's single-round click)
  CLIPS.pickupAmmo.forEach((u, i) => load(u).then(b => { if (b) { BUF.pickupAmmo.push(b); if (i === 0) BUF.roundIn = b; } }));
  fetch(CLIPS.voice.url).then(r => r.arrayBuffer()).then(b => { SHOUTS.setBytes(b); DEATH_VOICES.setBytes(b); }).catch(() => {});
  CLIPS.convos.forEach(u => load(u).then(b => { if (b) BUF.convos.push(b); }));
  CLIPS.deaths.forEach(u => load(u).then(b => { if (b) BUF.deaths.push(b); }));
}
// looping air siren sits under the drone as background; it is heard only outdoors (see setSirenOutdoors)
let sirenGain = null, sirenOutdoors = true;
function startSiren() {
  const s = AC.createBufferSource(); s.buffer = BUF.siren; s.loop = true;
  sirenGain = AC.createGain(); sirenGain.gain.value = sirenOutdoors ? SIREN_GAIN : 0;
  s.connect(sirenGain); sirenGain.connect(bg); s.start();
}
// background level 0..1 (world/update.js, from the level's `approach`): eased, so walking along changes it smoothly
export function setBackgroundLevel(k) {
  if (Math.abs(k - bgLevel) < 0.005) return;
  bgLevel = k;
  if (bg && AC) bg.gain.setTargetAtTime(k, AC.currentTime, 0.4);
}
// fades the siren out when the player goes indoors and back in outdoors; only acts on a change
export function setSirenOutdoors(outdoors) {
  if (outdoors === sirenOutdoors) return;
  sirenOutdoors = outdoors;
  if (sirenGain && AC) sirenGain.gain.setTargetAtTime(outdoors ? SIREN_GAIN : 0, AC.currentTime, 0.3);
}
// the D-Day flak and machine-gun ambience loops for the whole game, quietly (AMBIENT_DDAY_GAIN)
function startAmbientDday() {
  const s = AC.createBufferSource(); s.buffer = BUF.ambientDday; s.loop = true;
  const g = AC.createGain(); g.gain.value = AMBIENT_DDAY_GAIN;
  s.connect(g); g.connect(bg); s.start();
}
// a flak gun firing far away at (x, y, z): the clip through a low-pass filter, from a point (linear falloff 60..400 m), rate < 1 for the heavier variant
export function playFlakSound(rate, x, y, z) {
  if (!AC || !BUF.flakGun) return;
  const s = AC.createBufferSource(); s.buffer = BUF.flakGun; s.playbackRate.value = rate;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = FLAK.muffleHz;
  const p = AC.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.refDistance = 60; p.maxDistance = 400; p.rolloffFactor = 0.8;
  p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
  const g = AC.createGain(); g.gain.value = FLAK.soundGain;
  s.connect(f); f.connect(p); p.connect(g); g.connect(bg); s.start();
}
// the distant explosion that goes with each sky flash
export function playDistantExplosion(gain) {
  if (!AC || !BUF.distantExplosion) return false;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = BUF.distantExplosion; g.gain.value = gain;
  s.connect(g); g.connect(bg); s.start();
  return true;
}
// the German radio set loops at its position in the enemy yard; it is heard from wherever the listener stands
function startRadio() {
  const s = AC.createBufferSource(); s.buffer = BUF.radio; s.loop = true;
  radioPanner = AC.createPanner();
  // linear falloff: full level at 2 m, silent at RADIO_RANGE (the inverse model never reaches zero, so the radio was still audible at spawn)
  radioPanner.panningModel = 'HRTF'; radioPanner.distanceModel = 'linear';
  radioPanner.refDistance = 2; radioPanner.maxDistance = RADIO_RANGE; radioPanner.rolloffFactor = 1;
  const R = LEVEL.RADIO; radioPanner.positionX.value = R.x; radioPanner.positionY.value = R.y + 0.2; radioPanner.positionZ.value = R.z;
  const g = AC.createGain(); g.gain.value = RADIO_GAIN;
  s.connect(radioPanner); radioPanner.connect(g); g.connect(master); s.start();
}
// propeller flyover: plays the named clip (BUF key: planeFlyby or bomberFlyby) from a point that the caller moves with
// the aircraft each frame. cfg is that aircraft's config (refDist, maxDist, soundGain). The falloff is linear, so the
// sound is loudest when the plane is overhead. Returns { move(x, y, z), done() }, or null if not loaded. The clip plays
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
  s.connect(p); p.connect(g); g.connect(bg);
  const move = (px, py, pz) => { p.positionX.value = px; p.positionY.value = py; p.positionZ.value = pz; };
  move(x, y, z);
  s.start();
  return { move, done: () => ended };
}
// keeps the audio listener on the camera each frame so the radio pans and fades with the player's view
const fwd = new THREE.Vector3();
export function setListener(camera) {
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
}
// plays a decoded clip; returns false when the clip is not loaded so the caller can fall back
function playBuf(buf, gain, rate = 1, bag = null) {
  if (!AC || !buf) return false;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = buf; s.playbackRate.value = rate; g.gain.value = gain;
  s.connect(g); g.connect(master); s.start();
  track(bag, s, g);
  return true;
}
// A soldier's gun sounds (shots, bursts, bolt, reload) are kept in his `bag` (enemy.snd) while they play, so stopBag can cut
// them off when he is killed (combat.js hitEnemy): a burst or reload scheduled ahead would otherwise play on after his death.
function track(bag, s, g) {
  if (!bag) return;
  bag.push({ s, g });
  s.onended = () => { const i = bag.findIndex(x => x.s === s); if (i >= 0) bag.splice(i, 1); };
}
export function stopBag(bag) {
  if (!AC || !bag) return;
  for (const { s, g } of bag) { try { g.gain.setTargetAtTime(0, AC.currentTime, 0.01); s.stop(AC.currentTime + 0.05); } catch { /* already finished */ } }
  bag.length = 0;
}
// plays `len` seconds of a buffer from `from`, starting `delay` seconds from now
// parts of a reload clip scheduled through the reload: each [s from now, from s in the clip, length] (RELOAD[id].sounds)
function reloadParts(buf, parts, gain, bag = null) { for (const [at, from, len] of parts) playSlice(buf, gain, from, len, at, bag); }
function playSlice(buf, gain, from, len, delay = 0, bag = null) {
  if (!AC || !buf) return false;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = buf; g.gain.value = gain;
  s.connect(g); g.connect(master); s.start(AC.currentTime + delay, from, len);
  track(bag, s, g);
  return true;
}
// one spoken line from a German soldier `dist` metres away: quiet when far, louder as he comes closer.
// Returns the source node (so combat can cut it off) and the line's length in seconds, or null if no audio.
export function playConvoLine(dist) {
  if (!AC || !BUF.convos.length || dist > CHATTER_RADIUS) return null;
  const buf = BUF.convos[(Math.random() * BUF.convos.length) | 0];
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = buf; g.gain.value = clamp(0.8 / (1 + dist * 0.35), 0, 0.8);
  s.connect(g); g.connect(master); s.start();
  return { node: s, length: buf.duration };
}
// cuts a voice line off (SFX.shout's result) with a 40 ms fade so it does not click
export function stopVoice(v) {
  if (!AC || !v) return;
  try { v.gain.gain.setTargetAtTime(0, AC.currentTime, 0.01); v.node.stop(AC.currentTime + 0.04); } catch { /* already finished */ }
}
export function stopNodes(nodes) { if (!AC) return; nodes.forEach(s => { try { s.stop(); } catch { /* already finished */ } }); }
// continuous automatic fire: the gun's firing sample (AUTO_SOUND) is chained back to back while the trigger is held, and cuts off
// as soon as firing stops. A gun with a `first` clip opens with that single shot (heard in full, so a single tap sounds like one
// round) and its loop starts one round later. No echo after the last round: the fire stops dead.
// Returns false when the sample is not loaded (caller falls back to per-shot sound).
const AUTO_SOUND = { mp40: { loop: 'mp40Shot' }, stg44: { loop: 'stg44Auto', first: 'stg44Shot' } };
const autoOf = id => AUTO_SOUND[id] || AUTO_SOUND.mp40;
const roundGap = id => (WEAPON_DEFS.find(w => w.id === id) || {}).cooldown || FIRE.autoCooldown;   // s between the player's rounds
let fireBus = null, fireOn = false, fireNext = 0, fireNodes = [], fireId = null;
export function autoFireReady(id = 'mp40') { return !!(AC && BUF[autoOf(id).loop]); }
export function setAutoFire(on, id = 'mp40') {
  if (on && fireOn && id !== fireId) setAutoFire(false, fireId);   // another gun: end this one's loop first
  if (!autoFireReady(on ? id : fireId || id)) return;
  const now = AC.currentTime, A = autoOf(on ? id : fireId);
  if (!fireBus) { fireBus = AC.createGain(); fireBus.gain.value = 0; fireBus.connect(master); }
  if (on && !fireOn) {
    fireOn = true; fireId = id; fireNext = now; fireBus.gain.cancelScheduledValues(now); fireBus.gain.setValueAtTime(1, now);
    if (A.first && playBuf(BUF[A.first], 1)) fireNext = now + roundGap(id);   // the first round is the single shot; the loop takes over from the second
  }
  if (!on && fireOn) {
    fireOn = false;
    fireBus.gain.cancelScheduledValues(now); fireBus.gain.setTargetAtTime(0, now, 0.02);
    stopNodes(fireNodes); fireNodes = [];
    return;
  }
  if (!on) return;
  fireNodes = fireNodes.filter(n => n.end > now);
  if (fireNext < now) fireNext = now + 0.01;   // never schedule a burst in the past: that would leave a gap
  const fb = trimmedFire(BUF[A.loop]);
  while (fireNext < now + 0.25) {   // keep about a quarter second of bursts queued ahead
    const s = AC.createBufferSource(); s.buffer = fb;   // same rate for every burst, so the bursts join with no pitch step
    s.connect(fireBus); s.start(fireNext);
    s.end = fireNext + fb.duration;
    fireNodes.push(s);
    fireNext = s.end;
  }
}
// a firing sample with the decoder's silent padding cut from both ends (the mp3 adds a few ms of silence at each
// end, which showed as a break between chained bursts). Built once per decoded sample.
const trims = new Map();
function trimmedFire(b) {
  if (trims.has(b)) return trims.get(b);
  const n = b.length, chans = [];
  for (let c = 0; c < b.numberOfChannels; c++) chans.push(b.getChannelData(c));
  const loud = i => chans.some(d => Math.abs(d[i]) > 0.002);
  const attack = i => chans.some(d => Math.abs(d[i]) > 0.2);
  // start 2 ms before the first real shot: the sample opens with ~40 ms of near-silence, which was the pause
  let a = 0, z = n - 1;
  while (a < n - 1 && !attack(a)) a++;
  a = Math.max(0, a - 88);
  while (z > a && !loud(z)) z--;
  const out = AC.createBuffer(chans.length, z - a + 1, b.sampleRate);
  chans.forEach((d, c) => out.copyToChannel(d.subarray(a, z + 1), c));
  trims.set(b, out);
  return out;
}
// enemy burst from an automatic weapon (id 'mp40' or 'stg44') heard from `dist` metres: the trimmed firing sample chained 1-3 times
// (about 1 s each), quieter with distance. Returns the burst's length in seconds (0 when the sample
// is not loaded, so the caller can fall back).
const distGain = dist => clamp(1.1 / (1 + dist * 0.09), 0.12, 0.8);   // level of an enemy weapon sound `dist` metres away
export function enemyBurst(dist, id = 'mp40', bag = null) {
  const A = autoOf(id);
  if (!AC || !BUF[A.loop]) return 0;
  const fb = trimmedFire(BUF[A.loop]), k = 1 + ((Math.random() * 3) | 0), t0 = AC.currentTime + 0.01;
  const g = AC.createGain(); g.gain.value = distGain(dist); g.connect(master);
  for (let i = 0; i < k; i++) { const s = AC.createBufferSource(); s.buffer = fb; s.connect(g); s.start(t0 + i * fb.duration); track(bag, s, g); }
  return k * fb.duration;
}
// sinister ambient drone: detuned low voices with a dissonant minor second, a slowly swelling filter,
// a distant drifting wail, a dark echo, and occasional low stings
function startDrone() {
  const t0 = AC.currentTime;
  const bus = AC.createGain(); bus.gain.setValueAtTime(0.0001, t0); bus.gain.exponentialRampToValueAtTime(MUSIC.droneGain, t0 + 8);
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 4;
  bus.connect(lp); lp.connect(master);   // the drone stays at full volume everywhere (not on the background bus)
  droneLp = lp;   // opens up as the fight grows (setMusic)
  const swell = AC.createOscillator(); swell.frequency.value = 0.05; const swellG = AC.createGain(); swellG.gain.value = 180;
  swell.connect(swellG); swellG.connect(lp.frequency); swell.start(t0);
  // D1 + A1 + D2 with a detuned pair, plus Eb1 for the sinister minor second
  [[36.71, 'sawtooth', 0.5], [36.71 * 1.004, 'sawtooth', 0.4], [55.0, 'sawtooth', 0.28], [73.42, 'triangle', 0.22], [38.89, 'sine', 0.18]]
    .forEach(([f, type, g]) => {
      const o = AC.createOscillator(); o.type = type; o.frequency.value = f;
      const vg = AC.createGain(); vg.gain.value = g;
      const br = AC.createOscillator(); br.frequency.value = 0.03 + Math.random() * 0.05;   // slow breathing of each voice
      const bg = AC.createGain(); bg.gain.value = g * 0.4; br.connect(bg); bg.connect(vg.gain);
      o.connect(vg); vg.connect(bus); o.start(t0); br.start(t0);
    });
  // distant wail that drifts up and down
  const wail = AC.createOscillator(); wail.frequency.value = 466; const wailG = AC.createGain(); wailG.gain.value = 0.035;
  const wailLfo = AC.createOscillator(); wailLfo.frequency.value = 0.07; const wailLfoG = AC.createGain(); wailLfoG.gain.value = 9;
  wailLfo.connect(wailLfoG); wailLfoG.connect(wail.frequency); wail.connect(wailG); wailG.connect(bus); wail.start(t0); wailLfo.start(t0);
  // dark echo on the drone
  const dl = AC.createDelay(2); dl.delayTime.value = 0.62; const dfb = AC.createGain(); dfb.gain.value = 0.5;
  const dlp = AC.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 700;
  lp.connect(dl); dl.connect(dlp); dlp.connect(dfb); dfb.connect(dl); dlp.connect(master);
  // occasional low sting
  setInterval(() => {
    if (!AC || AC.state !== 'running' || Math.random() > 0.6) return;
    const notes = [36.71, 38.89, 29.14];
    const f = notes[(Math.random() * notes.length) | 0];
    sfxTone(f, f * 0.97, 4.5, 0.12, 'sine');
  }, 14000);
}

// ---- combat music: a harsh distorted guitar chord (sawtooth pairs through a hard waveshaper, scooped mids, tremolo picking, a
// little echo) over the drone. Silent until setMusic brings it in; MUSIC in core/config.js
let droneLp = null, mus = null;
function startMusic() {
  const t0 = AC.currentTime, mk = (type, f) => { const b = AC.createBiquadFilter(); b.type = type; b.frequency.value = f; return b; };
  const pre = AC.createGain(), shaper = AC.createWaveShaper(), trem = AC.createGain(), out = AC.createGain();
  const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * MUSIC.drive) * 0.8; }
  shaper.curve = curve; shaper.oversample = '2x';
  const hp = mk('highpass', 85), mid = mk('peaking', 800), lp = mk('lowpass', 3600);
  mid.gain.value = -7; mid.Q.value = 0.7;
  out.gain.value = 0; trem.gain.value = 1 - MUSIC.tremDepth * 0.5;
  pre.connect(shaper); shaper.connect(hp); hp.connect(mid); mid.connect(lp); lp.connect(trem); trem.connect(out); out.connect(master);
  // tremolo picking: a square wave, softened so each stroke does not click, swings the level
  const lfo = AC.createOscillator(); lfo.type = 'square'; lfo.frequency.value = MUSIC.tremHz;
  const soft = mk('lowpass', 70), depth = AC.createGain(); depth.gain.value = 0;
  lfo.connect(soft); soft.connect(depth); depth.connect(trem.gain); lfo.start(t0);
  // a dark echo for space
  const dl = AC.createDelay(1); dl.delayTime.value = 0.37; const fb = AC.createGain(); fb.gain.value = 0.3; const dlp = mk('lowpass', 1800);
  out.connect(dl); dl.connect(dlp); dlp.connect(fb); fb.connect(dl); dlp.connect(master);
  const oscs = [];
  const voices = MUSIC.notes.map(([f, from]) => {
    const g = AC.createGain(); g.gain.value = 0; g.connect(pre);
    for (const c of [-7, 6]) { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = c; o.connect(g); o.start(t0); oscs.push({ o, c }); }
    return { g, from };
  });
  mus = { out, depth, voices, oscs, k: -1, n: -1, bar: 0, nextBar: 0, shift: 0 };
}
// k = combat intensity 0..1 (already eased by the caller), n = soldiers fighting: sets the music's level, harshness and how many notes play
export function setMusic(k, n) {
  if (!AC) return;
  if (!mus) startMusic();
  const t = AC.currentTime;
  if (Math.abs(k - mus.k) > 0.005) {
    mus.k = k;
    mus.out.gain.setTargetAtTime(MUSIC.gain * k, t, 0.15);
    mus.depth.gain.setTargetAtTime(MUSIC.tremDepth * 0.5 * Math.min(1, k * 1.5), t, 0.3);
    if (droneLp) droneLp.frequency.setTargetAtTime(520 + MUSIC.droneOpen * k, t, 0.5);
  }
  if (n !== mus.n) {   // notes come in over a second or so, and leave slowly
    mus.n = n;
    for (const v of mus.voices) v.g.gain.setTargetAtTime(n >= v.from ? 0.22 : 0, t, n >= v.from ? 0.8 : 3);
  }
  // the chord moves through the progression in the bigger fights, and comes home to D when it calms
  const want = n >= MUSIC.moveFrom && k > 0.3;
  if (t >= mus.nextBar) {
    mus.nextBar = t + MUSIC.barT;
    mus.bar = want ? (mus.bar + 1) % MUSIC.progression.length : 0;
    const shift = MUSIC.progression[mus.bar] * 100;
    if (shift !== mus.shift) { mus.shift = shift; for (const { o, c } of mus.oscs) o.detune.setTargetAtTime(c + shift, t, 0.03); }
  }
}
function sfxNoise(o) {
  if (!AC) return;
  const t = AC.currentTime + (o.delay || 0);
  const s = AC.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = o.rate || 1;
  const f = AC.createBiquadFilter(); f.type = o.type || 'lowpass'; f.Q.value = o.q || 0.7;
  f.frequency.setValueAtTime(o.f0, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  s.connect(f); f.connect(g); g.connect(master); if (o.echo) { const e = AC.createGain(); e.gain.value = o.echo; g.connect(e); e.connect(echoIn); }
  s.start(t, Math.random()); s.stop(t + o.dur + 0.05);
}
function sfxTone(f0, f1, dur, gain, type = 'sine', delay = 0) {
  if (!AC) return;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}

export const SFX = {
  shot() {
    if (playBuf(BUF.kar98Shot, 0.9, 0.98 + Math.random() * 0.04)) return;
    sfxNoise({ f0: 5200, f1: 300, dur: 0.5, gain: 1.0, echo: 0.6 }); sfxNoise({ type: 'highpass', f0: 2500, dur: 0.07, gain: 0.5 }); sfxTone(170, 38, 0.24, 0.9);
  },
  autoFire: (on, id) => setAutoFire(on, id),
  eburst: (dist, id, bag) => enemyBurst(dist, id, bag),
  autoFireReady: id => autoFireReady(id),
  // Luger shot; the Kar98 shot's procedural fallback, lighter, if the clip is not loaded
  pistol() {
    if (playBuf(BUF.lugerShot, 0.9, 0.98 + Math.random() * 0.04)) return;
    sfxNoise({ f0: 4200, f1: 400, dur: 0.3, gain: 0.8, echo: 0.4 }); sfxTone(220, 60, 0.15, 0.6);
  },
  // Luger reload, played by the reload animation (player/update.js, RELOAD.luger): the magazine out and in, then the toggle cocked
  pistolMag() { playBuf(BUF.pistolReloadMag, 0.9); },
  pistolCock() { playBuf(BUF.pistolReloadCock, 0.9); },
  // reload sample for a weapon id ('k98', 'mp40' or 'stg44'; the Luger's are timed by its animation); the animation keeps its own timing for the ammo refill.
  // cockT: Kar98 only, s into the reload when the bolt goes forward (later when the rounds go in one at a time: K98_SINGLE)
  reload(id, cockT = K98_RELOAD_COCK_T) {
    if (id === 'luger') return;
    if (id === 'stg44') { const b = BUF.stg44Reload; if (b) playSlice(b, 0.9, 0, b.duration, RELOAD.stg44.soundT); return; }   // starts RELOAD.stg44.soundT in
    if (id === 'mp40') { reloadParts(BUF.mp40Reload, RELOAD.mp40.sounds, 0.9); return; }
    if (id === 'k98' && BUF.kar98Reload) {
      // first section as the bolt is pulled back; second section when it cocks back. The split is the quiet gap in the clip (K98_RELOAD_SPLIT_T).
      const b = BUF.kar98Reload, split = Math.min(K98_RELOAD_SPLIT_T, b.duration);
      playSlice(b, 0.9, 0, split);
      playSlice(b, 0.9, split, b.duration - split, cockT);
      return;
    }
    playBuf(id === 'k98' ? BUF.kar98Reload : BUF.mp40Reload, 0.9);
  },
  // German soldier killed: one of the death clips, picked at random (combat.js rolls DEATH_CRY_CHANCE)
  death() {
    playBuf(DEATH_VOICES.take(), DEATH_GAIN);
  },
  // Kar98 clip going into the receiver: the first section of the reload sample again
  clipIn() {
    if (!BUF.kar98Reload) return;
    playSlice(BUF.kar98Reload, 0.9, 0, Math.min(K98_RELOAD_SPLIT_T, BUF.kar98Reload.duration));
  },
  // one Kar98 round pressed into the magazine (single-round reload): the first click of the ammo pickup clip (0.035-0.125 s, a cartridge knock)
  roundIn() {
    if (!playSlice(BUF.roundIn, AMMO_PICKUP_SOUND.gain, 0.035, 0.09)) SFX.click(0, 2100);
  },
  // Kar98 bolt cycle after each shot: the rechamber sample covers the whole action; without it, the old four clicks play
  bolt() {
    if (playBuf(BUF.kar98Rechamber, 0.9)) return;
    SFX.click(0, 2400); SFX.click(0.18, 1700); SFX.click(0.5, 2000); SFX.click(0.68, 2900);
  },
  // German callout from a random sample clip, quieter with distance; returns the playing voice (for stopVoice) or null if no clip is ready
  shout(dist) {
    const buf = SHOUTS.take();
    if (!AC || !buf) return null;
    const s = AC.createBufferSource(), g = AC.createGain();
    s.buffer = buf; g.gain.value = clamp(0.9 / (1 + dist * 0.12), 0.12, 0.9);
    s.connect(g); g.connect(master); s.start();
    return { node: s, gain: g };
  },
  click(d = 0, f = 2600) { sfxNoise({ type: 'bandpass', f0: f, q: 3, dur: 0.05, gain: 0.45, delay: d }); sfxTone(f * 0.4, f * 0.2, 0.03, 0.12, 'square', d); },
  // one footstep on surface 'dirt' | 'wood' | 'concrete' (the level's footsteps areas, world/update.js): a random one of that surface's
  // clips, sped up 25% when sprinting; the procedural step is the fallback
  step(alt, sprint = false, surface = 'concrete') {
    const set = BUF.footsteps[surface] && BUF.footsteps[surface].length ? BUF.footsteps[surface] : BUF.footsteps.concrete;
    if (set.length && playBuf(set[(Math.random() * set.length) | 0], STEP_GAIN[surface] || 0.6, (sprint ? 1.25 : 1) * (0.94 + Math.random() * 0.12))) return;
    sfxNoise({ f0: alt ? 420 : 340, f1: 120, dur: 0.11, gain: 0.26 }); sfxNoise({ type: 'bandpass', f0: 1800, q: 1, dur: 0.035, gain: 0.05 });
  },
  wood() { sfxNoise({ type: 'bandpass', f0: 520, q: 2.5, dur: 0.14, gain: 0.7, echo: 0.2 }); sfxTone(240, 110, 0.1, 0.3, 'triangle'); },
  stone() { sfxNoise({ type: 'bandpass', f0: 2400, q: 2, dur: 0.09, gain: 0.35, echo: 0.2 }); if (Math.random() < 0.4) sfxTone(2600 + Math.random() * 900, 900, 0.3, 0.07, 'sine', 0.02); },
  // ammo taken from a body (player/pickup.js): one of the four parts of the pickup clip at random, faint, at most once every AMMO_PICKUP_SOUND.gap s
  ammoPickup(now) {
    if (now - lastAmmoPickup < AMMO_PICKUP_SOUND.gap || !BUF.pickupAmmo.length) return;
    lastAmmoPickup = now;
    playBuf(BUF.pickupAmmo[(Math.random() * BUF.pickupAmmo.length) | 0], AMMO_PICKUP_SOUND.gain, 0.97 + Math.random() * 0.06);
  },
  pickup() { sfxTone(520, 520, 0.08, 0.2, 'square'); sfxTone(780, 780, 0.12, 0.2, 'square', 0.09); SFX.click(0.02, 1800); },
  rumble() { sfxNoise({ f0: 110, f1: 40, dur: 2.2, gain: 0.5, attack: 0.25 }); },
  // objective complete: a slow, low, dark sting instead of a bright fanfare
  done() {
    [[55, 0.5], [41.2, 0.4], [36.7, 0.35]].forEach(([f, g], i) => { sfxTone(f, f * 0.96, 3.2, g * 0.35, 'triangle', i * 0.22); sfxTone(f * 0.5, f * 0.48, 3.8, g * 0.6, 'sine', i * 0.22); });
    sfxNoise({ f0: 140, f1: 40, dur: 3.0, gain: 0.35, attack: 0.3 });
  },
  smg(id = 'mp40') {
    if (playBuf(id === 'stg44' ? BUF.stg44Shot : BUF.mp40Shot, 0.9, 0.98 + Math.random() * 0.04)) return;
    sfxNoise({ f0: 4200, f1: 480, dur: 0.17, gain: 0.72, echo: 0.3 }); sfxNoise({ type: 'highpass', f0: 3000, dur: 0.04, gain: 0.3 }); sfxTone(210, 70, 0.09, 0.5);
  },
  // enemy gunshot: the same samples the player's weapons use (Kar98 or MP40), quieter with distance; procedural fallback if not loaded
  // enemy bolt cycle, reload and clip sounds: the player's samples, quieter with distance
  // (the handling sounds are ENEMY_HANDLING_GAIN of the distance level: half as loud as the shots)
  ebolt(dist, bag) { playBuf(BUF.kar98Rechamber, distGain(dist) * ENEMY_HANDLING_GAIN, 1, bag); },
  eclipIn(dist, bag) { if (BUF.kar98Reload) playSlice(BUF.kar98Reload, distGain(dist) * ENEMY_HANDLING_GAIN, 0, Math.min(K98_RELOAD_SPLIT_T, BUF.kar98Reload.duration), 0, bag); },
  ereload(id, dist, bag) {
    const g = distGain(dist) * ENEMY_HANDLING_GAIN;
    if (id === 'luger') {   // the magazine clip, started RELOAD.luger.magT in as the player's is; the cocking clip comes from epistolCock
      const b = BUF.pistolReloadMag; if (b) playSlice(b, g, 0, b.duration, RELOAD.luger.magT, bag);
      return;
    }
    if (id === 'k98' && BUF.kar98Reload) {
      const b = BUF.kar98Reload, split = Math.min(K98_RELOAD_SPLIT_T, b.duration);
      playSlice(b, g, 0, split, 0, bag); playSlice(b, g, split, b.duration - split, K98_RELOAD_COCK_T, bag);
      return;
    }
    if (id === 'stg44') { const b = BUF.stg44Reload; if (b) playSlice(b, g, 0, b.duration, RELOAD.stg44.soundT, bag); return; }
    if (id === 'mp40') { reloadParts(BUF.mp40Reload, RELOAD.mp40.sounds, g, bag); return; }
    playBuf(id === 'k98' ? BUF.kar98Reload : BUF.mp40Reload, g, 1, bag);
  },
  epistolCock(dist, bag) { playBuf(BUF.pistolReloadCock, distGain(dist) * ENEMY_HANDLING_GAIN, 1, bag); },
  eshot(dist, weapon = 'k98', bag = null) {
    const g = distGain(dist);
    if (playBuf(weapon === 'mp40' ? BUF.mp40Shot : weapon === 'stg44' ? BUF.stg44Shot : weapon === 'luger' ? BUF.lugerShot : BUF.kar98Shot, g, 0.98 + Math.random() * 0.04, bag)) return;
    sfxNoise({ f0: 3600, f1: 260, dur: 0.4, gain: g, echo: 0.5 }); sfxTone(150, 40, 0.2, g * 0.7);
  },
  hit() { sfxNoise({ type: 'bandpass', f0: 700, q: 1.5, dur: 0.09, gain: 0.5 }); },
  hurt() { sfxNoise({ f0: 300, f1: 80, dur: 0.18, gain: 0.8 }); sfxTone(110, 50, 0.2, 0.5, 'triangle'); },
  whiz() { sfxTone(2400, 900, 0.12, 0.07, 'sawtooth'); },
  // melee (player/melee.js, enemies/melee.js): the swish of a swung gun (k < 1 further off), and the blow landing (the punch clip,
  // MELEE.hitGain; a dull synthesized knock until the clip has loaded)
  swing(k = 1) { sfxNoise({ type: 'bandpass', f0: 500, f1: 1500, q: 1.4, dur: 0.2, gain: 0.3 * k, attack: 0.06 }); },
  meleeHit() { if (playBuf(BUF.meleePunch, MELEE.hitGain, 0.96 + Math.random() * 0.08)) return; sfxNoise({ type: 'bandpass', f0: 380, f1: 140, q: 1.2, dur: 0.14, gain: 0.9 }); sfxTone(150, 60, 0.12, 0.55, 'triangle'); },
  ping() { sfxTone(3300, 2600, 0.22, 0.22, 'sine'); sfxTone(5100, 4300, 0.12, 0.08, 'sine'); sfxNoise({ type: 'bandpass', f0: 3800, q: 4, dur: 0.05, gain: 0.3 }); },   // a round glancing off a steel helmet
  thud(dist) { sfxNoise({ f0: 220, f1: 60, dur: 0.22, gain: clamp(0.7 / (1 + dist * 0.08), 0.08, 0.5) }); },
  // a dropped gun hitting the ground: wood and steel knock, a short metallic rattle
  clatter(dist, k = 1) {
    const g = clamp(0.45 / (1 + dist * 0.1), 0.04, 0.35) * k;
    sfxNoise({ f0: 900, f1: 250, dur: 0.1, gain: g }); sfxNoise({ type: 'bandpass', f0: 2600, f1: 1700, q: 3, dur: 0.14, gain: g * 0.5, delay: 0.02 });
  },
  // arm swinging through: a short rising air whoosh
  grenadeThrow(level = 1) { sfxNoise({ type: 'bandpass', f0: 400, f1: 1600, q: 1.2, dur: 0.28, gain: 0.35 * level, attack: 0.05 }); },   // level < 1: an enemy's throw heard from a distance
  // detonation: the recorded blast when loaded, else a low noise crack with a falling body
  explode(dist) {
    const g = clamp(1.2 / (1 + dist * 0.1), 0.15, 1);
    if (playBuf(BUF.grenade, g, 0.97 + Math.random() * 0.06)) return;
    sfxNoise({ f0: 1200, f1: 50, dur: 1.1, gain: g, echo: 0.3 }); sfxNoise({ type: 'highpass', f0: 1800, dur: 0.12, gain: 0.5 });
    sfxTone(120, 30, 0.9, g * 0.8);
  },
};
