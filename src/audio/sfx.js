// Sound effects: the player's automatic fire loop, enemy bursts, and SFX (every one-shot: shots, reloads, steps, voices, blasts),
// sampled clips with procedural fallbacks (audio/core.js helpers).
import { clamp } from '../core/util.js';
import { WEAPON_DEFS, FIRE, FIRE_ECHO, DEATH_GAIN, AMMO_PICKUP_SOUND, K98_RELOAD_SPLIT_T, K98_RELOAD_COCK_T, ENEMY_HANDLING_GAIN, RELOAD, MELEE, WHIZ, TYPEWRITER, BIG_BLAST, ENEMY_STEP, RAYGUN_SOUND as RS } from '../core/config.js';
import { AC, master, BUF, SFX_POOL, SHOUTS, DEATH_VOICES, playBuf, playSlice, reloadParts, track, stopNodes, fall, worldOn, sfxNoise, sfxTone, out, heardFrom } from './core.js';

let lastAmmoPickup = -99;   // S.time of the last ammo pickup sound (SFX.ammoPickup)
let lastWhiz = -99, whizVoices = 0;
const STEP_GAIN = { dirt: 0.375, wood: 0.6, concrete: 0.6 };   // footstep level per surface (the clips are levelled to the same peak)

// continuous automatic fire: the gun's firing sample (AUTO_SOUND) is chained back to back while the trigger is held, and cuts off
// as soon as firing stops (a gun with `release`: fading out over that many s). A gun with `slices` plays those parts of its clip one
// after another in a random order instead (the ray gun: RAYGUN_SOUND). A gun with a `first` clip opens with that single shot (heard in full, so a single tap sounds like one
// round) and its loop starts one round later. The loop stops dead with the trigger, but its echo (FIRE_ECHO) rings on.
// Returns false when the sample is not loaded (caller falls back to per-shot sound).
const AUTO_SOUND = { mp40: { loop: 'mp40Shot' }, stg44: { loop: 'stg44Auto', first: 'stg44Shot' }, mg42: { loop: 'mg42Auto', first: 'mg42Shot', gain: 1.4 }, mg34: { loop: 'mg34Auto', first: 'mg34Shot', gain: 1.4 },
  raygun: { loop: RS.clip, slices: RS.sounds, gain: RS.gain, release: RS.release } };   // gain: the MGs louder than the rest; the ray gun's sounds (loud) quieter
const autoOf = id => AUTO_SOUND[id] || AUTO_SOUND.mp40;
const roundGap = id => (WEAPON_DEFS.find(w => w.id === id) || {}).cooldown || FIRE.autoCooldown;   // s between the player's rounds
let fireBus = null, fireOn = false, fireNext = 0, fireNodes = [], fireId = null, lastSlice = -1;
// a random one of a gun's slices, never the one played last
function pickSlice(list) { let i = (Math.random() * list.length) | 0; if (list.length > 1 && i === lastSlice) i = (i + 1) % list.length; lastSlice = i; return list[i]; }
export function autoFireReady(id = 'mp40') { return !!(AC && BUF[autoOf(id).loop]); }
export function setAutoFire(on, id = 'mp40') {
  if (on && fireOn && id !== fireId) setAutoFire(false, fireId);   // another gun: end this one's loop first
  if (!autoFireReady(on ? id : fireId || id)) return;
  const now = AC.currentTime, A = autoOf(on ? id : fireId);
  if (!fireBus) { fireBus = AC.createGain(); fireBus.gain.value = 0; fireBus.connect(master); fireBus.connect(echoIn()); }
  if (on && !fireOn) {
    fireOn = true; fireId = id; fireNext = now; fireBus.gain.cancelScheduledValues(now); fireBus.gain.setValueAtTime(A.gain || 1, now);
    if (A.first && BUF[A.first]) {   // the first round is the single shot (heard in full, echo and all); the loop takes over from the second
      const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = BUF[A.first]; g.gain.value = A.gain || 1;
      s.connect(g); g.connect(master); g.connect(echoIn()); s.start(now);
      fireNext = now + roundGap(id);
    }
  }
  if (!on && fireOn) {
    fireOn = false;
    fireBus.gain.cancelScheduledValues(now); fireBus.gain.setTargetAtTime(0, now, A.release ? A.release / 3 : 0.02);
    if (A.release) { for (const n of fireNodes) n.stop(now + A.release); fireBus = null; }   // (faded out first, on a bus of its own: the next pull gets a new one)
    else stopNodes(fireNodes);
    fireNodes = [];
    return;
  }
  if (!on) return;
  fireNodes = fireNodes.filter(n => n.end > now);
  if (fireNext < now) fireNext = now + 0.01;   // never schedule a burst in the past: that would leave a gap
  if (A.slices) {   // one sound after another, each a random part of the clip
    while (fireNext < now + 0.25) {
      const [from, len] = pickSlice(A.slices), s = AC.createBufferSource(); s.buffer = BUF[A.loop];
      s.connect(fireBus); s.start(fireNext, from, len);
      s.end = fireNext + len; fireNodes.push(s); fireNext = s.end;
    }
    return;
  }
  const fb = trimmedFire(BUF[A.loop]);
  while (fireNext < now + 0.25) {   // keep about a quarter second of bursts queued ahead
    const s = AC.createBufferSource(); s.buffer = fb;   // same rate for every burst, so the bursts join with no pitch step
    s.connect(fireBus); s.start(fireNext);
    s.end = fireNext + fb.duration;
    fireNodes.push(s);
    fireNext = s.end;
  }
}
// the echo the player's firing goes through (FIRE_ECHO): a convolver on a made-up impulse (the slaps, then a soft decaying tail), lowpassed
let echo = null;
function echoIn() {
  if (echo) return echo;
  const E = FIRE_ECHO, sr = AC.sampleRate, n = Math.round(E.length * sr), ir = AC.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (const [t, g] of E.slaps) { const i0 = Math.round((t + c * 0.013) * sr); for (let i = 0; i < 0.006 * sr && i0 + i < n; i++) d[i0 + i] += (Math.random() * 2 - 1) * g * (1 - i / (0.006 * sr)); }
    const t0 = E.slaps[0][0];
    for (let i = Math.round(t0 * sr); i < n; i++) d[i] += (Math.random() * 2 - 1) * E.tail * Math.exp(-(i / sr - t0) * E.decay);
  }
  const cv = AC.createConvolver(), lp = AC.createBiquadFilter(), g = AC.createGain();
  cv.normalize = false; cv.buffer = ir; lp.type = 'lowpass'; lp.frequency.value = E.lowpass; g.gain.value = E.gain;
  cv.connect(lp); lp.connect(g); g.connect(master);
  return (echo = cv);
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
// maxT (s, the MGs: their long firing clips): the burst cut off after that long, the clip chained as needed
export function enemyBurst(dist, id = 'mp40', bag = null, maxT = 0) {
  const A = autoOf(id);
  if (!AC || !BUF[A.loop]) return 0;
  const fb = trimmedFire(BUF[A.loop]), k = maxT ? Math.ceil(maxT / fb.duration) : 1 + ((Math.random() * 3) | 0), t0 = AC.currentTime + 0.01;
  const g = AC.createGain(); g.gain.value = distGain(dist) * (A.gain || 1); g.connect(out());
  for (let i = 0; i < k; i++) { const s = AC.createBufferSource(); s.buffer = fb; s.connect(g); s.start(t0 + i * fb.duration); if (maxT) s.stop(t0 + maxT + 0.03); track(bag, s, g); }
  if (maxT) g.gain.setTargetAtTime(0, t0 + maxT, 0.01);
  return maxT || k * fb.duration;
}

export const SFX = {
  shot() {
    if (playBuf(BUF.kar98Shot, 0.9, 0.98 + Math.random() * 0.04)) return;
    sfxNoise({ f0: 5200, f1: 300, dur: 0.5, gain: 1.0, echo: 0.6 }); sfxNoise({ type: 'highpass', f0: 2500, dur: 0.07, gain: 0.5 }); sfxTone(170, 38, 0.24, 0.9);
  },
  autoFire: (on, id) => setAutoFire(on, id),
  eburst: (dist, id, bag, maxT) => enemyBurst(dist, id, bag, maxT),
  autoFireReady: id => autoFireReady(id),
  // Luger shot; the Kar98 shot's procedural fallback, lighter, if the clip is not loaded
  pistol() {
    if (playBuf(BUF.lugerShot, 0.9, 0.98 + Math.random() * 0.04)) return;
    sfxNoise({ f0: 4200, f1: 400, dur: 0.3, gain: 0.8, echo: 0.4 }); sfxTone(220, 60, 0.15, 0.6);
  },
  // Luger reload, played by the reload animation (player/update.js, RELOAD.luger): the magazine out and in, then the toggle cocked
  pistolMag() { playBuf(BUF.pistolReloadMag, 0.9); },
  pistolCock() { playBuf(BUF.pistolReloadCock, 0.9); },
  // reload sample for a weapon id ('k98', 'mp40', 'stg44', 'mg42' or 'mg34': the MGs use parts of the StG 44's for now, RELOAD.mg.sounds; the Luger's are
  // timed by its animation); the animation keeps its own timing for the ammo refill.
  // cockT: Kar98 only, s into the reload when the bolt goes forward (later when the rounds go in one at a time: K98_SINGLE)
  reload(id, cockT = K98_RELOAD_COCK_T) {
    if (id === 'luger') return;
    if (id === 'stg44') { const b = BUF.stg44Reload; if (b) playSlice(b, 0.9, 0, b.duration, RELOAD.stg44.soundT); return; }   // starts RELOAD.stg44.soundT in
    if (id === 'mg42' || id === 'mg34') { reloadParts(BUF.stg44Reload, RELOAD.mg.sounds, 0.9); return; }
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
  // German soldier killed: one of the death clips, picked at random (combat.js rolls DEATH_CRY_CHANCE), heard from where he fell (at)
  death(at = null) {
    const k = fall(at);
    if (k > 0.01) heardFrom(at, () => playBuf(DEATH_VOICES.take(), DEATH_GAIN * k));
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
    s.connect(g); g.connect(out()); s.start();
    return { node: s, gain: g };
  },
  click(d = 0, f = 2600, at = null) { const k = fall(at); if (k <= 0) return; heardFrom(at, () => { sfxNoise({ type: 'bandpass', f0: f, q: 3, dur: 0.05, gain: 0.45 * k, delay: d }); sfxTone(f * 0.4, f * 0.2, 0.03, 0.12 * k, 'square', d); }); },
  // one footstep on surface 'dirt' | 'wood' | 'concrete' (the level's footsteps areas, world/update.js): a random one of that surface's
  // clips, sped up 25% when sprinting; the procedural step is the fallback
  step(alt, sprint = false, surface = 'concrete') {
    const set = BUF.footsteps[surface] && BUF.footsteps[surface].length ? BUF.footsteps[surface] : BUF.footsteps.concrete;
    if (set.length && playBuf(set[(Math.random() * set.length) | 0], STEP_GAIN[surface] || 0.6, (sprint ? 1.25 : 1) * (0.94 + Math.random() * 0.12))) return;
    sfxNoise({ f0: alt ? 420 : 340, f1: 120, dur: 0.11, gain: 0.26 }); sfxNoise({ type: 'bandpass', f0: 1800, q: 1, dur: 0.035, gain: 0.05 });
  },
  // a soldier's footstep at spot at on surface (enemies/gait.js): the player's step clips, by distance (ENEMY_STEP); none on the
  // title screens and the briefing (worldOn), where patrols still walk behind the title camera
  enemyStep(surface, at, run = false) {
    if (!worldOn) return;
    const k = fall(at) * ENEMY_STEP.gain, set = BUF.footsteps[surface] && BUF.footsteps[surface].length ? BUF.footsteps[surface] : BUF.footsteps.concrete;
    if (k < ENEMY_STEP.min || !set.length) return;
    heardFrom(at, () => playBuf(set[(Math.random() * set.length) | 0], (STEP_GAIN[surface] || 0.6) * k, (run ? ENEMY_STEP.runRate : 1) * (0.94 + Math.random() * 0.12)));
  },
  wood() { sfxNoise({ type: 'bandpass', f0: 520, q: 2.5, dur: 0.14, gain: 0.7, echo: 0.2 }); sfxTone(240, 110, 0.1, 0.3, 'triangle'); },
  stone() { sfxNoise({ type: 'bandpass', f0: 2400, q: 2, dur: 0.09, gain: 0.35, echo: 0.2 }); if (Math.random() < 0.4) sfxTone(2600 + Math.random() * 900, 900, 0.3, 0.07, 'sine', 0.02); },
  // ammo taken from a body (player/pickup.js): one of the four parts of the pickup clip at random, faint, at most once every AMMO_PICKUP_SOUND.gap s
  ammoPickup(now) {
    if (now - lastAmmoPickup < AMMO_PICKUP_SOUND.gap || !BUF.pickupAmmo.length) return;
    lastAmmoPickup = now;
    playBuf(BUF.pickupAmmo[(Math.random() * BUF.pickupAmmo.length) | 0], AMMO_PICKUP_SOUND.gain, 0.97 + Math.random() * 0.06);
  },
  // a health pickup taken (player/pickup.js), or a thing taken with F that has its own clip (ITEMS.models): its clip (BUF key from PICKUPS in core/config.js), or the plain pickup blip until it has loaded
  itemPickup(key, gain) { if (!playBuf(BUF[key], gain)) SFX.pickup(); },
  pickup() { sfxTone(520, 520, 0.08, 0.2, 'square'); sfxTone(780, 780, 0.12, 0.2, 'square', 0.09); SFX.click(0.02, 1800); },
  rumble() { sfxNoise({ f0: 110, f1: 40, dur: 2.2, gain: 0.5, attack: 0.25 }); },
  // objective complete: a slow, low, dark sting instead of a bright fanfare
  done() {
    [[55, 0.5], [41.2, 0.4], [36.7, 0.35]].forEach(([f, g], i) => { sfxTone(f, f * 0.96, 3.2, g * 0.35, 'triangle', i * 0.22); sfxTone(f * 0.5, f * 0.48, 3.8, g * 0.6, 'sine', i * 0.22); });
    sfxNoise({ f0: 140, f1: 40, dur: 3.0, gain: 0.35, attack: 0.3 });
  },
  smg(id = 'mp40') {
    if (playBuf(BUF[(AUTO_SOUND[id] || {}).first] || BUF.mp40Shot, 0.9 * ((AUTO_SOUND[id] || {}).gain || 1), 0.98 + Math.random() * 0.04)) return;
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
    if (id === 'stg44' || id === 'mg42' || id === 'mg34') { const b = BUF.stg44Reload; if (b) playSlice(b, g, 0, b.duration, RELOAD.stg44.soundT, bag); return; }   // the MGs: as the StG 44 (its timing)
    if (id === 'mp40') { reloadParts(BUF.mp40Reload, RELOAD.mp40.sounds, g, bag); return; }
    playBuf(id === 'k98' ? BUF.kar98Reload : BUF.mp40Reload, g, 1, bag);
  },
  epistolCock(dist, bag) { playBuf(BUF.pistolReloadCock, distGain(dist) * ENEMY_HANDLING_GAIN, 1, bag); },
  eshot(dist, weapon = 'k98', bag = null) {
    const g = distGain(dist);
    if (playBuf(weapon === 'mp40' ? BUF.mp40Shot : weapon === 'stg44' ? BUF.stg44Shot : AUTO_SOUND[weapon]?.first ? BUF[AUTO_SOUND[weapon].first] : weapon === 'luger' ? BUF.lugerShot : BUF.kar98Shot, g, 0.98 + Math.random() * 0.04, bag)) return;
    sfxNoise({ f0: 3600, f1: 260, dur: 0.4, gain: g, echo: 0.5 }); sfxTone(150, 40, 0.2, g * 0.7);
  },
  hit() { sfxNoise({ type: 'bandpass', f0: 700, q: 1.5, dur: 0.09, gain: 0.5 }); },
  hurt() { sfxNoise({ f0: 300, f1: 80, dur: 0.18, gain: 0.8 }); sfxTone(110, 50, 0.2, 0.5, 'triangle'); },
  // a round cracking past the player: a random fly-by or ricochet clip, panned toward where the shot came from (pan -1 left .. 1 right).
  // Throttled by WHIZ (config.js): returns false when it was too soon after the last one or too many are playing.
  whiz(pan = 0) {
    if (!AC) return false;
    const pool = SFX_POOL.ricochet.length && (Math.random() < WHIZ.ricochetShare || !SFX_POOL.flyby.length) ? SFX_POOL.ricochet : SFX_POOL.flyby;
    const now = AC.currentTime;
    if (now - lastWhiz < WHIZ.gap || whizVoices >= WHIZ.maxVoices) return false;
    if (!pool.length) { sfxTone(2400, 900, 0.12, 0.07, 'sawtooth'); lastWhiz = now; return true; }   // clips not decoded yet
    lastWhiz = now; whizVoices++;
    const s = AC.createBufferSource(), g = AC.createGain(), p = AC.createStereoPanner();
    s.buffer = pool[(Math.random() * pool.length) | 0]; s.playbackRate.value = WHIZ.rate[0] + Math.random() * (WHIZ.rate[1] - WHIZ.rate[0]);
    g.gain.value = WHIZ.gain; p.pan.value = clamp(pan, -1, 1) * WHIZ.pan;
    s.connect(g); g.connect(p); p.connect(master); s.onended = () => { whizVoices--; }; s.start();
    return true;
  },
  // one key stroke of the typewriter: the mission's location line (ui/typewriter.js, TYPEWRITER.gain) or a menu pick (ui/menu.js, TYPEWRITER.menuGain)
  typeKey(gain = TYPEWRITER.gain) {
    const pool = SFX_POOL.typewriter;
    if (!pool.length) return false;
    return playBuf(pool[(Math.random() * pool.length) | 0], gain, 0.97 + Math.random() * 0.06);
  },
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
  // a grenade hitting the ground for the first time: one of the two recorded knocks at random, quieter with distance from the player
  // a door opened (by the player with F, or a soldier: world/doors.js), slightly varied in pitch; at: the door (quieter further off)
  doorOpen(gain = 1, at = null) { heardFrom(at, () => playBuf(BUF.doorOpen, gain * fall(at), 0.97 + Math.random() * 0.06)); },
  // an open door shut (world/doors.js closeDoor)
  doorClose(gain = 1, at = null) { heardFrom(at, () => playBuf(BUF.doorClose, gain * fall(at), 0.97 + Math.random() * 0.06)); },
  // F on a locked door: the handle rattled (player/interact.js)
  doorLocked(gain = 1, at = null) { heardFrom(at, () => playBuf(BUF.doorLocked, gain * fall(at), 0.97 + Math.random() * 0.06)); },
  // a thing breaking with sparks (a radio: logic/items.js) at spot at
  sparks(gain, at) { heardFrom(at, () => playBuf(BUF.sparks, gain * fall(at), 0.95 + Math.random() * 0.1)); },
  // a big blast (BIG_BLAST: a planted bomb) dist m away: heard far off, never quieter than BIG_BLAST.min
  bigExplosion(dist) {
    const B = BIG_BLAST, g = B.gain * Math.max(B.min, 1 / (1 + Math.max(0, dist - B.near) / B.half));
    if (!playBuf(BUF.bigExplosion, g, 0.97 + Math.random() * 0.06)) SFX.explode(dist);
  },
  grenadeDrop(dist, k = 1) {   // k: x its loudness (a knocked-off helmet landing: ENEMY.helmetOff.gain)
    if (!BUF.grenadeDrop.length) return;
    playBuf(BUF.grenadeDrop[(Math.random() * BUF.grenadeDrop.length) | 0], clamp(2.4 / (1 + dist * 0.08), 0.1, 1.8) * k, 0.96 + Math.random() * 0.08);
  },
  // detonation: the recorded blast when loaded, else a low noise crack with a falling body
  explode(dist) {
    const g = clamp(1.2 / (1 + dist * 0.1), 0.15, 1);
    if (playBuf(BUF.grenade, g, 0.97 + Math.random() * 0.06)) return;
    sfxNoise({ f0: 1200, f1: 50, dur: 1.1, gain: g, echo: 0.3 }); sfxNoise({ type: 'highpass', f0: 1800, dur: 0.12, gain: 0.5 });
    sfxTone(120, 30, 0.9, g * 0.8);
  },
};
