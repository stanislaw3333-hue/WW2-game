// Title screens and pause menu: which buttons each shows and what they do. The game opens on the main menu, a desk (ui/desk.js) whose
// ashtray, folder and typewriter are the menu items (DESK_ITEMS: picked with the mouse or the arrow keys); Missions and Settings open
// typewritten paper menus (ui/hud.js draws them and finds the line under the mouse). player/input.js passes keys and clicks here.
// Missions has New game (the missions) and Load game (the saved games, save.js); the save paper (S.pauseMenu 'save') opens over the
// pause screen at a typewriter in the level (player/interact.js).
// The difficulty and the resolution are kept in localStorage; picking another level (or a save of one) reloads the page with ?level=
// (levels/index.js loadLevel) and goes straight into the mission (its briefing, if it has one) or the saved game (autoGo).
import { S, say } from '../core/state.js';
import { DIFFICULTY, RENDER_SCALES, RENDER_SCALE_DEFAULT, TYPEWRITER, SAVE } from '../core/config.js';
import { LOW_H } from '../core/util.js';
import { resize } from '../render/renderer.js';
import { LEVELS, LEVEL, loadLevel } from '../levels/index.js';
import { start, restartLevel, backToMenu } from '../session.js';
import { startAudio, SFX } from '../audio/audio.js';
import { hasBriefing, openBriefing, endBriefing } from './briefing.js';
import { readSaves, slotLabel, saveGame, restore } from '../save.js';

const DIFFS = Object.keys(DIFFICULTY);
const KEY_DIFF = 'cy44.difficulty', KEY_START = 'cy44.menuStart', KEY_RES = 'cy44.renderScale', KEY_LOAD = 'cy44.loadSlot';
try { const d = window.localStorage.getItem(KEY_DIFF); if (DIFFICULTY[d]) S.difficulty = d; } catch { /* no storage: Normal */ }
// render scale (core/config.js RENDER_SCALES): the 3D view's pixel rows per 240-line PS1 row, 0 = the window's full resolution
S.renderScale = RENDER_SCALE_DEFAULT;
try { const r = +window.localStorage.getItem(KEY_RES); if (window.localStorage.getItem(KEY_RES) !== null && RENDER_SCALES.includes(r)) S.renderScale = r; } catch { /* no storage: the default */ }
const resLabel = () => 'Resolution: ' + (S.renderScale ? LOW_H * S.renderScale + ' lines' : 'Full');
S.menuLevel = Math.max(0, LEVELS.findIndex(l => l.data.id === LEVEL.id));
S.menuSel = -1;   // on the desk: nothing picked until the mouse is over an item (or an arrow key is pressed)
let autoGo = false;   // the page was reloaded into a level picked from the menu: start it as soon as the game is up (below)
try { if (window.sessionStorage.getItem(KEY_START)) { window.sessionStorage.removeItem(KEY_START); autoGo = true; } } catch { /* no storage */ }
try {   // a saved game of this level picked before the reload: loaded at once
  const l = window.sessionStorage.getItem(KEY_LOAD);
  if (l !== null) { window.sessionStorage.removeItem(KEY_LOAD); S.loadSlot = +l; autoGo = true; }
} catch { /* no storage */ }
startAudio();   // the menu music: at once in the exe (autoplay allowed, app/main.js), in a browser from the first click or key

// the desk's menu items (ui/desk.js builds them in this order)
export const DESK_ITEMS = [{ id: 'exit', label: 'Exit' }, { id: 'missions', label: 'Missions' }, { id: 'settings', label: 'Settings' }];
// Settings -> Controls: the key list, typed on the paper
export const CONTROL_LINES = ['WASD ........ move', 'Mouse ....... look', 'Shift ....... run', 'C ........... crouch', 'Left click .. fire',
  'Right click . aim', 'R ........... reload', 'V ........... melee', 'F ........... use', 'Q / E ....... lean', '1-4, 0, Wheel weapons', 'Esc ......... pause', 'F11 ......... fullscreen'];
// paper menus: their heading, and the menu Back returns to
export const PAPERS = { missions: { title: 'MISSIONS', back: 'main' }, newgame: { title: 'NEW GAME', back: 'missions' }, load: { title: 'LOAD GAME', back: 'missions' },
  save: { title: 'SAVE GAME', back: null }, settings: { title: 'SETTINGS', back: 'main' }, controls: { title: 'CONTROLS', back: 'settings' } };
const BACK = { id: 'back', label: 'Back' };

// the buttons on screen now, top to bottom: { id, label, on (drawn marked) }
export function menuButtons() {
  if (S.state === 'title') {
    if (S.menu === 'main') return DESK_ITEMS;
    if (S.menu === 'missions') return [{ id: 'newgame', label: 'New game' }, { id: 'load', label: 'Load game' }, BACK];
    if (S.menu === 'newgame') return [...LEVELS.map((l, i) => ({ id: 'mission:' + i, label: l.data.name, on: i === S.menuLevel })), BACK];
    if (S.menu === 'load') return [...readSaves().map((s, i) => ({ id: 'load:' + i, label: slotLabel(s, i), slot: true })), BACK];
    if (S.menu === 'settings') return [
      { id: 'diff', label: 'Difficulty: ' + DIFFICULTY[S.difficulty].name },
      { id: 'res', label: resLabel() },
      { id: 'controls', label: 'Controls' },
      BACK,
    ];
    if (S.menu === 'controls') return [BACK];
    return [];
  }
  if (S.state === 'pause' && S.pauseMenu === 'save' && S.saveAsk >= 0) return [{ id: 'overwrite', label: 'Yes, overwrite', row: 2 }, { id: 'keep', label: 'No', row: 3 }];
  if (S.state === 'pause' && S.pauseMenu === 'save') return [...readSaves().map((s, i) => ({ id: 'save:' + i, label: slotLabel(s, i), slot: true })), BACK];
  if (S.state === 'pause') return [
    { id: 'resume', label: 'Resume' },
    { id: 'reset', label: 'Reset level (R)' },
    { id: 'god', label: 'Godmode: ' + (S.god ? 'ON' : 'OFF') + ' (G)', on: S.god },
    { id: 'res', label: resLabel() },
    { id: 'menu', label: 'Back to menu (M)' },
  ];
  return [];
}

// the picked button (or desk item) moves to i (-1: none); a typewriter key stroke sounds for each new pick (menus: hover, arrow keys)
export function hoverTo(i) {
  if (i !== S.menuSel && i >= 0) SFX.typeKey(TYPEWRITER.menuGain);
  S.menuSel = i;
}

// a mission starts from the title screens: through its briefing when the level has one, else straight in
const beginMission = () => (hasBriefing() ? openBriefing() : start());
const openPaper = m => { S.menu = m; S.menuSel = 0; };
// the save paper closes back into the game
const closeSave = () => { S.pauseMenu = ''; S.saveAsk = -1; start(); };
// write slot i and play on
function saveTo(i) { S.pauseMenu = ''; S.saveAsk = -1; start(); say(saveGame(i) ? 'GAME SAVED' : 'COULD NOT SAVE', SAVE.msgT); }
// a saved game: this level's is loaded at once (the mission starts fresh, then takes the saved state); another level's after a reload
function loadSlot(i) {
  const s = readSaves()[i];
  S.loadSlot = -1;
  if (!s) return;
  if (s.level !== LEVEL.id) { try { window.sessionStorage.setItem(KEY_LOAD, String(i)); } catch { /* opens at the main menu */ } loadLevel(s.level); return; }
  start(); restore(s.state);
}
// after the reload into a picked level (autoGo): the saved game picked before it, or the mission. Once every module has run (the
// level, guns and soldiers are built), not during this module's own import
if (autoGo) setTimeout(() => (S.loadSlot >= 0 ? loadSlot(S.loadSlot) : beginMission()), 0);
function goBack() {
  if (S.state === 'pause') { if (S.saveAsk >= 0) { S.menuSel = S.saveAsk; S.saveAsk = -1; } else if (S.pauseMenu) closeSave(); return; }
  const b = PAPERS[S.menu] && PAPERS[S.menu].back;
  if (!b) return;
  S.menu = b; S.menuSel = b === 'main' ? -1 : 0;
}

// press button `id`; dir = +1 / -1 steps the difficulty and resolution choices (arrow keys), 0 = a click or Enter (steps forward)
export function pressButton(id, dir = 0) {
  SFX.typeKey(TYPEWRITER.menuGain);   // a key stroke for every pick and toggle
  const step = (i, n) => (i + (dir || 1) + n) % n;
  if (id.startsWith('mission:')) {
    S.menuLevel = +id.slice(8);
    const want = LEVELS[S.menuLevel].data.id;
    if (want !== LEVEL.id) { try { window.sessionStorage.setItem(KEY_START, '1'); } catch { /* opens at the main menu */ } loadLevel(want); return; }
    beginMission();
  } else if (id.startsWith('load:')) loadSlot(+id.slice(5));
  else if (id.startsWith('save:')) {   // a used slot asks first
    const i = +id.slice(5);
    if (readSaves()[i]) { S.saveAsk = i; S.menuSel = 1; } else saveTo(i);
  } else if (id === 'overwrite') saveTo(S.saveAsk);
  else if (id === 'keep') goBack();
  else if (id === 'missions' || id === 'newgame' || id === 'load' || id === 'settings' || id === 'controls') openPaper(id);
  else if (id === 'back') goBack();
  else if (id === 'diff') {
    S.difficulty = DIFFS[step(DIFFS.indexOf(S.difficulty), DIFFS.length)];
    try { window.localStorage.setItem(KEY_DIFF, S.difficulty); } catch { /* kept for this page only */ }
  } else if (id === 'res') {
    S.renderScale = RENDER_SCALES[step(Math.max(0, RENDER_SCALES.indexOf(S.renderScale)), RENDER_SCALES.length)];
    try { window.localStorage.setItem(KEY_RES, String(S.renderScale)); } catch { /* kept for this page only */ }
    resize();
  } else if (id === 'exit') window.close();
  else if (id === 'resume') start();
  else if (id === 'reset') restartLevel();
  else if (id === 'god') S.god = !S.god;
  else if (id === 'menu') { backToMenu(); S.menuSel = -1; }
}

// a key in the title screens or the pause menu; true when it was used
export function menuKey(code) {
  if (S.state === 'title') startAudio();
  if (S.state === 'pause' && S.pauseMenu && (code === 'Escape' || code === 'Backspace')) { goBack(); return true; }
  if (S.state === 'title' && S.menu === 'briefing') { if (/^(F\d+|Shift|Control|Alt|Meta)/.test(code)) return false; endBriefing(); return true; }
  if (S.state === 'title' && (code === 'Escape' || code === 'Backspace') && PAPERS[S.menu]) { goBack(); return true; }
  const b = menuButtons();
  if (!b.length) return false;
  const n = b.length, sel = S.menuSel < 0 || S.menuSel >= n ? -1 : S.menuSel;
  const prev = code === 'ArrowUp' || code === 'KeyW' || (S.menu === 'main' && S.state === 'title' && (code === 'ArrowLeft' || code === 'KeyA'));
  const next = code === 'ArrowDown' || code === 'KeyS' || (S.menu === 'main' && S.state === 'title' && (code === 'ArrowRight' || code === 'KeyD'));
  if (prev) hoverTo(sel < 0 ? n - 1 : (sel + n - 1) % n);
  else if (next) hoverTo(sel < 0 ? 0 : (sel + 1) % n);
  else if (code === 'ArrowLeft' || code === 'KeyA' || code === 'ArrowRight' || code === 'KeyD') {
    const id = sel >= 0 ? b[sel].id : '';
    if (id === 'diff' || id === 'res') pressButton(id, code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1);
  } else if (code === 'Enter' || code === 'Space') { if (sel >= 0) pressButton(b[sel].id); }
  else return false;
  return true;
}

// a click in the title screens; i = the index of the button (or desk item) under the mouse (-1: none). True when it was used.
export function menuClick(i) {
  if (S.state !== 'title') return false;
  startAudio();
  if (S.menu === 'briefing') { endBriefing(); return true; }
  const b = menuButtons();
  if (i >= 0 && i < b.length) { S.menuSel = i; pressButton(b[i].id); }
  return true;
}
