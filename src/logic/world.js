// The level logic's changes to the world (docs/logic.md): layout points that start hidden (`hidden: true`) and come in with `show`
// (or go with `hide`), soldiers shown, hidden, spawned as fresh copies (waves) or sent to a marker (`goto`), hand-built gates opened
// and closed by name (gates in core/state.js), and spawned soldiers' bodies cleared away after a while. Restart puts it all back
// as laid out; saved games keep it (logic/logic.js snapshot).
import { LOGIC, LOGIC_SEEN, DOOR, ENEMY } from '../core/config.js';
import { V3 } from '../core/util.js';
import { player, enemies, items, gates } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { points, built, placeShape, removeShape, pointY } from '../world/layout/build.js';
import { camera } from '../render/renderer.js';
import { clearLine } from '../enemies/sight.js';
import { soldiers, spawnCopy, bringIn, sendOut } from '../enemies/soldiers.js';
import { setRoute } from '../enemies/route.js';
import { SFX } from '../audio/audio.js';

const is = (o, n) => o.sid === n || o.id === n || o.name === n;
// soldiers named n (or every one: n null) that are in the world, or were and died (bodies cleared away still count as killed)
export const soldiersOf = n => soldiers.filter(e => (n === null || is(e, n)) && (!e.out || e.cleared));
// soldiers n as placed (the templates a spawn copies; shown by show)
const placedOf = n => soldiers.filter(e => e.copyOf === null && is(e, n));
// how many soldiers n have come into the world so far (the spawned test)
export const cameCount = n => soldiers.filter(e => is(e, n) && e.came).length;
export const gatesOf = n => gates.filter(g => g.name === n);
// layout points named n other than soldiers (props, models, vehicles, things used with F)
const pointsOf = n => [...points.values()].filter(p => p.kind !== 'enemy' && is(p, n));
const vis = new Map();   // point id -> shown now, for points the logic has shown or hidden (else: as laid out, !p.hidden)
const shownNow = p => (vis.has(p.id) ? vis.get(p.id) : !p.hidden);

// a point into the world (as placed; a thing taken stays carried) or out of it; its item (used with F) goes with it (it.away)
function setPoint(p, on) {
  vis.set(p.id, on);
  const it = items.find(i => i.id === p.id);
  if (on) { if (!built.has(p.id) && !(it && it.state === 'taken')) placeShape(p); const i2 = items.find(i => i.id === p.id); if (i2) i2.away = false; }
  else { removeShape(p.id); if (it) it.away = true; }
}

// ---------------------------------------------------------------- tests
// `seen X`: a point or soldier named X is in the world, within LOGIC_SEEN.range m of the player's eye, at most cone degrees off the middle
// of his view, and nothing shootable stands between (the last 2 m before it left out: its own meshes)
const look = new V3();
export function seenThing(n) {
  const R = LOGIC_SEEN, c = Math.cos(R.cone * Math.PI / 180), e = camera.position;
  camera.getWorldDirection(look);
  const spots = [...pointsOf(n).filter(p => built.has(p.id)).map(p => ({ x: p.x, y: pointY(p) + R.h, z: p.z })),
    ...soldiersOf(n).filter(s => s.alive && !s.out).map(s => ({ x: s.x, y: (s.y || 0) + R.h, z: s.z }))];
  return spots.some(p => {
    const dx = p.x - e.x, dy = p.y - e.y, dz = p.z - e.z, d = Math.hypot(dx, dy, dz);
    if (d > R.range || d < 0.5 || (dx * look.x + dy * look.y + dz * look.z) / d < c) return false;
    const k = Math.max(0, d - 2) / d;
    return clearLine(e.x, e.y, e.z, e.x + dx * k, e.y + dy * k, e.z + dz * k);
  });
}

// ---------------------------------------------------------------- actions (logic/logic.js DO)
export function show(n) {
  for (const p of pointsOf(n)) if (!shownNow(p)) setPoint(p, true);
  for (const e of placedOf(n)) if (e.out && !e.cleared) bringIn(e);
}
export function hide(n) {
  for (const p of pointsOf(n)) if (shownNow(p)) setPoint(p, false);
  for (const e of soldiers) if (is(e, n) && !e.out) sendOut(e);
}
// a fresh copy of each placed soldier n (with the spawn's words over his own plan); max: none while that many of n are alive
export function spawn(n, over, max) {
  if (max !== null && enemies.filter(e => e.alive && is(e, n)).length >= max) return;
  for (const t of placedOf(n)) spawnCopy(t, over);
}
// soldiers n (alive, in the world) run or walk to marker m and stay there (search: look for the player round it, enemies/route.js);
// alerted, they fight once there
export function goto(n, m, pace, search) {
  const mk = (LEVEL.markers || []).find(k => k.id === m || k.name === m); if (!mk) return;
  let k = 0;   // the first on the marker, the others round it (a spiral, ENEMY.gotoSpread apart)
  for (const e of enemies) {
    if (!e.alive || !is(e, n)) continue;
    const r = ENEMY.gotoSpread * Math.sqrt(k), a = k++ * 2.4;
    setRoute(e, [[mk.x + Math.sin(a) * r, mk.z + Math.cos(a) * r, mk.y]], { pace, atEnd: search ? 'search' : 'hold', stick: true });
  }
}
export function setGate(n, open) {
  for (const g of gatesOf(n)) if (g.open !== open) { g.set(open); const at = { x: g.x, z: g.z }; if (open) SFX.doorOpen(DOOR.gain, at); else SFX.doorClose(DOOR.closeGain, at); }
}

// every LOGIC.tick s (logic/logic.js): a spawned copy's body is cleared away LOGIC.bodyT s after he died, once the player is far from it
export function tickWorld(t) {
  for (const e of enemies) {
    if (e.alive || e.copyOf === null) continue;
    if (e.clearAt === null) e.clearAt = t + LOGIC.bodyT;
    else if (t >= e.clearAt && Math.hypot(e.x - player.x, e.z - player.z) > LOGIC.bodyFar) sendOut(e, true);
  }
}

// a run starts over (after logic/items.js resetItems: that may have put hidden things back): points and gates as laid out
// (soldiers: enemies/soldiers.js resetSoldiers)
export function resetWorld() {
  for (const p of points.values()) {
    if (p.kind === 'enemy' || (!p.hidden && !vis.has(p.id))) continue;
    if (p.hidden) { removeShape(p.id); const it = items.find(i => i.id === p.id); if (it) it.away = true; }
    else { if (!built.has(p.id)) placeShape(p); const it = items.find(i => i.id === p.id); if (it) it.away = false; }
  }
  vis.clear();
  for (const g of gates) { const d = (LEVEL.gates || []).find(x => x.name === g.name); if (d && g.open !== d.open) g.set(d.open); }
}
// saved games: points shown or hidden by the logic, gates
export const worldSnapshot = () => ({ vis: Object.fromEntries(vis), gates: Object.fromEntries(gates.map(g => [g.name, g.open])) });
// shown before the things used with F are put back as they were (a hidden thing must be in the world to be restored), hidden after
export function restoreShown(st) {
  if (!st) return;
  for (const [id, on] of Object.entries(st.vis || {})) { const p = points.get(id); if (p && on) setPoint(p, true); }
  for (const g of gates) if (st.gates && g.name in st.gates && g.open !== st.gates[g.name]) g.set(st.gates[g.name]);
}
export function restoreHidden(st) {
  if (!st) return;
  for (const [id, on] of Object.entries(st.vis || {})) { const p = points.get(id); if (p && !on) setPoint(p, false); }
}
// ?test: __g.logic() lines
export const worldDebug = () => ({
  hidden: [...points.values()].filter(p => p.kind !== 'enemy' && (p.hidden || vis.has(p.id))).map(p => `${p.name || p.id} (${p.id}): ${shownNow(p) ? 'shown' : 'hidden'}`),
  gates: gates.map(g => `${g.name}: ${g.open ? 'open' : 'shut'}`),
});
