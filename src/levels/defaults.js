// Default level data for a level drawn in the level editor (levels/index.js lays the folder's own data.js, if any, over this, then
// the layout's spawn, enemies, bounds, labels, indoors and footsteps over that). Data only, no imports. Field notes: levels/README.md.
// To change one of these for one level, add src/levels/<id>/data.js exporting just the fields to change (testbed/data.js is a full example).
export const spawn = { x: 0, z: 0, yaw: 0 };
export const titleCam = { center: [0, 0], radius: 18, height: 4, look: [0, 1.5, 0] };
export const light = {   // night
  ambient: [0.2, 0.235, 0.36],
  sunDir: [-0.266, 0.469, -0.842],
  sunCol: [0.5, 0.56, 0.8],
  gunSunDir: [-0.5, 0.8, 0.35],
};
export const searchlights = null;
export const flak = null;
export const flyCenter = [0, 0];
export const bounds = { x0: -60, x1: 60, z0: -60, z1: 60 };
export const approach = null;
export const footsteps = [{ sound: 'dirt' }];
export const indoors = [];
export const mapLabels = [];
export const RADIO = null;
export const nav = { zones: [{ name: 'all' }], links: [] };   // one zone: soldiers go straight for the player
export const sneakPoint = null;
export const enemies = [];
export const objectives = [];   // see objectives.js
export const loadout = null;    // every weapon, full (weapons/guns.js applyLoadout); { weapon id: magazines } to start with only those
