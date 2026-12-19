// An air raid overhead (RAID in core/config/world.js): while the level logic's raid flag is set, waves of Ju 52 bombers in a V of two or
// three, half the time with a Spitfire beyond each outer bomber, cross the player's spot one wave at a time. The single overhead
// passes (effects/flyover.js) wait while it lasts, and more aircraft fly far off (effects/formation.js). Each aircraft has its own engine sound.
// Some waves pass low (RAID.low): louder, and the view shakes a little while the bombers roar over.
import * as THREE from 'three';
import { RAID, FLYOVER, BOMBER } from '../core/config.js';
import { S, player } from '../core/state.js';
import { scene } from '../render/renderer.js';
import { playFlyby } from '../audio/audio.js';
import { flagOn } from '../logic/logic.js';
import { addCraft } from './aircraft.js';

// near-black and unfogged, as the overhead passes (effects/aircraft.js)
const KINDS = {
  bomber: { craft: 'bomber', cfg: BOMBER, clip: 'bomberFlyby' },
  fighter: { craft: 'spitfire', cfg: FLYOVER, clip: 'planeFlyby' },
};
const pool = { bomber: [], fighter: [] };   // aircraft built so far, reused wave after wave
let wave = null, timer = 0, wait = RAID.first, was = false;

export const raidOn = () => flagOn(RAID.flag);

function craft(kind, i) {
  const list = pool[kind];
  while (list.length <= i) {
    const K = KINDS[kind], g = new THREE.Group();
    g.scale.setScalar(K.cfg.scale); g.visible = false; scene.add(g);
    addCraft(K.craft, g);
    list.push(g);
  }
  return list[i];
}

// a wave: its aircraft in their places (back: m behind the leader, side: m to his right), crossing the player's spot from a random side
function startWave() {
  const n = RAID.bombers[0] + Math.floor(Math.random() * (RAID.bombers[1] - RAID.bombers[0] + 1));
  const places = [{ kind: 'bomber', back: 0, side: 0 }];
  const sides = n === 2 ? [Math.random() < 0.5 ? -1 : 1] : [-1, 1, -1, 1].slice(0, n - 1);
  sides.forEach((sg, i) => places.push({ kind: 'bomber', back: RAID.back * (1 + (i >> 1)), side: sg * RAID.side * (1 + (i >> 1)) }));
  if (Math.random() < RAID.escort) for (const sg of [-1, 1]) {   // a fighter beyond the outermost bomber on each side
    const outer = places.reduce((o, p) => (p.side * sg > o.side * sg ? p : o), places[0]);
    places.push({ kind: 'fighter', back: outer.back + RAID.fighterBack, side: outer.side + sg * RAID.fighterSide });
  }
  const count = { bomber: 0, fighter: 0 };
  for (const p of places) { p.group = craft(p.kind, count[p.kind]++); p.sound = null; }
  const a = Math.random() * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a), C = BOMBER;
  const yaw = Math.atan2(-dz, dx);   // the models' length runs along +X
  for (const p of places) { p.group.rotation.y = yaw; p.group.visible = true; }
  const low = Math.random() < RAID.low;
  wave = { t: 0, places, dx, dz, low, alt: low ? RAID.lowAltitude : RAID.altitude, gain: RAID.gain * (low ? RAID.lowGain : 1), x0: player.x - dx * C.halfLength, z0: player.z - dz * C.halfLength,
    dur: 2 * (C.halfLength + C.extra) / C.speed + Math.max(...places.map(p => p.back)) / C.speed };
  move(wave);
}

function move(w) {
  const C = BOMBER, d = w.t * C.speed - C.extra;   // m the leader is past the pass's start (negative: still in the lead-in)
  let near = Infinity;   // m along the ground from the player to the nearest bomber in the sky
  for (const p of w.places) {
    const along = d - p.back, x = w.x0 + w.dx * along - w.dz * p.side, z = w.z0 + w.dz * along + w.dx * p.side;
    if (w.t < w.dur) p.group.position.set(x, w.alt, z); else p.group.visible = false;
    if (!p.sound && along >= 0) { const K = KINDS[p.kind]; p.sound = playFlyby(K.clip, { ...K.cfg, soundGain: K.cfg.soundGain * w.gain }, x, w.alt, z) || 'none'; }
    if (p.sound && p.sound !== 'none') p.sound.move(x, w.alt, z);
    if (p.kind === 'bomber' && w.t < w.dur) near = Math.min(near, Math.hypot(x - player.x, z - player.z));
  }
  if (w.low && near < RAID.lowShakeR && S.state === 'play') S.quake = Math.max(S.quake, RAID.lowShake * (1 - near / RAID.lowShakeR));
}

// every frame while playing (effects/flyover.js): a wave in flight moves on (it ends once every engine has played out); while the
// flag is set a new one starts every RAID.gap s
export function updateRaid(dt) {
  const on = raidOn();
  if (on && !was) { timer = 0; wait = RAID.first; }
  was = on;
  if (wave) {
    wave.t += dt; move(wave);
    if (wave.t >= wave.dur && wave.places.every(p => p.sound && (p.sound === 'none' || p.sound.done()))) wave = null;
  }
  if (!on) return;
  timer += dt;
  if (!wave && timer >= wait) { timer = 0; wait = RAID.gap[0] + Math.random() * (RAID.gap[1] - RAID.gap[0]); startWave(); }
}

// ?test only (window.__g.raid): whether the raid is on and where its wave is
export const raidState = () => ({ on: raidOn(), timer: +timer.toFixed(1), wait: +wait.toFixed(1),
  wave: wave && { t: +wave.t.toFixed(1), low: wave.low, planes: wave.places.map(p => p.kind[0] + p.group.position.toArray().map(Math.round).join(',')) } });
