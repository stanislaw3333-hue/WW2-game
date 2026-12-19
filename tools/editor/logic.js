// Level editor: the level logic (docs/logic.md, docs/level-editor.md "Level logic: the Logic tab").
// The Logic tab: a mission check at the top (every problem `layout.mjs check` would report about the logic, each one a link to where
// it is), then the objectives and the rules as cards that fold open. Folded, a card reads as a sentence ("When flak is done → unlock
// cmdDoor, say …"); open, its conditions are rows of drop-downs (a test, its thing, all / any of them, not) and its actions rows of
// drop-downs too, so nothing has to be typed in the logic's own words. A condition the rows can't show (and / or mixed, brackets)
// is edited as text, with a word list that knows what fits where the cursor is. Templates start common objectives and rules.
// Also: the point panel's Logic section (name, hidden, use…; a soldier's route, pace, at end, tags, stick), the map outlines of
// what the open card mentions, and Play here's "Start after". Conditions and actions are read with the game's own reader
// (src/logic/parse.js) and checked with the layout tool's own checks (src/logic/check.js).
// E: the editor's side: { doc(), levelId(), commit(), panels(), redraw(), select(id), selected(), pickOnMap(accept, on, what), tab(t), models(), field, num, check, choice, text, btn,
// note(text), startLine(kind, pts, done), startArea(kind, done) }
import { ATOMS, ACTIONS, USES, EFFECTS, PACES, AT_ENDS, NAME, RESERVED, parseAction, actionList } from '/src/logic/parse.js';
import { logicRefs, namesIn, logicProblems, eventsIn, WHAT } from '/src/logic/check.js';
// the sound action's names and levels (data only). Loaded so that a dev server that does not serve it yet (an older tools/serve.js still
// running: restart it) leaves the editor working, only without the sound list (soundsOk false: no sound name is called missing)
const LOGIC_SOUNDS = await import('/src/core/config/logic.js').then(m => m.LOGIC_SOUNDS, () => null) || {}, soundsOk = Object.keys(LOGIC_SOUNDS).length > 0;
import { TEST_LABELS, ACTION_GROUPS, splitCondition, joinCondition, actionText, describeCondition, describeAction } from '/src/logic/describe.js';

// ---------------------------------------------------------------- what the level holds
// sounds: the sound action's names (LOGIC_SOUNDS)
let extra = { gates: [], objectives: [], events: new Set(), sounds: soundsOk ? Object.keys(LOGIC_SOUNDS) : undefined };   // a hand-built level's data.js: its gates and its own objective ids; events: the custom events its events.js builds
export async function loadLevelData(id) {
  extra = { gates: [], objectives: [] };
  try { const m = await import(`/src/levels/${id}/data.js`); extra = { gates: (m.gates || []).map(g => g.name), objectives: (m.objectives || []).map(o => o.id) }; } catch { /* a layout-only level */ }
  extra.sounds = soundsOk ? Object.keys(LOGIC_SOUNDS) : undefined;
  extra.events = new Set();   // the custom events built so far (read again each time the level is opened: Claude may have added some)
  try { extra.events = new Set(Object.keys((await import(`/src/levels/${id}/events.js?t=${Date.now()}`)).default || {})); } catch { /* none yet */ }
  open.clear(); textMode.clear(); wantCond.clear();
}
const refs = doc => logicRefs(doc, doc.shapes, extra);
// '' when the text reads and every name is there, else what is wrong
function problem(doc, t, isAct) {
  if (t === undefined || t === null || String(t).trim() === '') return '';
  try {
    const R = refs(doc);
    for (const [n, k] of namesIn(String(t), isAct)) if (k !== 'flag' && !R[k].has(n)) return `no ${WHAT[k] || k} "${n}"`;
    return '';
  } catch (e) { return e.message; }
}
// the shape ids a text mentions (for the map outlines)
function idsIn(doc, t, isAct) {
  const out = new Set();
  try { for (const [n] of namesIn(String(t), isAct)) for (const s of doc.shapes) if (s.id === n || s.name === n) out.add(s.id); } catch { /* unreadable */ }
  return out;
}
// which shapes each kind of name can be (as src/logic/check.js logicRefs)
const KIND_OF = {
  soldier: s => s.kind === 'enemy', zone: s => s.kind === 'zone', door: s => s.kind === 'door' && s.open === false,
  item: s => s.type === 'point' && s.use, carry: s => s.type === 'point' && s.use === 'take', place: s => s.type === 'point' && (s.use || s.kind === 'marker'),
  shape: s => s.type === 'point' && !['spawn', 'note'].includes(s.kind), route: s => s.kind === 'route', marker: s => s.kind === 'marker',
};
// how to make a name of each kind, for when a level has none yet
const HOW_TO = {
  zone: 'draw an area with Ground: Zone (logic, invisible), then give it a Name', marker: 'place a point: Marker (logic, invisible), then give it a Name',
  route: 'draw a line: Logic route, then give it a Name', door: 'place a door point and set it shut (open=false)', soldier: 'place a soldier point',
  item: 'give a point a Use (Shape tab)', carry: 'give a point Use: take', place: 'give a point a Use, or place a Marker',
  objective: 'add an objective above', rule: 'add a rule below', flag: 'a rule with set <flag> makes one',
};
const shapeWord = s => (s.kind === 'model' ? s.model : s.kind === 'enemy' ? `${s.soldier || 'infantry'} soldier${s.hidden ? ', hidden' : ''}` : s.kind);
const flagsOf = doc => { const lg = doc.logic || {}, out = new Set(); for (const r of lg.rules || []) for (const t of actionList(r.do)) { try { const a = parseAction(String(t)); if (a.verb === 'set' || a.verb === 'clear') out.add(a.name); } catch { /* bad */ } } return [...out]; };
// the choices for a name of this kind: [value, label]; groups (a name on several shapes) first, then single unnamed shapes by id,
// then each one of a group by its own id (one flak gun of the two named flakgun)
function choicesFor(doc, kind) {
  const lg = doc.logic || {};
  if (kind === 'objective') return [...extra.objectives.map(i => [i, i + ' (data.js)']), ...(lg.objectives || []).map(o => [o.id, `${o.id}: ${o.text || ''}`.slice(0, 48)])];
  if (kind === 'rule') return (lg.rules || []).map(r => [r.id, r.id]);
  if (kind === 'flag') return flagsOf(doc).map(f => [f, f]);
  if (kind === 'sound') return Object.keys(LOGIC_SOUNDS).map(k => [k, k]);
  const f = KIND_OF[kind]; if (!f) return [];
  const shapes = doc.shapes.filter(f), groups = new Map();
  for (const s of shapes) if (s.name) groups.set(s.name, [...(groups.get(s.name) || []), s]);
  const out = [...groups].map(([n, l]) => [n, l.length > 1 ? `${n}: all ${l.length} (${[...new Set(l.map(shapeWord))].join(', ')})` : `${n} (${shapeWord(l[0])})`]);
  for (const s of shapes) if (!s.name) out.push([s.id, `${s.id}: ${shapeWord(s)}, no name`]);
  for (const [n, l] of groups) if (l.length > 1) for (const s of l) out.push([s.id, `${s.id}: only this ${shapeWord(s)} (one of ${n})`]);
  if (kind === 'door') for (const g of extra.gates) out.push([g, g + ' (gate)']);
  return out;
}
const firstOf = (doc, kind, fallback) => (choicesFor(doc, kind)[0] || [fallback])[0];

// ---------------------------------------------------------------- renaming
// what a rename touches: an objective id, a rule id, or a shape name (any of the shape kinds of name)
const RENAME_KINDS = { objective: ['objective'], rule: ['rule'], shape: ['soldier', 'zone', 'door', 'item', 'carry', 'place', 'shape', 'route', 'marker'] };
// a condition with the name from (where it is a name of these kinds) changed to to; the rest of the text as it was
function renameInCond(text, from, to, kinds) {
  let atom = null;
  return String(text).replace(/\(|\)|[^\s()]+/g, w => {
    if (['(', ')', 'and', 'or', 'not'].includes(w)) { atom = null; return w; }
    if (atom === null) { atom = ATOMS[w] ? w : ''; return w; }
    return w === from && atom && kinds.includes(ATOMS[atom].ref) ? to : w;
  });
}
function renameInAction(text, from, to, kinds) {
  let a; try { a = parseAction(String(text)); } catch { return text; }
  let hit = false;
  if (a.name === from && kinds.includes(ACTIONS[a.verb].ref)) { a.name = to; hit = true; }
  if (a.verb === 'goto' && a.to === from && kinds.includes('marker')) { a.to = to; hit = true; }
  if (a.verb === 'spawn' && a.over.route === from && kinds.includes('route')) { a.over = { ...a.over, route: to }; hit = true; }
  return hit ? actionText(a) : text;
}
// rename from to to in the level logic (what: 'objective' | 'rule' | 'shape'; a shape name also in Needs and a soldier's Route);
// how many texts changed
export function renameRefs(doc, from, to, what) {
  const kinds = RENAME_KINDS[what], lg = doc.logic || {}; let n = 0;
  const cond = (o, k) => { if (o[k] === undefined || o[k] === '') return; const t = renameInCond(o[k], from, to, kinds); if (t !== o[k]) { o[k] = t; n++; } };
  for (const o of lg.objectives || []) for (const k of ['show', 'done', 'fail']) cond(o, k);
  for (const r of lg.rules || []) {
    for (const k of ['when', 'until']) cond(r, k);
    if (r.do !== undefined) { const was = actionList(r.do), now = was.map(t => renameInAction(t, from, to, kinds)); const d = now.filter((t, i) => t !== was[i]).length; if (d) { r.do = Array.isArray(r.do) ? now : now[0]; n += d; } }
  }
  if (what === 'shape') for (const s of doc.shapes) for (const k of ['needs', 'route']) if (s[k] === from) { s[k] = to; n++; }
  return n;
}

// ---------------------------------------------------------------- small DOM helpers
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const row = (label, ...els) => { const r = el('div', 'row'); r.appendChild(el('span', '', label)); r.append(...els); return r; };
// a soldier's tags (layout fields, booleans): [field, label, what it does]; TAG_EXCLUDES: the tags each one rules out
const SOLDIER_TAGS = [
  ['alerted', 'alerted', 'Alerted (on edge): he knows the player is about, not where. Gun at the ready, looks round more, walks carefully, sees and hears further, no chatting, never caught off guard (ENEMY_WARY)'],
  ['combat', 'combat', 'He knows where the player is and comes to fight him (with a route: along it first, leaving it once he sees him)'],
  ['stay', 'stay put', 'Shots, steps and call-outs only make him alerted (wider view cone, turns toward the noise): he keeps to his spot and what he is doing until he sees the player himself (or is hit or bumped into)'],
  ['aggressive', 'aggressive', 'Once fighting he rushes the player: little time in cover, closes in fast, pushes when he loses sight (ENEMY_AGGRESSIVE)'],
];
const TAG_EXCLUDES = { combat: ['alerted', 'stay'], alerted: ['combat'], stay: ['combat'] };
const setOr = (o, k, v) => { if (v === '' || v === undefined || v === null || v === false) delete o[k]; else o[k] = v; };
function select(value, opts, on, cls) {   // opts: [value, label] | ['—group', [[value, label]...]]
  const s = el('select', cls);
  for (const o of opts) {
    if (Array.isArray(o[1])) { const g = el('optgroup'); g.label = o[0]; for (const [v, l] of o[1]) { const x = el('option', '', l); x.value = v; g.appendChild(x); } s.appendChild(g); continue; }
    const x = el('option', '', o[1]); x.value = o[0]; s.appendChild(x);
  }
  s.value = value; s.onchange = () => on(s.value); return s;
}
function numIn(value, on, o = {}) {
  const i = el('input', 'lnum'); i.type = 'number'; i.step = o.step ?? 1; if (o.min !== undefined) i.min = o.min; i.value = value ?? ''; if (o.placeholder) i.placeholder = o.placeholder;
  i.onchange = () => on(i.value === '' ? null : +i.value); return i;
}
function textIn(value, on, placeholder, cls) { const i = el('input', cls); i.type = 'text'; i.value = value ?? ''; i.placeholder = placeholder || ''; i.onchange = () => on(i.value); return i; }

// ---------------------------------------------------------------- the Logic tab's state
const open = new Set();       // cards unfolded: 'o:id' / 'r:id'
const textMode = new Set();   // condition boxes shown as text: card key + field
const wantCond = new Set();   // condition fields switched to "when…" with no test yet (not saved until a test is added): card key + field
let marks = { cond: new Set(), act: new Set(), key: null };   // what the open objective / rule mentions: outlined on the map
export const logicMarks = () => marks;
export function clearMarks() { marks = { cond: new Set(), act: new Set(), key: null }; }
function pick(E, key, def) {
  const doc = E.doc(), cond = new Set(), act = new Set();
  for (const k of ['show', 'done', 'fail', 'when', 'until']) if (def[k]) for (const id of idsIn(doc, def[k], false)) cond.add(id);
  for (const t of actionList(def.do)) for (const id of idsIn(doc, t, true)) act.add(id);
  marks = { cond, act, key }; E.redraw();
}
let scrollTo = null;   // a card key to bring into view after the next draw
// the Logic tab with one shape picked on the map: only the objectives and rules that use it, unless showAll (reset when another
// shape is picked). kept: cards made or opened from a link while it is picked, shown even when they do not use it (yet)
let showAll = false, filterOf = null;
const kept = new Set();

// ---------------------------------------------------------------- a name drop-down (with a button that finds it on the map)
function nameBox(E, kind, value, on) {
  const doc = E.doc(), wrap = el('span', 'lname'), opts = choicesFor(doc, kind);
  if (kind === 'flag') {   // any word: what other rules set, or a new one
    const i = textIn(value, v => { if (NAME.test(v.trim()) && !RESERVED.has(v.trim())) on(v.trim()); }, 'flag name'); const dl = el('datalist'); dl.id = 'lflags' + Math.random().toString(36).slice(2);
    for (const [v] of opts) { const o = el('option'); o.value = v; dl.appendChild(o); }
    i.setAttribute('list', dl.id); wrap.append(i, dl); return wrap;
  }
  const missing = value && !opts.some(([v]) => v === value);
  const all = [...(missing ? [[value, `${value} (not in this level)`]] : []), ...opts];
  // ✎ beside a zone: draw a new one on the map now; it gets the next free name zone1, zone2… and goes in here
  const draw = () => {
    if (kind !== 'zone' || !E.startArea) return null;
    const b = E.btn('✎ Draw', ev => {
      ev.stopPropagation();
      E.startArea('zone', z => { let k = 1; while (doc.shapes.some(x => x.name === 'zone' + k)) k++; z.name = 'zone' + k; on(z.name); });
    }, 'Draw a new zone on the map for this (click its corners, double-click or Enter to finish); it is named zone1, zone2… and set here');
    b.className = 'lfind'; return b;
  };
  if (!all.length) { wrap.appendChild(el('span', 'lbadtxt', `no ${WHAT[kind] || kind} in this level`)); const d = draw(); if (d) wrap.appendChild(d); else if (HOW_TO[kind]) wrap.appendChild(el('span', 'ldim', ` (${HOW_TO[kind]})`)); return wrap; }
  // a name on several shapes is a group: listed apart from single things, so one of a group (one flak gun of two) is easy to find
  const many = v => doc.shapes.filter(x => x.name === v).length > 1, grouped = all.filter(([v]) => many(v));
  const list = grouped.length ? [['Every one with this name', grouped], ['One thing only', all.filter(o => !grouped.includes(o))]] : all;
  const s = select(value ?? '', list, on, missing ? 'bad' : ''); wrap.appendChild(s);
  if (missing && !opts.length && HOW_TO[kind]) wrap.appendChild(el('span', 'ldim', ` none in this level yet: ${HOW_TO[kind]}`));
  if (KIND_OF[kind] && E.pickOnMap) {   // ◎: click it on the map instead of finding it in the list
    const b = E.btn('◎', ev => { ev.stopPropagation(); E.pickOnMap(KIND_OF[kind], x => on(x.name && !many(x.name) ? x.name : x.id), WHAT[kind] || kind); }, `Pick it on the map: click ${WHAT[kind] || kind} there (Esc cancels). It gives just the one you click (its name, or its id when others share that name); a whole group is in the list`);
    b.className = 'lfind'; wrap.appendChild(b);
  }
  if (KIND_OF[kind] && value && !missing) {
    const ids = doc.shapes.filter(x => x.id === value || x.name === value).map(x => x.id);
    if (ids.length) { let k = 0; const b = E.btn('⌖', ev => { ev.stopPropagation(); E.select(ids[k++ % ids.length]); }, 'Find it on the map' + (ids.length > 1 ? ` (${ids.length}: each click the next)` : '')); b.className = 'lfind'; wrap.appendChild(b); }
  }
  const d = draw(); if (d) wrap.appendChild(d);
  return wrap;
}

// ---------------------------------------------------------------- a condition: rows of tests, or text
const COUNT_QTY = [['all', 'all of'], ['any', 'any one of'], ['n', 'how many of']];
// a new test: the first kind the level has something for (never the objective it is on: skip), not one already in the list
function defaultTest(doc, skip, tests = []) {
  for (const atom of ['done', 'killed', 'entered', 'destroyed', 'used', 'opened']) {
    const c = choicesFor(doc, ATOMS[atom].ref).filter(([v]) => !(atom === 'done' && v === skip) && !tests.some(t => t.atom === atom && t.name === v));
    if (c.length) return { not: false, atom, name: c[0][0], need: ATOMS[atom].count ? 'all' : undefined };
  }
  return { not: false, atom: 'time', num: 30 };
}
function testRow(E, t, set, remove) {
  const doc = E.doc(), A = ATOMS[t.atom], r = el('div', 'ltest');
  const nb = E.btn('not', () => set({ ...t, not: !t.not }), 'Turn this test round: true when it is NOT so'); nb.className = 'lnot' + (t.not ? ' on' : '');
  r.appendChild(nb);
  r.appendChild(select(t.atom, Object.entries(TEST_LABELS), v => {
    const B = ATOMS[v], keep = B.ref && B.ref === A.ref ? t.name : null;
    set({ not: t.not, atom: v, ...(B.num ? { num: 30 } : { name: keep ?? firstOf(doc, B.ref, 'name'), ...(B.count ? { need: 'all' } : {}) }) });
  }, 'latom'));
  if (A.count) {
    const every = A.all && t.name === null, q = every ? 'every' : t.need === 1 ? 'any' : t.need === 'all' ? 'all' : 'n';
    r.appendChild(select(q, [...COUNT_QTY, ...(A.all ? [['every', 'every soldier in the level']] : [])], v => {
      const name = v === 'every' ? null : t.name ?? firstOf(doc, A.ref, 'name');
      set({ ...t, name, need: v === 'any' ? 1 : v === 'n' ? (typeof t.need === 'number' && t.need > 1 ? t.need : 2) : 'all' });
    }));
    if (q === 'n') r.appendChild(numIn(t.need, v => { if (v >= 1) set({ ...t, need: Math.round(v) }); }, { min: 1 }));
    // a smaller group than the number asked for could never be enough: back to all of it
    const size = n => doc.shapes.filter(x => x.id === n || x.name === n).length;
    if (!every) r.appendChild(nameBox(E, A.ref, t.name, v => set({ ...t, name: v, ...(typeof t.need === 'number' && t.need > 1 && size(v) && size(v) < t.need ? { need: 'all' } : {}) })));
  } else if (A.num) {
    r.append(numIn(t.num, v => { if (v !== null && v >= 0) set({ ...t, num: v }); }, { min: 0 }), el('span', 'ldim', 's'));
  } else r.appendChild(nameBox(E, A.ref, t.name, v => set({ ...t, name: v })));
  const x = E.btn('×', remove, 'Take this test out'); x.className = 'lx'; r.appendChild(x);
  return r;
}
// key: card key + field (text mode is remembered by it); empty: what no condition means here
function condEditor(E, key, text, on, empty, self) {   // self: the objective it is on (its own done is never offered)
  const doc = E.doc(), wrap = el('div', 'lcond');
  const change = v => { E.commit(); on(v); refresh(E); };
  let c = null, err = '';
  if (text) { try { c = splitCondition(text); } catch (e) { err = e.message; } }
  if (textMode.has(key) || err || (text && !c)) {
    wrap.appendChild(wordBox(E, text, false, v => { E.commit(); on(v); refresh(E); }, 'a test, e.g. done flak and entered yard'));
    const b = el('div', 'lbar');
    if (!c && !err && text) b.appendChild(el('span', 'ldim', 'and / or mixed or brackets: edited as text. '));
    if (c || !text) b.appendChild(E.btn('Use lists', () => { textMode.delete(key); refresh(E); }, 'Edit it as rows of drop-downs'));
    wrap.appendChild(b); return wrap;
  }
  const tests = c ? c.tests : [], mode = c ? c.mode : 'and';
  const put = (l, m = mode) => change(l.length ? joinCondition({ mode: m, tests: l }) : '');
  if (!tests.length) wrap.appendChild(el('div', 'ldim lempty', empty));
  if (tests.length > 1) wrap.appendChild(select(mode, [['and', 'All of these are true'], ['or', 'Any one of these is true']], v => put(tests, v), 'lmode'));
  tests.forEach((t, i) => wrap.appendChild(testRow(E, t, nt => { const l = [...tests]; l[i] = nt; put(l); }, () => put(tests.filter((_, j) => j !== i)))));
  const b = el('div', 'lbar');
  b.append(E.btn(tests.length ? `+ ${mode}…` : '+ Add a test', () => put([...tests, defaultTest(doc, self, tests)]), 'Add a test'), E.btn('Text', () => { textMode.add(key); refresh(E); }, 'Edit it as text (brackets, and / or mixed)'));
  const words = text ? describeCondition(text) : '';
  wrap.appendChild(b);
  if (words && tests.length > 1) wrap.appendChild(el('div', 'lsay', 'Reads: ' + words));
  return wrap;
}

// ---------------------------------------------------------------- an action: drop-downs by verb
const VERB_OPTS = ACTION_GROUPS.map(([g, m]) => [g, Object.entries(m)]);
function defaultAction(doc, verb, self) {   // self: the rule it goes in (run never runs it)
  const A = ACTIONS[verb];
  switch (verb) {
    case 'say': return { verb, str: 'New line', num: null };
    case 'wait': return { verb, num: 2 };
    case 'fade': return { verb, num: 2, fade: 1 };
    case 'end': return { verb };
    case 'checkpoint': return { verb };
    case 'sound': return { verb, name: Object.keys(LOGIC_SOUNDS)[0] || 'sound' };
    case 'event': return { verb, str: 'Describe what happens' };
    case 'text': { const o = (doc.logic?.objectives || [])[0]; return { verb, name: o ? o.id : 'objective', str: o ? o.text : 'New text' }; }
    case 'spawn': { const hid = doc.shapes.find(s => s.kind === 'enemy' && s.hidden); return { verb, name: hid ? hid.name || hid.id : firstOf(doc, 'soldier', 'soldiers'), over: {}, max: null }; }
    case 'goto': return { verb, name: firstOf(doc, 'soldier', 'soldiers'), to: firstOf(doc, 'marker', 'marker'), pace: 'run' };
    case 'run': return { verb, name: (choicesFor(doc, 'rule').find(([v]) => v !== self) || ['otherRule'])[0] };
    case 'set': case 'clear': return { verb, name: flagsOf(doc)[0] || 'myFlag' };
    case 'show': { const hid = doc.shapes.find(s => s.type === 'point' && s.hidden); return { verb, name: hid ? hid.name || hid.id : firstOf(doc, 'shape', 'thing') }; }
    default: return { verb, name: firstOf(doc, A.ref, A.ref || 'name') };
  }
}
function actionRow(E, text, set, remove, move, self) {
  const doc = E.doc(), r = el('div', 'lact');
  let a = null;
  try { a = parseAction(String(text)); } catch { /* shown as text, with what is wrong */ }
  const put = na => set(actionText(na));
  const tools = el('span', 'ltools');
  tools.append(E.btn('↑', () => move(-1), 'Earlier'), E.btn('↓', () => move(1), 'Later'), E.btn('×', remove, 'Take this action out'));
  if (!a) {   // can't be read: its text, to fix
    const w = wordBox(E, text, true, v => set(v), 'an action');
    r.append(w, tools); return r;
  }
  const main = el('div', 'lactmain');
  main.appendChild(select(a.verb, VERB_OPTS, v => put(defaultAction(doc, v, self)), 'lverb'));
  const A = ACTIONS[a.verb];
  switch (a.verb) {
    case 'say':
      main.append(textIn(a.str, v => put({ ...a, str: v }), 'the line', 'lwide'), numIn(a.num, v => put({ ...a, num: v }), { min: 0, step: 0.5, placeholder: 's' }));
      break;
    case 'text':
      main.append(nameBox(E, 'objective', a.name, v => put({ ...a, name: v })), textIn(a.str, v => put({ ...a, str: v }), 'new text', 'lwide'));
      break;
    case 'wait': main.append(numIn(a.num, v => put({ ...a, num: v ?? 0 }), { min: 0, step: 0.5 }), el('span', 'ldim', 's')); break;
    case 'fade':
      main.append(select(a.fade === 0 ? 'in' : 'out', [['out', 'to black'], ['in', 'back in']], v => put({ ...a, fade: v === 'in' ? 0 : 1 })),
        el('span', 'ldim', 'over'), numIn(a.num, v => put({ ...a, num: v ?? 0 }), { min: 0, step: 0.5 }), el('span', 'ldim', 's'));
      break;
    case 'end':
      main.appendChild(select(a.fail ? 'fail' : 'win', [['win', 'complete'], ['fail', 'failed']], v => put(v === 'fail' ? { verb: 'end', fail: true, str: 'Mission failed' } : { verb: 'end' })));
      if (a.fail) main.appendChild(textIn(a.str, v => put({ ...a, str: v }), 'why (on the screen)', 'lwide'));
      break;
    case 'checkpoint': main.appendChild(el('span', 'ldim', 'saves here; dying goes back to it')); break;
    case 'event': {   // a free-text name; the level's events.js builds it (Claude, from your description)
      const t = textIn(a.str, v => { v = v.replace(/\s+/g, ' ').trim(); if (v) put({ ...a, str: v }); }, 'name what happens, e.g. The convoy rams the gate', 'lwide');
      t.title = 'Name the event in your own words. Then tell Claude what it should do: it is built in code (src/levels/<id>/events.js) under exactly this name';
      const built = extra.events.has(a.str), st = el('span', built ? 'levok' : 'levtodo', built ? '✓ built' : 'not built yet');
      st.title = built ? 'events.js has code for this name' : 'Nothing happens in the game yet (with ?test a line says so). Tell Claude what it does';
      main.append(t, st);
      break;
    }
    case 'sound': {   // a LOGIC_SOUNDS clip, heard from a marker or thing (blank: everywhere), its fade-in and level (blank: LOGIC_SOUNDS')
      const d = LOGIC_SOUNDS[a.name] || {}, at = choicesFor(doc, 'place'), opt = (k, v) => { const n = { ...a }; if (v === null || v === '') delete n[k]; else n[k] = v; put(n); };
      main.append(select(a.name, [...Object.keys(LOGIC_SOUNDS).map(k => [k, k]), ...(LOGIC_SOUNDS[a.name] ? [] : [[a.name, a.name + (soundsOk ? ' (missing)' : '')]])], v => put({ ...a, name: v })),
        el('span', 'ldim', 'from'), select(a.at || '', [['', 'everywhere (full level)'], ...at, ...(a.at && !at.some(([v]) => v === a.at) ? [[a.at, a.at + ' (missing)']] : [])], v => opt('at', v)),
        el('span', 'ldim', 'fade in'), numIn(a.fade ?? null, v => opt('fade', v), { min: 0, step: 0.5, placeholder: String(d.fade ?? 0) }), el('span', 'ldim', 's, level'),
        numIn(a.gain ?? null, v => opt('gain', v), { min: 0, step: 0.1, placeholder: String(d.gain ?? 1) }));
      break;
    }
    case 'goto':
      main.append(nameBox(E, 'soldier', a.name, v => put({ ...a, name: v })), el('span', 'ldim', 'to'), nameBox(E, 'marker', a.to, v => put({ ...a, to: v })),
        select(a.pace, [['run', 'running'], ['walk', 'walking']], v => put({ ...a, pace: v })),
        select(a.search ? 'search' : '', [['', 'then hold'], ['search', 'then look for player']], v => { const n = { ...a }; if (v) n.search = true; else delete n.search; put(n); }));
      break;
    case 'spawn': {
      const o = a.over || {}, ov = (k, v) => { const n = { ...o }; setOr(n, k, v); put({ ...a, over: n }); };
      main.appendChild(nameBox(E, 'soldier', a.name, v => put({ ...a, name: v })));
      const more = el('div', 'lopts');
      const ck = (k, label, tip) => { const l = el('label', 'lchk'); const c = el('input'); c.type = 'checkbox'; c.checked = !!o[k]; c.onchange = () => { const n = { ...o }; setOr(n, k, c.checked); if (c.checked) for (const x of TAG_EXCLUDES[k] || []) delete n[x]; put({ ...a, over: n }); }; l.append(c, ' ' + label); l.title = tip; return l; };
      const routes = choicesFor(doc, 'route');
      more.append(ck('alerted', 'alerted', 'Come in alerted: they know the player is about, not where'), ck('combat', 'combat', 'Come in knowing where the player is, to fight him'), ck('stick', 'stick to route', 'Keep to the route even when he sees the player'),
        select(o.pace || '', [['', 'usual pace'], ['walk', 'walk'], ['run', 'run']], v => ov('pace', v)),
        select(o.route || '', [['', 'usual route'], ...routes, ...(o.route && !routes.some(([v]) => v === o.route) ? [[o.route, o.route + ' (missing)']] : [])], v => ov('route', v)),
        select(o.atEnd || '', [['', 'usual end'], ['patrol', 'then patrol'], ['hold', 'then hold'], ['attack', 'then attack'], ['search', 'then look for player']], v => ov('atEnd', v)));
      const mx = numIn(a.max, v => put({ ...a, max: v === null ? null : Math.max(1, Math.round(v)) }), { min: 1, placeholder: 'max' }); mx.title = 'Skip this run while this many of them are still alive (blank: no limit)';
      more.appendChild(mx);
      main.appendChild(more);
      break;
    }
    default: if (A.ref) main.appendChild(nameBox(E, A.ref, a.name, v => put({ ...a, name: v })));
  }
  r.append(main, tools);
  const p = problem(doc, text, true); if (p) r.appendChild(el('div', 'lerr', p));
  return r;
}

// ---------------------------------------------------------------- a condition or action as text
// a text box with the words that fit where the cursor is (↑↓ to pick, Tab or Enter to put it in), what the word before the cursor
// does, and a red line once you stop typing if it can't be read
function wordBox(E, value, isAct, on, placeholder) {
  const doc = E.doc(), wrap = el('div', 'lbox');
  const i = el('input'); i.type = 'text'; i.value = value || ''; i.placeholder = placeholder || '';
  const help = el('div', 'lhelp'), err = el('div', 'lerr'), sug = el('div', 'lsug');
  let wanted = null;   // the kind of name the words before the cursor ask for, to say how to make one when there is none
  const names = kind => { wanted = kind; return kind === 'flag' ? flagsOf(doc) : choicesFor(doc, kind).map(([v]) => v); };   // a group's name, not its shapes' ids
  let list = [], hi = 0, errT = 0;
  // the words that fit after the words before the cursor
  const fits = before => {
    const w = before.split(/\s+/).filter(Boolean), last = w[w.length - 1];
    if (isAct) {
      if (!w.length) return Object.keys(ACTIONS);
      const A = ACTIONS[w[0]]; if (!A) return Object.keys(ACTIONS);
      if (w.length === 1) return A.ref ? names(A.ref) : w[0] === 'fade' ? ['in'] : w[0] === 'end' ? ['fail'] : [];
      if (w[0] === 'goto') return w.length === 2 ? names('marker') : ['walk', 'search'];
      if (w[0] === 'sound') return w.length === 1 ? Object.keys(LOGIC_SOUNDS) : ['at=', 'fade=', 'gain='];
      if (w[0] === 'spawn') return ['alerted', 'combat', 'walk', 'run', 'stick', 'route=', 'atEnd=', 'max='];
      return [];
    }
    if (!last || ['and', 'or', 'not', '('].includes(last)) return [...Object.keys(ATOMS), 'not', '('];
    const atom = [...w].reverse().find(x => ATOMS[x]), A = ATOMS[atom];
    const since = w.slice(w.lastIndexOf(atom) + 1);
    if (A && A.count && since.length === 0) return ['any', ...(A.all ? ['all'] : []), ...names(A.ref)];
    if (A && A.count && (since[0] === 'any' || since[1] === 'of') && since.length === (since[0] === 'any' ? 1 : 2)) return names(A.ref);
    if (A && A.count && /^\d+$/.test(since[0]) && since.length === 1) return ['of'];
    if (A && A.ref && since.length === 0) return names(A.ref);
    return ['and', 'or', ')'];
  };
  const verbBefore = before => { const w = before.split(/\s+/).filter(Boolean); return isAct ? ACTIONS[w[0]] : ATOMS[[...w].reverse().find(x => ATOMS[x])]; };
  const show = (live = true) => {
    const at = i.selectionStart ?? i.value.length, before = i.value.slice(0, at), word = (before.match(/[\w=-]*$/) || [''])[0];
    const V = verbBefore(before); help.textContent = V && document.activeElement === i ? V.help : '';
    sug.innerHTML = ''; list = [];
    if (document.activeElement === i) {
      wanted = null;
      list = [...new Set(fits(before.slice(0, before.length - word.length)))].filter(x => x.startsWith(word) && x !== word).slice(0, 30);
      hi = Math.min(hi, Math.max(0, list.length - 1));
      list.forEach((c, k) => { const b = el('span', k === hi ? 'on' : '', c); b.onmousedown = ev => { ev.preventDefault(); put(c); }; sug.appendChild(b); });
      if (!list.length && !word && wanted && !names(wanted).length) sug.appendChild(el('i', 'ldim', `no ${WHAT[wanted] || wanted} in this level yet` + (HOW_TO[wanted] ? `: ${HOW_TO[wanted]}` : '')));
    }
    clearTimeout(errT);
    const check = () => { const p = problem(doc, i.value, isAct); err.textContent = p; i.classList.toggle('bad', !!p); };
    if (live) errT = setTimeout(check, 700); else check();
  };
  const put = c => {
    const at = i.selectionStart ?? i.value.length, before = i.value.slice(0, at), word = (before.match(/[\w=-]*$/) || [''])[0];
    const head = before.slice(0, at - word.length), tail = i.value.slice(at);
    i.value = head + c + (c.endsWith('=') ? '' : ' ') + tail.replace(/^\S*/, '').replace(/^ /, '');
    const pos = (head + c).length + (c.endsWith('=') ? 0 : 1); i.setSelectionRange(pos, pos); hi = 0; show();
  };
  i.onkeydown = ev => {
    if (!list.length) return;
    if (ev.key === 'ArrowDown') { hi = (hi + 1) % list.length; show(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { hi = (hi + list.length - 1) % list.length; show(); ev.preventDefault(); }
    else if (ev.key === 'Tab' || (ev.key === 'Enter' && list.length)) { put(list[hi]); ev.preventDefault(); }
  };
  i.oninput = () => { hi = 0; show(); }; i.onkeyup = ev => { if (!['ArrowDown', 'ArrowUp'].includes(ev.key)) show(); }; i.onfocus = () => show(); i.onclick = () => show();
  i.onblur = () => { sug.innerHTML = ''; help.textContent = ''; show(false); };
  i.onchange = () => on(i.value.trim());   // (the caller keeps undo and redraws)
  wrap.append(i, sug, help, err); show(false);
  return wrap;
}

// ---------------------------------------------------------------- templates
// an objective about shape s (a soldier: kill; a thing that breaks: destroy; take: find; use: use; a zone: reach; a shut door: open),
// or null. Its words: the shape's name, else its model, else what it is; a group of several gets a live count (1/3)
const words = t => String(t).replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
export function objectiveFor(doc, s) {
  if (!s) return null;
  const n = s.name || s.id, many = s.name ? doc.shapes.filter(x => x.name === s.name).length > 1 : false, count = many ? ' ({n}/{of})' : '';
  const thing = s.name ? words(s.name) : s.kind === 'model' ? words(s.model || 'thing') : s.kind === 'zone' ? 'target area' : words(s.kind);
  if (s.kind === 'enemy') return { verb: 'Kill', text: `Kill the ${s.name ? thing : (s.officer ?? /officer/i.test(s.soldier || '')) ? 'officer' : 'soldier'}${count}`, done: `killed ${n}` };
  if (s.type === 'point' && (s.use === 'explosive' || s.use === 'smash' || s.use === 'target' || s.fragile)) return { verb: 'Destroy', text: `Destroy the ${thing}${count}`, done: `destroyed ${n}` };
  if (s.type === 'point' && s.use === 'take') return { verb: 'Find', text: `Find the ${thing}`, done: `taken ${n}` };
  if (s.type === 'point' && s.use) return { verb: 'Use', text: `Use the ${thing}`, done: `used ${n}` };
  if (s.kind === 'zone') return { verb: 'Reach', text: `Reach the ${thing}`, done: `entered ${n}` };
  if (s.kind === 'door' && s.open === false) return { verb: 'Open', text: `Open the ${s.name ? thing : 'door'}`, done: `opened ${n}` };
  return null;
}
function objectiveTemplates(doc, picked) {
  const objs = doc.logic?.objectives || [], last = objs[objs.length - 1], mine = objectiveFor(doc, picked);
  const breakable = doc.shapes.find(s => s.type === 'point' && (s.use === 'explosive' || s.use === 'smash' || s.fragile));
  const T = (label, text, done, show) => ({ label, make: () => ({ text, ...(done ? { done } : {}), ...(show ? { show } : {}) }) });
  const nm = (k, f) => firstOf(doc, k, f);
  const said = (k, f) => { const v = nm(k, null); return v && doc.shapes.some(x => x.name === v) ? v : f; };   // in the objective's words: a name, never a bare id like s2
  const like = (label, s, fallback) => { const m = s && objectiveFor(doc, s); return m ? T(label, m.text, m.done) : { ...fallback, label }; };   // as Make it an objective words it (a count only for a group)
  return [
    ...(mine ? [T(`From the picked ${picked.name || picked.id}: ${mine.text.replace(/ \(\{n\}\/\{of\}\)$/, '')}`, mine.text, mine.done)] : []),
    T('Blank objective', 'New objective'),
    like('Destroy things (counts n / of)', breakable, T('', 'Destroy the targets ({n}/{of})', `destroyed ${nm('item', 'targets')}`)),
    like('Kill a soldier or group', doc.shapes.find(s => s.kind === 'enemy' && (s.name || s.id) === nm('soldier', null)), T('', 'Kill the officer', 'killed officer')),
    T('Kill every soldier', 'Eliminate all enemy soldiers', 'killed all'),
    T('Reach a place (zone)', `Reach the ${said('zone', 'target area')}`, `entered ${nm('zone', 'targetZone')}`),
    T('Pick something up', `Find the ${said('carry', 'papers')}`, `taken ${nm('carry', 'papers')}`),
    T('Use something (F)', `Use the ${said('item', 'radio')}`, `used ${nm('item', 'radio')}`),
    ...(last ? [T(`Next one: given when ${last.id} is done`, 'New objective', '', `done ${last.id}`)] : []),
  ];
}
function ruleTemplates(doc) {
  const objs = doc.logic?.objectives || [], need = objs.filter(o => !o.optional), first = objs[0];
  const hid = doc.shapes.find(s => s.kind === 'enemy' && s.hidden), troops = hid ? hid.name || hid.id : firstOf(doc, 'soldier', 'soldiers');
  const zone = firstOf(doc, 'zone', 'myZone'), door = firstOf(doc, 'door', 'myDoor'), done1 = first ? `done ${first.id}` : 'time 30';
  const T = (label, id, r) => ({ label, id, make: () => r });
  const failing = objs.find(o => o.fail);
  return [
    T('Blank rule', 'rule', {}),
    T('Mission complete when every objective is done', 'win', { when: need.length ? need.map(o => 'done ' + o.id).join(' and ') : 'time 60', do: ['wait 2', 'fade 3', 'end'] }),
    T('Mission failed when…', 'lose', { when: failing ? `failed ${failing.id}` : `spotted ${firstOf(doc, 'soldier', 'guards')}`, do: ["end fail 'You were spotted'"] }),
    T('Unlock a door when an objective is done', 'openDoor', { when: done1, do: [`unlock ${door}`, "say 'The door is unlocked.'"] }),
    T('Ambush when the player walks into a zone', 'ambush', { when: `entered ${zone}`, do: [`spawn ${troops} combat`] }),
    T('Waves of soldiers (every 45 s, 3 times)', 'waves', { when: done1, delay: 10, every: 45, times: 3, do: [`spawn ${troops} combat run max=6`, "say 'Achtung! Verstärkung!'"] }),
    T('Checkpoint when an objective is done', 'save', { when: done1, do: ['checkpoint'] }),
    T('A line on screen in a zone', 'line', { when: `entered ${zone}`, do: ["say 'Something to say here.'"] }),
    T('Custom event (named here, Claude builds it)', 'event', { when: done1, do: ["event 'Describe what happens'"] }),
  ];
}
function templateMenu(label, items, pickIt) {
  const s = el('select', 'ltpl'); const o0 = el('option', '', label); o0.value = ''; s.appendChild(o0);
  items.forEach((t, k) => { const o = el('option', '', t.label); o.value = k; s.appendChild(o); });
  s.onchange = () => { if (s.value !== '') pickIt(items[+s.value]); s.value = ''; };
  return s;
}

// ---------------------------------------------------------------- the Logic tab
function refresh(E) { const r = document.getElementById('right'), t = r ? r.scrollTop : 0; E.panels(); E.redraw(); if (r) r.scrollTop = t; }
const freeId = (pre, l) => { if (!l.some(o => o.id === pre)) return pre; let n = 2; while (l.some(o => o.id === pre + n)) n++; return pre + n; };
const timingWords = r => {
  const w = [];
  if (r.delay) w.push(`after ${r.delay} s`);
  if (r.every) w.push(`every ${r.every} s` + (r.times ? `, ${r.times} times` : '') + (r.until ? `, until ${describeCondition(r.until) || r.until}` : ''));
  if (r.repeat) w.push('each time');
  return w.join(', ');
};
function ruleSentence(r) {
  const when = r.when ? describeCondition(r.when) || r.when : 'another rule runs it', t = timingWords(r);
  const acts = actionList(r.do).map(x => { try { return describeAction(parseAction(String(x))); } catch { return x; } });
  return `When ${when}${t ? ` (${t})` : ''} → ${acts.length ? acts.join(', ') : 'nothing yet'}`;
}
function objSentence(o) {
  const g = o.show ? 'given when ' + (describeCondition(o.show) || o.show) : 'given at the start';
  const d = o.done ? 'done when ' + (describeCondition(o.done) || o.done) : 'completed by a rule';
  return `${g} · ${d}` + (o.fail ? ' · fails when ' + (describeCondition(o.fail) || o.fail) : '') + (o.optional ? ' · optional' : '');
}
// rules that mention objective id: [rule id, how]
function rulesAbout(doc, id) {
  const out = [];
  for (const r of doc.logic?.rules || []) {
    const how = new Set();
    for (const k of ['when', 'until']) if (r[k]) { try { for (const [n, kind] of namesIn(r[k], false)) if (kind === 'objective' && n === id) how.add('waits on it'); } catch { /* bad */ } }
    for (const t of actionList(r.do)) { try { const a = parseAction(String(t)); if (ACTIONS[a.verb].ref === 'objective' && a.name === id) how.add(a.verb === 'text' ? 'rewords it' : a.verb + 's it'); } catch { /* bad */ } }
    if (how.size) out.push([r.id, [...how].join(', ')]);
  }
  return out;
}

// a done condition whose first killed / destroyed test is about several (killed all, or a name on more than one shape): worth a live count
function countable(doc, text) {
  let c = null; try { c = splitCondition(text); } catch { return false; }
  const t = c && c.tests.find(t => !t.not && (t.atom === 'killed' || t.atom === 'destroyed'));
  return !!t && (t.name === null || doc.shapes.filter(s => s.name === t.name).length > 1);
}
export function logicPanel(P, E) {
  const doc = E.doc(); if (!doc) return;
  const lg = doc.logic || {}, objs = lg.objectives || [], rules = lg.rules || [];
  const list = key => { doc.logic ||= {}; return (doc.logic[key] ||= []); };
  const tidy = () => { if (doc.logic && !doc.logic.objectives?.length) delete doc.logic.objectives; if (doc.logic && !doc.logic.rules?.length) delete doc.logic.rules; if (doc.logic && !Object.keys(doc.logic).length) delete doc.logic; };
  const change = f => { E.commit(); f(); tidy(); refresh(E); };
  // one shape picked: its own logic only (Show all logic for the rest)
  const sel = E.selected && E.selected();
  if ((sel?.id || null) !== filterOf) { filterOf = sel?.id || null; showAll = false; kept.clear(); }
  if (scrollTo) kept.add(scrollTo);
  const about = sel && !showAll ? new Set(usesOf(doc, sel).map(([k]) => k)) : null;
  const shown = key => !about || about.has(key) || kept.has(key);
  if (sel) {
    const who = sel.name ? `${sel.name} (${sel.id})` : sel.id, no = objs.filter(o => shown('o:' + o.id)).length, nr = rules.filter(r => shown('r:' + r.id)).length;
    const bar = el('div', 'lcheck lfilter');
    bar.appendChild(el('span', '', about ? `Logic of ${who}, ${shapeWord(sel)}: ${no} objective${no === 1 ? '' : 's'}, ${nr} rule${nr === 1 ? '' : 's'}` : `All the level's logic (${who} is picked)`));
    const b = E.btn(about ? 'Show all logic' : `Only ${sel.name || sel.id}'s`, () => { showAll = !showAll; refresh(E); }, about ? 'Every objective and rule of the level' : 'Only the objectives and rules that use the picked shape');
    bar.appendChild(b); P.appendChild(bar);
  }

  // ---- the mission check
  const R0 = refs(doc), none = Object.keys(HOW_TO).filter(k => R0[k] && !R0[k].size);   // a missing name of a kind the level has none of: say how to make one
  const how = m => { const k = none.find(k => m.includes(`no ${WHAT[k] || k} "`)); return k ? `${m}: there are none yet; ${HOW_TO[k]}` : m; };
  const probs = []; logicProblems(doc, doc.shapes, (m, at) => probs.push([how(m), at || {}]), extra);
  const byCard = new Map(); for (const [m, at] of probs) { const k = at.obj ? 'o:' + at.obj : at.rule ? 'r:' + at.rule : null; if (k) byCard.set(k, [...(byCard.get(k) || []), m]); }
  const chk = el('div', 'lcheck ' + (probs.length ? 'warn' : 'ok'));
  if (!probs.length) chk.textContent = (objs.length || rules.length) ? '✓ Mission logic: no problems found' : 'No objectives or rules yet: start with the templates below.';
  else {
    const d = el('details'); d.open = probs.length <= 6;
    d.appendChild(el('summary', '', `⚠ ${probs.length} problem${probs.length > 1 ? 's' : ''} in the mission logic`));
    for (const [m, at] of probs) {
      const li = el('div', 'lprob', m); li.title = 'Show where it is';
      const win = /^no rule ends the mission/.test(m) && ruleTemplates(doc).find(t => t.id === 'win');   // the fix is one click: the template
      if (win) { li.textContent = m.replace(/ \(editor: .*\)$/, ''); li.appendChild(el('b', 'lfix', ' Click: add "Mission complete when every objective is done"')); li.title = 'Add that rule'; }
      li.onclick = () => {
        if (win) { change(() => { const l = list('rules'), r = { id: freeId(win.id, l), ...structuredClone(win.make()) }; l.push(r); open.add('r:' + r.id); scrollTo = 'r:' + r.id; }); return; }
        if (at.shape) { E.tab('shape'); E.select(at.shape); return; }
        const k = at.obj ? 'o:' + at.obj : at.rule ? 'r:' + at.rule : null; if (!k) return;
        open.add(k); scrollTo = k; refresh(E);
      };
      d.appendChild(li);
    }
    chk.appendChild(d);
  }
  P.appendChild(chk);
  // ---- custom events: what is built in code, what still needs telling Claude
  const evs = eventsIn(doc);
  if (evs.length) {
    const todo = [...new Set(evs.map(e => e.name))].filter(n => !extra.events.has(n));
    const box = el('details', 'lcheck ' + (todo.length ? 'todo' : 'ok')); box.open = todo.length > 0;
    box.appendChild(el('summary', '', todo.length ? `✎ ${todo.length} custom event${todo.length > 1 ? 's' : ''} to build` : `✓ ${new Set(evs.map(e => e.name)).size} custom event(s), all built`));
    for (const n of [...new Set(evs.map(e => e.name))]) {
      const rs = evs.filter(e => e.name === n).map(e => e.rule), li = el('div', 'lprob', `${extra.events.has(n) ? '✓' : '•'} "${n}" (rule ${rs.join(', ')})`);
      li.title = 'Open the rule'; li.onclick = () => { open.add('r:' + rs[0]); scrollTo = 'r:' + rs[0]; refresh(E); }; box.appendChild(li);
    }
    if (todo.length) box.appendChild(el('div', 'ldim', `Tell Claude what each one does; it builds them in src/levels/${E.levelId()}/events.js under these names. Until then they do nothing in the game.`));
    P.appendChild(box);
  }

  // ---- a card: a folding header (chevron, id, sentence, problem count) and its body when open
  const card = (key, def, title, sentence, body) => {
    const c = el('div', 'lcard' + (open.has(key) ? ' open' : '') + (marks.key === key ? ' on' : '')); c.dataset.key = key;
    const hd = el('div', 'lhead'), n = (byCard.get(key) || []).length;
    hd.append(el('span', 'lchev', open.has(key) ? '▾' : '▸'), el('span', 'lid', def.id), el('span', 'ltitle', String(title).replace(/\{n\}/g, 'n').replace(/\{of\}/g, 'of')));
    if (n) { const b = el('span', 'lbadge', '⚠ ' + n); b.title = byCard.get(key).join('\n'); hd.appendChild(b); }
    const s = el('div', 'lsentence', sentence); s.onclick = () => hd.onclick();
    hd.onclick = () => { if (open.has(key)) { open.delete(key); if (marks.key === key) clearMarks(); } else { open.add(key); pick(E, key, def); } refresh(E); };
    c.append(hd, s);
    if (!open.has(key)) return c;
    if (scrollTo === key && marks.key !== key) pick(E, key, def);
    for (const m of byCard.get(key) || []) c.appendChild(el('div', 'lerr', m));
    body(c);
    return c;
  };
  const tools = (arr, i, key) => {
    const b = el('div', 'btns lcardtools');
    const mv = d => () => { const j = i + d; if (j < 0 || j >= arr.length) return; change(() => { [arr[i], arr[j]] = [arr[j], arr[i]]; }); };
    b.append(E.btn('↑', mv(-1), 'Move up'), E.btn('↓', mv(1), 'Move down'),
      E.btn('Duplicate', () => change(() => { const c = structuredClone(arr[i]); c.id = freeId(c.id.replace(/\d+$/, ''), arr); arr.splice(i + 1, 0, c); open.add(key[0] + ':' + c.id); scrollTo = key[0] + ':' + c.id; })),
      E.btn('Delete', () => change(() => { arr.splice(i, 1); open.delete(key); clearMarks(); }), 'Delete it (Ctrl+Z brings it back)'));
    return b;
  };
  const idBox = (o, arr, pre) => textIn(o.id, v => {
    v = v.trim(); if (v === o.id) return;
    const what = pre === 'o:' ? 'objective' : 'rule';
    const why = !NAME.test(v) ? 'an id is letters, digits, _ or -, starting with a letter (no spaces)' : RESERVED.has(v) ? `"${v}" is a word of the logic itself` : arr.some(x => x !== o && x.id === v) ? `another ${what} is called ${v}` : '';
    if (why) { E.status(`Id not changed: ${why}`, 'bad'); refresh(E); return; }
    E.commit(); const old = o.id; o.id = v; if (open.delete(pre + old)) open.add(pre + v);
    if (marks.key === pre + old) marks.key = pre + v;
    const n = renameRefs(doc, old, v, what);
    E.status(`Renamed ${what} ${old} to ${v}` + (n ? `, and in ${n} place(s) that use it` : ''), 'good'); refresh(E);
  }, '', 'lidbox');
  // a field that is a condition, or nothing: [label for nothing, label for a condition]
  const condField = (label, o, k, key, none, some, empty, tip) => {
    const f = el('div', 'lfield'), has = o[k] !== undefined && o[k] !== '';
    const top = el('div', 'row'); top.appendChild(el('span', '', label)); if (tip) top.title = tip;
    top.appendChild(select(has || wantCond.has(key + k) ? 'when' : 'none', [['none', none], ['when', some]], v => {
      if (v === 'none') { wantCond.delete(key + k); change(() => { delete o[k]; }); }
      else { wantCond.add(key + k); refresh(E); }
    }));
    f.appendChild(top);
    if (has || wantCond.has(key + k)) f.appendChild(condEditor(E, key + k, o[k], v => { setOr(o, k, v); }, empty, key.startsWith('o:') ? o.id : null));
    return f;
  };

  // ---- objectives
  const oh = el('div', 'lsec'); oh.append(el('h3', '', about ? `Objectives (${objs.filter(o => shown('o:' + o.id)).length} of ${objs.length})` : `Objectives (${objs.length})`),
    templateMenu('+ Objective…', objectiveTemplates(doc, E.selected && E.selected()), t => change(() => { const l = list('objectives'), o = { id: freeId('obj' + (l.length + 1), l), ...t.make() }; l.push(o); open.add('o:' + o.id); scrollTo = 'o:' + o.id; })));
  P.appendChild(oh);
  if (extra.objectives.length) E.note(P, `This level's data.js has objectives first: ${extra.objectives.join(', ')}.`);
  if (about && objs.length && !objs.some(o => shown('o:' + o.id))) P.appendChild(el('div', 'ldim lempty', `No objective uses ${sel.name || sel.id}.`));
  if (!objs.length) P.appendChild(el('div', 'ldim lempty', 'No objectives. Quickest: click the thing on the map (a soldier, a radio with a Use, a zone), then + Objective… → From the picked …, or the Shape tab\'s Make it an objective. The player sees these on screen; rules can wait on them (done …).'));
  objs.forEach((o, i) => {
    const key = 'o:' + o.id;
    if (!shown(key)) return;
    P.appendChild(card(key, o, o.text || '(no text)', objSentence(o), c => {
      const tx = textIn(o.text, v => change(() => { o.text = v; }), 'what the player reads', 'lwide');
      const tr = row('Text', tx);
      if (o.done && countable(doc, o.done) && !/\{n\}/.test(o.text || '')) tr.appendChild(E.btn('+ n/of', () => change(() => { o.text = (o.text || '').trim() + ' ({n}/{of})'; }), 'Add a live count: (1/2), (2/2)… of the first killed or destroyed test in Done when'));
      c.append(row('Id', idBox(o, objs, 'o:')), tr);
      c.appendChild(condField('Given', o, 'show', key, 'at the start', 'when…', 'Add a test: given once it is true.', 'When the player gets this objective'));
      c.appendChild(condField('Done', o, 'done', key, 'only by a rule (complete)', 'when…', 'Add a test: done once it is true.', 'When it is ticked off'));
      c.appendChild(condField('Fails', o, 'fail', key, 'never', 'when…', 'Add a test: it fails once it is true (struck out in red; a rule can end the mission on failed …).', 'When it fails (e.g. the officer escapes)'));
      const op = el('label', 'lchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!o.optional; cb.onchange = () => change(() => setOr(o, 'optional', cb.checked));
      op.append(cb, ' optional (not needed for the mission)'); c.appendChild(row('', op));
      const about = rulesAbout(doc, o.id);
      if (about.length) {
        const r = el('div', 'lsug lnames'); for (const [rid, how] of about) { const b = el('span', '', `${rid}: ${how}`); b.title = 'Open that rule'; b.onclick = ev => { ev.stopPropagation(); open.add('r:' + rid); scrollTo = 'r:' + rid; refresh(E); }; r.appendChild(b); }
        c.appendChild(row('Rules', r));
      }
      c.appendChild(tools(objs, i, key));
    }));
  });

  // ---- rules
  const rh = el('div', 'lsec'); rh.append(el('h3', '', about ? `Rules (${rules.filter(r => shown('r:' + r.id)).length} of ${rules.length})` : `Rules (${rules.length})`),
    templateMenu('+ Rule…', ruleTemplates(doc), t => change(() => { const l = list('rules'), r = { id: freeId(t.id, l), ...structuredClone(t.make()) }; l.push(r); open.add('r:' + r.id); scrollTo = 'r:' + r.id; })));
  P.appendChild(rh);
  if (about && rules.length && !rules.some(r => shown('r:' + r.id))) P.appendChild(el('div', 'ldim lempty', `No rule uses ${sel.name || sel.id}.`));
  if (!rules.length) P.appendChild(el('div', 'ldim lempty', 'No rules. A rule waits for something (When) and then does things (Do): open a door, bring in soldiers, end the mission.'));
  rules.forEach((r, i) => {
    const key = 'r:' + r.id;
    if (!shown(key)) return;
    P.appendChild(card(key, r, r.note || '', ruleSentence(r), c => {
      c.appendChild(row('Id', idBox(r, rules, 'r:')));
      c.appendChild(condField('When', r, 'when', key, 'only when another rule runs it', 'when…', 'Add a test: it runs once it is true.', 'What starts it'));
      // the actions
      const dos = actionList(r.do), setDo = l => { const v = l.filter(Boolean); if (v.length) r.do = v; else delete r.do; };
      const da = el('div', 'lfield'); da.appendChild(el('div', 'lflabel', 'Do, in order'));
      if (!dos.length) da.appendChild(el('div', 'ldim lempty', 'Nothing yet: add an action.'));
      dos.forEach((t, j) => da.appendChild(actionRow(E, t,
        v => { if (v !== t) change(() => { const l = [...dos]; l[j] = v; setDo(l); }); },
        () => change(() => { const l = [...dos]; l.splice(j, 1); setDo(l); }),
        d => { const k = j + d; if (k < 0 || k >= dos.length) return; change(() => { const l = [...dos]; [l[j], l[k]] = [l[k], l[j]]; setDo(l); }); }, r.id)));
      const add = el('select', 'ltpl'); const o0 = el('option', '', '+ Add an action…'); o0.value = ''; add.appendChild(o0);
      for (const [g, m] of ACTION_GROUPS) { const og = el('optgroup'); og.label = g; for (const [v, l] of Object.entries(m)) { const o = el('option', '', l); o.value = v; og.appendChild(o); } add.appendChild(og); }
      add.onchange = () => { const v = add.value; if (v) change(() => setDo([...dos, actionText(defaultAction(doc, v, r.id))])); };
      da.appendChild(add);
      c.appendChild(da);
      // timing
      const tm = el('details', 'ltiming'); tm.open = !!(r.delay || r.every || r.times || r.until || r.repeat);
      tm.appendChild(el('summary', '', 'Timing and repeats: ' + (timingWords(r) || 'once, as soon as When is true')));
      const timer = (k, tip) => { const n = numIn(r[k], v => change(() => { if (v === null) delete r[k]; else if (v >= 0) r[k] = v; }), { min: 0, step: k === 'times' ? 1 : 0.5, placeholder: '-' }); n.title = tip; return n; };
      tm.append(row('Wait first', timer('delay', 's from When coming true to the first run'), el('span', 'ldim', 's')),
        row('Then every', timer('every', 's between runs after the first (waves)'), el('span', 'ldim', 's,'), timer('times', 'runs in all (blank: no limit)'), el('span', 'ldim', 'times in all')));
      if (r.every || r.until) tm.appendChild(condField('Stop when', r, 'until', key, 'never', 'when…', 'Add a test: no more runs once it is true.', 'Ends the repeats early'));
      const rp = el('label', 'lchk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!r.repeat; cb.onchange = () => change(() => setOr(r, 'repeat', cb.checked));
      rp.append(cb, ' repeat each time When comes true'); tm.appendChild(row('', rp));
      c.appendChild(tm);
      c.appendChild(row('Note', textIn(r.note, v => change(() => setOr(r, 'note', v.trim())), 'your own comment (shown on the card)', 'lwide')));
      c.appendChild(tools(rules, i, key));
    }));
  });
  E.note(P, 'Click a card to open it: the map outlines what it tests (green) and acts on (orange); ⌖ finds a thing on the map. Hidden shapes are drawn faint. Ctrl+Z undoes. Guide: docs/logic.md.');
  if (scrollTo) { const k = scrollTo; scrollTo = null; requestAnimationFrame(() => { const c = [...P.querySelectorAll('.lcard')].find(x => x.dataset.key === k); if (c) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); }
}

// ---------------------------------------------------------------- the point panel's Logic section
export function pointLogic(P, s, E) {
  const doc = E.doc(), models = E.models();
  const h = document.createElement('h3'); h.textContent = 'Logic'; P.appendChild(h);
  const soldier = s.kind === 'enemy';
  P.appendChild(E.field('Hidden at start', E.check(s.hidden, v => setOr(s, 'hidden', v))));
  if (!soldier && !['spawn', 'marker', 'note', 'door', 'window', 'stairs'].includes(s.kind)) {
    // a model with a wreck of its own (<model>_destroyed: every flak gun and flak vehicle, the radios...) turns into it unless another is picked
    const ownWreck = s.kind === 'model' && models[s.model + '_destroyed'] ? s.model + '_destroyed' : null;
    P.appendChild(E.field('Use (F)', E.choice(s.use || '', [['', '(none)'], ...USES.map(u => [u, u])], v => {
      setOr(s, 'use', v);
      if (!v) for (const k of ['prompt', 'hold', 'fuse', 'wreck']) delete s[k];
      else if (ownWreck && !s.wreck && ['explosive', 'smash', 'target'].includes(v)) s.wreck = ownWreck;
    })));
    if (s.use) {
      const pr = E.text(s.prompt, v => setOr(s, 'prompt', v.trim())); pr.placeholder = '(the use\'s own)';
      P.appendChild(E.field('Prompt', pr));
      P.appendChild(E.field('Hold F s', E.num(s.hold ?? '', v => setOr(s, 'hold', v), { step: 0.5, min: 0 })));
      const ruined = n => /destroy|wreck|burnt|broken/i.test(n), modelList = (cur, first) => [...Object.keys(models).filter(n => first(n) || n === cur).map(n => [n, n]), ...Object.keys(models).filter(n => !first(n) && n !== cur).map(n => [n, n])];
      const f = E.field('Fragile', E.check(s.fragile, v => setOr(s, 'fragile', v))); f.title = 'A shot or a blast that reaches it destroys it too (a radio)'; P.appendChild(f);
      const breaks = s.use === 'explosive' || s.use === 'smash' || s.use === 'target' || s.fragile;
      if (breaks) {
        const dflt = s.use === 'smash' || (s.fragile && s.use !== 'explosive') ? 'sparks' : 'blast';
        const ef = E.field('Effect', E.choice(s.effect || '', [['', `(${dflt})`], ...EFFECTS.map(x => [x, { blast: 'explosion', sparks: 'sparks', smoke: 'smoke only' }[x]])], v => setOr(s, 'effect', v)));
        ef.title = 'What destroying it looks like'; P.appendChild(ef);
        P.appendChild(E.field('Wreck', E.choice(s.wreck || '', [['', '(none: just smoke)'], ...modelList(s.wreck, ruined)], v => setOr(s, 'wreck', v))));
      }
      if (s.use === 'explosive') {
        P.appendChild(E.field('Fuse s', E.num(s.fuse ?? '', v => setOr(s, 'fuse', v), { step: 0.5, min: 0 })));
        const bm = E.field('Bomb', E.choice(s.bomb || '', [['', '(default bomb)'], ...modelList(s.bomb, n => /bomb|charge|explosive|tnt/i.test(n))], v => setOr(s, 'bomb', v)));
        bm.title = 'The time bomb put on it while it ticks (core/config/logic.js ITEMS.bombModel by default)'; P.appendChild(bm);
      }
      if (breaks && (s.effect || (s.use === 'explosive' ? 'blast' : '')) === 'blast') {
        const bl = E.field('Blast × grenade', E.num(s.blast ?? '', v => setOr(s, 'blast', v), { step: 0.5, min: 0.5 })); bl.title = 'Blast radius and fireball in grenades (blank: ITEMS.blast, 2.5); 2 and up is a big one: the giant explosion sound and the screen shaking within 50 m'; P.appendChild(bl);
      }
    }
  }
  if (!soldier && s.kind !== 'spawn') {
    const takes = [...new Set(doc.shapes.filter(t => t.type === 'point' && t.use === 'take').map(t => t.name || t.id))];
    if (s.use || (s.kind === 'door' && s.open === false && s.locked)) P.appendChild(E.field('Needs', E.choice(s.needs || '', [['', '(nothing)'], ...takes.map(n => [n, n]), ...(s.needs && !takes.includes(s.needs) ? [[s.needs, s.needs + ' (missing)']] : [])], v => setOr(s, 'needs', v))));
  }
  const isMG = t => t.type === 'point' && t.kind === 'model' && (t.model === 'mg34' || t.model === 'mg42');
  if (isMG(s)) {   // a machine gun: a soldier fixed to it (enemies/mgman.js), stood behind it on its floor
    const gunners = doc.shapes.filter(t => t.kind === 'enemy' && (t.mount === s.id || (s.name && t.mount === s.name)));
    const b = document.createElement('div'); b.className = 'btns';
    b.appendChild(E.btn(gunners.length ? 'Add another gunner' : 'Add gunner', () => {
      const back = 0.9, r = s.rot || 0;   // behind its grip (the gun points along its turning dot, +z turned by rot)
      E.add({ type: 'point', kind: 'enemy', x: +(s.x - Math.sin(r) * back).toFixed(2), z: +(s.z - Math.cos(r) * back).toFixed(2), rot: r, soldier: 'panzergrenadier',
        weapon: 'luger', mount: s.name || s.id, ...(s.y ? { y: Math.max(0, +(s.y - 0.9).toFixed(2)) } : {}), ...(s.hidden ? { hidden: true } : {}) });
    }, 'A soldier who mans this gun and never moves: fires it in its arc, and his Luger at a player behind it. Pick his type and gun in his panel; y: the floor he stands on'));
    P.appendChild(b);
    if (gunners.length) E.note(P, 'Manned by ' + gunners.map(g => g.name || g.id).join(', ') + '.');
  }
  if (soldier) {
    const routes = doc.shapes.filter(r => r.kind === 'route'), rn = r => r.name || r.id;
    const mgs = doc.shapes.filter(isMG), mn = g => g.name || g.id;
    const mf = E.field('Mans MG', E.choice(s.mount || '', [['', '(none)'], ...mgs.map(g => [mn(g), mn(g) + ' (' + g.model + ')']), ...(s.mount && !mgs.some(g => mn(g) === s.mount || g.id === s.mount) ? [[s.mount, s.mount + ' (missing)']] : [])], v => setOr(s, 'mount', v)));
    mf.title = 'Fixed to this machine gun: never moves, fires it in its arc, and his own gun (a Luger unless set) at a player behind it';
    P.appendChild(mf);
    // his tags (SOLDIER_TAGS): mixed freely, except those that exclude each other (ticking one unticks the other)
    const tags = el('div', 'lopts');
    for (const [k, label, tip] of SOLDIER_TAGS) {
      const l = el('label', 'lchk'); l.title = tip;
      l.append(E.check(s[k], v => { setOr(s, k, v); if (v) for (const x of TAG_EXCLUDES[k] || []) delete s[x]; }), ' ' + label);
      tags.appendChild(l);
    }
    P.appendChild(E.field('Tags', tags));
    P.appendChild(E.field('Route', E.choice(s.route || '', [['', '(none)'], ...routes.map(r => [rn(r), rn(r)]), ...(s.route && !routes.some(r => rn(r) === s.route) ? [[s.route, s.route + ' (missing)']] : [])], v => setOr(s, 'route', v))));
    const rb = document.createElement('div'); rb.className = 'btns';
    rb.appendChild(E.btn('Draw route', () => E.startLine('route', [[s.x, s.z]], r => {   // a new route line from him, named after him, his route
      const base = (s.name || s.id) + 'Route'; let n = base, k = 2; while (doc.shapes.some(o => o.name === n)) n = base + k++;
      r.name = n; s.route = n;
    }), 'Click the points of his way in; double-click or Enter to finish. It becomes a named Logic route he goes along'));
    P.appendChild(rb);
    if (s.route) {
      P.appendChild(E.field('Pace', E.choice(s.pace || 'walk', PACES.map(p => [p, p]), v => setOr(s, 'pace', v === 'walk' ? '' : v))));
      P.appendChild(E.field('At end', E.choice(s.atEnd || 'patrol', AT_ENDS.map(a => [a, { patrol: 'patrol', hold: 'hold position', attack: 'attack player', search: 'look for player' }[a]]), v => setOr(s, 'atEnd', v === 'patrol' ? '' : v))));
      P.appendChild(E.field('Stick to route', E.check(s.stick, v => setOr(s, 'stick', v))));
    } else if (!s.mount) {   // no route: what he does where he stands (atEnd: enemies/route.js startPlan)
      const st = E.field('Then', E.choice(['search', 'attack'].includes(s.atEnd) ? s.atEnd : '', [['', 'stand guard'], ['search', 'look for player round here'], ['attack', 'attack player']], v => setOr(s, 'atEnd', v)));
      st.title = 'Look for player: he walks spot to spot round where he was placed, not knowing where the player is, and fights once he spots or hears him';
      P.appendChild(st);
    }
    E.note(P, 'Hidden: a rule brings him in. Alerted: knows where the player is. Route: he walks it once. Stick to route: even after he sees the player.');
  } else if (s.hidden) E.note(P, 'Hidden: not in the world until a rule brings in ' + (s.name || s.id) + '.');
}

// ---------------------------------------------------------------- the Shape tab: this shape in the mission logic
// the objectives and rules that mention shape s (by its id or its name), and a button that makes an objective of it
// the objectives and rules that mention shape s by its id or its name: [card key, label]
function usesOf(doc, s) {
  const lg = doc.logic || {}, ids = new Set([s.id, s.name].filter(Boolean)), uses = [];
  const has = (t, isAct) => { try { return namesIn(String(t), isAct).some(([n]) => ids.has(n)); } catch { return false; } };
  for (const o of lg.objectives || []) { const k = ['show', 'done', 'fail'].filter(k => o[k] && has(o[k], false)); if (k.length) uses.push(['o:' + o.id, `objective ${o.id} (${k.map(x => ({ show: 'given', done: 'done', fail: 'fails' })[x]).join(', ')})`]); }
  for (const r of lg.rules || []) if (['when', 'until'].some(k => r[k] && has(r[k], false)) || actionList(r.do).some(t => has(t, true))) uses.push(['r:' + r.id, `rule ${r.id}: ${ruleSentence(r)}`]);
  return uses;
}
export function shapeLinks(P, s, E) {
  const doc = E.doc(), uses = usesOf(doc, s);
  const mine = objectiveFor(doc, s), rule = ruleFor(doc, s);
  if (!uses.length && !mine && !rule && !s.name) return;
  const h = el('h3', '', 'Mission logic'); P.appendChild(h);
  const go = key => { open.add(key); scrollTo = key; E.tab('logic'); };
  if (uses.length) { const r = el('div', 'lsug lnames'); for (const [k, l] of uses) { const b = el('span', '', l); b.title = 'Open it in the Logic tab'; b.onclick = () => go(k); r.appendChild(b); } P.appendChild(row('Used by', r)); }
  else E.note(P, 'No objective or rule uses it yet.');
  if (mine) {
    const b = E.btn(`Make it an objective: ${mine.text.replace(/ \(\{n\}\/\{of\}\)$/, '')}`, () => {
      E.commit(); doc.logic ||= {}; const l = (doc.logic.objectives ||= []), o = { id: freeId('obj' + (l.length + 1), l), text: mine.text, done: mine.done }; l.push(o); go('o:' + o.id);
    }, 'A new objective, done when this is ' + { Kill: 'killed', Destroy: 'destroyed', Find: 'picked up', Use: 'used', Reach: 'reached', Open: 'opened' }[mine.verb] + (s.name ? ` (every shape named ${s.name})` : '') + '; it opens in the Logic tab to finish');
    const bb = el('div', 'btns'); bb.appendChild(b); P.appendChild(bb);
    if (!s.name && s.kind === 'enemy') E.note(P, 'Tip: give him a Name first (several soldiers, one name = a group: "Kill the guards (2/3)").');
  }
  // a rule that already does it (brings it in, unlocks it...; or, where the action is only a placeholder line, waits for the same):
  // open that one instead of making another, so one click never leaves two rules doing the same thing
  const same = rule && (doc.logic?.rules || []).find(r => (/^say /.test(rule.r.do[0]) ? r.when === rule.r.when : actionList(r.do).includes(rule.r.do[0])));
  if (same) {
    const b = E.btn(`Edit rule ${same.id}: ${rule.label}`, () => go('r:' + same.id), `${ruleSentence(same)}. It opens in the Logic tab, to change what starts it and what it does`);
    const bb = el('div', 'btns'); bb.appendChild(b); P.appendChild(bb);
  } else if (rule) {   // a rule started from it: what is usually done with this kind of shape, to finish in the Logic tab
    const b = E.btn(`Make a rule: ${rule.label}`, () => {
      E.commit(); doc.logic ||= {}; const l = (doc.logic.rules ||= []), r = { id: freeId(rule.id, l), ...rule.r }; l.push(r); go('r:' + r.id);
    }, `A new rule: ${ruleSentence(rule.r)}. It opens in the Logic tab, to change what starts it and what it does`);
    const bb = el('div', 'btns'); bb.appendChild(b); P.appendChild(bb);
  }
}
// the rule usually made for shape s (Make a rule, on the Shape tab): { label, id, r } or null. Its when, where nothing about s
// starts it, waits for the first objective (else 10 s), to be changed
function ruleFor(doc, s) {
  if (!s) return null;
  const n = s.name || s.id, objs = doc.logic?.objectives || [], after = objs.length ? `done ${objs[0].id}` : 'time 10';
  const R = (label, pre, when, ...acts) => ({ label, id: (pre + n[0].toUpperCase() + n.slice(1)).slice(0, 30), r: { when, do: acts } });
  const line = "say 'Something to say here.'";
  if (s.type === 'point' && s.hidden) return R(s.kind === 'enemy' ? 'bring them in when…' : 'bring it in when…', 'bring', after, `show ${n}`);
  if (s.kind === 'door' && s.open === false && s.locked) return R('unlock it when…', 'unlock', after, `unlock ${n}`, "say 'The door is unlocked.'");
  if (s.kind === 'zone') return R('when the player walks in…', 'in', `entered ${n}`, line);
  if (s.kind === 'marker') return R('an explosion here when…', 'boom', after, `explode ${n}`);
  if (s.kind === 'enemy') return R('when they spot the player…', 'spotted', `spotted ${n}`, "say 'Achtung!'");
  if (s.type === 'point' && (s.use === 'explosive' || s.use === 'smash' || s.use === 'target')) return R('when it is destroyed…', 'gone', `destroyed ${n}`, line);
  if (s.type === 'point' && s.use === 'take') return R('when it is picked up…', 'got', `taken ${n}`, line);
  if (s.type === 'point' && s.use === 'switch') return R('when it is switched on…', 'switched', `on ${n}`, line);
  if (s.type === 'point' && s.use) return R('when it is used…', 'used', `used ${n}`, line);
  return null;
}

// ---------------------------------------------------------------- Play here: Start after
const afterKey = id => 'editor.after.' + id;
export function startAfter(id) { try { return JSON.parse(localStorage.getItem(afterKey(id))) || []; } catch { return []; } }
function saveAfter(id, l) { try { if (l.length) localStorage.setItem(afterKey(id), JSON.stringify(l)); else localStorage.removeItem(afterKey(id)); } catch { /* private window */ } }
// the level's objectives (a hand-built level's data.js ones too) and rules: [what, id]
function afterIds(E) {
  const lg = E.doc()?.logic || {};
  return [...extra.objectives.map(o => ['objective', o]), ...(lg.objectives || []).map(o => ['objective', o.id]), ...(lg.rules || []).map(r => ['rule', r.id])];
}
// the ticked ones that still exist in the level
const afterNow = E => { const ids = afterIds(E); return startAfter(E.levelId()).filter(x => ids.some(([, i]) => i === x)); };
// checkboxes, one per objective / rule of the given kinds; on(): after a change
function afterBox(E, kinds, on) {
  const id = E.levelId(), cur = afterNow(E), box = document.createElement('div'); box.className = 'lafter';
  for (const [what, i] of afterIds(E).filter(([w]) => kinds.includes(w))) {
    const l = document.createElement('label'); const c = document.createElement('input'); c.type = 'checkbox'; c.checked = cur.includes(i);
    c.onchange = () => { const now = startAfter(id).filter(x => x !== i); if (c.checked) now.push(i); saveAfter(id, now); on(); };
    l.append(c, ` ${i}`); l.title = `${what} ${i}`; box.appendChild(l);
  }
  return box;
}
const AFTER_NOTE = 'Ticked ones count as done when ▶ Play here starts the game: objectives completed, rules\' actions run at once (waits skipped). What waits on them then follows as in play. Only in this browser.';
export function afterPanel(P, E) {
  const h = document.createElement('h3'); h.textContent = 'Start after'; P.appendChild(h);
  if (!afterIds(E).length) { E.note(P, 'No objectives or rules yet (Logic tab).'); return; }
  P.appendChild(afterBox(E, ['objective', 'rule'], () => afterButton(E)));
  E.note(P, AFTER_NOTE);
}
// the top bar's "Done" button (beside God / Passive): its label says how many count as done; a click opens the list
let afterPop = null;
export function afterButton(E) {
  const b = document.getElementById('afterBtn'); if (!b) return;
  const n = afterNow(E).length;
  b.textContent = n ? `Done: ${n} ▾` : 'Done ▾'; b.classList.toggle('on', n > 0);
  b.onclick = () => { if (afterPop) closeAfter(); else openAfter(E, b); };
}
function closeAfter() { afterPop?.remove(); afterPop = null; document.removeEventListener('mousedown', outside, true); }
function outside(e) { if (afterPop && !afterPop.contains(e.target) && e.target.id !== 'afterBtn') closeAfter(); }
function openAfter(E, b) {
  closeAfter();
  const p = afterPop = document.createElement('div'); p.className = 'afterpop';
  const r = b.getBoundingClientRect(); p.style.left = Math.min(r.left, innerWidth - 320) + 'px'; p.style.top = (r.bottom + 4) + 'px';
  const redo = () => { afterButton(E); E.panels(); openAfter(E, b); };   // the side panel's Start after and this list agree
  const set = l => { saveAfter(E.levelId(), l); redo(); };
  const ids = afterIds(E), objs = ids.filter(([w]) => w === 'objective').map(([, i]) => i);
  const h = t => { const x = document.createElement('h3'); x.textContent = t; p.appendChild(x); };
  h('▶ Play here: count as done');
  if (!ids.length) E.note(p, 'No objectives or rules yet (Logic tab).');
  else {
    const bs = document.createElement('div'); bs.className = 'btns';
    if (objs.length) bs.appendChild(E.btn('All objectives', () => set([...new Set([...afterNow(E), ...objs])])));
    bs.appendChild(E.btn('None', () => set([])));
    p.appendChild(bs);
    if (objs.length) { h('Objectives'); p.appendChild(afterBox(E, ['objective'], redo)); }
    if (ids.length > objs.length) { h('Rules'); p.appendChild(afterBox(E, ['rule'], redo)); }
    E.note(p, AFTER_NOTE);
  }
  document.body.appendChild(p);
  document.addEventListener('mousedown', outside, true);
}
