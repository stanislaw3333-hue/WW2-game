// Level logic text (src/logic/parse.js, docs/logic.md): the reader every objective and rule goes through, checked without a browser.
// Run with `npm test` (or `node --test tests/`). Add a case here when the grammar grows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// loaded as tools/layout.mjs does (src/ has no "type": "module")
const P = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(repo, 'src/logic/parse.js')).toString('base64'));
const cond = t => P.parseCondition(t), act = t => P.parseAction(t);

test('conditions: single tests and counts', () => {
  assert.deepEqual(cond('done flak'), { atom: 'done', name: 'flak' });
  assert.deepEqual(cond('killed 2 of guards'), { atom: 'killed', name: 'guards', need: 2 });
  assert.deepEqual(cond('killed any guards'), { atom: 'killed', name: 'guards', need: 1 });
  assert.deepEqual(cond('killed all'), { atom: 'killed', name: null, need: 'all' });
  assert.deepEqual(cond('time 30'), { atom: 'time', num: 30 });
});

test('conditions: and / or / not and brackets', () => {
  assert.deepEqual(cond('done flak and done radio'), { op: 'and', a: { atom: 'done', name: 'flak' }, b: { atom: 'done', name: 'radio' } });
  assert.deepEqual(cond('not alerted g1 or entered yard'),
    { op: 'or', a: { op: 'not', a: { atom: 'spotted', name: 'g1' } }, b: { atom: 'entered', name: 'yard' } });
  assert.deepEqual(cond('killed any guards and (done a or done b)'),
    { op: 'and', a: { atom: 'killed', name: 'guards', need: 1 }, b: { op: 'or', a: { atom: 'done', name: 'a' }, b: { atom: 'done', name: 'b' } } });
});

test('conditions: mistakes throw LogicError', () => {
  for (const t of ['and done x', 'killed', 'done', 'bogus x', 'done a and'])
    assert.throws(() => cond(t), P.LogicError, t);
});

test('actions', () => {
  assert.deepEqual(act('unlock cmdDoor'), { verb: 'unlock', name: 'cmdDoor' });
  assert.deepEqual(act("say 'Go!'"), { verb: 'say', str: 'Go!', num: null });
  assert.deepEqual(act('wait 3'), { verb: 'wait', num: 3 });
  assert.deepEqual(act('spawn g1 route=r1 run'), { verb: 'spawn', name: 'g1', over: { route: 'r1', pace: 'run' }, max: null });
  assert.throws(() => act('bogus thing'), P.LogicError);
});

test('failing objectives and checkpoints', () => {
  assert.deepEqual(cond('failed rescue'), { atom: 'failed', name: 'rescue' });
  assert.deepEqual(act('fail rescue'), { verb: 'fail', name: 'rescue' });
  assert.deepEqual(act('checkpoint'), { verb: 'checkpoint' });
  assert.throws(() => act('checkpoint now'), P.LogicError);
  assert.deepEqual(act("end fail 'Too late'"), { verb: 'end', fail: true, str: 'Too late' });
});

// the shared checks (src/logic/check.js: the layout tool and the level editor), loaded with its import pointed at parse.js
const P_URL = 'data:text/javascript;base64,' + fs.readFileSync(path.join(repo, 'src/logic/parse.js')).toString('base64');
const C = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(repo, 'src/logic/check.js'), 'utf8').replace("'./parse.js'", `'${P_URL}'`)).toString('base64'));
const problems = L => { const out = []; C.logicProblems(L, L.shapes, (m, at) => out.push([m, at])); return out; };

test('checks: a clean mission has no problems', () => {
  const L = { shapes: [{ id: 's1', type: 'point', kind: 'enemy', name: 'boss' }, { id: 's2', type: 'area', kind: 'zone', name: 'yard' }],
    logic: { objectives: [{ id: 'kill', text: 'Kill the boss', done: 'killed boss', fail: 'entered yard' }],
      rules: [{ id: 'win', when: 'done kill', do: ['checkpoint', 'end'] }, { id: 'lose', when: 'failed kill', do: ["end fail 'He got away'"] }] } };
  assert.deepEqual(problems(L), []);
});

test('checks: problems name where they are', () => {
  const L = { shapes: [{ id: 's1', type: 'point', kind: 'enemy', name: 'boss', hidden: true }],
    logic: { objectives: [{ id: 'kill', text: 'Kill', done: 'killed bos' }, { id: 'esc', text: 'Escape' }],
      rules: [{ id: 'r1', when: 'failed esc and flag x', do: ['wait 2'] }] } };
  const p = problems(L), has = (re, at) => assert.ok(p.some(([m, a]) => re.test(m) && JSON.stringify(a) === JSON.stringify(at)), re + ' in ' + JSON.stringify(p));
  has(/no soldier "bos"/, { obj: 'kill' });
  has(/objective esc: nothing completes it/, { obj: 'esc' });
  has(/nothing fails objective esc/, { rule: 'r1' });
  has(/flag x is never set/, { rule: 'r1' });
  has(/s1: hidden, but no rule does show or spawn boss/, { shape: 's1' });
  has(/no rule ends the mission/, {});
});

test('checks: dead ends (itself, counts never reached, runaway runs, actions after end)', () => {
  const L = { shapes: [{ id: 's1', type: 'point', kind: 'enemy', name: 'boss' }],
    logic: { objectives: [{ id: 'kill', text: 'Kill', done: 'killed 2 of boss and done kill' }],
      rules: [{ id: 'loop', when: 'done kill', do: ['run loop'] }, { id: 'win', when: 'done kill', do: ['end', "say 'too late'"] }] } };
  const p = problems(L), has = (re, at) => assert.ok(p.some(([m, a]) => re.test(m) && JSON.stringify(a) === JSON.stringify(at)), re + ' in ' + JSON.stringify(p));
  has(/killed 2 of boss, but only 1 is called boss/, { obj: 'kill' });
  has(/tests objective kill itself/, { obj: 'kill' });
  has(/run loop": runs itself again at once/, { rule: 'loop' });
  has(/rule win: 1 action\(s\) after end never run/, { rule: 'win' });
  assert.ok(!p.some(([m]) => /no rule ends the mission/.test(m)));
  // a wait first makes a self-run a loop on purpose; spawned copies can make up a count
  const ok = { shapes: [{ id: 's1', type: 'point', kind: 'enemy', name: 'wave', hidden: true }],
    logic: { rules: [{ id: 'loop', when: 'time 5', do: ['spawn wave', 'wait 30', 'run loop'] }, { id: 'won', when: 'killed 3 of wave', do: ['end'] }] } };
  assert.deepEqual(problems(ok), []);
});

test('every level: its objectives and rules parse', () => {
  const dir = path.join(repo, 'src/levels');
  for (const id of fs.readdirSync(dir)) {
    const f = path.join(dir, id, 'layout.json');
    if (!fs.existsSync(f)) continue;
    const { objectives = [], rules = [] } = JSON.parse(fs.readFileSync(f, 'utf8')).logic || {};
    for (const o of objectives) for (const k of ['show', 'done', 'fail']) if (o[k]) assert.doesNotThrow(() => cond(o[k]), `${id} objective ${o.id} ${k}: ${o[k]}`);
    for (const r of rules) {
      if (r.when) assert.doesNotThrow(() => cond(r.when), `${id} rule ${r.id} when: ${r.when}`);
      if (r.until) assert.doesNotThrow(() => cond(r.until), `${id} rule ${r.id} until: ${r.until}`);
      for (const a of P.actionList(r.do)) assert.doesNotThrow(() => act(a), `${id} rule ${r.id} do: ${a}`);
    }
  }
});

// the editor's wording (src/logic/describe.js): conditions split into tests and joined back, actions back to text
const D = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(repo, 'src/logic/describe.js'), 'utf8').replace("'./parse.js'", `'${P_URL}'`)).toString('base64'));

test('describe: conditions split and join back to the same text', () => {
  for (const t of ['done flak', 'done flak and done radio', 'killed 2 of guards or entered yard or not spotted g1', 'killed all', 'killed any guards',
    'time 30', 'not entered yard and flag alarm', 'destroyed 1 of radio'.replace('1 of', 'any')]) {
    const c = D.splitCondition(t); assert.ok(c, t); assert.equal(D.joinCondition(c), t);
  }
  assert.equal(D.splitCondition('done a and (done b or done c)'), null);   // mixed: edited as text
  assert.equal(D.splitCondition('not (done a and done b)'), null);
  assert.equal(D.describeCondition('done flak and not entered yard'), 'flak is done and the player is not in yard');
  assert.equal(D.describeCondition('killed 2 of guards'), '2 of guards killed');
  assert.equal(D.describeCondition('bogus'), null);
});

test('describe: every action back to the same text', () => {
  for (const t of ['unlock cmdDoor', "say 'Go!'", "say 'Go!' 3", 'say "It\'s him"', 'wait 3', 'fade 2', 'fade in 1.5', 'end', "end fail 'Too late'", 'checkpoint',
    'goto convoy gate', 'goto convoy gate walk', 'spawn wave1 alerted run stick route=road atEnd=attack max=6', 'spawn wave2 combat run', 'flash pakMuzzle', 'flash pakMuzzle size=6', 'attack guards', 'alert guards', "text flak 'Blow them up'", 'fail rescue', 'run counter']) {
    assert.equal(D.actionText(act(t)), t, t);
    assert.ok(D.describeAction(act(t)), t);
  }
  for (const v of Object.keys(P.ACTIONS)) assert.ok(D.ACTION_LABELS[v], 'no label for action ' + v);
  for (const v of Object.keys(P.ATOMS)) assert.ok(D.TEST_LABELS[v], 'no label for test ' + v);
});

test('custom events: free text names, listed for building', () => {
  assert.deepEqual(act("event 'The convoy rams the gate'"), { verb: 'event', str: 'The convoy rams the gate' });
  assert.deepEqual(act('event "The officer\'s car explodes"'), { verb: 'event', str: "The officer's car explodes" });
  assert.throws(() => act('event'), P.LogicError);
  assert.throws(() => act("event ''"), P.LogicError);
  for (const t of ["event 'The convoy rams the gate'", 'event "It\'s here"']) assert.equal(D.actionText(act(t)), t);
  const L = { logic: { rules: [{ id: 'a', when: 'time 5', do: ["event 'Bridge falls'", 'wait 2', "event 'Bridge falls'"] }, { id: 'b', when: 'time 9', do: "event 'Sirens'" }] }, shapes: [] };
  assert.deepEqual(C.eventsIn(L), [{ name: 'Bridge falls', rule: 'a' }, { name: 'Sirens', rule: 'b' }]);
  assert.deepEqual(problems(L), []);
});
