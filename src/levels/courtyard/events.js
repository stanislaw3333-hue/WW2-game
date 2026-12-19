// This level's custom events (docs/logic.md "Custom events"): a rule's `event 'what happens'` action runs the function under that
// exact name here. Name them in the level editor (Logic tab, a rule's Do: Custom → custom event), then ask Claude to build them.
// No imports: the level editor and the layout tool read this file to show which events are built. What an event needs from the
// game comes in `api` (src/logic/logic.js EVENT_API):
//   api.say(text, s)   a line on screen          api.act("spawn convoy combat")   any logic action, as typed in a rule
//   api.soldiers(name) / api.items(name) / api.doors(name) / api.zones(name) / api.markers(name)   things by name or id
//   api.player, api.S, api.LEVEL, api.flags, api.objectives, api.time()   the game's state
//   api.shootdown({ gun, at, wreck, flag })   a flak gun shoots down a fighter that crashes at `at` (effects/shootdown.js, SHOOTDOWN)
// Return a number to make the rule's list wait that many s, or a function(dt) that is called every frame until it returns true.
export default {
  // the first sight of the meadow's flak gun (rule fighterDown): a Spitfire flies at it. Unless its gunner is killed (or leaves the gun to
  // fight) before the gun's last shell, it is shot down: it dives burning into crashSite, a big blast, and the wreck spitfireWreck comes in
  'Fighter shot down': api => api.shootdown({ gun: 'meadowFlak', at: 'crashSite', wreck: 'spitfireWreck', flag: 'planeDown' }),
  // 'The convoy rams the gate': api => { api.act('open westGate'); api.act('spawn convoy combat run'); return 2; },
};
