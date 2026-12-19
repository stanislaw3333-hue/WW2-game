// Tunables: level logic timings and usable items (F: charges, take, switch, enter).
// Data only, no imports (core/config.js re-exports every file here; import from there).

// level logic (logic/logic.js, docs/logic.md): conditions are checked every tick s; `say` lines stay sayT s unless given; `end`: the
// mission-over screen's "click to go on" shows after clickT s; titleY / lineY: its title and message rows (HUD pixels)
// bodyT / bodyFar: a spawned copy's body is cleared away bodyT s after he died, once the player is bodyFar m from it (it still counts as killed)
export const LOGIC = { tick: 0.25, sayT: 4, clickT: 1.5, titleY: 86, lineY: 120, bodyT: 60, bodyFar: 25, checkpointText: 'CHECKPOINT', flashSize: 4, flashT: 0.12 };   // checkpointText: said on screen by the checkpoint action; flashSize: the flash action's size (x a rifle's muzzle flash, effects/bigflash.js) unless size=N, flashT: s it shows
// the `seen X` test (logic/world.js seenThing): thing or soldier X is within range m of the player's eye, at most cone degrees off the
// middle of his view, with nothing shootable between (aimed h m over a thing's foot, at a soldier's chest)
export const LOGIC_SEEN = { range: 110, cone: 30, h: 1.2 };
// sounds the level logic's `sound S [at=X] [fade=N] [gain=N]` action plays (the clips: CLIPS.logic in audio/clips.js, cut from
// courtyard-assets/audio): gain its level, fade s it takes to swell to that level from silence (the action's words win over both).
// With at=X (a marker or a thing) it is heard from there: quieter the further the player is from it as it starts (SOUND_FALL);
// without, at full level wherever he is.
// layers: the clip played more than once on top of itself, each { delay s after the first, rate (pitch and speed), gain x }: several
// vehicles (the others a little off pitch, so they do not blend into one louder engine). Every layer lasts as long as the clip at its
// own speed and fades out over its last fadeOut s, so each stops delay s after the first, whatever its rate
// truck: Effects/Truck.mp3 from 1 s for 13.4 s (the engine pulling; faded out over the last 2.5 s): two trucks driving in (gain 2.2 was
// too quiet once it came muffled into the building where the documents are: 3.2, then 4)
export const LOGIC_SOUNDS = {
  truck: { gain: 4, fade: 3, fadeOut: 2.5, layers: [{ delay: 0, rate: 1, gain: 1 }, { delay: 1, rate: 0.94, gain: 0.85 }] },
  pak: { gain: 3 },
  planeCrash: { gain: 4 },   // Effects/Plane crash.mp3, its first 2.1 s: a plane hitting the ground (also the shot-down fighter's crash: SHOOTDOWN.crashGain)   // Effects/Pak Gun.mp3, its first 3 s: a Pak 40 firing (the courtyard's road gun)
};
// things the player uses with F (a layout point's `use`: logic/items.js, docs/logic.md). hold: s to hold F by kind (a point's `hold` wins);
// fuse: s from planting a charge to the blast (a point's `fuse` wins); the bomb ticks (the ticking clip, tickGain) and in the last fastT s
// ticks faster (fastRate x); bombModel: the time bomb put on the thing while it ticks (a point's `bomb` wins; bundled because it is named
// here: tools/import_model.mjs), bombY: how far into the thing's top it sits; blast: its blast radius and fireball in multiples of a
// grenade's (GRENADE.radius; same damage; a point's `blast` wins; BIG_BLAST from 2 up); smokeT: s a thing blown up with no wreck model
// smokes, a puff every smokeGap s; reach: m from the edge of the thing's footprint it can be used from (big guns, vehicles); bar: the hold
// bar under the prompt (HUD pixels: width, height, gap below the prompt)
export const ITEMS = {
  hold: { explosive: 2 }, fuse: 5, fastT: 2, fastRate: 2, tickGain: 0.9, bombModel: 'time_bomb_box', bombY: 0.04,
  // where the bomb goes (logic/items.js bombSpot): the flat surface nearest the player it fits on whole: rays over the thing's footprint,
  // grid a side at most (minStep m apart at least); its corners (margin x its size) within tol m of the middle's height, facing up (normal
  // y > up), seen from the player's eye (a point seen m over it in clear line past the thing itself), within reach m of him across the
  // ground, at least low m (his knees) and at most high m over his feet (none whole: the nearest such surface; none in reach: anywhere on
  // the thing over his knees; only then lower). None at all: on the ground at the edge of its footprint by him, front m in front of him
  fit: { grid: 30, minStep: 0.08, margin: 0.7, tol: 0.08, up: 0.75, seen: 0.08, reach: 1.9, low: 0.5, high: 2, front: 0.7 },
  blast: 2.5, smokeT: 25, smokeGap: 0.4, reach: 1.2,
  prompts: { explosive: 'Hold F to plant explosive', smash: 'Press F to destroy it', take: 'Press F to pick up', enter: 'Press F to get in', custom: 'Press F',
    switchOn: 'Press F to switch on', switchOff: 'Press F to switch off', needs: 'Needs {item}' },
  bar: { w: 60, h: 3, gap: 12 },
  // imported models that are things to use wherever they are placed (their `use`: MODEL_USE in world/layout/kinds.js): prompt (a point's
  // `prompt` wins), msg: said at the bottom right when taken (msgT s), sound: its clip (audio BUF key) at gain
  msgT: 2.5,
  models: {
    documents: { prompt: 'Press F to pick up documents', msg: 'Picked up documents', sound: 'papersPickup', gain: 0.9 },
  },
};
