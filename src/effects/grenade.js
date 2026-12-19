// Stielhandgranate: thrown grenades in flight (gravity, bounce off the ground and walls, fuse), and the blast when the fuse ends:
// damage to soldiers and the player inside the radius, a fireball, an expanding shock ring and debris.
// Both kinds of object are fixed pools that are recycled, like the bullet decals and debris in fx.js.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { S, player, enemies, boxes, circles, items } from '../core/state.js';
import { GRENADE, HEARING, HEARING_MASK, BIG_BLAST } from '../core/config.js';
import { scene, camera } from '../render/renderer.js';
import { M, T } from '../render/materials.js';
import { SFX, heardFrom } from '../audio/audio.js';
import { gun, addNade } from '../weapons/guns.js';
import { hitEnemy, hurtPlayer, alertEnemy, staysPut, makeAware } from '../enemies/combat.js';
import { noise, grenadeLandNoise } from '../enemies/hearing.js';
import { clearLine } from '../enemies/sight.js';
import { groundAt } from '../player/collide.js';
import { spawnParts } from './fx.js';

const R = GRENADE.radius, GROUND = 0.05, RAD = 0.05;   // blast radius; grenade rests on the ground at this height; collision radius
const UP = new V3(0, 1, 0);
const live = [], spare = [];      // grenades in flight, and recycled models
export const liveGrenades = live; // read by the soldiers, who run from them (enemies/tactics.js)

// a stick grenade: metal canister on top of a wooden handle, tumbling as it flies
function makeNade() {
  const g = new THREE.Group();
  addNade(g, M.grenade, 0.18);   // the baked grenade (0.37 m), centred on the group so it tumbles about its middle
  scene.add(g);
  return { mesh: g, p: new V3(), v: new V3(), fuse: 0 };
}

// release from the throwing hand, along the view direction, when the throw animation reaches its release frame
export function launchGrenade() {
  const dir = camera.getWorldDirection(new V3());
  const right = new V3().crossVectors(dir, camera.up).normalize();   // to the player's right
  const [ox, oy, oz] = GRENADE.releaseOffset;
  const p = camera.position.clone().addScaledVector(right, ox).addScaledVector(dir, oz); p.y += oy;
  const v = dir.clone().multiplyScalar(GRENADE.throwSpeed); v.y += GRENADE.throwLift;
  launchGrenadeAt(p, v);
}
// a grenade from any hand: start point p and velocity v (V3s); the fuse starts now. Enemy grenadiers use this too.
// fuse: s until it bursts (default the full GRENADE.fuse; an enemy who cooks his grenade passes less)
export function launchGrenadeAt(p, v, fuse = GRENADE.fuse) {
  const g = spare.pop() || makeNade();
  g.p.copy(p); g.v.copy(v);
  g.fuse = Math.min(fuse, GRENADE.fuse); g.landed = false; g.mesh.visible = true; g.mesh.position.copy(g.p);
  live.push(g);
}

// a grenade falling onto the top of a block or pillar with a height y1 (inside its footprint, within TOP of the top) lands on it like on
// the ground, instead of being pushed out sideways through the side; returns true when it did
const TOP = 0.3;
function landOnTop(g, y1) {
  const p = g.p, v = g.v;
  if (y1 === undefined || v.y > 0 || p.y < y1 - TOP) return false;
  p.y = y1 + GROUND;
  if (!g.landed) { g.landed = true; grenadeLandNoise(g); heardFrom(p, () => SFX.grenadeDrop(Math.hypot(player.x - p.x, player.z - p.z))); }
  v.y = -v.y * GRENADE.bounce; v.x *= 0.6; v.z *= 0.6;
  return true;
}

// bounce off a wall rectangle (x0..x1, z0..z1) grown by the grenade's radius, through the nearest face
function bounceBox(g, b) {
  const p = g.p, v = g.v, e = GRENADE.bounce;
  if ((b.y1 !== undefined && p.y > b.y1 + RAD) || (b.y0 !== undefined && p.y < b.y0)) return;   // a block with a height band: the grenade passes over or under it
  if (p.x <= b.x0 - RAD || p.x >= b.x1 + RAD || p.z <= b.z0 - RAD || p.z >= b.z1 + RAD) return;
  if (landOnTop(g, b.y1)) return;   // came down onto its top (a vehicle hull, a crate): it rests there
  const dl = p.x - (b.x0 - RAD), dr = b.x1 + RAD - p.x, dn = p.z - (b.z0 - RAD), df = b.z1 + RAD - p.z;
  const m = Math.min(dl, dr, dn, df);
  if (m === dl) { p.x = b.x0 - RAD; v.x = -Math.abs(v.x) * e; }
  else if (m === dr) { p.x = b.x1 + RAD; v.x = Math.abs(v.x) * e; }
  else if (m === dn) { p.z = b.z0 - RAD; v.z = -Math.abs(v.z) * e; }
  else { p.z = b.z1 + RAD; v.z = Math.abs(v.z) * e; }
}
// bounce off a round pillar: push out along the radius and reflect the inward speed
function bounceCircle(g, c) {
  const p = g.p, v = g.v, e = GRENADE.bounce;
  if ((c.y1 !== undefined && p.y > c.y1 + RAD) || (c.y0 !== undefined && p.y < c.y0)) return;   // a pillar with a height (an imported model): over or under it
  const dx = p.x - c.cx, dz = p.z - c.cz, d = Math.hypot(dx, dz), min = c.r + RAD;
  if (d >= min || d < 1e-6) return;
  if (landOnTop(g, c.y1)) return;
  const nx = dx / d, nz = dz / d;
  p.x = c.cx + nx * min; p.z = c.cz + nz * min;
  const vn = v.x * nx + v.z * nz;
  if (vn < 0) { v.x -= (1 + e) * vn * nx; v.z -= (1 + e) * vn * nz; }
}

// moves every grenade in flight, bounces it, and detonates the ones whose fuse has run out
export function updateGrenades(dt) {
  for (let i = live.length - 1; i >= 0; i--) {
    const g = live[i];
    g.fuse -= dt;
    g.v.y -= GRENADE.gravity * dt;
    g.p.addScaledVector(g.v, dt);
    const floor = groundAt(g.p.x, g.p.z, g.p.y) + GROUND;   // the ground, an upper floor or stairs, a basement floor
    if (g.p.y < floor) {
      g.p.y = floor;
      if (!g.landed) { g.landed = true; grenadeLandNoise(g); heardFrom(g.p, () => SFX.grenadeDrop(Math.hypot(player.x - g.p.x, player.z - g.p.z))); }   // the clatter as it lands: soldiers near hear where it is (HEARING.nadeLand)
      if (g.v.y < 0) { g.v.y = -g.v.y * GRENADE.bounce; g.v.x *= 0.6; g.v.z *= 0.6; }
    }
    for (const b of boxes) bounceBox(g, b);
    for (const c of circles) bounceCircle(g, c);
    g.mesh.position.copy(g.p);
    g.mesh.rotation.x += dt * 7 * Math.min(1, g.v.length() * 0.2);
    g.mesh.rotation.z += dt * 3;
    if (g.fuse <= 0) {
      live[i] = live[live.length - 1]; live.pop();
      g.mesh.visible = false; spare.push(g);
      explode(g.p);
    }
  }
  updateBlasts(dt);
}

// drop every grenade in flight (used when a new game starts)
export function clearGrenades() {
  while (live.length) { const g = live.pop(); g.mesh.visible = false; spare.push(g); }
}

// ---- blast: damage, then the visual pieces

// blast visuals: a fireball played from the explosion sprite sheet (src/pack/explosion_sheet.png, 55 frames, 8 across, 24 fps).
// Three sets in rotation so overlapping blasts do not share one set.
const FRAMES = 55, COLS = 8, ROWS = 7, FPS = 24, SPRITE_T = FRAMES / FPS;   // the fireball plays out its whole sheet
const BALL = 1.5;                                 // fireball size in multiples of the blast radius
const fireGeo = new THREE.PlaneGeometry(1, 1);
const blasts = [];
for (let i = 0; i < 6; i++) {
  const tex = T.explosionSheet.clone();          // own copy per set: each one shows its own frame
  tex.repeat.set(1 / COLS, 1 / ROWS); tex.needsUpdate = true;
  const ball = new THREE.Mesh(fireGeo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1, depthWrite: false, fog: false }));
  ball.visible = false; scene.add(ball);
  blasts.push({ ball, tex, t: -1, wait: 0 });
}
let blastI = 0;

// a blast at p (V3): k = its radius and fireball in multiples of a grenade's (a planted bomb: ITEMS.blast, logic/items.js). From
// BIG_BLAST.from up it is a big one: the giant explosion clip, more fireballs going off round it, and the view shaken by how near it was.
// byPlayer false (a shot-down plane's crash, effects/shootdown.js): nothing the player did, so it alerts nobody and puts nobody on
// edge: it only hurts those inside it
export function explode(p, k = 1, byPlayer = true) {
  const R = GRENADE.radius * k, big = k >= BIG_BLAST.from, dist = Math.hypot(player.x - p.x, player.z - p.z);
  heardFrom(p, () => { if (big) SFX.bigExplosion(dist); else SFX.explode(dist); });   // from outside the player's building: muffled
  startBlast(p, big ? Math.min(k, 2) : k);
  if (big) for (let i = 1; i < BIG_BLAST.balls; i++) {   // more fireballs, a little after the first and round it
    const a = Math.random() * Math.PI * 2, r = GRENADE.radius * (0.15 + Math.random() * 0.25);
    startBlast(new V3(p.x + Math.cos(a) * r, p.y + Math.random() * 1.5, p.z + Math.sin(a) * r), 0.6 + Math.random() * 0.4, 0.12 * i + Math.random() * 0.1);
  }
  const n = big ? 2.5 : 1;
  spawnParts(p, UP, M.dust, 18 * n | 0, 2.8 * (big ? 1.6 : 1));  // dust cloud (pieces as big as before the bullet grit was made finer)
  spawnParts(p, UP, M.chip, 12 * n | 0, 2.8 * (big ? 1.6 : 1));  // splinters and grit
  spawnParts(p, UP, M.smoke, 6 * n | 0, 2.8 * (big ? 1.6 : 1));   // dark smoke
  // things that break when hit (logic/items.js fragile: a radio) inside the blast
  for (const it of items) if (it.fragile && !it.away && Math.hypot(it.x - p.x, it.y + 0.3 - p.y, it.z - p.z) < R * 0.7) it.struck = true;
  // a body (feet at y, head h m up) with a wall or a shut door between it and the blast (no clear line to his middle nor his head) takes
  // GRENADE.walled of the damage; a big blast (a planted charge, often inside the thing it blows up) reaches through as before
  const through = (x, y, z, h) => big || clearLine(p.x, p.y + 0.3, p.z, x, y + 0.9, z, 0.02) || clearLine(p.x, p.y + 0.3, p.z, x, y + h, z, 0.02) ? 1 : GRENADE.walled;
  // soldiers: full damage at the centre, falling off to nothing at the edge; anyone close is alerted, further out aware (HEARING.grenade)
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - p.x, (e.y || 0) + 0.9 - p.y, e.z - p.z);   // to his body's centre
    // on another floor with the floor between (no clear line from the blast to his body): it does not reach him (a soldier upstairs,
    // stay put or not, is not hurt and so not alerted by a grenade going off below him)
    if (d < R && Math.abs((e.y || 0) - p.y) > GRENADE.otherFloor && !clearLine(p.x, p.y + 0.3, p.z, e.x, (e.y || 0) + 0.9, e.z)) continue;
    const k = d < R ? through(e.x, e.y || 0, e.z, 1.7) : 0;
    if (k > 0) hitEnemy(e, 'body', GRENADE.enemyDmg * (1 - d / R) * k, 0, false, p, byPlayer);   // thrown away from the blast
    if (d < R * HEARING_MASK.blast.r) e.deafUntil = Math.max(e.deafUntil || 0, S.time + HEARING_MASK.blast.t);   // half-deaf a while (enemies/hearing.js)
    // further out, or behind a wall and not hurt: alerted (stay put: a blast nearby only puts him on edge)
    if ((d >= R * HEARING_MASK.blast.r || (d < R && k === 0)) && d < R * 2 && byPlayer) { if (staysPut(e)) makeAware(e, p.x, p.z); else alertEnemy(e, false); }
  }
  // heard through walls too (HEARING.blastWalls), a big one much further; not the player's own spot: no alerted soldier places him by it
  if (byPlayer) noise(p.x, p.z, HEARING.grenade * (big ? HEARING.bigHear : 1), p.y + 0.5, false, 0, false, HEARING.blastWalls);
  // the player: the blast reaches the body's centre, not just the feet, and shakes the view
  if (S.state === 'play') {
    const d = Math.hypot(player.x - p.x, player.y + 0.9 - p.y, player.z - p.z);
    const k = d < R ? through(player.x, player.y, player.z, camera.position.y - player.y) : 0;   // (behind a wall or a shut door: GRENADE.walled)
    if (k > 0) hurtPlayer(GRENADE.playerDmg * (1 - d / R) * k, p.x, p.z);
    if (d < R * 2) gun.camKick = Math.max(gun.camKick, 1 - d / (R * 2));
  }
  if (big) {   // the ground shakes: full within quakeIn m, nothing past quakeOut m (player/update.js)
    const B = BIG_BLAST, q = 1 - Math.min(1, Math.max(0, (dist - B.quakeIn) / (B.quakeOut - B.quakeIn)));
    S.quake = Math.max(S.quake, q);
  }
}
function startBlast(p, k = 1, wait = 0) {
  const b = blasts[blastI++ % blasts.length];
  b.t = 0; b.wait = wait; b.ball.visible = wait <= 0;
  b.ball.position.set(p.x, p.y + 0.6 * k, p.z); b.ball.scale.setScalar(R * BALL * k);
}
// play the fireball's sprite frames (turned to face the camera) and end the blast when the sheet has run out
function updateBlasts(dt) {
  for (const b of blasts) {
    if (b.t < 0) continue;
    if (b.wait > 0) { b.wait -= dt; if (b.wait > 0) continue; b.ball.visible = true; }   // (a big blast's later fireballs)
    b.t += dt;
    if (b.t >= SPRITE_T) { b.t = -1; b.ball.visible = false; continue; }
    const f = Math.min(FRAMES - 1, Math.floor(b.t * FPS));
    b.tex.offset.set((f % COLS) / COLS, 1 - (Math.floor(f / COLS) + 1) / ROWS);   // row 0 is the top of the sheet
    b.ball.quaternion.copy(camera.quaternion);
  }
}
