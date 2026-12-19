// Sample clips bundled as data URLs (esbuild --loader:.mp3=dataurl). Source files: courtyard-assets/audio, cut into clips/.
import kar98Shot from './clips/kar98_shot.mp3';
import kar98Reload from './clips/kar98_reload.mp3';
// footsteps, one step per clip, peaks levelled to -9 dB (ffmpeg): cut from courtyard-assets audio/Player
//   wood: dragon-studio-footsteps-on-wood-397989.mp3, dirt: freesound_community-footsteps-grass-75638.mp3, concrete: freesound_community-concrete-footsteps-6752.mp3
// enemy voice lines: audio/Enemy/German enemy shouting.mp3 cut by tools/cut_shouts.mjs into ~1000 small mp3s joined in one file;
// the index lists [byte offset, byte length] for the combat shout pool and the extra death pool
import voiceLines from './clips/voice_lines.mp3';
import voiceIndex from './clips/voice_lines.json';
import step_wood_1 from './clips/footstep_wood_1.mp3';
import step_wood_2 from './clips/footstep_wood_2.mp3';
import step_wood_3 from './clips/footstep_wood_3.mp3';
import step_wood_4 from './clips/footstep_wood_4.mp3';
import step_dirt_1 from './clips/footstep_dirt_1.mp3';
import step_dirt_2 from './clips/footstep_dirt_2.mp3';
import step_dirt_3 from './clips/footstep_dirt_3.mp3';
import step_dirt_4 from './clips/footstep_dirt_4.mp3';
import step_concrete_1 from './clips/footstep_concrete_1.mp3';
import step_concrete_2 from './clips/footstep_concrete_2.mp3';
import step_concrete_3 from './clips/footstep_concrete_3.mp3';
import step_concrete_4 from './clips/footstep_concrete_4.mp3';
import kar98Rechamber from './clips/kar98_rechamber.mp3';
import mp40Shot from './clips/mp40_shot_near.mp3';
import mp40Reload from './clips/mp40_reload.mp3';
// StG 44, cut from audio/Weapons/stg44 firing and reload.mp3 (ffmpeg): one single shot without its echo (2.265-2.60 s, faded out
// from 0.17 s), nine rounds of the full-auto fire cut on the round cycle (so the stretch chains with no hitch: about 545 rpm), and
// the reload (8.13-10.40 s: magazine out and in, then the cocking handle; noise-gated so the gunfire echo between the clicks is
// gone: opens above 0.3 until 8.69 s, where the echo still rings, 0.2 after, 90 ms hold). No echo after the last round (asked for).
import stg44Shot from './clips/stg44_shot.mp3';
import stg44Auto from './clips/stg44_auto.mp3';
import stg44Reload from './clips/stg44_reload.mp3';
// MG 42 and MG 34, cut from audio/Weapons/mg42 shots.mp3 and mg34 shots.mp3 (ffmpeg): the full-auto fire from its first round to the
// start of a later round, so the stretch chains with no hitch (MG 42: 42 rounds, 0.153-2.998 s, about 885 rpm; MG 34: 16 rounds,
// 0.048-1.788 s, about 520 rpm: WEAPON_DEFS cooldown), and the first round alone, faded out, opening each burst. Reloads: the StG 44's.
import mg42Shot from './clips/mg42_shot.mp3';
import mg42Auto from './clips/mg42_auto.mp3';
import mg34Shot from './clips/mg34_shot.mp3';
import mg34Auto from './clips/mg34_auto.mp3';
// ray gun (dev weapon), cut from audio/Weapons/ray gun.mp3 (52 s of zaps; ffmpeg, mono 96k): its first zap's opening (0.495-0.705 s,
// faded out from 0.12 s) as the single shot, and the steady middle of that zap (0.60-1.30 s, 8 / 10 ms fades) chained while the trigger is held
import raygunAll from './clips/raygun_all.mp3';   // every ray gun sound in one clip (RAYGUN_SOUND in core/config/audio.js: where each one is)
import lugerShot from './clips/luger_shot.mp3';                  // audio/Weapons/luger shot.mp3
import pistolReloadMag from './clips/pistol_reload_mag.mp3';     // audio/Weapons/pistol reload 1.mp3: magazine out and in
import pistolReloadCock from './clips/pistol_reload_cock.mp3';   // audio/Weapons/pistol reload 2.mp3: toggle pulled up and let go
import siren from './clips/siren.mp3';
import radio from './clips/radio.mp3';
import grenade from './clips/grenade_explosion.mp3';
import grenadeDrop_1 from './clips/grenade_drop_1.mp3';   // audio/Weapons/Grenade drop sound.mp3: its two loud knocks (0.52 s and 4.06 s), one clip each
import grenadeDrop_2 from './clips/grenade_drop_2.mp3';
import convo_01 from './clips/convo_01.mp3';
import convo_02 from './clips/convo_02.mp3';
import convo_03 from './clips/convo_03.mp3';
import convo_04 from './clips/convo_04.mp3';
import convo_05 from './clips/convo_05.mp3';
import convo_06 from './clips/convo_06.mp3';
import convo_07 from './clips/convo_07.mp3';
import convo_08 from './clips/convo_08.mp3';
import convo_09 from './clips/convo_09.mp3';
import convo_10 from './clips/convo_10.mp3';
import convo_11 from './clips/convo_11.mp3';
import death_01 from './clips/german_death_01.wav';
import death_02 from './clips/german_death_02.wav';
import death_03 from './clips/german_death_03.wav';
import death_04 from './clips/german_death_04.wav';
import death_05 from './clips/german_death_05.wav';
import death_06 from './clips/german_death_06.wav';
import death_07 from './clips/german_death_07.wav';
import death_08 from './clips/german_death_08.wav';
import death_09 from './clips/german_death_09.wav';
import death_10 from './clips/german_death_10.wav';
import planeFlyby from './clips/plane_flyby.mp3';   // small propeller plane flyby (courtyard-assets audio/Vehicles)
import bomberFlyby from './clips/bomber_flyby.mp3'; // bomber flyby (courtyard-assets audio/Vehicles, kalsstockmedia-small-propeller-plane-flyby-3-341992)
import flakGun from './clips/flak_gun.mp3';                 // audio/Weapons/flak gun.mp3 (mono 64k)
import distantExplosion from './clips/distant_explosion.mp3'; // audio/background/distant explosion.mp3
// audio/Weapons/Pick up ammo.mp3: its four parts, each cut to its own clip (mono 96k)
import pickupAmmo_1 from './clips/pickup_ammo_1.mp3';
import pickupAmmo_2 from './clips/pickup_ammo_2.mp3';
import pickupAmmo_3 from './clips/pickup_ammo_3.mp3';
import pickupAmmo_4 from './clips/pickup_ammo_4.mp3';
// audio/Player/heal pickup.mp3 and Canteen pickup.mp3: the medkit and canteen pickups (player/pickup.js)
import healPickup from './clips/heal_pickup.mp3';
import canteenPickup from './clips/canteen_pickup.mp3';
import papersPickup from './clips/papers_pickup.mp3';   // audio/Interaction/papers pickup.mp3 (its first of three rustles, 0-0.62 s, faded out): documents taken (ITEMS.models)
import pakGun from './clips/pak_gun.mp3';   // audio/Effects/Pak Gun.mp3, 0-3 s (the shot and its echo), mono 96k, faded out over its last 0.4 s: the logic's sound pak
import planeCrash from './clips/plane_crash.mp3';   // audio/Effects/Plane crash.mp3, 0-2.1 s (the rest silent), mono 128k, faded out over its last 0.2 s: the logic's sound planeCrash (effects/shootdown.js)
import truck from './clips/truck.mp3';   // audio/Effects/Truck.mp3, 3.5-10 s (the loud middle), mono 96k, faded out over its last 1 s: the logic's sound truck (LOGIC_SOUNDS)
import menuRadio from './clips/menu_radio.mp3';   // Briefing/Radio Werwolf - German Propaganda Broadcast - 4 April 1945.mp3 (mono 32 kHz 32k): the main menu's far-off radio
import meleePunch from './clips/melee_punch.mp3';   // audio/Player/universfield-punch-140236.mp3 (0.075-0.76 s, mono, faded out): a melee blow landing
import doorOpen from './clips/door_open.mp3';   // audio/Interaction/door opening.mp3 (mono 96k): a shut door opened with F (world/doors.js)
import doorClose from './clips/door_close.mp3';   // audio/Interaction/door close.mp3 (mono 96k): an open door shut with F (world/doors.js closeDoor)
import doorLocked from './clips/door_locked.mp3';   // audio/Interaction/locked door.mp3 (0.95-2.05 s, mono 96k, faded): F on a locked door (player/interact.js)
import sparks from './clips/sparks.mp3';                // audio/Effects/Sparks sound.mp3 (from 0.18 s, faded out, mono 96k): a radio breaking (logic/items.js)
import ticking from './clips/ticking.mp3';              // audio/Effects/ticking.mp3 (mono 96k): a planted time bomb, looped while it ticks
import bigExplosion from './clips/big_explosion.mp3';   // audio/Effects/Giant explosion.mp3 (mono 128k): a big blast (BIG_BLAST: a bomb)
import ambientDday from './clips/ambient_dday.mp3';         // audio/background/WWII 2 Flak & MG Sound Ambient Theme D Day.mp3 (mono 48k, 3 min loop)

// one-sound clips cut by tools/cut_sfx.mjs from three recordings (audio/background typewriter, audio/Effects bullet fly-bys and ricochets), packed in one
// file; the index lists [byte offset, byte length] per clip in the pools typewriter (one key stroke each), flyby and ricochet
import sfxPack from './clips/sfx_pack.mp3';
import sfxIndex from './clips/sfx_pack.json';

export const CLIPS = {
  sfx: { url: sfxPack, typewriter: sfxIndex.typewriter, flyby: sfxIndex.flyby, ricochet: sfxIndex.ricochet },
  footsteps: {
    wood: [step_wood_1, step_wood_2, step_wood_3, step_wood_4],
    dirt: [step_dirt_1, step_dirt_2, step_dirt_3, step_dirt_4],
    concrete: [step_concrete_1, step_concrete_2, step_concrete_3, step_concrete_4],
  },
  grenadeDrop: [grenadeDrop_1, grenadeDrop_2],
  pickupAmmo: [pickupAmmo_1, pickupAmmo_2, pickupAmmo_3, pickupAmmo_4],
  kar98Shot, kar98Reload, kar98Rechamber, mp40Shot, mp40Reload, stg44Shot, stg44Auto, stg44Reload, mg42Shot, mg42Auto, mg34Shot, mg34Auto, raygunAll, lugerShot, pistolReloadMag, pistolReloadCock, siren, radio, grenade, planeFlyby, bomberFlyby, flakGun, distantExplosion, ambientDday, meleePunch, menuRadio, healPickup, canteenPickup, papersPickup, doorOpen, doorClose, doorLocked, sparks, ticking, bigExplosion,
  voice: { url: voiceLines, shouts: voiceIndex.shouts, deaths: voiceIndex.deaths },
  // the level logic's sound action (logic/logic.js): name -> clip; its level and fade-in are LOGIC_SOUNDS in core/config/logic.js
  logic: { truck, pak: pakGun, planeCrash },
  convos: [
    convo_01,
    convo_02,
    convo_03,
    convo_04,
    convo_05,
    convo_06,
    convo_07,
    convo_08,
    convo_09,
    convo_10,
    convo_11,
  ],
  deaths: [death_01, death_02, death_03, death_04, death_05, death_06, death_07, death_08, death_09, death_10],
};
