// HUD: drawn each frame into a small canvas (HUD_RES x the low-res buffer, nearest-neighbour scaled up; coordinates are low-res
// HUD pixels through the canvas transform set in render/renderer.js resize). All text uses the serif HUD_FONT.
import { clamp, LOW_H } from '../core/util.js';
import { S, player } from '../core/state.js';
import { HUD_FONT, HUD_COL, HUD_RETICLE_ALPHA, HUD_TEXT_SHARP, HUD_DAMAGE_FLASH, HUD_RES, DIFFICULTY } from '../core/config.js';
import { hud } from '../render/renderer.js';
import { gun, curW } from '../weapons/guns.js';
import { menuButtons } from './menu.js';
import { LEVELS } from '../levels/index.js';

// text size in HUD pixels: 1 ~ small caption, 2 ~ prompt, 3 ~ heading (same scale numbers the pixel font used)
const fontPx = s => Math.round(7.6 * s);
function setFont(s) { hud.font = fontPx(s) + 'px ' + HUD_FONT; hud.textBaseline = 'top'; }
const textW = (str, s) => { setFont(s); return hud.measureText(str).width; };
// text is drawn once to a small cached sprite whose edge alpha is nudged toward 0/1 (HUD_TEXT_SHARP), so it stays a little crisper after the nearest-neighbour upscale
const sprites = new Map();
function sprite(str, s, col) {
  const key = s + '|' + col + '|' + str;
  let c = sprites.get(key);
  if (c) return c;
  if (sprites.size > 400) sprites.clear();
  // drawn at HUD_RES x the size, so it lands pixel for pixel on the HUD canvas (txt draws it back at HUD-pixel size)
  const font = Math.round(7.6 * s * HUD_RES) + 'px ' + HUD_FONT;
  c = document.createElement('canvas');
  const g = c.getContext('2d', { willReadFrequently: true }); g.font = font;
  const w = Math.ceil(g.measureText(str).width) + 2 * HUD_RES, h = Math.ceil(fontPx(s) * 1.4) * HUD_RES;
  c.width = w; c.height = h;   // resizing resets the context state
  g.font = font; g.textBaseline = 'top'; g.fillStyle = col; g.fillText(str, 0, 0);
  const im = g.getImageData(0, 0, w, h), d = im.data;
  for (let i = 3; i < d.length; i += 4) d[i] = clamp(((d[i] / 255 - 0.5) * HUD_TEXT_SHARP + 0.5) * 255, 0, 255);
  g.putImageData(im, 0, 0);
  sprites.set(key, c);
  return c;
}
function txt(str, x, y, s = 1, col = HUD_COL.text, shadow = '#000') {
  x = Math.round(x); y = Math.round(y);
  const a = sprite(str, s, col), w = a.width / HUD_RES, h = a.height / HUD_RES;
  if (shadow) hud.drawImage(sprite(str, s, shadow), x + 1, y + 1, w, h);
  hud.drawImage(a, x, y, w, h);
}
const ctxt = (str, y, s, col, sh) => txt(str, Math.round((S.lowW - textW(str, s)) / 2), y, s, col, sh);

// compass: green ring, dark face, a rose that turns with the player and a fixed red view cone
function drawCompass(ox, oy) {
  const R = 19;
  hud.fillStyle = '#000'; hud.beginPath(); hud.arc(ox, oy, R + 1.5, 0, 6.3); hud.fill();
  hud.fillStyle = '#3c9a3c'; hud.beginPath(); hud.arc(ox, oy, R, 0, 6.3); hud.fill();
  hud.fillStyle = '#1c2418'; hud.beginPath(); hud.arc(ox, oy, R - 3, 0, 6.3); hud.fill();
  const since = S.time - S.dmgT;                                  // red wedge toward the side a hit came from, relative to where the player faces (up = ahead)
  if (since >= 0 && since < HUD_DAMAGE_FLASH) {
    const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
    const a = Math.atan2(c * S.dmgDx - s * S.dmgDz, -s * S.dmgDx - c * S.dmgDz) - 1.5708;   // 0 = up, clockwise
    hud.fillStyle = 'rgba(220,30,20,' + (0.95 * (1 - since / HUD_DAMAGE_FLASH)).toFixed(2) + ')';
    hud.beginPath(); hud.moveTo(ox, oy); hud.arc(ox, oy, R - 3, a - 0.5, a + 0.5); hud.closePath(); hud.fill();
  }
  const nx = Math.sin(player.yaw), ny = -Math.cos(player.yaw);   // direction of north on screen
  const pt = (k, r) => [ox + (k === 0 ? nx : k === 1 ? -ny : k === 2 ? -nx : ny) * r, oy + (k === 0 ? ny : k === 1 ? nx : k === 2 ? -ny : -nx) * r];
  for (let k = 0; k < 4; k++) {                                   // 4-point rose, north tip in white
    const [tx, ty] = pt(k, 13), [ax, ay] = pt((k + 1) % 4, 3), [bx, by] = pt((k + 3) % 4, 3);
    hud.fillStyle = k === 0 ? '#f2eee0' : '#8a9478';
    hud.beginPath(); hud.moveTo(tx, ty); hud.lineTo(ax, ay); hud.lineTo(bx, by); hud.closePath(); hud.fill();
  }
  hud.fillStyle = '#1c2418'; hud.fillRect(Math.round(ox) - 1, Math.round(oy) - 1, 2, 2);
}

export function drawHUD() {
  hud.clearRect(0, 0, S.lowW, LOW_H);
  if (S.state === 'edit') return;   // the edit mode draws its own overlay (debug/edit.js)
  const W = S.lowW, H = LOW_H;
  if (S.state === 'title') { drawTitle(W, H); return; }
  // crosshair: small thin plus with a gap, opens a little when moving or firing
  const cw = curW(), dead = S.state === 'dead';
  if (player.hurt > 0 && !dead) { hud.fillStyle = 'rgba(170,10,0,' + (player.hurt * 0.4).toFixed(3) + ')'; hud.fillRect(0, 0, W, H); }
  if (gun.ads < 0.5 && gun.state !== 'reload' && gun.state !== 'switch' && !dead) {
    const cx = W >> 1, cy = H >> 1, g = 2 + Math.round(player.move * 1.5 + gun.kick * 3);
    const arms = (ox, oy, col) => {
      hud.fillStyle = col;
      hud.fillRect(cx - g - 4 + ox, cy + oy, 4, 1); hud.fillRect(cx + g + 1 + ox, cy + oy, 4, 1);
      hud.fillRect(cx + ox, cy - g - 4 + oy, 1, 4); hud.fillRect(cx + ox, cy + g + 1 + oy, 1, 4);
    };
    arms(1, 1, 'rgba(0,0,0,' + (0.6 * HUD_RETICLE_ALPHA).toFixed(2) + ')'); arms(0, 0, 'rgba(240,240,234,' + HUD_RETICLE_ALPHA + ')');
  }
  drawCompass(28, H - 28);

  // health
  txt('Health', 56, H - 34, 1, HUD_COL.dim);
  hud.fillStyle = '#000'; hud.fillRect(56, H - 21, 54, 8);
  hud.fillStyle = '#403828'; hud.fillRect(57, H - 20, 52, 6);
  hud.fillStyle = player.hp > 50 ? '#7a9a48' : player.hp > 25 ? '#c8a048' : HUD_COL.warn; hud.fillRect(57, H - 20, Math.round(52 * player.hp / 100), 6);
  // ammo: rounds in the magazine, a single cartridge, then rounds in reserve
  {
    const rs = String(cw.reserve), rx = Math.round(W - 10 - textW(rs, 3)), by = H - 30;
    txt(rs, rx, by, 3, cw.reserve ? HUD_COL.text : HUD_COL.warn);
    const bx = rx - 9;
    hud.fillStyle = '#000'; hud.fillRect(bx - 1, by + 2, 5, 17);
    hud.fillStyle = '#c8a048'; hud.fillRect(bx, by + 6, 3, 12);
    hud.fillStyle = '#b06830'; hud.fillRect(bx, by + 3, 3, 3);
    const ms = String(cw.ammo);
    txt(ms, Math.round(bx - 7 - textW(ms, 3)), by, 3, cw.ammo ? HUD_COL.text : HUD_COL.warn);
  }
  // ammo picked up from a body (player/pickup.js): a small line above the ammo count
  if (S.pickT > 0 && !dead) txt(S.pickMsg, Math.round(W - 10 - textW(S.pickMsg, 1.1)), H - 46, 1.1, HUD_COL.dim);
  if (S.messageT > 0 && !dead) ctxt(S.message, 34, 1.4, HUD_COL.text);
  if (dead) {
    hud.fillStyle = 'rgba(90,0,0,' + clamp(S.deadT * 0.5, 0, 0.55).toFixed(3) + ')'; hud.fillRect(0, 0, W, H);
    ctxt('YOU WERE KILLED', 80, 3.5, HUD_COL.title, '#200808');
    if (S.deadT > 1.2 && Math.floor(S.time * 2) % 2 === 0) ctxt('Click to try again', 128, 2, HUD_COL.text);
  }
  if (S.state === 'pause') {
    hud.fillStyle = 'rgba(0,0,10,0.6)'; hud.fillRect(0, 0, W, H);
    ctxt('PAUSE', 52, 3.5, HUD_COL.title, '#201808');
    ctxt('Click to resume mission', 84, 1.4, HUD_COL.dim);
    drawButtons();
  }
}

// title screens (ui/menu.js S.menu): the level slowly circles behind (game.js), darkened at the edges with a faint red cast,
// letterbox bars, film grain and a barbed-wire fence along the bottom
function drawBackdrop(W, H, wire) {
  const g = hud.createRadialGradient(W / 2, H * 0.45, H * 0.15, W / 2, H * 0.45, W * 0.7);
  g.addColorStop(0, 'rgba(12,6,4,0.1)'); g.addColorStop(1, 'rgba(6,3,2,0.88)');
  hud.fillStyle = g; hud.fillRect(0, 0, W, H);
  hud.fillStyle = 'rgba(60,10,4,0.16)'; hud.fillRect(0, 0, W, H);
  if (wire) {
    const base = H - 16, gap = 46;
    hud.fillStyle = '#060403';
    for (let x = -10; x < W + gap; x += gap) { hud.fillRect(x, base - 30, 2, 30); hud.fillRect(x - 1, base - 31, 4, 2); }   // fence posts
    for (const [y0, sag] of [[base - 26, 3], [base - 14, 2]]) {   // two sagging strands with barbs
      for (let x = 0; x < W; x++) {
        const y = Math.round(y0 + Math.sin(((x + 10) % gap) / gap * Math.PI) * sag);
        hud.fillRect(x, y, 1, 1);
        if (x % 7 === 3) { hud.fillRect(x - 1, y - 1, 1, 1); hud.fillRect(x + 1, y + 1, 1, 1); hud.fillRect(x + 1, y - 1, 1, 1); hud.fillRect(x - 1, y + 1, 1, 1); }
      }
    }
  }
  hud.fillStyle = '#000'; hud.fillRect(0, 0, W, 14); hud.fillRect(0, H - 14, W, 14);   // letterbox
  for (let i = 0; i < 260; i++) {   // film grain
    hud.fillStyle = i & 1 ? 'rgba(0,0,0,0.4)' : 'rgba(255,236,200,0.07)';
    hud.fillRect((Math.random() * W) | 0, (Math.random() * H) | 0, 1, 1);
  }
}
const blink = () => Math.floor(S.time * 1.6) % 2 === 0;
function titleWord(y, s) {
  ctxt('COURTYARD 1944', y, s, HUD_COL.title, '#201808');
  const w = Math.round(textW('COURTYARD 1944', s)), x = Math.round((S.lowW - w) / 2), ry = y + Math.round(fontPx(s) * 1.2);
  hud.fillStyle = '#000'; hud.fillRect(x + 1, ry + 1, w, 2);
  hud.fillStyle = '#8a1c10'; hud.fillRect(x, ry, w, 2);   // a red rule under the title
}
function drawTitle(W, H) {
  if (S.menu === 'splash') {
    drawBackdrop(W, H, true);
    titleWord(62, 4.6);
    ctxt('WESTERN FRONT  -  1944', 112, 1.5, HUD_COL.dim);
    if (blink()) ctxt('Press any button to continue', 146, 1.8, HUD_COL.text);
    return;
  }
  if (S.menu === 'ready') {
    drawBackdrop(W, H, true);
    titleWord(40, 3);
    ctxt(LEVELS[S.menuLevel].data.name.toUpperCase(), 92, 3, HUD_COL.text);
    ctxt('Difficulty: ' + DIFFICULTY[S.difficulty].name, 124, 1.4, HUD_COL.dim);
    if (blink()) ctxt('Press any button to begin', 150, 1.8, HUD_COL.text);
    return;
  }
  drawBackdrop(W, H, false);
  titleWord(22, 3.2);
  drawButtons();
  hud.fillStyle = 'rgba(0,0,0,0.55)'; hud.fillRect(0, H - 72, W, 58);
  const lines = ['WASD move - Mouse look - Shift run - C crouch', 'Left click fire - Right click aim - R reload - V melee', '1 - 5 / Q / Wheel switch weapon', 'Arrows + Enter or mouse pick - F11 fullscreen - Esc pause'];
  lines.forEach((l, i) => ctxt(l, H - 68 + i * 13, 1.2, HUD_COL.dim));
}

// the menu buttons now on screen (ui/menu.js), in low-res HUD pixels: one width, centred, one under the other
function buttonRects() {
  const b = menuButtons();
  if (!b.length) return [];
  const w = Math.round(Math.max(...b.map(x => textW(x.label, 2)))) + 24, y0 = S.state === 'pause' ? 104 : 66;
  return b.map((x, i) => ({ ...x, x: Math.round((S.lowW - w) / 2), y: y0 + i * 24, w, h: 20 }));
}
function drawButtons() {
  buttonRects().forEach((b, i) => {
    const sel = i === S.menuSel;
    hud.fillStyle = b.on ? '#2a4a1c' : sel ? '#5a3c14' : '#2e2210'; hud.fillRect(b.x, b.y, b.w, b.h);
    hud.fillStyle = sel ? HUD_COL.text : HUD_COL.title; hud.fillRect(b.x, b.y, b.w, 1); hud.fillRect(b.x, b.y + b.h - 1, b.w, 1);
    hud.fillRect(b.x, b.y, 1, b.h); hud.fillRect(b.x + b.w - 1, b.y, 1, b.h);
    ctxt(b.label, b.y + 3, 2, sel ? HUD_COL.title : HUD_COL.text);
  });
}
// index of the menu button under page position (cx, cy), or -1
export function menuButtonAt(cx, cy) {
  const x = cx / innerWidth * S.lowW, y = cy / innerHeight * LOW_H;
  return buttonRects().findIndex(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
}
