// Level logic (docs/logic.md): the level's objectives (given when their `show` holds, done when their `done` holds) and its rules
// ({ id, when, do: [actions], repeat?, delay?, every?, times?, until? }), from LEVEL.objectives / LEVEL.rules (the layout's `logic`).
// Conditions are checked every LOGIC.tick s in play (cheap: a few lookups); action lists run every frame (a `wait` pauses one).
// Things are found by layout shape id or `name` (soldiers, doors, zones); a name shared by several shapes is a group. Changes to the
// world (show / hide, spawn, goto, gates) are logic/world.js; things used with F are logic/items.js.
// Bad text is reported once on the console (and by `node tools/layout.mjs <id> check`): that objective's test or that rule is left out.
import { LOGIC, LOGIC_SOUNDS } from '../core/config.js';
import { playLogicSound } from '../audio/audio.js';
import { S, say, player, doors, items } from '../core/state.js';
import { inArea, TEST } from '../core/util.js';
import { LEVEL } from '../levels/index.js';
import { pointInPoly } from '../world/layout/curve.js';
import { openDoor, closeDoor } from '../world/doors.js';
import { huntPlayer } from '../enemies/combat.js';
import { soldiers } from '../enemies/soldiers.js';
import { soldiersOf, seenThing, cameCount, gatesOf, show, hide, spawn, goto, setGate, tickWorld, resetWorld, worldSnapshot, restoreShown, restoreHidden, worldDebug } from './world.js';
import { objectives, giveObjective, completeObjective, failObjective, updateObjective, refreshObjective, setObjectiveFormat } from '../objectives.js';
import { parseCondition, parseAction, actionList, atomsOf } from './parse.js';
import { flashAt, tickFlashes, clearFlashes } from '../effects/bigflash.js';
import { shootDown, resetShootdown } from '../effects/shootdown.js';
import { flakGuns } from '../world/flakgun.js';
import { points } from '../world/layout/build.js';
import { itemsOf, held, destroyItem, blastAt, resetItems, itemsSnapshot, restoreItems } from './items.js';

export const problems = [];   // what could not be read: 'rule convoy: ...'
const flags = new Set();
const L = { t: 0, tick: 0 };   // t: s of play since the mission started (the `time` test); tick: s to the next condition check
const seqs = [];               // action lists under way: { rule, acts, i, wait }

// ---------------------------------------------------------------- finding things
const doorsOf = n => doors.filter(d => d.id === n || d.name === n);
const zonesOf = n => (LEVEL.zones || []).filter(z => z.id === n || z.name === n);

// ---------------------------------------------------------------- conditions -> functions
// a counting test's group and how many of it count: killed (soldiers down), destroyed (things blown up)
const counted = a => {
  const g = a.atom === 'killed' ? soldiersOf(a.name) : itemsOf(a.name);
  return { g, n: a.atom === 'killed' ? g.filter(e => !e.alive).length : g.filter(i => i.state === 'destroyed').length };
};
// its progress { n, of } ({n} / {of} in an objective's text)
function count(a) { const { g, n } = counted(a); return { n, of: a.need === 'all' ? g.length : Math.min(a.need, g.length) }; }
const countTest = a => { const { g, n } = counted(a); return g.length > 0 && (a.need === 'all' ? n >= g.length : n >= a.need); };
const anyItem = (a, f) => itemsOf(a.name).some(f);
const placesOf = n => [...itemsOf(n), ...(LEVEL.markers || []).filter(m => m.id === n || m.name === n)];   // where a blast can go off
const TESTS = {
  killed: countTest,
  destroyed: countTest,
  armed: a => anyItem(a, i => i.state === 'armed'),
  used: a => anyItem(a, i => i.uses > 0),
  taken: a => anyItem(a, i => i.state === 'taken'),
  on: a => anyItem(a, i => i.state === 'on'),
  has: a => held.has(a.name),
  spawned: a => { const n = cameCount(a.name); return a.need === 'all' ? n >= 1 : n >= a.need; },
  spotted: a => soldiersOf(a.name).some(e => e.alive && e.alert),
  entered: a => zonesOf(a.name).some(z => pointInPoly(player.x, player.z, z.line)),
  seen: a => seenThing(a.name),
  opened: a => doorsOf(a.name).some(d => d.open) || gatesOf(a.name).some(g => g.open),
  unlocked: a => { const g = doorsOf(a.name); return g.length > 0 && g.every(d => !d.locked); },
  done: a => objectives.some(o => o.id === a.name && o.done),
  given: a => objectives.some(o => o.id === a.name),
  failed: a => objectives.some(o => o.id === a.name && o.failed),
  flag: a => flags.has(a.name),
  finished: a => { const r = rules.find(x => x.id === a.name); return !!r && r.finished && !seqs.some(s => s.rule === r); },
  time: a => L.t >= a.num,
  _area: a => inArea(a.area, player.x, player.z),   // an old data.js objective's `enter`
};
function compile(ast) {
  if (ast.op === 'and') { const a = compile(ast.a), b = compile(ast.b); return () => a() && b(); }
  if (ast.op === 'or') { const a = compile(ast.a), b = compile(ast.b); return () => a() || b(); }
  if (ast.op === 'not') { const a = compile(ast.a); return () => !a(); }
  const f = TESTS[ast.atom]; return () => f(ast);
}
// text -> { test, ast }, or null (reported) when it cannot be read
function cond(text, where) {
  if (text == null || text === '') return null;
  try { const ast = parseCondition(String(text)); return { test: compile(ast), ast }; }
  catch (e) { problems.push(`${where}: ${e.message}`); return null; }
}

// ---------------------------------------------------------------- objectives
// per objective def: { show, done } (compiled), and the counting test that fills {n} / {of}
const objs = (LEVEL.objectives || []).map(def => {
  const where = `objective ${def.id}`;
  let show = cond(def.show, where + ' show'), done = cond(def.done, where + ' done');
  const fail = cond(def.fail, where + ' fail');   // fails it (once given) when true
  if (!def.show && def.after) show = { test: compile({ atom: 'done', name: def.after }), ast: null };
  if (!def.done && def.enter) done = { test: compile({ atom: '_area', area: def.enter }), ast: null };
  if (!def.done && def.kills != null) { const ast = { atom: 'killed', name: null, need: def.kills === 'all' ? 'all' : def.kills }; done = { test: compile(ast), ast }; }
  const counter = done && done.ast ? atomsOf(done.ast).find(a => a.atom === 'killed' || a.atom === 'destroyed') : null;
  return { def, show, done, fail, counter };
});
// {n} / {of} in an objective's text: the count of the first `killed` or `destroyed` test in its done condition
function fill(tpl, def) {
  if (!tpl || !tpl.includes('{')) return tpl;
  const o = objs.find(x => x.def === def), c = o && o.counter ? count(o.counter) : null;
  return c ? tpl.replace(/\{n\}/g, c.n).replace(/\{of\}/g, c.of) : tpl;
}
setObjectiveFormat(fill);

// ---------------------------------------------------------------- rules
const num = (v, d) => (v === undefined || v === null || v === '-' || v === '' ? d : Number(v));
export const rules = (LEVEL.rules || []).map(def => {
  const where = `rule ${def.id}`, acts = [];
  for (const t of actionList(def.do)) { try { acts.push(parseAction(String(t))); } catch (e) { problems.push(`${where} do "${t}": ${e.message}`); } }
  const when = cond(def.when, where + ' when'), until = cond(def.until, where + ' until');
  if (def.when && !when) return null;
  return { id: def.id, def, acts, when, until, delay: num(def.delay, null), every: num(def.every, null), times: num(def.times, null), repeat: !!def.repeat,
    was: false, next: null, runs: 0, finished: false };
}).filter(Boolean);
for (const p of problems) console.warn('level logic: ' + p);

function runRule(r) { r.runs++; if (r.acts.length) seqs.push({ rule: r, acts: r.acts, i: 0, wait: 0 }); }
// rule r's condition has just come true: run it now, or start its timer
function trigger(r) {
  if (r.delay !== null || r.every !== null) { r.next = L.t + (r.delay || 0); return; }
  runRule(r);
  if (!r.repeat) r.finished = true;
}
function tickRule(r) {
  if (r.finished) return;
  if (r.next !== null) {   // timer under way
    if (r.until && r.until.test()) { r.next = null; r.finished = !r.repeat; return; }
    if (L.t < r.next) return;
    runRule(r);
    if (r.every !== null && (r.times === null || r.runs < r.times)) r.next += r.every;
    else { r.next = null; r.finished = !r.repeat; }
    return;
  }
  const now = r.when ? r.when.test() : false;   // (no `when`: only `run R` starts it)
  if (now && !r.was) trigger(r);
  r.was = now;
}

// ---------------------------------------------------------------- actions
const DO = {
  give: a => giveObjective(a.name),
  complete: a => completeObjective(a.name),
  fail: a => failObjective(a.name),
  text: a => updateObjective(a.name, a.str),
  unlock: a => { for (const d of doorsOf(a.name)) d.locked = false; },
  lock: a => { for (const d of doorsOf(a.name)) d.locked = true; },
  open: a => { for (const d of doorsOf(a.name)) { d.locked = false; openDoor(d); } setGate(a.name, true); },
  close: a => { for (const d of doorsOf(a.name)) closeDoor(d); setGate(a.name, false); },
  alert: a => { for (const e of soldiersOf(a.name)) if (e.alive && !e.alert) e.wary = true; },   // on edge (ENEMY_WARY)
  attack: a => { for (const e of soldiersOf(a.name)) huntPlayer(e); },   // into the fight, knowing where the player is
  show: a => show(a.name),
  hide: a => hide(a.name),
  spawn: a => spawn(a.name, a.over, a.max),
  goto: a => goto(a.name, a.to, a.pace, a.search),
  destroy: a => { for (const it of itemsOf(a.name)) destroyItem(it); },
  explode: a => { for (const p of placesOf(a.name)) blastAt(p); },
  flash: a => { for (const p of placesOf(a.name)) flashAt(p.x, p.y || 0, p.z, p.rot ?? p.p?.rot ?? 0, a.size ?? LOGIC.flashSize); },   // (a thing's middle height: put a marker at the muzzle)
  say: a => say(a.str, a.num ?? LOGIC.sayT),
  sound: a => {   // LOGIC_SOUNDS: its level and fade-in, the action's words over them; heard from marker or thing at (else everywhere)
    const d = LOGIC_SOUNDS[a.name]; if (!d) { console.warn(`logic: no sound "${a.name}" (LOGIC_SOUNDS)`); return; }
    const p = a.at ? placesOf(a.at)[0] : null;
    const at = p ? { x: p.x, y: (p.y || 0) + 1, z: p.z } : null, gain = a.gain ?? d.gain ?? 1, fade = a.fade ?? d.fade ?? 0;
    for (const l of d.layers || [{}]) playLogicSound(a.name, gain * (l.gain ?? 1), fade, at, l.delay || 0, l.rate || 1, d.fadeOut || 0);   // layers: the clip on top of itself
  },
  wait: a => a.num,
  set: a => { flags.add(a.name); },
  clear: a => { flags.delete(a.name); },
  run: a => { const r = rules.find(x => x.id === a.name); if (r) runRule(r); },
  fade: a => { S.fadeTo = a.fade; S.fadeRate = a.num > 0 ? 1 / a.num : 1e9; return a.num; },
  end: a => endMission(!a.fail, a.str || ''),
  checkpoint: () => { if (saveCheckpoint) { saveCheckpoint(); say(LOGIC.checkpointText, LOGIC.sayT); } },
  event: a => runEvent(a.str),
};

// ---------------------------------------------------------------- custom events (event '…': docs/logic.md "Custom events")
// one-off events too special for the builder: the level's src/levels/<id>/events.js maps each event's name (the free text typed in
// the editor) to a function(api). It has no imports (the level editor and the layout tool read it to tell built from not built);
// what it needs from the game comes in api. It may return a number (the rule's list waits that many s), or a function(dt) called
// every frame until it returns true (the list waits for it; not saved: a game loaded mid-way goes on after the event).
const warned = new Set();
const EVENT_API = {
  LEVEL, S, player, flags, objectives, LOGIC,
  say: (text, s) => say(text, s ?? LOGIC.sayT),
  act: text => DO[parseAction(text).verb](parseAction(text)),   // any logic action, e.g. act("spawn convoy combat run")
  soldiers: soldiersOf, items: itemsOf, doors: doorsOf, zones: zonesOf, markers: n => (LEVEL.markers || []).filter(m => m.id === n || m.name === n),
  time: () => L.t,
  shootdown: shootdownEvent,
};
// api.shootdown({ gun, at, wreck, flag }): flak gun `gun` (a firing flak point's name or id) shoots down a fighter (effects/shootdown.js) that
// crashes at `at` (a marker, the middle of a zone, or a point; default: the wreck), where the hidden point `wreck` is shown then (moved to the
// crash spot and turned as the plane went in: its heading, nose down at its dive) and flag
// `flag` set. Returns the event's wait: done once it has crashed, or flown off (the gunner was killed or left the gun in time)
function shootdownEvent(o) {
  const gun = flakGuns.find(f => f.id === o.gun || f.name === o.gun), n = o.at || o.wreck;
  const z = zonesOf(n)[0], m = (LEVEL.markers || []).find(k => k.id === n || k.name === n), p = [...points.values()].find(q => q.id === n || q.name === n);
  const mid = k => (Math.min(...z.line.map(q => q[k])) + Math.max(...z.line.map(q => q[k]))) / 2;   // (a zone: the middle of its bounds)
  const spot = z ? { x: mid(0), z: mid(1) } : m || p;
  if (!gun || !spot) { console.warn(`logic: shootdown: no firing flak gun "${o.gun}" or no spot "${n}"`); return 0; }
  // the wreck goes in where and as the plane hit: at the crash spot, along its heading, nose down at its dive (sunk and rolled as laid out)
  const onCrash = hit => {
    if (o.wreck) { for (const q of points.values()) if (q.id === o.wreck || q.name === o.wreck) Object.assign(q, hit); show(o.wreck); }
    if (o.flag) flags.add(o.flag);
  };
  const run = shootDown(gun, spot, onCrash);
  return () => run.done;
}
function runEvent(name) {
  const f = (LEVEL.events || {})[name];
  if (typeof f === 'function') return f(EVENT_API);
  if (!warned.has(name)) { warned.add(name); console.warn(`logic: event "${name}" is not built yet (src/levels/${LEVEL.id}/events.js)`); }
  if (TEST) say(`[event "${name}": not built yet]`, 3);
}
// the checkpoint action's save (save.js sets it: save.js imports this module, so not the other way round)
let saveCheckpoint = null;
export function setCheckpoint(f) { saveCheckpoint = f; }
// whether flag f is set (the air raid's: effects/raid.js)
export const flagOn = f => flags.has(f);
// the mission is over: 'end' screen (ui/hud.js), a click goes on (session.js start)
function endMission(won, why) {
  S.state = 'end'; S.endWon = won; S.endMsg = why; S.deadT = 0; S.fireHeld = S.adsHeld = false;
  if (document.exitPointerLock) document.exitPointerLock();
}
function tickSeqs(dt) {
  for (const s of seqs.slice()) {
    if (s.wait > 0) { s.wait -= dt; if (s.wait > 0) continue; }
    if (s.until) { if (S.state !== 'play' || !s.until(dt)) continue; s.until = null; }   // a custom event still under way
    while (s.i < s.acts.length && S.state === 'play') {
      const w = DO[s.acts[s.i++].verb](s.acts[s.i - 1]);
      if (typeof w === 'number' && w > 0) { s.wait = w; break; }
      if (typeof w === 'function') { s.until = w; break; }
    }
    if (s.i >= s.acts.length && s.wait <= 0 && !s.until) seqs.splice(seqs.indexOf(s), 1);
  }
}

// ---------------------------------------------------------------- ?after= (the level editor's Play here "Start after")
// objectives and rules (by id) treated as already done when a run starts, to test a later part of a mission: each objective
// completed, each rule's actions run at once (its waits, fades and an end skipped) and the rule finished. What follows from them
// (rules waiting on done X) then happens as in play. Applied on the run's first frame in play (after the soldiers' reset)
const AFTER = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('after') || '').split(',').filter(Boolean);
function startAfter() {
  for (const id of AFTER) {
    if (objs.some(o => o.def.id === id)) completeObjective(id);
    const r = rules.find(x => x.id === id); if (!r) continue;
    for (const a of r.acts) if (!['wait', 'fade', 'end', 'checkpoint'].includes(a.verb)) DO[a.verb](a);
    r.runs++; r.finished = !r.repeat; r.was = true;
  }
}

// ---------------------------------------------------------------- the loop
function check() {
  for (let pass = 0; pass < 4; pass++) {   // a few passes, so a chain (objective done -> next given -> a rule) settles at once
    const before = stamp();
    for (const o of objs) {
      const given = objectives.find(x => x.id === o.def.id);
      if (!given) { if (o.show && o.show.test()) giveObjective(o.def.id); continue; }
      if (given.done || given.failed) continue;
      if (o.fail && o.fail.test()) { failObjective(o.def.id); continue; }
      if (o.counter) refreshObjective(given);   // {n} / {of} first, so it is ticked off reading 2/2
      if (o.done && o.done.test()) completeObjective(o.def.id);
    }
    for (const r of rules) tickRule(r);
    if (stamp() === before) break;
  }
}
const stamp = () => objectives.map(o => o.id + (o.done ? '+' : o.failed ? '-' : '')).join() + '|' + rules.map(r => r.runs + (r.finished ? '+' : '')).join() + '|' + [...flags].join();

// once per frame in play (game.js)
export function updateLogic(dt) {
  if (L.after) { L.after = false; startAfter(); }
  L.t += dt;
  tickSeqs(dt);
  tickFlashes(dt);
  if ((L.tick -= dt) > 0) return;
  L.tick = LOGIC.tick;
  tickWorld(L.t);
  check();
}
// the screen fade (fade action): per frame in play and on the end screen
export function updateFade(dt) {
  if (S.fade === S.fadeTo) return;
  const d = (S.fadeRate || 1) * dt;
  S.fade = S.fade < S.fadeTo ? Math.min(S.fadeTo, S.fade + d) : Math.max(S.fadeTo, S.fade - d);
}

// a run starts over (session.js): nothing fired, no flags, the screen clear; objective texts filled in quietly
export function resetLogic() {
  flags.clear(); seqs.length = 0; L.t = 0; L.tick = 0; L.after = AFTER.length > 0;
  for (const r of rules) Object.assign(r, { was: false, next: null, runs: 0, finished: false });
  S.fade = S.fadeTo = 0;
  clearFlashes();
  resetShootdown();   // no fighter in the air, no burning wreck (effects/shootdown.js)
  resetItems();   // things used with F as laid out (logic/items.js)
  resetWorld();   // hidden things out again, gates as they start (logic/world.js)
  fillTexts();
}
const fillTexts = () => { for (const o of objectives) if (!o.done) o.text = fill(o.tpl, o.def); };   // (a done one keeps its last count)

// saved games (save.js)
export function logicSnapshot() {
  return { t: Math.round(L.t * 10) / 10, flags: [...flags], fade: S.fadeTo || 0,
    rules: Object.fromEntries(rules.map(r => [r.id, { was: r.was, next: r.next, runs: r.runs, finished: r.finished }])),
    seqs: seqs.map(s => ({ rule: s.rule.id, i: s.i, wait: Math.round(s.wait * 10) / 10 })), items: itemsSnapshot(), world: worldSnapshot() };
}
export function restoreLogic(st) {
  resetLogic(); L.after = false;   // (a loaded game: as saved, no ?after)
  restoreShown(st && st.world); restoreItems(st && st.items); restoreHidden(st && st.world); fillTexts();
  if (!st) {   // a save from before the logic: what is done already counts as having happened (no rule fires for it again)
    for (const r of rules) r.was = r.when ? r.when.test() : false;
    return;
  }
  L.t = st.t || 0; for (const f of st.flags || []) flags.add(f);
  S.fade = S.fadeTo = st.fade || 0;
  for (const r of rules) Object.assign(r, (st.rules || {})[r.id] || {});
  for (const s of st.seqs || []) { const r = rules.find(x => x.id === s.rule); if (r) seqs.push({ rule: r, acts: r.acts, i: s.i, wait: s.wait }); }
}

// ?test: __g.logic() — what the logic stands at; __g.rule(id) runs a rule's actions now
export function logicDebug() {
  return {
    t: Math.round(L.t * 10) / 10, flags: [...flags], problems: problems.slice(),
    objectives: objs.map(o => { const g = objectives.find(x => x.id === o.def.id); return `${o.def.id}: ${g ? (g.done ? 'done' : g.failed ? 'failed' : 'given') : 'not given'}${g ? ' "' + g.text + '"' : ''}`; }),
    rules: rules.map(r => `${r.id}: ${r.finished ? 'finished' : r.next !== null ? `timer, next in ${Math.max(0, r.next - L.t).toFixed(1)} s` : 'waiting'}, ran ${r.runs}x${seqs.some(s => s.rule === r) ? ', running' : ''}`),
    doors: doors.filter(d => d.name).map(d => `${d.name} (${d.id}): ${d.locked ? 'locked' : d.open ? 'open' : 'shut'}`),
    soldiers: [...new Set(soldiers.filter(e => e.name).map(e => e.name))].map(n => { const g = soldiersOf(n), c = g.filter(e => e.copyOf !== null).length; return `${n}: ${g.filter(e => e.alive).length}/${g.length} alive${c ? ` (${c} spawned)` : ''}${g.length ? '' : ' (not in yet)'}`; }),
    ...worldDebug(),
    zones: (LEVEL.zones || []).map(z => `${z.name || z.id}${pointInPoly(player.x, player.z, z.line) ? ' (player inside)' : ''}`),
    items: items.map(it => `${it.name || it.id} (${it.id} ${it.use}): ${it.state}${it.state === 'armed' ? ` ${it.t.toFixed(1)} s` : ''}`),
    held: [...held],
  };
}
export function runRuleNow(id) { const r = rules.find(x => x.id === id); if (!r) return `no rule ${id}`; runRule(r); return `ran ${id}`; }
