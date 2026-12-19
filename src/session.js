// Session flow: starting or restarting a run, and the pointer lock that captures the mouse.
import { PLAYER, LOGIC } from './core/config.js';
import { LEVEL } from './levels/index.js';
import { S, say, player, enemies } from './core/state.js';
import { canvas } from './render/renderer.js';
import { startAudio } from './audio/audio.js';
import { resetSoldiers } from './enemies/soldiers.js';
import { gun, applyLoadout } from './weapons/guns.js';
import { clearGrenades } from './effects/grenade.js';
import { resetGrenadeSquad } from './enemies/grenadier.js';
import { resetPickups } from './world/pickups.js';
import { resetMG } from './player/mg.js';
import { resetDoors } from './world/doors.js';
import { startTypewriter, stopTypewriter } from './ui/typewriter.js';
import { resetObjectives, startObjectives } from './objectives.js';
import { resetLogic } from './logic/logic.js';
import { lastSave, restore, clearCheckpoint } from './save.js';

// ?at=x,z,yaw[,y]: a test start (the level editor's Play here): runs start and restart there instead of at the level's start
export const testSpawn = (() => {
  const a = new URLSearchParams(location.search).get('at'); if (!a) return null;
  const [x, z, yaw = 0, y = 0] = a.split(',').map(Number);
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z, yaw: Number.isFinite(yaw) ? yaw : 0, y: Number.isFinite(y) ? y : 0 } : null;
})();

// fresh: a mission starting over (from the title, after dying, a level reset): its location line is typed again (ui/typewriter.js).
// After dying the run goes back to this level's latest save (save.js), or starts over when there is none.
export function start(fresh = false) {
  startAudio();
  let died = false;
  if (S.state === 'dead') { if (S.deadT < 1.2) return; resetGame(); fresh = died = true; }
  if (S.state === 'end') {   // mission over (the level logic's end action): complete -> the main menu; failed -> as after dying
    if (S.deadT < LOGIC.clickT) return;
    if (S.endWon) { backToMenu(); return; }
    resetGame(); fresh = died = true;
  }
  if (S.state === 'title') fresh = true;
  // (the first run from the title has had no reset). The location line only for a run from the level's own start: not from a test start
  // (?at=, the editor's Play here); a save loaded below stops it again (save.js restore)
  if (fresh) { resetLogic(); if (testSpawn) stopTypewriter(); else startTypewriter(); startObjectives(); }
  if (fresh && !died) clearCheckpoint(LEVEL.id);   // a new run: the last run's checkpoint (level logic) is gone
  S.pauseMenu = ''; S.saveAsk = -1;
  S.state = 'play';
  const last = died ? lastSave(LEVEL.id) : null;
  if (last) { restore(last.state); say('LAST SAVE LOADED', 2.5); }
  // if the browser refuses pointer lock, S.noLock turns on and mouse look uses raw movement instead; not when it was refused only for
  // want of a click or key (a mission started straight after the page loaded, ui/menu.js): the first click then locks the mouse
  const gesture = !navigator.userActivation || navigator.userActivation.isActive;
  lockMouse(gesture);
}
// The browser refuses a new lock for about a second after Esc let the last one go (pause, then Resume straight away): mouse look then
// goes on at once without the lock (S.noLock: raw movement, no click needed), and it asks again after PLAYER.lockRetry s (the click's
// user activation still holds) and at the next click in play (player/input.js). The lock, once it comes, takes over (pointerlockchange).
// The cursor is hidden while playing either way (game.js)
export function lockMouse(gesture = true, retry = true) {
  const fail = () => {
    if (gesture) S.noLock = true;
    if (retry) setTimeout(() => { if (S.state === 'play' && !document.pointerLockElement) lockMouse(gesture, false); }, PLAYER.lockRetry * 1000);
  };
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(fail); } catch { fail(); }
}
// reset the whole level from the pause screen and carry on playing
export function restartLevel() {
  resetGame();
  start(true);
}
// pause menu "Back to menu": the level is reset at once, so Start mission begins a fresh run
export function backToMenu() {
  resetGame(true);
  S.state = 'title'; S.menu = 'main'; S.pauseMenu = ''; S.fireHeld = S.adsHeld = false;
  if (document.exitPointerLock) document.exitPointerLock();
}
function resetGame(quiet = false) {
  const sp = testSpawn || { ...LEVEL.spawn, y: 0 };
  Object.assign(player, { x: sp.x, z: sp.z, y: sp.y, vy: 0, air: false, yaw: sp.yaw, pitch: 0, hp: PLAYER.maxHp, hurt: 0, lastHit: -99, lean: 0, leanVel: 0 });
  applyLoadout(LEVEL.loadout || null);
  S.pickT = 0; resetObjectives(); resetLogic();
  gun.state = 'idle'; gun.t = 0; gun.cool = 0; gun.kick = 0; gun.camKick = 0; gun.thrown = false;
  clearGrenades(); resetGrenadeSquad(); resetPickups(); resetDoors(); resetMG();
  resetSoldiers(); S.kills = 0; S.courtyardReached = false; S.punchP = S.punchY = S.shake = S.quake = S.recoilP = S.recoilY = S.settleP = S.settleY = S.fatigue = 0;
  for (const e of enemies) { e.g.position.set(e.x, 0, e.z); e.g.rotation.y = e.yaw; }
  if (quiet) S.messageT = 0; else say('TRY AGAIN', 2.5);
}
applyLoadout(LEVEL.loadout || null);   // the first run from the title starts without a reset
