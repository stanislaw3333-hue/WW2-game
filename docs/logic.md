# Level logic: objectives, triggers, events

**Status:** stages 1–4 are built (see §8): names, zones, markers, objectives with `show`/`done`, rules with
timers, things used with F (`use`), hidden shapes with `show`/`hide`, soldier spawns and waves with routes, `goto`,
the named west gate, failing objectives (`fail`, `failed`), `checkpoint`, and every test and action in the tables below that is not marked *later*. Using a *later* word
gives a "comes with stage N" problem.

Goal: script a mission from the level editor and the layout tool, without writing game code. Most logic is
"when the player **does something to a thing** (kills, uses, destroys, enters), **change the world** (give an
objective, unlock a door, bring in soldiers, end the mission)".

The system has three parts:

1. **Names** on layout shapes, so logic can talk about "the commander" instead of `s16`.
2. **Behaviours** on points (what F does to it, whether it can be blown up, whether it starts hidden).
3. **Logic** per level: a list of **objectives** and a list of **rules** (`when <condition> → do <actions>`).

All of it lives in the level's `layout.json`, so the editor saves it, `?live` reloads it, and
`layout.mjs check` validates it.

---

## 1. Names

Any shape (point, line, area, building) gets an optional `name`. Several shapes can share a name: that is a
**group**.

| Name | Shapes |
|---|---|
| `commander` | the officer behind the locked door |
| `flakgun` | both flak guns (a group of 2) |
| `radio` | both radio sets |
| `cmdDoor` | the commander's door (`s11`) |
| `convoy` | the two cars and the soldiers riding in |
| `plane` | the Bf 109 on the airfield |
| `yard` | an invisible **zone** area over the courtyard |

New area kind **`zone`**: invisible, no ground, used only by logic (`entered yard`). New point kind
**`marker`**: an invisible spot logic can send soldiers to (`goto convoy gateMarker`).

Hand-built gates are named in the level's `data.js` (`gates = [{ name: 'westGate', open: true }]`: how it stands at
the start) and built by the level's own code (`yard2.js` builds the west gate both ways and swaps them); after that
`open westGate`, `close westGate` and `opened westGate` work as on a shut door.

## 2. Behaviours on points

New point fields, set in the editor's point panel (a **Logic** section) or with `layout.mjs set`:

| Field | Meaning |
|---|---|
| `name` | see above |
| `hidden: true` | not in the world at the start; a `show` action brings it in (a soldier: `show` or `spawn`). Hidden soldiers are built out of the world (not drawn, not thinking, not counted). |
| `use` | what F does: `explosive`, `smash`, `take`, `switch`, `enter`, `custom`, or `target` (any point: a model or a built-in prop) |
| `prompt` | the F prompt text (each `use` has a default: ITEMS.prompts in `core/config/logic.js`) |
| `hold` | s to hold F (default: explosive 2, others 0); letting go or turning away starts over; a bar shows under the prompt |
| `fuse` | explosive: s from planting to the blast (default 5); the bomb ticks (the ticking clip, from the bomb: quieter further off), twice as fast in the last ITEMS.fastT s (2) |
| `bomb` | explosive: the time bomb model put on it while it ticks (default ITEMS.bombModel `time_bomb_box`: the time bomb with a dark green box for its circuit board), on its top at the side the player planted it from |
| `blast` | its blast in grenades (radius, fireball, same damage; default ITEMS.blast 2.5). 2 and up is a **big** explosion (BIG_BLAST): the giant explosion clip, more fireballs, the screen shaking within 50 m of it, hardest close by (any big blast) |
| `fragile` | any shot or blast that reaches it destroys it too (a radio: shoot it, or a grenade from afar) |
| `effect` | what destroying it looks like: `blast`, `sparks` (the sparks clip from it and sparks flying out of it for SPARKS.t s) or `smoke`. Default: `smash` and fragile things `sparks`, the others `blast` |
| `wreck` | model it turns into when destroyed (e.g. `radio_tornister` → `radio_tornister_destroyed`, `flak18` → `flak18_destroyed`, `flak37` → `flak37_destroyed`; bundled because it is named here); none = it stays and smokes for a while. Blown up, it smokes a while either way |
| `needs` | a `take` thing (its name or id) the player must carry to use it: "Needs papers" until then. Works on a shut, locked door too: F with it unlocks and opens the door |

A big thing (a gun, a plane) can be used from anywhere along its footprint, within ITEMS.reach m of its edge; a
small one from the usual 1.6 m. A bomb's blast is a grenade's damage with `blast` × its size (3: about 20 m), so plant and run.
A radio set broken stops the radio chatter that played from it.

What each `use` does and which **state** it gives the shape:

| use | Player does | State after |
|---|---|---|
| `explosive` | holds F → time bomb put on it, ticking, blast | `armed`, then `destroyed` |
| `smash` | F → destroyed at once (with its effect: a radio sparks) | `destroyed` |
| `take` | F → item gone from the world, carried | `taken` |
| `switch` | F → toggles | `on` / `off` |
| `enter` | F → (vehicle, plane, ladder…) | `used` |
| `custom` | F → nothing by itself; a rule reacts | `used` |
| `target` | nothing (no F prompt): a thing only the logic blows up (`destroy X`), or a shot or blast when it is `fragile` | `destroyed` |

Some imported models are things to use wherever they are placed (`MODEL_USE` in `world/layout/kinds.js`; prompt, message and sound:
`ITEMS.models` in `core/config/logic.js`): the `documents` stack
(misc) is a `take` thing with its own prompt ("Press F to pick up documents"), message ("Picked up documents") and paper-rustle sound.
The editor and the layout tool's `add` write `use: take` on the point (give it a `name` to test `taken documents` / `needs documents`);
a point without `use` still gets it in the game.

Doors already have states `locked` / `shut` / `open`; soldiers have `alive` / `alerted` (on edge) / in `combat` (fighting) / `dead`. The same words everywhere: **alerted** = on edge, **combat** = fighting.

### Soldiers that arrive later (reinforcements, waves)

Extra fields on an enemy point (all optional; an action can override them for one spawn, see `spawn` below):

| Field | Default | Meaning |
|---|---|---|
| `alerted` | off | tag (the editor's Tags row: tags mix freely, except that `combat` rules out `alerted` and `stay`). **Alerted** (on edge): he knows the player is about, not where. Gun at the ready, looks round more on guard, walks carefully, notices the player further off (x ENEMY_WARY.notice) and in a wider view cone (x cone), hears further (x hear), no chatting, never caught off guard by a sneak attack, sees grenades as in a fight. He is not fighting yet: he still has to see or hear the player |
| `combat` | off | knows where the player is and **comes to fight him**. With a route he still goes along it, and leaves it to fight once he sees the player; without one he hunts him at once (alerted too) |
| `route` | — | name (or id) of a `route` line he goes along once, from its first point. Without it the current rule applies (a patrol line starting within 2 m of him) |
| `pace` | `walk` | `walk` (ENEMY.routeWalk, 1.3 m/s) or `run` (ENEMY.routeRun, 3.4 m/s) along the route |
| `atEnd` | `patrol` | at the route's last point: `patrol` (walk it back and forth, pausing at each point as patrols do), `hold` (stay and guard there), `attack` (hunt the player), `search` (look for the player round there: not alerted and not knowing where he is, he walks spot to spot round the end, each further out, gun at the ready, looking round at each, and starts again close in after a while; he fights once he spots or hears him. ENEMY_KNOW seekR / seekSpots / seekSpeed, his rating's `search`) |
| `stick` | off | keep to the route whatever happens, firing when the player is in front of him (default: a soldier who notices the player breaks off and fights) |
| `stay` | off | **stay put**: he keeps to his spot and what he is doing (guard, patrol, route) until he goes into combat himself: he sees the player, is hit, the player bumps into him, or the level logic alerts him (enemies/combat.js staysPut). Shots, footsteps, grenades landing, blasts nearby, near misses and comrades' call-outs only put him **on edge** (as `alerted`, wider view cone included) and turn him toward the noise where he stands for a while; a grenade he spots leaves him be. Once alerted he fights and moves as any other. Editor: **Stay put** |
| `aggressive` | off | once alerted he **rushes the player**: only a moment in each cover before the next one closer (or straight at him), mostly in the open closing in instead of holding at range, faster, pushes on soon out of sight, charges a reloading player whatever his rating (ENEMY_AGGRESSIVE; enemies/tactics.js). Spawned copies have it when the placed soldier has. Editor: **Aggressive** |
| `mount` | — | name or id of a machine gun point (model `mg34` / `mg42`): he mans it and **never moves**. On watch the gun sweeps slowly; alerted, he fires it at the player inside its arc (MG.mount.yaw); once the player has been behind its arc ENEMY_MG.post.leaveT s he lets go and fires his own gun (a Luger unless `weapon` is set; no grenades unless `grenades` is) from where he stands, back on it once the player is in its arc again. Put the gun anywhere (a crate, a vehicle: its `y`) and give him the `y` of the floor he stands on. Editor: the MG point's **Add gunner**, or a soldier's **Mans MG** (enemies/mgman.js postStep) |

Without a route, `atEnd` acts where he is placed: `search` (look for the player round there from the moment he comes in) or `attack`; the editor shows this as **Then** on a soldier with no route.

These work on any soldier, not only hidden ones: a soldier placed with `route` sets off along it when the mission starts.
Routes are drawn as lines of kind **`route`** ("Logic route" in the editor, orange, labelled with its name): a road
through the gate, a run from the trucks to the wall. A route may climb stairs, like patrols. A route point a soldier
cannot get nearer to for ENEMY.routeStall s (inside a wood, a wall, or taken by another man) counts as reached.

Spawned copies' bodies are cleared away LOGIC.bodyT s (60) after they die, once the player is LOGIC.bodyFar m (25)
from them, so long waves don't pile up bodies; they still count as killed.

## 3. Objectives and rules

In `layout.json`, top level:

```json
"logic": {
  "objectives": [ … ],
  "rules": [ … ]
}
```

### Objectives

```json
{ "id": "flak", "text": "Destroy the anti-aircraft guns ({n}/{of})", "done": "destroyed flakgun" }
```

| Field | Meaning |
|---|---|
| `id` | short id |
| `text` | on-screen text. `{n}` / `{of}` count the group in its `done` condition (1/2, 2/2) and update live |
| `show` | condition that gives it (default: given at the start) |
| `done` | condition that completes it (none = only a rule's `complete` action does) |
| `fail` | condition that fails it (none = only a rule's `fail` action does): struck out in red `[-]` in the list. Failing an objective does not end the mission: a rule with `when: "failed O"` and `end fail '…'` does |
| `optional` | shown greyed, not needed for the mission |

The current `after`, `enter`, `kills`, `unlocks` fields become conditions/rules (`show: "done X"`,
`done: "entered zone"`, `done: "killed all"`, a rule with `unlock`); `data.js` objectives keep working until moved.

### Rules

```json
{ "id": "convoy", "when": "done commander", "do": ["wait 3", "show convoy", "open westGate", "attack convoy"] }
```

| Field | Meaning |
|---|---|
| `id` | short id (shown in debug and the editor) |
| `when` | condition |
| `do` | actions, run in order (`wait` pauses the list) |
| `repeat` | fire again each time the condition becomes true again (default: once) |
| `delay` | s between the condition being met and the first run (default `-`: at once) |
| `every` | s between runs after the first (default `-`: runs once) — this makes **waves** |
| `times` | how many runs in all with `every` (default `-`: no limit) |
| `until` | condition that stops further runs (e.g. the player reached the plane) |
| `note` | your own comment |

The timer starts when `when` first becomes true and keeps running after that (the player leaving the zone
does not stop it); only `until` or `times` ends it.

### Conditions

Short text, one atom or several joined with `and` / `or` / `not` / brackets. `X` is a name.

| Atom | True when |
|---|---|
| `killed X` | every soldier named X is dead (`killed 2 of X`, `killed any X`) |
| `killed all` | every soldier in the level is dead |
| `spotted X` | any soldier named X has spotted the player and is fighting (the old word `alerted X` still reads as this) |
| `destroyed X` | every thing named X is destroyed (`destroyed any X`, `destroyed 1 of X`); counts for `{n}/{of}` |
| `armed X` | a charge is ticking on X |
| `used X` / `taken X` / `on X` | X used with F at least once / picked up / a switch that is on |
| `has X` | player carries the taken thing X |
| `opened X` / `unlocked X` | door state |
| `entered X` | player is inside zone X (`not entered X` for outside) |
| `seen X` | thing or soldier X is in the player's view: in front of him (LOGIC_SEEN.cone), near enough (range) and nothing in the way |
| `done O` / `given O` / `failed O` | objective state |
| `flag F` | a flag set by `set F` |
| `time N` | mission clock ≥ N s |
| `spawned X` | soldiers X have been brought in at least once (`spawned 3 of X` counts copies too; soldiers placed without `hidden` count from the start) |
| `finished R` | rule R has run its last time (`times` reached or `until` met) and its actions are done — e.g. "survived every wave" |

Example: `"done flak and done radio"`, `"entered yard and not spotted guards"`.

### Actions

| Action | Does |
|---|---|
| `give O` / `complete O` / `fail O` | objectives (the on-screen list pops up as now); a done or failed objective stays so |
| `text O '…'` | rewords an objective |
| `unlock X` / `lock X` / `open X` / `close X` | shut doors (by shape id or name); `open` / `close` also hand-built gates (`westGate`) |
| `alert X` | soldiers X are **alerted** (as the `alerted` tag): they know the player is about, not where |
| `attack X` | soldiers X know where the player is and **go at him** (as the `combat` tag) |
| `show X` / `hide X` | brings hidden points (props, models, cars, things used with F, soldiers) into the world or takes them out. A hidden thing used with F can't be used; a hidden soldier doesn't count for `killed` |
| `spawn X [alerted|combat] [run|walk] [stick] [route=R] [atEnd=…] [max=N]` | brings in a **fresh copy** of the soldiers placed as X (usually hidden), where they were placed, each time it runs (so one placed group can be a wave again and again). The words override the soldiers' own fields for this spawn. `max=N`: skip this run while N or more soldiers of X are still alive |
| `destroy X` / `explode X` | things X blown up (blast, then wreck or smoke) / a blast at thing or marker X, nothing else changes |
| `flash X [size=N]` | a muzzle flash (the guns' own, scaled up: N × a rifle's, LOGIC.flashSize unless given) at marker or thing X for LOGIC.flashT s, turned the way it faces: a field gun firing. Put a marker at the muzzle, turned with the barrel (the courtyard's `pakMuzzle`) |
| `goto X M [walk] [search]` | soldiers X run (or walk) to marker M, ignoring the player on the way, and stay there (combat ones fight once there); with `search` they look for the player round it once there (as atEnd `search`). Several stand round it ENEMY.gotoSpread m apart |
| `say '…' [N]` | a line at the top of the screen for N s (default LOGIC.sayT) |
| `checkpoint` | saves the game in the level's own checkpoint slot (not one of the 10 typewriter slots) and shows LOGIC.checkpointText; dying or `end fail` goes back to the newest save, checkpoint or typewriter. A fresh start of the level clears it |
| `sound S [at=X] [fade=N] [gain=N]` | plays sound S (LOGIC_SOUNDS in `core/config/logic.js`; clips: CLIPS.logic in `audio/clips.js`; so far `truck`, `pak`): swelling in from silence over `fade` s to `gain`, heard from marker or thing X (quieter the further the player is as it starts, SOUND_FALL), or at full level everywhere without `at`. The words win over LOGIC_SOUNDS. New sounds: name the clip, Claude cuts it in |
| `music M` *(later)* | change music |
| `wait N` | pause this rule's list N s |
| `set F` / `clear F` | flags |
| `run R` | rule R's actions now (whatever its `when`) |
| `fade N` / `fade in N` | fade to black over N s (the list waits that long) / back from black |
| `end` / `end fail '…'` | mission complete (click → main menu) / mission failed (click → last save, as after dying) |
| `event '…'` | a **custom event**: a one-off thing the builder can't do, named in free text and built in code (below) |

### Custom events
For one-time set pieces too special for the words above (a plane crashing into the square, a bridge collapsing under a tank):
1. In the level editor, a rule's Do → *Custom → custom event* (or *+ Rule… → Custom event*), and name what happens in your own
   words: `event 'The convoy rams the gate'`. The Logic tab lists it under **✎ custom events to build**; the action shows
   *not built yet*. In the game it does nothing yet (with `?test` a line on screen says so; the console warns once).
2. Tell Claude what it should do. It is built in `src/levels/<id>/events.js` under exactly that name:
   `'The convoy rams the gate': api => { … }`. The editor then shows *✓ built* (on opening the level again).

`events.js` exports one object, name → `function(api)`. It has **no imports** (the editor and `layout.mjs` read it to tell built
from not built, and importing game modules from a level file would upset the module order); what it needs comes in `api`
(`logic/logic.js` EVENT_API, extended when an event needs more): `say(text, s)`, `act('spawn convoy combat')` (any action as
typed in a rule), `soldiers(n)` / `items(n)` / `doors(n)` / `zones(n)` / `markers(n)`, `player`, `S`, `LEVEL`, `flags`,
`objectives`, `time()`, `shootdown({ gun, at, wreck, flag })` (a firing flak gun shoots down a Spitfire that crashes at marker, zone
or point `at`, shows the hidden point `wreck` and sets `flag`; the gunner killed or off the gun first: it flies on. SHOOTDOWN in
`core/config/world.js`; the courtyard's *Fighter shot down*). It may return a number (the rule's list waits that many s) or a `function(dt)` called every frame until it
returns true (the list waits for it; a game saved and loaded mid-way goes on after it). Name the event as the thing that happens, so
the rule reads well: *When obj2 is done → event "The convoy rams the gate", checkpoint*.

## 4. The courtyard, written in this system

Shapes (names via the editor or `layout.mjs set`):

```
flak guns     name=flakgun use=explosive wreck=…
radio sets    name=radio   use=explosive wreck=radio_tornister_destroyed
s11 door      name=cmdDoor locked=true
officer       name=commander
2 cars + men  name=convoy hidden=true
Bf 109        name=plane use=enter prompt="Press F to take off"
hand-built    westGate (yard2.js)
```

Logic:

```json
"logic": {
  "objectives": [
    { "id": "flak",  "text": "Destroy the anti-aircraft guns ({n}/{of})", "done": "destroyed flakgun" },
    { "id": "radio", "text": "Destroy the radio equipment ({n}/{of})",     "done": "destroyed radio" },
    { "id": "commander", "text": "Kill the garrison commander", "show": "done flak and done radio", "done": "killed commander" },
    { "id": "plane", "text": "Steal an airplane from the airfield", "show": "done commander", "done": "used plane" }
  ],
  "rules": [
    { "id": "cmdDoor", "when": "done flak and done radio", "do": ["unlock cmdDoor", "say 'The commander is in the east wing.'"] },
    { "id": "convoy",  "when": "done commander", "do": ["wait 3", "show convoy", "open westGate", "attack convoy", "checkpoint"] },
    { "id": "end",     "when": "done plane", "do": ["fade 3", "end"] }
  ]
}
```

### Waves (an example, not part of the courtyard plan yet)

Four soldiers placed hidden by the trucks outside the gate, named `wave1`, with `route=gateRoad`
`pace=run` `atEnd=attack`; a zone `airfield` near the plane.

```json
{ "id": "counter", "when": "done commander", "delay": 20, "every": 45, "times": 3, "until": "entered airfield",
  "do": ["spawn wave1 combat max=6", "say 'Achtung! Da drüben!'"] }
```

20 s after the commander dies the first four come running in down `gateRoad` already hunting the player,
then four more every 45 s (none while 6 or more of them are still alive), three waves at most, none once
the player reaches the airfield. An objective can wait for it: `"done": "finished counter and killed wave1"`.

Without a timer (`delay`/`every` left at `-`) the same rule is a one-off ambush: `"when": "entered yard",
"do": ["spawn wave1"]`.

## 5. In the editor (built: docs/level-editor.md, "Level logic: the Logic tab")

- **Point panel → Logic section**: Name (with a list of names already used), Hidden at start, Use, Prompt,
  Hold, Fuse, Wreck (model picker), Needs. On a soldier: Alerted box, Route (picker of named route
  lines, or Draw route from him), Walk/Run, At end, Stick to route. The route is drawn from him
  with arrows while he is selected.
- **Rule row**: When, Delay, Every, Times, Until (each `-` by default), Do.
- **Logic tab** (beside the Shape tab): objectives and rules as cards, each with a plain-English sentence
  ("When the player is in yard → spawn wave1 combat, say "Ambush!"").
  - Conditions are built from drop-downs (not / test / all of - any one of - how many of / name, joined by and or or); **Text**
    switches to a text box (for brackets or and/or mixed) with the words that fit under it; **Use lists** goes back.
  - Actions are a verb drop-down (grouped: Objectives, Soldiers, Doors and things, Screen and flow, Mission) with
    the fields that verb needs (spawn: alerted, combat, stick, pace, route, at end, max).
  - **Templates** (+ Objective… / + Rule…): kill, destroy (n/of), reach a zone, pick up, use, next objective; mission
    complete / failed, unlock a door, ambush, waves, checkpoint, a line in a zone. They fill in names from the level.
  - A **check** at the top lists the problems (the same as `layout.mjs check`, from `src/logic/check.js`); click one
    to open its card or pick its shape; cards show a ⚠ count. Where a level has none of a kind yet (no zones),
    it says how to make one.
  - Clicking a card outlines every shape it mentions (green = condition, orange = action); ⌖ beside a name finds
    it on the map; hidden shapes are always drawn faint. ↑↓ reorder, Duplicate, Delete, Ctrl+Z.
- **▶ Play here** with a **"start after"** box: pick rules/objectives to treat as already done, so you can
  test the convoy without blowing up four things first.

## 6. Layout tool and checks

```
node tools/layout.mjs courtyard logic                       # all objectives and rules, one line each
node tools/layout.mjs courtyard set s11 name=cmdDoor
node tools/layout.mjs courtyard obj add '{"id":"radio","text":"…","done":"destroyed radio"}'
node tools/layout.mjs courtyard rule add '{"id":"end","when":"done plane","do":["fade 3","end"]}'
node tools/layout.mjs courtyard rule set end do='["fade 4","end"]'
node tools/layout.mjs courtyard set s40 name=wave1 hidden=true route=gateRoad pace=run atEnd=attack
node tools/layout.mjs courtyard add '{"kind":"route","name":"gateRoad","pts":[[-70,5],[-58,5],[-50,2]]}'
```

`logic` and `check` also list the custom events and which are built (`TO BUILD` / `built`). `check` (and every change) reports: text it cannot read, names with no such soldier / zone / shut door or gate /
point / route line / marker / objective / rule, an objective nothing completes, a rule with no `when` that nothing
runs, a flag tested but never set, `times`/`until` without `every`, one name on shapes of different sorts, a
`show` of something not hidden, a hidden shape no rule shows (or spawns), wrong `pace` / `atEnd` values, a
`failed O` that nothing can fail, objectives with no rule that ends the mission (`end`: finishing them would do
nothing), an objective testing itself (`done O` on O), `killed N of X` / `destroyed N of X` with fewer than N called X
(and no spawn of X), a rule that runs itself before any wait (it would run over and over at once), actions after `end`
(never run). The checks are `src/logic/check.js`, shared with the editor's Logic tab. *Later:* circular `show`/`done` chains.

In game (`?test`): `__g.logic()` returns objectives, rules (waiting / timer / finished, runs), flags, named doors,
soldiers (alive / in the world, how many spawned), zones, hidden points (shown or not), gates, and any text it could
not read; `__g.rule('convoy')` runs a rule's actions;
`__g.completeObjective('flak')` completes an objective. Bad text is also printed on the console at load.

## 7. How it runs (implementation notes)

- `src/logic/parse.js` (text → plain objects; no imports, so `tools/layout.mjs` uses the same reader for its
  checks), `src/logic/check.js` (the problem checks: layout tool and editor) and `src/logic/describe.js` (conditions
  in parts and in words, actions back to text: the editor only) and `src/logic/logic.js` (compiles conditions to functions at load, checks them every `LOGIC.tick`
  = 0.25 s in play, runs action lists every frame). `objectives.js` keeps the list and the popup.
- Conditions read the game's own state (soldiers alive/alert, doors, player position, objectives, flags), so
  game systems need no extra calls and saved games stay right. Up to four passes per check, so a chain
  (objective done → next given → rule) settles in the same tick.
- Saved games store the logic (flags, rule states, timers, lists under way), the doors (locked / open) and the
  things used with F (state, fuse left, what is carried; wrecks and taken things are put back that way).
- `show`/`hide` (`src/logic/world.js`) use `placeShape` / `removeShape`; hidden points are not placed at the
  start (`world/layout/build.js` keeps every point in `points`). Both, and the west gate, go through
  `world/swap.js` (what a build added to the scene, collision, shootables, lights: out and back in); the walk grid
  and ray grid notice the changed lists themselves.
- Soldiers: `enemies/soldiers.js` keeps every soldier built in `soldiers` (hidden ones too, then the copies);
  `enemies` holds those in the world. `spawn` builds a copy of the placed soldier at runtime; restart removes the
  copies. A soldier with a route (`enemies/route.js`) goes along it point by point (`path.js` steering round
  things), then does `atEnd`; `combat` turns into the hunt on his first frame in play (`combat.js huntPlayer`).
  between its points), then does `atEnd`; `combat` sets him to the hunting state on arrival.
- Rule timers (`delay`, `every`, runs done) are part of the saved logic state.
- Saved games store logic state (flags, fired rules, running rule lists with their wait left, things used with F,
  points shown or hidden, gates), every soldier by index (copies rebuilt from their template and spawn words, who is
  out of the world, routes under way) and restore it; restart resets it.
- Data only in `layout.json`; no map positions in systems.

## 8. Build order (once this is approved)

1. **Built.** Names, `zone`, `marker`; logic parser and runner (with `delay`/`every`/`times`/`until`);
   objectives moved onto it; `killed`, `alerted`, `entered`, `opened`, `unlocked`, `done`, `given`, `flag`,
   `time`, `finished`; door actions, `alert`, `say`, `wait`, `set`/`clear`, `run`, `fade`, `end`; layout tool
   `logic` / `obj` / `rule` + check. (The editor's Logic panel is stage 4: until then names and logic are set
   with the layout tool; zones and markers can already be drawn in the editor.)
2. **Built.** `use` behaviours (`src/logic/items.js`): `explosive` (hold, fuse, blast, wreck or smoke), `take` /
   `needs` (things and doors), `switch`, `enter`, `custom`; tests `destroyed`, `armed`, `used`, `taken`, `on`,
   `has`; actions `destroy`, `explode`; items in saved games.
3. **Built.** `hidden` + `show`/`hide` (points and soldiers), `goto`; the named west gate (`open`/`close`/
   `opened`); `route` lines, soldier `alerted`/`combat`/`route`/`pace`/`atEnd`/`stick`; `spawn` copies (`max`), `spawned`;
   spawned bodies cleared away; all of it in saved games.
4. **Built.** Editor: Name on every shape, point Logic section (Draw route), Logic tab (word lists, red lines from the
   game's own reader, map outlines), "Start after" for Play here (`?after=`: logic/logic.js startAfter).
   **Built** later: objective `fail`, `failed`, `fail O`, `checkpoint` (`save.js` checkpoint slot); the Logic tab's
   drop-down conditions and actions, sentences, templates and the shared check.
5. Courtyard mission wired up as in §4.
