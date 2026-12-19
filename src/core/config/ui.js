// Tunables: HUD text and colours, paper menus, objectives list, HUD resolution, mission typewriter, main-menu desk.
// Data only, no imports (core/config.js re-exports every file here; import from there).

// The location line typed letter by letter on the top right of the screen at the start of a mission (ui/typewriter.js; the level's
// `location`, levels/<id>/data.js): it starts `delay` s after the mission starts, one key stroke sound per letter (SFX.typeKey, `gain`),
// a letter every `step` s (a random `jitter` share each way, `lineWait` s more after a line break), stays `hold` s when finished, then
// fades over `fade` s. `top` and `right` are the margins in HUD pixels (240-line screen), `size` the HUD text size (ui/hud.js).
// menuGain = the key stroke of a menu pick (ui/menu.js: hover, arrow keys, buttons): 12.5% of the mission's gain (25%, then half of that: still too loud).
export const TYPEWRITER = { delay: 2, step: 0.085, jitter: 0.35, lineWait: 0.35, hold: 5, fade: 1.2, gain: 0.7, menuGain: 0.0875, top: 12, right: 12, size: 1.7 };

// HUD text: one serif face for every on-screen word (first installed family wins).
export const HUD_FONT = 'Garamond, "EB Garamond", "Cormorant Garamond", "Palatino Linotype", "Book Antiqua", Georgia, serif';
export const HUD_DAMAGE_FLASH = 0.5;   // s the compass wedge flashes toward the direction a hit came from
export const HUD_COL = { title: '#d8c42c', text: '#f2eee0', dim: '#c8c0a0', warn: '#d04030' };
// paper menus on the main menu's desk (ui/hud.js): typewriter face, ink and paper colours
export const PAPER = { font: '"Courier New", Courier, "Nimbus Mono L", monospace', ink: '#2a2015', faded: '#6a5a40', paper: [222, 206, 160], mark: 'rgba(255,214,70,0.38)', dim: 0.55 };
export const HUD_RETICLE_ALPHA = 0.4;   // crosshair opacity (1 = solid)
// objectives (objectives.js; the list per level is `objectives` in levels/<id>/data.js): the list on the left of the pause menu (listY), and
// on screen on the left (popupY) when the mission starts and whenever one is given, done or reworded (silent): it comes up popupDelay s after
// the start, stays popupTime s in all, fading in and out over popupFade. Sizes are HUD pixels.
export const OBJECTIVES = { listW: 120, listX: 8, listY: 30, size: 1.15, rowGap: 5, popupY: 14, popupDelay: 1, popupTime: 7, popupFade: 0.6, failCol: '#c85a46' };   // failCol: a failed objective's row ([-], struck out)
// HUD canvas resolution: HUD_RES x the low-res 240-line buffer (2 = 480 lines, PS2-like). Layout stays in 240-line HUD pixels;
// text and shapes are drawn with HUD_RES x the detail, then upscaled nearest-neighbour, so they stay pixelated but less blocky
export const HUD_RES = 2;
export const HUD_TEXT_SHARP = 1.5;     // HUD text edge contrast: 1 = plain antialiasing (softest), higher = crisper edges

// main menu desk scene (ui/desk.js): camera position and look-at point (metres above the desk top), vertical fov at 16:9; lamp light;
// where each thing stands: [x, z, turn (rad)] (desk: the room floor; the rest on the desk top, topLift m above the model's height);
// the hover glow round the picked item; the cigarette smoke
export const DESK = {
  cam: [0, 0.36, 0.44], look: [0, 0, -0.07], fov: 50, topLift: 0,
  ambient: [0.3, 0.26, 0.22], sunDir: [-0.45, 1, 0.3], sunCol: [0.85, 0.72, 0.55],
  at: {
    desk: [0, -0.12, -Math.PI / 2],   // drawers toward the camera
    ashtray: [-0.34, -0.13, 0.4], folder: [-0.06, 0.05, 0.22], typewriter: [0.27, -0.12, -0.45],
    luger: [-0.08, -0.25, -0.3], mag: [0.03, -0.19, -0.25],
    radio: [-0.36, -0.34, 0.25],   // the radio set (decoration), left side at the back: x, z, yaw
  },
  radioScale: 0.55,   // the imported radio_tornister is 0.55 m wide: about the typewriter's size at this
  glow: { col: 0xffd25a, widths: [0.004, 0.009, 0.015], alphas: [0.32, 0.18, 0.09], ease: 10, pulse: 0.15 },
  smoke: { count: 36, life: 6, rise: 0.035, alpha: 0.2 },
};

// the AI debug overlay (?aihud, debug/aihud.js; the level editor's AI info box; P toggles it): over each living soldier within range m,
// over m above his feet: his state, earshot and notice meter. Fully drawn out to fade m, then fading to minAlpha at range. font: px (HUD
// pixels); w: the box's width
export const AI_HUD = { range: 40, fade: 10, minAlpha: 0.15, over: 2.1, font: 5, w: 68,
  cols: { idle: '#c8c0a0', alerted: '#e0b040', combat: '#e04030', ear: '#9cc8e0', notice: '#e8e070' } };
