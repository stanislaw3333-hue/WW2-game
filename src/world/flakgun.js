// A firing flak gun (a layout model point of a FLAK_GUN.guns model with Firing ticked; FLAK_GUN in core/config.js): its mount and its
// barrel baked as two pieces in place (tools/import_model.py whole=1), the barrel with its cradle turned FLAK_GUN.elev degrees up about
// the trunnion. While its crew sits on it (enemies/flakcrew.js sets `manned`) it fires into the sky in slow bursts of a few shots: a muzzle flash
// that lights what stands round it, the logic's pak sound heard from the gun, the barrel kicking back and easing forward.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { S, player, lightDefs, markLoud } from '../core/state.js';
import { FLAK_GUN as FG } from '../core/config.js';
import { playLogicSound, heardFrom } from '../audio/audio.js';
import { soundOpen } from './raygrid.js';
import { makeWorldFlash, randomizeFlash } from '../weapons/guns.js';
import { PROPS } from '../models/props/index.js';
import { placeModel } from './models.js';

const rnd = ([a, b]) => a + Math.random() * (b - a);
export const isFlakGun = name => !!FG.guns[name];
export const flakGuns = [];   // { id, name, def, g, kick, flash, light, muzzle, waitT, left, held, stay, shot, flashT, manned, seat: world {x, y, z}, rot (the barrel along (cos, -sin)), yaw, off: world {x, z} }

// the gun `name` at (x, y, z) turned rot (scale null: the model's default; mud / dark null: the model's own, as set in the editor);
// pid / label: the layout point's id and name (its crew finds it by them); stay: its crew stays on it, alerted or not, until it has
// fired at the level's plane (shot: effects/shootdown.js; enemies/flakcrew.js)
export function placeFlakGun(name, x, y, z, rot = 0, scale = null, mud = null, dark = null, pid = null, label = null, stay = false) {
  const D = FG.guns[name], P = PROPS[name] || {};
  scale ??= P.scale ?? null; mud ??= P.mud ?? null; dark ??= P.dark ?? null;
  const g = placeModel(D.mount, x, y, z, rot, scale, null, mud, 0, 0, dark), b = placeModel(D.barrel, x, y, z, rot, scale, null, mud, 0, 0, dark);
  if (!g || !b) return null;
  // the barrel: its meshes into a recoil group (slides along the barrel) inside a pivot at the trunnion, turned up about z
  const pivot = new THREE.Group(), kick = new THREE.Group();
  pivot.position.set(...D.pivot); pivot.rotation.z = FG.elev * Math.PI / 180; b.add(pivot); pivot.add(kick);
  for (const m of [...b.children]) if (m !== pivot) { kick.add(m); m.position.x -= D.pivot[0]; m.position.y -= D.pivot[1]; m.position.z -= D.pivot[2]; }
  // the muzzle flash, its axis along the barrel (+x)
  const hold = new THREE.Group(); hold.position.set(...D.muzzle); hold.rotation.y = Math.PI / 2; kick.add(hold);
  const flash = makeWorldFlash(hold, 0, 0, FG.flash);
  g.updateMatrixWorld(true); b.updateMatrixWorld(true);
  const muzzle = hold.getWorldPosition(new V3()), seat = g.localToWorld(new V3(...D.seat)), off = g.localToWorld(new V3(...D.off));
  const light = { pos: muzzle.clone(), col: [0, 0, 0] }; lightDefs.push(light);
  const gun = { id: pid, name: label, def: D, g, b, kick, flash, light, muzzle, waitT: rnd(FG.firstGap), left: 0, held: false, stay, shot: false, flashT: 0, k: 0, manned: false,
    seat: { x: seat.x, y: seat.y, z: seat.z }, rot, yaw: rot + D.yaw, off: { x: off.x, z: off.z } };
  flakGuns.push(gun);
  return gun;
}

// one shot: the flash and its light, the barrel's kick, the pak sound from the muzzle
export function fireFlak(f) {
  f.flashT = FG.flashT; f.k = 1;
  randomizeFlash(f.flash);
  markLoud(f.muzzle.x, f.muzzle.z, 'flak');   // soldiers near it hear the player less for a while (enemies/hearing.js)
  const { k, open } = flakHeard(f);
  if (k <= 0) return;
  const play = () => playLogicSound('pak', FG.gain * k, 0, f.muzzle, 0, 0.94 + Math.random() * 0.12);
  if (open < 0.5) heardFrom(f.muzzle, play, FG.wall); else play();
}
// how gun f is heard where the player stands: k = its loudness share (range FG.hear, walls FG.wall), open = the share of the lines from
// the muzzle to his head that are clear. A line counts blocked only when the same line raised FG.wall.over m is blocked too: sound
// carries over what is low (sandbags round a gun, crates, the gun itself), not through or over a building. Trees and walls
// standing in the open block it only partly (world/raygrid.js soundOpen, SOUND_THROUGH in core/config/audio.js)
export function flakHeard(f) {
  const d = Math.hypot(f.muzzle.x - player.x, f.muzzle.z - player.z), [a, b] = FG.hear;   // heard out to a m, gone by b m
  let k = d <= a ? 1 : Math.max(0, (b - d) / (b - a));
  if (k <= 0) return { k: 0, open: 0 };
  const W = FG.wall, n = W.rays, sx = -(player.z - f.muzzle.z) / (d || 1), sz = (player.x - f.muzzle.x) / (d || 1), y = (player.y || 0) + 1.6;
  let open = 0;
  for (let i = 0; i < n; i++) {
    const o = n > 1 ? (i / (n - 1) - 0.5) * 2 * W.spread : 0, x = player.x + sx * o, z = player.z + sz * o;
    open += Math.max(lineOpen(f.muzzle, x, y, z), lineOpen(f.muzzle, x, y, z, W.over));
  }
  open /= n;
  k *= W.gain + (1 - W.gain) * open;
  return { k, open };
}
// how open the line from the muzzle to (x, y, z) is for sound (world/raygrid.js soundOpen; up: both ends raised so many m)
const lineOpen = (m, x, y, z, up = 0) => soundOpen(m.x, m.y + up, m.z, x, y, z, 1);

// every frame: a manned gun counts down to its next shot and fires; the flash, its light and the recoil ease out
export function updateFlakGuns(dt) {
  for (const f of flakGuns) {
    if (!f.g.parent) continue;   // (taken out of the world: a hidden point)
    if (f.manned && !f.held && S.state === 'play' && (f.waitT -= dt) <= 0) {   // (held: the level's shoot-down aims it, effects/shootdown.js)
      if (!(f.left > 0)) f.left = FG.burst[0] + Math.floor(Math.random() * (FG.burst[1] - FG.burst[0] + 1));   // a new burst
      f.waitT = --f.left > 0 ? rnd(FG.shotGap) : rnd(FG.gap);
      fireFlak(f);
    }
    if (!f.manned) { f.waitT = Math.max(f.waitT, FG.firstGap[0]); f.left = 0; }   // (manned again: not at once, a new burst)
    f.flashT -= dt; f.flash.visible = f.flashT > 0;
    const l = f.flashT > 0 ? 1 : 0; f.light.col[0] = 3.2 * l; f.light.col[1] = 2.3 * l; f.light.col[2] = 1.1 * l;
    f.k = Math.max(0, f.k - dt / FG.back);
    f.kick.position.x = -FG.recoil * f.k * f.k;   // back at once, easing forward
  }
}
