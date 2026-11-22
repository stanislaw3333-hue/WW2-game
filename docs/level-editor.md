# Level editor

A top-down vector editor for level layouts. You draw areas, lines and points with real widths and smooth curves (no 1 m squares),
save, and the game rebuilds itself. Open it with `/editor`, or by hand:

```bash
npm run serve
```

Then open http://localhost:8080/editor/ (pick the level at the top). **Open in game ↗** opens `index.html?test&live&level=<id>`:
with `?live` the game reloads by itself after every save. A game in progress comes back paused at the same spot (click to carry on),
so you can stand somewhere, change it in the editor, press Ctrl+S and look.

## What you can draw
| Tool | Kinds | Notes |
|---|---|---|
| **Area** (A) | grass, dark grass, dirt, bare earth, crop field, cobbles, flagstones, dark paving, rubble, **forest**, **water** | Forest gets a tree line round its edge and can't be entered. Water gets reeds and a solid bank. Field gets wheat rows. |
| **Line** (L) | cobbled road, paved road, dirt track, footpath, fence, stone wall, hedge, tree line, sandbags, barbed wire, patrol route | Roads and tracks have a width (m) and their texture runs along them. Walls and hedges have width and height. A tree line has its forest on the left of the drawing direction (tick *Flip side* for the right). |
| **Point** (P) | player start, enemy soldier, shell crater, **Models & props**, **door**, **stairs**, note | Drag the gold dot to turn it (15° steps; Shift = free). Enemies: soldier type, weapon, grenades, officer. A note with *Map label* shows on the top-down map. **Models & props** opens the picker: the built-in props (crates (1)–(4), long and ammo crates under Army; trucks, car, tractor, bicycle under Vehicles; lamp post under Street; hay bale under Other) sit first in their category, followed by the imported models (docs/models.md). |

**Level settings** (nothing selected): ground, **sky** (the night sky, or an imported sky dome: a model imported with `cat=sky`, e.g. `ramelle_sky`), bounds.
| **Building** (B) | house, brick house, town house, stone farmhouse, barn, bunker, ruined house | **Rectangle** mode (default): click a corner, the next corner along one wall, then how deep. **Polygon** mode: click the corners (L-shapes etc.). |

## Buildings
A building is its footprint (the middle of its walls) plus settings from its preset, each changeable on the right:
storeys, storey height, wall material and thickness, roof (gable, hip, flat, none), roof cover, floor, ruin (0–1), window spacing and lit windows.
- **Windows** are cut automatically along every wall on every storey (*Window gap* m apart; 0 = none). Lit ones glow.
- **Doors**: a Door point snaps onto the nearest wall. *Open* = a doorway you can walk through; untick for a shut door. *Storey* puts it upstairs.
- **Stairs**: a Stairs point inside the building, at the foot of the flight, turned to face up it (gold dot). It climbs one storey from its *Storey*
  and cuts a hole in the floor above. Upper floors are walkable once a flight reaches them. The flight's length shows in the editor.
- **Roofs**: gable and hip need four corners (along the longer side); other shapes get a flat roof with a parapet.
- **Basements**: storeys below ground (the bunker preset has one). The ground is cut away over the building. Put a Stairs point with
  *Storey* −1 (Storey menu: *Basement 1*) to climb from the basement up to the ground floor. **Gun slits** turns the windows into narrow open slits.
- **Textures** for walls, floors and roofs come from material slots. Give `concrete`, `plaster`, `cobble` etc. a MOH picture on the texture library page
  (`/texlib/`); your own new slots show in the *Walls* / *Floor* / *Roof cover* menus as "(library)".
- Faces are cut into pieces of 0.75 m or less, so the PS1-style texture warp stays small.
- **Ruin**: breaks the wall tops (corners stay higher), knocks out window panes and scatters rubble. From 0.35 the roof is gone; from 0.6 the top floor goes too.
- **Rooms**: draw **Inner wall** lines (Line tool) inside a building. Their ends snap onto the building's walls and onto other inner walls.
  An inner wall is one storey high (*Storey*), or tick *Every storey* to repeat it on each floor. Put Door points on it for doorways;
  each door makes a doorway only on its own storey. Inner walls of a ruin are broken too.
- **Storey menu** (top bar): pick the floor you're laying out. Inner walls, doors and stairs on other floors fade out and can't be
  picked, and new ones go on the chosen floor. *All storeys* shows everything.
- Moving a building carries its doors and stairs with it. *Reset to preset* drops your changes.
- Indoors (siren muffled) and footstep sounds (wood upstairs and on board floors) are set up from the buildings automatically.
- Not yet: a different floor per room, balconies, furniture, and soldiers that use stairs or upper floors.

- **Texture** (areas except water, and roads, tracks and footpaths): give one shape another ground picture than its kind's, e.g. a dirt
  area with your own mud. The menu lists the built-in ground materials and every **ground** slot made on the texture library page
  (`/texlib/`, "(library)"). The level's **Ground** (no shape selected) offers the same list. No code needed for a new ground look.
- **Smooth** (on by default for new shapes): the shape is a smooth curve *through* its points. Untick it for straight edges and sharp corners.
- **Order**: shapes later in the list are drawn on top (a road drawn after a field covers it). Use `[` / `]` or the buttons to reorder.
- **Patrols**: start a patrol line within 2 m of a soldier and he walks it.
- **Bounds** (no shape selected): how far the player may go, shown as the dashed gold box. Close the edges with forest, walls or water.
- **Old sketch**: for a level with a square sketch (`src/levels/<id>/sketch.js`), tick it to trace over the old drawing.

## Keys and mouse
Click points, then double-click or Enter to finish. Backspace removes the last point while drawing, Esc cancels.
In Select mode: drag a shape to move it, drag a white square to move a point, drag a small dot between points to add one, and Alt+click a square to remove it.
Del deletes the shape, Ctrl+D duplicates it, R turns a point 15° (Shift+R the other way).
Ctrl+Z / Ctrl+Y undo and redo. Ctrl+S saves.
Pan with right or middle drag, or Space+drag. The wheel zooms. F fits the level in view.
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

## Not yet
Room floors and furniture, heights (hills and banks), gates in fences, textures shown in the editor, and moving the courtyard's
east approach onto a layout. These are the next steps of the world-building plan.
