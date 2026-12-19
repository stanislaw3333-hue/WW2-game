// Keyboard and mouse: title and pause menus (ui/menu.js), weapon switching, fire and aim buttons, and pointer lock.
import { TEST } from '../core/util.js';
import { S, keys } from '../core/state.js';
import { PLAYER, WEAPON_KEYS } from '../core/config.js';
import { gun, nextOwned, WEAPONS } from '../weapons/guns.js';
import { tryReload } from './shooting.js';
import { useInteract } from './interact.js';
import { start, restartLevel, backToMenu, lockMouse } from '../session.js';
import { menuButtonAt } from '../ui/hud.js';
import { menuKey, menuClick, menuButtons, pressButton, hoverTo } from '../ui/menu.js';

// Browser shortcuts the game's keys collide with: Ctrl is crouch, so Ctrl+R (reload), Ctrl+S, Ctrl+D, Ctrl+F, Ctrl+P, Ctrl+1-5 (tabs) ...
// and Alt (menu bar), F1/F3/F5/F7 would fire mid-fight. Swallow them outside text fields. A few the browser keeps for itself
// (Ctrl+W close tab, Ctrl+T, Ctrl+N) can't be stopped by a page: in a browser, beforeunload below asks "Leave site?" instead.
const typing = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
const BROWSER_KEYS = new Set(['F1', 'F3', 'F5', 'F6', 'F7', 'AltLeft', 'AltRight']);
addEventListener('keydown', e => {
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if ((e.ctrlKey || e.altKey || e.metaKey || BROWSER_KEYS.has(e.code)) && !typing(e.target)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (S.state === 'title') { menuKey(e.code); return; }
  if ((S.state === 'dead' || S.state === 'end') && (e.code === 'Enter' || e.code === 'Space')) start();
  else if (S.state === 'pause' && S.pauseMenu) menuKey(e.code);   // the save paper: only its keys
  else if (S.state === 'pause' && e.code === 'KeyR') restartLevel();
  else if (S.state === 'pause' && e.code === 'KeyG') S.god = !S.god;
  else if (S.state === 'pause' && e.code === 'KeyM') { backToMenu(); S.menuSel = -1; }
  else if (S.state === 'pause' && e.code === 'KeyP') start();
  else if (S.state === 'pause') menuKey(e.code);
  else if (S.state === 'play' && e.code === 'KeyR') tryReload();
  else if (S.state === 'play' && e.code === 'KeyV') S.meleePressed = true;
  else if (S.state === 'play' && e.code === 'KeyF') useInteract();   // (Q and E lean: player/update.js reads them held)
  else if (S.state === 'play' && WEAPON_KEYS[e.code]) S.wantW = WEAPONS.findIndex(w => w.id === WEAPON_KEYS[e.code]);   // 1 Luger, 2 Kar98, 3 MP40, 4 StG 44, 0 grenade
  else if (S.state === 'play' && e.code === 'KeyP' && S.aiHud !== null) S.aiHud = !S.aiHud;   // (?aihud: P shows / hides the AI info; Esc pauses)
  else if (S.state === 'play' && (e.code === 'KeyP' || e.code === 'Escape')) { S.state = 'pause'; S.menuSel = 0; document.exitPointerLock && document.exitPointerLock(); }
});
addEventListener('keyup', e => { keys[e.code] = false; if ((e.code === 'AltLeft' || e.code === 'AltRight') && !typing(e.target)) e.preventDefault(); });   // a lone Alt release focuses the menu bar
// in a browser, a game in progress asks before the page goes (Ctrl+W, Ctrl+R the page could not catch, a stray click on reload).
// Not in the exe (file://: Electron would silently refuse to close the window) and not for the ?live rebuild reload (S.leaving).
if (location.protocol !== 'file:') addEventListener('beforeunload', e => {
  if (S.leaving || (S.state !== 'play' && S.state !== 'pause')) return;
  e.preventDefault(); e.returnValue = '';
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; S.fireHeld = S.adsHeld = false; });
let lastMv = 0;
addEventListener('mousemove', e => {
  if (S.state === 'title' || S.state === 'pause') {   // hover picks a button (on the desk, leaving an item un-picks it)
    const i = menuButtonAt(e.clientX, e.clientY);
    if (i >= 0 || (S.state === 'title' && S.menu === 'main')) hoverTo(i);   // a typewriter key stroke on each new pick
    return;
  }
  if (!(document.pointerLockElement || S.noLock) || (S.state !== 'play' && S.state !== 'edit')) return;
  const m = Math.max(Math.abs(e.movementX), Math.abs(e.movementY));
  if (m > PLAYER.mouseSpike && m > lastMv * PLAYER.spikeMult) { lastMv = m; return; }   // a lone bogus jump: drop it (a sustained fast flick passes from the next event)
  lastMv = m; S.mdx += e.movementX; S.mdy += e.movementY;
});
addEventListener('mousedown', e => {
  if (S.state === 'edit') return;   // debug/edit.js handles the mouse while editing
  if (S.state === 'title') { menuClick(menuButtonAt(e.clientX, e.clientY)); return; }
  if (S.state === 'pause') {
    const i = menuButtonAt(e.clientX, e.clientY), b = menuButtons();
    if (i >= 0) pressButton(b[i].id); else start();   // a click off the buttons resumes
    return;
  }
  if (S.state !== 'play') { start(); return; }
  if (!document.pointerLockElement && !S.noLock && !TEST) { start(); return; }
  if (!document.pointerLockElement && S.noLock && !TEST) lockMouse(true, false);   // playing without the lock (refused on Resume): this click takes it
  if (e.button === 0) { S.fireHeld = true; S.firePressed = true; }
  if (e.button === 2) S.adsHeld = true;
});
addEventListener('mouseup', e => { if (e.button === 0) S.fireHeld = false; if (e.button === 2) S.adsHeld = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (S.state === 'play' && e.deltaY) S.wantW = nextOwned(S.wantW >= 0 ? S.wantW : gun.w, e.deltaY > 0 ? 1 : -1); }, { passive: true });   // down: next, up: back
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) S.noLock = false;   // locked after all (session.js lockMouse): mouse look from the lock again
  else if (S.state === 'play') { S.state = 'pause'; S.menuSel = 0; }
});
