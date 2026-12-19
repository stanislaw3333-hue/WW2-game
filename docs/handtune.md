# Hand placement and hand tuning

## Tuning mode (`?test` only, `src/debug/handtune.js`)
Press `H` in the game. `Tab` steps through the arms: left, right, then the weapon's action hands (Kar98 bolt fist and clip fist, MP40 / StG 44 / Luger cock fist), each drawn at its working place while it is selected; arrows move the arm (left/right, forward/back as the player sees it), PgUp/PgDn up/down; `I`/`K` pitch, `J`/`L` yaw, `U`/`O` roll the whole arm about the grip point; Shift = fine steps; `V`/`B` next/previous camera view (first person, right, left, back, below, above); `P` prints the `HAND_OFFSETS` block to the panel and console (`P` again hides it).

Edits live only in the page: the user presses `P` and pastes the block, which then goes into `HAND_OFFSETS` in `core/config/weapons.js`. Switch weapons with 1/2/3 or `__g.weapon(i)`. The mode keeps the game off the pause screen.

To inspect hands yourself: `__g.start(); __g.weapon(1)` in the browser JS tool, then press `h` and `v` with the computer key action, screenshotting after each press.

## HAND_OFFSETS
Hands are baked per weapon (`tools/bake_hands.py`, `src/models/*_hands.json`); never re-bake just to move a hand. `HAND_OFFSETS` in `core/config/weapons.js` is per weapon index (0 Kar98, 1 MP40, 2 Luger, 3 grenade, 4 StG 44), per hand `L`/`R`, plus the action hands `bolt` / `clip` (Kar98 right fists) and `cock` (left fist on the MP40 / StG 44 cocking knob or the Luger toggle):
- `p` = grip point the hand was baked on (do not change)
- `d` = offset in gun space (metres; -x = player left, +z = back, +y = up)
- `r` = turn about `p` as [axis x, y, z, angle radians]
- `s` = optional uniform scale about `p` (default 1)

Only hands move; weapon models and `WEAPON_DEFS` stay untouched.

## Action hands (fists that work the gun)
The grip hand is swapped for a fist while it works a part (`player/update.js`, `player/hands.js`): the two hands travel between their places, turning toward each other, and the drawn one swaps half way. An action hand's `p` is the part's point at rest (bolt knob, clip top, cocking knob, toggle knobs); while it works, it rides with the part (bolt turn and slide, clip press, knob pull, toggle lift). How far a fist turns with the Kar98 bolt or the Luger toggle, and where the Luger hand drops away to, is `HAND_ACTION` in `core/config/weapons.js`. Timings are in `player/update.js` next to the bolt, clip and magazine keys; MP40 / StG 44 magazine and cocking times (and the MP40's reload sound parts) are `RELOAD` in config. A Kar98 reload with rounds left loads them one at a time under the clip fist (`K98_SINGLE`; the fist fetches each round from `HAND_ACTION.k98Fetch`); an empty one takes the whole clip. In the user's words "left/right/back" mean the player's first-person view: left = -x, right = +x, back = +z.
