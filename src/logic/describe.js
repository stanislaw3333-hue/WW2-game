// Level logic in words and in parts, for the level editor's Logic tab (tools/editor/logic.js): a condition as a list of tests
// (all / any of them, each one maybe "not") that the editor shows as drop-downs, and back to text; an action object back to text;
// and plain-English sentences for both ("objective flak is done", "bring in convoy"). Not used by the game. No imports but the reader.
import { ATOMS, parseCondition } from './parse.js';

// ---------------------------------------------------------------- the words in the editor's lists
// what each test reads as in a drop-down, and in which order (the reader's ATOMS)
export const TEST_LABELS = {
  done: 'objective done', given: 'objective given', failed: 'objective failed',
  killed: 'soldiers killed', spotted: 'soldiers spot player', spawned: 'soldiers came in',
  entered: 'player in zone', seen: 'player sees', has: 'player carries', time: 'time passed',
  destroyed: 'things destroyed', armed: 'charge ticking on', used: 'thing used (F)', taken: 'thing picked up', on: 'switch on',
  opened: 'door / gate open', unlocked: 'door unlocked',
  flag: 'flag set', finished: 'rule finished',
};
// what each action reads as in a drop-down, grouped (the reader's ACTIONS)
export const ACTION_GROUPS = [
  ['Objectives', { give: 'give objective', complete: 'complete objective', fail: 'fail objective', text: 'change objective text' }],
  ['Soldiers', { spawn: 'spawn new copies', show: 'bring in (hidden)', hide: 'take out (hide)', alert: 'make soldiers alerted', attack: 'send soldiers to attack', goto: 'send soldiers to marker' }],
  ['Doors and things', { unlock: 'unlock door', lock: 'lock door', open: 'open door / gate', close: 'close door / gate', destroy: 'blow up', explode: 'explosion at', flash: 'muzzle flash at' }],
  ['Screen and flow', { say: 'text on screen', sound: 'play sound', wait: 'wait', fade: 'fade screen', checkpoint: 'checkpoint (save)', set: 'set flag', clear: 'clear flag', run: 'run rule' }],
  ['Mission', { end: 'end mission' }],
  ['Custom', { event: 'custom event' }],
];
export const ACTION_LABELS = Object.assign({}, ...ACTION_GROUPS.map(([, g]) => g));

// ---------------------------------------------------------------- conditions in parts
// a test: { not, atom, name, need, num } (need: 'all' | 1 | N, as the reader gives it; killed all: name null)
// text -> { mode: 'and' | 'or', tests: [test] }, or null when it does not fit that shape (and and or mixed, a not over a group);
// throws LogicError when it cannot be read at all
export function splitCondition(text) {
  const ast = parseCondition(String(text));
  const mode = ast.op === 'or' ? 'or' : 'and', tests = [];
  const walk = n => {
    if (n.op === mode) return walk(n.a) && walk(n.b);
    if (n.op === 'not' && n.a.atom) { tests.push({ not: true, ...n.a }); return true; }
    if (n.atom) { tests.push({ not: false, ...n }); return true; }
    return false;
  };
  return walk(ast) ? { mode, tests } : null;
}
// one test -> text ("killed 2 of guards", "not entered yard")
export function testText(t) {
  const A = ATOMS[t.atom]; let s = t.atom;
  if (A.num) s += ' ' + (t.num ?? 0);
  else if (A.count && t.name === null) s += ' all';
  else if (A.count && t.need === 1) s += ' any ' + t.name;
  else if (A.count && t.need !== 'all' && t.need != null) s += ` ${t.need} of ${t.name}`;
  else s += ' ' + t.name;
  return (t.not ? 'not ' : '') + s;
}
export const joinCondition = c => c.tests.map(testText).join(` ${c.mode} `);

// ---------------------------------------------------------------- actions back to text
const quote = s => (String(s).includes("'") && !String(s).includes('"') ? `"${s}"` : `'${s}'`);
export function actionText(a) {
  switch (a.verb) {
    case 'say': return `say ${quote(a.str ?? '')}` + (a.num != null ? ' ' + a.num : '');
    case 'text': return `text ${a.name} ${quote(a.str ?? '')}`;
    case 'wait': return `wait ${a.num ?? 0}`;
    case 'fade': return a.fade === 0 ? `fade in ${a.num ?? 0}` : `fade ${a.num ?? 0}`;
    case 'end': return a.fail ? 'end fail' + (a.str ? ' ' + quote(a.str) : '') : 'end';
    case 'checkpoint': return 'checkpoint';
    case 'event': return `event ${quote(a.str ?? '')}`;
    case 'flash': return `flash ${a.name}` + (a.size != null ? ' size=' + a.size : '');
    case 'sound': return `sound ${a.name}` + (a.at ? ' at=' + a.at : '') + (a.fade != null ? ' fade=' + a.fade : '') + (a.gain != null ? ' gain=' + a.gain : '');
    case 'goto': return `goto ${a.name} ${a.to}` + (a.pace === 'walk' ? ' walk' : '') + (a.search ? ' search' : '');
    case 'spawn': {
      const o = a.over || {}, w = [a.name];
      if (o.alerted) w.push('alerted'); if (o.combat) w.push('combat'); if (o.pace) w.push(o.pace); if (o.stick) w.push('stick');
      if (o.route) w.push('route=' + o.route); if (o.atEnd) w.push('atEnd=' + o.atEnd); if (a.max != null) w.push('max=' + a.max);
      return 'spawn ' + w.join(' ');
    }
    default: return `${a.verb} ${a.name}`;
  }
}

// ---------------------------------------------------------------- plain English
const qty = (t, one, many) => (t.name === null ? 'every soldier in the level' : t.need === 1 ? `any one of ${t.name}` : t.need !== 'all' && t.need != null ? `${t.need} of ${t.name}` : t.name) + ' ' + (t.need === 1 || t.need === 'all' && t.name !== null ? one : many);
const SAY_TEST = {
  killed: t => (t.name === null ? 'every soldier is dead' : qty(t, 'killed', 'killed')),
  destroyed: t => qty(t, 'destroyed', 'destroyed'),
  spawned: t => (t.need === 'all' ? `${t.name} came in` : `${t.need} of ${t.name} came in`),
  spotted: t => `${t.name} spotted the player`, entered: t => `the player is in ${t.name}`, seen: t => `the player sees ${t.name}`,
  opened: t => `${t.name} is open`, unlocked: t => `${t.name} is unlocked`,
  done: t => `${t.name} is done`, given: t => `${t.name} is given`, failed: t => `${t.name} failed`,
  flag: t => `flag ${t.name} is set`, finished: t => `rule ${t.name} has finished`, time: t => `${t.num} s have passed`,
  armed: t => `a charge ticks on ${t.name}`, used: t => `${t.name} was used`, taken: t => `${t.name} was picked up`,
  on: t => `${t.name} is on`, has: t => `the player carries ${t.name}`,
};
const NOT_TEST = {
  entered: t => `the player is not in ${t.name}`, seen: t => `the player does not see ${t.name}`, spotted: t => `${t.name} has not spotted the player`, has: t => `the player does not carry ${t.name}`,
  done: t => `${t.name} is not done`, given: t => `${t.name} is not given`, flag: t => `flag ${t.name} is not set`, opened: t => `${t.name} is shut`,
};
export const describeTest = t => (t.not ? (NOT_TEST[t.atom] ? NOT_TEST[t.atom](t) : `not (${SAY_TEST[t.atom](t)})`) : SAY_TEST[t.atom](t));
function describeAst(n, parent) {
  if (n.atom) return describeTest({ not: false, ...n });
  if (n.op === 'not') return n.a.atom ? describeTest({ not: true, ...n.a }) : `not (${describeAst(n.a, 'not')})`;
  const s = `${describeAst(n.a, n.op)} ${n.op} ${describeAst(n.b, n.op)}`;
  return parent && parent !== n.op ? `(${s})` : s;
}
// a condition's text in words; null when it cannot be read
export function describeCondition(text) {
  try { return describeAst(parseCondition(String(text))); } catch { return null; }
}
export function describeAction(a) {
  const o = a.over || {};
  switch (a.verb) {
    case 'give': return `give ${a.name}`; case 'complete': return `complete ${a.name}`; case 'fail': return `fail ${a.name}`;
    case 'text': return `reword ${a.name}`;
    case 'unlock': case 'lock': case 'open': case 'close': case 'alert': case 'attack': return `${a.verb} ${a.name}`;
    case 'show': return `bring in ${a.name}`; case 'hide': return `take out ${a.name}`;
    case 'spawn': return `spawn ${a.name}` + [o.alerted && 'alerted', o.combat && 'in combat', o.pace === 'run' && 'running', o.route && 'along ' + o.route, a.max != null && `(at most ${a.max} up)`].filter(Boolean).map(x => ' ' + x).join('');
    case 'goto': return `send ${a.name} to ${a.to}` + (a.search ? ', then look for player' : '');
    case 'destroy': return `blow up ${a.name}`; case 'explode': return `explosion at ${a.name}`;
    case 'flash': return `muzzle flash at ${a.name}` + (a.size != null ? ` (size ${a.size})` : '');
    case 'sound': return `sound ${a.name}` + (a.at ? ` from ${a.at}` : '') + (a.fade ? `, swelling in over ${a.fade} s` : '');
    case 'say': return `say "${a.str}"`; case 'wait': return `wait ${a.num} s`;
    case 'fade': return a.fade === 0 ? `fade in over ${a.num} s` : `fade out over ${a.num} s`;
    case 'set': return `set flag ${a.name}`; case 'clear': return `clear flag ${a.name}`; case 'run': return `run ${a.name}`;
    case 'checkpoint': return 'checkpoint';
    case 'event': return `event "${a.str}"`;
    case 'end': return a.fail ? 'mission failed' + (a.str ? ` ("${a.str}")` : '') : 'mission complete';
    default: return a.verb;
  }
}
