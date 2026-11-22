// Level editor: draws a level layout (src/levels/<id>/layout.json) as vector shapes: areas, lines and points. Served by tools/serve.js
// at /editor/; Save writes the file through the server, which rebuilds the game. The shape maths and the kinds come straight from the
// game's own src/world/layout/ files, so what is drawn here is what the game builds. Guide: docs/level-editor.md.
import { shapeLine, pointInPoly, nearestOnLine, lineLength } from '/src/world/layout/curve.js';
import { SOLDIER_TYPES as TYPE_DEFS } from '/src/enemies/uniforms.js';   // each type's AI rating (skill)
import { AREAS, LINES, POINTS, SOLDIER_TYPES, WEAPONS, BUILDINGS, WALL_MATS, ROOF_MATS, FLOORS, ROOFS, STAIR, DOOR, TEXTURE_SLOTS } from '/src/world/layout/kinds.js';

const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const CAT = { area: AREAS, line: LINES, point: POINTS, building: BUILDINGS };
const MIN = { area: 3, line: 2, building: 3 };
const FACING = new Set(['spawn', 'enemy', 'stairs', 'model']);   // (a model's front is its +Z: the gun of a tank imported with turn=90)
// building materials: the built-in choices, plus texture library slots of the same group made on the /texlib/ page
let libSlots = {};
// imported models (tools/import_model.mjs): name -> meta { size: [x, y, z] m, tris, thumb, source }; the one new model points get
let models = {}, curModel = null;
async function loadModels() {
  try { models = Object.fromEntries((await (await fetch('/api/props')).json()).map(m => [m.name, m])); } catch { models = {}; }
  if (!models[curModel]) curModel = Object.keys(models)[0] || null;
}
const thumbs = {};
const thumbOf = name => { if (!models[name]?.thumb) return null; if (!thumbs[name]) { thumbs[name] = new Image(); thumbs[name].src = '/props/' + name + '_thumb.png'; thumbs[name].onload = redraw; } return thumbs[name]; };
const withLib = (base, group) => [...Object.keys(base).map(k => [k, k]), ...Object.entries(libSlots).filter(([n, s]) => s.group === group && !base[n] && !Object.values(base).includes(n)).map(([n]) => [n, n + ' (library)'])];
// ground textures for an area's / ground line's Texture menu and the level's Ground: the built-in ground materials, plus library ground slots
const groundMats = () => [...Object.keys(TEXTURE_SLOTS).filter(k => TEXTURE_SLOTS[k].group === 'ground').map(k => [k, k]),
  ...Object.entries(libSlots).filter(([n, s]) => s.group === 'ground' && !TEXTURE_SLOTS[n]).map(([n]) => [n, n + ' (library)'])];
const closedShape = s => s.type === 'area' || s.type === 'building' || !!s.closed;
// storeys: inner walls, doors and stairs belong to one (an inner wall may be on every storey); the Storey menu picks the one being edited
const curStorey = () => $('storey').value === 'all' ? null : +$('storey').value;
const onStorey = s => s.kind === 'inner' || s.kind === 'door' || s.kind === 'stairs';
const shown = s => !onStorey(s) || curStorey() === null || (s.kind === 'inner' && s.every) || (s.storey || 0) === curStorey();
let rectMode = true;   // Building tool: three clicks for a turned rectangle (else click a polygon)
// a building's settings: its preset, overridden by what is set on it (as world/building.js reads them)
const bset = s => { const P = BUILDINGS[s.kind] || BUILDINGS.house, o = {}; for (const k in P) o[k] = s[k] ?? P[k]; return o; };
const buildings = () => doc.shapes.filter(s => s.type === 'building' && s.pts.length >= 3);
const stairLen = p => { const b = buildings().find(b => pointInPoly(p.x, p.z, b.pts)); return (b ? bset(b).storeyH : 3) / STAIR.slope; };
// a door point moved onto the nearest building wall (within 2 m), turned to lie along it
// (an inner wall on the door's storey within 1 m wins over an outer wall, as the game matches them: world/building.js)
function snapDoor(p) {
  let best = null;
  for (const b of buildings()) {
    const line = [...b.pts, b.pts[0]], h = nearestOnLine(p.x, p.z, line);
    if (h.d < 2 && (!best || h.d < best.d)) best = { d: h.d, a: line[h.seg], b: line[h.seg + 1] };
  }
  for (const w of doc.shapes) {
    if (w.kind !== 'inner' || w.pts.length < 2 || !(w.every || (w.storey || 0) === (p.storey || 0))) continue;
    const h = nearestOnLine(p.x, p.z, w.pts);
    if (h.d < 1 && (!best || h.d < best.d + 0.5)) best = { d: h.d, a: w.pts[h.seg], b: w.pts[h.seg + 1] };
  }
  if (!best) return;
  const { a, b } = best, dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / l2));
  p.x = r2(a[0] + dx * t); p.z = r2(a[1] + dz * t); p.rot = Math.round(Math.atan2(-dz, dx) * 1000) / 1000;
}
// the rectangle on edge p0-p1 reaching to the cursor's side (depth snapped to the grid step)
function rectFrom(p0, p1) {
  const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
  let d = (mouse.x - p0[0]) * nx + (mouse.z - p0[1]) * nz;
  if ($('snap').checked && !mouse.shift) d = Math.round(d / step()) * step();
  return [p0, p1, [r2(p1[0] + nx * d), r2(p1[1] + nz * d)], [r2(p0[0] + nx * d), r2(p0[1] + nz * d)]];
}   // points drawn with a facing arrow (rot: facing (sin, cos)); others turn their footprint

let levelId = null, doc = null, sel = null, tool = 'select';
const kind = { area: 'grass', line: 'road', point: 'crate', building: 'house' };
const SQUARE_CRATE = /^crated?$/;   // crate, crate2.. crate4: square crates of different faces (a size, stackable)
const view = { cx: 0, cz: 0, zoom: 5 };   // zoom: screen px per metre
let drawing = null, drag = null, spaceDown = false, bg = null, dirty = false, need = false;
let hist = [], fut = [];
const mouse = { sx: 0, sy: 0, x: 0, z: 0, shift: false, ctrl: false };

// ------------------------------------------------------------------ coordinates and snapping
const W = () => cv.clientWidth, H = () => cv.clientHeight;
const toS = (x, z) => [(x - view.cx) * view.zoom + W() / 2, (z - view.cz) * view.zoom + H() / 2];
const toW = (sx, sy) => [(sx - W() / 2) / view.zoom + view.cx, (sy - H() / 2) / view.zoom + view.cz];
const r2 = v => Math.round(v * 100) / 100;
const step = () => +$('step').value;
const verts = s => s.type === 'point' ? [[s.x, s.z]] : s.pts;
const byId = id => doc.shapes.find(s => s.id === id);
const selected = () => sel && byId(sel);

// a point snapped to an existing corner within 8 px, else to the grid (Shift or Snap off: free); from `prev` with Ctrl: 15 degree steps
function snapPt(x, z, o = {}) {
  if (o.prev && mouse.ctrl) {
    const dx = x - o.prev[0], dz = z - o.prev[1], a = Math.round(Math.atan2(dz, dx) / (Math.PI / 12)) * Math.PI / 12;
    const l = Math.round(Math.hypot(dx, dz) / step()) * step();
    return [r2(o.prev[0] + Math.cos(a) * l), r2(o.prev[1] + Math.sin(a) * l)];
  }
  if (mouse.shift || !$('snap').checked) return [r2(x), r2(z)];
  let best = null, bd = 8 / view.zoom;
  for (const s of doc.shapes) {
    if (s.id === o.skip) continue;
    for (const p of verts(s)) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; best = p; } }
  }
  if (drawing) for (const p of drawing.pts) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; best = p; } }
  if (best) return [best[0], best[1]];
  // an inner wall's ends snap onto a building's walls or another inner wall within 8 px (the spot on the grid line nearest the cursor)
  const innerWork = (drawing && drawing.kind === 'inner') || (o.skip && byId(o.skip)?.kind === 'inner');
  if (innerWork) {
    let hit = null, hd = 8 / view.zoom;
    for (const s of doc.shapes) {
      if (s.id === o.skip || !(s.type === 'building' || (s.kind === 'inner' && shown(s)))) continue;
      const line = s.type === 'building' ? [...s.pts, s.pts[0]] : s.pts;
      for (let k = 0; k < line.length - 1; k++) {
        const a = line[k], b = line[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < hd) { hd = d; hit = [r2(px), r2(pz)]; }
      }
    }
    if (hit) return hit;
  }
  const st = step();
  return [r2(Math.round(x / st) * st), r2(Math.round(z / st) * st)];
}

// ------------------------------------------------------------------ history
function commit() { hist.push(JSON.stringify(doc)); if (hist.length > 300) hist.shift(); fut = []; setDirty(true); }
function undo() { if (!hist.length) return; fut.push(JSON.stringify(doc)); doc = JSON.parse(hist.pop()); afterChange(); }
function redo() { if (!fut.length) return; hist.push(JSON.stringify(doc)); doc = JSON.parse(fut.pop()); afterChange(); }
function afterChange() { if (sel && !byId(sel)) sel = null; setDirty(true); panels(); redraw(); }
function setDirty(v) { dirty = v; $('save').classList.toggle('dirty', v); $('save').textContent = v ? 'Save •' : 'Save'; }

// ------------------------------------------------------------------ shapes
function newId() { let n = 0; for (const s of doc.shapes) { const m = /^s(\d+)$/.exec(s.id); if (m) n = Math.max(n, +m[1]); } return 's' + (n + 1); }
function makeShape(type, k, pts) {
  const s = { id: newId(), type, kind: k };
  if (type === 'point') {
    Object.assign(s, { x: pts[0][0], z: pts[0][1], rot: 0 });
    if (k === 'enemy') s.soldier = 'infantry';
    if (k === 'note') Object.assign(s, { text: 'Note', label: true });
    if (k === 'crater') s.size = 3;
    if (k === 'model') s.model = curModel;
    if ((k === 'door' || k === 'stairs') && curStorey()) s.storey = curStorey();
    if (k === 'door') snapDoor(s);
    return s;
  }
  if (type === 'building') { s.pts = pts; return s; }   // its settings come from the preset until changed
  const K = CAT[type][k];
  s.smooth = k === 'patrol' || k === 'inner' ? false : $('smoothNew').checked;
  if (k === 'inner' && curStorey()) s.storey = curStorey();
  if (type === 'line') { if (K.width) s.width = K.width; if (K.height) s.height = K.height; }
  s.pts = pts;
  return s;
}
const emptyDoc = id => ({ version: 1, id, ground: 'grass', bounds: { x0: -50, x1: 50, z0: -50, z1: 50 }, shapes: [] });

// the footprint of a point: [long, across] for props with a box size, else a radius
function pointSize(p) {
  if (p.kind === 'model') { const m = models[p.model], k = p.scale || 1; return m ? [Math.max(0.2, m.size[0] * k), Math.max(0.2, m.size[2] * k)] : [1, 1]; }
  if (p.kind === 'door') return [p.width || DOOR.width, 0.35];
  if (p.kind === 'stairs') return [stairLen(p), p.width || STAIR.width];   // [run, width]; drawn from its foot up the flight
  const s = POINTS[p.kind]?.size ?? 0.5; return p.size !== undefined && !Array.isArray(s) ? p.size : s;
}
const axisOf = p => FACING.has(p.kind) ? [Math.sin(p.rot || 0), Math.cos(p.rot || 0)] : [Math.cos(p.rot || 0), -Math.sin(p.rot || 0)];
function rotHandle(p) {
  const s = pointSize(p), [ax, az] = axisOf(p), r = p.kind === 'stairs' ? s[0] + 0.8 : p.kind === 'model' ? s[1] / 2 + 1.2 : (Array.isArray(s) ? s[0] / 2 : s / 2) + 1.2;
  return [p.x + ax * r, p.z + az * r];
}

// ------------------------------------------------------------------ drawing
function redraw() { if (!need) { need = true; requestAnimationFrame(render); } }
function alpha(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function pathOf(line, close) {
  ctx.beginPath();
  line.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  if (close) ctx.closePath();
}

function render() {
  need = false;
  const dpr = devicePixelRatio || 1, w = W(), h = H();
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#121416'; ctx.fillRect(0, 0, w, h);
  if (!doc) return;
  drawGrid();
  // ground under everything
  const B = doc.bounds;
  { const [x0, y0] = toS(B.x0, B.z0), [x1, y1] = toS(B.x1, B.z1); ctx.fillStyle = alpha(AREAS[doc.ground]?.color || '#4f7a3a', 0.18); ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
  if ($('mapOn').checked && map && map.id === levelId) drawBackground(map);
  if ($('bgOn').checked && bg) drawBackground(bg);
  for (const s of doc.shapes) if (s.type === 'area') drawArea(s);
  for (const s of doc.shapes) if (s.type === 'building') drawBuilding(s);
  // shapes on another storey than the one being edited are faded
  const fade = (s, fn) => { if (shown(s)) { fn(s); return; } ctx.save(); ctx.globalAlpha = 0.18; fn(s); ctx.restore(); };
  for (const s of doc.shapes) if (s.type === 'line') fade(s, drawLine);
  for (const s of doc.shapes) if (s.type === 'point') fade(s, drawPoint);
  { const [x0, y0] = toS(B.x0, B.z0), [x1, y1] = toS(B.x1, B.z1); ctx.setLineDash([8, 6]); ctx.strokeStyle = '#e0b050aa'; ctx.lineWidth = 1.5; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]); }
  const s = selected();
  if (s) drawSelection(s);
  if (drawing) drawInProgress();
}

function drawGrid() {
  const [wx0, wz0] = toW(0, 0), [wx1, wz1] = toW(W(), H());
  const minor = view.zoom >= 9 ? 1 : view.zoom >= 3 ? 5 : 10, major = view.zoom >= 1.2 ? 10 : 50;
  ctx.lineWidth = 1;
  for (const [g, col] of [[minor, '#ffffff0d'], [major, '#ffffff22']]) {
    ctx.strokeStyle = col; ctx.beginPath();
    for (let x = Math.ceil(wx0 / g) * g; x <= wx1; x += g) { const sx = Math.round(toS(x, 0)[0]) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, H()); }
    for (let z = Math.ceil(wz0 / g) * g; z <= wz1; z += g) { const sy = Math.round(toS(0, z)[1]) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(W(), sy); }
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff55'; ctx.font = '10px system-ui';
  for (let x = Math.ceil(wx0 / major) * major; x <= wx1; x += major) ctx.fillText(x, toS(x, 0)[0] + 3, 11);
  for (let z = Math.ceil(wz0 / major) * major; z <= wz1; z += major) ctx.fillText(z, 3, toS(0, z)[1] - 3);
  const [ox, oz] = toS(0, 0); ctx.strokeStyle = '#ffffff44'; ctx.beginPath(); ctx.moveTo(ox - 6, oz); ctx.lineTo(ox + 6, oz); ctx.moveTo(ox, oz - 6); ctx.lineTo(ox, oz + 6); ctx.stroke();
  ctx.fillText('N ↑ (-z)', W() - 58, 14);
}

function drawBackground(b) {   // a picture of the level: { img, x0, z0, ppm (pixels per metre, default 1) }
  const k = view.zoom / (b.ppm || 1);
  ctx.save(); ctx.globalAlpha = b === map ? Math.min(1, +$('bgAlpha').value + 0.4) : +$('bgAlpha').value; ctx.imageSmoothingEnabled = false;
  const [x, y] = toS(b.x0, b.z0); ctx.drawImage(b.img, x, y, b.img.width * k, b.img.height * k);
  ctx.restore();
}

// the built level seen from above: the game is loaded in a hidden frame and draws itself with __g.topdown (debug/topdown.js)
let map = null;
const maps = {};
function builtMap(id) {
  return maps[id] ||= new Promise((res, rej) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-3000px;top:0;width:320px;height:200px;border:0;visibility:hidden';
    f.src = `/index.html?test&level=${encodeURIComponent(id)}`;
    const fail = e => { clearInterval(t); f.remove(); delete maps[id]; rej(e); };
    let n = 0;
    const t = setInterval(() => {
      if (++n > 240) return fail(new Error('the game did not load in 60 s'));
      let g; try { g = f.contentWindow.__g; } catch { return; }
      if (!g || !g.topdown || f.contentDocument.readyState !== 'complete') return;
      clearInterval(t);
      setTimeout(() => {   // a moment for the textures to finish decoding
        let m; try { m = g.topdown({ ppm: 4, pad: 6, bare: true }); } catch (e) { return fail(e); } finally { f.remove(); }
        const img = new Image();
        img.onload = () => res({ id, img, x0: m.bounds.x0, z0: m.bounds.z0, ppm: m.ppm, bounds: m.bounds });
        img.onerror = () => fail(new Error('bad map picture'));
        img.src = m.aerial;
      }, 1500);
    }, 250);
    document.body.appendChild(f);
  });
}

function drawArea(s) {
  if (s.pts.length < 2) return;
  const K = AREAS[s.kind] || { color: '#ff00ff' }, line = shapeLine(s);
  pathOf(line, true);
  ctx.fillStyle = alpha(K.color, s.kind === 'forest' ? 0.95 : 0.6); ctx.fill();
  ctx.strokeStyle = alpha(K.color, 1); ctx.lineWidth = 1.5; ctx.stroke();
  if (s.kind === 'forest') {   // tree marks along the edge, inside
    ctx.fillStyle = '#5a9a4a';
    for (let k = 0; k < line.length - 1; k += 3) { const [x, y] = toS(line[k][0], line[k][1]); ctx.beginPath(); ctx.arc(x, y, Math.max(2, 1.2 * view.zoom), 0, 7); ctx.fill(); }
  }
}

function drawLine(s) {
  if (s.pts.length < 2) return;
  const K = LINES[s.kind] || { color: '#ff00ff', width: 1 }, line = shapeLine(s), w = s.width || K.width || 0.3, px = Math.max(2, w * view.zoom);
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  if (s.kind === 'inner') {   // a room wall: light, outlined, its storey written at its middle
    pathOf(s.pts); ctx.lineJoin = 'miter'; ctx.lineCap = 'square';
    ctx.strokeStyle = '#202020'; ctx.lineWidth = Math.max(3, w * view.zoom) + 2; ctx.stroke();
    ctx.strokeStyle = K.color; ctx.lineWidth = Math.max(3, w * view.zoom); ctx.stroke(); ctx.lineCap = 'butt';
    if (view.zoom > 5) {
      const a = s.pts[0], b = s.pts[1], [x, y] = toS((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ctx.fillStyle = '#000'; ctx.font = 'bold 9px system-ui'; ctx.fillText(s.every ? 'all' : (s.storey || 0) + 'F', x + 4, y - 4);
    }
    return;
  }
  if (K.ground) {
    pathOf(line); ctx.strokeStyle = alpha(K.color, 0.95); ctx.lineWidth = px; ctx.stroke();
    ctx.setLineDash([6, 6]); ctx.strokeStyle = '#ffffff40'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === 'fence') {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = 2; ctx.setLineDash([7, 3]); ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === 'wire') {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = Math.max(2, px * 0.6); ctx.setLineDash([2, 3]); ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === 'patrol') {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
    for (let k = 0; k < s.pts.length - 1; k++) arrow(s.pts[k], s.pts[k + 1], K.color);
  } else {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = px; ctx.stroke();
    if (s.kind === 'treeline') {   // ticks on the forest side
      const sg = s.flip ? -1 : 1; ctx.strokeStyle = K.color; ctx.lineWidth = 2;
      for (let k = 0; k < line.length - 1; k++) {
        const [ax, az] = line[k], [bx, bz] = line[k + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l * sg, nz = (bx - ax) / l * sg;
        const [x, y] = toS((ax + bx) / 2, (az + bz) / 2); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * Math.max(6, 2 * view.zoom), y + nz * Math.max(6, 2 * view.zoom)); ctx.stroke();
      }
    }
  }
}
function arrow(a, b, col) {
  const [ax, ay] = toS(a[0], a[1]), [bx, by] = toS(b[0], b[1]), mx = (ax + bx) / 2, my = (ay + by) / 2, ang = Math.atan2(by - ay, bx - ax);
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(mx + Math.cos(ang) * 7, my + Math.sin(ang) * 7);
  ctx.lineTo(mx + Math.cos(ang + 2.5) * 7, my + Math.sin(ang + 2.5) * 7); ctx.lineTo(mx + Math.cos(ang - 2.5) * 7, my + Math.sin(ang - 2.5) * 7); ctx.fill();
}

// a building: its footprint in the preset's colour, walls as thick as set, the roof's ridge dashed, storeys and ruin written on it
function drawBuilding(s) {
  if (s.pts.length < 2) return;
  const K = BUILDINGS[s.kind] || BUILDINGS.house, o = bset(s);
  pathOf(s.pts, true); ctx.fillStyle = alpha(K.color, 0.85); ctx.fill();
  ctx.lineJoin = 'miter'; ctx.strokeStyle = '#202020'; ctx.lineWidth = Math.max(2, o.thick * view.zoom); ctx.stroke();
  if (o.ruin > 0) { ctx.setLineDash([4, 4]); ctx.strokeStyle = '#e8d8b0'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
  const n = s.pts.length, cx = s.pts.reduce((t, p) => t + p[0], 0) / n, cz = s.pts.reduce((t, p) => t + p[1], 0) / n;
  if (n === 4 && (o.roof === 'gable' || o.roof === 'hip') && o.ruin < 0.35) {
    const e0 = [s.pts[1][0] - s.pts[0][0], s.pts[1][1] - s.pts[0][1]], e1 = [s.pts[2][0] - s.pts[1][0], s.pts[2][1] - s.pts[1][1]];
    const [al, ac] = Math.hypot(...e0) >= Math.hypot(...e1) ? [e0, e1] : [e1, e0], A = Math.hypot(...al) / 2, Cw = Math.hypot(...ac) / 2;
    const ua = [al[0] / (2 * A), al[1] / (2 * A)], ra = o.roof === 'hip' ? Math.max(0, A - Cw) : A;
    const r0 = [cx - ua[0] * ra, cz - ua[1] * ra], r1 = [cx + ua[0] * ra, cz + ua[1] * ra];
    ctx.strokeStyle = '#00000088'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); pathOf([r0, r1]); ctx.stroke();
    if (o.roof === 'hip') for (const p of s.pts) { const r = ((p[0] - cx) * ua[0] + (p[1] - cz) * ua[1]) < 0 ? r0 : r1; pathOf([r, p]); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  const [x, y] = toS(cx, cz);
  ctx.fillStyle = '#000000cc'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(`${o.storeys}F${o.basements > 0 ? ' +' + o.basements + 'B' : ''}${o.ruin > 0 ? ' · ruin' : ''}`, x, y + 4); ctx.textAlign = 'start';
}

function drawPoint(p) {
  const K = POINTS[p.kind] || { color: '#ff00ff' }, size = pointSize(p), [x, y] = toS(p.x, p.z);
  ctx.lineWidth = 1.5;
  if (p.kind === 'stairs') {   // the flight from its foot: treads every 0.3 m and an arrow up
    const [ax, az] = axisOf(p), cx = -az, cz = ax, [len, w] = size, h = w / 2;
    pathOf([[p.x + cx * h, p.z + cz * h], [p.x + cx * h + ax * len, p.z + cz * h + az * len], [p.x - cx * h + ax * len, p.z - cz * h + az * len], [p.x - cx * h, p.z - cz * h]], true);
    ctx.fillStyle = alpha(K.color, 0.9); ctx.fill(); ctx.strokeStyle = '#000a'; ctx.stroke();
    ctx.strokeStyle = '#00000055'; ctx.lineWidth = 1;
    for (let d = 0.3; d < len; d += 0.3) { pathOf([[p.x + cx * h + ax * d, p.z + cz * h + az * d], [p.x - cx * h + ax * d, p.z - cz * h + az * d]]); ctx.stroke(); }
    arrow([p.x, p.z], [p.x + ax * len * 0.9, p.z + az * len * 0.9], '#000');
    return;
  }
  if (p.kind === 'model') {   // its footprint to scale (its own X across, Z to the front), a line to the front, its picture when zoomed in, its name
    const r = p.rot || 0, X = [Math.cos(r), -Math.sin(r)], Z = [Math.sin(r), Math.cos(r)], hx = size[0] / 2, hz = size[1] / 2;
    const at = (a, b) => [p.x + X[0] * a + Z[0] * b, p.z + X[1] * a + Z[1] * b];
    pathOf([at(-hx, -hz), at(hx, -hz), at(hx, hz), at(-hx, hz)], true);
    ctx.fillStyle = alpha(models[p.model] ? K.color : '#ff0000', 0.55); ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke();
    { const [fx, fy] = toS(...at(0, hz)); ctx.strokeStyle = '#ffffffaa'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(fx, fy); ctx.stroke(); }
    const im = thumbOf(p.model), px = Math.max(size[0], size[1]) * view.zoom;
    if (im && im.complete && px > 28) ctx.drawImage(im, x - px / 2, y - px / 2, px, px);
    if (view.zoom > 4) { ctx.fillStyle = '#fff'; ctx.font = '10px system-ui'; ctx.fillText(p.model || '(no model)', x - px / 2, y + px / 2 + 11); }
    return;
  }
  if (p.kind === 'door') {
    const [ax, az] = axisOf(p), cx = -az, cz = ax, l = size[0] / 2, w = size[1] / 2;
    pathOf([[p.x + ax * l + cx * w, p.z + az * l + cz * w], [p.x - ax * l + cx * w, p.z - az * l + cz * w], [p.x - ax * l - cx * w, p.z - az * l - cz * w], [p.x + ax * l - cx * w, p.z + az * l - cz * w]], true);
    ctx.fillStyle = p.open === false ? '#7a5030' : K.color; ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke();
    if (p.storey) { ctx.fillStyle = '#000'; ctx.font = 'bold 9px system-ui'; ctx.fillText(p.storey + 'F', x - 5, y + 3); }
    return;
  }
  if (p.kind === 'note') {
    ctx.fillStyle = '#fff'; ctx.font = p.label ? 'bold 13px system-ui' : 'italic 12px system-ui';
    ctx.fillText(p.text || '', x + 5, y + 4); ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); return;
  }
  if (Array.isArray(size)) {
    const [ax, az] = axisOf(p), cx = -az, cz = ax, l = size[0] / 2, w = size[1] / 2;
    pathOf([[p.x + ax * l + cx * w, p.z + az * l + cz * w], [p.x - ax * l + cx * w, p.z - az * l + cz * w], [p.x - ax * l - cx * w, p.z - az * l - cz * w], [p.x + ax * l - cx * w, p.z + az * l - cz * w]], true);
    ctx.fillStyle = alpha(K.color, 0.9); ctx.fill(); ctx.strokeStyle = '#000a'; ctx.stroke();
    const [fx, fy] = toS(p.x + ax * l, p.z + az * l); ctx.strokeStyle = '#ffffffaa'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(fx, fy); ctx.stroke();   // the model's front
  } else {
    const r = Math.max(4, size / 2 * view.zoom);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = alpha(K.color, p.kind === 'crater' ? 0.8 : 0.95); ctx.fill(); ctx.strokeStyle = '#000a'; ctx.stroke();
    if (SQUARE_CRATE.test(p.kind)) { ctx.save(); ctx.translate(x, y); ctx.rotate(-(p.rot || 0)); const h = Math.max(4, size / 2 * view.zoom); ctx.fillStyle = K.color; ctx.fillRect(-h, -h, h * 2, h * 2); ctx.strokeStyle = '#000a'; ctx.strokeRect(-h, -h, h * 2, h * 2); ctx.restore(); }
  }
  if (FACING.has(p.kind)) {
    const [ax, az] = axisOf(p), len = Math.max(14, 1.6 * view.zoom);
    ctx.strokeStyle = K.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ax * len, y + az * len); ctx.stroke();
    if (p.kind === 'enemy' && p.officer) { ctx.strokeStyle = '#ffd040'; ctx.beginPath(); ctx.arc(x, y, Math.max(6, 0.45 * view.zoom), 0, 7); ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui'; ctx.fillText(p.kind === 'spawn' ? 'P' : 'E', x - 3, y + 3.5);
  }
}

function drawSelection(s) {
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  if (s.type === 'point') { const [x, y] = toS(s.x, s.z); ctx.beginPath(); ctx.arc(x, y, 12, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    if (s.kind !== 'note') { const [hx, hy] = toS(...rotHandle(s)); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(hx, hy); ctx.stroke(); ctx.fillStyle = '#e0b050'; ctx.beginPath(); ctx.arc(hx, hy, 5, 0, 7); ctx.fill(); }
    return; }
  pathOf(s.pts, closedShape(s)); ctx.stroke(); ctx.setLineDash([]);
  const n = s.pts.length, segs = closedShape(s) ? n : n - 1;
  for (let k = 0; k < segs; k++) {   // midpoint handles: drag to add a point
    const a = s.pts[k], b = s.pts[(k + 1) % n], [x, y] = toS((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    ctx.fillStyle = '#ffffff66'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
  }
  s.pts.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); ctx.fillStyle = i === 0 ? '#e0b050' : '#fff'; ctx.strokeStyle = '#000'; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeRect(x - 4, y - 4, 8, 8); });
}

function drawInProgress() {
  const cur = snapPt(mouse.x, mouse.z, { prev: drawing.pts[drawing.pts.length - 1] });
  const pts = drawing.rect && drawing.pts.length === 2 ? rectFrom(...drawing.pts) : [...drawing.pts, cur];
  const tmp = makeShape(drawing.type, drawing.kind, pts);
  tmp.id = '_';
  if (drawing.type === 'area') drawArea(tmp); else if (drawing.type === 'building') drawBuilding(tmp); else drawLine(tmp);
  ctx.strokeStyle = '#fff'; ctx.setLineDash([3, 3]); pathOf(pts, drawing.type !== 'line'); ctx.stroke(); ctx.setLineDash([]);
  for (const p of drawing.pts) { const [x, y] = toS(p[0], p[1]); ctx.fillStyle = '#fff'; ctx.fillRect(x - 3, y - 3, 6, 6); }
}

// ------------------------------------------------------------------ hit testing
function hitHandle(s, x, z) {
  const tol = 7 / view.zoom;
  if (s.type === 'point') { const [hx, hz] = rotHandle(s); return s.kind !== 'note' && Math.hypot(hx - x, hz - z) < tol ? { rot: true } : null; }
  for (let i = s.pts.length - 1; i >= 0; i--) if (Math.hypot(s.pts[i][0] - x, s.pts[i][1] - z) < tol) return { vertex: i };
  const n = s.pts.length, segs = closedShape(s) ? n : n - 1;
  for (let k = 0; k < segs; k++) { const a = s.pts[k], b = s.pts[(k + 1) % n]; if (Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z) < tol) return { insert: k + 1 }; }
  return null;
}
function hitShape(x, z) {
  const sh = doc.shapes, tol = 6 / view.zoom;
  for (let i = sh.length - 1; i >= 0; i--) {
    const s = sh[i]; if (s.type !== 'point' || !shown(s)) continue;
    const sz = pointSize(s), [ax, az] = axisOf(s), c = s.kind === 'stairs' ? [s.x + ax * sz[0] / 2, s.z + az * sz[0] / 2] : [s.x, s.z];   // stairs: from the middle of the flight
    const r = s.kind === 'door' ? 0.6 : Array.isArray(sz) ? Math.max(...sz) / 2 : sz / 2;
    if (Math.hypot(c[0] - x, c[1] - z) < Math.max(r, tol)) return s;
  }
  for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s.type !== 'line' || s.pts.length < 2 || !shown(s)) continue; const w = s.width || LINES[s.kind]?.width || 0.3; if (nearestOnLine(x, z, shapeLine(s)).d < Math.max(w / 2, tol)) return s; }
  for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s.type === 'building' && s.pts.length >= 3 && pointInPoly(x, z, s.pts)) return s; }
  for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s.type === 'area' && s.pts.length >= 3 && pointInPoly(x, z, shapeLine(s))) return s; }
  return null;
}

// ------------------------------------------------------------------ mouse
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('mousedown', e => {
  readMouse(e);
  if (e.button === 1 || e.button === 2 || spaceDown) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, cx: view.cx, cz: view.cz }; return; }
  if (e.button !== 0 || !doc) return;
  const { x, z } = mouse;
  if (tool === 'building' && rectMode) {   // three clicks: one wall's two ends, then how deep
    if (!drawing) { drawing = { type: 'building', kind: kind.building, pts: [snapPt(x, z)], rect: true }; redraw(); return; }
    if (drawing.pts.length === 1) { const p = snapPt(x, z, { prev: drawing.pts[0] }); if (p[0] !== drawing.pts[0][0] || p[1] !== drawing.pts[0][1]) drawing.pts.push(p); redraw(); return; }
    const pts = rectFrom(...drawing.pts);
    if (Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]) >= 1) { drawing.pts = pts; finishDrawing(); }
    return;
  }
  if (tool === 'area' || tool === 'line' || tool === 'building') {
    const p = snapPt(x, z, { prev: drawing?.pts[drawing.pts.length - 1] });
    if (!drawing) drawing = { type: tool, kind: kind[tool], pts: [] };
    const last = drawing.pts[drawing.pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) drawing.pts.push(p);
    redraw(); return;
  }
  if (tool === 'point') {
    commit(); const s = makeShape('point', kind.point, [snapPt(x, z)]); doc.shapes.push(s); sel = s.id; panels(); redraw(); return;
  }
  // select tool
  const cur = selected(), h = cur && hitHandle(cur, x, z);
  if (h && h.vertex !== undefined && e.altKey) {
    if (cur.pts.length > MIN[cur.type]) { commit(); cur.pts.splice(h.vertex, 1); panels(); redraw(); }
    return;
  }
  if (h && h.vertex !== undefined) { drag = { mode: 'vertex', id: cur.id, i: h.vertex, fresh: true }; return; }
  if (h && h.insert !== undefined) { commit(); cur.pts.splice(h.insert, 0, snapPt(x, z)); drag = { mode: 'vertex', id: cur.id, i: h.insert, fresh: false }; panels(); redraw(); return; }
  if (h && h.rot) { drag = { mode: 'rot', id: cur.id, fresh: true }; return; }
  const s = hitShape(x, z);
  sel = s ? s.id : null;
  if (s) drag = { mode: 'move', id: s.id, start: [x, z], orig: JSON.parse(JSON.stringify(verts(s))), fresh: true };
  if (s && s.type === 'building') {   // its doors and stairs move with it
    const line = [...s.pts, s.pts[0]];
    drag.attached = doc.shapes.filter(p => (p.kind === 'door' && nearestOnLine(p.x, p.z, line).d < 0.3) || (p.kind === 'stairs' && pointInPoly(p.x, p.z, s.pts))).map(p => ({ p, x: p.x, z: p.z }));
  }
  panels(); redraw();
});
addEventListener('mousemove', e => {
  readMouse(e);
  if (drag) {
    if (drag.mode === 'pan') { view.cx = drag.cx - (e.clientX - drag.sx) / view.zoom; view.cz = drag.cz - (e.clientY - drag.sy) / view.zoom; redraw(); return; }
    const s = byId(drag.id); if (!s) return;
    if (drag.fresh) { commit(); drag.fresh = false; }
    if (drag.mode === 'vertex') s.pts[drag.i] = snapPt(mouse.x, mouse.z, { skip: s.id });
    else if (drag.mode === 'rot') {
      const dx = mouse.x - s.x, dz = mouse.z - s.z;
      let r = FACING.has(s.kind) ? Math.atan2(dx, dz) : Math.atan2(-dz, dx);
      if (!mouse.shift) r = Math.round(r / (Math.PI / 12)) * Math.PI / 12;
      s.rot = r2(r * 1000) / 1000;
    } else if (drag.mode === 'move') {
      let dx = mouse.x - drag.start[0], dz = mouse.z - drag.start[1];
      if ($('snap').checked && !mouse.shift) { dx = Math.round(dx / step()) * step(); dz = Math.round(dz / step()) * step(); }
      if (s.type === 'point') { s.x = r2(drag.orig[0][0] + dx); s.z = r2(drag.orig[0][1] + dz); if (s.kind === 'door') snapDoor(s); }
      else s.pts = drag.orig.map(p => [r2(p[0] + dx), r2(p[1] + dz)]);
      for (const a of drag.attached || []) { a.p.x = r2(a.x + dx); a.p.z = r2(a.z + dz); }
    }
    panels(true); redraw(); return;
  }
  if (drawing || tool !== 'select') redraw();
});
addEventListener('mouseup', () => { if (drag && !drag.fresh && drag.mode !== 'pan') panels(); drag = null; });
cv.addEventListener('dblclick', () => { if (drawing && !drawing.rect) finishDrawing(); });
cv.addEventListener('wheel', e => {
  e.preventDefault(); readMouse(e);
  const f = Math.exp(-e.deltaY * 0.0015), z0 = view.zoom; view.zoom = Math.max(0.3, Math.min(80, view.zoom * f));
  const [x, z] = [mouse.x, mouse.z]; view.cx = x - (x - view.cx) * z0 / view.zoom; view.cz = z - (z - view.cz) * z0 / view.zoom;
  redraw(); footer();
}, { passive: false });
function readMouse(e) {
  const r = cv.getBoundingClientRect(); mouse.sx = e.clientX - r.left; mouse.sy = e.clientY - r.top; mouse.shift = e.shiftKey; mouse.ctrl = e.ctrlKey;
  [mouse.x, mouse.z] = toW(mouse.sx, mouse.sy); footer();
}

function finishDrawing() {
  const d = drawing; drawing = null;
  if (!d) return;
  const pts = d.pts.filter((p, i) => !i || p[0] !== d.pts[i - 1][0] || p[1] !== d.pts[i - 1][1]);
  if (pts.length >= MIN[d.type]) { commit(); const s = makeShape(d.type, d.kind, pts); doc.shapes.push(s); sel = s.id; }
  panels(); redraw();
}

// ------------------------------------------------------------------ keys
addEventListener('keydown', e => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'range';
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 's') { e.preventDefault(); save(); return; }
  if (typing) return;
  mouse.shift = e.shiftKey; mouse.ctrl = e.ctrlKey;
  if (e.ctrlKey && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (e.ctrlKey && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey && k === 'd') { e.preventDefault(); duplicate(); return; }
  if (e.ctrlKey) return;
  if (k === ' ') { spaceDown = true; cv.style.cursor = 'grab'; e.preventDefault(); return; }
  if (k === 'escape') { if (drawing) drawing = null; else sel = null; panels(); redraw(); return; }
  if (k === 'enter') { if (!drawing?.rect) finishDrawing(); return; }
  if (k === 'backspace' && drawing) { drawing.pts.pop(); if (!drawing.pts.length) drawing = null; redraw(); return; }
  if ((k === 'delete' || k === 'backspace') && sel) { removeSelected(); return; }
  if (k === 'v') setTool('select'); else if (k === 'a') setTool('area'); else if (k === 'l') setTool('line'); else if (k === 'p') setTool('point'); else if (k === 'b') setTool('building');
  else if (k === 'f') fit();
  else if (k === 'r') { const s = selected(); if (s && s.type === 'point') { commit(); s.rot = r2(((s.rot || 0) + (e.shiftKey ? -1 : 1) * Math.PI / 12) * 1000) / 1000; panels(); redraw(); } }
  else if (k === '[' || k === ']') reorder(k === ']' ? 1 : -1);
});
addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; cv.style.cursor = ''; } mouse.shift = e.shiftKey; mouse.ctrl = e.ctrlKey; });

function removeSelected() { commit(); doc.shapes = doc.shapes.filter(s => s.id !== sel); sel = null; panels(); redraw(); }
function duplicate() {
  const s = selected(); if (!s) return;
  commit(); const c = JSON.parse(JSON.stringify(s)); c.id = newId();
  if (c.type === 'point') { c.x += 2; c.z += 2; } else c.pts = c.pts.map(p => [p[0] + 2, p[1] + 2]);
  doc.shapes.push(c); sel = c.id; panels(); redraw();
}
function reorder(d) {
  const i = doc.shapes.findIndex(s => s.id === sel), j = d === 'top' ? doc.shapes.length - 1 : d === 'bottom' ? 0 : i + d;
  if (i < 0 || j < 0 || j >= doc.shapes.length || i === j) return;
  commit(); const [s] = doc.shapes.splice(i, 1); doc.shapes.splice(j, 0, s); panels(); redraw();
}

// ------------------------------------------------------------------ panels
function setTool(t) {
  if (drawing && t !== tool) finishDrawing();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  kindsPanel(); redraw();
}
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));

function kindsPanel() {
  const box = $('kinds'); box.innerHTML = '';
  if (tool === 'select') {
    $('kindsTitle').textContent = 'Select';
    $('kindNote').innerHTML = 'Click a shape to select it. Drag it to move; drag a white square to move a point; drag a small dot between points to add one; Alt+click a square to remove it. Drag the gold dot to turn a prop or soldier.<br><br>Hold <kbd>Shift</kbd> to move off the grid; <kbd>Ctrl</kbd> while drawing keeps 15° angles.';
    return;
  }
  $('kindsTitle').textContent = { area: 'Area kinds', line: 'Line kinds', point: 'Point kinds', building: 'Building presets' }[tool];
  if (tool === 'building') {   // how to draw: a turned rectangle in three clicks, or any shape point by point
    const m = document.createElement('div'); m.className = 'btns'; m.style.margin = '0 0 8px';
    for (const [v, l] of [[true, 'Rectangle'], [false, 'Polygon']]) { const b = btn(l, () => { rectMode = v; drawing = null; kindsPanel(); redraw(); }); b.classList.toggle('on', rectMode === v); m.appendChild(b); }
    box.appendChild(m);
  }
  const inPicker = tool === 'point' && (kind.point === 'model' || POINTS[kind.point]?.prop);   // a built-in prop or an imported model is picked below
  for (const [k, K] of Object.entries(CAT[tool])) {
    if (K.prop) continue;   // built-in props: in the "Models & props" picker
    const d = document.createElement('div'); d.className = 'kind' + (kind[tool] === k || (k === 'model' && inPicker) ? ' on' : '');
    d.innerHTML = `<span class="sw" style="background:${K.color}"></span>${K.label}`;
    d.onclick = () => { kind[tool] = k; kindsPanel(); };
    box.appendChild(d);
  }
  const K = CAT[tool][kind[tool]];
  if (tool === 'building') {
    $('kindNote').textContent = (rectMode ? 'Click one corner, then the next corner along a wall, then click how deep. ' : 'Click the corners; double-click or Enter to finish. ')
      + 'Gable and hip roofs need four corners (other shapes get a flat roof). Then add Door and Stairs points (Point tool) and change storeys, roof and ruin on the right.';
    return;
  }
  if (inPicker) modelPicker(box);
  $('kindNote').textContent = (K.note ? K.note + '. ' : '') + (tool === 'point' ? 'Click to place.' : 'Click to add points; double-click or Enter to finish; Backspace removes the last; Esc cancels.');
}

function field(label, input) { const r = document.createElement('div'); r.className = 'row'; const s = document.createElement('span'); s.textContent = label; r.append(s, input); return r; }
function num(v, on, o = {}) { const i = document.createElement('input'); i.type = 'number'; i.step = o.step || 0.1; i.value = v ?? ''; if (o.min !== undefined) i.min = o.min; i.onchange = () => { if (i.value === '') return; commit(); on(+i.value); panels(); redraw(); }; return i; }
function check(v, on) { const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!v; i.onchange = () => { commit(); on(i.checked); panels(); redraw(); }; return i; }
function choice(v, opts, on) { const i = document.createElement('select'); for (const [k, l] of opts) { const o = document.createElement('option'); o.value = k; o.textContent = l; i.appendChild(o); } i.value = v; i.onchange = () => { commit(); on(i.value); panels(); redraw(); }; return i; }
function text(v, on) { const i = document.createElement('input'); i.type = 'text'; i.value = v || ''; i.onchange = () => { commit(); on(i.value); panels(); redraw(); }; return i; }
function btn(label, on, title) { const b = document.createElement('button'); b.textContent = label; b.title = title || ''; b.onclick = on; return b; }

// in-page dialog: the app's browser pane has no prompt() / confirm() / alert().
// fields: [{ key, label, value, placeholder }] → Promise of { key: text } on OK, null on Cancel / Esc.
// opts: { text, pre (monospace log), ok (OK button label), cancel (false: no Cancel button), onInput(inputs, changed input) }
function dialog(title, fields = [], opts = {}) {
  return new Promise(done => {
    const wrap = document.createElement('div'); wrap.id = 'modal';
    const f = document.createElement('form'), h = document.createElement('h3'); h.textContent = title; f.appendChild(h);
    if (opts.text) { const p = document.createElement('p'); p.className = 'note'; p.style.margin = '0'; p.textContent = opts.text; f.appendChild(p); }
    if (opts.pre) { const p = document.createElement('pre'); p.textContent = opts.pre; f.appendChild(p); }
    const ins = {};
    for (const d of fields) {
      const l = document.createElement('label'), i = document.createElement('input'); i.type = 'text';
      i.value = d.value || ''; i.placeholder = d.placeholder || ''; i.spellcheck = false;
      l.append(d.label, i); f.appendChild(l); ins[d.key] = i;
    }
    if (opts.onInput) f.oninput = e => opts.onInput(ins, e.target);
    const bs = document.createElement('div'); bs.className = 'btns';
    const close = v => { wrap.remove(); removeEventListener('keydown', esc, true); done(v); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(null); } };
    if (opts.cancel !== false) { const c = btn('Cancel', () => close(null)); c.type = 'button'; bs.appendChild(c); }
    const ok = document.createElement('button'); ok.type = 'submit'; ok.textContent = opts.ok || 'OK'; bs.appendChild(ok); f.appendChild(bs);
    f.onsubmit = e => { e.preventDefault(); close(Object.fromEntries(Object.entries(ins).map(([k, i]) => [k, i.value.trim()]))); };
    wrap.onmousedown = e => { if (e.target === wrap) close(null); };
    addEventListener('keydown', esc, true);
    wrap.appendChild(f); document.body.appendChild(wrap);
    (Object.values(ins)[0] || ok).focus();
  });
}
const notice = (title, text, pre) => dialog(title, [], { text, pre, cancel: false });
const ask = async (title, text, ok = 'OK') => !!(await dialog(title, [], { text, ok }));
const deg = r => Math.round((r || 0) * 180 / Math.PI * 10) / 10;

function panels(light) {
  const P = $('props');
  if (light && document.activeElement && P.contains(document.activeElement)) return;
  P.innerHTML = '';
  const s = selected();
  const h = t => { const e = document.createElement('h3'); e.textContent = t; P.appendChild(e); };
  if (!s) {
    h('Level');
    if (!doc) return;
    const kinds = Object.entries(AREAS).filter(([k]) => !['forest', 'water', 'field'].includes(k)).map(([k, K]) => [k, K.label]);
    P.appendChild(field('Ground', choice(doc.ground, [...kinds, ...groundMats().filter(([k]) => !kinds.some(([a]) => AREAS[a].mat === k))], v => { doc.ground = v; })));
    const skies = Object.entries(models).filter(([, m]) => m.cat === 'sky').map(([n]) => [n, n]);   // imported models of category sky
    P.appendChild(field('Sky', choice(doc.sky || '', [['', 'Night sky (default)'], ...skies, ...(doc.sky && !models[doc.sky] ? [[doc.sky, doc.sky + ' (missing)']] : [])], v => { if (v) doc.sky = v; else delete doc.sky; })));
    for (const k of ['x0', 'x1', 'z0', 'z1']) P.appendChild(field('Bounds ' + k, num(doc.bounds[k], v => { doc.bounds[k] = v; }, { step: 1 })));
    const n = document.createElement('p'); n.className = 'note';
    n.textContent = 'Bounds: how far the player may go (dashed gold box). Close the edges with forest areas, walls or water. Needs one Player start point.';
    P.appendChild(n);
  } else {
    const K = CAT[s.type][s.kind] || {};
    h(`${s.type} · ${s.id}`);
    P.appendChild(field('Kind', choice(s.kind, Object.entries(CAT[s.type]).map(([k, KK]) => [k, KK.label]), v => { s.kind = v; if (s.type === 'line' && LINES[v].width) s.width = LINES[v].width; })));
    if (s.type === 'building') {
      const o = bset(s), set = k => v => { s[k] = v; };
      P.appendChild(field('Storeys', num(o.storeys, v => { s.storeys = Math.max(1, Math.round(v)); }, { step: 1, min: 1 })));
      P.appendChild(field('Basements', num(o.basements, v => { s.basements = Math.max(0, Math.round(v)); }, { step: 1, min: 0 })));
      P.appendChild(field('Storey m', num(o.storeyH, set('storeyH'), { step: 0.1, min: 2.2 })));
      P.appendChild(field('Walls', choice(o.wall, withLib(WALL_MATS, 'wall'), set('wall'))));
      P.appendChild(field('Wall thick m', num(o.thick, set('thick'), { step: 0.05, min: 0.15 })));
      P.appendChild(field('Roof', choice(o.roof, ROOFS.map(r => [r, r]), set('roof'))));
      P.appendChild(field('Roof cover', choice(o.roofMat, withLib(ROOF_MATS, 'roof'), set('roofMat'))));
      P.appendChild(field('Floor', choice(o.floor, withLib(FLOORS, 'floor'), set('floor'))));
      P.appendChild(field('Ruin 0–1', num(o.ruin, v => { s.ruin = Math.max(0, Math.min(1, v)); }, { step: 0.05, min: 0 })));
      P.appendChild(field('Window gap m', num(o.windows, set('windows'), { step: 0.1, min: 0 })));
      P.appendChild(field('Gun slits', check(o.slits, v => { s.slits = v; })));
      P.appendChild(field('Lit windows', num(o.lit, v => { s.lit = Math.max(0, Math.min(1, v)); }, { step: 0.05, min: 0 })));
      const info = document.createElement('p'); info.className = 'note';
      info.textContent = `${s.pts.length} corners · ${Math.round(Math.abs(areaOf([...s.pts, s.pts[0]])))} m² · ${(o.storeys * o.storeyH).toFixed(1)} m to the eaves. Window gap 0 = no windows. Ruin 0.35+ loses the roof.`
        + (s.pts.length !== 4 && (o.roof === 'gable' || o.roof === 'hip') ? ' This shape has more than four corners: it gets a flat roof.' : '');
      P.appendChild(info);
      const r = document.createElement('div'); r.className = 'btns';
      r.appendChild(btn('Reset to preset', () => { commit(); for (const k of Object.keys(BUILDINGS[s.kind] || {})) if (!['label', 'color'].includes(k)) delete s[k]; panels(); redraw(); }));
      P.appendChild(r);
    } else if (s.kind === 'inner') {
      P.appendChild(field('Storey', num(s.storey || 0, v => { if (Math.round(v)) s.storey = Math.round(v); else delete s.storey; }, { step: 1, min: -3 })));
      P.appendChild(field('Every storey', check(s.every, v => { if (v) s.every = true; else delete s.every; })));
      P.appendChild(field('Thick m', num(s.width ?? K.width, v => { s.width = v; }, { step: 0.05, min: 0.08 })));
      const info = document.createElement('p'); info.className = 'note';
      info.textContent = `${s.pts.length} points · ${lineLength(s.pts).toFixed(1)} m. Reaches from its storey's floor to the ceiling. Put Door points on it for doorways (a door belongs to the storey set on it).`;
      P.appendChild(info);
    } else if (s.type !== 'point') {
      P.appendChild(field('Smooth', check(s.smooth, v => { s.smooth = v; })));
      if ((s.type === 'area' && s.kind !== 'water') || K.ground) {   // its own texture instead of its kind's (texture library ground slots too)
        P.appendChild(field('Texture', choice(s.mat || '', [['', `${K.mat} (kind's own)`], ...groundMats().filter(([k]) => k !== K.mat)], v => { if (v) s.mat = v; else delete s.mat; })));
      }
      if (s.type === 'line') {
        P.appendChild(field('Closed loop', check(s.closed, v => { s.closed = v; })));
        if (K.width && s.kind !== 'patrol' && s.kind !== 'fence') P.appendChild(field('Width m', num(s.width ?? K.width, v => { s.width = v; }, { min: 0.1 })));
        if (K.height) P.appendChild(field('Height m', num(s.height ?? K.height, v => { s.height = v; }, { min: 0.2 })));
        if (s.kind === 'treeline') P.appendChild(field('Flip side', check(s.flip, v => { s.flip = v; })));
      }
      const line = shapeLine(s);
      const info = document.createElement('p'); info.className = 'note';
      info.textContent = s.type === 'area' ? `${s.pts.length} points · ${Math.round(Math.abs(areaOf(line)))} m²` : `${s.pts.length} points · ${lineLength(line).toFixed(1)} m long`;
      P.appendChild(info);
    } else {
      P.appendChild(field('x', num(s.x, v => { s.x = v; })));
      P.appendChild(field('z', num(s.z, v => { s.z = v; })));
      if (s.kind !== 'note') P.appendChild(field('Turn °', num(deg(s.rot), v => { s.rot = Math.round(v * Math.PI / 180 * 1000) / 1000; }, { step: 15 })));
      if (s.kind === 'model') {
        P.appendChild(field('Model', choice(s.model || '', Object.keys(models).map(n => [n, n]).concat(models[s.model] ? [] : [[s.model || '', (s.model || '—') + ' (missing)']]), v => { s.model = v; })));
        P.appendChild(field('Scale', num(s.scale || 1, v => { if (v > 0 && v !== 1) s.scale = v; else delete s.scale; }, { step: 0.05, min: 0.05 })));
        P.appendChild(field('Height y', num(s.y || 0, v => { s.y = v || undefined; }, { step: 0.1 })));
        const m = models[s.model], info = document.createElement('p'); info.className = 'note';
        info.textContent = m ? `${m.size.map(v => (v * (s.scale || 1)).toFixed(2)).join(' × ')} m · ${m.tris} triangles · from ${m.source}` : 'This model is not imported (yet).';
        P.appendChild(info);
      }
      if (SQUARE_CRATE.test(s.kind) || ['crateLong', 'crateAmmo'].includes(s.kind)) P.appendChild(field('Height y', num(s.y || 0, v => { s.y = v || undefined; }, { step: 0.1, min: 0 })));
      if (SQUARE_CRATE.test(s.kind) || s.kind === 'crater') P.appendChild(field('Size m', num(s.size ?? pointSize(s), v => { s.size = v; }, { min: 0.3 })));
      if (s.kind === 'enemy') {
        P.appendChild(field('Soldier', choice(s.soldier || 'infantry', SOLDIER_TYPES.map(t => [t, t]), v => { s.soldier = v; })));
        P.appendChild(field('Weapon', choice(s.weapon || '', WEAPONS.map(w => [w, w || '(his own)']), v => { if (v) s.weapon = v; else delete s.weapon; })));
        P.appendChild(field('Grenades', num(s.grenades || 0, v => { if (v) s.grenades = v; else delete s.grenades; }, { step: 1, min: 0 })));
        P.appendChild(field('Officer', check(s.officer, v => { if (v) s.officer = true; else delete s.officer; })));
        // AI rating 1-10 (ENEMY_SKILL in core/config.js); 0 = his type's
        P.appendChild(field(`AI rating (0 = type's ${TYPE_DEFS[s.soldier || 'infantry']?.skill ?? 3})`, num(s.skill || 0, v => { v = Math.max(0, Math.min(10, Math.round(v))); if (v) s.skill = v; else delete s.skill; }, { step: 1, min: 0 })));
      }
      if (s.kind === 'note') {
        P.appendChild(field('Text', text(s.text, v => { s.text = v; })));
        P.appendChild(field('Map label', check(s.label, v => { s.label = v; })));
      }
      if (s.kind === 'door' || s.kind === 'stairs') {
        P.appendChild(field('Width m', num(s.width ?? (s.kind === 'door' ? DOOR.width : STAIR.width), v => { s.width = v; if (s.kind === 'door') snapDoor(s); }, { step: 0.1, min: 0.6 })));
        P.appendChild(field('Storey', num(s.storey || 0, v => { if (Math.round(v)) s.storey = Math.round(v); else delete s.storey; }, { step: 1, min: -3 })));
      }
      if (s.kind === 'door') {
        P.appendChild(field('Height m', num(s.height ?? DOOR.height, v => { s.height = v; }, { step: 0.1, min: 1.6 })));
        P.appendChild(field('Open', check(s.open !== false, v => { if (v) delete s.open; else s.open = false; })));
      }
    }
    if (K.note) { const n = document.createElement('p'); n.className = 'note'; n.textContent = K.note; P.appendChild(n); }
    const b = document.createElement('div'); b.className = 'btns';
    b.append(btn('To bottom', () => reorder('bottom')), btn('Back [', () => reorder(-1)), btn('Fwd ]', () => reorder(1)), btn('To top', () => reorder('top')), btn('Duplicate', duplicate), btn('Delete', removeSelected));
    P.appendChild(b);
  }
  listPanel();
}
function areaOf(l) { let a = 0; for (let k = 0; k < l.length - 1; k++) a += l[k][0] * l[k + 1][1] - l[k + 1][0] * l[k][1]; return a / 2; }

function listPanel() {
  const L = $('list'); L.innerHTML = '';
  if (!doc) return;
  for (const s of doc.shapes) {
    const K = CAT[s.type][s.kind] || { color: '#f0f', label: s.kind };
    const d = document.createElement('div'); d.className = s.id === sel ? 'on' : '';
    d.innerHTML = `<span class="sw" style="background:${K.color}"></span>${K.label}${s.kind === 'note' ? ': ' + (s.text || '') : ''} <span style="color:var(--dim)">${s.id}</span>`;
    d.onclick = () => { sel = s.id; const v = verts(s); view.cx = v.reduce((t, p) => t + p[0], 0) / v.length; view.cz = v.reduce((t, p) => t + p[1], 0) / v.length; panels(); redraw(); };
    L.appendChild(d);
  }
  L.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

function footer() {
  $('cur').textContent = `x ${mouse.x.toFixed(1)}  z ${mouse.z.toFixed(1)}`;
  $('zoom').textContent = `${view.zoom.toFixed(1)} px/m`;
  let m = '';
  if (drawing) { const pts = [...drawing.pts, snapPt(mouse.x, mouse.z, { prev: drawing.pts[drawing.pts.length - 1] })], a = pts[pts.length - 2], b = pts[pts.length - 1]; m = `Segment ${Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(1)} m · total ${lineLength(pts).toFixed(1)} m`; }
  $('measure').textContent = m;
}

// ------------------------------------------------------------------ files
const status = (t, c = '') => { const s = $('status'); s.textContent = t; s.className = c; };
let levelInfo = {};
async function listLevels() {
  const list = await (await fetch('/api/levels')).json(), S = $('level');
  levelInfo = Object.fromEntries(list.map(l => [l.id, l]));
  S.innerHTML = '';
  for (const l of list) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.id + (l.layout ? '' : ' (no layout)'); S.appendChild(o); }
  return list;
}
async function load(id) {
  const r = await fetch('/api/layout/' + id);
  doc = r.ok ? await r.json() : emptyDoc(id);
  doc.shapes = doc.shapes || []; doc.bounds = doc.bounds || emptyDoc(id).bounds; doc.ground = doc.ground || 'grass';
  const hand = !!levelInfo[id]?.hand;   // built in code (the courtyard): show it under the layout, which is added to it
  levelId = id; sel = null; drawing = null; hist = []; fut = []; setDirty(!r.ok && !hand);
  $('level').value = id; $('play').href = `/index.html?test&edit&live&level=${id}`;
  history.replaceState(null, '', '?level=' + id);
  status(r.ok ? `Loaded src/levels/${id}/layout.json` : hand ? `${id} is built in code: what you draw is added to it` : `New layout for ${id} (not saved yet)`);
  bg = null; $('bgOn').disabled = true;
  if (levelInfo[id]?.sketch) try { const m = await import(`/src/levels/${id}/sketch.js`); bg = sketchImage(m.grid && m.grid[0]); $('bgOn').disabled = !bg; } catch { /* no old sketch */ }
  $('mapOn').disabled = !hand; $('mapOn').checked = hand;
  fit(); panels(); kindsPanel();
  if (hand) showMap(id, !r.ok);
}
async function showMap(id, newDoc) {
  if (!(map && map.id === id)) status(`Drawing the built ${id} level…`);
  try {
    const m = await builtMap(id);
    if (levelId !== id) return;
    map = m;
    if (newDoc && !doc.shapes.length) { doc.bounds = { ...m.bounds }; fit(); panels(); }   // a new layout covers the built level
    else redraw();
    status(newDoc ? `${id} is built in code: what you draw is added to it` : `Loaded src/levels/${id}/layout.json over the built level`);
  } catch (e) { if (levelId === id) status('Could not draw the built level: ' + e.message, 'bad'); }
}
async function save() {
  if (!doc) return;
  status('Saving…');
  const r = await fetch('/api/layout/' + levelId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) });
  if (!r.ok) { status('Save failed: ' + (await r.text()), 'bad'); return; }
  const { saved, build } = await r.json();
  setDirty(false); status(`Saved ${saved} · rebuilding the game…`);
  delete maps[levelId];   // the built level changed: draw it again next time it is opened
  for (let i = 0; i < 240; i++) {
    await new Promise(res => setTimeout(res, 500));
    const b = await (await fetch('/api/build')).json();
    if (b.n > build && !b.busy) { status(b.ok ? `Saved · game rebuilt (${(b.ms / 1000).toFixed(1)} s)` : 'Saved, but the game build failed (see the server log)', b.ok ? 'good' : 'bad'); return; }
  }
}
$('save').onclick = save; $('undo').onclick = undo; $('redo').onclick = redo; $('fit').onclick = fit;
$('level').onchange = async () => {
  const id = $('level').value; $('level').value = levelId;
  if (dirty && !(await ask('Switch level?', 'Unsaved changes will be lost.', 'Switch'))) return;
  $('level').value = id; load(id);
};
$('newLevel').onclick = async () => {
  const r = await dialog('New level', [{ key: 'id', label: 'Level id (lower case letters, digits, - or _)' }], { ok: 'Create' });
  const id = r?.id; if (!id) return;
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(id)) { await notice('Bad level id', 'Use lower case letters, digits, - or _, starting with a letter.'); return; }
  const o = document.createElement('option'); o.value = id; o.textContent = id; $('level').appendChild(o);
  load(id);
};
for (const id of ['bgOn', 'mapOn', 'bgAlpha', 'snap']) $(id).oninput = redraw;
$('storey').onchange = () => { const s = selected(); if (s && !shown(s)) sel = null; panels(); redraw(); $('storey').blur(); };
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('resize', redraw);

function fit() {
  if (!doc) return;
  const B = doc.bounds; view.cx = (B.x0 + B.x1) / 2; view.cz = (B.z0 + B.z1) / 2;
  view.zoom = Math.max(0.3, Math.min(W() / (B.x1 - B.x0 + 20), H() / (B.z1 - B.z0 + 20)));
  redraw(); footer();
}

// the old square sketch (sketch.js grid rows) as a picture, 1 px per metre
const SKETCH_COL = { c: '#8d8d86', d: '#8a6a40', g: '#4f7a3a', h: '#1f3d1c', a: '#2f5f8a', f: '#c9a36a', w: '#c8c3b5', W: '#c8c3b5', m: '#b8a24a', s: '#3a2a20',
  t: '#a39a86', k: '#8a6a45', b: '#9a9080', x: '#9a8070', v: '#c2b080', p: '#ff5050', e: '#ff3030', o: '#e0e0e0', n: '#80b0d0', z: '#80b0d0', u: '#d0d0d0', y: '#d0d0d0', q: '#7a5a3a', j: '#556b2f' };
function sketchImage(g) {
  if (!g || !g.rows || !g.rows.length) return null;
  const w = g.rows[0].length, h = g.rows.length, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  g.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') { x.fillStyle = SKETCH_COL[r[i]] || '#888'; x.fillRect(i, j, 1, 1); } });
  return { img: c, x0: g.x0, z0: g.z0 };
}

// ------------------------------------------------------------------ start
(async () => {
  setTool('select');
  try {
    try { libSlots = (await (await fetch('/api/texlib')).json()).slots || {}; } catch { /* no texture library yet */ }
    await loadModels();
    const list = await listLevels(), want = new URLSearchParams(location.search).get('level');
    await load(list.find(l => l.id === want)?.id || list.find(l => l.layout)?.id || list[0]?.id || 'testbed');
  } catch (err) { status('Cannot reach the dev server API: ' + err.message, 'bad'); }
})();

// ------------------------------------------------------------------ imported models: the picker and the import form
// the categories the picker groups models into (meta.cat, the import's cat= option), in this order; anything else goes under Other
const MODEL_CATS = [['vehicles', 'Vehicles'], ['army', 'Army: guns, boxes, defences'], ['structures', 'Prefab buildings'],
  ['furniture_house', 'Furniture: house'], ['furniture_mansion', 'Furniture: mansion'], ['furniture_barracks', 'Furniture: barracks'],
  ['furniture_ruins', 'Furniture: ruins'], ['street', 'Street'], ['ramelle', 'Ramelle set (bridge scene pieces)'], ['misc', 'Other']];
const catOpen = new Set(JSON.parse(localStorage.getItem('editor.modelCats') || '["vehicles", "army"]'));
let modelFilter = '';
function modelPicker(box) {
  const h = document.createElement('h3'); h.textContent = 'Imported models'; box.appendChild(h);
  const f = document.createElement('input'); f.placeholder = 'Filter by name…'; f.value = modelFilter; f.style.cssText = 'width:100%;margin-bottom:4px';
  f.oninput = () => { modelFilter = f.value.toLowerCase(); fill(); };
  box.appendChild(f);
  const list = document.createElement('div'); box.appendChild(list);
  const builtIn = Object.entries(POINTS).filter(([, K]) => K.prop);
  const known = new Set(MODEL_CATS.map(c => c[0]));   // any other category shows under its own name, before Other
  const cats = [...MODEL_CATS.slice(0, -1), ...[...new Set(Object.values(models).map(m => m.cat || 'misc'))].filter(c => !known.has(c)).sort().map(c => [c, c.replace(/_/g, ' ')]), MODEL_CATS.at(-1)];
  const fill = () => {
    list.innerHTML = '';
    const hit = s => !modelFilter || s.toLowerCase().includes(modelFilter);
    for (const [cat, label] of cats) {
      // the built-in props of this category first (world/props.js, vehicles.js: point kinds of their own, POINTS[k].cat), then imported models
      const props = builtIn.filter(([k, K]) => (known.has(K.cat) ? K.cat : 'misc') === cat && (hit(K.label) || hit(k)));
      const items = Object.entries(models).filter(([n, m]) => (m.cat || 'misc') === cat && m.cat !== 'sky' && hit(n));
      if (!items.length && !props.length) continue;
      const d = document.createElement('details'); d.open = !!modelFilter || catOpen.has(cat);
      d.ontoggle = () => { if (modelFilter) return; d.open ? catOpen.add(cat) : catOpen.delete(cat); localStorage.setItem('editor.modelCats', JSON.stringify([...catOpen])); };
      const s = document.createElement('summary'); s.textContent = `${label} (${items.length + props.length})`; s.style.cssText = 'cursor:pointer;font-size:12px;margin:4px 0'; d.appendChild(s);
      const g = document.createElement('div'); g.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:4px';
      for (const [k, K] of props) {
        const c = document.createElement('div'); c.className = 'kind' + (kind.point === k ? ' on' : ''); c.style.cssText = 'flex-direction:column;gap:2px;padding:4px';
        c.title = `${K.label}: built-in${K.note ? ' (' + K.note + ')' : ''}`;
        c.innerHTML = `<div style="width:64px;height:64px;display:flex;align-items:center;justify-content:center"><span style="width:34px;height:34px;border-radius:4px;border:1px solid #000;background:${K.color}"></span></div><span style="font-size:11px">${K.label}</span><span style="font-size:10px;opacity:.6">built-in</span>`;
        c.onclick = () => { kind.point = k; kindsPanel(); };
        g.appendChild(c);
      }
      for (const [n, m] of items) {
        const c = document.createElement('div'); c.className = 'kind' + (kind.point === 'model' && curModel === n ? ' on' : ''); c.style.cssText = 'flex-direction:column;gap:2px;padding:4px';
        c.title = `${n}: ${m.size.join(' × ')} m, ${m.tris} triangles (${m.source})`;
        c.innerHTML = (m.thumb ? `<img loading="lazy" src="/props/${n}_thumb.png" style="width:64px;height:64px;object-fit:contain">` : '<div style="width:64px;height:64px"></div>') + `<span style="font-size:11px">${n}</span><span style="font-size:10px;opacity:.6">${Math.max(m.size[0], m.size[2]).toFixed(1)} m</span>`;
        c.onclick = () => { curModel = n; kind.point = 'model'; kindsPanel(); };
        g.appendChild(c);
      }
      d.appendChild(g); list.appendChild(d);
    }
  };
  fill();
  if (!Object.keys(models).length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'None yet.'; box.appendChild(p); }
  const b = btn('Import model…', importModel, 'Bake a model from courtyard-assets into the game'); b.style.marginTop = '6px'; box.appendChild(b);
}
const modelName = src => src.split(/[\\/]/).pop().replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
async function importModel() {
  let named = false;   // the name follows the file until it is typed in
  const r = await dialog('Import model', [
    { key: 'src', label: 'Model file or .zip, inside courtyard-assets', placeholder: 'models/Vehicles/some-model.zip' },
    { key: 'name', label: 'Name in the game (lower case, digits, _)' },
    { key: 'cat', label: 'Category: ' + MODEL_CATS.map(c => c[0]).join(', '), value: 'misc' },
    { key: 'opts', label: 'Size and options: length=6.4 height=2 scale=1 turn=90 ratio=0.5 tris=8000 tex=1024 collide=circles|walls|none keep=part,part* drop=part inner=path/in/zip', value: 'height=1' },
  ], { ok: 'Import', onInput: (i, t) => { if (t === i.name) named = true; else if (t === i.src && !named) i.name.value = modelName(i.src.value); } });
  if (!r || !r.src) return;
  const name = r.name || modelName(r.src); if (!name) return;
  status('Importing ' + name + ' (Blender, up to a minute)…');
  let j;
  try {
    const res = await fetch('/api/props/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src: r.src, name, opts: [...r.opts.split(/\s+/).filter(Boolean), ...(r.cat?.trim() ? ['cat=' + r.cat.trim()] : [])] }) });
    j = await res.json();
  } catch (err) { j = { ok: false, log: err.message }; }
  if (!j.ok) { status('Import failed: ' + name, 'bad'); await notice('Import failed: ' + name, '', j.log || j.error || '(no log)'); return; }
  await loadModels(); curModel = name; kindsPanel(); redraw();
  status(`Imported ${name}: ${j.meta.size.join(' × ')} m, ${j.meta.tris} triangles · rebuilding the game…`, 'good');
}
