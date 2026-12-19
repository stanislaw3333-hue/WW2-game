// Tunables: the player's weapons: aim, recoil, fire, reloads, weapon list, grenades, hand placement, viewmodel sizes.
// Data only, no imports (core/config.js re-exports every file here; import from there).

// the player's aim knocked off by a hit, or by a round cracking past (enemies/combat.js punchAim; applied in player/update.js and player/shooting.js)
export const AIM_PUNCH = {
  pitch: [0.07, 0.12],     // rad the view is knocked up by a full hit (fullAt hp or more); a lighter hit knocks less, down to minScale of it
  yaw: 0.09,               // rad the view is knocked left or right, at most
  fullAt: 12, minScale: 0.4,
  snap: 18,                // 1/s: the knock lands over about a tenth of a second instead of in one frame
  shakeT: 1.8,             // s the aim wobbles after a full hit (it fades out)
  wobble: 0.04,            // rad of wobble at its strongest
  spread: 0.07,            // extra shot spread right after a full hit (screen units, as FIRE), fading with the wobble
  nearMiss: 0.5,           // a round cracking past him: this share of a full hit's knock and wobble (0 = none)
};

// sights drift while aiming (player/update.js): the view wanders slowly, more when tired from sprinting, hurt or walking, less crouched
export const AIM_SWAY = {
  base: 0.006,             // rad of drift standing still, rested and unhurt, sights fully up
  sprint: 2.5,             // drift x (1 + sprint * fatigue): fatigue 0..1 builds while sprinting
  fatigueUp: 0.2, fatigueDown: 0.1,   // fatigue gained per s of sprinting / lost per s otherwise
  hurt: 2,                 // drift x (1 + hurt * share of health lost)
  walk: 0.8,               // drift x (1 + walk * how fast he is moving)
  crouch: 0.5,             // drift x this crouched
};

// recoil the view keeps (player/shooting.js, player/update.js): each shot throws the view up by `up` rad (random in [min, max]) and to
// one side by up to `side`; only the share `keep` (sideways: `keepSide`, default keep) stays, the rest settles back, so every shot needs a little re-aim.
// By calibre: the Kar98's 7.92 mm rifle round kicks hard and straight up; the MP40's 9 mm, from a heavy gun firing from an open bolt, is small
// and mostly side to side (the sideways part mostly settles back, so a burst shakes left and right); the Luger's 9 mm in a light pistol flips up in between.
// The numbers are for aimed fire; from the hip every kick is x hip (lerped by how far the sights are up), and the spread is wider (FIRE.*Hip).
// Full auto loses control the longer the trigger is held: each round without a pause (a gap over burstGap s starts a new burst) raises the
// burst share, 1 at burstFull rounds; up kick x (1 + burstUp * share), side x (1 + burstSide * share), keep and keepSide rise toward
// burstKeep (less settles back, so the muzzle walks away), spread x (1 + burstSpread * share) on top of the heat spread.
export const RECOIL = {
  k98: { up: [0.085, 0.11], side: 0.012, keep: 0.4 },
  mp40: { up: [0.0045, 0.0075], side: 0.02, keep: 0.6, keepSide: 0.3,
    burstFull: 20, burstUp: 2.2, burstSide: 1.5, burstKeep: 0.85, burstSpread: 1 },
  luger: { up: [0.045, 0.06], side: 0.016, keep: 0.35 },
  // StG 44: 7.92 mm Kurz from a gun with a stock in the shoulder: a bit more climb than the MP40, less side to side
  stg44: { up: [0.006, 0.0095], side: 0.016, keep: 0.6, keepSide: 0.3,
    burstFull: 20, burstUp: 2.4, burstSide: 1.4, burstKeep: 0.85, burstSpread: 1 },
  // MG 42 and MG 34 (7.92 mm, belt fed): stronger than the StG 44; x MG.mount.recoil on its bipod, x MG.carry.recoilStand standing with it
  // carried (crouched: x 1). MG 42 kicks harder for its rate
  mg42: { up: [0.007, 0.011], side: 0.024, keep: 0.6, keepSide: 0.35,
    burstFull: 25, burstUp: 2.4, burstSide: 1.8, burstKeep: 0.85, burstSpread: 1 },
  mg34: { up: [0.008, 0.012], side: 0.02, keep: 0.6, keepSide: 0.35,
    burstFull: 18, burstUp: 2.2, burstSide: 1.6, burstKeep: 0.85, burstSpread: 1 },
  hip: 1.6,                // kick x this from the hip (1 with the sights fully up)
  burstGap: 0.25,          // s without a round that ends a full-auto burst
  tap: 6,                  // a full-auto gun's first round after a pause (single shots, tapping) kicks up x this: no near-free single fire
  snap: 30,                // 1/s: how fast the kick lands
  settle: 4,               // 1/s: how fast the part that does not stay settles back (slower: the kick stays in view a moment longer)
};

// player gunfire (player/shooting.js, player/update.js). Spread is in screen units (1 = the whole view).
export const FIRE = {
  autoCooldown: 0.115,     // s between MP40 rounds (about 520 rpm)
  autoSpreadHip: 0.05, autoSpreadAds: 0.008,   // hip: 0.034, then 0.07 (too wide)
  heatSpread: 1.3,         // extra MP40 spread at full heat (1 + heat * heatSpread)
  heatPerShot: 0.13, heatDecay: 0.9,   // heat 0..1 added per round, and lost per second
  rifleSpreadHip: 0.038,   // Kar98 spread from the hip (0.02, then 0.055: too wide); 0 when aimed
  rifleCycleT: 1.2,        // s from a Kar98 shot until it can fire again (bolt cycle)
  pistolCooldown: 0.2,     // s between Luger shots (semi-automatic: one shot per click)
  pistolSpreadHip: 0.032, pistolSpreadAds: 0.003,   // hip: 0.018, then 0.045 (too wide)
  pistolToggleT: 0.1,      // s the Luger toggle is up after a shot (it snaps up and back down)
};
// hip fire (player/shooting.js): the hip spread above (FIRE.*Hip) x (1 + move x how fast he walks (player.move, up to 1) + sprint just
// after a sprint (fading over sprintT s once he stops) + air while jumping or falling - crouch x how far he is crouched), and x first for
// the first shot after firstGap s without firing. All of it fades out as the sights come up (aimed fire is unchanged)
export const HIP_SPREAD = { move: 1.2, sprint: 2, sprintT: 0.7, air: 2.5, crouch: 0.35, first: 0.8, firstGap: 0.6 };

// reload timing in seconds from the start of the reload. The viewmodel animation keys in player/update.js are
// timed for these values: change endT and the hand movements will no longer line up.
export const RELOAD = {
  // Kar98 with an empty magazine: the whole stripper clip (refillT = rounds in). With rounds left it loads them one at a time (K98_SINGLE)
  k98: { refillT: 1.35, endT: 2.65 },
  // MP40 and StG 44 (player/update.js, enemies/weaponAnim.js), s from the start of the reload: dropT = the old magazine falls out,
  // riseT = the fresh one goes in (seated at refillT), pullT = the left fist pulls the cocking knob back, chargeT = it lets go and the
  // bolt snaps forward. The gun's tilt while reloading: RELOAD_POSE.
  // MP40: sounds = parts of its reload clip played during the reload, [s into the reload, from s in the clip, length]: the magazine click
  // (clip 0.55-0.65, its knock 0.015 in) as the old magazine comes out and again as the fresh one seats, then the cocking (clip 0.79-1.12:
  // knob pulled back 0.09 in, bolt slamming forward 0.145 in, on chargeT)
  mp40: { dropT: [0.35, 0.8], riseT: [0.9, 1.3], refillT: 1.3, pullT: [1.58, 1.66], chargeT: 1.7, endT: 2.3,
    sounds: [[0.335, 0.55, 0.1], [1.285, 0.55, 0.1], [1.555, 0.79, 0.33]] },
  // Luger: magT = the magazine sound starts (pistol reload 1: out click 0.28 s in, in click 1.05 s in); refillT = the fresh magazine
  // seats (on the in click); cockT = the cocking sound starts (pistol reload 2: toggle pulled up 0.15 s in, snaps shut 0.4 s in)
  luger: { magT: 0.25, refillT: 1.3, cockT: 1.55, endT: 2.3 },
  // StG 44: soundT = its reload clip starts this far in, so the magazine-out click lands as the magazine drops; the cocking handle is
  // heard pulled back at about 1.65 s and slamming forward at 1.83 s (chargeT)
  stg44: { dropT: [0.35, 0.8], riseT: [0.9, 1.3], refillT: 1.28, pullT: [1.6, 1.72], chargeT: 1.83, endT: 2.3, soundT: 0.33 },
  // MG 42 and MG 34 carried (player/update.js), slower than the StG 44's. The feed cover flips up
  // (coverOpen), the empty belt drum drops off and a full one comes up and hooks on (seated at refillT), the cover slams shut (coverShut),
  // then the right fist pulls the cocking handle back (pullT) and lets it go at chargeT. A gun on its bipod never needs reloading.
  // sounds: parts of the StG 44's reload clip, [s into the reload, from s in the clip, length]: the magazine-out clicks (clip 0-0.29) as the
  // drum drops, a knock (0.5) as the full one is brought up, the magazine going in (0.78-1.08, its seat click 0.95 in) just after refillT, that
  // click again for the cover slamming, and the cocking (clip 1.25 on: handle back 1.32, forward 1.50) so it is back on pullT[0], forward on chargeT
  mg: { coverOpen: [0.2, 0.45], dropT: [0.6, 1.25], riseT: [1.55, 2.15], refillT: 2.15, coverShut: [2.35, 2.45], pullT: [2.8, 2.92], chargeT: 2.98, endT: 3.8,
    sounds: [[0.58, 0, 0.29], [1.55, 0.5, 0.25], [2.08, 0.78, 0.3], [2.43, 0.94, 0.12], [2.73, 1.25, 1.02]] },
};
// Luger, MP40 and StG 44 reloads (player/update.js): the whole gun, hands and all, tips over to the right (roll rad, muzzle down by pitch rad,
// turned yaw rad, dropped dip m) over inT s; as the fresh magazine seats (RELOAD[id].refillT) it is bumped up bump m (bumpPitch rad) over
// bumpT[0] s and falls back over bumpT[1] s while it swings back to the shooting position, which it reaches backBy s before the cocking
// starts (the Luger's cockT, the autos' pullT[0])
export const RELOAD_POSE = { roll: -0.22, pitch: 0.12, yaw: -0.1, dip: 0.03, inT: 0.3, bump: 0.022, bumpPitch: 0.05, bumpT: [0.06, 0.24], backBy: 0.04 };
// Kar98 reload with rounds still in the magazine (player/update.js): the missing rounds are pressed in one at a time, each brought in
// under the palm-down fist. startT = the first round goes in (the bolt is open by then), roundT = s per round; the bolt then goes forward
// (and the second part of the reload sound plays) 0.67 s after the last round's cycle starts. An empty rifle takes the whole clip.
export const K98_SINGLE = { startT: 0.72, roundT: 0.5 };

// weapon table: index 0 = Kar98k, 1 = MP40, 2 = Luger P08, 3 = stielhandgranate, 4 = StG 44, 5 = MG 42, 6 = MG 34, 7 = ray gun (dev). dmg per bullet; fov is the zoomed field of view; auto = fires while held.
// hip/adsY/adsZ are the viewmodel offsets; kz/kr are recoil kick (position/rotation). adsAim: radians the whole gun is turned
// up about the eye at full aim, so the tip of the front sight sits on the screen centre, where the shot goes (the sight
// picture itself is unchanged).
// weapon keys (player/input.js): key code -> WEAPON_DEFS id; the mouse wheel steps through them in this order (weapons not carried skipped)
export const WEAPON_KEYS = { Digit1: 'luger', Digit2: 'k98', Digit3: 'mp40', Digit4: 'stg44', Digit5: 'mg42', Digit6: 'mg34', Digit7: 'raygun', Digit0: 'gren' };
export const WEAPON_DEFS = [
  // reserve: rounds carried at the start; max: the most he can carry besides the loaded ones (Kar98 5 clips, MP40 4 magazines, Luger 4, 2 grenades).
  // Pickups (AMMO_DROP) stop at max.
  { id: 'k98', name: 'KAR 98K', mag: 5, ammo: 5, reserve: 25, max: 25, dmg: 55, auto: false, fov: 36, hip: [0.15, -0.165, -0.40], hipYaw: 0.075, adsY: -0.0305, adsZ: -0.36, adsTilt: 0.002, adsAim: 0, kz: 0.07, kr: 0.1 },   // ADS: the back half sits ~5 mrad below the post tip, which is on the screen centre (tilt 0.008 hid the post, -0.004 put it too high)
  // falloff [near, far, mult]: full damage out to near m, down to mult x at far m and beyond (a 9 mm round loses its punch: no one-round head kills at range)
  { id: 'mp40', name: 'MP 40', mag: 32, ammo: 32, reserve: 128, max: 128, dmg: 34, falloff: [12, 40, 0.55], auto: true, fov: 47, hip: [0.17, -0.14, -0.41], hipYaw: 0.075, adsY: -0.0165, adsZ: -0.26, adsTilt: -0.0014, adsAim: 0, kz: 0.03, kr: 0.03 },
  // index 2 = Luger P08: semi-automatic, the toggle on top snaps up on each shot and stays up on an empty magazine
  { id: 'luger', kind: 'pistol', name: 'LUGER P08', mag: 8, ammo: 8, reserve: 32, max: 32, dmg: 34, auto: false, fov: 50, hip: [0.1, -0.135, -0.5], hipYaw: 0.075, adsY: -0.0175, adsZ: -0.5, adsTilt: 0, adsAim: 0, kz: 0.05, kr: 0.16 },   // held out at arm's length (hip/adsZ -0.5); it stays in place while reloading
  // index 3 = Stielhandgranate. Each throw uses the grenade in hand (mag 1); the next one is readied from reserve. No sights, no direct damage.
  { id: 'gren', kind: 'grenade', name: 'GRENADE', mag: 1, ammo: 1, reserve: 2, max: 2, dmg: 0, auto: false, fov: 62, hip: [0.15, -0.23, -0.52], hipYaw: 0.1, adsY: -0.17, adsZ: -0.38, kz: 0, kr: 0 },
  // index 4 = StG 44: handles as the MP40 (full auto, same magazine swap), with the heavier 7.92 mm Kurz round: two body hits inside 25 m.
  // cooldown: s between rounds (about 545 rpm, the rate of its firing clip; the MP40 uses FIRE.autoCooldown). 4 spare magazines of 30.
  // sights: front post tip 0.059 above the barrel axis (z -0.53, inside a hood whose arch is 0.072 high), rear tangent leaf top 0.069
  // (z -0.09) with a 3 mm notch: adsY/adsTilt (solved through the gun camera) put the post tip on the screen centre and the leaf top
  // 3 mrad below it, so the post and hood show above the leaf
  { id: 'stg44', name: 'STG 44', mag: 30, ammo: 30, reserve: 120, max: 120, dmg: 50, falloff: [25, 70, 0.7], auto: true, cooldown: 0.11, fov: 45, hip: [0.17, -0.15, -0.43], hipYaw: 0.075, adsY: -0.0778, adsZ: -0.28, adsTilt: -0.0251, adsAim: 0, kz: 0.035, kr: 0.035 },
  // index 5 = MG 42, 6 = MG 34 (kind 'mg'): belt-fed machine guns, used on their bipods where a level places one (world/mg.js, player/mg.js:
  // endless rounds, no reload) or taken from there and carried (hold F: a 50-round belt drum loaded and MG.take.reserve more). Carried from
  // the start only where the level's loadout names it (or gives every weapon: no loadout, the test levels). cooldown: s between rounds, the rate of each gun's firing clip (MG 42 about 885 rpm, MG 34 about
  // 520). sights (solved through the gun camera, both models 1:1): the front post tip (0.060 / 0.066 above the bore) on the screen
  // centre, the rear sight's top 10 mrad below it: their back ends tipped down by adsTilt (aimed level, the rear sight hid the post).
  // mount: the viewmodel's place while on the bipod and not aiming (the hip place is for carrying it)
  { id: 'mg42', kind: 'mg', name: 'MG 42', mag: 50, ammo: 50, reserve: 50, max: 100, dmg: 55, falloff: [40, 100, 0.8], auto: true, cooldown: 0.068, fov: 45, hip: [0.16, -0.17, -0.46], hipYaw: 0.06, mount: [0.05, -0.15, -0.42], adsY: -0.0585, adsZ: -0.32, adsTilt: -0.0097, adsAim: 0, kz: 0.025, kr: 0.02 },
  { id: 'mg34', kind: 'mg', name: 'MG 34', mag: 50, ammo: 50, reserve: 50, max: 100, dmg: 55, falloff: [40, 100, 0.8], auto: true, cooldown: 0.116, fov: 45, hip: [0.16, -0.17, -0.46], hipYaw: 0.06, mount: [0.05, -0.15, -0.42], adsY: -0.0651, adsZ: -0.32, adsTilt: -0.008, adsAim: 0, kz: 0.03, kr: 0.025 },
  // index 7 = ray gun (kind 'ray'): a dev weapon, carried only with the level editor's Raygun box (?raygun; dev: never in a loadout).
  // Full auto, endless rounds (no reload, no ammo count), every hit kills (dmg), the round goes exactly to the screen centre (no spread,
  // no recoil); sparks fly from its muzzle (RAYGUN). Held as the Luger (its right hand, HAND_OFFSETS[7])
  { id: 'raygun', kind: 'ray', name: 'RAY GUN', dev: true, endless: true, mag: 1, ammo: 1, reserve: 0, max: 0, dmg: 100000, auto: true, cooldown: 0.1, fov: 50, hip: [0.1, -0.13, -0.45], hipYaw: 0.075, adsY: -0.065, adsZ: -0.42, adsTilt: 0, adsAim: 0, kz: 0.02, kr: 0.04 },
];
// ray gun (WEAPON_DEFS 'raygun', player/shooting.js): each round shoots sparks (effects/sparks.js sparkJet) out of the muzzle toward where
// it struck: n of them, speed m/s, cone (spread, radians), life s, size; hit: sparks where the round struck
export const RAYGUN = { n: 6, speed: [14, 30], cone: 0.12, life: [0.12, 0.3], size: 0.13, hit: 5 };

// machine guns (MG 42, MG 34; WEAPON_DEFS kind 'mg'). A level places one as the imported model of that name (layout model point, picked
// in the editor; MG.guns): the game stands it on its unfolded bipod at the point (y = the top of what it rests on, the point's Height y),
// muzzle the way the editor's turning dot points (the model's +Z: the props are imported muzzle +Z, the MG 42 with turn=-90), tipped so its stock rests on the floor below (if that is no more than rest.maxTilt rad nose up; else
// the stock rests on the same top as the bipod; a point with stock: 'ground', e.g. on a sandbag wall, tips up to rest.groundTilt so its
// stock still reaches the ground behind). F on it: on the
// gun (the view locked behind it, endless rounds); F again: off. Hold F (take.holdT s; a bar fills after take.barAfter s): taken and
// carried, with a loaded drum and take.reserve rounds more, gone from its place until the level restarts. player/mg.js, world/mg.js.
export const MG = {
  // model name -> its weapon. drum: the MG 34 model has no belt drum: the MG 42's (the same 50-round drum, made for the MG 34) hangs on
  // it, moved by this (gun space, m) from its place on the MG 42
  guns: { mg42: { weapon: 'mg42' }, mg34: { weapon: 'mg34', drum: [-0.007, 0, -0.033] } },
  // legs: rad the bipod turns down from folded (105 deg: down and a little forward); spread: rad each leg then turns out to its side
  rest: { maxTilt: 0.6, groundTilt: 1.2, minTilt: -0.15, legs: 1.83, spread: 0.38 },
  // used only from behind: the player at least behind m back from its bipod's feet, within cone rad of straight behind it
  useFrom: { behind: 0.25, cone: 1.0 },
  // taken from its bipod (hold F): a gun he does not carry yet comes with its drum loaded and reserve rounds more (one drum); one he
  // carries already gives the reserve rounds only. WEAPON_DEFS max: at most two spare drums
  take: { holdT: 0.6, barAfter: 0.15, reserve: 50 },
  // a gun on its bipod heats as it fires (player/mg.js; each gun its own; carried, it does not): perShot of the meter a round;
  // after coolDelay s without firing it cools cool a second. Full: overheated, no firing until it has cooled right down (cool x lockCool
  // a second). The HUD meter (ui/hud.js) runs from cold to hot colour as it fills, red and blinking while overheated
  overheat: { perShot: 1 / 70, coolDelay: 0.4, cool: 0.22, lockCool: 0.7, cold: [200, 160, 72], hot: [214, 36, 20] },
  // carried reload (RELOAD.mg; player/update.js): m the cocking handle is pulled back, rad the feed cover flips up
  pull: 0.12, coverOpen: 1.1,
  prompt: 'F: use MG    hold F: take it', promptOn: 'F: leave MG    hold F: take it',
  // on the bipod: the view turns about the bipod's hinge (the eye behind it as on the viewmodel's aimed place); yaw rad either side of
  // the way it was set up, pitchUp / pitchDown rad from level; spread (screen units, as FIRE) from the hip / aimed, wider with heat as
  // the autos (x 1 + heat x heat); recoil x this
  mount: { yaw: 1.05, pitchUp: 0.32, pitchDown: 0.35, spreadHip: 0.009, spreadAds: 0.005, heat: 1.2, recoil: 0.35, sway: 0.3 },
  // carried: spread from the hip / aimed x (stand lerped to 1 by how far he is crouched) x (1 + move x how fast he walks + air in the air):
  // only crouched and still is it any use; the sights drift AIM_SWAY x sway (standing, lerped to swayCrouch crouched), and from the hip
  // too (hipSway share); recoil x recoilStand standing (x 1 crouched); he walks at x speed
  carry: { spreadHip: 0.03, spreadAds: 0.011, stand: 5, move: 3, air: 3, heat: 1.5, sway: 7, swayCrouch: 1.3, hipSway: 0.6, recoilStand: 2.2, speed: 0.85 },
};

// big explosions (a blast `k` of from or more grenades: a planted bomb, ITEMS.blast): the giant explosion clip (gain at the spot,
// level by distance: near m full, half at near + half m, never below min), more fireballs, and the view shaken for quakeT s: full within
// quakeIn m, fading to nothing at quakeOut m (a TNT blast is felt within 50 m); quake: rad of shake at its strongest
export const BIG_BLAST = { from: 2, gain: 1.6, near: 8, half: 30, min: 0.2, quakeT: 1.6, quakeIn: 15, quakeOut: 50, quake: 0.05, balls: 3 };
// Kar98 reload sound: the clip has two sections with a quiet gap between them. The first section (0 to K98_RELOAD_SPLIT_T s of the clip) plays as the bolt is pulled back; the second (from K98_RELOAD_SPLIT_T) plays when the bolt cocks back, K98_RELOAD_COCK_T s into the reload.
export const K98_RELOAD_SPLIT_T = 0.66;
export const K98_RELOAD_COCK_T = 1.75;
// size of the viewmodel muzzle flash planes (guns.js flashes()); 1.5 = half as big again on top of the previous size
export const FLASH_SIZE = 1.5;
export const K98_CLIP_IN_T = 0.75;   // s into the Kar98 reload when the stripper clip goes down into the receiver: the first section plays again here

// thrown grenades: flight, fuse, bounce, and the blast that hurts soldiers and the player
export const GRENADE = {
  fuse: 2.6,               // s from release to detonation
  throwSpeed: 12,          // m/s launch speed along the view direction
  throwLift: 3.6,          // m/s extra upward kick at release
  gravity: 9.8,            // m/s^2
  bounce: 0.35,            // share of speed kept after hitting the ground or a wall
  radius: 6.5,             // m blast radius; damage falls off linearly to zero at the edge
  enemyDmg: 160,           // soldier damage at the centre (100 hp soldiers die close to the blast)
  playerDmg: 90,           // player damage at the centre
  otherFloor: 1.5,         // m: a soldier this far above or below the blast with no clear line to it (a floor between) is not hurt by it
  walled: 0,               // share of the damage that reaches a body (the player's or a soldier's) with a wall or shut door between it and the
                           // blast: no clear line to his middle nor to his head (effects/grenade.js; grenades, not the big blasts of planted charges)
  windT: 0.5,              // s the arm takes to rise up and back (slow windup)
  swingT: 0.2,             // s the swing forward takes after the windup: short and sharp, it ends just after the release
  releaseT: 0.62,          // s into the throw animation when the grenade leaves the hand: just as the arm starts to come down (windT + a moment)
  pivot: [0.04, -0.08, 0.42],   // the point the throw turns about: the bottom of the arm, in grenade space (metres; +z is back toward the player)
  raiseAng: 1.25,          // rad the arm is raised about the pivot on the windup
  forwardAng: -0.05,       // rad the arm is lowered below its resting angle at the end of the swing (negative = a little above it)
  releaseOffset: [0.25, -0.15, 0.5],   // where the thrown grenade appears relative to the eye: [right, up, forward] metres, at the throwing hand (was straight ahead and 0.15 down)
  throwT: 1.15,            // s for the whole throw animation
};

// hand placement on each weapon (index as WEAPON_DEFS; L = left hand, R = right hand), in gun space, metres. Only the hands move; the weapon models stay as they are.
// p = the grip point the hand was baked on (tools/bake_hands.py CFG), d = offset added to it, r = turn about that point as [axis x, y, z, angle in radians].
// bolt / clip / cock are the action hands (fists, one arm each, baked on the part they work): they take the grip hand's place while it works the
// bolt, stripper clip, cocking handle or toggle (player/update.js, player/hands.js); p is the part's point at rest
export const HAND_OFFSETS = [
  // Kar98k: the left arm pose (palm up, elbow bent the other way, fingers slightly curled and together) is baked in k98_hands.json (tools/bake_hands.py CFG poseL).
  // bolt: right fist, palm up, round the bolt knob (k98_bolt_hands.json); clip: right fist, palm down, on the top of the stripper clip as it appears (k98_clip_hands.json)
  { L: { p: [-0.004, -0.052, -0.29], d: [-0.03, -0.005, 0.07], r: [0.2671, 0.0444, -0.9627, 0.8099] }, R: { p: [0.006, -0.058, 0.15], d: [0.08, 0.005, 0.035], r: [-0.853, -0.1351, -0.5042, 0.6088] },
    bolt: { p: [0.037, -0.03, 0.061], d: [0, 0, 0], r: [0, 1, 0, 0] }, clip: { p: [0, 0.059, -0.02], d: [0, 0, 0], r: [0, 1, 0, 0] } },
  // MP40: left hand on the magazine housing; right hand on the grip and trigger. cock: left fist, palm up, round the cocking knob (mp40_cock_hands.json)
  { L: { p: [-0.002, -0.128, -0.156], d: [-0.05, -0.005, 0.031], r: [0, 1, 0, 0] }, R: { p: [0.004, -0.074, 0.066], d: [0.095, -0.026, 0.034], r: [0, 1, 0, 0] },
    cock: { p: [-0.03, -0.013, -0.146], d: [0, 0, 0], r: [0, 1, 0, 0] } },
  // Luger: luger_hands.json (baked on the MP40's grip points, so p is the MP40's; right wrist straight in line with the forearm).
  // Right hand on the grip and trigger; left hand only shows during reload, holding the fresh magazine at its bottom (it rides with the magazine).
  // cock: left hand closed, palm down and tipped toward the gun, over the toggle knobs (luger_cock_hands.json)
  { L: { p: [-0.002, -0.128, -0.156], d: [-0.048, 0.013, 0.226], r: [0, 1, 0, 0] }, R: { p: [0.004, -0.074, 0.066], d: [0.051, -0.051, 0.037], r: [0, 1, 0, 0] },
    cock: { p: [-0.016, 0.012, 0.044], d: [0, 0, 0], r: [0, 1, 0, 0] } },
  // grenade: hand pointing down along the handle, gripping its bottom
  { R: { p: [0.06, -0.02, -0.1], d: [-0.04, -0.025, 0.215], r: [0, 0, -1, 2.7227] } },
  // StG 44: the MP40's hands (mp40_hands.json, so p is the MP40's), tuned on the side views: right hand round the wooden pistol grip,
  // left hand round the top of the magazine. cock: the MP40's cocking fist, moved to the StG 44's cocking handle (knob at -0.029, 0.027, -0.087)
  { L: { p: [-0.002, -0.128, -0.156], d: [-0.05, -0.005, 0.071], r: [0, 1, 0, 0] }, R: { p: [0.004, -0.074, 0.066], d: [0.095, -0.026, 0.07], r: [0, 1, 0, 0] },
    cock: { p: [-0.03, -0.013, -0.146], d: [0.001, 0.04, 0.059], r: [0, 1, 0, 0] } },
  // MG 42: right hand: the MP40's (mp40_hands.json), its grip baked 4.6 cm further back than the MP40's; left hand: the Kar98's, palm up
  // under the belt drum (2 cm in from its middle), close in front of the right (k98_hands.json, the Kar98's turn); it goes down and up with the drum on reload;
  // bolt: the Kar98's bolt fist (k98_bolt_hands.json) round the cocking handle on the right (its baked place: pivots.bolt)
  { L: { p: [-0.004, -0.052, -0.29], d: [-0.039, -0.023, 0.2204], r: [0.2671, 0.0444, -0.9627, 0.8099] }, R: { p: [0.004, -0.074, 0.066], d: [0.095, -0.026, 0.08], r: [0, 1, 0, 0] },
    bolt: { p: [0.037, -0.03, 0.061], d: [0.006, 0.032, -0.179], r: [0, 1, 0, 0] } },
  // MG 34: baked with its grip where the MG 42's is (the same right hand); left under its drum (MG.guns.mg34.drum); bolt fist on the knob at the end of its cocking rod
  { L: { p: [-0.004, -0.052, -0.29], d: [-0.046, -0.023, 0.187], r: [0.2671, 0.0444, -0.9627, 0.8099] }, R: { p: [0.004, -0.074, 0.066], d: [0.095, -0.026, 0.08], r: [0, 1, 0, 0] },
    bolt: { p: [0.037, -0.03, 0.061], d: [0.033, 0.011, -0.062], r: [0, 1, 0, 0] } },
  // ray gun: the Luger's right hand (luger_hands.json, so p is the MP40's) on its grip: the Luger's place, 1.5 cm forward (its grip is
  // as high as the Luger's but further forward: z 0.028-0.075 against 0.04-0.092, measured on the viewmodels)
  { R: { p: [0.004, -0.074, 0.066], d: [0.051, -0.051, 0.022], r: [0, 1, 0, 0] } },
];
// action hands at work (player/update.js): how much of the part's own turn the fist turns with (0 = it only moves with the part,
// 1 = it turns with it as if fixed to it), where the Luger hand goes once the toggle is cocked (gun space, metres) before it is hidden,
// and where the Kar98 clip fist goes for each next round in a single-round reload (from its place over the receiver: right, down, back)
export const HAND_ACTION = { k98BoltTurn: 0.45, lugerToggleTurn: 0.3, lugerAway: [-0.06, -0.25, 0.06], k98Fetch: [0.06, -0.09, 0.07] };

// viewmodel size per weapon (index as WEAPON_DEFS): the gun and everything attached to it are scaled, the hands keep their size so the gun reads bigger in them.
// ADS lines the sights up on the screen centre: adsY = -(front sight height above the barrel axis) * GUN_SCALE (Kar98k 0.025 * 1.265),
// adsTilt = the slope from rear to front sight, adsAim 0. When a gun is scaled, scale adsY with it. MP40 and StG 44 were solved through the gun
// camera: front post tip on the screen centre, rear sight top 3 mrad below it, so the post shows clear of the rear sight (MP40: post tip
// 0.0129 at z -0.44 inside a hood up to 0.0215, rear leaf top 0.0126 at z -0.065 with a 1.75 mm notch).
// Luger 1.3: front sight 0.012 above the barrel axis -> adsY -0.0156; its rear sight (on the toggle) is level with it -> adsTilt 0.
export const GUN_SCALE = [1.265, 1.265, 1.3, 1, 1.265, 1, 1, 1.3];   // the MGs are big enough as they are; the ray gun as the Luger
// Luger viewmodel toggle (player/update.js lugerToggle): fully open, the rear link is turned `lift` rad up about the frame pin, so the knee
// rises and the rear link, front link and the barrel axis form a triangle; the breechblock slides back as the knee comes up
export const LUGER_TOGGLE = { lift: 1.1 };

// Kar98 stripper clip (the model's own): how far above its baked position (rounds down in the magazine) it ends when pressed in during reload, in metres
export const K98_CLIP_SEAT_Y = -0.045;   // the baked clip sits above the receiver: pressed in, its lowest round reaches the magazine
