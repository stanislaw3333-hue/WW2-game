# Level editor

A top-down vector editor for level layouts. You draw areas, lines and points with real widths and smooth curves (no 1 m squares),
save, and the game rebuilds itself. Open it with `/builder`, or by hand:

```bash
npm run serve
```

Then open http://localhost:8080/editor/ (pick the level at the top). **Open in game ↗** opens `index.html?test&live&level=<id>`:
with `?live` the game reloads by itself after every save. A game in progress comes back paused at the same spot (click to carry on),
so you can stand somewhere, change it in the editor, press Ctrl+S and look.

## Try it at once: test start and ▶ Play here
Press **T** to put the test start (a dashed cyan diamond) at the cursor, **Shift+T** to turn it to face the cursor. Inside a building with
a storey picked in the top bar's Storey menu, it starts on that floor. **▶ Play here** saves (if needed) and opens the game there, paused:
click to play. Dying or restarting puts you back there. Tick **God** beside it for godmode (no damage, endless ammo), **Raygun** for the dev ray gun in hand (key 7: full auto, endless, every hit kills, no spread), **AI info** (on by default) for a small box over each soldier near you, fading with distance; in the game **P** shows or hides it whether ticked or not (ticked: shown at the start; Esc pauses). Line 1 (e.g. `alerted lv5 12m`): his state (idle; alerted = on edge or turned to a noise; COMBAT = fighting you), his AI level 1..10, his distance from you in m. Line 2 (e.g. `walk4 run9 gun40 x0.6`), his hearing now in m: `walk4` he hears your footsteps walking within 4 m, `run9` running within 9 m, `gun40` a rifle shot within 40 m; `x0.6` (only when shown) loud things near him (a firing flak gun, a radio, talk) cut his hearing to 0.6 of normal, already counted in the three numbers. The bar: his notice meter, filling while he sees you; full (red): he has noticed you. Without a test start,
Play here starts at the level's Player start. The test start is kept in this browser per level, not in the layout (the Level panel, with
nothing selected, shows and edits it; *Clear* drops it). **Start after** (same panel): tick objectives and rules to count as already done
when Play here starts the game (objectives completed, rules' actions run at once, waits skipped), to try a late part of a mission at once.
The same list is in the top bar's **Done ▾** button beside God and Passive (open at any time; *All objectives* / *None*); its label
counts the ones ticked.
In the game this is `index.html?…&at=x,z,yaw[,y]&after=id,id&god`.

**Check** (top bar) lists the layout's problems as it is now, unsaved changes included (`node tools/layout.mjs <id> check`): no player
start, soldiers in walls, doors off walls, and so on. The map rings a door or window with no wall within 2 m, and stairs outside every
building, in red (the Point tool's ghost too, and the status line says so when one is placed or moved there): the game builds nothing for them.

## Level logic: the Logic tab
The right panel has two tabs. **Shape**: the level, or the picked shape, and the list of shapes. **Logic** (the panel widens): the
level's **objectives** and **rules** as cards (docs/logic.md has every word). A closed card is one line and a sentence ("given at the
start · done when every soldier is dead"); click it to open.
- **Only the picked shape's logic**: with one shape picked on the map, the Logic tab shows only the objectives and rules that use it
  (by its id or its Name); the bar on top says so. **Show all logic** there lists every card again; picking another shape filters
  again, nothing picked shows all. Cards you add while it is picked stay in view.
- **Quickest way to an objective**: click the thing on the map (a soldier, a thing with a Use, a zone, a shut door). The Shape tab's
  **Mission logic** section has *Make it an objective: Kill the commander* (or Destroy / Find / Use / Reach / Open), which adds it and
  opens it in the Logic tab; with the Logic tab open, *+ Objective…* starts with *From the picked …*. The same section lists the
  objectives and rules that use the shape (**Used by**, click to open one). A group of several with one Name gets a live count (2/3).
- **Make a rule** (same section) starts the rule usually made for that shape, open in the Logic tab to finish: a locked door *unlock it
  when…*, a hidden one *bring it in when…*, a zone *when the player walks in…*, a marker *an explosion here when…*, a soldier *when they
  spot the player…*, a thing with a Use *when it is used / destroyed / picked up / switched on…*. What starts it (the first objective
  done, else 10 s) and what it says are placeholders: change them in the card. If a rule already does it, the button reads *Edit rule <id>: …* and opens that one instead of making a second.
- **◎ beside every name** picks it on the map: the things that fit are outlined in cyan, click one (a named shape gives its name,
  so its whole group); Esc cancels. ⌖ finds the one set. **✎ Draw** beside a zone draws a new one there and then (click its
  corners, double-click or Enter): it is named zone1, zone2… and goes into the condition.
- **Something appearing later** (soldiers, a prop, a vehicle): tick *Hidden at start* on it, then *Make a rule: bring it in when…*.
  In the rule's When pick what starts it: *player in zone* (✎ Draw a box for it), a thing *destroyed / used / picked up /
  switched on* (◎ picks a named group; one of a group is in the list by its id: *s76: only this flak37 (one of flakgun)*), *soldiers killed* (one by his id, or a named group), or an objective
  *given / done / failed*. Do: *show* brings in the placed ones once; *spawn* brings a fresh copy of soldiers each time.
- **Start from a template**: *+ Objective…* (kill, destroy with n/of, reach a zone, pick up, use, the next one after the last) and
  *+ Rule…* (mission complete when every objective is done, mission failed when…, unlock a door, ambush in a zone, waves, checkpoint,
  a line on screen in a zone). Names are filled in from the level; change them in the card.
- **Conditions** (Given, Done, Fails, When, Until) are rows: *not*, the test (objective done, soldiers killed, player in
  zone…), *all of / any one of / how many of* for groups, and the name from a list of what this level has (⌖ finds it on the map). *+ and…*
  adds a test; the and / or switch joins them. *Text* edits the whole condition as text (brackets, and and or mixed) with the
  words that fit under it (↑↓, Tab); *Use lists* goes back. *never* / *at the start* / *only by a rule* leave it out.
- **Custom event** (Do → *Custom*, or the *Custom event* rule template): a free-text name for a one-off event the builder can't do
  ("The convoy rams the gate"). Tell Claude what it does; it is built in `src/levels/<id>/events.js` under that name. Until then the
  action says *not built yet* and the top of the tab lists it under **✎ custom events to build** (docs/logic.md "Custom events").
- **Do**: one row per action, a drop-down of what it does and the fields it needs (spawn: alerted, stick to route, pace, route,
  what to do at the end, max alive). ↑ ↓ × per row; *+ Add an action…* at the bottom. *Timing and repeats*: Delay, Every,
  Times, Until, Repeat.
- **Objectives** have Text (*+ n/of* adds the live count), Given, Done, **Fails** (struck out in red once true; a rule with
  `failed …` ends the mission) and *optional*. Their card lists the rules that use them.
- **The check** at the top: the problems in the mission logic (the same as `layout.mjs check`). Click one to open its card or
  pick its shape; a card with problems shows ⚠. Where the level has none of a thing yet (no zones), it says how to make one.
  It also catches dead ends: objectives with no rule that ends the mission (click it: the *Mission complete when every
  objective is done* rule is added), an objective testing itself, *2 of boss* when only one is called boss, a rule that runs
  itself before any wait, actions after *end*.
- **Renaming carries the logic along**: a new Id on an objective or rule, or a new Name on the last shape(s) of a name (Shape
  tab, or *Name all* on several), changes every condition and action that used the old one (the status line says how many).
  Clearing the last shape's Name points them at its id. An Id that can't be used (a space, taken) is refused, saying why.
- Click a card: what it tests is outlined green on the map, what it acts on orange. ↑ ↓, Duplicate, Delete under each card;
  Ctrl+Z undoes.

Every shape has a **Name** (Shape tab, under Kind; the names used so far in a list): what the logic calls it, one name on several shapes
makes a group. A point's **Logic** section: *Hidden at start* (drawn faint; a rule's `show` or `spawn` brings it in), *Use (F)*
with Prompt, Hold, *Fragile* (a shot or blast breaks it), *Effect* (blast / sparks / smoke), Wreck (a model), Fuse, *Bomb* (the time bomb put on it), *Blast × grenade*, Needs. On a soldier: *Alerted*, *Route* (a named **Logic route** line) or **Draw route**
(click his way in from him: it becomes a route named after him), *Pace*, *At end*, *Stick to route*; his route is drawn from him while he
is picked. Zones (Area tool) and markers (Point tool) are drawn as usual and named.

## What you can draw
| Tool | Kinds | Notes |
|---|---|---|
| **Area** (A) | grass, dark grass, dirt, bare earth, crop field, cobbles, flagstones, dark paving, **custom floor**, **forest**, **meadow**, **scrub**, **woods**, **water** | **Custom floor**: a flat floor with your own texture (🖼 beside *Texture*), *Tile m* = metres per repeat (0 = the texture's own). Forest gets a tree line round its edge and can't be entered; its *Style* picks its look (below). Meadow: tufts of tall grass. Scrub: bushes, young firs and grass. Woods: trees standing apart (*Spacing* m) that you can walk between, from its *Style* (default mixed woodland). None of these three grow trees or tufts on roads, in buildings or by the player start. Water gets reeds and a solid bank. Field gets wheat rows. **Sound focus** (invisible): where the background sounds (wind, air siren, battle loop, distant flak and explosions, aircraft) are loudest: full inside, falling off over *Fade m* outside its edge to *Far level %*, with a *dB* box for each sound (0 = as it is, -6 = half, +6 = twice). Several: each sound takes its loudest. The courtyard's `courtyardSound` covers both yards (SOUND_FOCUS in `world/layout/kinds.js`). |
| **Line** (L) | cobbled road, paved road, dirt track, footpath, fence, stone wall, **custom wall**, **plant wall**, hedge, **shrub wall**, tree line, sandbags, barbed wire, patrol route, logic route | Roads and tracks have a width (m) and their texture runs along them. Walls and hedges have width and height. **Custom wall**: a solid wall (blocks the player, soldiers and shots) of any *Width* (thickness) and *Height* with your own *Texture* and *Tile m*, like the custom floor. **Plant wall**: the same for bushes and trees: a rounded, lumpy band (bulging sides, round top, domed ends) that blocks like a wall; give it a bush or leaves *Texture* and *Tile m*. A tree line has its forest on the left of the drawing direction (tick *Flip side* for the right). |
| **Point** (P) | player start, enemy soldier, shell crater, tree, hanging bulb, **Models & props**, **door**, **window**, **stairs**, poster, **wooden sign**, **map**, note | Drag the gold dot to turn it (15° steps; Shift = free). Enemies: soldier type, officer (ticked by default for the officer types; untick to make one an ordinary soldier), weapon, grenades. A note with *Map label* shows on the top-down map. **Models & props** opens the picker: the built-in props (crates (1)–(4), long and ammo crates under Army; trucks, car, tractor, bicycle under Vehicles; lamp post under Street; hay bale under Other) sit first in their category, followed by the imported models (docs/models.md). Every one shows a picture: built-in props, trees, craters and bulbs from `__g.thumbs()` in the game (`?test`; saved to `tools/editor/thumbs/`), imported models drawn by the editor itself, cropped to fill the square (docs/models.md). A placed model's panel has its *Category* and a *Texture* per material (docs/models.md); square crates have a *Texture* too. A **wooden sign** is a board on a post stuck in the ground (SIGN in `world/layout/kinds.js`): *Width*, *Height*, *Board y*, one or two *Posts*, *Both sides*, its *Texture* (any picture, on the board's front; picked with 🖼 the board takes the picture's proportions, keeping its area) and *Wood* (board and posts, default a MOH plank picture). A **map** is a sheet lying flat with your picture up (MAP in `world/layout/kinds.js`): dropped on a table, crate or other model it lies on top, like the documents (its *Height y*); *Width*, *Depth*, its *Texture* (picked with 🖼 the sheet takes the picture's proportions) and *Picture turn*; it reads from the side its dot points to. Every texture picker has **Picture ⟲ ⟳ ⇋** buttons: they turn and mirror the picture, every thumbnail shown as it will lie. On posters and signs that is their *Picture turn* / *Mirror picture* (also in the panel); on any other surface (areas, lines, walls, roofs, model pictures…) it goes into the texture ID: `<id>~r1` = a quarter turn to the right (`r2`, `r3`), `m` = mirrored after, e.g. `door_07@3~r1m` (`tools/texlib.mjs` turns the picture when it loads; the 🖼 preview shows it turned). A placed **Flak 18** has a *Firing* tick: its barrel goes up 20° (FLAK_GUN.elev) and it fires into the sky in slow bursts of 3 or 4 (Pak sound, muzzle flash) while a pilot sits on its right-hand seat; once he is alerted he hops off and fights with his Luger, and the gun stops (FLAK_GUN in `core/config/world.js`; the logic finds him as `<gun id>_crew`, or `<gun name>_crew`). With *Crew stays for shoot-down* ticked he never leaves the seat, alerted or not, until the gun has fired at the plane the level logic sends at it (`api.shootdown`): only killing him in time stops it (the meadow gun, `meadowFlak`). |

**Machine guns**: place the imported model `mg42` or `mg34` (Weapons) where the gun's bipod should stand, its *Height y* the top of what it rests on (0 on the ground, the top of sandbags, a crate or a sill), the gold turning dot where the muzzle should point (the editor shows it lying on its side, the game stands it up). In the game it rests on its unfolded bipod, legs spread, with its stock on the floor behind (or on the same top, when the floor is too far down). From behind it (`MG.useFrom`), F gets on it (the view locked behind it, endless rounds, an overheat meter on the bipod only), F again gets off, holding F takes it to carry (its drum and one spare; MG in `core/config/weapons.js`). Alerted soldiers man them too (never take them): one within 12 m runs to a free gun when the player is inside its arc with a clear line from it, fires it, and leaves it when the player is out of its arc or sight for a while (`ENEMY_MG`, `enemies/mgman.js`). The higher his AI rating, the likelier the idea comes to him (`ENEMY_MG.idea`, rolled once per gun). While one is on it, the player cannot use it; the player getting on it first sends the one on his way off, and he leaves that gun alone. Point a gun where it covers a way the player must come. A soldier can carry one too: his weapon `mg42` / `mg34`.

**Level settings** (nothing selected): ground, **sky** (the night sky, or an imported sky dome: a model imported with `cat=sky`, e.g. `ramelle_sky`), bounds.
| **Building** (B) | house, brick house, town house, stone farmhouse, barn, bunker, ruined house | **Rectangle** mode (default): click a corner, the next corner along one wall, then how deep. **Polygon** mode: click the corners (L-shapes etc.). |

## Buildings
A building is its footprint (the middle of its walls) plus settings from its preset, each changeable on the right:
storeys, storey height, textures (outside walls, inside walls, ceiling, floor, roof cover, **doors**, **windows**), wall thickness, roof
(gable, hip, flat, none), ruin (0–1). A new building has **no doors or windows**: you add them.
- **Windows**: Window points (Point tool) snap onto the nearest outer wall: width, height, sill, storey, *Light on* (off by default; on =
  the glowing lit pane), *Open hole* (no pane). **Windows on every wall…** (building panel) puts a Window point every so many metres along
  each wall on the storeys you choose, skipping doors and windows already there; each can then be moved or deleted. *Auto windows m* is
  the old built-in way (windows cut every so many metres, not editable one by one; 0 = none, the default for new buildings).
- **Doors**: a Door point snaps onto the nearest wall (or inner wall, or a Stone wall / Custom wall line: a doorway in it, the line made
  straight across it; its door no taller than the wall). *Door*: **Shut** (the default; E opens it, with the door sound;
  *Opens*: into the building (the default) or out of it, one way only, whoever opens it: the map shows the swing as a dashed quarter
  circle from the hinge (orange: out). *Locked* keeps it shut until a rule unlocks it: *Make a rule: unlock it when…*, or *Needs* a thing the player picked up), **Ajar** (stands 80% open, swung into the building: walk through, can't be used),
  or **Doorway** (an opening, no door). *Storey* puts it upstairs.
- **Doors / Windows textures** on the building give all its shut doors and windows that picture; a door or window's own *Texture* wins.
  Shut doors without any picture use `door_01` (DOOR_PICTURES in `world/layout/kinds.js`).
- **Stairs**: a Stairs point inside the building, at the foot of the flight, turned to face up it (gold dot). It climbs one storey from its *Storey*
  and cuts a hole in the floor above. Upper floors are walkable once a flight reaches them. The flight's length shows in the editor.
- **Roofs**: gable and hip need four corners (along the longer side); other shapes get a flat roof with a parapet.
- **Basements**: storeys below ground (the bunker preset has one). The ground is cut away over the building. Put a Stairs point with
  *Storey* −1 (Storey menu: *Basement 1*) to climb from the basement up to the ground floor. **Gun slits** turns the windows into narrow open slits.
- **No floor on** (e.g. `1, 2`): those storeys are built without a floor, so the storeys below run up through them into one tall room
  (a hangar or hall: 3 storeys with no floor on 1 and 2 is a 9 m high hall). The roof always sits on top of the last storey. `0` leaves
  bare ground inside. Layout tool: `set <id> noFloor=[1,2]`; `check` warns about stairs climbing to a missing floor.
- **Textures**: click **🖼** beside any texture box (building walls, floors, roofs, doors, windows; areas, custom floors and walls, roads, stone walls, posters) to
  pick a picture from the MOH catalogue: search names and tags (`green door`, `brick`), pick a folder, *Recently picked* or *Starred*;
  door boxes open on **Doors whole** (85 complete doors), window boxes on *Windows*. *m per repeat* (walls, floors, ground) sets how much
  of the world one copy covers. The chips above the pictures are the built-in materials; *(default)* clears it. You can still type a name
  or texture ID. Tags and stars are made on the texture library page (`/texlib/`).
- Faces are cut into pieces of 0.75 m or less, so the PS1-style texture warp stays small.
- **Ruin**: breaks the wall tops (corners stay higher), knocks out window panes and scatters rubble. From 0.35 the roof is gone; from 0.6 the top floor goes too.
- **Rooms**: draw **Inner wall** lines (Line tool) inside a building. Their ends snap onto the building's walls and onto other inner walls.
  An inner wall is one storey high (*Storey*), or tick *Every storey* to repeat it on each floor. Put Door points on it for doorways;
  each door makes a doorway only on its own storey. Inner walls of a ruin are broken too.
- **Storey menu** (top bar): pick the floor you're laying out. Inner walls, doors, stairs, soldiers and the props, models and crates inside
  buildings on other floors fade out and can't be picked, and new ones go on the chosen floor (a prop's *Height y* set to that floor; its
  *Storey* field moves it up or down a floor). *All storeys* shows everything.
- **Soldiers upstairs**: an Enemy point placed with a storey picked (or its *Storey* field set) stands on that floor of the building it is
  in (marked *1F*, *2F*; −1 a basement); his patrol route is on the same floor. Soldiers use stairs as the player does: they patrol, chase,
  take cover (by upper-floor walls and windows too), fight and throw grenades on any floor, go up and down flights to reach the player,
  and open shut doors that are not locked as they walk through.
- Moving a building carries its doors, windows, stairs, inner walls and what stands inside with it. *Reset to preset* drops your changes
  (textures stay; still no auto windows).
- Indoors (siren muffled) and footstep sounds (wood upstairs and on board floors) are set up from the buildings automatically.
- Not yet: a different floor per room, balconies, furniture, and soldiers that use stairs or upper floors.

- **Texture** (areas except water, and roads, tracks and footpaths): give one shape another ground picture than its kind's, e.g. a dirt
  area with your own mud. The menu lists the built-in ground materials and every **ground** slot made on the texture library page
  (`/texlib/`, "(library)"). The level's **Ground** (no shape selected) offers the same list. No code needed for a new ground look.
- **Smooth** (on by default for new shapes): the shape is a smooth curve *through* its points. Untick it for straight edges and sharp corners.
- **Order**: shapes later in the list are drawn on top (a road drawn after a field covers it). Use `[` / `]` or the buttons to reorder.
- **Patrols**: start a patrol line within 2 m of a soldier and he walks it.
- **Forest styles** (*Style* on forest areas, tree lines and woods; FOREST_STYLES in `src/world/layout/kinds.js`): broadleaf (summer green),
  pine and spruce (dark), mixed woodland, autumn (yellow and brown), young birch (light green), bare winter trees (grey); none = the
  built-in dark forest. A style gives the tree line MOH plant pictures (undergrowth with ragged tops, treetop strips, whole-tree cards,
  and leaf clumps sticking out, in the style's colour); its tree models (category *trees*) are what woods areas of that style
  stand about. To make another style, copy an entry there: its pictures are texture IDs (`MOH sorted/Plants`), copied into
  the game by the build only when a layout uses the style; a woods area's tree models are bundled the same way. *Shrub wall* (a line) is a thick
  wall of shrubs from one MOH hedge picture (LINES.shrubwall `pic`).
- **Bounds** (no shape selected): how far the player may go, shown as the dashed gold box. Close the edges with forest, walls or water.
- **Old sketch**: for a level with a square sketch (`src/levels/<id>/sketch.js`), tick it to trace over the old drawing.

## Copying
- **Duplicate** (Ctrl+D): a copy beside it. A building comes with its doors, windows, stairs, inner walls and what stands in it, one
  width plus 2 m to the east, so a street of the same house is a few presses.
- **Copy** / paste (Ctrl+C, Ctrl+V): the picked shapes and their parts, pasted with its middle at the cursor, in this level or another
  (kept in this browser).
- **A soldier copied** (Duplicate or Copy / paste, in his own level) keeps his logic: a named one's copy has the same Name, so every
  rule and objective using that name covers it too (killed counts both, spawn brings both). One the logic calls by his id gets a
  Name (infantry1…) shared with the copy, and the logic follows to it. His patrol line (one starting within 2 m of him) is copied
  with him, so the copy walks the same pattern from his own spot; a Route (where he goes) stays the same line.
- Every shape has its own id (shown in the panel's title, s12…). A Name cannot be another shape's id.
- **Copy style** / **Paste style** (Ctrl+Shift+C, Ctrl+Shift+V, or the buttons): every setting and texture of a shape, not where it is,
  onto another of the same type (a point: the same kind, e.g. door to door, soldier to soldier). **Paste on every …** gives every shape
  of that kind in the level the style, e.g. all houses the same walls, doors and windows.
- **Save kind…** (an area or a line picked): its kind, settings and textures kept under a name in a category of your own; they are
  listed under **Saved kinds** below the Area / Line kinds, to draw more like it. ✕ deletes a saved kind, or a category with its kinds
  (shapes drawn with them stay). Kept in `tools/editor/kinds.json`, for every level.
- **Models stack**: a model put or dragged onto another stands on it (its Height y follows), and moving a table carries what stands on it.
- **Props stand on the ground**: on the ground floor a point's *Height y* is measured from the ground drawn under it (an area, a road
  or a hill: they lie a few cm up, a hill much more), so 0 is always on top of it, never sunk in. Upper floors (a storey set) keep y as
  the height itself.

## Keys and mouse
Click points, then double-click or Enter to finish. Backspace removes the last point while drawing, Esc cancels (Esc again: back to Select).
**Point tool**: a faint copy of the point follows the cursor, where and how it would be placed (doors and windows snapped onto their
wall). Each click places one; R / Shift+R turn the next one 15° (kept per kind). Esc or V goes back to Select.
**Select**: the shape a click would pick is outlined, and the cursor shows what a drag does (move, a corner, add a corner). Drag a shape
to move it, drag a white square to move a point, drag a small dot between points to add one, and Alt+click a square to remove it.
Shapes on top of each other: click again on the same spot for the next one under it (the status line names every shape there,
▶ the one picked); an area you move goes on top of the others (drawn last, in the game too), so one can be laid on another; a picked shape can be dragged out from under the
others (a building from under its doors). Areas lie under everything, so a drag that starts on an area not picked draws a box instead.
**Several at once**: drag a box on open ground (or an area not picked) to pick everything wholly inside it; Ctrl+click adds or drops
one (Ctrl+box adds). Drag any of them to move them all with their parts. The panel then shows what is picked, **Name all** (one name
for all: a group for the level logic), *Hidden at start*, Duplicate, Copy, Zoom to them, Delete and Paste style.
Arrows nudge the picked shapes one grid step (Shift: 0.1 m; a run of presses is one undo). Del deletes them (a building takes its
doors, windows, stairs and inner walls; the props in it stay). Ctrl+D duplicates, Ctrl+C / Ctrl+V copy and paste at the cursor,
Ctrl+Shift+C / V copy and paste style, R turns points 15° (Shift+R the other way), T / Shift+T place and turn the test start.
A selected building, stone wall, custom wall or inner wall shows each wall's length; while moving, the footer shows how far.
Ctrl+Z / Ctrl+Y undo and redo. Ctrl+S saves.
Pan with right or middle drag, or Space+drag. The wheel zooms. F zooms to the picked shapes (nothing picked, or Shift+F: the level).
**Shape list** (right, under the panel): the filter box shows the shapes whose kind, id, name, model, soldier type, use or note
text has every word typed (`crate ammo`, `enemy hidden`, `s12`); names show in gold, hidden ones with ◌. Click picks and shows
one, Ctrl+click adds it, double-click zooms to it; **Pick all** picks everything the list shows.
Snapping goes to the grid step and to existing corners within 8 px. Hold Shift to place freely. Ctrl while drawing keeps 15° angles and whole grid steps.

## In-game edit mode
Dress a level from inside the game. Open it with `?edit` (e.g. http://localhost:8080/index.html?edit&level=testbed; the dev server must be
running), start playing, and press **F2**. The soldiers freeze, and you fly freely:

| Key | Does |
|---|---|
| WASD, Space / C, Shift | fly; up / down; faster |
| mouse | look (click once to capture the mouse) |
| Q / E | what to place: crates, ammo crate, hay bale, lamp post, shell crater, trucks, car, tractor, bicycle, every imported model |
| wheel | turn it 15° (Shift: 5°) |
| left click | place it where the green ghost stands. Crates and models stand on what you aim at, so you can stack crates or put a model on a roof |
| right click | pick up the prop under the crosshair; left click drops it in its new place, Esc puts it back, Delete removes it |
| Ctrl+Z | undo (as far back as you like) |
| Y | snap to a 0.5 m grid on / off |
| F2 | back to playing, where you are |

Every change shows straight away and is saved to the level's `layout.json`, so the level editor shows it too. The game doesn't reload while
you're in edit mode. If the layout was changed in the editor since the page loaded, the overlay asks you to reload first.
It edits props and models only. Draw ground, roads, walls, buildings and soldiers in the editor.
Soldiers find their own way round props (`src/enemies/path.js`: a walk grid built from the collision, rebuilt as you place things),
so a tank across a road is fine. Leave at least a doorway's width (1.2 m) where you want them to get through.
An enemy point's **AI rating** (1-10; 0 = his type's) sets how sharp and how dangerous he is: `docs/soldiers.md`, "AI rating".

## Layout tool (command line)
`node tools/layout.mjs` reads and changes a layout a few shapes at a time with short text output (what `/level` uses; its header
lists everything): `kinds [section]` (what can be drawn, building settings, soldier types; `kinds models <text>` imported models),
`<id>` (overview), `<id> list [kind|type|model] [near=x,z,r]`, `show <ids>`, `walls <id>` (a building's numbered walls), `add '<json>'`,
`set <ids> key=value` (`set level ...`: ground, sky, bounds, name), `move <ids> dx dz`, `copy <ids> dx dz [n]`, `turn <ids> degrees`
(clockwise seen from above), `rm <ids>`, `check`,
`diff` (changes since the last commit), `undo`, `new <id> [name]`.
- **Chains**: `<id> add '{...}' + set c4 face=n + rm c9` makes one save and one rebuild; if any part fails nothing is saved. `--dry` saves nothing.
  `@last` names what the previous add or copy made: `add '{"kind":"house",...}' + add '{"kind":"door","on":["@last",2]}'`, `copy s31 40 0 + turn @last 90`.
- **Checked as it goes**: unknown kinds, models, soldier types and weapons are refused with suggestions (`sandbag` → `sandbags`), unknown
  fields are warned about, and after each change the problems it brought in are printed. With the dev server up it waits for the
  rebuild and prints `build ok` or the build error.
- **Shorthands** (saved as plain fields, so the editor sees ordinary shapes): `type` follows from `kind`; a model's name can be the kind;
  `face` (`"n"`…`"nw"`, `[x, z]` or a shape id) sets `rot`; `on: [buildingId, wall, t, out]` puts a point on a wall (a door), or `out` m
  outside it (`"face":"out"`); `row: [n, dx, dz]` and `grid: [nx, nz, dx, dz]` repeat a shape.
- **Buildings keep their parts**: move, copy, turn and rm take a building's doors, stairs and inner walls with it (move, copy and turn also what
  stands inside, and soldiers their patrol routes); `--alone` acts on the named shapes only.
- **Undo**: every save keeps the version it replaces (the newest 30 per level, in `node_modules/.cache/courtyard/layout-history/`),
  editor saves included; `node tools/layout.mjs <id> undo` puts the last one back, and again for older ones.

`check` lists every layout problem: unknown kinds and models, the same shape twice on one spot, soldiers or the start in forest, water,
walls or props, outside the bounds or on top of each other, a start shut in a building with no open door, doors off a wall or on a
storey the building lacks, stairs with no floor above or whose flight runs into a wall, gable / hip roofs without four corners, footprints
that cross themselves, props across walls, patrols nobody walks, the smoke test's kill spot blocked. In the game (`?test`),
`await __g.check()` checks the built level: start and soldiers clear of collision, walking routes to the start and along patrols, the
smoke kill spot.

## How it fits together
- The layout file is `src/levels/<id>/layout.json`, one shape per line, so git diffs stay readable. Save writes it through the dev server
  (`tools/serve.js`, `PUT /api/layout/<id>`, from this machine only) and runs `npm run build`.
- `src/world/layout/curve.js` (shape maths) and `kinds.js` (what can be drawn) are shared. The editor loads them straight from `src/`,
  so the curves you see are exactly the ones the game builds.
- `src/world/layout/build.js` builds the geometry and collision, and `src/world/building.js` builds the buildings. `data.js` turns the start, enemies, patrols, bounds and labels into level data
  (`levels/index.js` lays them over the level's `data.js`).
- Tree lines and fences reuse the same builders as the courtyard's east approach (`world/foliage.js`, `world/fences.js`).

## Hand-built levels (the courtyard)
The courtyard is built in code (`src/levels/courtyard/`), not from a layout. Picking it in the editor shows the built level from above
(**Built level** in the top bar; the game is loaded in a hidden frame and drawn with `__g.topdown`, which takes a few seconds the first
time). Whatever you draw and save goes to `src/levels/courtyard/layout.json` and is built **on top of** the hand-built level: no base
ground, its soldiers are added after the level's own, and a Player start replaces the level's. The in-game edit mode (F2) works on it
too; the first prop placed creates the file. Hand-built levels are listed in `HAND` in `src/levels/index.js`.

## A new level from a layout
1. In the editor: **New…**, type the id, draw it (at least a Player start), Save. This writes `src/levels/<id>/layout.json`, and the
   rebuild registers it (`tools/levels.mjs` writes `src/levels/layouts.js` before every build), so it is playable at once: **Open in game ↗**.
   No code needed. `/builder` opens the editor, the live game in edit mode and the texture library together.
2. Defaults (night lighting, one nav zone, no radio/flak/searchlights) come from `src/levels/defaults.js`. To change one for a
   level, add `src/levels/<id>/data.js` exporting only that field (`testbed/data.js` lists them all).
3. Hand-built set pieces go in an optional `src/levels/<id>/build.js` that calls `buildLayout(LAYOUT)` first (`testbed/build.js`).

## Adding a kind
Add it to `src/world/layout/kinds.js` (label, editor colour, defaults, game material), then build it in `world/layout/build.js`.
Area and line ground kinds that only need a texture just need the `mat` key. Reload the editor to see the new kind.

## Door pictures
The MOH dump keeps doors in pieces: most are a whole door lying on its side, some are the top or bottom half of one. `tools/doors_whole.ps1`
turns them into 85 upright whole doors, `MOH sorted/Doors whole/door_01.png` … `door_85.png` (texture IDs `door_01` …), listed in
`MOH sorted/index_doors.csv` and tagged with their colour in `src/render/texlib.json`. Its header lists how each one was made.

## Not yet
Room floors and furniture, heights (hills and banks), gates in fences, textures shown in the editor, and moving the courtyard's
east approach onto a layout. These are the next steps of the world-building plan.
