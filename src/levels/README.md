# Levels

One folder per level. The systems (AI, audio, player, world update) never name a place: they read the current level's data through `LEVEL` from `levels/index.js`.

## Add a level drawn in the level editor (preferred)
Draw it at http://localhost:8080/editor/ (**New…**, at least a Player start, Save: `<id>/layout.json`). That is all: every folder with a
`layout.json` registers itself (`tools/levels.mjs` writes `layouts.js` before every build). The layout supplies spawn, enemies, bounds,
labels, indoors and footsteps; everything else comes from `defaults.js`. Optional: `<id>/data.js` exporting only the fields to change,
and `<id>/build.js` for hand-built set pieces after `buildLayout(LAYOUT)` (`testbed/` has both).
Guide: `docs/level-editor.md`.

## Add a hand-built level
1. Copy `courtyard/data.js` to `<id>/data.js`. Change `id`, `name`, and every field (keep all keys; use `null` for `RADIO` / `searchlights` / `flak` to turn them off, `[]` for `indoors`).
2. Write `<id>/build.js` exporting `build()`. Split big maps into area files (like `courtyard/yard1.js`) and call them from `build()`. Use the helpers in `world/geo.js` (`addBox`, `addCyl`, `wallQuad`, `win`, `addArch`, `addWallLamp`, `addLampPost`, …), `world/props.js` (`crate`), `world/vehicles.js` (`placeTruck`). Anything solid must push to `boxes` / `circles`, anything bullets hit to `shootables`, point lights to `lightDefs` (the helpers do this for you).
3. Register it in `levels/index.js` `LEVELS` (two lines: import data and build, add the entry).
4. Open `http://localhost:8080/index.html?test&level=<id>` and run `await __g.smoke()`.

## Data fields (see courtyard/data.js for comments)
| Field | Used by |
|---|---|
| `spawn {x, z, yaw}` | `world/level.js`, `session.js` (respawn) |
| `titleCam` | `game.js` title screen orbit |
| `light` | `world/level.js` fixed lighting |
| `searchlights` / `RADIO` | `effects/searchlight.js` / `audio/ambience.js` and the level's own build |
| `flak {sites}` / `flyCenter` | `effects/flak.js` (distant flak guns; `null` = none) / `effects/flyover.js` (aircraft lanes are measured from this point) |
| `indoors` | `world/update.js` (siren fades indoors, outside sounds muffled; `doors: [{x, z, y}]` on a box: its open doorways out, heard unmuffled near them) |
| `nav {zones, links}` | `enemies/ai.js` (route between zones; one zone = soldiers go straight for the player). Soldiers only take cover inside their own zone. |
| `footsteps [{x0, x1, z0, z1, minY, sound}]` | `player/update.js` footstep sound per spot ('dirt' / 'wood' / 'concrete'; first match wins) |
| `approach {quiet, fadeX0, fadeX1, courtyard}` / `bounds` | `world/update.js`, `audio/core.js` (background sound turned down on the way in), `effects/flyover.js` (overhead passes wait for `courtyard`); `null` = off / `player/collide.js` (how far a body may go) |
| `sneakPoint {x, z}` | `enemies/ai.js`: unalerted patrollers turn the long way round rather than sweep their view across it (`null` = none). Keep spawn yaws and patrol legs off it too (rule in courtyard/data.js) |
| `mapLabels` | `debug/topdown.js`: area names on the top-down planning map (`__g.topdown()` in `?test`) |
| `objectives [{id, text, after, enter, kills}]` | `objectives.js`: list on the left of the screen at the mission start and whenever one is added, done or reworded, and in the pause menu (silent). `after` hides it until that id is done; `enter` = area the player steps into; `kills: 'all' or n`; `[]` = none. New objectives and rules go in the layout's `logic` instead (`docs/logic.md`, layout tool `obj` / `rule`); they come after these |
| `loadout {id: magazines}` | `weapons/guns.js applyLoadout`: what the player starts with (first magazine loaded, the first listed in hand); other weapons are picked up from fallen soldiers, loaded plus `AMMO_DROP.newMags` magazines. `null` = every weapon, full |
| `enemies` | `enemies/soldiers.js` spawns (`type`: a SOLDIER_TYPES key in enemies/uniforms.js) |

## Notes
- Cover needs no data: `enemies/cover.js` makes cover points round every collision block and pillar (`boxes` / `circles`), so solid props are cover automatically. Hearing distances are shared tunables (`HEARING` in `core/config/enemy.js`).
- Areas (`indoors`, `nav.zones`) are `{x0, x1, z0, z1}` with missing sides open (`inArea` in `core/util.js`).
- Place props by hand at fixed positions (`crate(x, y, z, size, rotY)`, `placeTruck(...)`, `addBaked(...)`); don't use the random `R` from `world/props.js` in new levels. The courtyard still uses `R` for a few props, so its call order (yard1 → yard2 → detail) must stay fixed.
- Models (`src/models/*.json`: weapons, soldiers, vehicles, Panzer) are shared by every level: import the same JSON again; esbuild bundles each file once.
- Switching level reloads the page (`loadLevel(id)` in `levels/index.js`, `__g.loadLevel` in `?test`).
- Shared tunables (weapons, enemy stats, fire, reload) stay in `core/config/*.js` (re-exported by `core/config.js`).
