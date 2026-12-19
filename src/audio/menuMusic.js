// Main menu music: quiet, slow D-minor pads (two soft detuned voices per note) with a few bell-like notes drifting over them, and now
// and then a darker undertone underneath: a low minor-second swell or a distant low thud, and every half minute or so a short ominous
// distorted guitar chord; far in the background Radio Werwolf fades in and out now and then. Web Audio only, scheduled a little ahead;
// it plays while the main menu shows (audio.js setMenuMusic, from game.js). Tunables MENU_MUSIC in core/config.js.
import { MENU_MUSIC as MM } from '../core/config.js';

const hz = n => 440 * Math.pow(2, (n - 69) / 12);

export function makeMenuMusic(AC, out) {
  const bus = AC.createGain(); bus.gain.value = 0;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = MM.cutoff;
  bus.connect(lp); lp.connect(out);
  // a long soft echo for room
  const dl = AC.createDelay(2), fb = AC.createGain(), dlp = AC.createBiquadFilter(), wet = AC.createGain();
  dl.delayTime.value = 0.53; fb.gain.value = 0.45; dlp.type = 'lowpass'; dlp.frequency.value = 900; wet.gain.value = 0.5;
  lp.connect(dl); dl.connect(dlp); dlp.connect(fb); fb.connect(dl); dlp.connect(wet); wet.connect(out);

  function env(g, t, a, hold, r, peak) {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r);
    return t + a + hold + r + 0.05;
  }
  function pad(notes, t, len, attack = len * 0.35) {
    for (const n of notes) {
      const g = AC.createGain(), low = n < 45;
      const end = env(g, t, attack, len * 0.7 - attack, len * 0.6, MM.padGain * (low ? 1.3 : 1));
      g.connect(bus);
      for (const c of [-6, 7]) { const o = AC.createOscillator(); o.type = low ? 'sine' : 'triangle'; o.frequency.value = hz(n); o.detune.value = c; o.connect(g); o.start(t); o.stop(end); }
    }
  }
  function bell(n, t) {
    const g = AC.createGain(), end = env(g, t, 0.01, 0, 3.2, MM.bellGain);
    g.connect(bus);
    [[1, 1], [2.01, 0.25], [3.98, 0.06]].forEach(([k, a]) => {
      const o = AC.createOscillator(), og = AC.createGain(); o.type = 'sine'; o.frequency.value = hz(n) * k; og.gain.value = a;
      o.connect(og); og.connect(g); o.start(t); o.stop(end);
    });
  }
  // a faint low drone under everything: D1 and A1, breathing slowly, with the minor second (Eb1) leaning in now and then
  const drone = AC.createGain(); drone.gain.value = MM.droneGain; drone.connect(bus);
  const dlp2 = AC.createBiquadFilter(); dlp2.type = 'lowpass'; dlp2.frequency.value = 160; dlp2.connect(drone);
  [[36.71, 0.5], [55, 0.3], [38.89, 0]].forEach(([f, g0], i) => {
    const o = AC.createOscillator(), g = AC.createGain(); o.type = 'sawtooth'; o.frequency.value = f; g.gain.value = g0;
    const lfo = AC.createOscillator(), lg = AC.createGain(); lfo.frequency.value = [0.05, 0.07, 0.023][i]; lg.gain.value = i === 2 ? 0.35 : g0 * 0.4;
    lfo.connect(lg); lg.connect(g.gain); o.connect(g); g.connect(dlp2); o.start(); lfo.start();
  });
  // the darker undertones, one picked at random each time
  const saw = (n, t, end, dest, type = 'sawtooth') => { const o = AC.createOscillator(); o.type = type; o.frequency.value = typeof n === 'number' && n < 20 ? n : hz(n); o.connect(dest); o.start(t); o.stop(end); return o; };
  const DARK = [
    t => {   // D1 against Eb1, a slow growl that swells and sinks away
      const g = AC.createGain(), f = AC.createBiquadFilter(), end = env(g, t, 4, 2, 6, MM.darkGain);
      f.type = 'lowpass'; f.frequency.value = 190; g.connect(f); f.connect(bus);
      for (const n of [26, 27, 38]) saw(n, t, end, g);
    },
    t => {   // a distant low thud, like far-off guns, sometimes two
      for (let k = 0; k < (Math.random() < 0.4 ? 2 : 1); k++) {
        const tt = t + k * (0.9 + Math.random()), o = AC.createOscillator(), g = AC.createGain(), end = env(g, tt, 0.02, 0, 2.8, MM.darkGain * 1.8);
        o.type = 'sine'; o.frequency.setValueAtTime(62, tt); o.frequency.exponentialRampToValueAtTime(34, tt + 1.5);
        o.connect(g); g.connect(bus); o.start(tt); o.stop(end);
      }
    },
    t => {   // a far-off wail drifting a semitone up and down, like a siren heard through walls
      const g = AC.createGain(), end = env(g, t, 3, 3, 5, MM.darkGain * 0.35), o = saw(70, t, end, g, 'sine');
      const lfo = AC.createOscillator(), lg = AC.createGain(); lfo.frequency.value = 0.09; lg.gain.value = hz(71) - hz(70);
      lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(end); g.connect(bus);
    },
    t => {   // a low bell on the tritone (G#2), out of the key
      const g = AC.createGain(), end = env(g, t, 0.01, 0, 6, MM.darkGain * 0.6); g.connect(bus);
      [[1, 1], [2.76, 0.3], [5.4, 0.08]].forEach(([k, a]) => { const o = AC.createOscillator(), og = AC.createGain(); o.type = 'sine'; o.frequency.value = hz(44) * k; og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(end); });
    },
    t => {   // a cluster in the middle (D3, Eb3, A3) that rises out of the pads and sinks back
      const g = AC.createGain(), f = AC.createBiquadFilter(), end = env(g, t, 5, 1, 5, MM.darkGain * 0.4);
      f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(900, t + 5); f.frequency.linearRampToValueAtTime(300, end);
      g.connect(f); f.connect(bus);
      for (const n of [50, 51, 57]) saw(n, t, end, g);
    },
  ];
  let lastDark = -1;
  function dark(t) { let i; do i = (Math.random() * DARK.length) | 0; while (i === lastDark); lastDark = i; DARK[i](t); }

  // the dark guitar chord: sawtooth pairs through a hard waveshaper, scooped mids, tremolo picking, a little dark echo (as the mission's combat
  // music, audio.js startMusic); it swells in like a drone, holds and fades out while its filter opens and closes. Its own bus (the pads' low-pass would smother the grit)
  const gbus = AC.createGain(); gbus.gain.value = 0; gbus.connect(out); gbus.connect(dl);
  const gin = AC.createGain(), shaper = AC.createWaveShaper(), ghp = AC.createBiquadFilter(), gmid = AC.createBiquadFilter(), glp = AC.createBiquadFilter();
  const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 511.5 - 1) * MM.drive) * 0.8;
  shaper.curve = curve; shaper.oversample = '2x';
  ghp.type = 'highpass'; ghp.frequency.value = 85; gmid.type = 'peaking'; gmid.frequency.value = 800; gmid.gain.value = -7; gmid.Q.value = 0.7; glp.type = 'lowpass'; glp.Q.value = 1.2;
  const gtrem = AC.createGain(); gtrem.gain.value = 1 - MM.trem[1] * 0.5;
  // the level (swell, hold, fade, and guitarGain) sits AFTER the distortion: the waveshaper clips to the same height whatever goes in, so a gain
  // in front of it only moved the start of the swell and never made the chord quieter
  const genv = AC.createGain(); genv.gain.value = 0;
  gin.connect(shaper); shaper.connect(ghp); ghp.connect(gmid); gmid.connect(glp); glp.connect(gtrem); gtrem.connect(genv); genv.connect(gbus);
  // tremolo picking: a softened square wave swings the level
  const glfo = AC.createOscillator(), gsoft = AC.createBiquadFilter(), gdepth = AC.createGain();
  glfo.type = 'square'; glfo.frequency.value = MM.trem[0]; gsoft.type = 'lowpass'; gsoft.frequency.value = 40; gdepth.gain.value = MM.trem[1] * 0.5;
  glfo.connect(gsoft); gsoft.connect(gdepth); gdepth.connect(gtrem.gain); glfo.start();
  function guitar(t) {
    genv.gain.cancelScheduledValues(t);
    const end = env(genv, t, MM.guitarIn, MM.guitarHold, MM.guitarOut, MM.guitarGain);
    glp.frequency.cancelScheduledValues(t); glp.frequency.setValueAtTime(400, t); glp.frequency.exponentialRampToValueAtTime(2200, t + MM.guitarIn + MM.guitarHold);
    glp.frequency.exponentialRampToValueAtTime(350, t + MM.guitarIn + MM.guitarHold + MM.guitarOut);
    for (const n of MM.guitarChords[(Math.random() * MM.guitarChords.length) | 0]) {
      for (const c of [-7, 6]) { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = c; o.connect(gin); o.start(t); o.stop(end); }
    }
  }

  // Radio Werwolf, far off: now and then a random stretch of the broadcast fades in, stays a moment and fades out again
  const rbus = AC.createGain(); rbus.gain.value = 0; rbus.connect(out);
  const rhp = AC.createBiquadFilter(), rlp = AC.createBiquadFilter();
  rhp.type = 'highpass'; rhp.frequency.value = 350; rlp.type = 'lowpass'; rlp.frequency.value = 3200;
  rhp.connect(rlp); rlp.connect(rbus);
  let radioBuf = null, radioSrc = null, radioTimer = null;
  function playRadio() {
    radioTimer = null;
    if (!on || !radioBuf) return;
    const len = MM.radioIn + MM.radioHold + MM.radioOut, t = AC.currentTime;
    const s = AC.createBufferSource(), g = AC.createGain();
    s.buffer = radioBuf; s.connect(g); g.connect(rhp);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(MM.radioGain, t + MM.radioIn);
    g.gain.setValueAtTime(MM.radioGain, t + MM.radioIn + MM.radioHold); g.gain.linearRampToValueAtTime(0, t + len);
    s.start(t, Math.random() * Math.max(0, radioBuf.duration - len), len + 0.1); radioSrc = s;
    s.onended = () => { if (radioSrc === s) radioSrc = null; };
    radioTimer = window.setTimeout(playRadio, (len + MM.radioMin + Math.random() * (MM.radioMax - MM.radioMin)) * 1000);
  }

  let on = false, timer = null, next = 0, chord = 0, nextDark = 0, nextGuitar = 0, fresh = true;
  function schedule() {
    const t = AC.currentTime;
    while (next < t + 1.5) {
      pad(MM.chords[chord % MM.chords.length], next, MM.chordT * 1.1, fresh ? 0.8 : undefined);   // the first chord comes in at once
      if (Math.random() < MM.bellChance) {
        const k = 1 + ((Math.random() * 3) | 0);
        for (let i = 0; i < k; i++) bell(MM.bells[(Math.random() * MM.bells.length) | 0], next + 1.2 + Math.random() * (MM.chordT - 2));
      }
      if (fresh) { nextDark = next + MM.darkFirst; nextGuitar = next + MM.guitarFirst; }
      while (nextDark < next + MM.chordT) { dark(nextDark); nextDark += MM.darkMin + Math.random() * (MM.darkMax - MM.darkMin); }
      while (nextGuitar < next + MM.chordT) { guitar(nextGuitar); nextGuitar += MM.guitarMin + Math.random() * (MM.guitarMax - MM.guitarMin); }
      fresh = false; chord++; next += MM.chordT;
    }
  }
  rbus.gain.value = 1;
  return {
    setRadio(buf) { radioBuf = buf; if (on && !radioTimer) radioTimer = window.setTimeout(playRadio, MM.radioFirst * 1000); },
    set(v) {
      if (v === on) return;
      on = v;
      const t = AC.currentTime;
      bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(v ? MM.gain : 0, t, v ? MM.fadeIn : 0.25);
      gbus.gain.cancelScheduledValues(t); gbus.gain.setTargetAtTime(v ? MM.gain : 0, t, v ? MM.fadeIn : 0.25);
      rbus.gain.cancelScheduledValues(t); rbus.gain.setTargetAtTime(v ? 1 : 0, t, 0.2);
      if (v && radioBuf && !radioTimer) radioTimer = window.setTimeout(playRadio, MM.radioFirst * 1000);
      if (!v) { if (radioTimer) { window.clearTimeout(radioTimer); radioTimer = null; } if (radioSrc) { try { radioSrc.stop(t + 1); } catch { /* already stopped */ } radioSrc = null; } }
      if (v && !timer) { if (next < t) { next = t + 0.05; fresh = true; } timer = window.setInterval(schedule, 250); schedule(); }
      if (!v && timer) { window.clearInterval(timer); timer = null; }
    },
  };
}
