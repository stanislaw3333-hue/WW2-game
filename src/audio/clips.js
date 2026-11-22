// Sample clips bundled as data URLs (esbuild --loader:.mp3=dataurl). Source files: courtyard-assets/audio, cut into clips/.
import kar98Shot from './clips/kar98_shot.mp3';
import kar98Reload from './clips/kar98_reload.mp3';
// footsteps, one step per clip, peaks levelled to -9 dB (ffmpeg): cut from courtyard-assets audio/Player
//   wood: dragon-studio-footsteps-on-wood-397989.mp3, dirt: freesound_community-footsteps-grass-75638.mp3, concrete: freesound_community-concrete-footsteps-6752.mp3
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
import lugerShot from './clips/luger_shot.mp3';                  // audio/Weapons/luger shot.mp3
import pistolReloadMag from './clips/pistol_reload_mag.mp3';     // audio/Weapons/pistol reload 1.mp3: magazine out and in
import pistolReloadCock from './clips/pistol_reload_cock.mp3';   // audio/Weapons/pistol reload 2.mp3: toggle pulled up and let go
import siren from './clips/siren.mp3';
import radio from './clips/radio.mp3';
import grenade from './clips/grenade_explosion.mp3';
import shout_01 from './clips/shout_01.mp3';
import shout_02 from './clips/shout_02.mp3';
import shout_03 from './clips/shout_03.mp3';
import shout_04 from './clips/shout_04.mp3';
import shout_05 from './clips/shout_05.mp3';
import shout_06 from './clips/shout_06.mp3';
import shout_07 from './clips/shout_07.mp3';
import shout_08 from './clips/shout_08.mp3';
import shout_09 from './clips/shout_09.mp3';
import shout_10 from './clips/shout_10.mp3';
import shout_11 from './clips/shout_11.mp3';
import shout_12 from './clips/shout_12.mp3';
import shout_13 from './clips/shout_13.mp3';
import shout_14 from './clips/shout_14.mp3';
import shout_15 from './clips/shout_15.mp3';
import shout_16 from './clips/shout_16.mp3';
import shout_17 from './clips/shout_17.mp3';
import shout_18 from './clips/shout_18.mp3';
import shout_19 from './clips/shout_19.mp3';
import shout_20 from './clips/shout_20.mp3';
import shout_21 from './clips/shout_21.mp3';
import shout_22 from './clips/shout_22.mp3';
import shout_23 from './clips/shout_23.mp3';
import shout_24 from './clips/shout_24.mp3';
import shout_25 from './clips/shout_25.mp3';
import shout_26 from './clips/shout_26.mp3';
import shout_27 from './clips/shout_27.mp3';
import shout_28 from './clips/shout_28.mp3';
import shout_29 from './clips/shout_29.mp3';
import shout_30 from './clips/shout_30.mp3';
import shout_31 from './clips/shout_31.mp3';
import shout_32 from './clips/shout_32.mp3';
import shout_33 from './clips/shout_33.mp3';
import shout_34 from './clips/shout_34.mp3';
import shout_35 from './clips/shout_35.mp3';
import shout_36 from './clips/shout_36.mp3';
import shout_37 from './clips/shout_37.mp3';
import shout_38 from './clips/shout_38.mp3';
import shout_39 from './clips/shout_39.mp3';
import shout_40 from './clips/shout_40.mp3';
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
import ambientDday from './clips/ambient_dday.mp3';         // audio/background/WWII 2 Flak & MG Sound Ambient Theme D Day.mp3 (mono 48k, 3 min loop)

export const CLIPS = {
  footsteps: {
    wood: [step_wood_1, step_wood_2, step_wood_3, step_wood_4],
    dirt: [step_dirt_1, step_dirt_2, step_dirt_3, step_dirt_4],
    concrete: [step_concrete_1, step_concrete_2, step_concrete_3, step_concrete_4],
  },
  pickupAmmo: [pickupAmmo_1, pickupAmmo_2, pickupAmmo_3, pickupAmmo_4],
  kar98Shot, kar98Reload, kar98Rechamber, mp40Shot, mp40Reload, stg44Shot, stg44Auto, stg44Reload, lugerShot, pistolReloadMag, pistolReloadCock, siren, radio, grenade, planeFlyby, bomberFlyby, flakGun, distantExplosion, ambientDday,
  shouts: [
    shout_01,
    shout_02,
    shout_03,
    shout_04,
    shout_05,
    shout_06,
    shout_07,
    shout_08,
    shout_09,
    shout_10,
    shout_11,
    shout_12,
    shout_13,
    shout_14,
    shout_15,
    shout_16,
    shout_17,
    shout_18,
    shout_19,
    shout_20,
    shout_21,
    shout_22,
    shout_23,
    shout_24,
    shout_25,
    shout_26,
    shout_27,
    shout_28,
    shout_29,
    shout_30,
    shout_31,
    shout_32,
    shout_33,
    shout_34,
    shout_35,
    shout_36,
    shout_37,
    shout_38,
    shout_39,
    shout_40,
  ],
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
