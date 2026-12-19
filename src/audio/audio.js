// Web Audio entry: startAudio (from a user gesture) builds the context and starts the ambience, drone and menu music, then loads every
// sampled clip (src/audio/clips.js). The parts: core.js (context, buses, BUF, play helpers, fall-off, loops), ambience.js (wind, siren,
// flak, radio, flybys), drone.js (drone + combat music: setMusic; audio/music.js), sfx.js (SFX, auto fire, enemy bursts).
// Every other module imports from here.
import { CLIPS } from './clips.js';
import { makeMenuMusic } from './menuMusic.js';
import { AC, master, BUF, SFX_POOL, SHOUTS, DEATH_VOICES, initContext, dropContext, cutBuffer } from './core.js';
import { DEATH_CLIP_CUTS } from '../core/config.js';
import { startWind, startSiren, startRadio, startAmbientDday, radioList } from './ambience.js';
import { startDrone } from './drone.js';

export { setBackgroundLevel, setBackgroundMix, setIndoors, heardFrom, setWorldSound, fall, loopStart, loopSet, loopStop, stopBag, playConvoLine, stopVoice, stopNodes, hushSfx, playLogicSound } from './core.js';
export { setSirenOutdoors, playFlakSound, playDistantExplosion, playFlyby, setListener, radioList } from './ambience.js';
export { setMusic } from './drone.js';
export { SFX, autoFireReady, setAutoFire, enemyBurst } from './sfx.js';

let menuMus = null, menuOn = false;   // the main menu music (audio/menuMusic.js) and whether it should play

// call from a user gesture: creates the context on first use and resumes it if the browser suspended it
export function startAudio() {
  initAudio();
  if (AC && AC.state === 'suspended') AC.resume();
}
function initAudio() {
  if (AC) return;
  if (!initContext()) return;
  try {
    startWind();
    startDrone();
    menuMus = makeMenuMusic(AC, master); menuMus.set(menuOn);
    loadClips();
  } catch { dropContext(); }
}
// decodes every sample clip once; each one is independent, so a failed clip only disables its own sound
function loadClips() {
  const load = url => fetch(url).then(r => r.arrayBuffer()).then(b => AC.decodeAudioData(b)).catch(() => null);
  load(CLIPS.kar98Shot).then(b => { BUF.kar98Shot = b; });
  load(CLIPS.kar98Reload).then(b => { BUF.kar98Reload = b; });
  load(CLIPS.mp40Shot).then(b => { BUF.mp40Shot = b; });
  load(CLIPS.mp40Reload).then(b => { BUF.mp40Reload = b; });
  for (const k of ['stg44Shot', 'stg44Auto', 'stg44Reload', 'mg42Shot', 'mg42Auto', 'mg34Shot', 'mg34Auto', 'raygunAll']) load(CLIPS[k]).then(b => { BUF[k] = b; });
  load(CLIPS.lugerShot).then(b => { BUF.lugerShot = b; });
  load(CLIPS.pistolReloadMag).then(b => { BUF.pistolReloadMag = b; });
  load(CLIPS.pistolReloadCock).then(b => { BUF.pistolReloadCock = b; });
  load(CLIPS.siren).then(b => { if (!b) return; BUF.siren = b; startSiren(); });
  load(CLIPS.radio).then(b => { if (!b || !radioList().length) return; BUF.radio = b; startRadio(); });
  load(CLIPS.grenade).then(b => { BUF.grenade = b; });
  load(CLIPS.meleePunch).then(b => { BUF.meleePunch = b; });
  load(CLIPS.healPickup).then(b => { BUF.healPickup = b; });
  load(CLIPS.canteenPickup).then(b => { BUF.canteenPickup = b; });
  load(CLIPS.papersPickup).then(b => { BUF.papersPickup = b; });
  load(CLIPS.doorOpen).then(b => { BUF.doorOpen = b; });
  load(CLIPS.doorClose).then(b => { BUF.doorClose = b; });
  load(CLIPS.doorLocked).then(b => { BUF.doorLocked = b; });
  for (const k of ['sparks', 'ticking', 'bigExplosion']) load(CLIPS[k]).then(b => { BUF[k] = b; });
  for (const [k, u] of Object.entries(CLIPS.logic)) load(u).then(b => { BUF.logic[k] = b; });   // the level logic's sound action
  load(CLIPS.menuRadio).then(b => { if (b && menuMus) menuMus.setRadio(b); });
  for (const [k, list] of Object.entries(CLIPS.footsteps)) list.forEach(u => load(u).then(b => { if (b) BUF.footsteps[k].push(b); }));
  load(CLIPS.kar98Rechamber).then(b => { BUF.kar98Rechamber = b; });
  load(CLIPS.planeFlyby).then(b => { BUF.planeFlyby = b; });
  load(CLIPS.bomberFlyby).then(b => { BUF.bomberFlyby = b; });
  load(CLIPS.flakGun).then(b => { BUF.flakGun = b; });
  load(CLIPS.distantExplosion).then(b => { BUF.distantExplosion = b; });
  load(CLIPS.ambientDday).then(b => { if (!b) return; BUF.ambientDday = b; startAmbientDday(); });
  // (they load in any order; the first clip is also kept as BUF.roundIn, the Kar98's single-round click)
  CLIPS.grenadeDrop.forEach(u => load(u).then(b => { if (b) BUF.grenadeDrop.push(b); }));
  CLIPS.pickupAmmo.forEach((u, i) => load(u).then(b => { if (b) { BUF.pickupAmmo.push(b); if (i === 0) BUF.roundIn = b; } }));
  fetch(CLIPS.voice.url).then(r => r.arrayBuffer()).then(b => { SHOUTS.setBytes(b); DEATH_VOICES.setBytes(b); }).catch(() => {});
  // the packed one-sound clips (tiny: all decoded at once)
  fetch(CLIPS.sfx.url).then(r => r.arrayBuffer()).then(b => {
    for (const k of ['typewriter', 'flyby', 'ricochet']) for (const [o, l] of CLIPS.sfx[k]) AC.decodeAudioData(b.slice(o, o + l)).then(x => { SFX_POOL[k].push(x); }).catch(() => {});
  }).catch(() => {});
  CLIPS.convos.forEach(u => load(u).then(b => { if (b) BUF.convos.push(b); }));
  // a death clip with several cries in a row (DEATH_CLIP_CUTS, by its number: index + 1) goes in as each cry on its own
  CLIPS.deaths.forEach((u, i) => load(u).then(b => {
    if (!b) return;
    const cuts = DEATH_CLIP_CUTS[i + 1];
    if (!cuts) { BUF.deaths.push(b); return; }
    const at = [0, ...cuts, b.duration];
    for (let k = 0; k + 1 < at.length; k++) if (at[k + 1] - at[k] >= DEATH_CLIP_CUTS.minLen) BUF.deaths.push(cutBuffer(b, at[k], at[k + 1]));
  }));
}
// the main menu music on or off (game.js: on while the desk menu shows); fades in slowly, out quickly
export function setMenuMusic(on) {
  menuOn = on;
  if (menuMus) menuMus.set(on);
}
