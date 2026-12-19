// Web Audio core (audio/audio.js starts it): the context, the master / world / background buses, the echo send, the decoded clip
// buffers (BUF) and the helpers every sound plays through: playBuf / playSlice, a soldier's sound bag, distance fall-off, loops, noise and tones.
import { clamp } from '../core/util.js';
import { CHATTER_RADIUS, SOUND_FALL, INDOOR_MUFFLE, VOICE_THROUGH } from '../core/config.js';
import { CLIPS } from './clips.js';

export let AC = null, master = null, echoIn = null, noiseBuf = null;
// background bus: wind, siren, the D-Day ambience, distant flak and explosions, aircraft. setBackgroundLevel turns it down (the quiet forest approach)
export let bg = null;
let bgLevel = 1;
// each background sound's own bus under bg (SOUND_FOCUS.sounds: wind, siren, battle, flak, blasts, aircraft): its level where the
// player stands (setBackgroundMix, from the level's sound focus areas: world/update.js). bgOut(k): where sound k connects
const bgBus = {}, bgMix = {};
export function bgOut(k) {
  if (!bgBus[k]) { const g = AC.createGain(); g.gain.value = bgMix[k] ?? 1; g.connect(bg); bgBus[k] = g; }
  return bgBus[k];
}
export function setBackgroundMix(m) {
  for (const k in m) {
    if (Math.abs(m[k] - (bgMix[k] ?? 1)) < 0.005) continue;
    bgMix[k] = m[k];
    if (bgBus[k] && AC) bgBus[k].gain.setTargetAtTime(m[k], AC.currentTime, 0.4);
  }
}
// world bus: every sound of the mission's place (the background bus, the drone, the radio set). Silent on the title screens and the briefing
// (setWorldSound, from game.js), so the mission's ambience starts with the mission proper
export let world = null, worldOn = false;
// decoded sample buffers; null until loaded (every sound falls back to its procedural version)
export const BUF = { kar98Shot: null, kar98Reload: null, kar98Rechamber: null, mp40Shot: null, mp40Reload: null, stg44Shot: null, stg44Auto: null, stg44Reload: null, siren: null, radio: null, grenade: null, meleePunch: null, roundIn: null, footsteps: { wood: [], dirt: [], concrete: [] }, planeFlyby: null, bomberFlyby: null, flakGun: null, distantExplosion: null, ambientDday: null, convos: [], deaths: [], pickupAmmo: [], grenadeDrop: [], healPickup: null, canteenPickup: null, papersPickup: null, doorOpen: null, doorClose: null, doorLocked: null, sparks: null, ticking: null, bigExplosion: null, logic: {} };
export const SFX_POOL = { typewriter: [], flyby: [], ricochet: [] };   // decoded one-sound clips (CLIPS.sfx)

// creates the context and its buses (audio.js initAudio); false when the browser has no Web Audio
export function initContext() {
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.85; master.connect(AC.destination);
    world = AC.createGain(); world.gain.value = worldOn ? 1 : 0; world.connect(master);
    bg = AC.createGain(); bg.gain.value = bgLevel; bg.connect(muffle(world));
    outdoor = muffle(master);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const delay = AC.createDelay(1); delay.delayTime.value = 0.21;
    const fb = AC.createGain(); fb.gain.value = 0.42;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    echoIn = AC.createGain(); echoIn.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(master);
    return true;
  } catch { AC = null; return false; }
}
export function dropContext() { AC = null; muffles.length = 0; }

// Muffled from indoors (INDOOR_MUFFLE): sounds from outside the building the player is in pass through a low-pass filter and a gain
// that close while he is inside one. muffle(dest) makes such a filter into dest and returns its input; outdoor: the one every sound
// from a spot outside his building goes through (heardFrom). setIndoors (world/update.js, every frame): the building box he is in
// (null outdoors), test(x, z): the building box a spot is in (null outdoors), and open (0..1): how far an open doorway beside him
// lets the outside in unmuffled (INDOOR_MUFFLE.door)
export let outdoor = null;
const muffles = [];
let amt = 0, playerBox = null, boxAt = () => null, cur = null;   // amt: how muffled now (0 none .. 1 full)
const hzAt = a => 20000 * Math.pow(INDOOR_MUFFLE.hz / 20000, a), gainAt = a => 1 - (1 - INDOOR_MUFFLE.gain) * a;
// a spot is muffled when the player is in a building and the spot is not in that same building
export const muffledAt = at => !!(at && playerBox && boxAt(at.x, at.z) !== playerBox);
// where a one-shot plays into: the muffled outdoor bus inside heardFrom for a spot outside his building, else the master
export const out = () => cur || master;
// runs fn (which plays sounds) as heard from spot at ({x, z}: a soldier, a blast, a door): every sound it starts goes through the
// muffle when at is outside the player's building. thru ({hz, gain}, VOICE_THROUGH): heard through a wall or a floor as well, through
// a low-pass filter of its own. Returns fn's result
export function heardFrom(at, fn, thru = null) {
  const was = cur;
  cur = AC && muffledAt(at) ? outdoor : null;
  if (AC && thru && !(cur && thru === VOICE_THROUGH.wall)) {   // (from outside his building: already muffled, a wall adds nothing)
    const lp = AC.createBiquadFilter(), g = AC.createGain();
    lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = thru.hz; g.gain.value = thru.gain;
    lp.connect(g); g.connect(cur || master); cur = lp;
  }
  try { return fn(); } finally { cur = was; }
}
function muffle(dest) {
  const lp = AC.createBiquadFilter(), g = AC.createGain();
  lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = hzAt(amt); g.gain.value = gainAt(amt);
  lp.connect(g); g.connect(dest); muffles.push({ lp, g });
  return lp;
}
export function setIndoors(box, test, open = 0) {
  if (test) boxAt = test;
  playerBox = box || null;
  const a = playerBox ? 1 - Math.max(0, Math.min(1, open)) : 0;
  if (a === amt || (Math.abs(a - amt) < 0.03 && a > 0 && a < 1)) return;   // only acts on a change (small steps gathered up)
  amt = a;
  if (!AC) return;
  const t = AC.currentTime;
  for (const { lp, g } of muffles) { lp.frequency.setTargetAtTime(hzAt(a), t, INDOOR_MUFFLE.t); g.gain.setTargetAtTime(gainAt(a), t, INDOOR_MUFFLE.t); }
}

// Enemy voice lines: ~1000 short mp3s packed in one file (tools/cut_shouts.mjs, index in CLIPS.voice). Only `keep` random lines
// sit decoded at a time: take() hands out one and decodes a fresh random line to replace it. `fixed` are always-ready buffers
// that share the pool (the older death clips).
export class LinePool {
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
export const SHOUTS = new LinePool(CLIPS.voice.shouts, 12);
export const DEATH_VOICES = new LinePool(CLIPS.voice.deaths, 6, BUF.deaths);   // BUF.deaths (the death_xx wavs) fills in as it loads

// background level 0..1 (world/update.js, from the level's `approach`): eased, so walking along changes it smoothly
export function setBackgroundLevel(k) {
  if (Math.abs(k - bgLevel) < 0.005) return;
  bgLevel = k;
  if (bg && AC) bg.gain.setTargetAtTime(k, AC.currentTime, 0.4);
}
// the mission's sounds on (in a mission) or off (title screens, briefing); only acts on a change, with a short fade
export function setWorldSound(on) {
  if (on === worldOn) return;
  worldOn = on;
  if (world && AC) world.gain.setTargetAtTime(on ? 1 : 0, AC.currentTime, on ? 0.6 : 0.15);
}

// a sound from a spot in the world: its level by how far it is from the listener (SOUND_FALL: full near, falling off, silent far).
// at: {x, y, z} (y optional), or null for the player's own sounds (full level). Every world sound goes through this or its own curve.
export const ear = { x: 0, y: 1.6, z: 0 };
export function fall(at) {
  if (!at) return 1;
  const d = Math.hypot(at.x - ear.x, (at.y ?? ear.y) - ear.y, at.z - ear.z), F = SOUND_FALL;
  if (d >= F.max) return 0;
  return 1 / (1 + Math.max(0, d - F.ref) / F.half) * Math.min(1, (F.max - d) / (F.max * 0.2));
}
// a clip looping at a spot (a ticking bomb): loopStart returns a handle (null until the clip has loaded), loopSet keeps its level (by
// distance) and speed every frame, loopStop ends it
export function loopStart(key) {
  if (!AC || !BUF[key]) return null;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = BUF[key]; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(master); s.start();
  return { s, g };
}
export function loopSet(h, gain, at, rate = 1) { if (!h) return; h.g.gain.setTargetAtTime(hushed ? 0 : gain * fall(at), AC.currentTime, 0.03); h.s.playbackRate.value = rate; }
export function loopStop(h) { if (!h) return; try { h.s.stop(); } catch { /* already stopped */ } h.g.disconnect(); }

// the level logic's sound action (logic/logic.js, LOGIC_SOUNDS): clip `key` swelling from silence to gain over fade s, heard from
// at ({x, y?, z}: quieter the further it is as it starts, fall) or at full level (at null); false when it is not loaded
// delay: s from now; rate: its playback rate (pitch and speed); it plays as long as the clip does at full speed, its last fadeOut s fading out
export function playLogicSound(key, gain, fade, at, delay = 0, rate = 1, fadeOut = 0) {
  const buf = BUF.logic[key];
  if (!AC || !buf || hushed) return false;
  const s = AC.createBufferSource(), g = AC.createGain(), t = AC.currentTime + Math.max(0, delay), v = gain * fall(at);
  if (v <= 0) return false;
  s.buffer = buf; s.playbackRate.value = rate; g.gain.setValueAtTime(fade > 0 ? 0.0001 : v, t);
  if (fade > 0) g.gain.linearRampToValueAtTime(v, t + fade);
  const end = t + buf.duration;
  if (fadeOut > 0) { g.gain.setValueAtTime(v, Math.max(t + fade, end - fadeOut)); g.gain.linearRampToValueAtTime(0.0001, end); }
  // from outside his building: muffled while the player is inside one (inside heardFrom: its bus, with any through-wall filter)
  s.connect(g); g.connect(cur || (muffledAt(at) ? outdoor : master)); s.start(t); s.stop(end);
  return true;
}
// the part of a decoded clip from a to z s, with short fades at both ends (no click at the cut)
export function cutBuffer(b, a, z, fade = 0.008) {
  const i0 = Math.max(0, Math.round(a * b.sampleRate)), i1 = Math.min(b.length, Math.round(z * b.sampleRate)), n = Math.max(1, i1 - i0), f = Math.min(n >> 1, Math.round(fade * b.sampleRate));
  const out = AC.createBuffer(b.numberOfChannels, n, b.sampleRate);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c).slice(i0, i0 + n);
    for (let i = 0; i < f; i++) { d[i] *= i / f; d[n - 1 - i] *= i / f; }
    out.copyToChannel(d, c);
  }
  return out;
}
// plays a decoded clip; returns false when the clip is not loaded so the caller can fall back
export function playBuf(buf, gain, rate = 1, bag = null) {
  if (!AC || !buf) return false;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = buf; s.playbackRate.value = rate; g.gain.value = gain;
  s.connect(g); g.connect(out()); s.start();
  track(bag, s, g);
  return true;
}
// A soldier's gun sounds (shots, bursts, bolt, reload) are kept in his `bag` (enemy.snd) while they play, so stopBag can cut
// them off when he is killed (combat.js hitEnemy): a burst or reload scheduled ahead would otherwise play on after his death.
export function track(bag, s, g) {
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
export function reloadParts(buf, parts, gain, bag = null) { for (const [at, from, len] of parts) playSlice(buf, gain, from, len, at, bag); }
export function playSlice(buf, gain, from, len, delay = 0, bag = null) {
  if (!AC || !buf) return false;
  const s = AC.createBufferSource(), g = AC.createGain();
  s.buffer = buf; g.gain.value = gain;
  s.connect(g); g.connect(out()); s.start(AC.currentTime + delay, from, len);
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
  s.connect(g); g.connect(out()); s.start();
  return { node: s, length: buf.duration };
}
// cuts a voice line off (SFX.shout's result) with a 40 ms fade so it does not click
export function stopVoice(v) {
  if (!AC || !v) return;
  try { v.gain.gain.setTargetAtTime(0, AC.currentTime, 0.01); v.node.stop(AC.currentTime + 0.04); } catch { /* already finished */ }
}
export function stopNodes(nodes) { if (!AC) return; nodes.forEach(s => { try { s.stop(); } catch { /* already finished */ } }); }

// hushSfx(true): the synthesised one-shots (thuds, clatter) are silent, while a loaded game lays its bodies out (save.js)
let hushed = false;
export const hushSfx = v => { hushed = v; };
export function sfxNoise(o) {
  if (!AC || hushed) return;
  const t = AC.currentTime + (o.delay || 0);
  const s = AC.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = o.rate || 1;
  const f = AC.createBiquadFilter(); f.type = o.type || 'lowpass'; f.Q.value = o.q || 0.7;
  f.frequency.setValueAtTime(o.f0, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  s.connect(f); f.connect(g); g.connect(out()); if (o.echo) { const e = AC.createGain(); e.gain.value = o.echo; g.connect(e); e.connect(echoIn); }
  s.start(t, Math.random()); s.stop(t + o.dur + 0.05);
}
export function sfxTone(f0, f1, dur, gain, type = 'sine', delay = 0) {
  if (!AC) return;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out()); o.start(t); o.stop(t + dur + 0.02);
}
