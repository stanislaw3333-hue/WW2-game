// Session flow: starting or restarting a run, and the pointer lock that captures the mouse.
import { PLAYER } from './core/config.js';
import { LEVEL } from './levels/index.js';
import { S, say, player, enemies } from './core/state.js';
import { canvas } from './render/renderer.js';
import { startAudio } from './audio/audio.js';
import { resetEnemy, refreshEnemyParts } from './enemies/soldiers.js';
import { WEAPONS, gun } from './weapons/guns.js';
import { clearGrenades } from './effects/grenade.js';
import { resetGrenadeSquad } from './enemies/grenadier.js';

export function start() {
  startAudio();
  if (S.state === 'dead') { if (S.deadT < 1.2) return; resetGame(); }
  S.state = 'play';
  // if the browser refuses pointer lock, S.noLock turns on and mouse look uses raw movement instead
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { S.noLock = true; }); } catch { S.noLock = true; }
}
// reset the whole level from the pause screen and carry on playing
export function restartLevel() {
  resetGame();
  start();
}
// pause menu "Back to menu": the level is reset at once, so Start mission begins a fresh run
export function backToMenu() {
  resetGame(true);
  S.state = 'title'; S.menu = 'main'; S.fireHeld = S.adsHeld = false;
  if (document.exitPointerLock) document.exitPointerLock();
}
function resetGame(quiet = false) {
  Object.assign(player, { x: LEVEL.spawn.x, z: LEVEL.spawn.z, y: 0, vy: 0, air: false, yaw: LEVEL.spawn.yaw, pitch: 0, hp: PLAYER.maxHp, hurt: 0, lastHit: -99 });
  for (const w of WEAPONS) { w.ammo = w.mag; w.reserve = w.max; }
  S.pickT = 0;
  gun.state = 'idle'; gun.t = 0; gun.cool = 0; gun.kick = 0; gun.camKick = 0; gun.thrown = false;
  clearGrenades(); resetGrenadeSquad();
  enemies.forEach(resetEnemy); refreshEnemyParts(); S.kills = 0; S.courtyardReached = false; S.punchP = S.punchY = S.shake = S.recoilP = S.recoilY = S.settleP = S.settleY = S.fatigue = 0;
  for (const e of enemies) { e.g.position.set(e.x, 0, e.z); e.g.rotation.y = e.yaw; }
  if (quiet) S.messageT = 0; else say('TRY AGAIN', 2.5);
}
