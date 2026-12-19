// ?test only: top-down map of the current level with a metre grid, for planning new areas.
// __g.topdown({ ppm, pad, cut, labels, bare }) → { aerial, plan, bounds } (PNG data URLs); bare: { aerial (render only, no
// margins, grid or markers), bounds, ppm }.
//   aerial: the level rendered straight down (roofs included), bright flat lighting, no fog, with grid and markers.
//   plan:   white floor plan: collision blocks and pillars in grey on a grid, with markers (easy to draw on).
//   ppm: pixels per metre (default 16). pad: metres of margin round the collision bounds. cut: if set, the aerial
//   render drops everything above this height (y, metres), so floors under roofs show.
//   labels: [{ x, z, text }] names to print on both maps (default: the level's `mapLabels`).
// Screen up is north (-z), right is east (+x).
import * as THREE from 'three';
import { renderer, scene, worldL, resize } from '../render/renderer.js';
import { boxes, circles } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { sky } from '../world/level.js';
import { uncullAll } from '../world/cull.js';

function bounds(pad) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1); }
  for (const c of circles) { x0 = Math.min(x0, c.cx - c.r); x1 = Math.max(x1, c.cx + c.r); z0 = Math.min(z0, c.cz - c.r); z1 = Math.max(z1, c.cz + c.r); }
  return { x0: Math.floor(x0 - pad), x1: Math.ceil(x1 + pad), z0: Math.floor(z0 - pad), z1: Math.ceil(z1 + pad) };
}

// render the scene straight down into a 2D canvas, with lights, fog and snapping overridden, then restore them
function renderAerial(B, ppm, cut) {
  const w = B.x1 - B.x0, h = B.z1 - B.z0, W = Math.round(w * ppm), H = Math.round(h * ppm);
  const top = 150;
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, cut == null ? 1 : top - cut, top + 50);
  cam.position.set((B.x0 + B.x1) / 2, top, (B.z0 + B.z1) / 2);
  cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z); cam.updateProjectionMatrix();

  const saved = [];
  const keep = (obj, key, val) => { saved.push([obj, key, obj[key]]); obj[key] = val; };
  const keepV = (v, ...a) => { const c = v.clone(); saved.push([v, null, c]); v.set(...a); };
  keepV(worldL.uAmbient.value, 1.05, 1.05, 1.0);
  keepV(worldL.uSunCol.value, 0.5, 0.5, 0.47);
  keepV(worldL.uSunDir.value, 0.35, 0.85, 0.4);
  for (const c of worldL.uLCol.value) keepV(c, 0, 0, 0);
  keepV(worldL.uSnap.value, 1e5, 1e5);
  keep(sky, 'visible', false);
  scene.traverse(o => {
    const m = o.material;
    if (!m || Array.isArray(m)) return;
    if (m.blending === THREE.AdditiveBlending && o.visible) keep(o, 'visible', false);   // beams, flashes, glows
    if (m.uniforms && m.uniforms.uFog) keepV(m.uniforms.uFog.value, 1e6, 2e6);
  });

  const size = renderer.getSize(new THREE.Vector2()), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  renderer.setSize(W, H, false);
  renderer.setRenderTarget(null);
  renderer.setClearColor(0x2a2e33, 1); renderer.clear();
  uncullAll();   // the whole level, not just what is near the player (world/cull.js; the next frame culls again)
  renderer.render(scene, cam);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  out.getContext('2d').drawImage(renderer.domElement, 0, 0, W, H);

  for (let i = saved.length - 1; i >= 0; i--) { const [o, k, v] = saved[i]; if (k === null) o.copy(v); else o[k] = v; }
  renderer.setClearColor(cc, ca); renderer.setSize(size.x, size.y, false); resize();
  return out;
}

// grid, footprints and markers on a canvas that already holds the map area at (M, M)
function overlay(g, B, ppm, M, o) {
  const X = x => M + (x - B.x0) * ppm, Z = z => M + (z - B.z0) * ppm;
  const W = (B.x1 - B.x0) * ppm, H = (B.z1 - B.z0) * ppm;
  const ink = o.dark ? '255,255,255' : '0,0,0';
  // grid: 1 m faint, 5 m medium, 10 m bold with labels
  for (let x = B.x0; x <= B.x1; x++) {
    const a = x % 10 === 0 ? 0.55 : x % 5 === 0 ? 0.3 : 0.1;
    g.strokeStyle = `rgba(${ink},${a})`; g.lineWidth = x % 10 === 0 ? 1.5 : 1;
    g.beginPath(); g.moveTo(X(x) + 0.5, M); g.lineTo(X(x) + 0.5, M + H); g.stroke();
  }
  for (let z = B.z0; z <= B.z1; z++) {
    const a = z % 10 === 0 ? 0.55 : z % 5 === 0 ? 0.3 : 0.1;
    g.strokeStyle = `rgba(${ink},${a})`; g.lineWidth = z % 10 === 0 ? 1.5 : 1;
    g.beginPath(); g.moveTo(M, Z(z) + 0.5); g.lineTo(M + W, Z(z) + 0.5); g.stroke();
  }
  // axis labels in the margin (on a page-coloured margin)
  g.fillStyle = '#222'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let x = Math.ceil(B.x0 / 10) * 10; x <= B.x1; x += 10) { g.fillText(String(x), X(x), M / 2); g.fillText(String(x), X(x), M + H + M / 2); }
  for (let z = Math.ceil(B.z0 / 10) * 10; z <= B.z1; z += 10) { g.fillText(String(z), M / 2, Z(z)); g.fillText(String(z), M + W + M / 2, Z(z)); }

  const tag = (x, y, text, col, size = 13) => {
    g.font = `bold ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(text).width + 8;
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(x - tw / 2, y - size * 0.75, tw, size * 1.5);
    g.fillStyle = col; g.fillText(text, x, y);
  };
  // nav zone borders (data has open sides: draw each finite side as a dashed line across the map)
  g.setLineDash([8, 6]); g.strokeStyle = 'rgba(30,110,220,0.9)'; g.lineWidth = 2;
  const nav = LEVEL.nav && LEVEL.nav.zones || [];
  for (const zn of nav) {
    for (const k of ['x0', 'x1']) if (zn[k] != null) { g.beginPath(); g.moveTo(X(zn[k]), M); g.lineTo(X(zn[k]), M + H); g.stroke(); }
    for (const k of ['z0', 'z1']) if (zn[k] != null) { g.beginPath(); g.moveTo(M, Z(zn[k])); g.lineTo(M + W, Z(zn[k])); g.stroke(); }
  }
  g.setLineDash([]);
  for (const zn of nav) {
    const x = zn.x0 != null && zn.x1 != null ? (zn.x0 + zn.x1) / 2 : zn.x0 != null ? zn.x0 + 6 : zn.x1 != null ? zn.x1 - 6 : null;
    if (x != null) tag(X(x), M + 14, 'nav: ' + zn.name, 'rgb(30,90,200)', 12);
  }
  // indoor areas
  g.strokeStyle = 'rgba(200,120,0,0.9)'; g.lineWidth = 2;
  for (const a of LEVEL.indoors || []) g.strokeRect(X(a.x0), Z(a.z0), (a.x1 - a.x0) * ppm, (a.z1 - a.z0) * ppm);
  // labels
  for (const l of o.labels || LEVEL.mapLabels || []) tag(X(l.x), Z(l.z), l.text, '#111', 15);
  // radio
  if (LEVEL.RADIO) tag(X(LEVEL.RADIO.x), Z(LEVEL.RADIO.z) - 16, 'radio', '#555', 11);
  // enemies: red dot, facing tick (soldiers face +z at yaw 0), patrol legs
  (LEVEL.enemies || []).forEach((e, i) => {
    if (e.patrol) {
      g.strokeStyle = 'rgba(200,0,0,0.6)'; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.beginPath();
      e.patrol.forEach(([px, pz], j) => (j ? g.lineTo(X(px), Z(pz)) : g.moveTo(X(px), Z(pz))));
      if (e.patrol.length > 2) g.closePath();
      g.stroke(); g.setLineDash([]);
    }
    const cx = X(e.x), cy = Z(e.z);
    g.strokeStyle = '#a00'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(e.yaw) * 14, cy + Math.cos(e.yaw) * 14); g.stroke();
    g.fillStyle = e.officer ? '#ff7a00' : '#d00'; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#a00'; g.font = 'bold 11px sans-serif'; g.textAlign = 'left'; g.fillText('E' + (i + 1), cx + 8, cy - 8);
  });
  // player start
  if (LEVEL.spawn) {
    const cx = X(LEVEL.spawn.x), cy = Z(LEVEL.spawn.z);
    g.fillStyle = '#0a0'; g.beginPath(); g.arc(cx, cy, 8, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    tag(cx, cy + 20, 'START', '#070', 12);
  }
  // compass and scale bar in the bottom margin
  const by = M + H + M + 20;
  g.fillStyle = '#222'; g.font = 'bold 14px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillRect(M, by - 3, 10 * ppm, 6); g.fillText('10 m', M + 10 * ppm + 8, by);
  g.fillText(`${LEVEL.name || LEVEL.id}   ·   N is up (-z), E is right (+x)   ·   grid 1 m / 5 m / 10 m   ·   numbers are x (top/bottom) and z (sides) in metres`, M + 10 * ppm + 60, by);
  g.font = '13px sans-serif';
  g.fillText('red = enemy (orange = officer, tick = facing, dashes = patrol)   ·   green = player start   ·   blue dashes = nav zone borders   ·   orange boxes = indoors', M + 10 * ppm + 60, by + 22);
}

export function topdown(opts = {}) {
  const ppm = opts.ppm || 16, pad = opts.pad == null ? 4 : opts.pad, M = 40, foot = 60;
  const B = opts.bounds || bounds(pad);
  const W = (B.x1 - B.x0) * ppm, H = (B.z1 - B.z0) * ppm;
  const page = (draw, dark) => {
    const c = document.createElement('canvas'); c.width = W + 2 * M; c.height = H + 2 * M + foot;
    const g = c.getContext('2d'); g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, c.width, c.height);
    g.save(); g.beginPath(); g.rect(M, M, W, H); g.clip(); draw(g); g.restore();
    g.save(); g.beginPath(); g.rect(0, 0, c.width, c.height); g.clip();
    overlay(g, B, ppm, M, { labels: opts.labels, dark }); g.restore();
    g.strokeStyle = '#222'; g.lineWidth = 2; g.strokeRect(M, M, W, H);
    return c.toDataURL('image/png');
  };
  const air = renderAerial(B, ppm, opts.cut);
  if (opts.bare) return { aerial: air.toDataURL('image/png'), bounds: B, ppm };   // the render alone (the level editor's backdrop)
  const aerial = page(g => g.drawImage(air, M, M), true);
  const plan = page(g => {
    const X = x => M + (x - B.x0) * ppm, Z = z => M + (z - B.z0) * ppm;
    g.fillStyle = '#fff'; g.fillRect(M, M, W, H);
    g.fillStyle = '#8a8a8a';
    for (const b of boxes) g.fillRect(X(b.x0), Z(b.z0), (b.x1 - b.x0) * ppm, (b.z1 - b.z0) * ppm);
    for (const c of circles) { g.beginPath(); g.arc(X(c.cx), Z(c.cz), Math.max(c.r * ppm, 1.5), 0, Math.PI * 2); g.fill(); }
  }, false);
  return { aerial, plan, bounds: B };
}
