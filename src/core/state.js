// Shared mutable game state. Scalars that several systems read or write live on S.
import { PLAYER } from './config.js';
// Arrays and objects are shared by reference: mutate them, never reassign the import.
export const S = {
  state: 'title',          // 'title' | 'play' | 'pause' | 'dead'
  time: 0,
  lastShotT: -99,          // S.time when the player last fired or threw a grenade (enemy grenades wait for a quiet spell)
  kills: 0,                // enemy soldiers down
  message: '', messageT: 0,
  deadT: 0,
  hintT: -1,
  hideGunT: false,
  lowW: 320,               // HUD and render buffer width (set by resize)
  mdx: 0, mdy: 0,          // mouse movement since the last update
  noLock: false,           // browser refused pointer lock (e.g. the built-in pane): mouse look still works without it
  fireHeld: false, firePressed: false, adsHeld: false,
  wantW: -1,               // requested weapon index, -1 = none
  god: false,              // godmode (pause menu toggle): hits still flash and sound but do no damage
  dmgT: -99, dmgDx: 0, dmgDz: 0,   // last hit: S.time and the offset from the player to where it came from (compass flash)
  courtyardReached: false, // the player has stepped into LEVEL.approach.courtyard this run (overhead flyovers start then)
  debugCam: null,         // ?test only: function(camera) that takes over the camera (debug/posetune.js)
};
export const say = (m, t = 3) => { S.message = m; S.messageT = t; };

export const player = { x: 0, z: 0, y: 0, vy: 0, air: false, yaw: 0, pitch: 0, crouch: 0, bob: 0, move: 0, stepAlt: false, hp: PLAYER.maxHp, hurt: 0, lastHit: -99 };   // x, z, yaw are set from the level by world/level.js
export const keys = {};
export const enemies = [];
export const enemyParts = [];   // hit boxes of living soldiers (raycast targets)
export const boxes = [];        // collision: axis-aligned blocks {x0,x1,z0,z1}, optionally only between heights y0..y1 (upper-storey walls, stair sides)
// raised walkable floors (player/collide.js groundAt): flat {x0,x1,z0,z1, y} or a stair ramp {x0,x1,z0,z1, ya, yb, axis: 'x'|'z'}
// rising from ya at the x0 / z0 end to yb at the x1 / z1 end. Ground level (y 0) is everywhere underneath.
export const surfaces = [];
// big areas blocked cell by cell (1 m squares, e.g. the tree lines and fields of the east approach): cells[j * w + i] = 1 blocks x0 + i, z0 + j
export const blockGrid = { x0: 0, z0: 0, w: 0, h: 0, cells: null };
// thin walls along lines {ax, az, bx, bz, r} (r = half thickness): smoothed tree-line edges, fences, the pond bank. Both sides block.
export const segs = [];
export const circles = [];      // collision: round pillars {cx,cz,r}
export const shootables = [];   // meshes bullets can hit
export const lightDefs = [];    // point lights {pos, col}
