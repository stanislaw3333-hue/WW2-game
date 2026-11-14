---
description: Open the Courtyard Sketch Grid page for drawing new level areas
allowed-tools: Artifact
---

Open the Courtyard Sketch Grid artifact with the Artifact tool (`action: "open"`, url `https://claude.ai/artifact/LBKsLbgZWZsbMaZe3YfdW9`) so the user can draw.

Only open the page. Report in one line that it is open. Do not read the drawing, build anything or make code changes in this command.

For later reference (not part of this command): the drawing is saved in the page's database as collection `drafts`, doc `courtyard` (read it with `ArtifactData` `get`). `floors` is keyed by storey (-2 basement 2, -1 basement, 0 ground, 1 first, 2 second, 3 attic); each has `cells`, mapping `"x,z"` to a surface key (a 1 m square from x..x+1, z..z+1 in game metres, -z north), and `notes`, `{x, z, text}` pins where `label: true` marks a room name. `legend` names the surface keys. Very old saves have top-level `cells`/`notes` instead (ground floor).

To rebuild the level from the sketch after the user changes it: read the doc with `ArtifactData` `get` and `out_dir` (scratchpad), then `node tools/sketch_map.mjs <that courtyard.json>` regenerates `src/levels/courtyard/sketch.js` (the east approach is built from it by `east.js`). Hand-placed parts (farmhouse, yard sandbags, radio) are in the level builders.
