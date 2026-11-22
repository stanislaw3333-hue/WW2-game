// Testbed level: a small crossroads built entirely from its layout (layout.json, drawn in the level editor: docs/level-editor.md).
// Data only, no imports. The layout supplies spawn, enemies, bounds and map labels (levels/index.js lays them over this file);
// the values here are the fallbacks and everything a layout does not hold yet.
export const id = 'testbed';
export const name = 'Layout testbed';

export const spawn = { x: 0, z: 0, yaw: 0 };   // fallback: the layout's player start wins
export const titleCam = { center: [0, 0], radius: 18, height: 4, look: [0, 1.5, 0] };
export const light = {
  ambient: [0.2, 0.235, 0.36],
  sunDir: [-0.266, 0.469, -0.842],
  sunCol: [0.5, 0.56, 0.8],
  gunSunDir: [-0.5, 0.8, 0.35],
};
export const searchlights = null;
export const flak = null;
export const flyCenter = [0, 0];
export const bounds = { x0: -60, x1: 60, z0: -60, z1: 60 };   // fallback: the layout's bounds win
export const approach = null;
export const footsteps = [{ sound: 'dirt' }];
export const indoors = [];
export const mapLabels = [];
export const RADIO = null;
// one zone: soldiers go straight for the player
export const nav = { zones: [{ name: 'all' }], links: [] };
export const sneakPoint = null;
export const enemies = [];   // fallback: the layout's enemy points win
