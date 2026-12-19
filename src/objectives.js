// Mission objectives: the list the player has been given and its on-screen popup. WHEN one is given or done is the level logic's
// business (logic/logic.js, docs/logic.md): an objective is { id, text, show?, done? } from the layout's `logic.objectives` (after
// the level's data.js `objectives`). Older data.js fields still work: `after: id` (= show "done id"), `enter: {x0, x1, z0, z1}` (done
// when the player steps in; a missing side is open), `kills: 'all' | n`, `unlocks: [doorId]` (doors unlocked when it is done).
// One with no `show` (or `after`) is given at the start. Text may hold {n} / {of}: the count in its done condition (logic.js fills them).
// On screen (ui/hud.js drawObjectivePopup): the list comes up on the left when the mission starts and again whenever an objective is
// given, done or reworded (those rows highlighted), then fades out. The pause menu shows it on the left too. No sound.
import { OBJECTIVES } from './core/config.js';
import { LEVEL } from './levels/index.js';
import { unlockDoor } from './world/doors.js';

export const objectives = [];   // { id, text, tpl, def, done, failed }: what the player has been given so far, in order (tpl: text before {n}/{of})
// the on-screen list: t counts down while it shows (from OBJECTIVES.popupTime); wait = delay before it comes up;
// changed = ids of the rows that changed since it last showed; kind 'start' | 'update'
export const popup = { t: 0, wait: 0, kind: '', changed: new Set() };

// how {n} / {of} in a text become numbers (logic.js sets it): (tpl, def) -> text
let format = tpl => tpl;
export function setObjectiveFormat(f) { format = f; }
export const objectiveDef = id => (LEVEL.objectives || []).find(d => d.id === id);
export const startsGiven = d => !d.show && !d.after;

function notify(id) {
  const showing = popup.t > 0 && popup.wait <= 0;
  popup.kind = 'update'; popup.changed.add(id);
  // already up: stay fully shown for the whole time again without fading back in; otherwise come up
  popup.t = showing ? Math.max(popup.t, OBJECTIVES.popupTime - OBJECTIVES.popupFade) : OBJECTIVES.popupTime;
}
function reveal(def, tell) {
  if (objectives.some(o => o.id === def.id)) return;
  objectives.push({ id: def.id, tpl: def.text, text: format(def.text, def), def, done: false, failed: false });
  if (tell) notify(def.id);
}

// a run starts over: the level's first objectives, nothing on screen
export function resetObjectives() {
  objectives.length = 0;
  popup.t = popup.wait = 0; popup.kind = ''; popup.changed.clear();
  for (const d of LEVEL.objectives || []) if (startsGiven(d)) reveal(d, false);
}
// the mission starts (a fresh run): the list comes up on the left, then fades out
export function startObjectives() {
  if (!objectives.length) return;
  popup.kind = 'start'; popup.changed.clear();
  popup.wait = OBJECTIVES.popupDelay; popup.t = OBJECTIVES.popupTime;
}
// puts objective id on the list (the logic: its show condition, or a give action); false when the level has none by that id
export function giveObjective(id) {
  const d = objectiveDef(id); if (!d) return false;
  reveal(d, true); return true;
}
// ticks it (given first, if it was not yet)
export function completeObjective(id) {
  if (!objectives.some(o => o.id === id) && !giveObjective(id)) return;
  const o = objectives.find(x => x.id === id);
  if (o.done || o.failed) return;   // (a failed one stays failed)
  o.done = true; notify(id);
  for (const d of o.def.unlocks || []) unlockDoor(d);   // `unlocks: [doorId]`: the locked doors it opens
}
// fails it (given first, if it was not yet): struck out in red on the list, and it can no longer be done (the logic: its fail
// condition, or a fail action). A done one stays done
export function failObjective(id) {
  if (!objectives.some(o => o.id === id) && !giveObjective(id)) return;
  const o = objectives.find(x => x.id === id);
  if (o.done || o.failed) return;
  o.failed = true; notify(id);
}
// a loaded game (save.js): the objectives given so far, as saved ({ id, text, tpl, done, failed }); ones the level no longer has are dropped
export function restoreObjectives(list) {
  objectives.length = 0;
  for (const s of list || []) {
    const def = objectiveDef(s.id);
    if (def) objectives.push({ id: s.id, tpl: s.tpl ?? s.text, text: s.text, def, done: !!s.done, failed: !!s.failed });
  }
}
// rewords it (the text may hold {n} / {of})
export function updateObjective(id, tpl) {
  const o = objectives.find(x => x.id === id);
  if (!o) return;
  o.tpl = tpl; refreshObjective(o);
}
// its text again from its template (a count changed): told on screen when it reads differently
export function refreshObjective(o) {
  const text = format(o.tpl, o.def);
  if (text !== o.text) { o.text = text; notify(o.id); }
}

export function updateObjectives(dt) {
  if (popup.wait > 0) { popup.wait -= dt; return; }
  if (popup.t > 0) {
    popup.t -= dt;
    if (popup.t <= 0) { popup.t = 0; popup.kind = ''; popup.changed.clear(); }
  }
}
// how visible the on-screen list is (0..1): fades in and out over popupFade
export function popupAlpha() {
  if (popup.t <= 0 || popup.wait > 0) return 0;
  const f = OBJECTIVES.popupFade;
  return Math.max(0, Math.min(1, (OBJECTIVES.popupTime - popup.t) / f, popup.t / f));
}
resetObjectives();
