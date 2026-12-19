---
description: Build or change level content (layouts) cheaply: the layout tool, text checks, no screenshots unless asked
allowed-tools: Bash, Read, Grep, mcp__Claude_Browser__navigate, mcp__Claude_Browser__javascript_tool, mcp__Claude_Browser__tabs_select
---

Change a level the user describes ($ARGUMENTS) through `tools/layout.mjs`, with short text output only. Its header lists every command
and shorthand; layout format and kinds: docs/level-editor.md.

1. Orient (the level the user named; a wrong id prints the list of levels):
   - `node tools/layout.mjs <id>`: settings, shape counts, extent, player start.
   - `node tools/layout.mjs kinds <section>` only for names you don't know (areas lines points props buildings enemy level;
     `kinds models <category or part of a name>` for imported models). Unknown kinds, models, soldier types and fields are refused
     or warned about with suggestions, so a wrong guess costs one call, never a broken level.
   - `node tools/layout.mjs <id> list <kind|type|model ...> near=x,z,r` for the shapes round the place being changed; `show <ids>` for
     full JSON; `walls <buildingId>` for a building's numbered walls (to put doors and guards on them).
2. Change it in as few calls as possible: chain commands with a lone `+` (one save and one rebuild; nothing is saved if any part
   fails) and put several shapes in one `add`. `add '<json>' ...`, `set <ids> key=value ...` (`set level ground=dirt` for the level
   settings), `move <ids> dx dz`, `copy <ids> dx dz [n]`, `turn <ids> degrees` (clockwise), `rm <ids>`. A building moves, copies, turns
   and goes with its doors, stairs and inner walls (move, copy and turn also take what stands in it, and a soldier his patrol route);
   `--alone` for only the shapes named. `--dry` tries it. `@last` names what the previous add or copy in the chain made
   (`add '{"kind":"house",...}' + add '{"kind":"door","on":["@last",2]}'`, `copy s31 40 0 + turn @last 90`); an id given in add is kept.
   Shorthands, instead of working out coordinates and angles: `type` can be left out; `"kind":"<model name>"`; `"face":"n"` (compass),
   `[x, z]` or a shape id; `"on":["<buildingId>", wall, t, out]` (a door t of the way along a wall; a guard `out` m outside it with
   `"face":"out"`); `"row":[n, dx, dz]`, `"grid":[nx, nz, dx, dz]` for repeats. Coordinates: metres, x east, z south (north is -z);
   building `pts` are wall centre lines, four corners for gable / hip roofs; stairs stand at the foot of the flight, facing up it.
3. Each change prints the problems it brought in (`check` lists them all) and, with the dev server up, waits for the rebuild and prints
   `build ok` or the error. Fix what it reports in the next call. A wrong change: `node tools/layout.mjs <id> undo` (again for older ones).
4. Only if soldiers, the start, patrols or collision were touched: with the dev server up, open `http://localhost:8080/index.html?test&level=<id>`
   and run `await __g.check()` in the browser JS tool (soldiers and start clear, walking routes, smoke kill spot). No screenshot is needed
   for it. Gameplay code was not changed, so no smoke test.
5. Report the shapes added or changed (ids; `diff` lists every change since the last commit) and the check results in a few lines.

Do not read `layout.json`, `world/building.js`, `world/layout/build.js`, `mesh.js` or `tools/editor/editor.js` for a content change.
Screenshots only when the user asks; then `__g.start()`, place the player (`Object.assign(__g.player, {x, z, yaw, pitch})`) and take one.
Only place imported models the user names or that `kinds models` lists; importing new ones is `npm run import-model` (docs/models.md).
