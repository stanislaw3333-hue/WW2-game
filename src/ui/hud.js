// HUD: drawn each frame into a small canvas (HUD_RES x the low-res buffer, nearest-neighbour scaled up; coordinates are low-res
// HUD pixels through the canvas transform set in render/renderer.js resize). All text uses the serif HUD_FONT.
import { clamp, LOW_H } from '../core/util.js';
import { S, player } from '../core/state.js';
import { HUD_FONT, HUD_COL, OBJECTIVES, TYPEWRITER, HUD_RETICLE_ALPHA, HUD_TEXT_SHARP, HUD_DAMAGE_FLASH, HUD_RES, PAPER, LOGIC, ITEMS, MG } from '../core/config.js';
import { holdFill } from '../logic/items.js';
import { mgHoldFill, mgHeat, mgHot } from '../player/mg.js';
import { hud } from '../render/renderer.js';
import { gun, curW } from '../weapons/guns.js';
import { menuButtons, DESK_ITEMS, PAPERS, CONTROL_LINES } from './menu.js';
import { deskItemAt } from './desk.js';
import { typewriterView } from './typewriter.js';
import { objectives, popup, popupAlpha } from '../objectives.js';
import { readSaves, slotLabel } from '../save.js';
import paperJpg from './paper.jpg';   // courtyard-assets/Briefing/5aa977d679df6492e84edbcbe6a83e5d.jpg: old ruled paper, the sub-menus' sheet

// text size in HUD pixels: 1 ~ small caption, 2 ~ prompt, 3 ~ heading (same scale numbers the pixel font used)
const fontPx = s => Math.round(7.6 * s);
function setFont(s, font = HUD_FONT) { hud.font = fontPx(s) + 'px ' + font; hud.textBaseline = 'top'; }
const textW = (str, s, font) => { setFont(s, font); return hud.measureText(str).width; };
// text is drawn once to a small cached sprite whose edge alpha is nudged toward 0/1 (HUD_TEXT_SHARP), so it stays a little crisper after the nearest-neighbour upscale
const sprites = new Map();
function sprite(str, s, col, face = HUD_FONT) {
  const key = s + '|' + col + '|' + face + '|' + str;
  let c = sprites.get(key);
  if (c) return c;
  if (sprites.size > 400) sprites.clear();
  // drawn at HUD_RES x the size, so it lands pixel for pixel on the HUD canvas (txt draws it back at HUD-pixel size)
  const font = Math.round(7.6 * s * HUD_RES) + 'px ' + face;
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
function txt(str, x, y, s = 1, col = HUD_COL.text, shadow = '#000', face = HUD_FONT) {
  x = Math.round(x); y = Math.round(y);
  const a = sprite(str, s, col, face), w = a.width / HUD_RES, h = a.height / HUD_RES;
  if (shadow) hud.drawImage(sprite(str, s, shadow, face), x + 1, y + 1, w, h);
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
  if (S.state === 'end') { drawEnd(W, H); return; }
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
  const tv = typewriterView();
  if (tv && !dead) drawTypewriter(tv, W);

  // health
  txt('Health', 56, H - 34, 1, HUD_COL.dim);
  hud.fillStyle = '#000'; hud.fillRect(56, H - 21, 54, 8);
  hud.fillStyle = '#403828'; hud.fillRect(57, H - 20, 52, 6);
  hud.fillStyle = player.hp > 50 ? '#7a9a48' : player.hp > 25 ? '#c8a048' : HUD_COL.warn; hud.fillRect(57, H - 20, Math.round(52 * player.hp / 100), 6);
  // ammo: rounds in the magazine, a single cartridge, then rounds in reserve (none on a machine gun's bipod or for the ray gun: their rounds never run out)
  if (!S.mg && !cw.endless) {
    const rs = String(cw.reserve), rx = Math.round(W - 10 - textW(rs, 3)), by = H - 30;
    txt(rs, rx, by, 3, cw.reserve ? HUD_COL.text : HUD_COL.warn);
    const bx = rx - 9;
    hud.fillStyle = '#000'; hud.fillRect(bx - 1, by + 2, 5, 17);
    hud.fillStyle = '#c8a048'; hud.fillRect(bx, by + 6, 3, 12);
    hud.fillStyle = '#b06830'; hud.fillRect(bx, by + 3, 3, 3);
    const ms = String(cw.ammo);
    txt(ms, Math.round(bx - 7 - textW(ms, 3)), by, 3, cw.ammo ? HUD_COL.text : HUD_COL.warn);
  }
  // on a machine gun's bipod: its barrel heat (MG.overheat), a meter where the ammo count goes, cold to hot colour as it fills, red and
  // blinking while overheated
  if (S.mg && !dead) {
    const O = MG.overheat, f = mgHeat(), hot = mgHot(), bw = 54, bx = W - 10 - bw, by = H - 21;
    txt('Heat', Math.round(bx - 6 - textW('Heat', 1)), by - 2, 1, hot ? HUD_COL.warn : HUD_COL.dim);
    hud.fillStyle = '#000'; hud.fillRect(bx - 1, by - 1, bw + 2, 8);
    hud.fillStyle = '#403828'; hud.fillRect(bx, by, bw, 6);
    const k = hot ? 1 : f, col = O.cold.map((v, i) => Math.round(v + (O.hot[i] - v) * k));
    if (!hot || Math.sin(S.time * 14) > -0.4) { hud.fillStyle = 'rgb(' + col.join(',') + ')'; hud.fillRect(bx, by, Math.round(bw * f), 6); }
  }
  // ammo picked up from a body (player/pickup.js): a small line above the ammo count
  if (S.pickT > 0 && !dead) txt(S.pickMsg, Math.round(W - 10 - textW(S.pickMsg, 1.1)), H - 46, 1.1, HUD_COL.dim);
  if (S.messageT > 0 && !dead) ctxt(S.message, 34, 1.4, HUD_COL.text);
  if (S.interact && S.state === 'play') ctxt(S.interact.prompt, H - 62, 1.4, HUD_COL.text);   // something to use with F (player/interact.js)
  const hf = Math.max(holdFill(), mgHoldFill());   // F held on a thing that takes time (logic/items.js) or on a machine gun (taking it): a bar under the prompt
  if (hf >= 0 && S.state === 'play') {
    const B = ITEMS.bar, x = Math.round((W - B.w) / 2), y = H - 62 + B.gap;
    hud.fillStyle = '#000'; hud.fillRect(x - 1, y - 1, B.w + 2, B.h + 2);
    hud.fillStyle = HUD_COL.title; hud.fillRect(x, y, Math.round(B.w * hf), B.h);
  }
  const oa = popupAlpha();
  if (!dead && S.state !== 'pause' && oa > 0) drawObjectivePopup(W, oa);
  if (S.fade > 0) { hud.fillStyle = 'rgba(0,0,0,' + S.fade.toFixed(3) + ')'; hud.fillRect(0, 0, W, H); }   // the level logic's fade to black
  if (dead) {
    hud.fillStyle = 'rgba(90,0,0,' + clamp(S.deadT * 0.5, 0, 0.55).toFixed(3) + ')'; hud.fillRect(0, 0, W, H);
    ctxt('YOU WERE KILLED', 80, 3.5, HUD_COL.title, '#200808');
    if (S.deadT > 1.2 && Math.floor(S.time * 2) % 2 === 0) ctxt('Click to try again', 128, 2, HUD_COL.text);
  }
  if (S.state === 'pause' && S.pauseMenu) { drawPaper(W, H); return; }   // the save paper (at a typewriter)
  if (S.state === 'pause') {
    hud.fillStyle = 'rgba(0,0,10,0.6)'; hud.fillRect(0, 0, W, H);
    ctxt('PAUSE', 52, 3.5, HUD_COL.title, '#201808');
    ctxt('Click to resume mission', 84, 1.4, HUD_COL.dim);
    drawButtons();
    drawObjectiveList(W);
  }
}

// the mission is over (the level logic's end action, logic/logic.js): darkened (or faded) screen, complete / failed and why, then
// "click to continue" (session.js start: the main menu, or the last save after a failure)
function drawEnd(W, H) {
  hud.fillStyle = 'rgba(0,0,0,' + Math.max(S.fade, clamp(S.deadT * 0.6, 0, 0.7)).toFixed(3) + ')'; hud.fillRect(0, 0, W, H);
  ctxt(S.endWon ? 'MISSION COMPLETE' : 'MISSION FAILED', LOGIC.titleY, 3.5, S.endWon ? HUD_COL.title : HUD_COL.warn, '#201808');
  if (S.endMsg) ctxt(S.endMsg, LOGIC.lineY, 1.4, HUD_COL.text);
  if (S.deadT > LOGIC.clickT && Math.floor(S.time * 2) % 2 === 0) ctxt('Click to continue', LOGIC.lineY + 24, 2, HUD_COL.text);
}
// a framed panel in the pause buttons' style (dark brown, gold edge)
function panel(x, y, w, h) {
  hud.fillStyle = '#2e2210'; hud.fillRect(x, y, w, h);
  hud.fillStyle = HUD_COL.title; hud.fillRect(x, y, w, 1); hud.fillRect(x, y + h - 1, w, 1); hud.fillRect(x, y, 1, h); hud.fillRect(x + w - 1, y, 1, h);
}
// words wrapped to w HUD pixels at text size s
function wrap(str, w, s) {
  const out = []; let line = '';
  for (const word of str.split(' ')) {
    const t = line ? line + ' ' + word : word;
    if (line && textW(t, s) > w) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
// the objectives (objectives.js) on the left, [ ] open, [x] done, [-] failed (red): in the pause menu (at listY) in a framed panel, and on screen (at popupY)
// as plain shadowed text with no frame when the mission starts or they change, the changed rows in the title colour
function drawObjectiveList(W, top = OBJECTIVES.listY, title = 'OBJECTIVES', changed = null, framed = true) {
  if (!objectives.length) return;
  const O = OBJECTIVES, lh = Math.round(fontPx(O.size) * 1.2), head = 18;
  const w = Math.min(O.listW, Math.floor((W - 110) / 2) - O.listX - 6), tw = w - 14 - Math.round(textW('[x] ', O.size));
  const rows = objectives.map(o => wrap(o.text, tw, O.size));
  const h = head + rows.reduce((n, r) => n + r.length * lh + O.rowGap, 0) + 4;
  if (framed) panel(O.listX, top, w, h);
  txt(title, O.listX + 7, top + 5, 1.3, HUD_COL.title);
  if (framed) { hud.fillStyle = HUD_COL.title; hud.fillRect(O.listX + 6, top + 15, w - 12, 1); }
  let y = top + head + 3;
  objectives.forEach((o, i) => {
    const col = changed && changed.has(o.id) ? HUD_COL.title : o.failed ? O.failCol : o.done ? HUD_COL.dim : HUD_COL.text;
    txt(o.done ? '[x]' : o.failed ? '[-]' : '[ ]', O.listX + 7, y, O.size, col);
    rows[i].forEach((l, j) => {
      const lx = O.listX + 7 + Math.round(textW('[x] ', O.size)), ly = y + j * lh;
      txt(l, lx, ly, O.size, col);
      if (o.done || o.failed) { hud.fillStyle = col; hud.fillRect(lx, ly + Math.round(lh / 2) - 1, Math.round(textW(l, O.size)), 1); }   // struck through
    });
    y += rows[i].length * lh + O.rowGap;
  });
}
// the list on screen at the mission start and when objectives change: plain text, no frame; fades in and out (silent)
function drawObjectivePopup(W, a) {
  hud.globalAlpha = a;
  drawObjectiveList(W, OBJECTIVES.popupY, popup.kind === 'update' ? 'OBJECTIVES UPDATED' : 'OBJECTIVES', popup.changed, false);
  hud.globalAlpha = 1;
}

// title screens (ui/menu.js S.menu) over the desk (ui/desk.js): letterbox bars
function drawLetterbox(W, H) {
  hud.fillStyle = '#000'; hud.fillRect(0, 0, W, 14); hud.fillRect(0, H - 14, W, 14);
}
const blink = () => Math.floor(S.time * 1.6) % 2 === 0;
function titleWord(y, s) {
  ctxt('COURTYARD 1944', y, s, HUD_COL.title, '#201808');
  const w = Math.round(textW('COURTYARD 1944', s)), x = Math.round((S.lowW - w) / 2), ry = y + Math.round(fontPx(s) * 1.2);
  hud.fillStyle = '#000'; hud.fillRect(x + 1, ry + 1, w, 2);
  hud.fillStyle = '#8a1c10'; hud.fillRect(x, ry, w, 2);   // a red rule under the title
}
// the mission's location line (ui/typewriter.js): the block sits on the top right and is laid out from the whole text, so the letters
// appear to the right of the ones typed before instead of the line sliding left as it grows
function drawTypewriter(tv, W) {
  const s = TYPEWRITER.size, lh = Math.round(fontPx(s) * 1.25), x = Math.round(W - TYPEWRITER.right - Math.max(...tv.full.map(l => textW(l, s))));
  hud.globalAlpha = tv.alpha;
  tv.typed.forEach((l, i) => { if (l) txt(l, x, TYPEWRITER.top + i * lh, s, HUD_COL.text); });
  hud.globalAlpha = 1;
}
// the mission briefing (ui/briefing.js): the picture is a page layer under this canvas (near full resolution); the HUD only adds the
// prompt once the narration is over
function drawBriefing(W, H) {
  if (S.briefDone) {
    hud.fillStyle = 'rgba(0,0,0,0.6)'; hud.fillRect(0, H - 30, W, 22);
    if (blink()) ctxt('Press any button to continue', H - 26, 1.8, HUD_COL.text);
  }
}

// ---- paper menus: a real sheet of old ruled paper (ui/paper.jpg) over the darkened desk, typewritten (PAPER in core/config.js)
const paperImg = new Image();
paperImg.src = paperJpg;
const papers = new Map();   // "w x h" -> the sheet's picture, made once at HUD_RES x the detail (once the photo has loaded)
function paperPicture(w, h) {
  const key = w + 'x' + h;
  if (papers.has(key)) return papers.get(key);
  const c = document.createElement('canvas'), W = c.width = w * HUD_RES, H = c.height = h * HUD_RES, g = c.getContext('2d'), [r, gr, b] = PAPER.paper;
  if (!(paperImg.complete && paperImg.naturalWidth)) { g.fillStyle = `rgb(${r},${gr},${b})`; g.fillRect(0, 0, W, H); return c; }   // until the photo loads
  // the photo, cropped to the sheet's shape (its middle), scaled smooth
  const iw = paperImg.naturalWidth, ih = paperImg.naturalHeight, k = Math.min(iw / W, ih / H), sw = W * k, sh = H * k;
  g.imageSmoothingQuality = 'high'; g.drawImage(paperImg, (iw - sw) / 2, (ih - sh) * 0.4, sw, sh, 0, 0, W, H);
  // darkened in places along the edges and in the corners (soft brown patches, half off the sheet)
  const burn = (x, y, rr, a) => { const s = g.createRadialGradient(x, y, 0, x, y, rr); s.addColorStop(0, `rgba(84,50,18,${a})`); s.addColorStop(1, 'rgba(84,50,18,0)'); g.fillStyle = s; g.fillRect(x - rr, y - rr, 2 * rr, 2 * rr); };
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H]]) burn(x, y, 40 + rnd() * 30, 0.3);
  for (let i = 0; i < 16; i++) {
    const side = i % 4, t = rnd(), x = side === 0 ? 0 : side === 1 ? W : t * W, y = side === 2 ? 0 : side === 3 ? H : t * H;
    burn(x, y, 12 + rnd() * 34, 0.1 + rnd() * 0.18);
  }
  // a coffee cup ring at the bottom right: a smooth round rim, darkest at its outer edge where the coffee dried (heavier on one side),
  // a dirty brown wash inside with blotches, a fainter second ring where the cup was set down before, and a few drips
  const cx = W * 0.73, cy = H * 0.82, R = W * 0.16, C = 'rgba(88,48,16,';
  const disc = (x, y, rr, stops) => { const s = g.createRadialGradient(x, y, 0, x, y, rr); for (const [o, al] of stops) s.addColorStop(o, C + al + ')'); g.fillStyle = s; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); };
  disc(cx, cy, R, [[0, 0.1], [0.6, 0.14], [0.9, 0.2], [1, 0]]);                         // the wash inside
  for (let i = 0; i < 5; i++) { const an = rnd() * 6.3, d = rnd() * R * 0.6; disc(cx + Math.cos(an) * d, cy + Math.sin(an) * d, R * (0.2 + rnd() * 0.3), [[0, 0.08], [1, 0]]); }   // blotches
  const rim = (x, y, rr, al) => disc(x, y, rr, [[0, 0], [0.8, 0], [0.9, al * 0.45], [0.97, al], [1, 0]]);
  rim(cx, cy, R, 0.7);
  rim(cx + 1.2, cy + 1, R, 0.35);                                                          // the rim is thicker on the lower right
  g.save(); g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * 2, 2.6, 5.6); g.closePath(); g.clip();
  rim(cx + R * 0.2, cy - R * 0.14, R * 0.99, 0.3);                                         // the earlier ring, only partly showing
  g.restore();
  for (let i = 0; i < 7; i++) { const an = rnd() * 6.3, d = R * (1.05 + rnd() * 0.35); disc(cx + Math.cos(an) * d, cy + Math.sin(an) * d, 1 + rnd() * 2.5, [[0, 0.45], [1, 0]]); }   // drips
  // a defined edge: a thin darker line round the sheet
  g.strokeStyle = 'rgba(70,42,16,0.55)'; g.lineWidth = 1.5; g.strokeRect(0.75, 0.75, W - 1.5, H - 1.5);
  papers.set(key, c);
  return c;
}
// where everything on the open paper goes, in HUD pixels: the sheet (upright, like a real page), its heading, plain typed lines, and the
// buttons (menu lines)
const PW = 172, PH = 210, PT = 1.3, PM = 16, PSLOT = 13, PSLOT_T = 1.05;   // save slot lines: spacing and text size
// the paper open now: in the title screens S.menu, over the pause screen S.pauseMenu (the save paper); '' = none
const paperKey = () => (S.state === 'title' ? (PAPERS[S.menu] ? S.menu : '') : S.state === 'pause' ? S.pauseMenu : '');
function paperLayout() {
  const x = Math.round((S.lowW - PW) / 2), y = 15, ly = y + 46, lines = [], key = paperKey();
  let title = PAPERS[key].title;
  if (key === 'save' && S.saveAsk >= 0) {   // overwriting a used slot: which one, then Yes / No
    title = 'OVERWRITE?';
    lines.push({ str: 'Save over this game?', y: ly, s: 1.15 }, { str: slotLabel(readSaves()[S.saveAsk], S.saveAsk), y: ly + 14, s: PSLOT_T, ink: true });
  }
  if (S.menu === 'controls') CONTROL_LINES.forEach((l, i) => lines.push({ str: l, y: ly - 4 + i * 10, s: 1.1 }));
  const buttons = menuButtons().map((bt, i) => {
    const by = bt.id === 'back' ? y + PH - 28 : bt.slot ? ly - 6 + i * PSLOT : ly + (bt.row ?? i) * 18;   // save slots: ten closer lines
    const label = key === 'newgame' && bt.id !== 'back' ? (bt.on ? '[x] ' : '[ ] ') + bt.label : bt.label;
    return { ...bt, label, x: x + PM - 4, y: by - 3, w: PW - 2 * PM + 8, h: bt.slot ? PSLOT - 1 : 15 };
  });
  return { x, y, title, lines, buttons };
}
function drawPaper(W, H) {
  hud.fillStyle = `rgba(0,0,0,${PAPER.dim})`; hud.fillRect(0, 0, W, H);
  const L = paperLayout();
  hud.fillStyle = 'rgba(0,0,0,0.5)'; hud.fillRect(L.x + 4, L.y + 5, PW, PH);   // its shadow on the desk
  hud.imageSmoothingEnabled = true; hud.drawImage(paperPicture(PW, PH), L.x, L.y, PW, PH); hud.imageSmoothingEnabled = false;
  const t = (str, x, y, s, col) => txt(str, x, y, s, col, null, PAPER.font);
  if (L.title) {
    const tw = textW(L.title, 2, PAPER.font), tx = Math.round(L.x + (PW - tw) / 2);
    t(L.title, tx, L.y + 14, 2, PAPER.ink);
    hud.fillStyle = PAPER.ink; hud.fillRect(tx, L.y + 32, Math.round(tw), 1);
  }
  for (const l of L.lines) if (l.str) t(l.str, L.x + PM, l.y, l.s || PT, (l.s && S.menu === 'controls') || l.ink ? PAPER.ink : PAPER.faded);
  L.buttons.forEach((b, i) => {
    if (i === S.menuSel) { hud.fillStyle = PAPER.mark; hud.fillRect(b.x, b.y, b.w, b.h); }   // a faint yellow marker over the picked line
    t(b.label, b.x + 4, b.y + (b.slot ? 1 : 2), b.slot ? PSLOT_T : PT, b.slot && b.label.endsWith('(empty)') ? PAPER.faded : PAPER.ink);
  });
}
function drawTitle(W, H) {
  if (S.menu === 'briefing') { drawBriefing(W, H); return; }
  if (paperKey()) drawPaper(W, H);
  else {   // the desk: the picked item's name in big letters at the top, else the game's title
    const it = S.menuSel >= 0 ? DESK_ITEMS[S.menuSel] : null;
    if (it) ctxt(it.label.toUpperCase(), 18, 4, HUD_COL.title, '#201808'); else titleWord(20, 3.2);
  }
  drawLetterbox(W, H);
}

// the menu buttons now on screen (ui/menu.js), in low-res HUD pixels: the lines of the open paper, or the pause menu's buttons (one width,
// centred, one under the other)
function buttonRects() {
  if (paperKey()) return paperLayout().buttons;
  if (S.state === 'title') return [];
  const b = menuButtons();
  if (!b.length) return [];
  const w = Math.round(Math.max(...b.map(x => textW(x.label, 2)))) + 24, y0 = 104;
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
// index of the menu button (or, on the desk, the desk item) under page position (cx, cy), or -1
export function menuButtonAt(cx, cy) {
  if (S.state === 'title' && S.menu === 'main') return deskItemAt(cx, cy);
  const x = cx / innerWidth * S.lowW, y = cy / innerHeight * LOW_H;
  return buttonRects().findIndex(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
}
