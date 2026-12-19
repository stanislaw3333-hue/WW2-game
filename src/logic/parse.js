// Level logic text (docs/logic.md): conditions ("done flak and done radio", "killed 2 of guards") and actions ("unlock cmdDoor",
// "say 'Go!'", "wait 3") turned into small plain objects. No imports: the game (logic/logic.js) and tools/layout.mjs (its checks)
// both load it. Errors are thrown as LogicError with a short message.
//   condition AST: { op: 'and' | 'or', a, b } | { op: 'not', a } | { atom: verb, name, need, num }
//   action: { verb, name?, num?, str?, fade?, fail?, to?, pace?, over?, max? }
// `ref` says what a name must be: soldier (enemy point), zone, door (a shut door, or a hand-built gate: the level's data.js GATES),
// item (a point with `use`), carry (an item with use take), place (an item or a marker), shape (any point: prop, model, soldier),
// objective, rule, flag (any word), sound (a LOGIC_SOUNDS key). A name may also be a shape id.

export class LogicError extends Error {}
const no = m => { throw new LogicError(m); };

// what a condition can test. count: "X", "any X", "N of X" (and killed: "all" alone = every soldier)
export const ATOMS = {
  killed: { ref: 'soldier', count: true, all: true, help: 'killed X | killed any X | killed N of X | killed all' },
  spotted: { ref: 'soldier', help: 'spotted X: any soldier X has spotted the player (is fighting him; the old word alerted X still reads as this)' },
  entered: { ref: 'zone', help: 'entered X: the player is inside zone X' },
  seen: { ref: 'shape', help: 'seen X: the player has thing or soldier X in view (in front of him, near enough, nothing in the way: LOGIC_SEEN)' },
  opened: { ref: 'door', help: 'opened X: door X stands open' },
  unlocked: { ref: 'door', help: 'unlocked X: door X is not locked' },
  done: { ref: 'objective', help: 'done O: objective O is completed' },
  given: { ref: 'objective', help: 'given O: objective O is on the list' },
  failed: { ref: 'objective', help: 'failed O: objective O has failed (its fail condition, or a fail action)' },
  flag: { ref: 'flag', help: 'flag F: set by the action set F' },
  finished: { ref: 'rule', help: 'finished R: rule R has run for the last time' },
  time: { num: true, help: 'time N: N s or more since the mission started' },
  destroyed: { ref: 'item', count: true, help: 'destroyed X | destroyed any X | destroyed N of X: things X blown up' },
  armed: { ref: 'item', help: 'armed X: a charge is ticking on X' },
  used: { ref: 'item', help: 'used X: X has been used with F' },
  taken: { ref: 'item', help: 'taken X: X has been picked up' },
  on: { ref: 'item', help: 'on X: switch X is on' },
  has: { ref: 'carry', help: 'has X: the player carries X (a thing taken)' },
  spawned: { ref: 'soldier', count: true, help: 'spawned X | spawned N of X: soldiers X brought in (shown or spawned) at least once / N of them' },
};
// planned but not built yet (docs/logic.md build order): the stage they come with
export const LATER = { music: 5 };
// what a point's `use` can be (logic/items.js)
export const USES = ['explosive', 'smash', 'take', 'switch', 'enter', 'custom', 'target'];
// what destroying a thing looks like (a point's `effect`; logic/items.js effectOf picks one when it has none)
export const EFFECTS = ['blast', 'sparks', 'smoke'];
// a soldier's way along a route (enemy point fields pace / atEnd, the spawn action's words: enemies/soldiers.js startPlan)
export const PACES = ['walk', 'run'];
export const AT_ENDS = ['patrol', 'hold', 'attack', 'search'];

// what a rule can do
export const ACTIONS = {
  give: { ref: 'objective', help: 'give O: puts objective O on the list' },
  complete: { ref: 'objective', help: 'complete O: ticks objective O' },
  fail: { ref: 'objective', help: 'fail O: objective O fails (struck out in red; it can no longer be done)' },
  text: { ref: 'objective', str: true, help: "text O 'new text': rewords objective O" },
  unlock: { ref: 'door', help: 'unlock X' }, lock: { ref: 'door', help: 'lock X' },
  open: { ref: 'door', help: 'open X: unlocks and swings door X open' }, close: { ref: 'door', help: 'close X: swings door X shut' },
  alert: { ref: 'soldier', help: 'alert X: soldiers X are on edge: they know the player is about, not where (ENEMY_WARY)' },
  attack: { ref: 'soldier', help: 'attack X: soldiers X know where the player is and go at him' },
  show: { ref: 'shape', help: 'show X: hidden shapes X (props, models, soldiers) come into the world' },
  hide: { ref: 'shape', help: 'hide X: shapes X (props, models, soldiers) are taken out of the world' },
  spawn: { ref: 'soldier', help: 'spawn X [alerted|combat] [walk|run] [stick] [route=R] [atEnd=patrol|hold|attack|search] [max=N]: a fresh copy of soldiers X' },
  goto: { ref: 'soldier', help: 'goto X M [walk] [search]: soldiers X run (or walk) to marker M and stay there (search: look for the player round it)' },
  destroy: { ref: 'item', help: 'destroy X: blows X up (blast, then its wreck)' },
  explode: { ref: 'place', help: 'explode X: a blast at thing or marker X, nothing else changes' },
  flash: { ref: 'place', help: 'flash X [size=N]: a muzzle flash at marker or thing X, facing its way, N x a rifle\'s (LOGIC.flashSize unless given): a field gun firing' },
  say: { str: true, help: "say 'line' [s]: a line on screen (LOGIC.sayT s unless given)" },
  sound: { ref: 'sound', help: 'sound S [at=X] [fade=N] [gain=N]: plays sound S (LOGIC_SOUNDS), heard from marker or thing X, swelling in over N s' },
  wait: { num: true, help: 'wait N: the rest of this list N s later' },
  set: { ref: 'flag', help: 'set F' }, clear: { ref: 'flag', help: 'clear F' },
  run: { ref: 'rule', help: "run R: rule R's actions now" },
  fade: { help: 'fade N: to black over N s (the list waits) | fade in N: back from black' },
  end: { help: "end: mission complete | end fail ['why']: mission failed" },
  checkpoint: { help: 'checkpoint: saves the game here (dying goes back to it)' },
  event: { str: true, help: "event 'what happens': a one-off event built in code for this level (src/levels/<id>/events.js, docs/logic.md)" },
};

export const RESERVED = new Set(['and', 'or', 'not', 'all', 'any', 'of', 'in', 'fail']);
export const NAME = /^[A-Za-z][\w-]{0,31}$/;
const num = w => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : null);
const name = (w, verb) => (w && NAME.test(w) && !RESERVED.has(w) ? w : no(`${verb}: ${w ? `"${w}" is not a name` : 'needs a name'}`));
const unknown = (verb, table, what) => no(LATER[verb] ? `${verb}: comes with stage ${LATER[verb]} of the logic (not built yet)`
  : `unknown ${what} "${verb}" (${Object.keys(table).join(', ')})`);

// ---------------------------------------------------------------- conditions
export function parseCondition(text) {
  if (typeof text !== 'string' || !text.trim()) no('empty condition');
  const T = text.match(/\(|\)|[^\s()]+/g); let i = 0;
  const peek = () => T[i], take = () => T[i++];
  function or() { let a = and(); while (peek() === 'or') { take(); a = { op: 'or', a, b: and() }; } return a; }
  function and() { let a = unary(); while (peek() === 'and') { take(); a = { op: 'and', a, b: unary() }; } return a; }
  function unary() {
    const w = peek();
    if (w === undefined) no('condition ends too soon');
    if (w === 'not') { take(); return { op: 'not', a: unary() }; }
    if (w === '(') { take(); const a = or(); if (take() !== ')') no('a ( without its )'); return a; }
    if (w === ')' || w === 'and' || w === 'or') no(`"${w}" where a test should be`);
    const verb = take(), args = [];
    while (i < T.length && !['and', 'or', ')', '('].includes(peek())) args.push(take());
    return atom(verb, args);
  }
  const ast = or();
  if (i < T.length) no(`"${T[i]}" left over (join tests with and / or)`);
  return ast;
}
function atom(verb, args) {
  if (verb === 'alerted') verb = 'spotted';   // (its old name)
  const A = ATOMS[verb]; if (!A) unknown(verb, ATOMS, 'test');
  if (A.num) { const n = num(args[0]); if (n === null || args.length !== 1) no(`${verb}: ${A.help}`); return { atom: verb, num: n }; }
  if (A.count) {
    if (A.all && args.length === 1 && args[0] === 'all') return { atom: verb, name: null, need: 'all' };
    if (args.length === 1) return { atom: verb, name: name(args[0], verb), need: 'all' };
    if (args.length === 2 && args[0] === 'any') return { atom: verb, name: name(args[1], verb), need: 1 };
    if (args.length === 3 && args[1] === 'of' && (num(args[0]) || args[0] === 'all')) return { atom: verb, name: name(args[2], verb), need: args[0] === 'all' ? 'all' : num(args[0]) };
    no(`${verb}: ${A.help}`);
  }
  if (args.length !== 1) no(`${verb}: ${A.help}`);
  return { atom: verb, name: name(args[0], verb) };
}
// every atom of a condition, in order
export function atomsOf(ast, out = []) {
  if (!ast) return out;
  if (ast.atom) out.push(ast); else { atomsOf(ast.a, out); atomsOf(ast.b, out); }
  return out;
}

// ---------------------------------------------------------------- actions
export function parseAction(text) {
  if (typeof text !== 'string' || !text.trim()) no('empty action');
  const t = text.trim(), verb = t.split(/\s+/)[0], A = ACTIONS[verb];
  if (!A) unknown(verb, ACTIONS, 'action');
  const rest = t.slice(verb.length).trim(), w = rest ? rest.split(/\s+/) : [];
  const quoted = s => { const m = s.match(/^(['"])(.*)\1$/s); return m ? m[2] : null; };
  if (verb === 'say') {   // say 'line' [s]  (the line may hold the other quote mark, or its own inside: it runs to the last one)
    const m = rest.match(/^(['"])(.*)\1(?:\s+(\d+(?:\.\d+)?))?$/s); if (!m) no(`say: ${A.help}`);
    return { verb, str: m[2], num: m[3] ? Number(m[3]) : null };
  }
  if (verb === 'text') {
    const m = rest.match(/^(\S+)\s+(['"].*['"])$/s), s = m && quoted(m[2]); if (s === null || !m) no(`text: ${A.help}`);
    return { verb, name: name(m[1], verb), str: s };
  }
  if (verb === 'fade') {
    const inn = w[0] === 'in', n = num(w[inn ? 1 : 0]);
    if (n === null || w.length !== (inn ? 2 : 1)) no(`fade: ${A.help}`);
    return { verb, num: n, fade: inn ? 0 : 1 };
  }
  if (verb === 'event') {   // event 'free text': the name of a one-off event the level's events.js builds
    const m = rest.match(/^(['"])(.*)\1$/s); if (!m || !m[2].trim()) no(`event: ${A.help}`);
    return { verb, str: m[2].trim() };
  }
  if (verb === 'checkpoint') { if (w.length) no(`checkpoint: ${A.help}`); return { verb }; }
  if (verb === 'end') {
    if (!w.length) return { verb };
    if (w[0] !== 'fail') no(`end: ${A.help}`);
    const r = rest.slice(4).trim(), s = r ? quoted(r) : '';
    if (s === null) no(`end: ${A.help}`);
    return { verb, fail: true, str: s };
  }
  if (verb === 'spawn') {   // the words override the soldiers' own fields for this spawn
    const a = { verb, name: name(w[0], verb), over: {}, max: null };
    for (const x of w.slice(1)) {
      const [k, v] = x.includes('=') ? x.split('=') : [x, null];
      if ((k === 'alerted' || k === 'combat') && v === null && !a.over.alerted && !a.over.combat) a.over[k] = true;   // on edge / fighting (one of them)
      else if (k === 'stick' && v === null) a.over.stick = true;
      else if (PACES.includes(k) && v === null) a.over.pace = k;
      else if (k === 'route' && v) a.over.route = name(v, 'spawn route=');
      else if (k === 'atEnd' && AT_ENDS.includes(v)) a.over.atEnd = v;
      else if (k === 'max' && num(v) !== null) a.max = num(v);
      else no(`spawn: "${x}"? ${A.help}`);
    }
    return a;
  }
  if (verb === 'sound') {   // sound S [at=X] [fade=N] [gain=N]: the words win over LOGIC_SOUNDS for this one
    const a = { verb, name: name(w[0], verb) };
    for (const x of w.slice(1)) {
      const [k, v] = x.split('=');
      if (k === 'at' && v && !a.at) a.at = name(v, 'sound at=');
      else if ((k === 'fade' || k === 'gain') && num(v ?? '') !== null && a[k] === undefined) a[k] = num(v);
      else no(`sound: "${x}"? ${A.help}`);
    }
    return a;
  }
  if (verb === 'flash') {   // flash X [size=N]
    const a = { verb, name: name(w[0], verb) };
    for (const x of w.slice(1)) {
      const [k, v] = x.split('=');
      if (k === 'size' && num(v ?? '') !== null && a.size === undefined) a.size = num(v);
      else no(`flash: "${x}"? ${A.help}`);
    }
    return a;
  }
  if (verb === 'goto') {
    const more = w.slice(2), pace = more.find(x => PACES.includes(x));
    if (w.length < 2 || more.some(x => !PACES.includes(x) && x !== 'search') || more.length > 2 || new Set(more).size < more.length || more.filter(x => PACES.includes(x)).length > 1) no(`goto: ${A.help}`);
    return { verb, name: name(w[0], verb), to: name(w[1], verb), pace: pace || 'run', ...(more.includes('search') ? { search: true } : {}) };
  }
  if (A.num) { const n = num(w[0]); if (n === null || w.length !== 1) no(`${verb}: ${A.help}`); return { verb, num: n }; }
  if (w.length !== 1) no(`${verb}: ${A.help}`);
  return { verb, name: name(w[0], verb) };
}
// a rule's `do`: a list of actions, or one action as a string
export const actionList = d => (Array.isArray(d) ? d : d == null ? [] : [d]);
