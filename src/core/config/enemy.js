// Tunables: soldiers: stats, hearing, tactics, AI rating, paths, suppression, dodging, range, death, fire, drops, grips, grenades, voices, radio.
// Data only, no imports (core/config.js re-exports every file here; import from there).

export const ENEMY = {
  maxHp: 100,
  headMult: 3,             // damage multiplier by hit part
  bodyMult: 1,
  limbMult: 0.5,            // with ENEMY.maxHp 100 and the Kar98's 55: head 1 hit, torso 2, arms and legs 4 (MP40 and Luger, both 9 mm, 34: 1, 3, 6; StG 44 50: 1, 2, 4 within its falloff range)
  // steel helmets (types with hat 'helmet'): only small-calibre rounds (helmetStops: weapon ids, the 9 mm MP40 and Luger) can glance off.
  // Such a head hit above helmetFrom (0 = bottom of the head box, 1 = top) glances with chance helmetGlance (about a third of all head
  // hits) and does helmetMult x damage instead of a kill (an MP40 glance: 34). Rifle rounds (Kar98, StG 44) go through. Caps give no protection.
  // headKill: every head hit that does not glance kills outright, whatever the range falloff or the weapon's damage.
  // sneakHeadKill: a soldier who has not noticed the player (not alert) gets no glance: a sneak head shot always kills.
  helmetFrom: 0.5, helmetGlance: 0.65, helmetMult: 1, helmetStops: ['mp40', 'luger'], headKill: true, sneakHeadKill: true,
  // a glance knocks the helmet off (enemies/helmet.js), with chance `chance`: it flies back along the shot (back m/s) and up (up m/s),
  // tumbling (spin rad/s), bounces once (bounce x its speed) and lies on its rim, or upside down `upsideDown` of the time.
  // It lands with the grenade's landing sound at gain x its loudness (the bounce after: x bounceGain more).
  // Bare-headed after that, his next head hit kills.
  helmetOff: { chance: 0.5, back: [1.2, 2.2], up: [1.8, 2.8], spin: [8, 16], bounce: 0.3, upsideDown: 0.5, gain: 0.45, bounceGain: 0.4 },
  patrolSpeed: 0.7,        // m/s on a patrol route (a relaxed walk)
  routeWalk: 1.3,          // m/s along a level-logic route at pace walk (enemies/route.js: reinforcements on their way)
  routeRun: 3.4,           // m/s along it at pace run
  routeStall: 4,           // s: a route point he gets no nearer to for this long counts as reached (blocked, or taken by another man)
  gotoSpread: 1.2,         // m: soldiers sent to one marker (goto) stand round it this far apart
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
  spreadWalls: 0.25,       // x both radii when a wall stands between them (soldiers inside a building do not join a fight outside)
  rangeK98: [12, 20],      // m: distance to the player a rifleman tries to fight from: random in [min, max]
  rangeMP40: [5, 9],       // m: the same for a soldier with an MP40 (he moves up)
  rangeLuger: [4, 8],      // m: ...and with a Luger (a pistol: he closes in, when alone: ENEMY_RANGE.lugerGroup)
  rangeSTG44: [8, 13],     // m: ...and with a StG 44 (an assault rifle: between the MP40 and the Kar98)
  rangeMG: [13, 22],       // m: ...and with an MG 42 / MG 34 (a machine gunner keeps his distance and holds it)
  // a hit he survives knocks him back this far (m, by hit part; less kneeling), away from the shot, over t s (quick at first);
  // his planted feet then step to catch up (enemies/gait.js), so it reads as a stagger
  stagger: { head: 0.14, body: 0.2, arm: 0.1, leg: 0.08, t: 0.16 },
  doorReach: 1.1,          // m: a shut door (not locked) this close ahead of him, he opens as he walks up to it (enemies/ai.js)
  stairSpeed: 2.2,         // m/s: the fastest he goes on a flight of stairs (running up or down; walking is slower anyway)
  fall: 12,                // m/s^2: falling off a floor's edge (as PLAYER.gravity)
  ledge: 0.35,             // m: the most the floor may drop in one step (a stair tread going down); a step that drops more (the side of a
                           //   stair flight, a stairwell, a floor's edge) he never takes: he walks along the edge instead (ai.js stepTo)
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
  wallMult: 0.25,          // x the earshot of an unalerted soldier when a wall stands between him and the noise
  // blasts carry further through walls: x blastWalls instead; a big one (BIG_BLAST: TNT) is heard bigHear x as far as a grenade
  blastWalls: 0.6, bigHear: 2.5,
  alertWithin: 4,          // m: a noise this close makes him attack even without seeing the player
  awareT: 14,              // s an aware soldier stays on watch after the last noise
  awareFarMult: 1.25,      // an aware soldier notices the player in his view cone this much further out (ENEMY_FIRE.noticeFar)
  // a soldier's rating (ENEMY_SKILL) scales every earshot above: x skillHear[0] at rating 1 up to x skillHear[1] at rating 10
  skillHear: [0.75, 1.4],
  // sneaking (crouched steps): soldiers rated crouchFrom and up hear them within crouch m (x skillHear); it only makes them aware
  crouch: 1.2, crouchFrom: 7,
  touch: 0.85,             // m between centres: the player brushing against a soldier not yet alerted (even crouched) alerts him
};
// loud things round a soldier make him hear the player less (enemies/hearing.js earMask): each cuts his earshot (every HEARING radius,
// and an alerted soldier's listening for the player) by up to cut (0.6: he hears within 40% of the usual distance). They multiply, but
// never below floor. A spot sound: the full cut at it (out to full m), falling off to nothing at r m:
//   flak: a firing flak gun (world/flakgun.js), for hold s after each shot; mg: a soldier firing a machine gun (enemies/combat.js), hold
//   s after each round; radio: a playing radio set (the sets the radio loop plays from); engine: a running engine (nothing runs one
//   yet: a looping engine sound would call markLoud(x, z, 'engine') while it runs, core/state.js)
// blast: a blast within r x its radius leaves a soldier it does not kill half-deaf for t s (the plane crash too: it alerts nobody),
//   the cut easing off over the last fade s
// level-wide and subtle, each x that background sound's level at the soldier's spot from the level's sound focus areas (SOUND_FOCUS:
//   full in the focus, falling off away from it, as the player hears it), outdoors only: raid: while an air raid is on (RAID.flag; its
//   aircraft sound); siren: the air siren
// chat: a soldier talking with a comrade (enemies/chatter.js) hears this much less
export const HEARING_MASK = {
  flak: { r: 30, full: 12, cut: 0.95, hold: 2.5 },   // the gun's crew and anyone within 12 m hears at 5%
  mg: { r: 12, cut: 0.55, hold: 1.2 },
  radio: { r: 8, cut: 0.3 },
  engine: { r: 14, cut: 0.4, hold: 0.5 },
  blast: { r: 2.5, cut: 0.7, t: 5, fade: 2 },
  raid: 0.12, siren: 0.08,
  chat: 0.35,
  floor: 0.05,
};

// alerted soldiers' tactics (enemies/tactics.js, enemies/cover.js): cover, peeking, kneeling, flanking and moving up in turns
export const ENEMY_TACTICS = {
  // cover points are made from the level's collision blocks and pillars, `offset` m out from each side, every `spacing` m
  offset: 0.55, spacing: 1.2, minSize: 0.6,
  searchRadius: 14,        // m: cover this far from the soldier is considered
  minPlayerDist: 5,        // m: no cover closer to the player than this
  // body points that must be hidden from the player, [height over his floor, m to his side, m forward toward the player]: ducked
  // behind low cover (DUCK in poses.js: folded over, his head about 0.8 m up and forward) and standing behind high cover (READY).
  // Several points, so a fence or a cart with gaps is no cover. (A point must stay 0.3 m off the cover: rays start 0.3 m out)
  hideKneel: [[0.86, 0, 0.2], [0.68, 0.22, 0.1], [0.68, -0.22, 0.1], [0.4, 0, 0], [0.18, 0.2, 0], [0.18, -0.2, 0]],
  hideStand: [[1.72, 0, 0], [1.35, 0.24, 0], [1.35, -0.24, 0], [0.95, 0, 0], [0.45, 0.2, 0], [0.45, -0.2, 0]],
  // his eye kneeling, half-crouched (CROUCH) and standing: over low cover he shoots from the lowest that sees over it (rated lowAim)
  eyes: { kneel: 1.2, crouch: 1.4, stand: 1.6, duck: 0.85 },   // (duck: right down behind low cover, DUCK; blind fire ducks part way)
  standH: 1.6,             // m: standing eye height (seeing round high cover)
  // peeking round high cover: his head moves leanEye m sideways leaning out fully (LEAN in poses.js). He steps out sideways no further
  // than his leaned head needs to see past the edge (the first of peekSteps m that does, + his rating's peekOut), so mostly his head,
  // shoulder and gun show. Rated peekLow, he leans out kneeling peekLowChance of the time where that sees too (the player cannot hold
  // his sights at one height)
  leanEye: 0.25,
  peekMargin: 0.15,        // m: the peek spot is found with his head this much less far out than it goes, so he sees clear of the edge
  peekSteps: [0.12, 0.25, 0.38, 0.52, 0.66, 0.8],
  peekLowChance: 0.4,
  duckBack: 0.15,          // m he sits back from his cover point while ducked behind low cover (folded over, his head comes forward)
  // blind fire round high cover (rated blindSide): a little leaned out, the gun pushed out past the edge one-handed (BLIND_SIDE in
  // poses.js), head turned away and kept in. The gun, blindSideOut m to the side of where he stands, must clear the edge toward where he
  // last saw the player
  blindSideOut: 0.4,
  // where he stands for it, from where he last saw the player: in from his peek spot until his head (blindHide: [m to his right, height]
  // in the BLIND_SIDE pose) cannot be seen, then out until his upper arm (blindShow) can: a little of him always shows, never his head.
  // blindSideStep m at a time (in: as far as his cover point; out: up to blindSideMax)
  blindSideStep: 0.06, blindSideMax: 0.36, blindShow: [0.33, 1.27],
  blindHide: [[0.2, 1.7, 0.08], [0.14, 1.52, 0.08]],   // the top and side of his head in the pose, [m to his right, height, m forward]: none may be seen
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
  blindRaise: [0, 0.1, 0.2],   // m he can hold the gun higher than blindH over taller low cover (the lowest that clears; BLIND.y + this)
  blindDuck: 0.8,          // share of the full duck (DUCK) he keeps while blind firing over the top: arms up, he cannot fold right down, so a little of him shows
  blindClear: 0.2,         // m the gun must clear the cover by (tested this much lower), so it shows over the top, not level with it
  blindH: 1.35,            // m: his muzzle's height held up over low cover for blind fire (BLIND in enemies/poses.js: 1.37); the cover must be lower toward the player
};

// What an alerted soldier knows of where the player is (enemies/know.js). With the player in sight he knows exactly; out of sight he
// works from what he last saw (carried forward by his rating's predict), what squadmates who see the player call out, and the
// shots and footsteps he hears. Cover, chasing, flanking and grenades all aim at that belief, not at the player himself.
// When he reaches the believed spot without finding the player he searches round it.
export const ENEMY_KNOW = {
  shareEvery: 0.6,         // s between squad call-outs: a soldier who sees the player tells the others in earshot where he is
  shareRadius: 26,         // m a call-out carries (x shareWalls through walls), x (0.8 + 0.04 x the caller's rating)
  shareWalls: 0.55,
  combatHear: 3,           // alerted soldiers hear the player's shots and steps this many times further than HEARING (they listen for him)
  hearWalls: 0.5,          // x that earshot with a wall in between (a shot carries through a building; HEARING.wallMult is for the unalerted)
  hearGap: 0.3,            // s: one heard update per soldier at most this often
  maxSpeed: 6.5,           // m/s: the most player motion he will read from two sightings
  arrive: 3,               // m from the believed spot, out of sight of the player and with nothing newer than staleT s: he searches
  staleT: 1.2,
  searchR: [4, 11],        // m: the first search spot is within searchR[0] of the believed spot; each next one reaches further, to searchR[1] (x his search)
  searchGrow: 1.6,
  searchSpeed: 2.1,        // m/s between search spots (x his search), gun up
  searchAhead: 0.6,        // share of search spots a soldier who saw where the player was heading picks on that side (the rest at random)
  lookT: [1.4, 2.8],       // s he stands at a search spot looking round (÷ his search), sweeping lookSweep rad each way
  lookSweep: 0.9,
  moveGiveUpT: 7,          // s: a search spot he cannot reach in this long is dropped for another
  // a route's atEnd search (enemies/route.js seekStep): not alerted, he looks for the player round the route's end, spot after spot
  seekR: [5, 13],          // m: as searchR, round the route's end; after seekSpots spots he starts again close in
  seekSpots: 6,
  seekSpeed: 1.6,          // m/s between spots (x his search), gun at the ready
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
//   nadeRange: x ENEMY_GRENADE.maxRange, how far from the player he will throw (low ratings throw short, and scatter more)
//   expose: x ENEMY_TACTICS.exposeT, how long he stays up shooting from cover · peekOut: m he steps out round high cover past what
//   his leaned head needs to see (a recruit shows his body, an elite only his head and gun)
//   rof: x the time between his shots and bursts (ENEMY_FIRE rifleGap, pistolGap, burstPause): lower = he fires more often
//   warm: s he must keep the player in sight before his aim is fully settled (from ENEMY_FIRE.warmFrom x his hit chance at first sight)
//   predict: s he carries the player's last seen motion forward when he loses sight (where he will be, not where he was; ENEMY_KNOW)
//   hearErr: m of error per 10 m on where he places a shot or footsteps he hears in the fight · push: x ENEMY_TACTICS.coverNoSightT, how
//   long he stays in cover without sight before he moves up · search: x his searching pace and reach, and ÷ how long he looks round
//   blindHit: x his aimed hit chance for a round fired blind (over or round cover, not looking): a recruit's go anywhere, an elite's
//   still find you now and then (only while you are within 3 m of where he last saw you; ENEMY_FIRE.blindHitMult is the fallback)
export const ENEMY_SKILL = {
  default: 3,
  at: {
    1:  { cone: 70,  notice: 20, react: [1.4, 2.2],   hit: 0.8,  cap: 0.7,  run: 0.6,  hideAt: 0.3,  suppTake: 1.4,  evade: 2.4,  nadeSee: 4,   nadeNotice: 0.12, nades: 0, nadeEvery: 30, nadeHidden: 1.6,  nadeScatter: 2.2, nadeRange: 0.45,  expose: 1.2,  peekOut: 0.35, rof: 1.35, warm: 3, predict: 0, hearErr: 3, push: 1.6, search: 0.7, blindHit: 0.1 },
    3:  { cone: 90,  notice: 28, react: [0.6, 1.3],   hit: 1.1,  cap: 0.7,  run: 0.7,  hideAt: 0.45, suppTake: 1,    evade: 1.8,  nadeSee: 5.5, nadeNotice: 0.25, nades: 1, nadeEvery: 24, nadeHidden: 1,    nadeScatter: 1.8, nadeRange: 0.55,    expose: 1,    peekOut: 0.22, rof: 1, warm: 2.2, predict: 0.4, hearErr: 2.2, push: 1, search: 1, blindHit: 0.15 },
    5:  { cone: 100, notice: 32, react: [0.5, 1.0],   hit: 1.3,  cap: 0.75, run: 0.7,  hideAt: 0.5,  suppTake: 0.9,  evade: 1.3,  nadeSee: 6.5, nadeNotice: 0.45, nades: 2, nadeEvery: 18, nadeHidden: 0.85, nadeScatter: 1.2, nadeRange: 0.7,  expose: 0.85, peekOut: 0.14, rof: 0.85, warm: 1.7, predict: 0.7, hearErr: 1.6, push: 0.9, search: 1.1, blindHit: 0.2 },
    7:  { cone: 110, notice: 36, react: [0.4, 0.8],   hit: 1.45, cap: 0.8,  run: 0.75, hideAt: 0.6,  suppTake: 0.75, evade: 0.9,  nadeSee: 7.5, nadeNotice: 0.7,  nades: 2, nadeEvery: 13, nadeHidden: 0.7,  nadeScatter: 0.75, nadeRange: 0.85,  expose: 0.72, peekOut: 0.08, rof: 0.72, warm: 1.3, predict: 1, hearErr: 1.1, push: 0.8, search: 1.2, blindHit: 0.25 },
    9:  { cone: 120, notice: 40, react: [0.3, 0.6],   hit: 1.7,  cap: 0.86, run: 0.85, hideAt: 0.7,  suppTake: 0.6,  evade: 0.6,  nadeSee: 8.5, nadeNotice: 0.9,  nades: 3, nadeEvery: 9,  nadeHidden: 0.6,  nadeScatter: 0.45, nadeRange: 1, expose: 0.6,  peekOut: 0.04, rof: 0.6, warm: 1, predict: 1.3, hearErr: 0.7, push: 0.7, search: 1.3, blindHit: 0.3 },
    10: { cone: 130, notice: 45, react: [0.25, 0.45], hit: 1.9,  cap: 0.9,  run: 0.9,  hideAt: 0.85, suppTake: 0.4,  evade: 0.45, nadeSee: 9,   nadeNotice: 1,    nades: 4, nadeEvery: 7,  nadeHidden: 0.5,  nadeScatter: 0.3, nadeRange: 1.1,  expose: 0.5,  peekOut: 0, rof: 0.52, warm: 0.8, predict: 1.5, hearErr: 0.5, push: 0.6, search: 1.35, blindHit: 0.34 },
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
    blindFire: 2,          // pinned down behind low cover: holds his gun up over the top and fires blind at where he last saw the player (blind* below)
    blindSide: 2,          // ...and behind high cover: pushes his gun out round the edge and fires blind (BLIND_SIDE in poses.js)
    lowAim: 3,             // over low cover he shoots from the lowest height that sees over it (kneeling, half-crouched); below, he stands up
    moveCover: 4,          // while a squadmate near him runs to new cover, he keeps firing at where he last saw the player (moveCoverT)
    peekLow: 5,            // sometimes leans out round high cover kneeling (ENEMY_TACTICS.peekLowChance)
  },
  suppressT: 3.5, suppressRange: 35,
  moveCoverT: 12,          // s since he last saw the player within which he still lays covering fire for a squadmate on the move (from.moveCover)
  // covering fire for a flanker: shots and bursts come coverFireGap x as often, he stays up coverFireExpose x as long in cover, and
  // with the player out of sight he keeps firing at where he last saw him for coverFireT s (instead of suppressT)
  coverFireGap: 0.7, coverFireExpose: 1.6, coverFireT: 9,
  rushDist: 22, rushT: 1.8,
  hiddenFlankMax: 0.35,
  cookAfter: [0.5, 0.9],
  // blind fire (from.blindFire): the response to being pinned. Each time the player's rounds pin him (suppression over his hideAt) while
  // he is ducked, with chance blindChance he fires back blind within blindReact s, if he saw the player within blindSeenT s and his gun
  // clears the cover toward that spot (over the top: ENEMY_TACTICS.blindH; round the edge: blindSideOut): up for blindT s [min, max].
  // Still pinned after it, he may again. Under fire within the last blindPinT s counts as pinned. Otherwise he waits until the fire
  // lets up and comes back up to aim: aimed fire stays his main way of fighting
  blindChance: 0.6, blindSeenT: 8, blindT: [1, 1.8], blindReact: [0.5, 1.2], blindPinT: 2.5,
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
  climb: 0.35,             // m: the most two neighbouring squares' floors may differ by and still join (a flight of stairs rises 0.18 m a square; a floor's edge over a drop does not)
};

// suppression: player rounds passing or striking within `radius` m of a soldier (other than the one hit) pin him down
export const ENEMY_SUPPRESS = {
  radius: 1.4,
  add: 0.35,               // added per round at point-blank (less further out), capped at 1
  decay: 0.4,              // lost per second
  accuracy: 0.6,           // his hit chance is multiplied by 1 - accuracy * suppression
  hideAt: 0.45,            // above this he stays down in cover
};

// an officer leading the fight (enemies/tactics.js updateSquad): while a living officer (level `officer` flag or an officer type) is in
// the fight (alerted, and has seen the player within combatT s), every other soldier also in the fight within radius m of him, with no
// solid wall between the two (a clear line at chest height), fights `bonus` AI ratings higher (at most 10). Checked every `every` s;
// the boost ends when the officer dies, leaves the fight or the soldier moves out of reach or behind a wall
export const ENEMY_OFFICER = { radius: 12, bonus: 1, combatT: 6, every: 0.5 };

// side-stepping (enemies/tactics.js, open ground only): a soldier the player shoots at (a hit, or a round within ENEMY_SUPPRESS.radius)
// while the player stands still (player.move < stillMove) may step sideways to spoil his aim: chance `chance` each time (x `skillMult`
// per rating point above 3, e.g. rating 7: x 1.6), at most once every `cd` s [min, max]. He steps for t s [min, max] at up to `speed`
// m/s, easing in and out, still facing and aiming at the player; to the side with `clear` m of room (checked at knee height), and
// not while the player is within minDist m
// aggressive soldiers (a layout soldier's `aggressive`, the editor's Aggressive; off by default): alerted, they rush the player.
// hold: x the range at which he stops in the open to shoot (he keeps closing in); speed: x his chase speed; coverT: s he stays in a
// cover before moving up to one closer (or going at the player when there is none); cover: chance, each think, he takes cover closer
// to the player at all (else he stays in the open closing in); wait: x the time out of sight before he pushes on; rushDist: x
// ENEMY_SKILL.rushDist for charging a reloading player (any rating charges)
// soldiers alerted, on edge (a layout soldier's `alerted` tag, the spawn word alerted, the action alert X; a combat soldier is too): they know the
// player is about, not where. No chatting, gun at the ready, looking round more on guard, walking slower, never caught off guard.
// notice / hear: x the range he notices the player at and x his earshot; aim: how far up his gun is (0..1); walk: x his walking
// speed on patrol and routes; sweep / sweepRate: how far (rad each side) and how fast he looks round on guard; cone: x the width of
// his view cone (ENEMY_SKILL cone; at most all round). A stay-put soldier who hears the player or a comrade's call-out is alerted too
// a body found (enemies/sight.js spotBody, combat.js foundBody): a soldier neither in combat nor alerted who sees a dead comrade within
// range m, inside his view cone, with a clear line from his eye to the body (its middle, up m off the ground) is alerted and searches
// round it for the player (as a route's atEnd search), calling out; a stay-put soldier keeps to his spot
// a call-out reaching his comrades (enemies/combat.js alertEnemy's spread, heedCall): a soldier who spots the player calls; each comrade
// in reach (ENEMY.alertRadius / awareRadius) acts on it base + perM x his distance (m) seconds later, x lv1 at AI level 1 down to x lv10
// at level 10 (the higher his level, the sooner he takes it in)
export const ENEMY_CALL = { base: 0.25, perM: 0.05, lv1: 1.6, lv10: 0.4 };
export const ENEMY_BODY = { range: 16, up: 0.3 };
export const ENEMY_WARY = { cone: 1.5, notice: 1.3, hear: 1.5, aim: 0.5, walk: 0.8, sweep: 1.0, sweepRate: 0.7 };

// noticing the player by sight (enemies/sight.js noticeStep): not at once, a meter that fills while he is in a soldier's view cone and range
// with more than ENEMY_FIRE.minVisible of him in clear line; full: alerted. Wholly in view, fully lit and close it fills in time s; slower
// the further off (x far at the edge of his notice range), the less of him shows (x share^part: half of him behind a crate, a quarter as
// fast) and the darker he stands (lit 0..1: x dark[0] wholly in view in full dark, x dark[1] nearly hidden in full dark, 1 fully lit).
// Within near m: at once. Alerted (ENEMY_WARY) or having heard him: x wary. Out of sight it drains by fade a second.
// light: how lit the player is: moonlight (out of doors / in a building, LEVEL.indoors), lamps and flashes (lightDefs: their brightness x k,
// falling off to nothing at r m), and fully lit for flash s after he fires
export const ENEMY_NOTICE = { time: 0.25, far: 2, part: 2, dark: [0.6, 0.15], near: 2.5, wary: 2, fade: 0.4,
  light: { out: 0.35, in: 0.15, r: 12, k: 0.6, flash: 0.15 } };

export const ENEMY_AGGRESSIVE = { hold: 0.35, speed: 1.15, coverT: 1.5, cover: 0.25, wait: 0.3, rushDist: 1.6 };
// alerted soldiers keep apart (enemies/tactics.js spread, cover.js chooseCover, nav.js lanes); [ordinary, aggressive] each:
// gap: m they try to keep from any squadmate on their floor while moving or holding in the open (pushed apart, harder the closer;
//   holding still, one with a squadmate nearer than gap x holdShare side-steps away at sideSpeed m/s)
// push: how strongly that turns his way (1 = as strong as where he is going, at a squadmate right beside him)
// cover: m round a squadmate (or the cover he is going to) inside which a cover point scores worse, by coverCost per m short
// lane: m to one side of the straight line each soldier closes in by (each gets his own side and share of it, so a squad comes
//   in fanned out, not in single file); from laneFull m away the whole lane, shrinking to nothing at laneEnd m from the player
export const ENEMY_SPREAD = { gap: [3.5, 5], push: [1.4, 2.2], holdShare: 0.6, sideSpeed: 1.2, cover: [3.5, 5], coverCost: 1.2,
  lane: [4, 7], laneFull: 16, laneEnd: 3 };

export const ENEMY_DODGE = {
  chance: 0.7, skillMult: 0.15, stillMove: 0.3, cd: [1.3, 2.8], t: [0.55, 0.9], speed: 1.7, clear: 1.6, minDist: 2,
};

// fighting at his weapon's best distance (enemies/tactics.js, cover.js), on top of his range (ENEMY.range*):
// hold: per weapon, x his range: in the open with the player in sight and this close he holds his spot and shoots (replaces
//   ENEMY_TACTICS.holdRange for these weapons); further, he closes in. Low = he keeps moving up (MP40), high = he stays back (Kar98)
// advance: per weapon, x his range: in cover with the player in sight but further than this he moves up to cover closer to the player
//   once he has sat advanceT s there (not while another soldier is moving); weapons not listed only move up when they lose sight
// backOff: per weapon, x his range: in the open with the player closer than this (and further than ENEMY_TACTICS.closeBreak) he steps
//   back while he shoots (a rifleman keeps his distance)
// lugerGroup: a Luger soldier with at least `allies` other alerted soldiers within `radius` m fights from range x rangeMult and does
//   not move up from cover (advance off); alone, he closes in at his own short range
export const ENEMY_RANGE = {
  hold: { k98: 2.2, mp40: 1.25, stg44: 1.5, luger: 1.3, mg42: 2.5, mg34: 2.5 },
  advance: { mp40: 1.4, stg44: 1.7, luger: 1.4 },
  advanceT: 2.5,
  backOff: { k98: 0.5 },
  lugerGroup: { allies: 1, radius: 14, rangeMult: 2 },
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
  land: { soft: 0.25, damp: 30, minV: 1 },   // the last soft rad of the fall his turn slows (x e^-damp a second, never below minV rad/s): no one-frame stop
  rebound: { share: 0.03, t: 0.26 },   // landing, his weight rises off the floor by `share` of his fall (about 3 degrees) and settles again over t s
  // his gun drops from his hands: thrown out to his side (out m/s, either side, more for a fall onto his face), forward fwd m/s and
  // up `up` m/s, turned `turn` rad at most off its own heading; it lands on its side and bounces once (bounce: share of its speed kept)
  gun: { out: [0.4, 0.9], fwd: 0.35, up: 0.6, turn: 0.6, bounce: 0.22 },
  // the fall follows the killing shot, but stays a weighted draw (any fall can still happen): the weights above are multiplied by
  // these, as far as the shot came from in front of him, from behind or from the side, for a head or leg hit, and as fast as he ran.
  // A side fall goes away from the shot and a spun fall turns with it, `away` of the time (else either way)
  bias: {
    front: { back: 2, spun: 1.3, front: 0.45, knees: 0.8 },
    behind: { front: 2.2, knees: 1.4, back: 0.35, spun: 0.6 },
    side: { side: 2, spun: 1.4 },
    head: { knees: 1.8, front: 1.2 },
    leg: { knees: 2, side: 1.3 },
    run: { front: 2.5, knees: 0.6, back: 0.5 },
    away: 0.8,
  },
};

// enemy gunfire, shouts and noticing the player (enemies/combat.js, enemies/ai.js)
export const ENEMY_FIRE = {
  noticeFar: 28,           // m: view distance for noticing the player (an aware soldier: x HEARING.awareFarMult)
  coneDeg: 90,             // degrees: full width of the view cone straight ahead of a soldier; outside it he never notices the player by sight (noise still alerts)
  bodySamples: 8,          // points from feet to head tested for sight of the player
  minVisible: 0.2,         // the player is noticed when MORE than this fraction of those points are seen
  eyeNear: 0.05,           // m: a sight line from his eye to the player is tested from this close to his eye (was 0.3: a wall or shut door he stood
                           // pressed against, his gun poking through it, did not block it, and he shot and swung through it; enemies/sight.js)
  shoutCooldown: 1.2,      // s between any two callouts (shared by all soldiers)
  rifleGap: [1.9, 3.2],    // s between Kar98 shots: random in [min, max]
  rifleDmg: [7, 15],       // hp per Kar98 hit: random in [min, max]
  burstGap: 0.09,          // s between MP40 rounds in a burst
  burstPause: [1, 2],      // s pause after an MP40 burst: random in [min, max]
  burstHitMult: 0.4,       // per-round hit chance of an MP40 round relative to an aimed rifle shot
  burstDmg: [3, 6.5],      // hp per MP40 hit
  stgBurstGap: 0.11,       // s between StG 44 rounds in a burst (the rate of its firing clip)
  stgBurstDmg: [4.5, 9],   // hp per StG 44 hit (its bursts are timed and aimed as the MP40's; the 7.92 mm Kurz round hits harder)
  // MG 42 / MG 34 (a spawn's weapon 'mg42' / 'mg34'): s between rounds (their firing clips' rate), hp a hit (the full 7.92 mm round),
  // and how long a burst runs (s, random in [min, max]; it ends sooner when the drum runs dry)
  mgBurstGap: { mg42: 0.068, mg34: 0.116 },
  mgBurstDmg: [5, 10],
  mgBurstT: [0.8, 2],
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
  // his aim settles while he keeps the player in sight: at first sight his hit chance is x warmFrom, rising to full over his rating's
  // `warm` s (ENEMY_SKILL); out of sight for more than warmForget s it starts over, so moving from cover to cover keeps him unsettled
  warmFrom: 0.3, warmForget: 0.8,
  // blind fire over cover (ENEMY_SKILL.from.blindFire) goes at where he last saw the player: it hits only a player still within 3 m of
  // that spot, his rating's blindHit (ENEMY_SKILL) x as often as an aimed shot would (his aim never settles: he is not looking), else it cracks past
  blindHitMult: 0.2,
  // each weapon is accurate at its own range: his hit chance (after the falloff above) x a factor by distance, [m, x] points with
  // straight lines between them (held flat past the ends); the result never goes above closeMax. The Kar98 is at its best at medium
  // range and a little clumsy up close; the Luger is good only close in; the MP40 sprays well close and loses it with distance; the
  // StG 44 sits between the MP40 and the Kar98
  rangeMult: {
    k98:   [[0, 0.8], [6, 0.95], [12, 1.2], [28, 1.2], [45, 0.95]],
    luger: [[0, 1.3], [5, 1.15], [10, 0.75], [18, 0.45], [30, 0.25]],
    mp40:  [[0, 1.2], [7, 1.1], [14, 0.75], [22, 0.5], [35, 0.3]],
    stg44: [[0, 1.05], [10, 1.05], [20, 0.9], [32, 0.65], [45, 0.5]],
    mg42:  [[0, 0.85], [10, 1.0], [25, 0.95], [45, 0.7]],
    mg34:  [[0, 0.85], [10, 1.0], [25, 0.95], [45, 0.7]],
  },
  // cover: how much of the player's body a soldier sees (the share of bodySamples points in clear line, enemies/sight.js exposure,
  // 0..1; crouched behind a low wall or leaning round a corner only part of him shows). His hit chance is x lerp(hitMin, 1, share)
  // and a hit does x lerp(dmgMin, 1, share) damage (with less of him showing a hit is less often in a vital spot). In the open: x 1
  cover: { hitMin: 0.3, dmgMin: 0.55 },
};

// the radio fades linearly to silence at this distance in metres (spawn is about 66 m away, so it is silent there)
export const RADIO_RANGE = 25;
// imported models that play the radio loop where a layout places them (world/models.js -> radioSpots). All radios share ONE loop: it plays
// from the radio nearest the listener (audio/audio.js), gliding there over glide s, so two sets side by side never sound twice.
export const RADIO_SETS = { models: ['radio_tornister'], glide: 0.4 };
// German voices (callouts and conversations) come from the soldier who speaks and are heard only within this
// distance of him, in metres. Every soldier follows the rule, so soldiers added later get it automatically.
// 15.5 m: half the 31 m the first test used, since voices were still heard from the fountain.
export const VOICE_RADIUS = 15.5;
export const CHATTER_RADIUS = 40;   // German conversations (chatter.js) are heard within this distance of the speaker, in metres
// battle shouts (enemies/chatter.js updateBattleShouts): soldiers in combat, or alerted, with a comrade within near m call to each
// other. A group in combat calls about every `every` s, whatever its rating. An alerted group alerted x as often at AI rating 1 (its
// average), less often the higher the rating (straight down to none), not at all from quietFrom up. Only soldiers within hear m of the player
export const BATTLE_SHOUT = { every: 6, alerted: 0.5, quietFrom: 8, near: 13, hear: 30 };

// ammo dropped by a dead soldier for the weapon he held (player/pickup.js): rounds [min, max] at random, picked up by walking within
// `radius` m of where he fell; what does not fit under the weapon's max stays on him. A small line shows what was taken for msgT s
export const AMMO_DROP = {
  k98: [5, 5],             // one stripper clip
  mp40: [8, 16],
  luger: [3, 8],
  stg44: [8, 15],
  mg42: [15, 40],
  mg34: [15, 40],
  radius: 1.8,
  grenades: 1,             // grenades on the body of a soldier who still had any (the player carries at most 3: WEAPON_DEFS gren mag 1 + max 2)
  newMags: 1,              // a weapon the player does not carry yet, taken from a body: loaded, plus this many spare magazines (his loose rounds go with it)
  msgT: 2.5,
};

// level of the German death clips (audio.js SFX.death); half the earlier 0.4. Heard from where the soldier fell: quieter the further
// off (SOUND_FALL, as every world sound), no longer at full level wherever he is
export const DEATH_GAIN = 0.2;
// death clips that hold several cries one after the other (german_death_NN.wav): cut at these seconds (the quiet gaps between the
// cries, found by their loudness), each part its own death sound (audio/audio.js); parts under minLen s are dropped
export const DEATH_CLIP_CUTS = { 5: [0.55, 1.07], 7: [0.76], 8: [2.97], 10: [1.46, 2.45], minLen: 0.25 };
export const DEATH_CRY_CHANCE = 0.8;   // chance a killed soldier gives a death cry (a death clip), mid-line or not
// enemy weapon handling, mirroring the player's: magazine size and reload length (s) per weapon. The Kar98 also cycles its bolt after every shot.
// soldiers manning the machine guns placed in the level (enemies/mgman.js): an alerted one takes a free gun within reach m of him
// (straight line) when the player, as he knows him, is inside its arc (MG.mount.yaw x arc) between minDist and range m with a clear
// line from the gun, and is further from it than he is; idea: [at AI rating 1, at 10] the chance it comes to him at all (rolled once per
// gun). He gives up going after goT s; on it he leaves
// once the player has been out of its arc or out of sight leaveT s, or comes within minDist x 0.6. turn: rad/s the gun swings after
// the player; hitMult: x his burst hit chance (on its bipod); he kneels behind a gun whose hinge is lower than standFrom m over the floor.
// left: kneeling, his left palm on the stock (gun model space, as ENEMY_GRIPS; the right one on the pistol grip, ENEMY_GRIPS R; standing, both as carried).
// post: a gunner fixed to his gun (a layout soldier's `mount`, enemies/mgman.js postStep): off it once the player has been behind its
// arc leaveT s (his own gun then, from where he stands), back on once the player has been in its arc backT s; on watch the gun sweeps
// sweep x its arc either way (sweepRate: how fast), his aim at watchAim (0 lowered, 1 up).
// stand: standing at a gun (not kneeling), his body centre this many m behind its pistol grip (the hold of a soldier carrying an MG)
export const ENEMY_MG = { reach: 12, range: 40, minDist: 5, arc: 0.9, idea: [0.1, 1], goT: 10, leaveT: 4, turn: 1.4, hitMult: 1.15, standFrom: 0.9, stand: 0.48,
  left: { mg42: [-0.01, 0.05, 0.31], mg34: [-0.01, 0.05, 0.3] },
  post: { leaveT: 1.2, backT: 0.8, sweep: 0.45, sweepRate: 0.25, watchAim: 0.6 } };
// The MGs reload on the StG 44's timing (RELOAD.stg44: the drum drops and the full one comes up as its magazine does).
export const ENEMY_WEAPON = { k98: { mag: 5, reloadT: 2.65 }, mp40: { mag: 32, reloadT: 2.3 }, luger: { mag: 8, reloadT: 2.3 }, stg44: { mag: 30, reloadT: 2.3 },
  mg42: { mag: 50, reloadT: 2.3 }, mg34: { mag: 50, reloadT: 2.3 } };
export const ENEMY_HANDLING_GAIN = 0.5 / 3;   // level of enemy bolt (cocking), reload and clip sounds relative to the distance-scaled level; was 0.5, now a third of that
// where the enemy's hands sit on each gun, in gun space (metres, muzzle along -z): the player's grip point plus its HAND_OFFSETS offset for each hand.
// The rigged enemies (enemies/rig.js) put their hands on these points with IK every frame: change them freely, no re-bake.
// the old-style officer cap (capModel 'cap2', enemies/rig.js): grown about its own centre by `scale` and moved by (dy, dz) metres
// (+z = forward), so the forehead does not show through the front of the cap
export const CAP2_FIT = { scale: 1.025, dy: 0.003, dz: 0.01 };
// the face's skin weights (enemies/rig.js): the bake gave the mouth and chin only half Head (the rest Neck and the shoulders), so a
// turned head (aiming, looking round) dragged the lower face sideways about 2 cm. Above `to` (metres from the Head bone's rest
// height, 1.59 m; the chin is about -0.06) the face rides the Head bone alone like the helmet; from `from` up to `to` it blends
// from the bake's weights, so the neck stub still meets the collar.
export const FACE_SKIN = { from: -0.085, to: -0.055 };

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
  // MG 42 / MG 34: the player's grip points (HAND_OFFSETS[5], [6]): right hand on the pistol grip, left under the belt drum; cock: the
  // cocking handle (right side), which the left hand reaches over for
  mg42: { R: [0.099, -0.1, 0.146], L: [-0.055, -0.075, -0.0696], cock: [0.033, 0.0016, -0.1175] },
  mg34: { R: [0.099, -0.1, 0.146], L: [-0.062, -0.075, -0.103], cock: [0.0461, -0.0193, -0.0014] },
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
  scatterDist: [0.6, 0.8],      // scatter x (a + b x distance / maxRange): a short throw is more accurate than a long one
  allySafe: 4.5,                // m: he will not throw if another soldier is this close to the player (friendly fire)
  // the throw's body poses (hand positions, timing keys) are STANCES.nade and ANIMS.nade in enemies/poses.js
};
