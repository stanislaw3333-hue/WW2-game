// Title screen, main menu and pause menu: which buttons each shows and what they do. ui/hud.js draws them and finds the one under
// the mouse; player/input.js passes keys and clicks here. The difficulty is kept in localStorage; picking another level reloads
// the page with ?level= (levels/index.js loadLevel) and opens it at a short "press any button" screen (S.menu 'ready').
import { S } from '../core/state.js';
import { DIFFICULTY } from '../core/config.js';
import { LEVELS, LEVEL, loadLevel } from '../levels/index.js';
import { start, restartLevel, backToMenu } from '../session.js';
import { startAudio } from '../audio/audio.js';

const DIFFS = Object.keys(DIFFICULTY);
const KEY_DIFF = 'cy44.difficulty', KEY_START = 'cy44.menuStart';
try { const d = window.localStorage.getItem(KEY_DIFF); if (DIFFICULTY[d]) S.difficulty = d; } catch { /* no storage: Normal */ }
S.menuLevel = Math.max(0, LEVELS.findIndex(l => l.data.id === LEVEL.id));
try { if (window.sessionStorage.getItem(KEY_START)) { window.sessionStorage.removeItem(KEY_START); S.menu = 'ready'; } } catch { /* no storage */ }

// the buttons on screen now, top to bottom: { id, label, on (drawn lit) }
export function menuButtons() {
  if (S.state === 'title' && S.menu === 'main') return [
    { id: 'start', label: 'Start mission' },
    { id: 'level', label: 'Level: ' + LEVELS[S.menuLevel].data.name },
    { id: 'diff', label: 'Difficulty: ' + DIFFICULTY[S.difficulty].name },
    { id: 'exit', label: 'Exit to desktop' },
  ];
  if (S.state === 'pause') return [
    { id: 'resume', label: 'Resume' },
    { id: 'reset', label: 'Reset level (R)' },
    { id: 'god', label: 'Godmode: ' + (S.god ? 'ON' : 'OFF') + ' (G)', on: S.god },
    { id: 'menu', label: 'Back to menu (M)' },
  ];
  return [];
}

// press button `id`; dir = +1 / -1 steps the level and difficulty choices (arrow keys), 0 = a click or Enter (steps forward)
export function pressButton(id, dir = 0) {
  const step = (i, n) => (i + (dir || 1) + n) % n;
  if (id === 'start') {
    const want = LEVELS[S.menuLevel].data.id;
    if (want !== LEVEL.id) { try { window.sessionStorage.setItem(KEY_START, '1'); } catch { /* opens at the title screen */ } loadLevel(want); return; }
    start();
  } else if (id === 'level') S.menuLevel = step(S.menuLevel, LEVELS.length);
  else if (id === 'diff') {
    S.difficulty = DIFFS[step(DIFFS.indexOf(S.difficulty), DIFFS.length)];
    try { window.localStorage.setItem(KEY_DIFF, S.difficulty); } catch { /* kept for this page only */ }
  } else if (id === 'exit') window.close();
  else if (id === 'resume') start();
  else if (id === 'reset') restartLevel();
  else if (id === 'god') S.god = !S.god;
  else if (id === 'menu') { backToMenu(); S.menuSel = 0; }
}

// a key in the title screens or the pause menu; true when it was used
export function menuKey(code) {
  if (S.state === 'title' && S.menu === 'splash') {
    if (/^(F\d+|Shift|Control|Alt|Meta)/.test(code)) return false;
    startAudio(); S.menu = 'main'; S.menuSel = 0; return true;
  }
  if (S.state === 'title' && S.menu === 'ready') { if (/^F\d+/.test(code)) return false; start(); return true; }
  const b = menuButtons();
  if (!b.length) return false;
  if (code === 'ArrowUp' || code === 'KeyW') S.menuSel = (S.menuSel + b.length - 1) % b.length;
  else if (code === 'ArrowDown' || code === 'KeyS') S.menuSel = (S.menuSel + 1) % b.length;
  else if (code === 'ArrowLeft' || code === 'KeyA' || code === 'ArrowRight' || code === 'KeyD') {
    const id = b[S.menuSel % b.length].id;
    if (id === 'level' || id === 'diff') pressButton(id, code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1);
  } else if (code === 'Enter' || code === 'Space') pressButton(b[S.menuSel % b.length].id);
  else return false;
  return true;
}

// a click in the title screens; i = the index of the button under the mouse (-1: none). True when it was used.
export function menuClick(i) {
  if (S.state !== 'title') return false;
  if (S.menu === 'splash') { startAudio(); S.menu = 'main'; S.menuSel = 0; return true; }
  if (S.menu === 'ready') { start(); return true; }
  const b = menuButtons();
  if (i >= 0 && i < b.length) { S.menuSel = i; pressButton(b[i].id); }
  return true;
}
