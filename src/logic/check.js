// Level logic checks (docs/logic.md §6): what is wrong with a layout's objectives, rules and logic fields on shapes. Shared by
// `node tools/layout.mjs <id> check` and the level editor's Logic tab (tools/editor/logic.js), so both report the same problems.
// No game imports: only the logic reader (parse.js).
import { ATOMS, ACTIONS, atomsOf, parseCondition, parseAction, actionList } from './parse.js';

// what each kind of name in a condition or action must be, as a word for messages
export const WHAT = { door: 'shut door or gate', item: 'thing with use', carry: 'thing with use take', place: 'thing with use or marker', shape: 'point', route: 'route line', sound: 'sound (LOGIC_SOUNDS in core/config/logic.js)' };

// every name of each kind in a layout: shape ids and names (soldiers, zones, doors…), objective and rule ids.
// shapes: the layout's shapes; extra: { gates: [names], objectives: [ids] } from a hand-built level's data.js, sounds: [the LOGIC_SOUNDS
// names] (left out: any sound name passes)
export function logicRefs(L, shapes, extra = {}) {
  const lg = L.logic || {}, of = f => new Set(shapes.filter(f).flatMap(s => [s.id, s.name].filter(Boolean)));
  return {
    soldier: of(s => s.kind === 'enemy'), zone: of(s => s.kind === 'zone'), door: new Set([...of(s => s.kind === 'door' && s.open === false), ...(extra.gates || [])]),
    shape: of(s => s.type === 'point'), route: of(s => s.kind === 'route'), marker: of(s => s.kind === 'marker'),
    item: of(s => s.type === 'point' && s.use), carry: of(s => s.type === 'point' && s.use === 'take'), place: of(s => s.type === 'point' && (s.use || s.kind === 'marker')),
    objective: new Set([...(extra.objectives || []), ...(lg.objectives || []).map(o => o.id)]), rule: new Set((lg.rules || []).map(r => r.id)),
    sound: extra.sounds ? new Set(extra.sounds) : { has: () => true, [Symbol.iterator]: [][Symbol.iterator] },
  };
}

// the custom events a layout's rules run (event '…'): [{ name, rule }], each name once per rule
export function eventsIn(L) {
  const out = [];
  for (const r of (L.logic && L.logic.rules) || []) for (const t of actionList(r.do)) {
    try { const a = parseAction(String(t)); if (a.verb === 'event' && !out.some(e => e.name === a.str && e.rule === r.id)) out.push({ name: a.str, rule: r.id }); } catch { /* reported elsewhere */ }
  }
  return out;
}

// the names a condition or action text mentions, each with the kind it must be: [[name, kind]] (throws LogicError when unreadable)
export function namesIn(text, isAction) {
  if (isAction) {
    const a = parseAction(String(text)), A = ACTIONS[a.verb], out = [];
    if (A.ref && a.name) out.push([a.name, A.ref]);
    if (a.verb === 'spawn' && a.over.route) out.push([a.over.route, 'route']);
    if (a.verb === 'goto') out.push([a.to, 'marker']);
    if (a.verb === 'sound' && a.at) out.push([a.at, 'place']);
    return out;
  }
  return atomsOf(parseCondition(String(text))).filter(a => ATOMS[a.atom].ref && a.name !== null).map(a => [a.name, ATOMS[a.atom].ref]);
}

const isNum = v => typeof v === 'number' && isFinite(v);
// push(message, at): at says where it is, for the editor ({ obj: id } | { rule: id } | { shape: id }). extra as logicRefs, plus
// like(name, names): ' (did you mean …?)' or ''
export function logicProblems(L, shapes, push, extra = {}) {
  const lg = L.logic; if (!lg && !shapes.some(s => s.name || s.use || s.needs || s.hidden || s.route)) return;
  const like = extra.like || (() => '');
  const R = logicRefs(L, shapes, extra), objs = (lg && lg.objectives) || [], rules = (lg && lg.rules) || [];
  for (const s of shapes) if (s.needs && !R.carry.has(s.needs)) push(`${s.id}: needs ${s.needs}, but no thing with use take is called that${like(s.needs, [...R.carry])}`, { shape: s.id });
  for (const s of shapes) if (s.needs && s.kind === 'door' && s.open !== false) push(`${s.id}: needs only matters on a shut door (open=false locked=true)`, { shape: s.id });
  const flagsSet = new Set(), flagsTested = [], completed = new Set(), failed = new Set(), ran = new Set(), spawnedNames = new Set();
  for (const r of rules) for (const t of actionList(r.do)) { try { const a = parseAction(String(t)); if (a.verb === 'spawn') spawnedNames.add(a.name); } catch { /* reported below */ } }
  const howMany = n => shapes.filter(s => s.id === n || s.name === n).length;
  const ref = (kind, n, where, at) => {
    if (kind === 'flag') return;
    if (!R[kind].has(n)) push(`${where}: no ${WHAT[kind] || kind} "${n}"${like(n, [...R[kind]])}`, at);
  };
  const cond = (text, where, at) => {
    if (text === undefined || text === null || text === '') return;
    try {
      for (const a of atomsOf(parseCondition(String(text)))) {
        const A = ATOMS[a.atom]; if (a.atom === 'flag') flagsTested.push([a.name, where, at]); if (A.ref && a.name !== null) ref(A.ref, a.name, where, at);
        const n = howMany(a.name);   // killed / destroyed N of X with fewer than N called X (and no spawn making more): never true
        if ((a.atom === 'killed' || a.atom === 'destroyed') && typeof a.need === 'number' && n && n < a.need && !spawnedNames.has(a.name)) push(`${where}: ${a.atom} ${a.need} of ${a.name}, but only ${n} ${n === 1 ? 'is' : 'are'} called ${a.name}, so it is never true`, at);
        if (at.obj && A.ref === 'objective' && a.name === at.obj) push(`${where}: tests objective ${at.obj} itself (${a.atom} ${a.name})`, at);
      }
    }
    catch (e) { push(`${where}: ${e.message}`, at); }
  };
  const dup = (list, what, key) => { const seen = new Set(); for (const o of list) { if (!o.id) push(`a ${what} without an id`, {}); else if (seen.has(o.id)) push(`${what} ${o.id}: id used twice`, { [key]: o.id }); seen.add(o.id); } };
  dup(objs, 'objective', 'obj'); dup(rules, 'rule', 'rule');
  const brought = new Set();   // names and ids shown or spawned by some rule
  const showers = new Map(), hiders = new Map();   // name -> ids of the rules that show / hide it
  const hiddenOf = n => shapes.filter(s => s.type === 'point' && s.hidden && (s.id === n || s.name === n));
  for (const r of rules) for (const t of actionList(r.do)) {
    const where = `rule ${r.id} do "${t}"`, at = { rule: r.id };
    try {
      const a = parseAction(String(t)), A = ACTIONS[a.verb];
      if (a.verb === 'set') flagsSet.add(a.name); if (a.verb === 'complete') completed.add(a.name); if (a.verb === 'fail') failed.add(a.name); if (a.verb === 'run') ran.add(a.name);
      if (A.ref && a.name) ref(A.ref, a.name, where, at);
      if (a.verb === 'show' || a.verb === 'spawn') brought.add(a.name);
      if (a.verb === 'show' || a.verb === 'hide') { const m = a.verb === 'show' ? showers : hiders; m.set(a.name, [...new Set([...(m.get(a.name) || []), r.id])]); }
      if (a.verb === 'show' && R.shape.has(a.name) && !hiddenOf(a.name).length) push(`${where}: nothing called ${a.name} is hidden (hidden=true), so show does nothing`, at);
      if (a.verb === 'spawn' && a.over.route) ref('route', a.over.route, where, at);
      if (a.verb === 'goto') ref('marker', a.to, where, at);
      if (a.verb === 'sound' && a.at) ref('place', a.at, where, at);
    } catch (e) { push(`${where}: ${e.message}`, at); }
  }
  // several rules bring in the same hidden things (and none takes them out again): the first to happen does it, the rest do nothing
  for (const [n, ids] of showers) if (ids.length > 1 && !hiders.has(n) && hiddenOf(n).length) {
    push(`rules ${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]} all bring in ${n}: whichever happens first brings ${n} in. If only one should, delete the others; for "either", use one rule with its tests joined by or`, { rule: ids[0] });
  }
  for (const s of shapes) if (s.type === 'point' && s.kind === 'enemy' && s.route !== undefined) ref('route', s.route, `${s.id} route`, { shape: s.id });
  // a gunner fixed to a machine gun: mount names an MG point (a model point mg42 / mg34: world/mg.js)
  const MGS = shapes.filter(s => s.type === 'point' && s.kind === 'model' && (s.model === 'mg42' || s.model === 'mg34'));
  for (const s of shapes) if (s.type === 'point' && s.kind === 'enemy' && s.mount && !MGS.some(g => g.id === s.mount || g.name === s.mount)) push(`${s.id}: mount ${s.mount}, but no machine gun (model mg42 / mg34) is called that`, { shape: s.id });
  for (const s of shapes) if (s.type === 'point' && s.hidden && !brought.has(s.id) && !(s.name && brought.has(s.name))) push(`${s.id}: hidden, but no rule does ${s.kind === 'enemy' ? 'show or spawn' : 'show'} ${s.name || s.id}`, { shape: s.id });
  for (const o of objs) {
    const at = { obj: o.id };
    if (!o.text) push(`objective ${o.id}: no text`, at);
    cond(o.show, `objective ${o.id} show`, at); cond(o.done, `objective ${o.id} done`, at); cond(o.fail, `objective ${o.id} fail`, at);
    if (!o.done && !completed.has(o.id)) push(`objective ${o.id}: nothing completes it (no done condition, no rule with complete ${o.id})`, at);
  }
  for (const r of rules) {
    const at = { rule: r.id };
    cond(r.when, `rule ${r.id} when`, at); cond(r.until, `rule ${r.id} until`, at);
    if (!r.when && !ran.has(r.id)) push(`rule ${r.id}: no when, and no rule runs it`, at);
    if (!actionList(r.do).length) push(`rule ${r.id}: does nothing (no do)`, at);
    { let waited = false; const acts = actionList(r.do).map(t => { try { return parseAction(String(t)); } catch { return null; } });
      acts.forEach((a, i) => {
        if (!a) return;
        if ((a.verb === 'wait' || a.verb === 'fade') && a.num > 0) waited = true;
        if (a.verb === 'run' && a.name === r.id && !waited) push(`rule ${r.id} do "run ${r.id}": runs itself again at once, over and over (wait first, or use every for repeats)`, at);
        if (a.verb === 'end' && i < acts.length - 1) push(`rule ${r.id}: ${acts.length - 1 - i} action(s) after end never run (the mission is over by then)`, at);
      }); }
    for (const k of ['delay', 'every', 'times']) if (r[k] !== undefined && r[k] !== '-' && !(isNum(r[k]) && r[k] >= 0)) push(`rule ${r.id}: ${k} is a number of ${k === 'times' ? 'runs' : 's'} (or -)`, at);
    if ((r.times !== undefined || r.until !== undefined) && r.every === undefined) push(`rule ${r.id}: times / until only matter with every`, at);
  }
  const ends = rules.some(r => actionList(r.do).some(t => { try { return parseAction(String(t)).verb === 'end'; } catch { return false; } }));
  if (objs.length && !ends) push('no rule ends the mission (end): finishing the objectives does nothing (editor: + Rule… → Mission complete when every objective is done)', {});
  for (const [f, where, at] of flagsTested) if (!flagsSet.has(f)) push(`${where}: flag ${f} is never set (no rule does set ${f})`, at);
  // a failed objective nobody can see fail is fine, but one tested with `failed O` that nothing can fail is a dead end
  for (const t of [...objs.flatMap(o => [o.show, o.done, o.fail].map(c => [c, { obj: o.id }])), ...rules.flatMap(r => [r.when, r.until].map(c => [c, { rule: r.id }]))]) {
    if (!t[0]) continue;
    try { for (const a of atomsOf(parseCondition(String(t[0])))) if (a.atom === 'failed' && !failed.has(a.name) && !objs.some(o => o.id === a.name && o.fail)) push(`failed ${a.name}: nothing fails objective ${a.name} (no fail condition on it, no rule with fail ${a.name})`, t[1]); }
    catch { /* reported above */ }
  }
  // one name on shapes of different sorts (a soldier and a door called the same) is ambiguous
  const sorts = new Map();
  for (const s of shapes) if (s.name) { const k = s.kind === 'enemy' ? 'soldier' : s.kind; const o = sorts.get(s.name); if (o && o !== k) push(`${s.id}: name ${s.name} is also on a ${o}`, { shape: s.id }); else sorts.set(s.name, k); }
}
