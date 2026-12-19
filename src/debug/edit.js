// In-game edit mode (?edit in the URL, then F2 while playing a layout level): fly about and dress the level by hand.
// Places, moves, turns and deletes layout points (props, crates, vehicles, lamps, craters, imported models) where the crosshair
// points; every change goes straight into the world (world/layout/build.js placeShape / removeShape) and is saved to the level's
// layout.json through the dev server (the level editor sees it too). Guide: docs/level-editor.md, "In-game edit mode".
//   F2 edit on/off · WASD fly, Space up, C down, Shift fast · mouse look (click to capture the mouse)
//   Q / E pick what to place · wheel turns it (15°, Shift 5°) · left click places · right click picks up the thing under the crosshair
//   (left click drops it again, Esc puts it back, Delete removes it) · Ctrl+Z undo · Y snaps to a 0.5 m grid on/off
import * as THREE from 'three';
import { S, player, shootables } from '../core/state.js';
import { camera, scene } from '../render/renderer.js';
import { LAYOUT, LEVEL } from '../levels/index.js';
import { placeShape, removeShape, built, groundUnder } from '../world/layout/build.js';
import { POINTS } from '../world/layout/kinds.js';
import { MODEL_NAMES } from '../world/models.js';
import { PROPS } from '../models/props/index.js';

const PLACEABLE = ['crate', 'crate2', 'crate3', 'crate4', 'crateLong', 'crateAmmo', 'lamp', 'crater', 'truck', 'truckCanopy', 'car', 'tractor', 'bike'];
const STACKS = new Set(['crate', 'crate2', 'crate3', 'crate4', 'crateLong', 'crateAmmo', 'model']);   // these can stand on things (their y is kept)
const items = [...PLACEABLE.map(k => ({ kind: k, label: POINTS[k].label })), ...MODEL_NAMES.map(n => ({ kind: 'model', model: n, label: 'Model: ' + n }))];
const SENS = 0.0023, SPEED = 6;

let doc = LAYOUT ? JSON.parse(JSON.stringify(LAYOUT)) : null, fresh = false;   // the layout being edited (fetched again on first use)
let item = 0, rot = 0, snap = false, yaw = 0, pitch = 0, ghost = null, ghostKey = '', moving = null, msg = '', msgT = 0;
const undo = [];
const ray = new THREE.Raycaster(), hit = { p: new THREE.Vector3(), up: false, ok: false };
ray.layers.enableAll();   // fog-culled meshes too (world/cull.js)

// ------------------------------------------------------------------ overlay (text and crosshair over the game)
const box = document.createElement('div');
box.style.cssText = 'position:fixed;left:10px;top:10px;color:#fff;font:13px/1.45 system-ui,sans-serif;text-shadow:0 1px 2px #000;pointer-events:none;display:none;z-index:5;white-space:pre';
const cross = document.createElement('div');
cross.style.cssText = 'position:fixed;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border:2px solid #ffd060;border-radius:50%;pointer-events:none;display:none;z-index:5';
document.body.append(box, cross);
const say = (t, s = 3) => { msg = t; msgT = s; };
function overlay() {
  const it = items[item], what = moving ? `Moving: ${moving.shape.kind === 'model' ? moving.shape.model : POINTS[moving.shape.kind].label}` : `Place: ${it ? it.label : '(nothing to place)'}  (Q / E)`;
  box.textContent = `EDIT MODE · ${LEVEL.id}${fresh ? '' : ' (loading layout…)'}\n${what}\nTurn ${Math.round(rot * 180 / Math.PI)}° (wheel)  ·  grid ${snap ? '0.5 m' : 'off'} (Y)\n`
    + 'Left click: ' + (moving ? 'drop it   Esc: put it back   Delete: remove it' : 'place   Right click: pick up') + '\nWASD fly · Space / C up / down · Shift fast · Ctrl+Z undo · F2 back to play'
    + (msgT > 0 ? '\n\n' + msg : '');
}

// ------------------------------------------------------------------ the layout on the server
async function loadDoc() {
  if (fresh || !LAYOUT) return;
  try {   // 404: a hand-built level with no layout.json yet; the first edit saves one
    const r = await fetch('/api/layout/' + LEVEL.id);
    if (r.ok) { doc = await r.json(); fresh = true; } else if (r.status === 404) fresh = true;
  } catch { /* keep the built copy */ }
  if (!fresh) { fresh = true; say('Dev server not reachable: edits will not be saved'); }
  if (JSON.stringify(doc.shapes.filter(s => s.type === 'point').map(s => s.id).sort()) !== JSON.stringify([...built.keys()].filter(k => k !== '_ghost').sort()))
    say('The saved layout differs from this build (changed in the editor?): reload the page before editing', 8);
}
let saveTimer = 0;
function save() {
  window.clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const r = await fetch('/api/layout/' + LEVEL.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) });
      say(r.ok ? 'Saved to layout.json' : 'Save failed: ' + await r.text(), 2);
    } catch (e) { say('Save failed: ' + e.message, 5); }
  }, 400);
}
const newId = () => { let n = 0; for (const s of doc.shapes) { const m = /^s(\d+)$/.exec(s.id); if (m) n = Math.max(n, +m[1]); } return 's' + (n + 1); };
const r2 = v => Math.round(v * 100) / 100;

// ------------------------------------------------------------------ the ghost: a copy of what would be placed, following the crosshair
function makeGhost(shape) {
  dropGhost();
  const t = placeShape({ ...shape, id: '_ghost', x: 0, z: 0, y: -groundUnder(0, 0), rot: 0 });   // (at height 0 exactly: moved onto the ground below)
  removeShape('_ghost');   // keep the meshes, give back collision and shootables
  ghost = new THREE.Group();
  for (const o of t.objs) ghost.add(o);
  ghost.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); if (o.material.uniforms?.uTint) o.material.uniforms.uTint.value.set(0.6, 1.25, 0.6); } });
  scene.add(ghost);
}
function dropGhost() { if (ghost) { scene.remove(ghost); ghost = null; } ghostKey = ''; }
const ghostShape = () => moving ? moving.shape : items[item] && { type: 'point', kind: items[item].kind, model: items[item].model };

// ------------------------------------------------------------------ what the crosshair is on
function aim() {
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = ray.intersectObjects(shootables, false).filter(h => !ghost || !isGhost(h.object));
  const ground = ray.ray.direction.y < -1e-3 ? ray.ray.origin.clone().addScaledVector(ray.ray.direction, -ray.ray.origin.y / ray.ray.direction.y) : null;
  const h = hits[0], dg = ground ? ground.distanceTo(ray.ray.origin) : Infinity;
  if (h && h.distance < dg && h.distance < 80) { hit.p.copy(h.point); hit.up = !!h.face && h.face.normal.clone().transformDirection(h.object.matrixWorld).y > 0.7; hit.ok = true; }
  else if (ground && dg < 80) { hit.p.copy(ground); hit.up = true; hit.ok = true; }
  else hit.ok = false;
}
const isGhost = o => { for (let p = o; p; p = p.parent) if (p === ghost) return true; return false; };
function spot(kind) {
  let x = hit.p.x, z = hit.p.z;
  if (snap) { x = Math.round(x * 2) / 2; z = Math.round(z * 2) / 2; }
  const g = groundUnder(x, z);   // a point's y is its height above the ground drawn there (world/layout/build.js pointY)
  return { x: r2(x), z: r2(z), y: STACKS.has(kind) && hit.up && hit.p.y - g > 0.05 ? r2(hit.p.y - g) : 0 };
}

// ------------------------------------------------------------------ changes (each one undoable)
function add(shape, rec = true) { doc.shapes.push(shape); placeShape(shape); if (rec) undo.push({ op: 'add', id: shape.id }); save(); }
function del(id, rec = true) {
  const i = doc.shapes.findIndex(s => s.id === id); if (i < 0) return;
  const [s] = doc.shapes.splice(i, 1); removeShape(id); if (rec) undo.push({ op: 'del', shape: s, at: i }); save();
}
function update(id, to, rec = true) {
  const s = doc.shapes.find(q => q.id === id); if (!s) return;
  const before = { x: s.x, z: s.z, y: s.y, rot: s.rot };
  Object.assign(s, to); if (!s.y) delete s.y;
  removeShape(id); placeShape(s); if (rec) undo.push({ op: 'move', id, before }); save();
}
function undoLast() {
  const u = undo.pop(); if (!u) { say('Nothing to undo'); return; }
  if (u.op === 'add') del(u.id, false);
  else if (u.op === 'del') { doc.shapes.splice(u.at, 0, u.shape); placeShape(u.shape); save(); }
  else update(u.id, u.before, false);
  say('Undone');
}
function pickUp() {
  if (!hit.ok) return;
  let best = null, bd = 2.2;
  for (const s of doc.shapes) {
    if (s.type !== 'point' || !(PLACEABLE.includes(s.kind) || s.kind === 'model') || !built.has(s.id)) continue;
    const d = Math.hypot(s.x - hit.p.x, s.z - hit.p.z) - (s.kind === 'model' && PROPS[s.model] ? Math.min(...PROPS[s.model].size.filter((v, i) => i !== 1)) / 2 : 0);
    if (d < bd) { bd = d; best = s; }
  }
  if (!best) { say('Nothing to pick up here'); return; }
  moving = { shape: best, before: { x: best.x, z: best.z, y: best.y, rot: best.rot } };
  rot = best.rot || 0; removeShape(best.id); ghostKey = '';
}
function putBack() { if (!moving) return; placeShape(moving.shape); moving = null; ghostKey = ''; }
function click() {
  if (!hit.ok || !fresh) return;
  if (moving) {
    const s = moving.shape, before = moving.before;
    moving = null; ghostKey = '';
    Object.assign(s, spot(s.kind), { rot: Math.round(rot * 1000) / 1000 }); if (!s.y) delete s.y;
    placeShape(s); undo.push({ op: 'move', id: s.id, before }); save();
    return;
  }
  const it = items[item]; if (!it) return;
  const at = spot(it.kind), shape = { id: newId(), type: 'point', kind: it.kind, ...at, rot: Math.round(rot * 1000) / 1000 };
  if (!shape.y) delete shape.y;
  if (it.model) shape.model = it.model;
  add(shape);
}

// ------------------------------------------------------------------ the frame (S.editFrame, called by game.js while S.state is 'edit')
S.editFrame = dt => {
  yaw -= S.mdx * SENS; pitch = Math.max(-1.5, Math.min(1.5, pitch - S.mdy * SENS)); S.mdx = S.mdy = 0;
  const K = window.__editKeys, sp = SPEED * (K.ShiftLeft || K.ShiftRight ? 3 : 1) * dt;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), fwd = (K.KeyW ? 1 : 0) - (K.KeyS ? 1 : 0), side = (K.KeyD ? 1 : 0) - (K.KeyA ? 1 : 0);
  camera.position.x += (fx * fwd - fz * side) * sp; camera.position.z += (fz * fwd + fx * side) * sp;
  camera.position.y = Math.max(0.3, camera.position.y + ((K.Space ? 1 : 0) - (K.KeyC ? 1 : 0)) * sp);
  camera.rotation.set(pitch, yaw, 0); camera.fov = 70; camera.updateMatrixWorld();
  aim();
  const shape = ghostShape(), key = shape ? shape.kind + ':' + (shape.model || '') : '';
  if (key !== ghostKey) { if (shape) { makeGhost(shape); ghostKey = key; } else dropGhost(); }
  if (ghost) {
    ghost.visible = hit.ok;
    if (hit.ok) { const at = spot(shape.kind); ghost.position.set(at.x, at.y + groundUnder(at.x, at.z), at.z); ghost.rotation.y = rot; }
  }
  msgT -= dt; overlay();
};

function enter() {
  if (!LAYOUT) { S.message = 'This level has no layout to edit'; S.messageT = 3; return; }
  S.state = 'edit'; box.style.display = cross.style.display = 'block';
  camera.position.set(player.x, player.y + 1.7, player.z); yaw = player.yaw; pitch = player.pitch;
  loadDoc();
}
function leave() {
  if (moving) putBack();
  dropGhost(); box.style.display = cross.style.display = 'none';
  Object.assign(player, { x: camera.position.x, z: camera.position.z, yaw, pitch: Math.max(-1.3, Math.min(1.3, pitch)), y: 0, vy: 0 });
  S.state = 'play';
}

// keys of our own, so the game's (shared `keys`) do not fire weapons or reload while editing
window.__editKeys = {};
addEventListener('keydown', e => {
  if (e.code === 'F2') { e.preventDefault(); if (S.state === 'edit') leave(); else if (S.state === 'play') enter(); return; }
  if (S.state !== 'edit') return;
  window.__editKeys[e.code] = true;
  if (e.repeat) return;
  if (e.ctrlKey && e.code === 'KeyZ') { e.preventDefault(); undoLast(); }
  else if (e.code === 'KeyQ' && !moving) { item = (item - 1 + items.length) % items.length; }
  else if (e.code === 'KeyE' && !moving) { item = (item + 1) % items.length; }
  else if (e.code === 'KeyY') snap = !snap;
  else if (e.code === 'Escape') { e.preventDefault(); putBack(); }
  else if ((e.code === 'Delete' || e.code === 'Backspace') && moving) {   // remove the picked-up thing for good (undo brings it back)
    const s = moving.shape; moving = null; ghostKey = ''; placeShape(s); del(s.id); say('Removed');
  }
}, true);
addEventListener('keyup', e => { window.__editKeys[e.code] = false; }, true);
addEventListener('mousedown', e => {
  if (S.state !== 'edit') return;
  if (!document.pointerLockElement && !S.noLock) { document.getElementById('game')?.requestPointerLock?.(); return; }
  if (e.button === 0) click(); else if (e.button === 2) { if (moving) putBack(); else pickUp(); }
});
addEventListener('wheel', e => {
  if (S.state !== 'edit') return;
  const step = (e.shiftKey ? 5 : 15) * Math.PI / 180;
  rot = Math.round((rot + Math.sign(e.deltaY) * -step) / step) * step;
}, { passive: true });

// test hook (?test&edit): drive the edit mode from the browser console
export const editApi = {
  enter, leave, get doc() { return doc; }, get state() { return { item: items[item]?.label, rot, moving: moving?.shape.id, hit: hit.ok ? hit.p.toArray().map(r2) : null, fresh, undo: undo.length }; },
  items: () => items.map(i => i.label), pick: i => { item = i; }, turn: deg => { rot = deg * Math.PI / 180; },
  look: (x, y, z, yw, p) => { camera.position.set(x, y, z); yaw = yw; pitch = p; }, click, pickUp, putBack, undo: undoLast,
};
