// Tunables: sound levels and fall-off, bullet whiz, ambience, combat and menu music.
// Data only, no imports (core/config.js re-exports every file here; import from there).

// sounds from a spot in the world (doors, the sparks of a radio, a ticking bomb: audio/audio.js fall): full level within ref m of the
// player, then falling off (half the level at ref + half m), silent past max m. Enemy guns and voices have their own curves (distGain)
export const SOUND_FALL = { ref: 2, half: 7, max: 90 };
export const AMMO_PICKUP_SOUND = { gain: 0.6, gap: 5 };   // 0.25 was too quiet, 1.2 too loud
// soldiers' footsteps (enemies/gait.js, SFX.enemyStep): the player's step clips for the surface the foot lands on, gain x the player's
// step level, falling off with distance (SOUND_FALL; quieter than min of full: not played); running steps played x runRate faster
export const ENEMY_STEP = { gain: 0.8, runRate: 1.2, min: 0.03 };

// A round cracking past the player (enemies/combat.js nearMiss -> SFX.whiz): a random fly-by or ricochet clip (tools/cut_sfx.mjs).
// Throttled so a single shooter cannot spam it, while several soldiers firing close by still overlap: a new whizz needs `gap` s since
// the last one (any shooter), and a soldier himself only gets one every `shooterGap` s; at most `maxVoices` play at once.
// ricochetShare: chance a pick is a ricochet whine instead of a fly-by; rate: random pitch; pan: how far the sound sits to the side the shot came from (0..1).
// the echo after the player's automatic fire (audio/sfx.js): the firing sound goes through a made-up echo off the buildings, so the
// last rounds ring on a moment once the trigger is let go (the Kar98 and Luger clips have theirs recorded in). slaps: [s after, level]
// of the distinct echoes; a soft tail decays from them (tail level, decay a second), the whole lowpassed (Hz) and played at gain
export const FIRE_ECHO = { gain: 0.06, slaps: [[0.09, 0.55], [0.19, 0.4], [0.33, 0.26], [0.52, 0.15]], tail: 0.08, decay: 5, length: 1.2, lowpass: 2200 };   // gain 0.5 was far too loud
export const WHIZ = { gain: 0.8, gap: 0.07, shooterGap: 0.45, maxVoices: 5, ricochetShare: 0.3, rate: [0.92, 1.08], pan: 0.8 };
// the player inside a building (the level's indoors boxes): sounds from outside come through the walls muffled (audio/core.js setIndoors).
// The background bus (wind, ambience, distant flak and explosions, aircraft) and the level logic's sounds at a spot outdoors (the trucks)
// go through a low-pass filter that closes to hz and drop to gain x their level; t: s the change eases over as he steps in or out.
// door: near an open doorway in his building's outer wall (an open door, an ajar one, or a doorway with none) the outside is heard
// as it is: no muffle within near m of the doorway's middle, the full muffle from far m; only on its storey (up m above or below
// its sill); an ajar door lets in ajar x as much. The siren eases back in the same way (near was 1.5, far 6: still muffled a step in)
export const INDOOR_MUFFLE = { hz: 650, gain: 0.6, t: 0.25, door: { near: 2.5, far: 7, up: 2, ajar: 0.5 } };
// every sound tested for walls between it and who hears it (world/raygrid.js soundOpen: the flak guns, soldiers' voices, soldiers hearing
// the player and grenades): how open a line counts (1 clear, 0 shut) through
//   foliage: trees, hedges, plant walls, the forest edge, tree and bush models;
//   wall: what stands free in the open (garden and yard walls, sandbags, fences, hay, props, vehicles);
//   both by their height there: up to short m high they block nothing, from tall m up they count foliage / wall open, between those in
//     between (sound goes over and round them);
//   anything else (buildings, banks of earth): 0. A line through several takes the least open.
// Being inside a building is muffled as well, apart from this (INDOOR_MUFFLE)
export const SOUND_THROUGH = { foliage: 0.6, wall: 0.8, short: 1.8, tall: 3 };
// a soldier's voice (chatter, callouts) heard through the building (enemies/sight.js voiceThrough, audio/core.js heardFrom): with a wall
// between his head and the player's, it goes through a low-pass filter at hz and drops to gain x its level;
// from another floor (feet more than floorDy m apart) more so. A voice already muffled from outside the player's building
// (INDOOR_MUFFLE) only takes the floor's. Partly open (SOUND_THROUGH: trees, a free wall): hz and gain that far toward clearHz and full
export const VOICE_THROUGH = { wall: { hz: 900, gain: 0.55 }, floor: { hz: 420, gain: 0.3 }, floorDy: 1.8, clearHz: 6000 };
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
// the ray gun's sound (dev weapon, audio/sfx.js setAutoFire): the asset's every sound in one clip (src/audio/clips/raygun_all.mp3, from
// courtyard-assets/audio/Weapons/ray gun.mp3), sounds: [start s, length s] of each in it. A pull of the trigger plays one of them at
// random (never the same twice running), held on it plays another after it, and on release it fades out over release s. gain: its level
export const RAYGUN_SOUND = { clip: 'raygunAll', gain: 0.45, release: 0.25,
  sounds: [[0.48, 1.01], [1.76, 0.98], [3.32, 1.51], [4.91, 6.99], [12, 1], [13.7, 1.7], [16.02, 2.61], [18.6, 8.82], [27.58, 1.97], [29.78, 1.06],
    [30.96, 2.16], [33.24, 4.72], [38.04, 1.04], [39.3, 2.13], [41.52, 1.06], [42.91, 7.01]] };
// main menu music (audio/menuMusic.js): slow minor-key pads (midi note chords, chordT s each) with a few soft bell notes over them, and every
// darkMin..darkMax s a darker undertone (a low growl, far-off thuds, a distant wail, an out-of-key bell, a rising cluster; the first darkFirst s in),
// over a faint low drone (droneGain). gain = the whole track, kept faint; fadeIn = s (time constant) it takes to come up
export const MENU_MUSIC = {
  gain: 0.2, cutoff: 1400, chordT: 7.5, padGain: 0.055, bellGain: 0.05, bellChance: 0.7, darkGain: 0.16, darkFirst: 3, darkMin: 6, darkMax: 14, droneGain: 0.05, fadeIn: 0.4,
  chords: [[38, 50, 57, 62, 65], [34, 50, 53, 58, 62], [31, 50, 55, 58, 62], [33, 52, 57, 60, 64]],
  bells: [74, 77, 79, 81, 84, 86],
  // a dark distorted guitar chord droning up out of the pads (like the mission's combat chord, tremolo picked), every guitarMin..guitarMax s
  // (counted from the end of the last one), the first guitarFirst s in: it swells over guitarIn s, holds guitarHold s and fades over guitarOut s,
  // its filter opening with the swell. One of guitarChords (midi notes: power chords, a minor second up, a tritone); guitarGain = its level
  // (applied after the distortion, as a multiplier of the distorted chord: 1 = the loudness it had while the earlier values 0.3...0.0125 did
  // nothing; 0.25 = a quarter of that), drive = distortion, trem = tremolo picking [Hz, depth 0..1]
  guitarGain: 0.25, guitarFirst: 8, guitarMin: 18, guitarMax: 38, guitarIn: 4, guitarHold: 1.5, guitarOut: 5, drive: 40, trem: [8, 0.3],
  guitarChords: [[26, 38, 45, 50], [26, 38, 44, 50], [27, 39, 46, 51], [26, 38, 45, 50, 53]],
  // Radio Werwolf (clips/menu_radio.mp3): every radioMin..radioMax s (the first radioFirst s in) a random stretch of the broadcast fades in
  // over radioIn s, holds radioHold s and fades out over radioOut s (10 s in all; 5 s was too short), far in the background (radioGain, through a radio-band filter)
  radioGain: 0.25, radioFirst: 8, radioMin: 10, radioMax: 22, radioIn: 2.5, radioHold: 5, radioOut: 2.5,
};
