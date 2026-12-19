// Shut doors of layout buildings (world/building.js makes them): a door panel hinged at one side that blocks bullets (shut or fully open), and a collision
// wall piece. F opens an unlocked one (player/interact.js 'door'): it swings open about its hinge, always the same way (the layout door's
// swing: 'in' into the building, the default, or 'out'; DOOR in core/config.js), and the wall piece is taken out at once. F on an open one swings it shut again (closeDoor: its wall piece back at once,
// not while anybody stands in the doorway); a soldier who comes to it opens it again. A level reset shuts every door. A
// swung-open (or ajar) panel blocks bodies too: a thin collision piece along it (panelSeg). A locked one says so; an objective with `unlocks: [doorId]` (objectives.js) or unlockDoor(id) opens the lock. A door's id is its
// layout shape id (`locked: true` on the door in layout.json, the editor's Locked box).
import { doors, segs, shootables, player, enemies } from '../core/state.js';
import { DOOR } from '../core/config.js';
import { sstep } from '../core/util.js';
import { segsMoved } from '../player/collide.js';

const drop = (list, x) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); };
// the panel stops rounds (and sight) wherever it stands still: shut, and swung fully open too (whoever hides behind it); not while it
// swings (the ray grid places it where it stood when it went in: world/raygrid.js)
const shoot = (d, on) => { drop(shootables, d.mesh); if (on) shootables.push(d.mesh); };

// a collision piece along a door panel as it stands now: from its hinge (mesh.position) w m along its local +x, at the height of the
// doorway's own piece `base` (its y0 / y1, if it has them)
export function panelSeg(mesh, w, base) {
  const r = mesh.rotation.y, ax = mesh.position.x, az = mesh.position.z;
  return { ...base, ax, az, bx: ax + Math.cos(r) * w, bz: az - Math.sin(r) * w, r: 0.06 };
}

// building.js: one per shut door. mesh: its panel (pivot on the hinge); seg: its collision piece (in segs); rot: the shut panel's
// rotation.y; mx, mz: the middle of the doorway; w: the panel's width; dir: the way it swings (-1 into the building, the left of the
// wall's a -> b, as an ajar door; 1 out of it)
export function addDoor(d) { doors.push({ ...d, open: false, startLocked: !!d.locked, t: 0, dir: d.dir || -1 }); return doors.at(-1); }

// opened by the player, a soldier walking through (enemies/ai.js) or the level logic: it swings its own way (d.dir) whoever opens it
export function openDoor(d) {
  if (d.open || d.locked) return;
  d.open = true; d.t = 0;
  shoot(d, false); drop(segs, d.seg);
  // the open panel's own collision piece, where it will stand once swung (it hugs the wall beside the hinge)
  const r0 = d.mesh.rotation.y; d.mesh.rotation.y = d.rot + d.dir * DOOR.openDeg * Math.PI / 180;
  d.openSeg = panelSeg(d.mesh, d.w, d.seg); d.mesh.rotation.y = r0; segs.push(d.openSeg); segsMoved();
}
// the player shuts an open door (F, player/interact.js) once it has swung fully open: it swings back over DOOR.swingT and blocks at once.
// Refused (false) while he or a living soldier stands within DOOR.clearR m of the doorway's middle
export function closeDoor(d) {
  if (!d.open || d.closing || d.t < DOOR.swingT) return false;
  const inWay = b => Math.hypot(b.x - d.mx, b.z - d.mz) < DOOR.clearR && Math.abs((b.y || 0) - (d.seg.y0 || 0)) < 2;
  if (inWay(player) || enemies.some(e => e.alive && inWay(e))) return false;
  d.closing = true; d.t = 0; shoot(d, false);
  drop(segs, d.openSeg); d.openSeg = null; segs.push(d.seg); segsMoved();
  return true;
}
export function unlockDoor(id) { for (const d of doors) if (d.id === id) d.locked = false; }

// once per frame in play (game.js): doors that are swinging open
export function updateDoors(dt) {
  for (const d of doors) {
    if (d.closing) {   // swinging shut: back on its frame, it stops bullets again
      d.t = Math.min(DOOR.swingT, d.t + dt);
      d.mesh.rotation.y = d.rot + d.dir * (1 - sstep(0, 1, d.t / DOOR.swingT)) * DOOR.openDeg * Math.PI / 180;
      if (d.t >= DOOR.swingT) { d.closing = false; d.open = false; d.mesh.rotation.y = d.rot; shoot(d, true); }
      continue;
    }
    if (!d.open || d.t >= DOOR.swingT) continue;
    d.t = Math.min(DOOR.swingT, d.t + dt);
    d.mesh.rotation.y = d.rot + d.dir * sstep(0, 1, d.t / DOOR.swingT) * DOOR.openDeg * Math.PI / 180;
    if (d.t >= DOOR.swingT) { d.mesh.updateMatrixWorld(); shoot(d, true); }   // fully open: it stops rounds where it stands
  }
}

// a run starts over: every door shut again, locks back as laid out
export function resetDoors() {
  for (const d of doors) {
    if (d.open) {
      d.mesh.rotation.y = d.rot; d.mesh.updateMatrixWorld(); shoot(d, true);
      if (!d.closing) { segs.push(d.seg); drop(segs, d.openSeg); }   // a closing one has its wall piece back already
      d.open = false; d.closing = false;
    }
    d.locked = d.startLocked;
  }
  segsMoved();
}
