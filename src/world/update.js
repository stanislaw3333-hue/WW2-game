// Per-frame world update: soldiers, practice targets, debris, light flicker and the nearest-light selection, water and sky.
import { clamp, lerp, V3, inArea, sstep } from '../core/util.js';
import { S, lightDefs, player, outDoorways } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { camera } from '../render/renderer.js';
import { worldL, gunL } from '../render/renderer.js';
import { M } from '../render/materials.js';
import { glows } from './geo.js';
const _gd = new V3();
import { sky } from './level.js';
import { updateSearchlights } from '../effects/searchlight.js';
import { updateSpotlights } from './spotlight.js';
import { updateFlakGuns } from './flakgun.js';
import { updateEnemies } from '../enemies/ai.js';
import { updateMusic } from '../audio/music.js';
import { updateParticles } from '../effects/fx.js';
import { updateSparks } from '../effects/sparks.js';
import { updateGrenades } from '../effects/grenade.js';
import { updateFlyover } from '../effects/flyover.js';
import { SFX, setSirenOutdoors, setIndoors, setBackgroundLevel, setBackgroundMix, playDistantExplosion } from '../audio/audio.js';
import { SOUND_FOCUS } from './layout/kinds.js';
import { SKY_FLASH, INDOOR_MUFFLE } from '../core/config.js';
import { pointInPoly, nearestOnLine } from './layout/curve.js';
import { updateFlak } from '../effects/flak.js';
import { gun } from '../weapons/guns.js';

let skyFlash = 0, nextRumble = 6;
const fwd = new V3();
const near = [], byDist = (p, q) => p.d - q.d;   // the lights nearest the camera, re-sorted each frame without a new array
const buildingAt = (x, z) => LEVEL.indoors.find(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) || null;   // the indoors box a spot is in

// inside a building: how far an open doorway in its outer wall near him lets the outside in (0 none .. 1 as outdoors; INDOOR_MUFFLE.door).
// Layout buildings' doorways (outDoorways, world/building.js), and the open doorways a hand-built one lists on its indoors box (doors)
function openToOutside(box) {
  const D = INDOOR_MUFFLE.door;
  let best = 0;
  const by = (x, z, y, k) => {
    if (Math.abs(player.y - y) > D.up) return;
    const d = Math.hypot(player.x - x, player.z - z);
    if (d < D.far) best = Math.max(best, (1 - sstep(D.near, D.far, d)) * k);
  };
  for (const o of outDoorways) {
    if (o.door && (!o.door.open || o.door.closing) || !pointInPoly(player.x, player.z, o.poly)) continue;
    by(o.x, o.z, o.y, o.ajar ? D.ajar : 1);
  }
  for (const o of box.doors || []) by(o.x, o.z, o.y || 0, 1);
  return best;
}

// each background sound's level where the player stands, from the level's sound focus areas (SOUND_FOCUS): full inside one, falling off
// over its fade m outside its edge to its quiet share, times its dB level for that sound; the loudest focus wins. Title screens: full
const mix = {};
function focusMix(F) {
  const w = F.map(f => {
    const d = pointInPoly(player.x, player.z, f.line) ? 0 : nearestOnLine(player.x, player.z, f.line).d;
    return f.quiet + (1 - f.quiet) * Math.max(0, 1 - d / f.fade);
  });
  for (const k in SOUND_FOCUS.sounds) mix[k] = S.state === 'title' ? 1 : Math.max(...F.map((f, i) => w[i] * 10 ** ((f.db[k] || 0) / 20)));
  return mix;
}

export function updateWorld(dt) {
  const box = buildingAt(player.x, player.z), open = box ? openToOutside(box) : 0;
  setSirenOutdoors(box ? open : 1);
  setIndoors(S.state !== 'title' ? box : null, buildingAt, open);   // sounds from outside his building muffled while he is in one, less near an open doorway out
  const A = LEVEL.approach, F = LEVEL.soundFoci;
  if (F && F.length) { setBackgroundLevel(1); setBackgroundMix(focusMix(F)); }   // (the level's sound focus areas)
  else {
    for (const k in SOUND_FOCUS.sounds) mix[k] = 1;
    setBackgroundMix(mix);
    if (A && A.fadeX0 !== undefined) {   // (no focus drawn: the old east-west fade of the approach)
      const t = Math.max(0, Math.min(1, (A.fadeX0 - player.x) / (A.fadeX0 - A.fadeX1)));
      setBackgroundLevel(S.state === 'title' ? 1 : A.quiet + (1 - A.quiet) * t);
    } else setBackgroundLevel(1);
  }
  if (A && S.state === 'play' && inArea(A.courtyard, player.x, player.z)) S.courtyardReached = true;
  updateEnemies(dt);
  updateMusic(dt);
  updateParticles(dt, camera); updateSparks(dt);
  updateGrenades(dt);
  updateFlyover(dt);
  for (const g of glows) {
    g.quaternion.copy(camera.quaternion);
    if (g.userData.back) g.position.copy(g.userData.base).addScaledVector(_gd.subVectors(g.userData.base, camera.position).normalize(), g.userData.back);
  }
  // lights: flicker + muzzle flash
  lightDefs.forEach((l, i) => { l.f = 1 + Math.sin(S.time * 11 + i * 7) * 0.05 + Math.sin(S.time * 23.7 + i * 3) * 0.04; l.d = l.pos.distanceTo(camera.position); });
  near.length = 0; for (const l of lightDefs) near.push(l);   // lightDefs keeps its order (the flicker phase is by index)
  near.sort(byDist);
  const d5 = near[4] ? near[4].d : 1e9;
  for (let i = 0; i < 4; i++) {
    const l = near[i];
    if (!l) { worldL.uLCol.value[i].set(0, 0, 0); continue; }
    const f = l.f * clamp((d5 - l.d) / 5, 0, 1);
    worldL.uLPos.value[i].copy(l.pos); worldL.uLCol.value[i].set(l.col[0] * f, l.col[1] * f, l.col[2] * f);
  }
  const fl = gun.flash > 0 ? 1 : 0;
  camera.getWorldDirection(fwd);
  worldL.uLPos.value[4].copy(camera.position).addScaledVector(fwd, 1.2);
  worldL.uLCol.value[4].set(2.6 * fl, 2.0 * fl, 1.1 * fl);
  // gun lighting from environment
  let er = worldL.uAmbient.value.x * 1.5, eg = worldL.uAmbient.value.y * 1.5, eb = worldL.uAmbient.value.z * 1.5;
  lightDefs.forEach(l => { const at = Math.pow(Math.max(1 - l.d / 16, 0), 2) * 0.55 * l.f; er += l.col[0] * at; eg += l.col[1] * at; eb += l.col[2] * at; });
  { const lum = (er + eg + eb) / 3; er = lerp(er, lum, 0.55) + 0.06; eg = lerp(eg, lum, 0.55) + 0.06; eb = lerp(eb, lum, 0.55) + 0.06; }
  gunL.uAmbient.value.set(er * 0.75 + fl * 1.2, eg * 0.75 + fl * 0.9, eb * 0.75 + fl * 0.5);
  gunL.uSunCol.value.set(er * 0.9, eg * 0.9, eb * 0.9);
  // water + sky
  M.water.uniforms.uUvOff.value.set(S.time * 0.03, Math.sin(S.time * 0.5) * 0.05);
  nextRumble -= dt;
  if (nextRumble <= 0) { nextRumble = SKY_FLASH.minWait + Math.random() * (SKY_FLASH.maxWait - SKY_FLASH.minWait); skyFlash = 1; if (S.state === 'play' && !playDistantExplosion(SKY_FLASH.explosionGain)) SFX.rumble(); }
  skyFlash = Math.max(0, skyFlash - dt * 2.2);
  const sf = 1 + skyFlash * skyFlash * (0.5 + 0.5 * Math.sin(S.time * 40)) * 0.9;
  M.sky.uniforms.uTint.value.set(sf, sf * 0.94, sf * 0.85);
  sky.position.copy(camera.position);
  updateSearchlights(S.time);
  updateSpotlights(S.time);
  updateFlakGuns(dt);
  updateFlak(dt);
}
