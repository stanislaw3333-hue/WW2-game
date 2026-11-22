// Enemy soldier stances and animations. Data only, no imports. Tune these in the game with the pose editor
// (?test, press N; see src/debug/posetune.js), which prints a block to paste back here.
//
// Body space: metres, origin between the feet, x = the soldier's LEFT, y = up, z = the way he faces.
// A stance:
//   gun    { pos: [x, y, z], rot: [x, y, z] }  where the gun's grip origin sits in body space; rot is radians, Euler YXZ.
//          The enemy gun points +z. null = no gun in the hands (hidden), e.g. the grenade throw.
//   hands  { R, L }: where each hand goes. 'grip' = the player's grip point on this gun (ENEMY_GRIPS in core/config.js);
//          { gun: [x, y, z] } a point in gun space; { bolt: [...] } / { mag: [...] } a point that moves with that part;
//          { body: [x, y, z] } a fixed point in body space; { rest: true } where the hand is in the rest pose (T-pose).
//          Omitted = 'grip'.
//   poles  { R, L }: body-space points the elbows point towards (default R [-0.55, 1.2, 0], L [0.55, 1.2, 0]).
//   bones  { BoneName: [x, y, z] } extra turns in radians (Euler YXZ, body axes): Spine, Spine1, Spine2, Neck, Head,
//          Hips, LeftShoulder, RightShoulder, LeftUpLeg, LeftLeg, LeftFoot, ... (all names: BONE_NAMES in enemies/rig.js).
//          Arm, ForeArm and Hand bones are set by the IK, so turns on them are overwritten.
//   curl / thumb { R, L }: 0 open .. 1 closed fist.   twist { R, L }: forearm roll, radians.   wrist { R, L }: hand turn [x, y, z].
// Keys missing from a stance take the defaults above, so a stance only lists what it changes.

const k98Carry = { gun: { pos: [0, 1.07, 0.2], rot: [0.45, 0.65, 0] }, bones: { Head: [0.02, 0, 0] } };
const k98Aim = {
  gun: { pos: [-0.085, 1.5, 0.25], rot: [0, 0.05, 0] },
  poles: { R: [-0.45, 0.85, -0.3], L: [0.5, 0.85, 0.1] },   // trigger elbow low and back, support elbow low and out
  bones: { Spine1: [0.04, 0.12, 0], Head: [0.1, -0.12, -0.1] },   // shoulders turn into the gun, cheek down on the stock
};

// where his gun is while he throws (his left hand on its fore grip): low at his left hip, muzzle up and forward
const NADE_GUN = {
  hold: { pos: [0.2, 0.82, 0.02], rot: [-1.05, 0.15, 0.2] },
  wind: { pos: [0.22, 0.88, 0.08], rot: [-0.95, 0.1, 0.25] },
  throw: { pos: [0.2, 0.82, 0.0], rot: [-1.1, 0.2, 0.2] },
};

export const STANCES = {
  k98: {
    carry: k98Carry,
    // the support hand holds the forend 9 cm behind the player's grip point (the soldier's arms are shorter), palm rolled under it
    aim: { ...k98Aim, hands: { L: { gun: [0.034, -0.057, 0.21] } }, twist: { L: 0.8 } },
    // reload: rifle tipped up across the chest, right hand on the bolt knob (follows the bolt back and forward)
    reload: { gun: { pos: [0.02, 1.12, 0.3], rot: [0.15, 0.45, -0.35] }, hands: { R: { bolt: [-0.052, -0.009, 0.125] } }, bones: { Head: [0.35, 0.1, 0] } },
    // stripper clip: right hand pushes down on the top of the open receiver
    reloadClip: { gun: { pos: [0.02, 1.12, 0.3], rot: [0.15, 0.45, -0.35] }, hands: { R: { gun: [0, 0.07, 0.1] } }, curl: { R: 0.4 }, bones: { Head: [0.35, 0.1, 0] } },
  },
  mp40: {
    // the MP40 has no stock in the shoulder: held out in front of the chest (carry and aim), not against it
    carry: { gun: { pos: [0, 1.05, 0.3], rot: [0.45, 0.65, 0] }, bones: { Head: [0.02, 0, 0] } },
    aim: { ...k98Aim, gun: { pos: [-0.085, 1.43, 0.31], rot: [0, 0.05, 0] } },
    // reload: gun held up and turned so he can see the magazine well; left hand on the magazine (drops and rises with it)
    reload: { gun: { pos: [0.02, 1.15, 0.3], rot: [0.1, 0.4, -0.3] }, hands: { L: { mag: [0, -0.24, 0.237] } }, bones: { Head: [0.35, 0.1, 0] } },
    // cocking after the reload: the gun drawn 6 cm nearer, so his left fist reaches the cocking knob (weaponAnim.js e.workL puts it there)
    cock: { gun: { pos: [0.02, 1.15, 0.24], rot: [0.1, 0.4, -0.3] }, bones: { Head: [0.35, 0.1, 0] } },
  },
  // StG 44: a stock in the shoulder, so aimed as the Kar98 (cheek on the stock, the gun a little lower: its sights sit higher
  // above the barrel); carried and reloaded as the MP40, the left hand on the magazine (drops and rises with it)
  stg44: {
    carry: { gun: { pos: [0, 1.05, 0.28], rot: [0.45, 0.65, 0] }, bones: { Head: [0.02, 0, 0] } },
    aim: { ...k98Aim, gun: { pos: [-0.085, 1.47, 0.32], rot: [0, 0.05, 0] } },
    reload: { gun: { pos: [0.02, 1.15, 0.3], rot: [0.1, 0.4, -0.3] }, hands: { L: { mag: [0, -0.24, 0.22] } }, bones: { Head: [0.35, 0.1, 0] } },
    cock: { gun: { pos: [0.02, 1.15, 0.24], rot: [0.1, 0.4, -0.3] }, bones: { Head: [0.35, 0.1, 0] } },
  },
  luger: {
    // an officer's pistol, right hand only: carried low by the right thigh, muzzle down; the left hand hangs at his side. Both
    // elbows a little bent (about 150 degrees), pointing back and down, not out sideways
    // (wrist R [0, 0, -1.4] keeps the pistol hand straight in line with the forearm; curl R 1 closes it round the grip). Keep the
    // grip well within his reach or the pistol floats ahead of the hand: enemies/soldiers.js puts the palm itself on the grip (palmOnto),
    // which needs about 5 cm more reach than the arm solve alone (pistol about 0.49 m from the shoulder gives a 145-150 degree elbow)
    carry: {
      gun: { pos: [-0.19, 0.985, 0.152], rot: [1.15, 0, 0] }, hands: { L: { body: [0.25, 0.895, 0.08] } },
      poles: { R: [-0.3, 1.15, -0.45], L: [0.32, 1.15, -0.45] }, wrist: { R: [0, 0, -1.4] }, curl: { R: 1 }, bones: { Head: [0.02, 0, 0] },
    },
    // aim: right arm out at a little under shoulder height, slightly bent with the elbow down; shoulders turned a little into the
    // shot; the left arm hangs at his side, slightly bent
    aim: {
      gun: { pos: [-0.1, 1.41, 0.47], rot: [0, 0.08, 0] },
      hands: { L: { body: [0.24, 0.89, 0.09] } }, poles: { R: [-0.28, 0.8, 0.25], L: [0.32, 1.15, -0.45] }, wrist: { R: [0, 0, -1.4] }, curl: { R: 1 },
      bones: { Spine1: [0, 0.12, 0], Head: [0.06, -0.06, 0] },
    },
    // reload: pistol up in front of the chest, grip turned toward him; the left hand holds the magazine bottom (drops and rises with it)
    reload: { gun: { pos: [-0.04, 1.16, 0.3], rot: [0.15, 0.45, 0] }, hands: { L: { mag: [0.03, -0.15, 0.0] } }, wrist: { R: [0, 0, -1.4] }, curl: { R: 1 }, bones: { Head: [0.35, 0.1, 0] } },
  },
  nade: {
    // Stielhandgranate throw: R = the throwing hand (holds the grenade); L keeps hold of his gun by its fore grip, low at his
    // left side with the muzzle tipped up and forward (NADE_GUN), out of the way of the throw
    hold: { gun: NADE_GUN.hold, hands: { R: { body: [-0.20, 1.18, 0.30] }, L: 'grip' }, poles: { R: [-0.55, 1.0, 0.0], L: [0.6, 1.0, -0.2] } },
    wind: { gun: NADE_GUN.wind, hands: { R: { body: [-0.28, 1.78, -0.26] }, L: 'grip' }, poles: { R: [-0.7, 1.55, -0.35], L: [0.6, 1.0, 0.1] }, bones: { Spine1: [-0.1, 0.3, 0] } },
    throw: { gun: NADE_GUN.throw, hands: { R: { body: [-0.18, 1.52, 0.57] }, L: 'grip' }, poles: { R: [-0.5, 1.25, 0.2], L: [0.6, 1.0, -0.1] }, bones: { Spine1: [0.15, -0.25, 0] } },
  },
};

// reference poses for screenshots and model checks (the pose editor and __g.lineup); not used in play
STANCES.ref = {
  // T-pose: the rest pose, arms straight out sideways, no gun
  tpose: { gun: null, hands: { R: { rest: true }, L: { rest: true } }, curl: { R: 0, L: 0 }, thumb: { R: 0, L: 0 } },
  // A-pose: arms straight, about 45 degrees down from the shoulders (for reference pictures of the uniforms)
  apose: { gun: null, hands: { R: { body: [-0.574, 1.026, 0] }, L: { body: [0.574, 1.026, 0] } }, curl: { R: 0.2, L: 0.2 }, thumb: { R: 0.2, L: 0.2 } },
};

// grenade-in-hand turn about x for each throw stance (negative = head back), and where the grenade sits relative to the fist
export const NADE_TILT = { hold: 0, wind: -0.9, throw: 0.6 };

// Animations: keys are [seconds, stance name] in the soldier's own stance set (k98 / mp40 / stg44 / luger / nade); the body blends
// smoothly from one key to the next. Times line up with the gun-part timings in enemies/weaponAnim.js and ENEMY_WEAPON
// (reloads) and ENEMY_GRENADE holdT / windT / throwT (the throw, which releases at holdT + windT = 0.9 s).
export const ANIMS = {
  k98: {
    reload: { keys: [[0, 'carry'], [0.35, 'reload'], [0.7, 'reload'], [0.8, 'reloadClip'], [1.3, 'reloadClip'], [1.45, 'reload'], [2.15, 'reload'], [2.65, 'carry']] },
  },
  // MP40 / StG 44 (RELOAD in core/config.js): magazine swap in the reload stance, then the gun drawn in (cock) while the left fist
  // cocks it (weaponAnim.js e.workL), then back to carry
  mp40: {
    reload: { keys: [[0, 'carry'], [0.3, 'reload'], [1.3, 'reload'], [1.45, 'cock'], [1.9, 'cock'], [2.3, 'carry']] },
  },
  stg44: {
    reload: { keys: [[0, 'carry'], [0.3, 'reload'], [1.35, 'reload'], [1.5, 'cock'], [1.95, 'cock'], [2.3, 'carry']] },
  },
  // the player's Luger timing (RELOAD.luger): magazine swapped by 1.3 s, toggle cocked at 1.55 s
  luger: {
    reload: { keys: [[0, 'carry'], [0.25, 'reload'], [1.95, 'reload'], [2.3, 'carry']] },
  },
  nade: {
    throw: { keys: [[0, 'hold'], [0.45, 'hold'], [0.8, 'wind'], [0.9, 'wind'], [1.0, 'throw'], [1.25, 'throw']] },
  },
};

// walking, running, side-stepping, backing off and turning on the spot (enemies/gait.js): each foot stays planted where it was put
// down until its turn to step, then swings in an arc to where it should land, so the steps always match his real speed and
// direction (no sliding). The legs are solved onto the feet (two-bone IK) and the hips go down as far as the legs need. Speeds m/s.
//   cadence: [speed, steps a second] points (blended between); swing: share of each foot's cycle it is in the air, walking / running
//   run: speeds over which the walk turns into a run (swing, lift, toe, crouch and lean blend across; runBlend in soldiers.js)
//   ahead: how far ahead of the hip a foot lands, as a share of the ground it covers while planted
//   lift: how high the ankle rises mid-step (m), and when in the step it is highest (peak, share of the swing), walking / running
//   width: each foot's spot this far out from his centre line (m), standing / moving; minGap: a foot never lands closer to his centre
//     line than this (side-steps close up instead of crossing); toeOut: feet turned outward (rad); toe: how far the foot tips
//     through a step, toe down as it pushes off and up as it lands (rad)
//   reach: share of the leg's length it straightens to (near 1: the knees stay almost straight; every cm the hips drop bends them a
//     lot); crouch: extra hip drop while moving (m), walking / running
//   heel: how far a planted foot behind the hip may come up onto its ball (m the ankle rises) so the leg reaches it without the hips
//     dropping; toeOff: the end of a foot's planted spell (share of the step cycle) in which it no longer holds the hips down
//   side: side-stepping (moving sideways to the hips) the steps are short and quick: cadence times `cadence`, `swing` of the cycle in
//     the air, and each foot stays on its own side, between minGap and `out` m from his centre line (a foot that gets past either
//     steps at once, even with the other in the air: a shuffle's little skip): the feet open and close, never wide, never crossing
//   twist: the hips turn toward the way he is going by up to this (rad), free / aiming (the spine turns back, so his chest and gun stay
//     on his aim); going more than backAt rad off his facing he backs off, the hips turned toward his front
//   stand: standing, a foot steps when it is `dist` m off its spot or `turn` rad off his facing (turning on the spot), the step taking
//     stepT s and lifting `lift` m. aim: standing and aiming, the left foot goes fwd m forward and the right back m back, both turned
//     yaw rad (negative: toward his right, a rifleman's stance)
//   hips: while moving the hips turn (tw, rad) and roll (sway) with the steps, the shoulders back against them; lean: bones leaned forward running
export const GAIT = {
  cadence: [[0, 1.7], [0.7, 1.9], [1.5, 2.3], [3, 3.0], [4.5, 3.3]],
  swing: { walk: 0.45, run: 0.6 }, run: { from: 1.7, to: 2.8 }, ahead: 0.38,
  lift: { walk: 0.04, run: 0.09, peak: { walk: 0.5, run: 0.45 } },
  width: { stand: 0.15, move: 0.11 }, minGap: 0.06, toeOut: 0.1, toe: { walk: 0.4, run: 0.6 },
  reach: 0.997, crouch: { walk: 0, run: 0.01 }, heel: 0.06, toeOff: 0.1,
  lateGap: 0.5,   // a foot left behind steps out of turn only once the other foot is this far through its own step (else both swung together: a hop)
  side: { cadence: 1.8, swing: 0.5, out: 0.24 },
  twist: { free: 1.0, aim: 0.4, backAt: 1.9 },
  stand: { dist: 0.17, turn: 0.5, stepT: 0.3, lift: 0.035 },
  aim: { fwd: 0.09, back: 0.07, yaw: -0.3 },
  hips: { tw: 0.08, sway: 0.03 },
  lean: { Spine: [0.07, 0, 0], Spine1: [0.03, 0, 0], Head: [-0.07, 0, 0] },
};

// ---- modifiers laid over whatever stance he is in (carry, aim, reload, throw), by enemies/soldiers.js currentStance.
// drop: metres the hips (and the gun and hands with them) go down. bones: turns as in a stance, scaled by how far in he is.
// Leg turns about x: negative swings the thigh forward, positive bends the knee (shin back).

// kneeling on the right knee: right thigh straight down, shin flat behind; left thigh forward, shin upright
export const KNEEL = {
  drop: 0.42,
  bones: { LeftUpLeg: [-1.42, 0, 0], LeftLeg: [1.42, 0, 0], RightUpLeg: [-0.12, 0, 0], RightLeg: [1.62, 0, 0], RightFoot: [-0.7, 0, 0], Spine: [0.06, 0, 0] },
};
// ducked down in cover (on top of KNEEL, scaled by how far he is from aiming): hunched forward, head down
export const HUNCH = { bones: { Spine: [0.3, 0, 0], Spine1: [0.22, 0, 0], Head: [-0.15, 0, 0] } };
// leaning out to his LEFT round cover (negated for a lean to the right): upper body rolls over, gun and hands follow by `shift` m;
// his weight goes onto that leg: the hips move `hip` m that way and down `drop` m (its knee bends, the feet stay put). out / back:
// how fast he leans out and back (1/s)
export const LEAN = { shift: 0.26, hip: 0.07, drop: 0.02, out: 11, back: 7, bones: { Spine: [0, 0, -0.3], Spine1: [0, 0, -0.22], Head: [0, 0, 0.26] } };
// waiting behind high cover for his turn to lean out (enemies/tactics.js inCover): knees bent (drop m), shoulders a little
// hunched, chin down, gun held at the ready
export const READY = { drop: 0.045, bones: { Spine: [0.1, 0, 0], Spine1: [0.06, 0, 0], Head: [-0.06, 0, 0] } };

// flinch when hit, by hit box class, at full strength (fades out over about a third of a second). side = +1 hit on his left, -1 right:
// the arm and leg turns are multiplied by it. drop: hips sag (a leg hit).
// kicking a grenade away (enemies/tactics.js): the right leg swings forward and the body leans back, weighted 0 -> 1 -> 0 over
// ENEMY_EVADE.kickT s (peak about when the grenade leaves the boot). Bone turns in radians, added on top of the stance
// a melee blow (enemies/melee.js, meleePhase): bone turns at full wind-up (the chest turned to his left, the gun drawn back) and at the
// end of the strike (swung across to his right, leaning into it), added on top of the stance
export const MELEE_SWING = {
  wind: { Spine: [0, 0.3, 0], Spine1: [0, 0.3, 0], Spine2: [0.05, 0.25, 0] },
  strike: { Spine: [0.12, -0.4, 0], Spine1: [0.1, -0.35, 0], Spine2: [0.05, -0.3, 0], Head: [0, 0.3, 0] },
};
export const KICK = { bones: { RightUpLeg: [-1.15, 0, 0], RightLeg: [0.25, 0, 0], RightFoot: [-0.3, 0, 0], Spine: [-0.12, 0, 0], Spine1: [-0.06, 0, 0] } };

export const FLINCH = {
  head: { bones: { Head: [-0.7, 0, 0], Neck: [-0.3, 0, 0], Spine2: [-0.12, 0, 0] }, rock: 0.25 },
  body: { bones: { Spine: [0.32, 0, 0], Spine1: [0.25, 0, 0], Head: [0.2, 0, 0] }, rock: -0.1 },
  arm: { sided: { Spine1: [0, 0.45, 0], Spine2: [0, 0.3, 0.12], Head: [0, -0.2, 0] }, rock: 0.05 },
  leg: { sided: { Spine: [0, 0, 0.16] }, legBones: { UpLeg: [-0.45, 0, 0], Leg: [1.0, 0, 0] }, drop: 0.14, rock: 0 },
};

// deaths (enemies/death.js). He goes from standing to lying in one turn about `pivot` (body space, m), faster as he falls:
//   pitch: -1 onto his back, +1 onto his face (x 90 degrees about his x axis); roll: +1 onto his right side (x 90 degrees about his
//     forward axis); spin: [min, max] rad he turns about his own up axis on the way down. deathSide (+1 or -1 at random) gives roll and
//     spin their sign and mirrors the whole pose. slide: m the body moves along his facing as he falls; crumple: m the hips sink
//     halfway down (the knees buckle)
//   bones: the limp pose laid over him as he goes down (turns as in a stance; Foot turns are the feet relaxed against the shins)
//   hands / feet: body-space [x, y, z?] where the hands and ankles end up, laid on the floor (FLOOR); elbows / knees: body-space points
//     they bend toward. All for deathSide +1 (x = his left). The legs stay close together and nearly straight: a foot's y about 0.1
//     (0.83 m below the hip joint) leaves the knee bent only 10-20 degrees; every few cm closer bends it a lot more
//   kneel (knees only): drops to both knees (ENEMY_DEATH.kneelT s) and stays there kneelHold s: the legs fold by `bones` and the upper
//     body slumps by `upper`; then he pitches forward about the knees onto his face, the legs laid out behind him (feet)
// Once down, the body is fitted to the floor: the lowest point of his torso, head and headgear rests on it (enemies/death.js).
export const DEATH = {
  // on his back: one arm flung out past his shoulder, the other by his side; legs a little apart, one knee slightly bent
  back: {
    pitch: -1, spin: [0, 0.5], pivot: [0, 0, -0.1], slide: -0.1, crumple: 0.2,
    bones: { Spine: [-0.06, 0, 0], Neck: [-0.15, 0.1, 0], Head: [-0.12, 0.5, 0], LeftFoot: [0.35, 0.45, 0], RightFoot: [0.3, -0.5, 0] },
    hands: { R: [-0.68, 1.5], L: [0.4, 1.08] }, elbows: { R: [-0.6, 2.2, 0], L: [0.95, 1.3, 0] },
    feet: { L: [0.2, 0.09], R: [-0.17, 0.105] }, knees: { L: [0.3, 0.5, 1], R: [-0.4, 0.5, 1] },
  },
  // face down, head turned onto one cheek: one arm up beside the head, the other down by his side; legs nearly straight, one knee a little out
  front: {
    pitch: 1, spin: [0, 0.6], pivot: [0, 0, 0.12], slide: 0.15, crumple: 0.25,
    bones: { Spine: [0.04, 0, 0], Neck: [0.1, -0.35, 0], Head: [0.1, -0.9, 0], LeftFoot: [1.35, 0.3, 0], RightFoot: [1.25, -0.4, 0] },
    hands: { L: [0.42, 1.78], R: [-0.38, 0.95] }, elbows: { L: [0.95, 1.65, 0], R: [-0.85, 1.25, 0] },
    feet: { L: [0.17, 0.08], R: [-0.22, 0.105] }, knees: { L: [0.6, 0.5, 0], R: [-1, 0.5, 0] },
  },
  // spun round by the hit and down on his back, twisted: one arm over his head, the other out; legs together, knees nearly straight
  spun: {
    pitch: -1, spin: [1.1, 1.7], pivot: [0, 0, 0], slide: 0, crumple: 0.25,
    bones: { Spine: [0, 0, 0.08], Spine1: [0, -0.1, 0.06], Neck: [-0.1, -0.2, 0], Head: [-0.1, -0.6, 0], LeftFoot: [0.3, 0.5, 0], RightFoot: [0.4, -0.4, 0] },
    hands: { R: [-0.32, 1.95], L: [0.72, 1.3] }, elbows: { R: [-0.85, 1.85, 0], L: [0.7, 1.9, 0] },
    feet: { L: [0.13, 0.09], R: [-0.2, 0.11] }, knees: { L: [0.4, 0.5, 1], R: [-0.4, 0.5, 1] },
  },
  // over onto his right side (left with deathSide -1), turned a little toward his face: the under arm out in front of his head, the
  // upper arm fallen forward onto the floor; the under leg straight, the upper one a little forward with its knee slightly bent
  side: {
    pitch: 0.2, roll: 1, spin: [0, 0.4], pivot: [0, 0, 0], slide: 0, crumple: 0.25,
    bones: { Spine: [0.08, 0, 0], Spine1: [0.06, 0, 0], Neck: [0.05, 0, 0.25], Head: [0.05, -0.2, 0.15], LeftFoot: [0.45, 0.2, 0], RightFoot: [0.4, -0.2, 0] },
    hands: { R: [-0.1, 1.75, 0.42], L: [0.05, 1.15, 0.4] }, elbows: { R: [0.3, 1.6, 0.9], L: [0.4, 1.3, 0.8] },
    feet: { R: [-0.12, 0.09, 0], L: [-0.02, 0.12, 0.22] }, knees: { R: [-0.2, 0.5, 1], L: [0.2, 0.5, 1] },
  },
  // to his knees, arms dropping, a moment there, then forward onto his face (the legs fold under him while he kneels, then stretch out behind)
  knees: {
    pitch: 1, spin: [0, 0.3], pivot: [0, 0.08, 0.12], slide: 0, crumple: 0,
    bones: { Spine: [-0.04, 0, 0], Neck: [0.05, -0.3, 0], Head: [-0.05, -0.9, 0], LeftFoot: [1.3, 0.3, 0], RightFoot: [1.3, -0.3, 0] },
    hands: { R: [-0.4, 1.05], L: [0.45, 1.6] }, elbows: { R: [-0.85, 1.3, 0], L: [0.9, 1.6, 0] },
    feet: { L: [0.15, 0.08], R: [-0.17, 0.1] }, knees: { L: [0.8, 0.5, 0], R: [-0.8, 0.5, 0] },
    // kneeling: legs folded under him (bones), upper body slumped (upper, gone again by the time he lies), arms hanging loose by his
    // sides (hands: body-space [x, y, z] as if standing, lowered with the hips; elbows: a little out and back)
    kneel: { drop: 0.44, hands: { R: [-0.24, 0.85, 0.06], L: [0.24, 0.85, 0.06] }, elbows: { R: [-0.55, 1.1, -0.35], L: [0.55, 1.1, -0.35] }, bones: { LeftUpLeg: [-0.1, 0, 0], LeftLeg: [1.62, 0, 0], RightUpLeg: [-0.1, 0, 0], RightLeg: [1.62, 0, 0], LeftFoot: [-0.7, 0, 0], RightFoot: [-0.7, 0, 0] },
      upper: { Spine: [0.15, 0, 0], Head: [0.3, 0, 0] } },
  },
};
// a dead soldier's limbs on the floor: hands and ankles rest this high (m; the middle of the wrist / ankle), laid down over the
// last part of the fall (share of the way down, from -> 1); grip: the hands' finger curl once they let go of the gun
export const FLOOR = { hand: 0.035, ankle: 0.065, from: 0.7, grip: 0.3 };
