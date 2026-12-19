// Tunable numbers. Balance and feel changes should happen in core/config/*.js, not in the systems.
// Values are in metres, metres per second, or seconds unless noted. Those files are data only (no imports).

// Level-specific data (spawns, enemy placement, navigation, indoor areas, radio, lighting) is NOT here:
// it lives in src/levels/<id>/data.js. This file holds the numbers shared by every level.
//
// The numbers live in core/config/<group>.js (grep for the name, e.g. `export const ENEMY_FIRE`); this file only re-exports them,
// so every system keeps importing from core/config.js.

export * from './config/player.js';      // PLAYER, DIFFICULTY, MELEE, INTERACT, SAVE, PICKUPS
export * from './config/weapons.js';     // AIM_PUNCH, AIM_SWAY, RECOIL, FIRE, HIP_SPREAD, RELOAD, ...
export * from './config/enemy.js';       // ENEMY, HEARING, ENEMY_TACTICS, ENEMY_SKILL, ENEMY_PATH, ENEMY_SUPPRESS, ...
export * from './config/audio.js';       // SOUND_FALL, WHIZ, AMMO_PICKUP_SOUND, AMBIENT_DDAY_GAIN, MUSIC, MENU_MUSIC
export * from './config/world.js';       // FLYOVER, BOMBER, DISTANT, GROUP_LANES, OUTER_LANES, FLY_SINGLES, ...
export * from './config/ui.js';          // HUD_FONT, HUD_DAMAGE_FLASH, HUD_COL, PAPER, HUD_RETICLE_ALPHA, OBJECTIVES, ...
export * from './config/logic.js';       // LOGIC, ITEMS
