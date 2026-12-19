// Shared mutable game state. Scalars that several systems read or write live on S.
import { PLAYER, HEARING_MASK } from './config.js';
// Arrays and objects are shared by reference: mutate them, never reassign the import.
export const S = {
  aiHud: null,             // ?aihud: the AI info overlay shown (true) or hidden (false), P toggles it in play (debug/aihud.js); null: none
  mg: null,                // the machine gun he is on (world/mg.js mounts; player/mg.js), or null
  state: 'title',          // 'title' | 'play' | 'pause' | 'dead' | 'end' (mission over: logic/logic.js) | 'edit' (in-game edit mode, ?edit: debug/edit.js sets S.editFrame)
  endWon: false, endMsg: '',   // 'end': mission complete, or failed and why (the level logic's end action)
  fade: 0, fadeTo: 0, fadeRate: 1,   // black over the screen 0..1 (the level logic's fade action), where it is heading, per s
  useHold: null,           // F held on a thing that takes time (planting a charge): { it: the item, t: s held } (logic/items.js)
  menu: 'main',            // in 'title' (ui/menu.js): 'main' (the desk), 'missions' / 'newgame' / 'load' / 'settings' / 'controls' (paper menus), 'briefing'
  pauseMenu: '',           // in 'pause': '' the pause buttons, 'save' the save paper (opened at a typewriter, player/interact.js)
  saveAsk: -1,             // on the save paper: the used slot being asked about (overwrite it? ui/menu.js), -1 = none
  interact: null,          // the thing the player can use with F now (player/interact.js), or null
  loadSlot: -1,            // a saved game to load once its level has loaded (save.js; ui/menu.js loads it after the reload)
  menuSel: 0,              // the menu or pause button picked with the keyboard or mouse (ui/menu.js)
  menuLevel: 0,            // index into LEVELS of the level picked in the main menu
  difficulty: 'normal',    // DIFFICULTY key (main menu; ui/menu.js keeps it between runs)
  time: 0,
  leaving: false,          // the page is reloading on purpose (?live rebuild): player/input.js skips its "Leave site?" guard
  lastShotT: -99,          // S.time when the player last fired or threw a grenade (enemy grenades wait for a quiet spell)
  kills: 0,                // enemy soldiers down
  message: '', messageT: 0,
  pickMsg: '', pickT: 0,   // small ammo pickup line above the ammo count (player/pickup.js), and the seconds it still shows
  handTune: '',            // ?test hand tuning (debug/handtune.js): the viewmodel hand being tuned ('left', 'right', 'boltHand', ...); an action hand is then drawn at its place
  deadT: 0,
  hintT: -1,
  hideGunT: false,
  lowW: 320,               // HUD and render buffer width (set by resize)
  mdx: 0, mdy: 0,          // mouse movement since the last update
  noLock: false,           // browser refused pointer lock (e.g. the built-in pane): mouse look still works without it
  fireHeld: false, firePressed: false, adsHeld: false,
  meleePressed: false,     // V pressed: swing the held weapon (player/melee.js)
  wantW: -1,               // requested weapon index, -1 = none
  pickW: -1,               // weapon just picked up from a body (player/pickup.js): switched to once the gun is idle, -1 = none
  god: false,              // godmode (pause menu toggle): hits still flash and sound but do no damage
  raygun: false,           // ?raygun (the level editor's Raygun box): the dev ray gun carried and in hand (weapons/guns.js applyLoadout)
  passive: false,          // ?passive (the level editor's Passive box): soldiers never notice the player, so they never attack (enemies/combat.js)
  dmgT: -99, dmgDx: 0, dmgDz: 0,   // last hit: S.time and the offset from the player to where it came from (compass flash)
  quake: 0,   // the view shaken by a big explosion (BIG_BLAST, effects/grenade.js): 0..1, fading
  punchP: 0, punchY: 0, shake: 0,  // aim knocked by a hit (AIM_PUNCH): knock still to land (rad, pitch / yaw), wobble strength 0..1
  recoilP: 0, recoilY: 0, settleP: 0, settleY: 0,   // recoil (RECOIL): kick still to land, and the part still to settle back (rad)
  burstN: 0,               // full-auto rounds fired without a pause (RECOIL.burstGap): control drops as it grows
  fatigue: 0,              // 0..1, built up by sprinting: the sights sway more (AIM_SWAY)
  sprintAgo: 99,           // s since he last sprinted (player/update.js): hip fire spreads wider just after (HIP_SPREAD)
  courtyardReached: false, // the player has stepped into LEVEL.approach.courtyard this run (overhead flyovers start then)
  briefDone: false,        // the mission briefing's narration has finished (ui/briefing.js): its 'press any button' line shows
  debugCam: null,         // ?test only: function(camera) that takes over the camera (debug/posetune.js)
};
export const say = (m, t = 3) => { S.message = m; S.messageT = t; };

export const player = { x: 0, z: 0, y: 0, vy: 0, air: false, yaw: 0, pitch: 0, crouch: 0, lean: 0, leanVel: 0, bob: 0, move: 0, stepAlt: false, hp: PLAYER.maxHp, hurt: 0, lastHit: -99 };   // x, z, yaw are set from the level by world/level.js
export const keys = {};
export const enemies = [];
export const enemyParts = [];   // hit boxes of living soldiers (raycast targets)
export const boxes = [];        // collision: axis-aligned blocks {x0,x1,z0,z1}, optionally only between heights y0..y1 (upper-storey walls, stair sides)
// raised walkable floors (player/collide.js groundAt): flat {x0,x1,z0,z1, y} or a stair ramp {x0,x1,z0,z1, ya, yb, axis: 'x'|'z'}
// rising from ya at the x0 / z0 end to yb at the x1 / z1 end. Ground level (y 0) is everywhere underneath, except in `pits`.
// Optional: poly (+ holes) limits a flat floor to a polygon inside its box; a ramp at any angle is {x0..z1 box, ya, yb, from:[x,z], dir:[dx,dz], len, half}.
export const surfaces = [];
// pits: where the ground (y 0) is cut away, e.g. over a basement: {poly, x0, x1, z0, z1}; a body there stands on `surfaces` only
export const pits = [];
// big areas blocked cell by cell (1 m squares, e.g. the tree lines and fields of the east approach): cells[j * w + i] = 1 blocks x0 + i, z0 + j
export const blockGrid = { x0: 0, z0: 0, w: 0, h: 0, cells: null };
// thin walls along lines {ax, az, bx, bz, r} (r = half thickness): smoothed tree-line edges, fences, the pond bank, layout buildings. Both sides block.
// Optional y0/y1: blocks only bodies at those heights, like a banded box (a stair's open side).
export const segs = [];
export const radioSpots = [];   // radio sets placed in the level {x, y, z} (world/models.js, RADIO_SETS): the radio loop plays from the nearest
export const circles = [];      // collision: round pillars {cx,cz,r}
export const shootables = [];   // meshes bullets can hit
export const lightDefs = [];    // point lights {pos, col}
export const doors = [];         // shut doors of layout buildings (world/doors.js): {id, locked, open, mesh, seg}
export const outDoorways = [];   // doorways in layout buildings' outer walls (world/building.js): {x, z, y, poly, door, ajar}; door: its shut door (null: none)
export const interactables = []; // things the player uses with F (world/layout/build.js from INTERACT): {x, y, z, action, prompt, box?, item?}
// layout points with `use` (level logic: logic/items.js): {id, name, p (the point), x, y, z, use, prompt, hold, fuse, wreck, needs, state, t, uses, spot}
export const items = [];
// radio sets broken by the player (logic/items.js): {x, z}; the radio loop no longer plays from a set within 1.5 m of one (audio/audio.js)
export const radioDead = [];
// loud moments that drown out the player for soldiers near them (enemies/hearing.js earMask, HEARING_MASK): {x, z, kind, until (S.time)}.
// markLoud(x, z, kind): one now (a flak gun's shot, a round from a soldier's machine gun), heard over for HEARING_MASK[kind].hold s
export const loudSpots = [];
export function markLoud(x, z, kind) {
  for (let i = loudSpots.length - 1; i >= 0; i--) if (loudSpots[i].until <= S.time) loudSpots.splice(i, 1);
  const near = loudSpots.find(l => l.kind === kind && Math.abs(l.x - x) < 0.5 && Math.abs(l.z - z) < 0.5);   // (the same gun again: one spot, held longer)
  const until = S.time + HEARING_MASK[kind].hold;
  if (near) near.until = until; else loudSpots.push({ x, z, kind, until });
}
// hand-built gates the level logic opens and closes by name (a level's data.js `gates`, built by its own code): {name, x, z (its middle: where its sound comes from), open, set(open)}
export const gates = [];
