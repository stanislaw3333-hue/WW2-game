// Using things with F (INTERACT in core/config.js; the layout registers them in `interactables`): the nearest one within reach and in
// front of the player is S.interact, its prompt shows at the bottom of the screen (ui/hud.js), and F uses it (player/input.js).
// A typewriter (action 'save') opens the save paper over the pause screen (ui/menu.js 'save', save.js). A thing with a footprint
// (`box`: the level logic's items, logic/items.js) is reached from anywhere along its edge, not only its middle.
import { INTERACT, DOOR } from '../core/config.js';
import { S, player, interactables } from '../core/state.js';
import { clamp } from '../core/util.js';
import { openDoor, closeDoor } from '../world/doors.js';
import { SFX } from '../audio/audio.js';
import { canUse, itemPrompt, pressItem, held } from '../logic/items.js';
import { MG } from '../core/config.js';
import { pressMG, behindMG } from './mg.js';

// once per frame in play
export function updateInteract() {
  if (S.mg) { S.interact = S.mg.spot; S.interact.prompt = MG.promptOn; return; }   // on a machine gun: F gets off it (player/mg.js)
  let best = null, bd = Infinity;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);   // the way he looks, flat
  for (const it of interactables) {
    if (it.item && !canUse(it.item)) continue;   // a thing already used, taken or blown up
    if (it.mg && (it.mg.taken || (it.mg.user && it.mg.user.mgOn) || !behindMG(it.mg))) continue;   // a machine gun taken away, a soldier on it (enemies/mgman.js), or he is not behind it
    // the nearest spot of it: its middle, or with a footprint the nearest point of that (reach m from its edge)
    const b = it.box, tx = b ? clamp(player.x, b.x0, b.x1) : it.x, tz = b ? clamp(player.z, b.z0, b.z1) : it.z;
    const dx = tx - player.x, dz = tz - player.z, d = Math.hypot(dx, dz);
    const near = d <= INTERACT.radius && (!b || d <= it.reach || Math.hypot(it.x - player.x, it.z - player.z) <= INTERACT.radius);   // (a small thing: as close as any)
    if (!near || d >= bd || it.y - player.y > INTERACT.up || player.y - it.y > INTERACT.down || (it.door && (it.door.closing || (it.door.open && it.door.t < DOOR.swingT)))) continue;   // a door still swinging: nothing to do yet
    if (d > 0.3 && (dx * fx + dz * fz) / d < INTERACT.facing) continue;   // behind him (inside a footprint: any way)
    best = it; bd = d;
  }
  if (best && best.item) best.prompt = itemPrompt(best.item);
  if (best && best.mg) best.prompt = MG.prompt;
  S.interact = best;
}

let lockedAt = -99;   // s: when a locked door was last tried (its rattle is not repeated within DOOR.lockedGap)

// F pressed in play
export function useInteract() {
  const it = S.interact;
  if (!it) return;
  if (it.action === 'door') {
    const at = { x: it.door.mx, z: it.door.mz };   // (its sounds come from the door: SOUND_FALL)
    if (it.door.locked && it.door.needs && held.has(it.door.needs)) it.door.locked = false;   // the key (a thing taken) opens it
    if (it.door.locked) {   // tried: only now does it say it is locked
      const now = performance.now() / 1000;
      it.door.lockedUntil = now + DOOR.lockedT;   // its prompt reads 'Locked' till then (world/building.js)
      if (now - lockedAt > DOOR.lockedGap) { SFX.doorLocked(DOOR.lockedGain, at); lockedAt = now; }
    } else if (!it.door.open) { SFX.doorOpen(DOOR.gain, at); openDoor(it.door); }
    else if (closeDoor(it.door)) SFX.doorClose(DOOR.closeGain, at);   // an open one swings shut (not with anybody in the doorway)
  }
  else if (it.action === 'item') pressItem(it.item);
  else if (it.action === 'mg') pressMG(it.mg);   // tap: on or off it; hold: take it (player/mg.js)
  else if (it.action === 'save') {
    S.state = 'pause'; S.pauseMenu = 'save'; S.menuSel = 0; S.fireHeld = S.adsHeld = false;
    if (document.exitPointerLock) document.exitPointerLock();
  }
}
