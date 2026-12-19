// The ambient drone under the mission (on the world bus) and the combat music over it (setMusic; audio/music.js drives it).
import { MUSIC } from '../core/config.js';
import { AC, master, world, worldOn, sfxTone } from './core.js';

// sinister ambient drone: detuned low voices with a dissonant minor second, a slowly swelling filter,
// a distant drifting wail, a dark echo, and occasional low stings
export function startDrone() {
  const t0 = AC.currentTime;
  const bus = AC.createGain(); bus.gain.setValueAtTime(0.0001, t0); bus.gain.exponentialRampToValueAtTime(MUSIC.droneGain, t0 + 8);
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 4;
  bus.connect(lp); lp.connect(world);   // the drone stays at full volume everywhere in the mission (not on the background bus)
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
  lp.connect(dl); dl.connect(dlp); dlp.connect(dfb); dfb.connect(dl); dlp.connect(world);
  // occasional low sting
  setInterval(() => {
    if (!AC || AC.state !== 'running' || !worldOn || Math.random() > 0.6) return;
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
