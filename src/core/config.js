// Tunable numbers in one place. Balance and feel changes should happen here, not in the systems.
// Values are in metres, metres per second, or seconds unless noted. No imports: this file is data only.

// Level-specific data (spawns, enemy placement, navigation, indoor areas, radio, lighting) is NOT here:
// it lives in src/levels/<id>/data.js. This file holds the numbers shared by every level.

export const PLAYER = {
  maxHp: 100,
  mouseSens: 0.0023,       // radians per mouse pixel
  adsSensMult: 0.55,       // mouse sensitivity multiplier at full aim-down-sights
  mouseSpike: 250,         // px: a single mouse event bigger than this, and spikeMult times the last one, is dropped
  spikeMult: 5,            //   (Chrome/Electron pointer lock on Windows sometimes reports one huge jump, which whips the view round)
  walkSpeed: 3.3,          // m/s
  sprintSpeed: 5.4,        // m/s, forward only, not while crouched or aiming
  gravity: 12,             // m/s^2
  regenDelay: 6,           // seconds without damage before health regenerates
  regenRate: 0,            // hp per second (0 = health never comes back on its own)
};

// difficulty (main menu, kept between runs: ui/menu.js): dmg multiplies all damage the player takes (enemy rounds, blows and grenade
// blasts, enemies/combat.js hurtPlayer). Normal is the game as tuned.
export const DIFFICULTY = {
  easy:   { name: 'Easy',   dmg: 0.6 },
  normal: { name: 'Normal', dmg: 1 },
  hard:   { name: 'Hard',   dmg: 1.5 },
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
};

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
  hip: 1.6,                // kick x this from the hip (1 with the sights fully up)
  burstGap: 0.25,          // s without a round that ends a full-auto burst
  snap: 30,                // 1/s: how fast the kick lands
  settle: 4,               // 1/s: how fast the part that does not stay settles back (slower: the kick stays in view a moment longer)
};

export const ENEMY = {
  maxHp: 100,
  headMult: 3,             // damage multiplier by hit part
  bodyMult: 1,
  limbMult: 0.5,            // with ENEMY.maxHp 100 and the Kar98's 55: head 1 hit, torso 2, arms and legs 4 (MP40 and Luger, both 9 mm, 34: 1, 3, 6; StG 44 50: 1, 2, 4 within its falloff range)
  // steel helmets (types with hat 'helmet'): a head hit above helmetFrom (0 = bottom of the head box, 1 = top) glances off with
  // chance helmetGlance and does helmetMult x damage instead of headMult (a Kar98 glance: 55, not a kill). Caps give no protection.
  helmetFrom: 0.5, helmetGlance: 0.65, helmetMult: 1,
  patrolSpeed: 0.7,        // m/s on a patrol route (a relaxed walk)
  chaseSpeed: 3.0,         // m/s moving to a flank point
  strafeSpeed: 0.8,        // m/s sideways while shooting (a side-step: no faster than move.sideMax)
  retreatSpeed: 0.7,       // m/s backing off when the player is within 3.5 m (no faster than move.backMax)
  // he runs only forward (enemies/ai.js): full speed within fwdCone rad of his facing, slowing to a side-step (sideMax m/s) by sideAt
  // rad off it and to backMax m/s straight back. Wanting to go faster than that another way (to cover, after the player) he turns
  // and runs there, gun lowered to runAim, and holds his fire until he faces the player again: he fires only within fireCone rad of
  // his aim, settleT s [min, max] after he has come round onto it
  move: { fwdCone: 0.5, sideAt: 1.0, sideMax: 0.8, backMax: 0.7, runAim: 0.25, fireCone: 0.35, settleT: [0.25, 0.5] },
  sightRange: 45,          // m: line-of-sight checks beyond this are skipped
  alertRadius: 12,         // m: a soldier who spots the player alerts the soldiers this close (they join the fight)
  awareRadius: 30,         // m: ...and makes the ones this close aware (they turn and look toward the player, but hold their ground)
  rangeK98: [10, 17],      // m: distance to the player a rifleman tries to fight from: random in [min, max]
  rangeMP40: [6, 11],      // m: the same for a soldier with an MP40
  rangeLuger: [5, 10],     // m: ...and with a Luger (a pistol: he closes in)
  rangeSTG44: [8, 14],     // m: ...and with a StG 44 (an assault rifle: between the MP40 and the Kar98)
};

// what soldiers hear (enemies/hearing.js). A noise is heard within its radius in metres, or within radius * wallMult when
// there is no line of sight between the soldier and the noise. Hearing makes a soldier aware: he stops, turns toward the
// noise and looks, but only goes on the attack when he sees the player (or a noise is within alertWithin).
export const HEARING = {
  rifle: 16,               // a Kar98 shot
  smg: 12,                 // an MP40 round
  sprint: 4,               // footsteps while sprinting
  walk: 1.5,               // footsteps while walking (crouched: silent)
  reload: 2,               // reloading
  grenade: 30,             // a blast
  // a grenade clattering down (its first touch of the ground): soldiers within nadeLand m hear where it lies, so they can notice it
  // without facing it (enemies/tactics.js checkGrenades, still with their rating's nadeNotice chance); within nadeLandAlert m it alerts them
  nadeLand: 10,
  nadeLandAlert: 6,
  wallMult: 0.5,
  alertWithin: 4,          // m: a noise this close makes him attack even without seeing the player
  awareT: 14,              // s an aware soldier stays on watch after the last noise
  awareFarMult: 1.25,      // an aware soldier notices the player in his view cone this much further out (ENEMY_FIRE.noticeFar)
};

// alerted soldiers' tactics (enemies/tactics.js, enemies/cover.js): cover, peeking, kneeling, flanking and moving up in turns
export const ENEMY_TACTICS = {
  // cover points are made from the level's collision blocks and pillars, `offset` m out from each side, every `spacing` m
  offset: 0.55, spacing: 1.2, minSize: 0.6,
  searchRadius: 14,        // m: cover this far from the soldier is considered
  minPlayerDist: 5,        // m: no cover closer to the player than this
  hideH: 1.1,              // m: eye height that must be hidden from the player (kneeling behind low cover, standing behind high cover is checked at standH)
  standH: 1.6,             // m: standing eye height (shooting over low cover, hiding behind high cover)
  peek: 0.75,              // m: sideways step out from high cover to lean round it and shoot
  hideT: [1.2, 2.6],       // s ducked down in cover between bursts of fire: random in [min, max]
  exposeT: [1.8, 3.4],     // s up and shooting before ducking again
  thinkT: 0.8,             // s between checks that the cover still covers and decisions to move
  noLosAdvanceT: 3.5,      // s without sight of the player before a soldier in the open looks for cover closer to him
  coverNoSightT: 8,        // s in cover without sight of the player before he moves up (cover he can fight from he keeps)
  // with the player in sight he only takes cover within coverWalkMax m, and walks there facing him and shooting (forward at
  // coverWalkSpeed m/s, sideways and back at a side-step, ENEMY.move); further cover he ignores and fights from where he stands
  coverWalkMax: 4, coverWalkSpeed: 1.4,
  holdRange: 1.8,          // x his fighting range (ENEMY.range*): in the open with the player in sight and this close, he holds his spot and shoots; further, he closes in
  closeBreak: 4,           // m: the player this close makes him leave cover and fight in the open
  moveGiveUpT: 4,          // s: a move to cover that takes longer than this is dropped
  // moving up in turns: while one soldier within leapfrogRadius runs to new cover, the others wait their turn and pop up to give covering fire
  leapfrogRadius: 14,
  // flanking: every flankEvery s, if two or more soldiers are fighting, one swings out flankAngle rad round the player
  flankEvery: [9, 15], flankAngle: 1.1, flankMaxT: 18,
  kneelDist: 13,           // m: in the open, a soldier who kneels to shoot (kneelShare of them, decided once each) does so when the player is further than this; closer, everyone stands
  kneelShare: 0.5,
  kneelHitMult: 1.15,      // kneeling steadies his aim
};

// AI rating (enemies/skill.js): every soldier has a skill from 1 (green recruit) to 10 (the most dangerous). It comes from his spawn
// (`skill:` in levels/<id>/data.js, "AI rating" in the level editor), else his type (SOLDIER_TYPES skill, enemies/uniforms.js), else
// `default`. 3 is the plain infantryman the rest of the enemy tunables describe. Numbers are given at the ratings in `at`; a rating
// in between gets the values blended. Behaviours switch on at the ratings in `from`.
//   cone: view cone, degrees (ENEMY_FIRE.coneDeg) · notice: m he notices the player out to (ENEMY_FIRE.noticeFar)
//   react: s from first seeing the player to his first shot · hit: x his hit chance · cap: the most any single aimed shot of his can hit · run: x hit chance on a running player (ENEMY_FIRE.hitPlayerRunning)
//   hideAt: suppression that keeps him down (ENEMY_SUPPRESS.hideAt) · suppTake: x suppression he takes per round · evade: x his grenade reaction time
//   nadeSee: m a landed grenade can be from him for him to notice it · nadeNotice: chance he notices it on each look (a few a second; ENEMY_EVADE)
//   nades: grenades he carries (rounded down; a spawn's own grenades: n wins; none below from.grenades) · nadeEvery: s before he may throw his next one
//   nadeHidden: x ENEMY_GRENADE.hiddenT before he throws to flush the player out · nadeScatter: x ENEMY_GRENADE.scatter (lower = lands closer to the player)
//   expose: x ENEMY_TACTICS.exposeT, how long he stays up shooting from cover · lean: x how far he leans out round high cover
//   rof: x the time between his shots and bursts (ENEMY_FIRE rifleGap, pistolGap, burstPause): lower = he fires more often
export const ENEMY_SKILL = {
  default: 3,
  at: {
    1:  { cone: 70,  notice: 20, react: [1.4, 2.2],   hit: 0.8,  cap: 0.7,  run: 0.6,  hideAt: 0.3,  suppTake: 1.4,  evade: 2.4,  nadeSee: 4,   nadeNotice: 0.12, nades: 0, nadeEvery: 30, nadeHidden: 1.6,  nadeScatter: 1.3,  expose: 1.2,  lean: 1, rof: 1.35 },
    3:  { cone: 90,  notice: 28, react: [0.6, 1.3],   hit: 1.1,  cap: 0.7,  run: 0.7,  hideAt: 0.45, suppTake: 1,    evade: 1.8,  nadeSee: 5.5, nadeNotice: 0.25, nades: 1, nadeEvery: 24, nadeHidden: 1,    nadeScatter: 1,    expose: 1,    lean: 1, rof: 1 },
    5:  { cone: 100, notice: 32, react: [0.5, 1.0],   hit: 1.3,  cap: 0.75, run: 0.7,  hideAt: 0.5,  suppTake: 0.9,  evade: 1.3,  nadeSee: 6.5, nadeNotice: 0.45, nades: 2, nadeEvery: 18, nadeHidden: 0.85, nadeScatter: 0.8,  expose: 0.85, lean: 0.9, rof: 0.85 },
    7:  { cone: 110, notice: 36, react: [0.4, 0.8],   hit: 1.45, cap: 0.8,  run: 0.75, hideAt: 0.6,  suppTake: 0.75, evade: 0.9,  nadeSee: 7.5, nadeNotice: 0.7,  nades: 2, nadeEvery: 13, nadeHidden: 0.7,  nadeScatter: 0.6,  expose: 0.72, lean: 0.8, rof: 0.72 },
    9:  { cone: 120, notice: 40, react: [0.3, 0.6],   hit: 1.7,  cap: 0.86, run: 0.85, hideAt: 0.7,  suppTake: 0.6,  evade: 0.6,  nadeSee: 8.5, nadeNotice: 0.9,  nades: 3, nadeEvery: 9,  nadeHidden: 0.6,  nadeScatter: 0.45, expose: 0.6,  lean: 0.7, rof: 0.6 },
    10: { cone: 130, notice: 45, react: [0.25, 0.45], hit: 1.9,  cap: 0.9,  run: 0.9,  hideAt: 0.85, suppTake: 0.4,  evade: 0.45, nadeSee: 9,   nadeNotice: 1,    nades: 4, nadeEvery: 7,  nadeHidden: 0.5,  nadeScatter: 0.3,  expose: 0.5,  lean: 0.65, rof: 0.52 },
  },
  from: {
    flank: 3,              // can be sent to flank
    grenades: 3,           // throws the grenades his spawn gives him
    peekSwap: 4,           // leans out of high cover from alternate sides, so the player cannot keep his sights on one edge
    coverReload: 4,        // reloads behind cover: tops up a half-empty gun while ducked, and runs for cover to reload in the open
    kick: 4,               // kicks a grenade that lands near him away from his squad (ENEMY_EVADE.kick*)
    kickBack: 6,           // ...or back at the player, when the player stands beyond it
    suppress: 6,          // keeps shooting at where he last saw the player for suppressT s after losing sight (rounds cannot hit)
    rush: 6,               // the player reloading within rushDist of him, while he has seen him in the last 3 s: he charges for rushT s
    hiddenFlank: 8,        // flanks only by routes the player cannot see (no more than hiddenFlankMax of the route in his sight)
    cook: 8,               // cooks his grenades: they burst cookAfter s after landing instead of on the full fuse
    coverFire: 6,          // while a squadmate flanks: covers him with suppressing fire (coverFire* below; enemies/tactics.js updateSquad sets e.covering)
  },
  suppressT: 3.5, suppressRange: 35,
  // covering fire for a flanker: shots and bursts come coverFireGap x as often, he stays up coverFireExpose x as long in cover, and
  // with the player out of sight he keeps firing at where he last saw him for coverFireT s (instead of suppressT)
  coverFireGap: 0.7, coverFireExpose: 1.6, coverFireT: 9,
  rushDist: 22, rushT: 1.8,
  hiddenFlankMax: 0.35,
  cookAfter: [0.5, 0.9],
};

// soldiers' pathfinding (enemies/path.js): a grid over the level bounds marks where a body cannot stand (blocks, pillars, line walls,
// blocked cells and pits at ground height); A* over it finds a way round props, pulled straight from corner to corner
export const ENEMY_PATH = {
  cell: 0.25,              // m: grid square
  clear: 0.3,              // m: a square whose centre is this close to an obstacle is blocked (a 1.2 m doorway leaves 0.6 m open)
  margin: 0.75,            // m: squares this close cost nearCost x as much to cross, so routes keep off walls where there is room
  nearCost: 2.5,
  heurWeight: 1.5,         // A* leans toward the goal this much harder than the true distance: far fewer squares searched, routes a little less than shortest
  maxExpand: 60000,        // A* gives up after this many squares searched
  perFrame: 1,             // routes worked out per frame at most (the rest wait a frame)
  goalMove: 1.5,           // m: the target moving this far from where the route ends makes a new route
  replanT: 2,              // s: a route is redone this often anyway (other soldiers in the way, props placed in edit mode)
  coverDetour: 1.6,        // a cover point he cannot run to straight is still taken if the route there is under this x the straight distance (+ 2 m)
};

// suppression: player rounds passing or striking within `radius` m of a soldier (other than the one hit) pin him down
export const ENEMY_SUPPRESS = {
  radius: 1.4,
  add: 0.35,               // added per round at point-blank (less further out), capped at 1
  decay: 0.4,              // lost per second
  accuracy: 0.6,           // his hit chance is multiplied by 1 - accuracy * suppression
  hideAt: 0.45,            // above this he stays down in cover
};

// grenades landing near a soldier (enemies/tactics.js): a few times a second he may notice a grenade on the ground within his rating's
// nadeSee m (ENEMY_SKILL): it must be inside his view cone and in clear sight, or within `feel` m, and then he notices it with chance
// nadeNotice. Low ratings often miss it or notice late; high ratings see nearly every one. A soldier not yet alerted (no fight on) is
// slower to take it in (unaware). He reacts after react x his rating's evade s, then runs from it or, rated to, kicks it (below).
export const ENEMY_EVADE = {
  feel: 2,                 // m: a grenade this close is noticed even out of sight (heard landing at his feet), still with the nadeNotice chance
  unaware: { see: 0.65, notice: 0.4 },   // not alerted: x nadeSee and x nadeNotice
  safe: 9.5,               // m: he stops running this far from it
  react: [0.3, 0.7],       // s before he reacts, x e.sk.evade
  speed: 3.8,              // m/s
  // kicking it away (rated ENEMY_SKILL.from.kick and up): a grenade at rest on the ground within kickReach m, with at least kickFuse s left,
  // is run to and kicked. Below from.kickBack he just gets rid of it: as far from every soldier as he can (wherever the player is).
  // From kickBack he kicks it at the player when the player is within kickMax m of it, else away leaning toward the player's side.
  // No kick lands within kickSafe m of any soldier (him included) or goes through a wall: with no such kick he runs instead.
  kickReach: 3,            // m
  kickFuse: 1.1,           // s
  kickRest: 1.5,           // m/s: a grenade still moving faster than this is watched until it settles (within kickReach + 1 m), not given up on:
                           // a quick (high rated) soldier sees it while it still rolls, and used to run instead of kicking
  kickSpeed: 4.2,          // m/s running to it
  kickMax: 14,             // m
  kickDist: [8, 10],       // m: how far he kicks it away (and at least this far when he kicks it at the player)
  kickSafe: 7.2,           // m (GRENADE.radius 6.5 + a margin)
  kickFlight: 0.7,         // s: the kick's flight time (a low lofted kick)
  kickT: 0.4,              // s: the leg swing (KICK in enemies/poses.js); the grenade leaves kickAt s into it
  kickAt: 0.16,
};

// enemy deaths (enemies/death.js; the poses are DEATH in enemies/poses.js): chance weights of each fall (spun = spun round onto his
// back; side = over onto his side; knees = drops to his knees, a moment there, then forward onto his face). A fall whose head end
// (fallRoom m) would go through a wall is not picked.
export const ENEMY_DEATH = {
  weights: { back: 3, front: 2.5, spun: 1.5, side: 2.5, knees: 2.5 },
  kneelT: 0.45,            // s dropping to the knees
  kneelHold: 0.9,          // s he stays on his knees before he tips forward
  fallV: 1.1,              // rad/s he starts going over at
  gravity: 8,              // rad/s^2 the fall speeds up by
  fallRoom: 1.8,           // m
  settleT: 0.5,            // s he is still being laid onto the floor after landing (then the pose is left as it is)
  // his gun drops from his hands: thrown out to his side (out m/s, either side, more for a fall onto his face), forward fwd m/s and
  // up `up` m/s, turned `turn` rad at most off its own heading; it lands on its side and bounces once (bounce: share of its speed kept)
  gun: { out: [0.4, 0.9], fwd: 0.35, up: 0.6, turn: 0.6, bounce: 0.22 },
};

// enemy gunfire, shouts and noticing the player (enemies/combat.js, enemies/ai.js)
export const ENEMY_FIRE = {
  noticeFar: 28,           // m: view distance for noticing the player (an aware soldier: x HEARING.awareFarMult)
  coneDeg: 90,             // degrees: full width of the view cone straight ahead of a soldier; outside it he never notices the player by sight (noise still alerts)
  bodySamples: 8,          // points from feet to head tested for sight of the player
  minVisible: 0.2,         // the player is noticed when MORE than this fraction of those points are seen
  shoutCooldown: 1.2,      // s between any two callouts (shared by all soldiers)
  rifleGap: [1.9, 3.2],    // s between Kar98 shots: random in [min, max]
  rifleDmg: [7, 15],       // hp per Kar98 hit: random in [min, max]
  burstGap: 0.09,          // s between MP40 rounds in a burst
  burstPause: [1, 2],      // s pause after an MP40 burst: random in [min, max]
  burstHitMult: 0.4,       // per-round hit chance of an MP40 round relative to an aimed rifle shot
  burstDmg: [3, 6.5],      // hp per MP40 hit
  stgBurstGap: 0.11,       // s between StG 44 rounds in a burst (the rate of its firing clip)
  stgBurstDmg: [4.5, 9],   // hp per StG 44 hit (its bursts are timed and aimed as the MP40's; the 7.92 mm Kurz round hits harder)
  pistolGap: [0.8, 1.5],   // s between Luger shots: random in [min, max] (aimed single shots, quicker than the bolt-action Kar98)
  pistolDmg: [5, 9],       // hp per Luger hit (the MP40's 9 mm round, aimed: a little more than a burst round, less than a rifle hit)
  pistolHitMult: 0.85,     // hit chance of a Luger shot relative to an aimed rifle shot (shorter sight radius)
  // chance that one aimed shot hits: base - dist * falloff, clamped to [min, max], then multiplied by the modifiers that apply
  // (was 0.6, 0.015, 0.12, 0.5: a rating-3 rifleman hit 30% of shots at 20 m, 15% at 30 m)
  hitBase: 0.7, hitFalloff: 0.012, hitMin: 0.18, hitMax: 0.6,
  hitPlayerRunning: 0.7, hitPlayerCrouched: 0.75, hitWhileMoving: 0.6,
  hitPlayerStill: 1.3,     // x against a player standing still (player.move < stillMove); the result is still capped at his rating's cap (ENEMY_SKILL)
  stillMove: 0.15,
  // point blank: within closeDist m every shot is x closeMult more likely to hit, and may go closeCapAdd above his rating's cap (never above closeMax)
  closeDist: 5, closeMult: 1.25, closeCapAdd: 0.1, closeMax: 0.97,
};

// player gunfire (player/shooting.js, player/update.js). Spread is in screen units (1 = the whole view).
export const FIRE = {
  autoCooldown: 0.115,     // s between MP40 rounds (about 520 rpm)
  autoSpreadHip: 0.034, autoSpreadAds: 0.008,   // hip was 0.024
  heatSpread: 1.3,         // extra MP40 spread at full heat (1 + heat * heatSpread)
  heatPerShot: 0.13, heatDecay: 0.9,   // heat 0..1 added per round, and lost per second
  rifleSpreadHip: 0.008,   // Kar98 spread from the hip (was 0.004); 0 when aimed
  rifleCycleT: 1.2,        // s from a Kar98 shot until it can fire again (bolt cycle)
  pistolCooldown: 0.2,     // s between Luger shots (semi-automatic: one shot per click)
  pistolSpreadHip: 0.018, pistolSpreadAds: 0.003,   // hip was 0.012
  pistolToggleT: 0.1,      // s the Luger toggle is up after a shot (it snaps up and back down)
};

// reload timing in seconds from the start of the reload. The viewmodel animation keys in player/update.js are
// timed for these values: change endT and the hand movements will no longer line up.
export const RELOAD = {
  // Kar98 with an empty magazine: the whole stripper clip (refillT = rounds in). With rounds left it loads them one at a time (K98_SINGLE)
  k98: { refillT: 1.35, endT: 2.65 },
  // MP40 and StG 44 (player/update.js, enemies/weaponAnim.js), s from the start of the reload: dropT = the old magazine falls out,
  // riseT = the fresh one goes in (seated at refillT), pullT = the left fist pulls the cocking knob back, chargeT = it lets go and the
  // bolt snaps forward, raiseT = the gun comes back up.
  // MP40: sounds = parts of its reload clip played during the reload, [s into the reload, from s in the clip, length]: the magazine click
  // (clip 0.55-0.65, its knock 0.015 in) as the old magazine comes out and again as the fresh one seats, then the cocking (clip 0.79-1.12:
  // knob pulled back 0.09 in, bolt slamming forward 0.145 in, on chargeT)
  mp40: { dropT: [0.35, 0.8], riseT: [0.9, 1.3], refillT: 1.3, pullT: [1.58, 1.66], chargeT: 1.7, raiseT: [1.95, 2.3], endT: 2.3,
    sounds: [[0.335, 0.55, 0.1], [1.285, 0.55, 0.1], [1.555, 0.79, 0.33]] },
  // Luger: magT = the magazine sound starts (pistol reload 1: out click 0.28 s in, in click 1.05 s in); refillT = the fresh magazine
  // seats (on the in click); cockT = the cocking sound starts (pistol reload 2: toggle pulled up 0.15 s in, snaps shut 0.4 s in)
  luger: { magT: 0.25, refillT: 1.3, cockT: 1.55, endT: 2.3 },
  // StG 44: soundT = its reload clip starts this far in, so the magazine-out click lands as the magazine drops; the cocking handle is
  // heard pulled back at about 1.65 s and slamming forward at 1.83 s (chargeT)
  stg44: { dropT: [0.35, 0.8], riseT: [0.9, 1.3], refillT: 1.28, pullT: [1.6, 1.72], chargeT: 1.83, raiseT: [1.95, 2.3], endT: 2.3, soundT: 0.33 },
};
// Kar98 reload with rounds still in the magazine (player/update.js): the missing rounds are pressed in one at a time, each brought in
// under the palm-down fist. startT = the first round goes in (the bolt is open by then), roundT = s per round; the bolt then goes forward
// (and the second part of the reload sound plays) 0.67 s after the last round's cycle starts. An empty rifle takes the whole clip.
export const K98_SINGLE = { startT: 0.72, roundT: 0.5 };

// the radio fades linearly to silence at this distance in metres (spawn is about 66 m away, so it is silent there)
export const RADIO_RANGE = 25;
// German voices (callouts and conversations) come from the soldier who speaks and are heard only within this
// distance of him, in metres. Every soldier follows the rule, so soldiers added later get it automatically.
// 15.5 m: half the 31 m the first test used, since voices were still heard from the fountain.
export const VOICE_RADIUS = 15.5;
// Junkers Ju87 flyover (effects/flyover.js): a small, near-black Stuka passes high overhead with its propeller sound.
export const FLYOVER = {
  firstPass: 10,       // s of play before the first pass starts
  minWait: 60,         // s from the start of one pass to the start of the next: a random time between minWait and maxWait
  maxWait: 180,
  altitude: 110,       // m above the ground
  speed: 45,           // m/s along the pass
  halfLength: 220,     // m either side of the point overhead: the pass (and its sound) starts and ends this far away
  extra: 200,          // m more on each end where the aircraft is drawn before the sound starts and after the pass ends, so it never pops in or out in view
  scale: 0.5,          // model scale: twice the old 0.25, so the planes read as lower and closer (the bomber inherits it)
  soundGain: 0.6,      // propeller clip level (doubled from 0.3)
  refDist: 10,         // propeller sound: linear falloff from refDist to maxDist, so it is loudest when overhead
  maxDist: 400,
};
// Bomber: the same Ju87 flies the same kind of pass, but its first pass is fixed at 20 s into play, with its own clip
// (effects/flyover.js). Everything else, including the colour and the random gap between later passes, is shared with FLYOVER.
// Bomber: the Junkers Ju52 (models/ju52.json, baked from junkers-ju-52.zip at its real 18.9 m length) flies the pass with
// its own clip; first pass fixed at 20 s into play, then every 2–3 min. Everything else is shared with FLYOVER.
export const BOMBER = { ...FLYOVER, firstPass: 20, minWait: 120, maxWait: 180, soundGain: 1.8 };   // louder than the plane's 0.6 (doubled from 0.9)
export const CHATTER_RADIUS = 40;   // German conversations (chatter.js) are heard within this distance of the speaker, in metres

// weapon table: index 0 = Kar98k, 1 = MP40, 2 = Luger P08, 3 = stielhandgranate, 4 = StG 44. dmg per bullet; fov is the zoomed field of view; auto = fires while held.
// hip/adsY/adsZ are the viewmodel offsets; kz/kr are recoil kick (position/rotation). adsAim: radians the whole gun is turned
// up about the eye at full aim, so the tip of the front sight sits on the screen centre, where the shot goes (the sight
// picture itself is unchanged).
export const WEAPON_DEFS = [
  // reserve: rounds carried at the start; max: the most he can carry besides the loaded ones (Kar98 5 clips, MP40 4 magazines, Luger 4, 2 grenades).
  // Pickups (AMMO_DROP) stop at max.
  { id: 'k98', name: 'KAR 98K', mag: 5, ammo: 5, reserve: 25, max: 25, dmg: 55, auto: false, fov: 36, hip: [0.15, -0.165, -0.40], hipYaw: 0.075, adsY: -0.0305, adsZ: -0.36, adsTilt: 0.008, adsAim: 0, kz: 0.07, kr: 0.1 },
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
];

// ammo dropped by a dead soldier for the weapon he held (player/pickup.js): rounds [min, max] at random, picked up by walking within
// `radius` m of where he fell; what does not fit under the weapon's max stays on him. A small line shows what was taken for msgT s
export const AMMO_DROP = {
  k98: [5, 5],             // one stripper clip
  mp40: [8, 16],
  luger: [3, 8],
  stg44: [8, 15],
  radius: 1.8,
  msgT: 2.5,
};

// ammo pickup sound (audio/audio.js SFX.ammoPickup): a random part of the pickup clip, and not again within gap s
export const AMMO_PICKUP_SOUND = { gain: 0.6, gap: 5 };   // 0.25 was too quiet, 1.2 too loud

// Kar98 reload sound: the clip has two sections with a quiet gap between them. The first section (0 to K98_RELOAD_SPLIT_T s of the clip) plays as the bolt is pulled back; the second (from K98_RELOAD_SPLIT_T) plays when the bolt cocks back, K98_RELOAD_COCK_T s into the reload.
export const K98_RELOAD_SPLIT_T = 0.66;
export const K98_RELOAD_COCK_T = 1.75;
// size of the viewmodel muzzle flash planes (guns.js flashes()); 1.5 = half as big again on top of the previous size
export const FLASH_SIZE = 1.5;
// level of the German death clips (audio.js SFX.death); half the earlier 0.4
export const DEATH_GAIN = 0.2;
export const DEATH_CRY_CHANCE = 0.8;   // chance a killed soldier gives a death cry (a death clip), mid-line or not
// enemy weapon handling, mirroring the player's: magazine size and reload length (s) per weapon. The Kar98 also cycles its bolt after every shot.
export const ENEMY_WEAPON = { k98: { mag: 5, reloadT: 2.65 }, mp40: { mag: 32, reloadT: 2.3 }, luger: { mag: 8, reloadT: 2.3 }, stg44: { mag: 30, reloadT: 2.3 } };
export const ENEMY_HANDLING_GAIN = 0.5 / 3;   // level of enemy bolt (cocking), reload and clip sounds relative to the distance-scaled level; was 0.5, now a third of that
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
  windT: 0.5,              // s the arm takes to rise up and back (slow windup)
  swingT: 0.2,             // s the swing forward takes after the windup: short and sharp, it ends just after the release
  releaseT: 0.62,          // s into the throw animation when the grenade leaves the hand: just as the arm starts to come down (windT + a moment)
  pivot: [0.04, -0.08, 0.42],   // the point the throw turns about: the bottom of the arm, in grenade space (metres; +z is back toward the player)
  raiseAng: 1.25,          // rad the arm is raised about the pivot on the windup
  forwardAng: -0.05,       // rad the arm is lowered below its resting angle at the end of the swing (negative = a little above it)
  releaseOffset: [0.25, -0.15, 0.5],   // where the thrown grenade appears relative to the eye: [right, up, forward] metres, at the throwing hand (was straight ahead and 0.15 down)
  throwT: 1.15,            // s for the whole throw animation
};

// where the enemy's hands sit on each gun, in gun space (metres, muzzle along -z): the player's grip point plus its HAND_OFFSETS offset for each hand.
// The rigged enemies (enemies/rig.js) put their hands on these points with IK every frame: change them freely, no re-bake.
// the old-style officer cap (capModel 'cap2', enemies/rig.js): grown about its own centre by `scale` and moved by (dy, dz) metres
// (+z = forward), so the forehead does not show through the front of the cap
export const CAP2_FIT = { scale: 1.025, dy: 0.003, dz: 0.01 };

// bolt (Kar98, right hand) / cock (MP40 and StG 44, left hand): where his fist goes while he works the bolt after a shot or cocks the
// gun after a reload, at rest (bolt shut, knob forward); it rides with the part (enemies/weaponAnim.js). The knob plus a little toward
// the arm, since the point is his mid palm
export const ENEMY_GRIPS = {
  k98: { R: [0.086, -0.053, 0.185], L: [-0.034, -0.057, -0.22], bolt: [0.052, -0.04, 0.07] },
  mp40: { R: [0.099, -0.1, 0.1], L: [-0.052, -0.133, -0.125], cock: [-0.048, -0.022, -0.14] },
  // Luger: held in the right hand only (L is the left hand's point on the magazine bottom during reload)
  luger: { R: [0.06, -0.075, 0.07], L: [-0.03, -0.14, 0.08] },
  // StG 44: the player's grip points (p + d of HAND_OFFSETS[4]): right hand on the pistol grip, left hand on the magazine
  stg44: { R: [0.099, -0.1, 0.136], L: [-0.052, -0.133, -0.085], cock: [-0.047, 0.018, -0.081] },
};
// enemy grenadiers (spawns with `grenades: n`, enemies/grenadier.js). They throw the same Stielhandgranate as the player (GRENADE above) at a player who is hiding
// between minRange and maxRange (the blast radius is GRENADE.radius, so keep minRange above it). Set `grenades` to 0 on every spawn to turn this off.
// They throw to flush the player out: once he has been out of sight of every alerted soldier for hiddenT s and has not fired
// for quietT s, the nearest soldier with a grenade in range throws one at him. One throw at a time for the whole squad,
// then squadCooldown s before anyone throws again.
export const ENEMY_GRENADE = {
  hiddenT: 2.5,                 // s the player must be out of every alerted soldier's sight
  quietT: 1.5,                  // s since the player last fired or threw
  squadCooldown: 7,            // s after a throw before any soldier may throw again
  minRange: 7, maxRange: 32,    // m from the player (above GRENADE.radius, so he never throws into his own blast)
  firstDelay: 2,                // s after he is alerted (set in combat.js alertEnemy) before his first throw is allowed
  holdT: 0.45, windT: 0.45,     // s with the grenade at the chest, then the arm cocked back
  throwT: 0.35,                 // s in the follow-through after release
  flightSpeed: 12,              // m/s the grenade covers over the ground (sets the flight time to the target)
  flightMin: 0.6, flightMax: 1.6,   // s clamp on the flight time (before the loft)
  // loft: the flight time is x the first of these whose arc clears every wall and cover between him and the player (a longer flight
  // is a higher, steeper lob that drops over cover onto him). No arc clear: he does not throw. 1.35 is already higher than the old flat lob
  lofts: [1.35, 1.8, 2.3],
  lobMax: 2.2,                  // s: no flight longer than this (GRENADE.fuse is 2.6 s: it must land before it bursts)
  arcSteps: 6,                  // straight pieces the arc is checked in
  scatter: 3,                   // m the landing point is off the player, at random (a landing 2 m away costs about 60 hp, 3 m about 50)
  allySafe: 4.5,                // m: he will not throw if another soldier is this close to the player (friendly fire)
  // the throw's body poses (hand positions, timing keys) are STANCES.nade and ANIMS.nade in enemies/poses.js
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
export const GUN_SCALE = [1.265, 1.265, 1.3, 1, 1.265];
// Luger viewmodel toggle (player/update.js lugerToggle): fully open, the rear link is turned `lift` rad up about the frame pin, so the knee
// rises and the rear link, front link and the barrel axis form a triangle; the breechblock slides back as the knee comes up
export const LUGER_TOGGLE = { lift: 1.1 };

// HUD text: one serif face for every on-screen word (first installed family wins).
export const HUD_FONT = 'Garamond, "EB Garamond", "Cormorant Garamond", "Palatino Linotype", "Book Antiqua", Georgia, serif';
export const HUD_DAMAGE_FLASH = 0.5;   // s the compass wedge flashes toward the direction a hit came from
export const HUD_COL = { title: '#d8c42c', text: '#f2eee0', dim: '#c8c0a0', warn: '#d04030' };
export const HUD_RETICLE_ALPHA = 0.4;   // crosshair opacity (1 = solid)

// Kar98 stripper clip (the model's own): how far above its baked position (rounds down in the magazine) it ends when pressed in during reload, in metres
export const K98_CLIP_SEAT_Y = -0.045;   // the baked clip sits above the receiver: pressed in, its lowest round reaches the magazine
// HUD canvas resolution: HUD_RES x the low-res 240-line buffer (2 = 480 lines, PS2-like). Layout stays in 240-line HUD pixels;
// text and shapes are drawn with HUD_RES x the detail, then upscaled nearest-neighbour, so they stay pixelated but less blocky
export const HUD_RES = 2;
export const HUD_TEXT_SHARP = 1.5;     // HUD text edge contrast: 1 = plain antialiasing (softest), higher = crisper edges

// The overhead FLYOVER / BOMBER passes above are unchanged (effects/flyover.js). These are the extra aircraft far off round the map (effects/formation.js):
// silent, slow, and they share the overhead aircraft's models.
export const DISTANT = { altitude: 120, speed: 30, scale: 0.45 };   // altitude m, speed m/s, model scale
// Lanes are straight lines a -> b in metres from the level's flyCenter (levels/<id>/data.js), one on each side of the map, an inner ring and an
// outer ring. Segments stay short of each other's corners, so no two lanes cross and nothing flies over the player.
// Escorted groups (a bomber with a Stuka either side, FLY_GROUP) fly the inner GROUP_LANES round the map, one side after the other; FLY_GROUP.count
// groups, spread evenly round the ring, so they are always on different sides. Single aircraft (FLY_SINGLES) fly the OUTER_LANES, each taking the
// next free one in turn, in a random direction, every minWait..maxWait s. No lane is used by two flights at once.
export const GROUP_LANES = [
  { a: [-330, 400], b: [330, 400] },     // south
  { a: [400, 330], b: [400, -330] },     // east
  { a: [330, -400], b: [-330, -400] },   // north
  { a: [-400, -330], b: [-400, 330] },   // west
];
export const OUTER_LANES = [
  { a: [-300, -540], b: [300, -540] },   // north
  { a: [540, -300], b: [540, 300] },     // east
  { a: [300, 540], b: [-300, 540] },     // south
  { a: [-540, 300], b: [-540, -300] },   // west
];
export const FLY_SINGLES = [
  { kind: 'stuka',  firstPass: 8,  minWait: 25, maxWait: 50 },
  { kind: 'bomber', firstPass: 16, minWait: 40, maxWait: 70 },
  { kind: 'stuka',  firstPass: 24, minWait: 30, maxWait: 55 },
];
export const FLY_GROUP = { sideOff: 16, back: 12, count: 2 };   // m: the two Stukas fly this far to either side of the bomber and this far behind it; count = escorted groups
export const FLY_SPOT = { radius: 150, wait: 5 };     // m / s: no aircraft starts within `radius` of where one left the sky less than `wait` s ago

// the flash in the sky (world/update.js): a lightning-like flash with a distant explosion sound each time
export const SKY_FLASH = { minWait: 4, maxWait: 10, explosionGain: 0.7 };

// distant flak (effects/flak.js, sites in levels/<id>/data.js flak): the guns near the searchlights fire shells that burst below the beams.
// Sound: flak clip every aEvery s, a second variant (the same clip, lower and slower) every bEvery s, heard from a gun site, far away and muffled.
export const FLAK = {
  aEvery: 10, bEvery: 20, soundGain: 0.4, bPlayRate: 0.82, muffleHz: 1400,
  visualMin: 3, visualMax: 7,    // s between one site's bursts of explosions (each site fires on its own)
  groupMin: 3, groupMax: 6,      // small explosions per burst
  gap: 0.16,                     // s between one explosion of a burst and the next
  spread: 5,                     // m: how far the explosions of one burst are scattered round its centre
  burstMinY: 12, burstMaxY: 19,  // m: height of a burst's centre, below the searchlight beam tips (about 20 m up)
  size: 1.75,                    // m: width of an explosion's picture (the fire fills about 40% of it); the sheet is 48 px per frame, chunky on purpose
  smallChance: 0.4, smallScale: 0.5,   // this share of bursts are even smaller, at this fraction of the size (and of the scatter)
  flashT: 1.0,                   // s an explosion plays (the 63-frame Aerial Fire Burst sheet is spread over this)
};
// constant looping battle ambience under everything (audio/audio.js), quiet
export const AMBIENT_DDAY_GAIN = 0.2;

// combat music (audio/music.js drives it, audio/audio.js plays it): over the ambient drone, a harsh distorted guitar chord that comes in
// when the fight starts and grows with it. Intensity 0..1: base with one soldier fighting (alerted, alive, within range m), + perSoldier
// for each one more; it rises with time constant rise s and builds down over fall s once the fight calms. notes = [Hz, soldiers fighting
// before it joins]: a D power chord first, then dissonant notes (minor second, tritone, ...) one by one as more soldiers join.
// drive = distortion strength; tremHz / tremDepth = tremolo picking; droneOpen = Hz the drone's filter opens at full intensity (harsher);
// from moveFrom soldiers the chord moves every barT s through progression (semitones from D). droneGain = the ambient drone's level
// (both lowered 25% from 0.12: "a little quieter overall"; the drone 25% again, to 0.0675)
export const MUSIC = {
  gain: 0.09, droneGain: 0.0675, rise: 1.5, fall: 9, range: 45, base: 0.45, perSoldier: 0.12,
  notes: [[73.42, 1], [110, 1], [146.83, 1], [155.56, 2], [103.83, 3], [174.61, 4], [207.65, 5], [233.08, 6], [77.78, 7]],
  drive: 40, tremHz: 11, tremDepth: 0.4, droneOpen: 900,
  progression: [0, 1, 0, -2], barT: 3.4, moveFrom: 3,
};
