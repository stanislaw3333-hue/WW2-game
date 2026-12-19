// Things the player uses with F (docs/logic.md): layout points with `use` (world/layout/build.js registers them in `items`).
//   explosive: hold F (ITEMS.hold) -> a time bomb is put on it (`bomb`, else ITEMS.bombModel) and ticks ('armed') for `fuse` s, faster
//              in the last ITEMS.fastT s, then blows ('destroyed'): a blast `blast` x a grenade's (ITEMS.blast; 2 and up is a big one:
//              BIG_BLAST, effects/grenade.js), it turns into its `wreck` model (none: it smokes a while)
//   smash:     F -> destroyed there and then (a radio: sparks fly, the sparks clip, its wreck)
//   take:      F -> gone from the world, carried ('taken'); `needs: X` on another thing (or a shut door) asks for it
//   switch:    F -> 'on' / 'off' (starts 'off')
//   enter, custom: F -> 'used' (once)
//   target:    nothing with F (no prompt): only the level logic (destroy X) or, when fragile, a shot or blast destroys it (a truck a gun fires at)
// fragile: any shot or blast that reaches it destroys it too. effect: what destroying it looks like: blast, sparks or smoke (default:
// smash and fragile things sparks, the others a blast). Sounds come from the thing and are quieter the further off (audio/audio.js fall).
// The level logic tests the states (destroyed, armed, used, taken, has, on: logic/logic.js) and can destroy or blow up things itself.
import * as THREE from 'three';
import { ITEMS, SPARKS, RADIO_SETS } from '../core/config.js';
import { S, player, keys, items, radioDead } from '../core/state.js';
import { V3 } from '../core/util.js';
import { scene, camera } from '../render/renderer.js';
import { placeShape, removeShape, built } from '../world/layout/build.js';
import { placeModel } from '../world/models.js';
import { PROPS } from '../models/props/index.js';
import { capture, takeOut } from '../world/swap.js';
import { explode } from '../effects/grenade.js';
import { spawnParts } from '../effects/fx.js';
import { sparksAt, sparkBurst, clearSparks } from '../effects/sparks.js';
import { M } from '../render/materials.js';
import { SFX, loopStart, loopSet, loopStop } from '../audio/audio.js';

export const held = new Set();   // what the player carries: the ids and names of the things taken
const smokes = [];               // destroyed things: { x, y, z, t (s left), gap }
const UP = new V3(0, 1, 0);
const is = (o, n) => o.id === n || o.name === n;
export const itemsOf = n => items.filter(i => is(i, n) && !i.away);   // (away: hidden by the level logic, logic/world.js)
const startState = it => (it.use === 'switch' ? 'off' : 'idle');
const rnd = ([a, b]) => a + Math.random() * (b - a);
const effectOf = it => it.effect || (it.use === 'smash' || (it.fragile && it.use !== 'explosive') ? 'sparks' : 'blast');
const blastOf = it => it.blast ?? ITEMS.blast;
// the middle of the thing (its footprint and height: world/layout/build.js), where sparks and sounds come from
const middle = it => new V3(it.x, it.y + (it.h || 0.6) * 0.6, it.z);

// can F do anything with it now? (player/interact.js offers only these)
export const canUse = it => !it.away && it.use !== 'target' && (it.use === 'switch' || it.state === 'idle');
export const holdTime = it => it.hold ?? (ITEMS.hold[it.use] || 0);
export function itemPrompt(it) {
  if (it.needs && !held.has(it.needs)) return ITEMS.prompts.needs.replace('{item}', it.needs);
  if (it.use === 'switch') return it.state === 'on' ? ITEMS.prompts.switchOff : (it.prompt || ITEMS.prompts.switchOn);
  return it.prompt || ITEMS.prompts[it.use] || ITEMS.prompts.custom;
}

// F pressed on it (player/interact.js): at once, or held for holdTime
export function pressItem(it) {
  if (!canUse(it)) return;
  if (it.needs && !held.has(it.needs)) { SFX.click(0, 700, it); return; }
  if (holdTime(it) > 0) { S.useHold = { it, t: 0 }; return; }
  useItem(it);
}
export function useItem(it) {
  it.uses++;
  if (it.use === 'explosive') { it.state = 'armed'; it.t = it.fuse ?? ITEMS.fuse; SFX.click(0, 900, it); SFX.click(0.12, 1300, it); putBomb(it); }
  else if (it.use === 'smash') destroyItem(it);
  else if (it.use === 'take') { it.state = 'taken'; held.add(it.id); if (it.name) held.add(it.name); removeShape(it.id);
    if (it.sound) SFX.itemPickup(it.sound, it.gain); else SFX.pickup();   // its own clip (ITEMS.models: the papers rustle), else the blip
    if (it.msg) { S.pickMsg = it.msg; S.pickT = ITEMS.msgT; } }
  else if (it.use === 'switch') { it.state = it.state === 'on' ? 'off' : 'on'; SFX.click(0, 1400, it); }
  else it.state = 'used';
}

// ---------------------------------------------------------------- the time bomb
// put on the thing where the player stands at it: on the flat surface of it nearest him (his chest) that he sees and reaches, above his
// knees (bombSpot: rays down onto its meshes over its footprint, the bomb whole on it if it can be); none: on the ground at the edge of
// its footprint nearest him. Turned to face him. No collision. Its ticking loop starts (updateItems keeps its level and speed)
const ray = new THREE.Raycaster(), _o = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
// (byPlayer false: on its middle, a loaded game moves it after)
function putBomb(it, byPlayer = true) {
  dropBomb(it);
  const name = it.bomb || ITEMS.bombModel, b = it.spot.box;
  let x = it.x, z = it.z;
  const t = built.get(it.id), fit = b && byPlayer && t ? bombSpot(it, t, name) : null;
  if (fit) {
    const part = capture(() => placeModel(name, fit.x, fit.y - ITEMS.bombY, fit.z, fit.rot));
    takeOut(part); for (const o of part.objs) scene.add(o);
    it.bombPart = part; it.bombAt = { x: fit.x, y: fit.y - ITEMS.bombY, z: fit.z };
    it.tick = loopStart('ticking');
    return;
  }
  let y = it.y;
  if (b && byPlayer) {   // no spot on it in his reach: on the ground at the edge of its footprint nearest him, against it
    x = Math.min(b.x1, Math.max(b.x0, player.x)); z = Math.min(b.z1, Math.max(b.z0, player.z));
    const dx = it.x - player.x, dz = it.z - player.z, l = Math.hypot(dx, dz) || 1;   // (he stands inside its box: in front of him, toward it)
    if (Math.hypot(x - player.x, z - player.z) < ITEMS.fit.front) { x = player.x + dx / l * ITEMS.fit.front; z = player.z + dz / l * ITEMS.fit.front; }
  } else if (t) {
    ray.set(_o.set(x, it.y + 20, z), DOWN); ray.far = 40; ray.layers.enableAll();
    const h = ray.intersectObjects(t.objs, true)[0];
    if (h) y = h.point.y - ITEMS.bombY;
    else {   // (missed it at that spot: on top of its middle)
      ray.set(_o.set(it.x, it.y + 20, it.z), DOWN);
      const top = ray.intersectObjects(t.objs, true)[0]; if (top) { x = it.x; z = it.z; y = top.point.y - ITEMS.bombY; }
    }
  }
  const part = capture(() => placeModel(name, x, y, z, byPlayer ? Math.atan2(player.x - x, player.z - z) : 0));
  takeOut(part); for (const o of part.objs) scene.add(o);   // shown, but nothing to bump into or shoot
  it.bombPart = part; it.bombAt = { x, y, z };
  it.tick = loopStart('ticking');
}
// the flat spot on thing it (built parts t) nearest the player's chest where bomb model `name` sits whole: a grid of rays down over its
// footprint within fit.reach m of him (ITEMS.fit.grid spots a side at most). Every surface a ray meets counts, not only the first (the
// platform under the barrel): one that faces up (normal y over fit.up), with room over it for the bomb (nothing of the thing within its
// height above), that the player sees (fit.seen m over it in clear line from his eye past the thing's own meshes: not round its far
// side), and where rays at the bomb's four corners (turned to face him, or a quarter from that; fit.margin x its size) meet it within
// fit.tol m of that height. None fits whole: the nearest such surface without the corners (a narrow ledge, the bomb's ends over it). null: none
const _n = new THREE.Vector3();
const eyeRay = new THREE.Raycaster(), _d = new THREE.Vector3();
function seenBy(t, x, y, z) {
  const e = camera.position; _d.set(x - e.x, y - e.y, z - e.z); const len = _d.length(); if (len < 0.05) return true;
  eyeRay.set(e, _d.divideScalar(len)); eyeRay.near = 0; eyeRay.far = len - 0.02; eyeRay.layers.enableAll();
  return eyeRay.intersectObjects(t.objs, true).length === 0;
}
// the heights where a ray straight down at (x, z) meets thing t, highest first, each with whether it faces up
function downHits(t, x, z, y0) {
  ray.set(_o.set(x, y0, z), DOWN); ray.far = 40; ray.layers.enableAll();
  return ray.intersectObjects(t.objs, true).map(h => ({ y: h.point.y, up: !h.face || _n.copy(h.face.normal).transformDirection(h.object.matrixWorld).y >= ITEMS.fit.up }));
}
// the best spot over F.low m above his feet within his reach; none: the same anywhere on the thing; still none (all of it lower): the
// nearest surface in reach at any height, then anywhere
function bombSpot(it, t, name) {
  const F = ITEMS.fit;
  for (const [reach, low] of [[F.reach, F.low], [Infinity, F.low], [F.reach, -Infinity], [Infinity, -Infinity]]) {
    const s = bombSearch(it, t, name, reach, player.y + low);
    if (s) return s;
  }
  return null;
}
function bombSearch(it, t, name, reach, minY) {
  const F = ITEMS.fit, b = it.spot.box, P = PROPS[name], k = P ? (P.scale ?? 1) : 1, sz = P ? P.size.map(v => v * k * F.margin / 2) : [0.15, 0, 0.1];
  const tall = P ? P.size[1] * k : 0.15, y0 = it.y + 20, step = Math.max(F.minStep, Math.max(b.x1 - b.x0, b.z1 - b.z0) / F.grid), cy = player.y + 1.1;
  let best = null, bd = Infinity, loose = null, ld = Infinity;
  for (let x = b.x0 + step / 2; x < b.x1; x += step) for (let z = b.z0 + step / 2; z < b.z1; z += step) {
    if (Math.hypot(x - player.x, z - player.z) > reach) continue;   // (within his arm's reach: not across the thing)
    const hs = downHits(t, x, z, y0);
    hs.forEach((h, i) => {
      const d = Math.hypot(x - player.x, h.y - cy, z - player.z);
      if (!h.up || d >= bd || h.y > player.y + F.high || h.y < minY || (i && hs[i - 1].y < h.y + tall) || !seenBy(t, x, h.y + F.seen, z)) return;   // (no room over it: under a part)
      const a0 = Math.atan2(player.x - x, player.z - z);
      if (d < ld) { loose = { x, y: h.y, z, rot: a0 }; ld = d; }
      for (const a of [a0, a0 + Math.PI / 2]) {   // facing the player, else turned a quarter (lengthwise on a narrow part)
        const fx = Math.sin(a), fz = Math.cos(a);   // the way it faces, and its right (fz, -fx)
        const ok = [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([u, v]) => downHits(t, x + fz * sz[0] * u + fx * sz[2] * v, z - fx * sz[0] * u + fz * sz[2] * v, y0).some(c => Math.abs(c.y - h.y) <= F.tol));
        if (ok) { best = { x, y: h.y, z, rot: a }; bd = d; break; }
      }
    });
  }
  return best || loose;
}
function dropBomb(it) {
  if (it.bombPart) { for (const o of it.bombPart.objs) scene.remove(o); it.bombPart = null; }
  if (it.tick) { loopStop(it.tick); it.tick = null; }
}

// ---------------------------------------------------------------- destroyed
// a blast at the thing (the logic's explode action; a bomb going off)
export function blastAt(it) { explode(new V3(it.x, it.y + 0.5, it.z), blastOf(it)); }
// destroyed: blown up / sparking / smoking by its effect (fx false: just shown destroyed, a loaded game), then its wreck
export function destroyItem(it, fx = true) {
  if (it.state === 'destroyed' || it.state === 'taken') return;   // (gone already)
  dropBomb(it);
  it.state = 'destroyed'; it.t = 0; it.struck = false;
  const ef = effectOf(it), at = middle(it);
  if (fx && ef === 'blast') blastAt(it);
  if (fx && ef === 'sparks') { SFX.sparks(SPARKS.gain, at); sparksAt(at); }
  if (it.wreck) { removeShape(it.id); placeShape({ ...it.p, kind: 'model', model: it.wreck, mats: undefined, use: undefined, mud: undefined }); }   // (its own pictures, no mud)
  if (it.p.model && RADIO_SETS.models.includes(it.p.model)) radioDead.push({ x: it.x, z: it.z });   // no more radio chatter from it
  if (!it.wreck && ef !== 'sparks') smokes.push({ x: it.x, y: at.y, z: it.z, t: fx ? ITEMS.smokeT : 0, gap: 0 });   // no wreck: it smokes a while
  it.sparkT = rnd(SPARKS.idle.gap);   // (broken with sparks: a few more now and then, updateItems)
}

// once per frame in play (game.js): F held, bombs ticking, things hit, smoke
export function updateItems(dt) {
  const h = S.useHold;
  if (h) {
    if (!keys.KeyF || !S.interact || S.interact.item !== h.it || !canUse(h.it)) S.useHold = null;   // let go, or turned away
    else if ((h.t += dt) >= holdTime(h.it)) { S.useHold = null; useItem(h.it); }
  }
  for (const it of items) {
    if (it.struck) { it.struck = false; if (it.fragile && !it.away && it.state !== 'destroyed' && it.state !== 'taken') destroyItem(it); }   // shot or caught in a blast
    if (it.state === 'destroyed' && !it.away && effectOf(it) === 'sparks' && (it.sparkT -= dt) <= 0) {   // its wreck still sparks now and then
      it.sparkT = rnd(SPARKS.idle.gap);
      if (Math.hypot(it.x - player.x, it.z - player.z) < SPARKS.idle.near) sparkBurst(middle(it), Math.round(rnd(SPARKS.idle.n)));
    }
    if (it.state !== 'armed') continue;
    it.t -= dt;
    if (it.t <= 0) { destroyItem(it); continue; }
    if (!it.tick) it.tick = loopStart('ticking');   // (the clip had not loaded yet)
    loopSet(it.tick, ITEMS.tickGain, it.bombAt || it, it.t < ITEMS.fastT ? ITEMS.fastRate : 1);   // faster at the end
  }
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i];
    if ((s.t -= dt) <= 0) { smokes.splice(i, 1); continue; }
    if ((s.gap -= dt) <= 0) { s.gap = ITEMS.smokeGap; spawnParts(new V3(s.x, s.y, s.z), UP, M.smoke, 2, 1.2); }
  }
}
// out of play (paused, the end screen): the bombs' ticking falls silent until play goes on
export function hushItems() { for (const it of items) if (it.tick) loopSet(it.tick, 0, null); }
// the hold bar's fill 0..1 (ui/hud.js), or -1 when nothing is held
export const holdFill = () => (S.useHold ? Math.min(1, S.useHold.t / holdTime(S.useHold.it)) : -1);

// a run starts over: every thing as laid out (wrecks and taken things put back), nothing carried, no bombs
export function resetItems() {
  for (const it of items) {
    dropBomb(it);
    if ((it.state === 'destroyed' && it.wreck) || it.state === 'taken') { removeShape(it.id); placeShape(it.p); }
    it.state = startState(it); it.t = 0; it.uses = 0; it.struck = false;
  }
  held.clear(); smokes.length = 0; S.useHold = null; radioDead.length = 0; clearSparks();
}
// saved games (logic/logic.js keeps them with its own state)
export const itemsSnapshot = () => ({
  items: items.filter(it => it.state !== startState(it) || it.uses).map(it => ({ id: it.id, state: it.state, t: Math.round(it.t * 10) / 10, uses: it.uses, ...(it.bombAt ? { bomb: it.bombAt } : {}) })),
  held: [...held],
});
export function restoreItems(st) {
  resetItems();
  if (!st) return;
  for (const s of st.items || []) {
    const it = items.find(i => i.id === s.id); if (!it) continue;
    it.uses = s.uses || 0;
    if (s.state === 'destroyed') destroyItem(it, false);
    else if (s.state === 'taken') { it.state = 'taken'; removeShape(it.id); }
    else { it.state = s.state; it.t = s.t || 0; if (s.state === 'armed') { putBomb(it, false); if (s.bomb) moveBomb(it, s.bomb); } }
  }
  for (const h of st.held || []) held.add(h);
}
function moveBomb(it, at) { const d = { x: at.x - it.bombAt.x, y: at.y - it.bombAt.y, z: at.z - it.bombAt.z }; for (const o of it.bombPart.objs) o.position.set(o.position.x + d.x, o.position.y + d.y, o.position.z + d.z); it.bombAt = at; }
