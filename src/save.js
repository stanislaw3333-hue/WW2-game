// Saved games: SAVE.slots slots in localStorage (SAVE.key; the exe keeps its localStorage between runs). A slot is
//   { level, name, at (ms), state } where state is a snapshot of the run: the player, his weapons, every soldier (alive where he
//   stands, or dead where he fell), the objectives, the level logic's state, the health pickups taken and the kill count.
// Saving: at a typewriter in the level (player/interact.js) the save paper opens over the pause screen (ui/menu.js 'save').
// Loading: the main menu's Missions > Load game (ui/menu.js); a save of another level reloads the page with it first. Dying goes
// back to the level's latest save (session.js start).
import { SAVE } from './core/config.js';
import { S, player, doors } from './core/state.js';
import { openDoor } from './world/doors.js';
import { LEVEL } from './levels/index.js';
import { WEAPONS, gun, setWeapon } from './weapons/guns.js';
import { resetEnemy, refreshEnemyParts, poseEnemy, soldiers, spawnCopy, bringIn, sendOut } from './enemies/soldiers.js';
import { startDeath, tickDeath } from './enemies/death.js';
import { knockHelmet, landHelmet } from './enemies/helmet.js';
import { seekAt } from './enemies/route.js';
import { objectives, restoreObjectives } from './objectives.js';
import { logicSnapshot, restoreLogic, setCheckpoint } from './logic/logic.js';
import { pickups, takePickup } from './world/pickups.js';
import { mgSnapshot, restoreMG } from './player/mg.js';
import { flakGuns } from './world/flakgun.js';
import { hushSfx } from './audio/audio.js';
import { stopTypewriter } from './ui/typewriter.js';

export function readSaves() {
  let list = [];
  try { list = JSON.parse(window.localStorage.getItem(SAVE.key) || '[]'); } catch { /* none, or unreadable */ }
  if (!Array.isArray(list)) list = [];
  return Array.from({ length: SAVE.slots }, (_, i) => list[i] || null);
}
// the level logic's checkpoint (the checkpoint action): one per level, kept apart from the slots (SAVE.key + '.auto'), not in
// the load menu; dying goes back to it when it is newer than the level's latest slot. A fresh run of the level drops it
const autoKey = level => SAVE.key + '.auto.' + level;
function readAuto(level) { try { return JSON.parse(window.localStorage.getItem(autoKey(level)) || 'null'); } catch { return null; } }
export function clearCheckpoint(level) { try { window.localStorage.removeItem(autoKey(level)); } catch { /* private window */ } }
export function checkpoint() {
  try { window.localStorage.setItem(autoKey(LEVEL.id), JSON.stringify({ level: LEVEL.id, name: LEVEL.name, at: Date.now(), auto: true, state: snapshot() })); } catch { /* full */ }
}
setCheckpoint(checkpoint);
// this level's most recent save (any slot, or its checkpoint), or null
export function lastSave(level) {
  let best = readAuto(level);
  for (const s of readSaves()) if (s && s.level === level && (!best || s.at > best.at)) best = s;
  return best;
}
// the slot's line on the paper: "3. Night Raid  23.11.26 14:05", or "3. (empty)"
export function slotLabel(s, i) {
  if (!s) return (i + 1) + '. (empty)';
  const d = new Date(s.at), p = n => String(n).padStart(2, '0');
  return `${i + 1}. ${s.name}  ${p(d.getDate())}.${p(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const r2 = v => Math.round(v * 100) / 100;
function snapshot() {
  return {
    player: { x: r2(player.x), y: r2(player.y), z: r2(player.z), yaw: r2(player.yaw), pitch: r2(player.pitch), hp: player.hp },
    // (saved on a machine gun's bipod, e.g. a checkpoint: what he carries of that gun and what he held before it, player/mg.js)
    weapons: WEAPONS.map(w => ({ id: w.id, ...(S.mg && w.id === S.mg.def.weapon ? S.mg.saved : { owned: w.owned !== false, ammo: w.ammo, reserve: w.reserve, ...(w.dropped ? { dropped: true } : {}) }) })),
    weapon: S.mg ? S.mg.prevW : gun.w,
    // every soldier built (enemies/soldiers.js soldiers: hidden ones and the level logic's copies too, by index); the logic's: in or
    // out of the world, a copy's template and spawn words, his route under way, a patrol or guard spot a route's end gave him, alerted
    enemies: soldiers.map(e => ({ alive: e.alive, x: r2(e.x), z: r2(e.z), y: r2(e.y || 0), yaw: r2(e.yaw), hp: e.hp, drop: e.drop, nade: e.dropNades || 0, gun: !e.gunLoose || e.rifle.visible, ...(e.helmLoose ? { helm: 0 } : {}),
      ...(e.out ? { out: e.cleared ? 'cleared' : true } : {}), ...(e.copyOf !== null ? { copy: { of: e.copyOf, over: e.over } } : {}),
      ...(e.route ? { route: e.route } : {}), ...(e.patrol !== e.basePatrol ? { patrol: e.patrol } : {}), ...(e.holdYaw !== null ? { hold: r2(e.holdYaw) } : {}),
      ...(e.seek ? { seek: { x: r2(e.seek.x), z: r2(e.seek.z), y: r2(e.seek.y) } } : {}),
      ...((e.copyOf !== null || (e.def && e.def.hidden) || e.basePlan.combat) && (e.alert || e.wantAlert) ? { hunt: true } : {}), ...(e.wary ? { wary: 1 } : {}) })),
    objectives: objectives.map(o => ({ id: o.id, text: o.text, tpl: o.tpl, done: o.done, ...(o.failed ? { failed: true } : {}) })),
    logic: logicSnapshot(),   // flags, rules fired, timers, action lists under way (logic/logic.js)
    doors: doors.map(d => (d.locked ? 'L' : '') + (d.open && !d.closing ? 'O' : '')),   // locked / open (the logic unlocks and opens them)
    pickups: pickups.map(p => p.taken),
    mgs: mgSnapshot(),   // the machine guns taken away (world/mg.js)
    flakShot: flakGuns.filter(f => f.shot).map(f => f.id),   // flak guns that have fired at the level's plane (effects/shootdown.js)
    kills: S.kills, courtyard: !!S.courtyardReached,
  };
}

// true when it was written
export function saveGame(i) {
  const list = readSaves();
  list[i] = { level: LEVEL.id, name: LEVEL.name, at: Date.now(), state: snapshot() };
  try { window.localStorage.setItem(SAVE.key, JSON.stringify(list)); return true; } catch { return false; }
}

// puts the run in the state of `st` (a mission has just started fresh: session.js start)
export function restore(st) {
  stopTypewriter();   // the location line belongs to the mission's beginning only, not to a loaded save
  const P = st.player;
  Object.assign(player, { x: P.x, y: P.y, z: P.z, yaw: P.yaw, pitch: P.pitch, hp: P.hp, vy: 0, air: false, hurt: 0 });
  for (const sw of st.weapons) {
    const w = WEAPONS.find(x => x.id === sw.id);
    if (w) Object.assign(w, { owned: sw.owned, ammo: sw.ammo, reserve: sw.reserve, dropped: !!sw.dropped });
  }
  setWeapon(WEAPONS[st.weapon] && WEAPONS[st.weapon].owned ? st.weapon : Math.max(0, WEAPONS.findIndex(w => w.owned)));
  hushSfx(true);   // the bodies fall and their guns land silently
  st.enemies.forEach((se, i) => { if (se.copy && i === soldiers.length && soldiers[se.copy.of]) spawnCopy(soldiers[se.copy.of], se.copy.over); });   // the logic's copies again, in order
  const outs = !!(st.logic && st.logic.world);   // a save that knows who is out of the world (older ones: as laid out)
  st.enemies.forEach((se, i) => {
    const e = soldiers[i];
    if (!e) return;
    resetEnemy(e);
    if (!outs && e.out) return;
    if (se.out) { if (se.out === 'cleared') { e.alive = false; e.hp = 0; } sendOut(e, se.out === 'cleared'); return; }   // out of the world (a cleared body: still killed)
    bringIn(e);
    if (outs) { e.route = se.route || null; if ('patrol' in se) e.patrol = se.patrol; e.holdYaw = se.hold ?? null; e.wantAlert = !!se.hunt; if (se.seek) seekAt(e, se.seek.x, se.seek.z, se.seek.y); else e.seek = null; }   // (older saves: as laid out)
    if (se.wary) e.wary = true;   // on edge (the alert action, or his plan)
    Object.assign(e, { x: se.x, z: se.z, y: se.y || 0, vy: 0, yaw: se.yaw, hp: se.hp });   // (y: his floor; older saves: the ground)
    e.g.position.set(e.x, e.y, e.z); e.g.rotation.y = e.yaw;
    // his helmet was knocked off: lying on the floor behind him
    if ('helm' in se) { poseEnemy(e); e.hitX = -Math.sin(e.yaw); e.hitZ = -Math.cos(e.yaw); knockHelmet(e); landHelmet(e); }
    if (se.alive) return;
    // dead: down where he fell (a fall picked again), laid out at once, his ammo (and gun, unless taken) by him
    poseEnemy(e);
    e.alive = false; e.flash = 0; e.flashM.visible = false; e.drop = se.drop; e.dropNades = se.nade || 0;
    startDeath(e); e.thud = true;
    for (let n = 0; n < 240; n++) tickDeath(e, 1 / 60, 999);
    if (!se.gun) e.rifle.visible = false;
  });
  hushSfx(false);
  refreshEnemyParts();
  restoreObjectives(st.objectives);
  restoreLogic(st.logic);
  if (st.doors) doors.forEach((d, i) => { const s = st.doors[i]; if (s == null) return; d.locked = s.includes('L'); if (s.includes('O') && !d.locked) openDoor(d); });
  pickups.forEach((p, i) => { if (st.pickups[i]) takePickup(p); });
  restoreMG(st.mgs);
  for (const f of flakGuns) if ((st.flakShot || []).includes(f.id)) f.shot = true;   // (a shoot-down's gun that has fired: its crew free to leave)
  S.kills = st.kills; S.courtyardReached = st.courtyard;
}
