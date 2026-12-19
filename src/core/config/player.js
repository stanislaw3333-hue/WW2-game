// Tunables: the player: movement, health, difficulty, melee, use key (F), saved games, pickups.
// Data only, no imports (core/config.js re-exports every file here; import from there).

export const PLAYER = {
  maxHp: 100,
  mouseSens: 0.0023,       // radians per mouse pixel
  adsSensMult: 0.55,       // mouse sensitivity multiplier at full aim-down-sights
  mouseSpike: 250,         // px: a single mouse event bigger than this, and spikeMult times the last one, is dropped
  spikeMult: 5,            //   (Chrome/Electron pointer lock on Windows sometimes reports one huge jump, which whips the view round)
  lockRetry: 1.2,          // s: a refused pointer lock (asked again too soon after Esc let it go; mouse look goes on without it meanwhile) is asked once more after this (session.js)
  walkSpeed: 3.3,          // m/s
  sprintSpeed: 5.4,        // m/s, forward only, not while crouched or aiming
  gravity: 12,             // m/s^2
  regenDelay: 6,           // seconds without damage before health regenerates
  regenRate: 0,            // hp per second (0 = health never comes back on its own)
  // leaning (Q left, E right; player/update.js): the view moves `dist` m to that side, drops `drop` m and tilts `roll` rad, easing in
  // and out on a spring (`ease` 1/s, critically damped). A wall to that side cuts it short (the head kept as far from walls as the body).
  // Soldiers see and aim at the head where it is (enemies/sight.js): leaning out round cover shows them less of the player, and their
  // shots hit x hitMult as often at full lean (a narrower target; showing less of the body round cover counts on top: ENEMY_FIRE.cover). Walking while leaning is at x moveMult; no sprinting
  lean: { dist: 0.55, drop: 0.1, roll: 0.2, ease: 11, hitMult: 0.85, moveMult: 0.7 },
};

// difficulty (main menu, kept between runs: ui/menu.js): dmg multiplies all damage the player takes (enemy rounds, blows and grenade
// blasts, enemies/combat.js hurtPlayer); heal multiplies what a health pickup heals (PICKUPS heal, player/pickup.js). Normal is the game as tuned.
export const DIFFICULTY = {
  easy:   { name: 'Easy',   dmg: 0.6, heal: 1.5 },
  normal: { name: 'Normal', dmg: 1,   heal: 1 },
  hard:   { name: 'Hard',   dmg: 1.5, heal: 0.75 },
  expert: { name: 'Expert', dmg: 1.5, heal: 0.375 },   // as Hard, but health pickups heal half as much
};

// melee (V: player/melee.js; soldiers: enemies/melee.js): the held weapon swung across to the right. windT / hitT / endT = s from the
// start of a swing: wound up to the left, the blow lands, back at the ready (the same timing for the player and the soldiers).
// reach / cone: the player's blow hits the nearest living soldier within reach m and cone rad of straight ahead; dmgFrac of
// ENEMY.maxHp per blow (0.51: two blows kill a soldier at full health). A soldier within enemyReach m with the player within enemyCone rad
// of where he faces swings at him (enemyDmg per blow, before DIFFICULTY), then waits enemyCd s before the next.
export const MELEE = {
  windT: 0.12, hitT: 0.24, endT: 0.62,
  reach: 1.9, cone: 0.7, dmgFrac: 0.51,
  enemyReach: 1.5, enemyCone: 0.5, enemyDmg: 35, enemyCd: [0.9, 1.6],
  hitGain: 0.6,   // level of the punch clip when a blow lands (audio/clips/melee_punch.mp3; a third of the 1.8 it was: "too loud")
  // sneak blow: crouched at least `crouch` (player.crouch 0 standing .. 1; 0: standing too), a blow on a soldier rated maxSkill or
  // below kills him outright when he has not noticed the player and the player is behind him (more than `behind` rad off the way he
  // faces); and, whichever way he faces, for a while after he first notices the player (enemies/combat.js surprise): surpriseT s at
  // rating 1, shorter the higher his rating, none at maxSkill. Not after he was alerted (on edge) first: never caught off guard
  sneak: { crouch: 0, maxSkill: 7, behind: 1.9, surpriseT: 1 },
};

// up / down: m a thing's base may be above / below the player's feet and still be used (a radio on top of another on a table; not the
// floor above or below)
export const INTERACT = { radius: 1.6, facing: 0.3, up: 2.1, down: 1.6, models: { desk_typewriter: { action: 'save', prompt: 'Press F to save game' } } };
export const SAVE = { slots: 10, key: 'cy44.saves', msgT: 2.5 };

// ammo pickup sound (audio/audio.js SFX.ammoPickup): a random part of the pickup clip, and not again within gap s
// Health pickups: imported models placed in a layout (model point) whose name is a key here become pickups (world/pickups.js,
// player/pickup.js). Within radius m of one the player takes it, unless already at full health; it heals heal x PLAYER.maxHp (capped at full)
// and disappears until the level restarts. sound: the clip (audio/clips.js), gain its volume. cross: the white disc with a red cross stuck on it,
// at y (share of the model's height), size m across, on the sides it faces (degrees about the vertical from the model's +Z, its front).
// One standing on something (a crate, a table: its base over raised m above the player's feet) is taken by hand from reach m instead,
// since the crate keeps him further off than radius (the medkit on the crate by the Pak gun could not be reached at 0.9).
export const PICKUPS = {
  radius: 0.9,
  reach: 1.5, raised: 0.4,
  msgT: 2.5,
  // the cross picture: disc and cross colours (RGB, worn and yellowed to sit with the models' textures), bar half width (share of the
  // disc), grime (0..1: how much the colours are mottled and darkened towards the rim)
  crossLook: { disc: [196, 182, 138], red: [126, 38, 26], bar: 0.085, grime: 0.35 },
  pickup_medkit:  { heal: 0.75, msg: 'picked up medkit', sound: 'healPickup', gain: 0.8, cross: { y: 0.78, size: 0.14, sides: [0] } },
  pickup_canteen: { heal: 0.25, msg: 'picked up canteen', sound: 'canteenPickup', gain: 0.8, cross: { y: 0.55, size: 0.075, sides: [0, 180] } },
};
