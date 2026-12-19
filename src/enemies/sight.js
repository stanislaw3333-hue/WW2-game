// What soldiers can see and walk: line of sight against the level's shootable meshes, and straight walkable lines
// on the pathfinding grid. Shared by the AI, cover search and hearing.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { rayClear, soundOpen } from '../world/raygrid.js';
import { camera } from '../render/renderer.js';
import { ENEMY_FIRE, VOICE_THROUGH, ENEMY_NOTICE as NT, ENEMY_BODY } from '../core/config.js';
import { S, player, lightDefs, enemies } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { gridClear } from './path.js';

const ray = new THREE.Raycaster(), a = new V3(), d = new V3();
ray.layers.enableAll();   // fog-culled meshes (world/cull.js) still block sight
// true when nothing shootable lies between (ax, ay, az) and (bx, by, bz), tested from near m off the start to 0.2 m short of the end
export function clearLine(ax, ay, az, bx, by, bz, near = 0.3) {
  a.set(ax, ay, az); d.set(bx - ax, by - ay, bz - az);
  const len = d.length(); if (len < Math.max(0.5, near + 0.25)) return true;
  ray.set(a, d.divideScalar(len)); ray.near = near; ray.far = len - 0.2;
  return rayClear(ray);   // only the shootables along the line (world/raygrid.js)
}
// is a wall (anything shootable) between soldier e's body (his middle, at eye height) and his eye leaned out to (eyeX, eyeZ)?
// (ai.js then keeps his eye in: leaning, it would poke through the wall beside him)
export function eyeInWall(e) {
  a.set(e.x, e.eye, e.z); d.set(e.eyeX - e.x, 0, e.eyeZ - e.z);
  const len = d.length(); if (len < 0.02) return false;
  ray.set(a, d.divideScalar(len)); ray.near = 0; ray.far = len + 0.1;
  return !rayClear(ray);
}
// a clear line of fire (or of a blow) from soldier e's eye to the player's chest and head: either clear is enough
export function lineOfFire(e) {
  const x = e.eyeX ?? e.x, z = e.eyeZ ?? e.z, y = e.eye || (e.y || 0) + 1.6, c = camera.position;
  return clearLine(x, y, z, c.x, c.y, c.z, ENEMY_FIRE.eyeNear) || clearLine(x, y, z, player.x, player.y + 1.1, player.z, ENEMY_FIRE.eyeNear);
}
// how soldier e's voice reaches the player (audio/core.js heardFrom's thru): VOICE_THROUGH.floor from another floor, .wall with a wall
// between his head and the player's eye, null in the clear; through trees or a free-standing wall (world/raygrid.js soundOpen, SOUND_THROUGH) a
// muffle that far from the wall's toward the clear (VOICE_THROUGH.clearHz)
const leafy = new Map();
export function voiceThrough(e) {
  if (Math.abs((e.y || 0) - (player.y || 0)) > VOICE_THROUGH.floorDy) return VOICE_THROUGH.floor;
  const c = camera.position, open = soundOpen(e.x, e.eye || (e.y || 0) + 1.6, e.z, c.x, c.y, c.z);
  if (open >= 1) return null;
  if (open <= 0) return VOICE_THROUGH.wall;
  const W = VOICE_THROUGH.wall;
  if (!leafy.has(open)) leafy.set(open, { hz: W.hz + (VOICE_THROUGH.clearHz - W.hz) * open, gain: W.gain + (1 - W.gain) * open });
  return leafy.get(open);
}
// from a soldier's eye (height h, default his current eye height) to the player's eye
export const seesPlayerFrom = (x, z, h) => clearLine(x, h, z, camera.position.x, camera.position.y, camera.position.z, ENEMY_FIRE.eyeNear);
// (his eye: e.eyeX / e.eyeZ, leaned out round cover; enemies/ai.js sets them each frame)
export const hasLOS = e => seesPlayerFrom(e.eyeX ?? e.x, e.eyeZ ?? e.z, e.eye || 1.6);

// does a soldier notice the player by sight: inside his view cone (e.sk.cone degrees wide, from his AI rating, x ENEMY_WARY.cone on edge; the caller has checked range) and more than
// ENEMY_FIRE.minVisible of the player's body (ENEMY_FIRE.bodySamples points from feet to head) in clear line from his eye. facing = cos of the angle off his front.
// Leaning (PLAYER.lean) the points run from his feet up to his head out to the side: round a corner only the top ones show
// is body point i of n (0 = feet, n - 1 = the top of the head) in clear line from his eye?
function seesPoint(e, eye, i, n) {
  const top = camera.position.y + 0.1, base = player.y + 0.1, f = i / (n - 1), k = f * f;   // the lean bends the body most near the head
  return clearLine(e.eyeX ?? e.x, eye, e.eyeZ ?? e.z, player.x + (camera.position.x - player.x) * k, base + (top - base) * f, player.z + (camera.position.z - player.z) * k, ENEMY_FIRE.eyeNear);
}
export function seesBody(e, facing) {
  if (facing < (e.wary && !e.alert ? e.sk.wideCos : e.sk.coneCos)) return false;   // on edge: a wider cone (ENEMY_WARY.cone)
  const n = ENEMY_FIRE.bodySamples, need = Math.floor(ENEMY_FIRE.minVisible * n) + 1, eye = e.eye || 1.6;
  let seen = 0;
  for (let i = 0; i < n; i++) {
    if (seesPoint(e, eye, i, n) && ++seen >= need) return true;
    if (seen + (n - 1 - i) < need) return false;
  }
  return false;
}
// how lit the player stands, 0..1 (ENEMY_NOTICE.light): moonlight, lamps and flashes near him, his own muzzle flash; once a frame
let litAt = -1, litV = 0;
export function playerLit() {
  if (litAt === S.time) return litV;
  const L = NT.light, inside = (LEVEL.indoors || []).some(b => player.x >= b.x0 && player.x <= b.x1 && player.z >= b.z0 && player.z <= b.z1);
  let v = inside ? L.in : L.out;
  for (const l of lightDefs) {
    const d = Math.hypot(l.pos.x - player.x, l.pos.y - player.y - 1, l.pos.z - player.z);
    if (d < L.r) v += (l.col[0] + l.col[1] + l.col[2]) / 3 * (l.f ?? 1) * (1 - d / L.r) ** 2 * L.k;
  }
  if (S.time - (S.lastShotT ?? -99) < L.flash) v = 1;
  litAt = S.time; litV = Math.min(1, v);
  return litV;
}
// one sight check of soldier e not alerted (enemies/ai.js, every ~0.2 s): fills or drains his notice meter (ENEMY_NOTICE); true once it
// is full (he has noticed the player). facing = cos of the angle off his front, range: his notice range now
export function noticeStep(e, facing, dist, range) {
  const dt = Math.min(0.5, S.time - (e.noticeAt ?? S.time)); e.noticeAt = S.time;
  const share = dist < range && facing >= (e.wary && !e.alert ? e.sk.wideCos : e.sk.coneCos) ? exposure(e) : 0;
  if (share <= ENEMY_FIRE.minVisible) { e.noticeK = Math.max(0, (e.noticeK || 0) - NT.fade * dt); return false; }
  if (dist < NT.near) return true;
  const lit = playerLit(), dark = NT.dark[0] + (NT.dark[1] - NT.dark[0]) * (1 - share);
  const rate = share ** NT.part * (dark + (1 - dark) * lit) * (e.wary || e.awareT > 0 ? NT.wary : 1) / (NT.time * (1 + (NT.far - 1) * dist / range));
  e.noticeK = (e.noticeK || 0) + rate * Math.max(dt, 0.18);   // (the first look counts as one tick)
  return e.noticeK >= 1;
}
// how much of the player's body he can see, 0..1 (the share of the same body points in clear line): crouched behind a low wall or
// leaning out round a corner only part of him shows, and soldiers hit that less often and less badly (ENEMY_FIRE.cover, combat.js)
export function exposure(e) {
  const n = ENEMY_FIRE.bodySamples, eye = e.eye || 1.6;
  let seen = 0;
  for (let i = 0; i < n; i++) if (seesPoint(e, eye, i, n)) seen++;
  return seen / n;
}

// does the segment (ax, az) -> (bx, bz) cross block b grown by r? (slab test)
export function segHitsBox(ax, az, bx, bz, b, r = 0) {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  for (const [p, v, lo, hi] of [[ax, dx, b.x0 - r, b.x1 + r], [az, dz, b.z0 - r, b.z1 + r]]) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let u0 = (lo - p) / v, u1 = (hi - p) / v; if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 > t1) return false;
  }
  return true;
}
// does the segment pass within c.r + r of pillar c?
export function segHitsCircle(ax, az, bx, bz, c, r = 0) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((c.cx - ax) * dx + (c.cz - az) * dz) / l2));
  return Math.hypot(ax + dx * t - c.cx, az + dz * t - c.cz) < c.r + r;
}
// true when a soldier with feet at height y can walk straight from (ax, az) to (bx, bz): checked on the pathfinding grid
// (enemies/path.js), which holds every floor and every obstacle at its height (blocks, pillars, line walls such as building walls
// and fences, blocked cells, pits); up or down a flight of stairs counts, off a floor's edge does not
export const walkable = (ax, az, bx, bz, y = 0) => gridClear(ax, az, bx, bz, y);

// a dead comrade soldier e sees now (ENEMY_BODY: within range m, in his view cone, a clear line from his eye to the body's middle), or null.
// Bodies taken out of the world (cleared, sent out by the level logic) are not seen
export function spotBody(e) {
  const B = ENEMY_BODY, ex = e.eyeX ?? e.x, ez = e.eyeZ ?? e.z, eye = e.eye || (e.y || 0) + 1.6;
  for (const b of enemies) {
    if (b.alive || b === e || b.out || b.cleared) continue;
    const dx = b.x - ex, dz = b.z - ez, d = Math.hypot(dx, dz);
    if (d > B.range || d < 0.01 || (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / d < e.sk.coneCos) continue;
    if (clearLine(ex, eye, ez, b.x, (b.y || 0) + B.up, b.z, ENEMY_FIRE.eyeNear)) return b;
  }
  return null;
}
