// Layout tool: read and change a level's layout.json (src/levels/<id>/layout.json, drawn in the level editor) a few shapes at a time,
// with short text output, so a change never needs the whole file read or rewritten. Metres: x east, z south (north is -z).
//   node tools/layout.mjs kinds [section ...]           what can be drawn. Sections: areas lines points props buildings enemy level,
//                                                        models [category or part of a name]; none = all
//   node tools/layout.mjs <id>                          overview: settings, shape counts by kind, extent, player start
//   node tools/layout.mjs <id> list [kind|type|model ...] [near=x,z,r] [--all]   one line per shape (the first 60 unless --all)
//   node tools/layout.mjs <id> show <shapeId ...>       those shapes in full (JSON)
//   node tools/layout.mjs <id> walls <shapeId>          a building's walls (a line's pieces): number, ends, length, the way it faces, doors
//   node tools/layout.mjs <id> add '<json>' ...         add shapes (an object or an array; ids are made: c1, c2, ...; shorthands below)
//   node tools/layout.mjs <id> set <shapeId ...> key=value ...   change fields (value read as JSON, else text; key=- removes it);
//                                                        set level key=value changes the level settings (name, ground, sky, bounds)
//   node tools/layout.mjs <id> move <shapeId ...> dx dz  shift shapes. A building takes its doors, stairs, inner walls and the points in it
//                                                        along, and a soldier his patrol route; --alone: only the shapes named
//   node tools/layout.mjs <id> copy <shapeId ...> dx dz [n]   n copies (default 1), each dx dz on from the last, taking parts as move does
//   node tools/layout.mjs <id> turn <shapeId ...> deg [around=x,z]   turn shapes deg degrees clockwise seen from above (north up) about
//                                                        the middle of the shapes named (or x, z), taking parts as move does
//   node tools/layout.mjs <id> rm <shapeId ...>          delete shapes (a building with its doors, stairs and inner walls; --alone: only it)
//   node tools/layout.mjs <id> logic                    the level logic (docs/logic.md): objectives, rules, and the named shapes
//   node tools/layout.mjs <id> obj add '<json>' ...     add objectives {id, text, show?, done?}; obj set <id ...> key=value ... (key=- removes;
//                                                        text / show / done are read as plain text); obj rm <id ...>
//   node tools/layout.mjs <id> rule add '<json>' ...    add rules {id, when, do, repeat?, delay?, every?, times?, until?, note?}; rule set <id ...>
//                                                        key=value (do='["unlock d1","say \'Go\'"]' or one action); rule rm <id ...>
//                                                        Names for the logic: set <shapeId ...> name=<name> (several shapes, one name = a group);
//                                                        things used with F: set <id> use=explosive|take|switch|enter|custom|target [prompt= hold= fuse=
//                                                        wreck=<model> needs=<a take thing>] (needs works on a shut, locked door too);
//                                                        use=smash (F breaks it) fragile=true (a shot or blast breaks it) effect=blast|sparks|smoke
//                                                        blast=<grenades> bomb=<model> (explosive: the time bomb put on it)
//                                                        hidden=true (out of the world until a rule shows / spawns it); soldiers: route=<route line>
//                                                        pace=walk|run atEnd=patrol|hold|attack|search alerted=true (on edge) combat=true (to the fight) stay=true aggressive=true stick=true (route lines: kind route + name)
//   node tools/layout.mjs <id> check                    every problem found from the layout alone (problems() below); the built level's
//                                                        own check is `await __g.check()` in the game (?test, debug/check.js)
//   node tools/layout.mjs <id> diff                     what changed since the last commit (git HEAD), one line per shape
//   node tools/layout.mjs <id> undo                     back to the version before the last save (this tool's or the editor's); again: older
//   node tools/layout.mjs new <id> [name]               start a new level folder with an empty layout
// Chain commands with a lone +, e.g. `<id> add '{...}' + set c4 face=n + move c5 2 0`: one save and one rebuild for the lot, and
// nothing saved if any part fails. --dry: run it all, save nothing. After a change the problems it brought in are printed.
// @last names the shapes the last add or copy in the chain made (in `on` and `face`: the first of them), e.g.
// `add '{"kind":"house",...}' + add '{"kind":"door","on":["@last",2]}'`, `copy s31 40 0 + turn @last 90`. An id given in add is kept.
// Shorthands (add and set; saved as plain fields): type follows from kind; kind may be an imported model's name (= kind model);
//   face: "n|ne|e|se|s|sw|w|nw", [x, z] or a shape id -> rot facing there (soldiers face (sin rot, cos rot))
//   on: [shapeId, wall, t, out] -> x, z on that wall of a building or piece of a line (numbers from `walls`), t of the way along it
//       (default 0.5), out m off it (+ outside a building, + left of a line); rot along the wall; face "out" / "in": away from / toward it
//   row: [n, dx, dz], grid: [nx, nz, dx, dz] -> that many copies, dx dz apart (any shape: crates, soldiers, a street of houses)
// Saves go through the dev server when it runs (PUT /api/layout/<id>: it rebuilds the game and a ?live game reloads; this waits for
// the build and prints its result), else to the file (then `npm run build`; LAYOUT_SERVER=off always writes the file). The version a
// save replaces is kept for undo in node_modules/.cache/courtyard/layout-history/<id>/ (the newest 30; tools/serve.js keeps the
// editor's saves there too). The file keeps the editor's format: settings, then one shape per line. LAYOUT_FROM=<file>: check reads the
// layout from that file instead (the editor's Check button: its unsaved layout; nothing else may run then).
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = path.join(repo, 'src', 'levels'), PROPS_DIR = path.join(repo, 'src', 'models', 'props');
const HIST = path.join(repo, 'node_modules', '.cache', 'courtyard', 'layout-history'), KEEP = 30;   // as in tools/serve.js
const SERVER = process.env.LAYOUT_SERVER || 'http://localhost:8080';
const FROM = process.env.LAYOUT_FROM || '';   // check only: the layout from this file
// kinds.js and uniforms.js are data-only modules (no imports): loaded from their text, so node needs no package type for src/
const dataURL = (f, edit = t => t) => 'data:text/javascript;base64,' + Buffer.from(edit(fs.readFileSync(path.join(repo, 'src', ...f.split('/')), 'utf8'))).toString('base64');
const dataModule = f => import(dataURL(f));
const K = await dataModule('world/layout/kinds.js');
const TYPES = Object.keys((await dataModule('enemies/uniforms.js')).SOLDIER_TYPES);
const SOUND_NAMES = Object.keys((await dataModule('core/config/logic.js')).LOGIC_SOUNDS);   // the logic's sound action (checks)
const TABLES = { area: K.AREAS, line: K.LINES, point: K.POINTS, building: K.BUILDINGS };
const TYPE_OF = Object.fromEntries(Object.entries(TABLES).flatMap(([t, T]) => Object.keys(T).map(k => [k, t])));   // kind names are unique across types
const LP_URL = dataURL('logic/parse.js'), LP = await import(LP_URL);   // the level logic's condition and action reader (the game's own)
const LC = await import(dataURL('logic/check.js', t => t.replace("'./parse.js'", `'${LP_URL}'`)));   // its checks (shared with the level editor)
const FIELDS = {   // what the game and the editor read from each type of shape, besides id, type and kind (name: the level logic's)
  area: ['pts', 'smooth', 'mat', 'tile', 'name', 'height', 'trees', 'style', 'spacing', 'fade', 'quiet', 'db'],   // (fade, quiet, db: a sound focus, kinds.js SOUND_FOCUS)   // (tile: custom floors' m per repeat; height: hills; trees, style: forests and woods, kinds.js FOREST_SIZES / FOREST_STYLES; spacing: woods)
  line: ['pts', 'smooth', 'width', 'height', 'mat', 'tile', 'flip', 'storey', 'every', 'closed', 'name', 'trees', 'style'],
  building: ['pts', ...Object.keys(K.BUILDINGS.house).filter(k => k !== 'label' && k !== 'color'), ...K.BUILDING_PICTURES, 'noFloor', 'name'],
  point: ['x', 'z', 'rot', 'y', 'model', 'scale', 'size', 'width', 'height', 'sill', 'soldier', 'weapon', 'grenades', 'skill', 'officer', 'open', 'ajar', 'locked', 'barn', 'lit',
    'mat', 'mats', 'storey', 'text', 'label', 'w', 'h', 'both', 'bed', 'cord', 'off', 'name',
    'lift', 'posts', 'woodMat', 'fire', 'stay', 'tip', 'roll', 'kink', 'kinkAt', 'mud', 'dark',   // (a wooden sign's: kinds.js SIGN; fire: a flak gun firing with its crew, world/flakgun.js; tip / roll: a model turned over, kinds.js tippedSize; kink / kinkAt: broken across, its back bent down, MODEL_KINK; mud / dark: a model's look)
    'use', 'prompt', 'hold', 'fuse', 'wreck', 'needs', 'fragile', 'effect', 'blast', 'bomb',   // (the level logic's things used with F: logic/items.js)
    'hidden', 'alerted', 'combat', 'route', 'pace', 'atEnd', 'stick', 'mount', 'stay', 'aggressive', 'stock'],   // (stock: 'ground': a machine gun's stock on the ground behind the wall it stands on, world/mg.js; the level logic's: out of the world until shown / spawned; a soldier's way in: enemies/route.js; mount: fixed to that MG point, enemies/mgman.js)
};
const LEVEL_FIELDS = ['version', 'id', 'name', 'ground', 'sky', 'bounds', 'logic'];
const COMMANDS = ['list', 'show', 'walls', 'add', 'set', 'move', 'copy', 'turn', 'rm', 'logic', 'obj', 'rule', 'check', 'diff', 'undo'], EDITS = ['add', 'set', 'move', 'copy', 'turn', 'rm', 'obj', 'rule'];
const ID = /^[a-z][a-z0-9_-]{0,31}$/, SHAPE_ID = /^[A-Za-z][\w-]{0,31}$/;
const f1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const rel = f => path.relative(repo, f).split(path.sep).join('/');
// output is held until the end: a chain that fails part way prints what it did, then that nothing was saved
const log = [], say = m => log.push(m), flush = () => { if (log.length) console.log(log.join('\n')); log.length = 0; };
class Bad extends Error {}
const bad = m => { throw new Bad(m); };

// a few names close to w (typos, part of a name), as " (did you mean a, b?)"
function lev(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
  return d[b.length];
}
function like(w, names) {
  const l = String(w).toLowerCase(), hits = names.map(n => { const m = n.toLowerCase(); return [lev(l, m) - (l.length > 2 && (m.includes(l) || l.includes(m)) ? 3 : 0), n]; })
    .filter(([d, n]) => d <= Math.max(2, n.length / 3)).sort((a, b) => a[0] - b[0]).slice(0, 4).map(h => h[1]);
  return hits.length ? ` (did you mean ${hits.join(', ')}?)` : '';
}

// ---------------------------------------------------------------- files
const fileOf = id => path.join(LEVELS, id, 'layout.json');
const levelIds = () => fs.readdirSync(LEVELS, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(LEVELS, d.name, 'layout.json'))).map(d => d.name);
const format = ({ shapes, ...rest }) => JSON.stringify(rest, null, 2).slice(0, -2) + ',\n  "shapes": [\n' + shapes.map(s => '    ' + JSON.stringify(s)).join(',\n') + '\n  ]\n}\n';   // same as tools/serve.js
let _models, _slots;
const MODELS = () => _models ||= Object.fromEntries((fs.existsSync(PROPS_DIR) ? fs.readdirSync(PROPS_DIR).filter(n => n.endsWith('.meta.json')) : [])
  .map(n => JSON.parse(fs.readFileSync(path.join(PROPS_DIR, n), 'utf8'))).map(m => [m.name, m]));
const SLOTS = () => _slots ||= (() => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(repo, 'src', 'render', 'texlib.json'), 'utf8')).slots || {}); } catch { return []; } })();
const groundMats = () => new Set([...Object.values(K.AREAS), ...Object.values(K.LINES)].map(v => v.mat).filter(Boolean).concat(Object.keys(K.TEXTURE_SLOTS), SLOTS()));

function load(id) {
  if (!ID.test(id)) bad(`level id: lower case letters, digits, - and _ (levels: ${levelIds().join(', ')})`);
  const f = FROM || fileOf(id);
  if (!fs.existsSync(f)) bad(`no layout ${rel(f)} (levels: ${levelIds().join(', ')}; \`new <id>\` starts one)`);
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { bad(`${rel(f)} is not valid JSON (${e.message}): \`${id} undo\` puts back the version before the last save`); }
}
const history = id => { const d = path.join(HIST, id); return fs.existsSync(d) ? fs.readdirSync(d).filter(n => /^\d+\.json$/.test(n)).sort() : []; };
function keepOld(id) {   // the version a save replaces, for undo (tools/serve.js does the same for the editor's saves)
  const f = fileOf(id); if (!fs.existsSync(f)) return;
  const d = path.join(HIST, id); fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(f, path.join(d, Date.now() + '.json'));
  for (const n of history(id).slice(0, -KEEP)) fs.rmSync(path.join(d, n), { force: true });
}
async function save(id, doc, { undo = false, mtime = null } = {}) {
  const f = fileOf(id);
  if (mtime !== null && fs.existsSync(f) && fs.statSync(f).mtimeMs !== mtime) bad(`${rel(f)} changed on disk while this ran (saved in the editor?): run the command again`);
  if (!undo) keepOld(id);
  if (SERVER !== 'off') {
    try {
      // ?kept=1: this tool has kept the old version itself (an older dev server ignores it)
      const r = await fetch(`${SERVER}/api/layout/${id}?kept=1`, { method: 'PUT', body: JSON.stringify(doc), signal: AbortSignal.timeout(3000) });
      if (r.ok) { const j = await r.json().catch(() => ({})); say(`saved through the dev server: ${rel(f)}`); await waitBuild(j.build); return; }
      say(`(the dev server answered ${r.status}: writing the file instead)`);
    } catch { /* no dev server: write the file */ }
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, format(doc));
  say(`saved ${rel(f)} (dev server not running: npm run build to see it)`);
}
// the build the save started (the server's build count was n0 when it took the file): its result
async function waitBuild(n0) {
  if (!isNum(n0)) return;
  const t0 = Date.now();
  while (Date.now() - t0 < 120e3) {
    await new Promise(r => setTimeout(r, 300));
    let b; try { b = await (await fetch(`${SERVER}/api/build`, { signal: AbortSignal.timeout(2000) })).json(); } catch { say('(could not read the build result: GET /api/build)'); return; }
    if (b.n > n0 && !b.busy) {
      if (b.ok) say(`build ok in ${(b.ms / 1000).toFixed(1)} s (a ?live game reloads)`);
      else { say('BUILD FAILED:\n' + String(b.error).trim().split('\n').slice(-12).join('\n')); process.exitCode = 3; }
      return;
    }
  }
  say('the build is still running after 2 min (GET /api/build)');
}

// ---------------------------------------------------------------- shape maths
const extent = pts => { const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; };
const pathLen = pts => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0; return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
const edges = (pts, closed) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]).slice(0, closed ? pts.length : pts.length - 1);
const okPts = (s, min) => Array.isArray(s.pts) && s.pts.length >= min && s.pts.every(p => Array.isArray(p) && p.length === 2 && p.every(isNum));
const ring = s => s.type !== 'line' && s.pts.length > 2;   // areas and buildings are closed shapes
const centre = s => s.type === 'point' ? [s.x, s.z] : [s.pts.reduce((a, p) => a + p[0], 0) / s.pts.length, s.pts.reduce((a, p) => a + p[1], 0) / s.pts.length];
const COMPASS = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] }, DIRS = Object.keys(COMPASS);
const compass = (x, z) => DIRS[(Math.round(Math.atan2(x, -z) / (Math.PI / 4)) % 8 + 8) % 8];
const facing = s => compass(Math.sin(s.rot || 0), Math.cos(s.rot || 0));
// unit direction off the piece a -> b of shape s: out of a building or area, else the line's left
function normal(s, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, n = [dz / l, -dx / l];
  return ring(s) && inPoly((a[0] + b[0]) / 2 + n[0] * 0.05, (a[1] + b[1]) / 2 + n[1] * 0.05, s.pts) ? [-n[0], -n[1]] : n;
}
const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segsCross = (a, b, c, d) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
const selfCrossing = pts => { const E = edges(pts, true); return E.some((e, i) => E.some((f, j) => j > i + 1 && !(i === 0 && j === E.length - 1) && segsCross(e[0], e[1], f[0], f[1]))); };
function shift(s, dx, dz) {
  if (s.type === 'point') { if (isNum(s.x)) s.x = r2(s.x + dx); if (isNum(s.z)) s.z = r2(s.z + dz); }
  else if (Array.isArray(s.pts)) s.pts = s.pts.map(p => Array.isArray(p) ? [r2(p[0] + dx), r2(p[1] + dz)] : p);
  return s;
}

// ---------------------------------------------------------------- buildings and what belongs to them
const housesOf = shapes => shapes.filter(s => s.type === 'building' && okPts(s, 3));
// the building a door belongs to, as world/layout/build.js decides: the one it stands in, else the one with a wall nearest it (within 1.5 m)
function ownerOf(houses, p) {
  const inside = houses.find(b => inPoly(p.x, p.z, b.pts)); if (inside) return inside;
  let best = null, bd = 1.5;
  for (const b of houses) for (const [a, c] of edges(b.pts, true)) { const d = segDist(p.x, p.z, a, c); if (d < bd) { bd = d; best = b; } }
  return best;
}
const innerMid = w => [(w.pts[0][0] + w.pts[1][0]) / 2, (w.pts[0][1] + w.pts[1][1]) / 2];
// a building's own parts: its doors, and the stairs and inner walls in it; with contents, every other point standing in it too
function partsOf(L, b, contents) {
  const H = housesOf(L.shapes);
  return L.shapes.filter(s => s !== b && (
    ((s.kind === 'door' || s.kind === 'window') && isNum(s.x) && isNum(s.z) && ownerOf(H, s) === b) ||
    (s.kind === 'inner' && okPts(s, 2) && inPoly(...innerMid(s), b.pts)) ||
    (s.type === 'point' && s.kind !== 'door' && s.kind !== 'window' && (contents || s.kind === 'stairs') && isNum(s.x) && isNum(s.z) && inPoly(s.x, s.z, b.pts))));
}
// the shapes named, with each building's parts and contents and the patrol routes that start at the soldiers among them (file order)
function group(L, named, alone) {
  const g = new Set(named);
  if (!alone) {
    for (const b of named) if (b.type === 'building' && okPts(b, 3)) for (const p of partsOf(L, b, true)) g.add(p);
    const men = [...g].filter(s => s.kind === 'enemy');
    for (const r of L.shapes) if (r.kind === 'patrol' && okPts(r, 2) && men.some(e => Math.hypot(r.pts[0][0] - e.x, r.pts[0][1] - e.z) < 2)) g.add(r);
  }
  return L.shapes.filter(s => g.has(s));
}

// ---------------------------------------------------------------- one line per shape
const SKIP = new Set(['id', 'type', 'kind', 'pts', 'x', 'z', 'rot', 'smooth']), FACES = new Set(['spawn', 'enemy', 'stairs']);
const extras = s => Object.entries(s).filter(([k]) => !SKIP.has(k)).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' ');
function line(s) {
  const ex = extras(s), tail = ex ? ' ' + ex : '';
  if (s.type === 'point') return `${s.id} ${s.kind} (${f1(s.x)}, ${f1(s.z)})${s.rot ? ' rot=' + f1(s.rot) : ''}${FACES.has(s.kind) ? ' faces ' + facing(s) : ''}${tail}`;
  if (!okPts(s, 1)) return `${s.id} ${s.type} ${s.kind} (no points)${tail}`;
  const e = extent(s.pts), sm = s.smooth ? ' smooth' : '';
  if (s.type === 'line') return `${s.id} line ${s.kind} ${s.pts.length}pts (${f1(s.pts[0][0])}, ${f1(s.pts[0][1])})->(${f1(s.pts.at(-1)[0])}, ${f1(s.pts.at(-1)[1])}) len ${f1(pathLen(s.pts))}${sm}${tail}`;
  return `${s.id} ${s.type} ${s.kind} ${s.pts.length}pts x ${f1(e.x0)}..${f1(e.x1)} z ${f1(e.z0)}..${f1(e.z1)}${sm}${tail}`;
}
const short = v => { const t = v === undefined ? '(none)' : JSON.stringify(v); return t.length > 48 ? t.slice(0, 45) + '...' : t; };

function overview(id, L) {
  const { shapes, logic, ...rest } = L, by = {};
  for (const s of shapes) { const k = `${s.type}:${s.kind}`; by[k] = (by[k] || 0) + 1; }
  say(`${id}: ${JSON.stringify(rest)}`);
  say(`${shapes.length} shapes: ` + Object.entries(by).sort().map(([k, n]) => `${k} ${n}`).join(', '));
  const all = shapes.flatMap(s => s.type === 'point' ? (isNum(s.x) && isNum(s.z) ? [[s.x, s.z]] : []) : okPts(s, 1) ? s.pts : []);
  if (all.length) { const e = extent(all); say(`drawn extent: x ${f1(e.x0)}..${f1(e.x1)}, z ${f1(e.z0)}..${f1(e.z1)}`); }
  const sp = shapes.find(s => s.kind === 'spawn'); say(sp ? 'player start: ' + line(sp) : 'no player start');
  if (logic) say(`logic: ${(logic.objectives || []).length} objectives, ${(logic.rules || []).length} rules (\`${id} logic\` lists them)`);
  say('commands: list [kind] [near=x,z,r] | show | walls | add | set | move | copy | turn | rm | logic | obj | rule | check | diff | undo, chained with + (tools/layout.mjs header)');
}

function list(L, args) {
  let near = null, all = false; const want = new Set();
  for (const a of args) {
    const m = a.match(/^near=(-?[\d.]+),(-?[\d.]+),([\d.]+)$/);
    if (m) near = m.slice(1).map(Number); else if (a === '--all') all = true; else if (a.startsWith('near=')) bad('list: near=x,z,r'); else want.add(a);
  }
  // near: a point within r, or a line, area or building with any piece of its outline within r (or the spot inside it)
  const close = s => s.type === 'point' ? Math.hypot(s.x - near[0], s.z - near[1]) <= near[2]
    : okPts(s, 2) && (edges(s.pts, ring(s)).some(([a, b]) => segDist(near[0], near[1], a, b) <= near[2]) || (ring(s) && inPoly(near[0], near[1], s.pts)));
  const hit = L.shapes.filter(s => (!want.size || want.has(s.kind) || want.has(s.type) || want.has(s.model) || want.has(s.soldier)) && (!near || close(s)));
  const MAX = 60, shown = all ? hit : hit.slice(0, MAX);
  for (const s of shown) say(line(s));
  say(`(${hit.length} of ${L.shapes.length}${shown.length < hit.length ? `; the first ${MAX}: narrow it with a kind or near=, or --all` : ''})`);
}

function walls(L, args) {
  if (args.length !== 1) bad('walls <shapeId>');
  const s = byId(L, args[0]);
  if (!okPts(s, 2)) bad(`walls: ${s.id} is a ${s.type}, not a building or a line`);
  const shut = ring(s), P = K.BUILDINGS[s.kind] || {};
  say(line(s) + (s.type === 'building' ? ` (${s.storeys ?? P.storeys} storeys of ${s.storeyH ?? P.storeyH} m, walls ${s.thick ?? P.thick} m thick)` : ''));
  const doors = L.shapes.filter(p => p.kind === 'door' && isNum(p.x) && isNum(p.z));
  edges(s.pts, shut).forEach(([a, b], k) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const on = doors.filter(p => segDist(p.x, p.z, a, b) < 0.8).map(p => `${p.id}@${r2(((p.x - a[0]) * dx + (p.z - a[1]) * dz) / l2)}`);
    say(`${k}: (${f1(a[0])}, ${f1(a[1])})->(${f1(b[0])}, ${f1(b[1])}) len ${f1(Math.sqrt(l2))} ${shut ? 'faces' : 'left is'} ${compass(...normal(s, a, b))}${on.length ? ' doors ' + on.join(' ') : ''}`);
  });
  say(`(a door: {"kind":"door","on":["${s.id}",<wall>,<0-1>]}; a guard 2 m out of it: {"kind":"enemy","on":["${s.id}",<wall>,0.5,2],"face":"out"})`);
}

// what differs from layout A to layout B, one line each
function changes(A, B) {
  const out = [], { shapes: sa = [], logic: la = {}, ...ra } = A, { shapes: sb = [], logic: lb = {}, ...rb } = B;
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) if (JSON.stringify(ra[k]) !== JSON.stringify(rb[k])) out.push(`~ level ${k}: ${short(ra[k])} -> ${short(rb[k])}`);
  for (const [key, what] of [['objectives', 'obj'], ['rules', 'rule']]) {   // the level logic: one line per objective or rule
    const xa = new Map((la[key] || []).map(o => [o.id, o])), xb = new Map((lb[key] || []).map(o => [o.id, o]));
    for (const [id, o] of xb) { const p = xa.get(id); if (!p) out.push('+ ' + logicLine(what, o)); else if (JSON.stringify(p) !== JSON.stringify(o)) out.push('~ ' + logicLine(what, o)); }
    for (const [id, o] of xa) if (!xb.has(id)) out.push('- ' + logicLine(what, o));
  }
  const ma = new Map(sa.map(s => [s.id, s])), mb = new Map(sb.map(s => [s.id, s]));
  for (const s of sb) {
    const o = ma.get(s.id);
    if (!o) out.push('+ ' + line(s));
    else if (JSON.stringify(o) !== JSON.stringify(s)) out.push(`~ ${s.id} ${s.kind}: ` + [...new Set([...Object.keys(o), ...Object.keys(s)])].filter(k => JSON.stringify(o[k]) !== JSON.stringify(s[k])).map(k => {
      if (k === 'pts' && okPts(o, 1) && okPts(s, 1) && o.pts.length === s.pts.length) {
        const d = s.pts.map((p, i) => [p[0] - o.pts[i][0], p[1] - o.pts[i][1]]);
        if (d.every(q => Math.abs(q[0] - d[0][0]) < 0.011 && Math.abs(q[1] - d[0][1]) < 0.011)) return `moved ${r2(d[0][0])}, ${r2(d[0][1])}`;
        return `pts reshaped (${s.pts.length} points)`;
      }
      return `${k} ${short(o[k])} -> ${short(s[k])}`;
    }).join(', '));
  }
  for (const s of sa) if (!mb.has(s.id)) out.push('- ' + line(s));
  return out;
}

// ---------------------------------------------------------------- problems the layout alone shows
function problems(L) {
  const S = L.shapes, issues = [], warn = (s, m) => issues.push(`${s ? s.id + ' ' : ''}${m}`), B = L.bounds, props = MODELS();
  const ids = new Set(), V = [];   // V: shapes with usable coordinates
  for (const s of S) {
    if (ids.has(s.id)) warn(s, 'duplicate id'); ids.add(s.id);
    if (!TABLES[s.type]) { warn(s, `unknown type ${s.type}`); continue; }
    if (!TABLES[s.type][s.kind]) warn(s, `unknown ${s.type} kind ${s.kind}`);
    const min = s.type === 'line' ? 2 : 3;
    if (s.type === 'point' ? !(isNum(s.x) && isNum(s.z)) : !okPts(s, min)) { warn(s, s.type === 'point' ? 'x or z is not a number' : `needs at least ${min} [x, z] points`); continue; }
    V.push(s);
    const P = s.type === 'point' ? [[s.x, s.z]] : s.pts;
    // ground areas are scenery past the play area (the base ground reaches 40 m and more past the bounds): 60 m for them, forests any way
    const far = s.type === 'area' ? 60 : 30;
    if (B && P.some(([x, z]) => x < B.x0 - far || x > B.x1 + far || z < B.z0 - far || z > B.z1 + far) && !(s.type === 'area' && s.kind === 'forest')) warn(s, `reaches more than ${far} m outside the level bounds`);
  }
  const pts = V.filter(s => s.type === 'point'), houses = housesOf(V);
  const blocks = V.filter(s => s.type === 'area' && (s.kind === 'forest' || s.kind === 'water'));
  const inners = V.filter(s => s.type === 'line' && s.kind === 'inner');
  const freeWalls = V.filter(s => s.type === 'line' && (s.kind === 'wall' || s.kind === 'customWall') && s.pts.length >= 2);   // (a door on one: a doorway in it)
  const blockedBy = (x, z) => blocks.find(a => inPoly(x, z, a.pts));
  const onWall = (x, z, r) => houses.find(b => edges(b.pts, true).some(([p, q]) => segDist(x, z, p, q) < r));
  const wallGap = (b, x, z) => Math.min(...edges(b.pts, true).map(([p, q]) => segDist(x, z, p, q)));
  const pre = (b, k) => b[k] ?? (K.BUILDINGS[b.kind] || K.BUILDINGS.house)[k];   // a building's setting, else its preset's
  // footprint radius of a placed thing (built-in prop sizes in kinds.js POINTS, imported models from their meta size)
  const radius = s => {
    if (s.kind === 'model') { const m = props[s.model]; return m && m.size ? Math.max(m.size[0], m.size[2]) / 2 * (s.scale || 1) : 0; }
    const P = K.POINTS[s.kind]; if (!P || !P.prop) return 0;
    const z = Array.isArray(P.size) ? P.size : [P.size, P.size]; return Math.max(...z) / 2 * (s.size || 1);
  };
  const things = pts.filter(s => radius(s) > 0), name = s => s.kind === 'model' ? s.model : s.kind;
  const spawns = pts.filter(s => s.kind === 'spawn'), sp = spawns[0], men = pts.filter(s => s.kind === 'enemy');
  if (spawns.length !== 1) warn(null, `${spawns.length} player starts (want 1)`);
  // the same shape twice on one spot (an add run twice?)
  const seen = new Map();
  for (const s of V) {
    const key = s.type === 'point' ? `${s.kind}|${s.model || ''}|${Math.round(s.x * 20)}|${Math.round(s.z * 20)}|${s.storey || 0}` : `${s.kind}|${JSON.stringify(s.pts)}|${s.storey || 0}`;
    const o = seen.get(key); if (o) warn(s, `the same ${name(s)} as ${o.id} on the same spot (added twice?)`); else seen.set(key, s);
  }
  for (const s of pts) {
    if (s.kind === 'model' && !props[s.model]) warn(s, `model "${s.model}" is not imported (src/models/props/${s.model}.meta.json)`);
    if (s.kind === 'spawn' || s.kind === 'enemy') {
      const a = blockedBy(s.x, s.z); if (a) warn(s, `${s.kind} inside ${a.kind} ${a.id}`);
      const w = onWall(s.x, s.z, 0.6); if (w) warn(s, `${s.kind} on a wall of building ${w.id}`);
      const t = things.find(o => o !== s && Math.hypot(o.x - s.x, o.z - s.z) < radius(o) * 0.8); if (t) warn(s, `${s.kind} on top of ${name(t)} ${t.id}`);
      if (B && (s.x < B.x0 || s.x > B.x1 || s.z < B.z0 || s.z > B.z1)) warn(s, `${s.kind} outside the level bounds`);
    }
    if (s.kind === 'enemy') {
      if (s.soldier && !TYPES.includes(s.soldier)) warn(s, `unknown soldier type ${s.soldier} (enemies/uniforms.js)`);
      if (s.weapon && !K.WEAPONS.includes(s.weapon)) warn(s, `unknown weapon ${s.weapon}`);
      const o = men.find(m => m !== s && Math.hypot(m.x - s.x, m.z - s.z) < 0.8); if (o && men.indexOf(o) < men.indexOf(s)) warn(s, `stands on soldier ${o.id}`);
      if (sp && Math.hypot(sp.x - s.x, sp.z - s.z) < 3) warn(s, 'soldier within 3 m of the player start');
    }
    if (s.kind === 'door') {
      const d = Math.min(...houses.flatMap(h => edges(h.pts, true).map(([a, b]) => segDist(s.x, s.z, a, b))), ...inners.flatMap(w => edges(w.pts, false).map(([a, b]) => segDist(s.x, s.z, a, b))),
        ...freeWalls.flatMap(w => edges(w.pts, false).map(([a, b]) => segDist(s.x, s.z, a, b))));
      if (!(d < 0.8)) warn(s, `door not on a building, inner wall or wall line (nearest wall ${isFinite(d) ? f1(d) + ' m' : 'none'})`);
      const h = ownerOf(houses, s), k = s.storey || 0;
      if (h && (k > pre(h, 'storeys') - 1 || k < -pre(h, 'basements'))) warn(s, `door on storey ${k} of ${h.id}, which has storeys 0-${pre(h, 'storeys') - 1}${pre(h, 'basements') ? ' and a basement' : ''}`);
    }
    if (s.kind === 'stairs') {
      const h = houses.find(b => inPoly(s.x, s.z, b.pts));
      if (!h) warn(s, 'stairs outside every building');
      else {
        const st = pre(h, 'storeys'), bs = pre(h, 'basements'), from = s.storey || 0;
        if (from + 1 > st - 1 || from < -bs) warn(s, `stairs from storey ${from} in ${h.id} (${st} storeys, ${bs} basements): no floor above to reach`);
        else if ((h.noFloor || []).includes(from + 1)) warn(s, `stairs from storey ${from} in ${h.id} climb to storey ${from + 1}, which has no floor (noFloor)`);
        // the flight: from its foot (x, z) len m up the way it faces, `width` wide; every corner must be clear of the walls
        const len = pre(h, 'storeyH') / K.STAIR.slope, dx = Math.sin(s.rot || 0), dz = Math.cos(s.rot || 0), w = (s.width || K.STAIR.width) / 2, half = pre(h, 'thick') / 2 - 0.05;
        const corners = [[0, -w], [0, w], [len, -w], [len, w]].map(([u, v]) => [s.x + dx * u + dz * v, s.z + dz * u - dx * v]);
        if (corners.some(([x, z]) => !inPoly(x, z, h.pts) || wallGap(h, x, z) < half)) warn(s, `the flight (${f1(len)} m up, facing ${facing(s)}) runs into a wall of ${h.id}: turn it or move it`);
      }
    }
    if (radius(s) > 0) {   // a prop or model across a building wall (inside a building is fine: furniture)
      const r = radius(s) * 0.7, h = onWall(s.x, s.z, r);
      if (h) warn(s, `${name(s)} crosses a wall of building ${h.id}`);
      const a = blockedBy(s.x, s.z); if (a) warn(s, `${name(s)} inside ${a.kind} ${a.id}`);
    }
  }
  for (const b of houses) {
    const roof = pre(b, 'roof');
    if ((roof === 'gable' || roof === 'hip') && b.pts.length !== 4) warn(b, `a ${roof} roof needs 4 corners (it has ${b.pts.length}): it gets a flat roof`);
    if (selfCrossing(b.pts)) warn(b, 'footprint crosses itself');
  }
  if (sp) {   // the player has to be able to get out
    const h = houses.find(b => inPoly(sp.x, sp.z, b.pts) && pre(b, 'ruin') < 0.5);   // a ruin's broken walls let him out
    if (h && !pts.some(d => d.kind === 'door' && d.open !== false && !(d.storey || 0) && ownerOf(houses, d) === h && wallGap(h, d.x, d.z) < 0.8)) warn(sp, `player start inside ${h.id}, which has no open ground-floor door out`);
  }
  for (const r of V.filter(s => s.kind === 'patrol')) {
    if (!men.some(e => Math.hypot(r.pts[0][0] - e.x, r.pts[0][1] - e.z) < 2)) warn(r, 'patrol route starts more than 2 m from every soldier (nobody walks it)');
    r.pts.forEach((p, k) => { const a = blockedBy(p[0], p[1]); if (a) warn(r, `patrol point ${k} inside ${a.kind} ${a.id}`); });
  }
  for (const w of inners) {
    if (!houses.some(h => w.pts.every(([x, z]) => inPoly(x, z, h.pts) || edges(h.pts, true).some(([a, b]) => segDist(x, z, a, b) < 0.5)))) warn(w, 'inner wall not inside a building');
    const h = houses.find(b => inPoly(...innerMid(w), b.pts));
    if (h && (w.storey || 0) > pre(h, 'storeys') - 1) warn(w, `inner wall on storey ${w.storey} of ${h.id}, which has storeys 0-${pre(h, 'storeys') - 1}`);
  }
  // the smoke test's kill spot: 8 m east of the first soldier (hand-built levels list their own soldiers first: see the game's __g.check())
  const e0 = men[0];
  if (e0) {
    const kx = e0.x + 8, kz = e0.z, t = things.find(o => Math.hypot(o.x - kx, o.z - kz) < radius(o) + 0.5), a = blockedBy(kx, kz), h = onWall(kx, kz, 0.6);
    if (t || a || h) warn(e0, `smoke test kill spot (${f1(kx)}, ${f1(kz)}), 8 m east of the first soldier, is blocked by ${(t || a || h).id}`);
  }
  logicProblems(L, V, m => issues.push(m));
  return issues;
}

// ---------------------------------------------------------------- level logic (src/logic/, docs/logic.md)
// the objective ids a hand-built level's data.js lists (they come before the layout's own)
async function dataObjectives(id) {
  if (!fs.existsSync(path.join(LEVELS, id, 'data.js'))) return [];
  try { return ((await dataModule(`levels/${id}/data.js`)).objectives || []).map(o => o.id); } catch { return []; }
}
let DATA_OBJ = [];   // set once in main(): data.js objective ids of the level being changed
// the hand-built gates a hand-built level's data.js names (`gates`: the logic opens and closes them like shut doors)
async function dataGates(id) {
  if (!fs.existsSync(path.join(LEVELS, id, 'data.js'))) return [];
  try { return ((await dataModule(`levels/${id}/data.js`)).gates || []).map(g => g.name); } catch { return []; }
}
let DATA_GATES = [];
// the custom events a level's events.js builds (its default export's keys; the file has no imports)
async function dataEvents(id) {
  if (!fs.existsSync(path.join(LEVELS, id, 'events.js'))) return new Set();
  try { return new Set(Object.keys((await dataModule(`levels/${id}/events.js`)).default || {})); } catch { return new Set(); }
}
let DATA_EVENTS = new Set();
// the custom events the rules run, with whether events.js builds each: lines for logic and check
function eventLines(L) {
  const evs = LC.eventsIn(L), names = [...new Set(evs.map(e => e.name))];
  return names.map(n => `  ${DATA_EVENTS.has(n) ? 'built' : 'TO BUILD'}: "${n}" (rule ${evs.filter(e => e.name === n).map(e => e.rule).join(', ')})`);
}
// the logic's problems (src/logic/check.js, shared with the level editor)
const logicProblems = (L, V, push) => LC.logicProblems(L, V, m => push(m), { gates: DATA_GATES, objectives: DATA_OBJ, like, sounds: SOUND_NAMES });
// one line for an objective or rule
function logicLine(what, o) {
  const q = v => JSON.stringify(v);
  if (what === 'obj') return `obj ${o.id} ${q(o.text ?? '')}` + (o.show ? ` show=${q(o.show)}` : '') + (o.done ? ` done=${q(o.done)}` : '') + (o.fail ? ` fail=${q(o.fail)}` : '') + (o.optional ? ' optional' : '') + (o.after ? ` after=${o.after}` : '');
  const t = ['delay', 'every', 'times'].filter(k => o[k] !== undefined).map(k => ` ${k}=${o[k]}`).join('') + (o.until ? ` until=${q(o.until)}` : '') + (o.repeat ? ' repeat' : '');
  return `rule ${o.id} when=${q(o.when ?? '')}${t} do: ${LP.actionList(o.do).join(' | ')}` + (o.note ? `  (${o.note})` : '');
}
function showLogic(L) {
  const lg = L.logic || {}, named = L.shapes.filter(s => s.name);
  if (DATA_OBJ.length) say(`objectives from data.js (first): ${DATA_OBJ.join(', ')}`);
  say(`objectives (${(lg.objectives || []).length}):`); for (const o of lg.objectives || []) say('  ' + logicLine('obj', o));
  say(`rules (${(lg.rules || []).length}):`); for (const r of lg.rules || []) say('  ' + logicLine('rule', r));
  const ev = eventLines(L); if (ev.length) { say(`custom events (${ev.length}; built in src/levels/${L.id}/events.js):`); for (const x of ev) say(x); }
  const by = new Map(); for (const s of named) by.set(s.name, [...(by.get(s.name) || []), `${s.kind === 'model' ? s.model : s.kind} ${s.id}`]);
  say(`names (${by.size}): ` + ([...by].map(([n, g]) => `${n} = ${g.join(', ')}`).join('; ') || 'none (set <id> name=<name>)'));
}
// obj|rule add '<json>' ... | set <id ...> key=value ... | rm <id ...>
function logicEdit(L, what, args) {
  const [sub, ...a] = args, key = what === 'obj' ? 'objectives' : 'rules', label = what === 'obj' ? 'objective' : 'rule';
  const usage = `${what} add '<json>' ... | ${what} set <id ...> key=value ... | ${what} rm <id ...> (tools/layout.mjs header)`;
  L.logic ||= {}; const list = (L.logic[key] ||= []);
  const find = id => list.find(o => o.id === id) || bad(`no ${label} ${id}${like(id, list.map(o => o.id))}`);
  const RAW = new Set(['text', 'show', 'done', 'fail', 'when', 'until', 'note', 'after']);
  const doOf = raw => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : [String(v)]; } catch { return [raw]; } };
  if (sub === 'add') {
    if (!a.length) bad(usage);
    for (const j of a) {
      let v; try { v = JSON.parse(j); } catch (e) { bad(`${what} add: not JSON (${e.message}): ${j.slice(0, 60)}`); }
      for (const o of Array.isArray(v) ? v : [v]) {
        if (!o || typeof o !== 'object' || Array.isArray(o)) bad(`${what} add: each ${label} is a JSON object`);
        if (!LP.NAME.test(String(o.id ?? ''))) bad(`${what} add: needs an id (a letter, then letters, digits, _ or -)`);
        if (list.some(x => x.id === o.id)) bad(`${what} add: ${label} ${o.id} exists (${what} set ${o.id} ... changes it)`);
        if (what === 'obj' && !o.text) bad('obj add: needs text');
        if (what === 'rule' && o.do === undefined) bad('rule add: needs do (an action or a list of them)');
        if (what === 'rule') o.do = LP.actionList(o.do);
        list.push(o); say('+ ' + logicLine(what, o));
      }
    }
  } else if (sub === 'set') {
    const at = a.findIndex(x => x.includes('=')), ids = at < 0 ? a : a.slice(0, at), kvs = at < 0 ? [] : a.slice(at);
    if (!ids.length || !kvs.length) bad(usage);
    for (const id of ids) {
      const o = find(id);
      for (const kv of kvs) {
        const i = kv.indexOf('='), k = kv.slice(0, i), raw = kv.slice(i + 1);
        if (k === 'id') bad(`${what} set: the id cannot change (rm it and add it again)`);
        if (raw === '-') { delete o[k]; continue; }
        let v = raw; if (k === 'do') v = doOf(raw); else if (!RAW.has(k)) try { v = JSON.parse(raw); } catch { v = raw; }
        o[k] = v;
      }
      say('= ' + logicLine(what, o));
    }
  } else if (sub === 'rm') {
    if (!a.length) bad(usage);
    for (const id of a) { const o = find(id); list.splice(list.indexOf(o), 1); say('- ' + logicLine(what, o)); }
  } else bad(usage);
  if (!list.length) delete L.logic[key];
  if (!Object.keys(L.logic).length) delete L.logic;
}

// ---------------------------------------------------------------- shorthands and validation (add, set)
function infer(s) {   // type from kind; an imported model's name as the kind
  if (s.kind === undefined && s.model !== undefined) s.kind = 'model';
  if (typeof s.kind === 'string' && !TYPE_OF[s.kind] && MODELS()[s.kind]) { s.model = s.kind; s.kind = 'model'; }
  if (s.type === undefined && TYPE_OF[s.kind]) s.type = TYPE_OF[s.kind];
}
// on: [shapeId, wall, t, out] -> x, z on that wall t of the way along and out m off it, rot along it; returns the wall's outward direction
function placeOn(L, s) {
  if (s.on === undefined) return null;
  const on = typeof s.on === 'string' ? s.on.split(',') : s.on; delete s.on;
  if (s.type !== 'point') bad('on: for points (doors, soldiers, props)');
  if (!Array.isArray(on) || on.length < 2) bad('on: [shapeId, wall, t, out] (t default 0.5 along the wall, out default 0 m off it)');
  const o = byId(L, String(on[0])), k = Number(on[1]), t = on[2] === undefined ? 0.5 : Number(on[2]), off = Number(on[3] || 0);
  if (!okPts(o, 2)) bad(`on: ${o.id} is not a building or a line`);
  const E = edges(o.pts, ring(o));
  if (!(Number.isInteger(k) && k >= 0 && k < E.length)) bad(`on: ${o.id} has walls 0-${E.length - 1} (walls ${o.id} lists them)`);
  if (!(t >= 0 && t <= 1) || !isNum(off)) bad('on: t is 0-1 along the wall, out is metres off it');
  const [a, b] = E[k], n = normal(o, a, b);
  s.x = r2(a[0] + (b[0] - a[0]) * t + n[0] * off); s.z = r2(a[1] + (b[1] - a[1]) * t + n[1] * off);
  if (s.rot === undefined) s.rot = r3(Math.atan2(b[0] - a[0], b[1] - a[1]));
  return n;
}
// face: compass, [x, z], a shape id, or out / in (with on) -> rot
function faceTo(L, s, n) {
  if (s.face === undefined) return;
  const f = s.face; delete s.face;
  if (s.type !== 'point') bad('face: for points (soldiers, the player start, props)');
  if (!isNum(s.x) || !isNum(s.z)) bad('face: give x and z (or on) too');
  let v;
  if (typeof f === 'string' && COMPASS[f.toLowerCase()]) v = COMPASS[f.toLowerCase()];
  else if (f === 'out' || f === 'in') { if (!n) bad('face out / in: only with on'); v = f === 'out' ? n : [-n[0], -n[1]]; }
  else if (Array.isArray(f) && f.length === 2 && f.every(isNum)) v = [f[0] - s.x, f[1] - s.z];
  else if (typeof f === 'string') { const [cx, cz] = centre(byId(L, f)); v = [cx - s.x, cz - s.z]; }
  else bad('face: n|ne|e|se|s|sw|w|nw, [x, z], a shape id, or out / in with on');
  if (Math.hypot(v[0], v[1]) < 1e-6) bad('face: that is the spot it stands on');
  s.rot = r3(Math.atan2(v[0], v[1]));
}
// row: [n, dx, dz] / grid: [nx, nz, dx, dz] -> the shape repeated (the first keeps a given id)
function copies(s) {
  const R = s.row, G = s.grid; delete s.row; delete s.grid;
  if (R === undefined && G === undefined) return [s];
  const A = R ?? G, good = Array.isArray(A) && A.length === (R !== undefined ? 3 : 4) && A.every(isNum) && Number.isInteger(A[0]) && (R !== undefined || Number.isInteger(A[1]));
  if (!good) bad(R !== undefined ? 'row: [n, dx, dz]' : 'grid: [nx, nz, dx, dz]');
  const offs = [];
  if (R !== undefined) for (let i = 0; i < R[0]; i++) offs.push([i * R[1], i * R[2]]);
  else for (let j = 0; j < G[1]; j++) for (let i = 0; i < G[0]; i++) offs.push([i * G[2], j * G[3]]);
  if (offs.length < 1 || offs.length > 400) bad('row / grid: 1 to 400 copies');
  return offs.map(([dx, dz], i) => { const c = shift(structuredClone(s), dx, dz); if (i) delete c.id; return c; });
}
// errors (nothing is saved) and warnings for shape s; keys: the fields given just now (unknown ones are warned about)
function validate(s, keys = Object.keys(s)) {
  const E = [], W = [];
  if (!TYPE_OF[s.kind]) E.push(s.kind === undefined ? 'needs a kind (`kinds` lists them)' : `unknown kind ${s.kind}${like(s.kind, [...Object.keys(TYPE_OF), ...Object.keys(MODELS())])}`);
  else if (s.type !== TYPE_OF[s.kind]) E.push(`${s.kind} is a ${TYPE_OF[s.kind]}, not a ${s.type}`);
  if (s.id !== undefined && !SHAPE_ID.test(s.id)) E.push('id: a letter, then letters, digits, _ or -');
  if (s.name !== undefined && (!LP.NAME.test(String(s.name)) || LP.RESERVED.has(s.name))) E.push(`name: a letter, then letters, digits, _ or - (not ${[...LP.RESERVED].join(', ')})`);
  if (s.type === 'point') {
    if (!isNum(s.x) || !isNum(s.z)) E.push('needs x and z (metres; or on)');
    for (const k of ['rot', 'y', 'scale', 'size', 'width']) if (s[k] !== undefined && !isNum(s[k])) E.push(`${k}: a number`);
    if (s.kind === 'model' && !MODELS()[s.model]) E.push(`model ${s.model ?? '(none given)'} is not imported${like(String(s.model ?? ''), Object.keys(MODELS()))}`);
    if (s.soldier !== undefined && !TYPES.includes(s.soldier)) E.push(`unknown soldier type ${s.soldier}${like(String(s.soldier), TYPES)}`);
    if (s.weapon !== undefined && !K.WEAPONS.includes(s.weapon)) E.push(`weapon: ${K.WEAPONS.filter(Boolean).join('|')} ('' = the type's own)`);
    if (s.skill !== undefined && !(Number.isInteger(s.skill) && s.skill >= 1 && s.skill <= 10)) E.push('skill: a whole number 1-10');
    if (s.grenades !== undefined && !(Number.isInteger(s.grenades) && s.grenades >= 0)) E.push('grenades: a whole number');
    if (s.storey !== undefined && !Number.isInteger(s.storey)) E.push('storey: a whole number (0 = ground floor, -1 = basement)');
    if (s.use !== undefined && !LP.USES.includes(s.use)) E.push(`use: ${LP.USES.join('|')}`);
    for (const k of ['hold', 'fuse']) if (s[k] !== undefined && !(isNum(s[k]) && s[k] >= 0)) E.push(`${k}: a number of s`);
    if (s.wreck !== undefined && !MODELS()[s.wreck]) E.push(`wreck: ${s.wreck} is not an imported model${like(String(s.wreck), Object.keys(MODELS()))}`);
    if (s.needs !== undefined && (!LP.NAME.test(String(s.needs)) || LP.RESERVED.has(s.needs))) E.push('needs: the name or id of a thing with use take');
    for (const k of ['prompt', 'hold', 'fuse', 'wreck']) if (s[k] !== undefined && s.use === undefined) W.push(`${k} only matters with use`);
    for (const k of ['hidden', 'alerted', 'combat', 'stick', 'fragile', 'stay', 'aggressive']) if (s[k] !== undefined && typeof s[k] !== 'boolean') E.push(`${k}: true or false`);
    if (s.effect !== undefined && !LP.EFFECTS.includes(s.effect)) E.push(`effect: ${LP.EFFECTS.join('|')}`);
    if (s.blast !== undefined && !(isNum(s.blast) && s.blast > 0)) E.push('blast: a number, its size in grenades (2 and up: a big one)');
    if (s.bomb !== undefined && !MODELS()[s.bomb]) E.push(`bomb: ${s.bomb} is not an imported model${like(String(s.bomb), Object.keys(MODELS()))}`);
    for (const k of ['fragile', 'effect', 'blast', 'bomb']) if (s[k] !== undefined && s.use === undefined) W.push(`${k} only matters with use`);
    if (s.bomb !== undefined && s.use !== 'explosive') W.push('bomb only matters with use=explosive');
    if (s.stock !== undefined && s.stock !== 'ground') E.push('stock: ground (or leave it out)');
    if (s.stock !== undefined && !(s.kind === 'model' && /^mg(42|34)$/.test(s.model))) W.push('stock only matters on a machine gun (model mg42 / mg34)');
    if (s.pace !== undefined && !LP.PACES.includes(s.pace)) E.push(`pace: ${LP.PACES.join('|')}`);
    if (s.atEnd !== undefined && !LP.AT_ENDS.includes(s.atEnd)) E.push(`atEnd: ${LP.AT_ENDS.join('|')}`);
    if (s.route !== undefined && (!LP.NAME.test(String(s.route)) || LP.RESERVED.has(s.route))) E.push('route: the name or id of a route line');
    for (const k of ['alerted', 'combat', 'route', 'pace', 'atEnd', 'stick', 'stay', 'aggressive']) if (s[k] !== undefined && s.kind !== 'enemy') W.push(`${k} only matters on a soldier`);
    // tags that exclude each other: combat already is on edge, and goes to the fight (stay put waits for the player)
    for (const k of ['alerted', 'stay']) if (s.combat === true && s[k] === true) W.push(`combat and ${k === 'stay' ? 'stay put' : k} together: combat wins`);
    for (const k of ['pace', 'atEnd', 'stick']) if (s[k] !== undefined && s.kind === 'enemy' && s.route === undefined) W.push(`${k} only matters with route (or a spawn's route=)`);
  } else if (TYPE_OF[s.kind]) {
    const min = s.type === 'line' ? 2 : 3;
    if (!okPts(s, min)) E.push(`pts: at least ${min} [x, z] points`);
    for (const k of ['width', 'height', 'tile', 'storeys', 'storeyH', 'thick', 'ruin', 'windows', 'lit', 'basements', 'storey']) if (s[k] !== undefined && !isNum(s[k])) E.push(`${k}: a number`);
    if (s.noFloor !== undefined && !(Array.isArray(s.noFloor) && s.noFloor.every(Number.isInteger))) E.push('noFloor: a list of storeys with no floor, e.g. [1, 2]');
  }
  if (TYPE_OF[s.kind]) {
    const known = new Set(['id', 'type', 'kind', ...FIELDS[s.type]]);
    for (const k of keys) if (!known.has(k)) W.push(`${k} is not a ${s.type} field, so nothing reads it${like(k, [...known])}`);
    if (s.style !== undefined && !K.FOREST_STYLES[s.style]) W.push(`style ${s.style} is not a forest style${like(String(s.style), Object.keys(K.FOREST_STYLES))}`);
  }
  if (s.type === 'building') {
    const mat = (k, T) => { if (s[k] !== undefined && !(s[k] in T) && !SLOTS().includes(s[k])) W.push(`${k} ${s[k]}: not ${Object.keys(T).join('|')} or a texture library slot`); };
    mat('wall', K.WALL_MATS); mat('roofMat', K.ROOF_MATS); mat('floor', K.FLOORS);
    mat('innerMat', K.WALL_MATS); mat('ceilMat', K.WALL_MATS);
    if (s.roof !== undefined && !K.ROOFS.includes(s.roof)) E.push(`roof: ${K.ROOFS.join('|')}`);
  }
  if (s.mat !== undefined && (s.type === 'area' || s.type === 'line') && !groundMats().has(s.mat)) W.push(`mat ${s.mat}: not a ground material or texture library slot`);
  return { E, W };
}

// ---------------------------------------------------------------- commands that change the layout
const touched = new Set();   // ids added or changed: the problems check after a change looks at what it brought in
let idFrom = 1, lastNew = [];   // lastNew: the shapes the last add or copy in this chain made (@last)
const nextId = L => { const have = new Set(L.shapes.map(s => s.id)); while (have.has('c' + idFrom)) idFrom++; return 'c' + idFrom++; };
// a shape by id; @last = the first shape the last add or copy made
const byId = (L, sid) => sid === '@last' ? (lastNew[0] || bad('@last: no add or copy before it in this chain'))
  : L.shapes.find(s => s.id === sid) || bad(`no shape ${sid}${like(sid, L.shapes.map(s => s.id))}`);
// a list of ids, @last standing for every shape the last add or copy made
const shapesOf = (L, ids) => ids.flatMap(sid => sid === '@last' ? (lastNew.length ? lastNew : bad('@last: no add or copy before it in this chain')) : [byId(L, sid)]);

function add(L, args) {
  if (!args.length) bad("add '<json>' ... (a shape: {\"kind\":..., \"x\":..., \"z\":...} or {\"kind\":..., \"pts\":[[x, z], ...]}; in bash, single-quote the JSON)");
  const made = [];
  for (const j of args) {
    let v; try { v = JSON.parse(j); } catch (e) { bad(`add: not JSON (${e.message}): ${j.slice(0, 60)}`); }
    for (const raw of Array.isArray(v) ? v : [v]) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('add: each shape is a JSON object');
      const s0 = structuredClone(raw); infer(s0);
      if (s0.kind === 'model' && s0.use === undefined && K.MODEL_USE[s0.model]) s0.use = K.MODEL_USE[s0.model];   // documents: taken with F
      const n = placeOn(L, s0);
      for (const s of copies(s0)) {
        faceTo(L, s, n);
        const { E, W } = validate(s);
        if (E.length) bad(`add ${short(raw)}: ${E.join('; ')}`);
        // an id given is kept (later shapes and commands can name it); taken, it is refused rather than renamed
        if (s.id !== undefined && L.shapes.some(o => o.id === s.id)) bad(`add: id ${s.id} is taken (leave id out for a new one)`);
        const sid = s.id ?? nextId(L), o = { id: sid, type: s.type, kind: s.kind };   // id, type and kind first, as the editor writes them
        for (const [k, val] of Object.entries(s)) if (k !== 'id') o[k] = val;
        L.shapes.push(o); made.push(o); touched.add(sid);
        say('+ ' + line(o)); for (const w of W) say(`  warning: ${w}`);
      }
    }
  }
  lastNew = made;
}
function setLevel(L, kvs) {
  for (const kv of kvs) {
    const i = kv.indexOf('='), k = kv.slice(0, i), raw = kv.slice(i + 1);
    if (['shapes', 'version', 'id'].includes(k)) bad(`set level: ${k} cannot change`);
    if (raw === '-') { delete L[k]; continue; }
    let v; try { v = JSON.parse(raw); } catch { v = raw; }
    if (k === 'name') v = raw;
    if (k === 'bounds' && !(v && ['x0', 'x1', 'z0', 'z1'].every(c => isNum(v[c])) && v.x0 < v.x1 && v.z0 < v.z1)) bad('bounds: {"x0":..,"x1":..,"z0":..,"z1":..} with x0 < x1 and z0 < z1');
    if (k === 'ground' && !K.AREAS[v] && !groundMats().has(v)) say(`  warning: ground ${v} is not an area kind or ground material${like(String(v), Object.keys(K.AREAS))}`);
    if (k === 'sky' && MODELS()[v]?.cat !== 'sky') say(`  warning: sky ${v} is not an imported model with cat=sky (${Object.values(MODELS()).filter(m => m.cat === 'sky').map(m => m.name).join(', ') || 'none imported'})`);
    if (!LEVEL_FIELDS.includes(k)) say(`  warning: ${k} is not a level setting (${LEVEL_FIELDS.slice(2).join(', ')})`);
    L[k] = v;
  }
  const { shapes, ...rest } = L; say(`= level ${JSON.stringify(rest)} (${shapes.length} shapes)`);
}
function set(L, args) {
  const at = args.findIndex(a => a.includes('=')), ids = at < 0 ? args : args.slice(0, at), kvs = at < 0 ? [] : args.slice(at);
  if (!ids.length || !kvs.length) bad('set <shapeId ...> key=value ... (set level key=value for the level settings)');
  for (const kv of kvs) if (kv.indexOf('=') < 1) bad(`set: ${kv} is not key=value (ids go first; quote a value with spaces: text='two words')`);
  if (ids.includes('level')) { if (ids.length > 1) bad('set level ...: on its own'); setLevel(L, kvs); return; }
  const given = kvs.map(kv => kv.slice(0, kv.indexOf('=')));
  for (const s of shapesOf(L, ids)) {
    const sid = s.id, keys = [];
    for (const kv of kvs) {
      const i = kv.indexOf('='), k = kv.slice(0, i), raw = kv.slice(i + 1);
      if (k === 'id' || k === 'type') bad('set: id and type cannot change (rm it and add a new one)');
      if (raw === '-') { delete s[k]; continue; }
      let v; try { v = JSON.parse(raw); } catch { v = raw; }
      s[k] = k === 'text' ? raw : v; keys.push(k);
    }
    infer(s);
    if (given.includes('on') && !given.includes('rot') && !given.includes('face')) delete s.rot;   // on a new wall: turned along it
    faceTo(L, s, placeOn(L, s));
    const { E, W } = validate(s, keys.filter(k => k in s));
    if (E.length) bad(`set ${sid}: ${E.join('; ')}`);
    touched.add(sid); say('= ' + line(s)); for (const w of W) say(`  warning: ${w}`);
  }
}
function moveOrCopy(L, cmd, args, alone) {
  const nums = []; while (args.length && /^-?(\d+\.?\d*|\.\d+)$/.test(args.at(-1))) nums.unshift(Number(args.pop()));
  if (!args.length || !(nums.length === 2 || (cmd === 'copy' && nums.length === 3))) bad(cmd === 'move' ? 'move <shapeId ...> dx dz' : 'copy <shapeId ...> dx dz [n]');
  const [dx, dz, n = 1] = nums;
  if (!(Number.isInteger(n) && n >= 1 && n <= 200)) bad('copy: n is 1-200');
  const named = shapesOf(L, args), g = group(L, named, alone), extra = g.filter(s => !named.includes(s));
  if (cmd === 'move') for (const s of g) { shift(s, dx, dz); touched.add(s.id); say('> ' + line(s)); }
  else {
    const made = [];
    for (let i = 1; i <= n; i++) for (const s of g) { const c = shift(structuredClone(s), dx * i, dz * i); c.id = nextId(L); L.shapes.push(c); made.push(c); touched.add(c.id); say(`+ ${line(c)} (copy of ${s.id})`); }
    lastNew = made;
  }
  if (extra.length) say(`  (${extra.map(s => s.id).join(' ')} went along: parts, contents or patrol routes; --alone for only the shapes named)`);
}
// turn shapes deg degrees clockwise seen from above (north up) about (x, z), by default the middle of the shapes named; parts go along as in move
function turnShapes(L, args, alone) {
  let piv = null; const ids = [];
  for (const a of args) { const m = a.match(/^around=(-?[\d.]+),(-?[\d.]+)$/); if (m) piv = [Number(m[1]), Number(m[2])]; else ids.push(a); }
  const deg = Number(ids.pop());
  if (!ids.length || !isNum(deg)) bad('turn <shapeId ...> degrees [around=x,z] (clockwise seen from above, north up)');
  const named = shapesOf(L, ids), g = group(L, named, alone);
  if (!piv) { const e = extent(named.flatMap(s => s.type === 'point' ? [[s.x, s.z]] : okPts(s, 1) ? s.pts : [])); piv = [(e.x0 + e.x1) / 2, (e.z0 + e.z1) / 2]; }
  const t = deg * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
  const about = ([x, z]) => { const dx = x - piv[0], dz = z - piv[1]; return [r2(piv[0] + dx * c - dz * sn), r2(piv[1] + dx * sn + dz * c)]; };
  for (const s of g) {
    if (s.type === 'point') { [s.x, s.z] = about([s.x, s.z]); const r = (s.rot || 0) - t; s.rot = r3(Math.atan2(Math.sin(r), Math.cos(r))); }
    else if (okPts(s, 1)) s.pts = s.pts.map(about);
    touched.add(s.id); say('> ' + line(s));
  }
  if (g.length > named.length) say(`  (${g.filter(s => !named.includes(s)).map(s => s.id).join(' ')} went along; --alone for only the shapes named)`);
}
function rm(L, args, alone) {
  if (!args.length) bad('rm <shapeId ...>');
  const named = shapesOf(L, args), all = new Set(named);
  if (!alone) for (const b of named) if (b.type === 'building' && okPts(b, 3)) for (const p of partsOf(L, b, false)) all.add(p);
  for (const s of L.shapes.filter(x => all.has(x))) { L.shapes.splice(L.shapes.indexOf(s), 1); say('- ' + line(s)); }
  const extra = [...all].filter(s => !named.includes(s));
  if (extra.length) say(`  (${extra.map(s => s.id).join(' ')}: the building's doors, stairs and inner walls; --alone keeps them)`);
}

// ---------------------------------------------------------------- kinds
function kinds(want) {
  const row = (name, T, f) => say(`${name}: ` + Object.entries(T).map(([k, v]) => k + (f ? f(v) : '')).join(', '));
  const S = {
    areas: () => row('area kinds', K.AREAS),
    lines: () => row('line kinds (default width / height m)', K.LINES, v => (v.width ? ' w' + v.width : '') + (v.height ? ' h' + v.height : '')),
    points: () => {
      row('point kinds', Object.fromEntries(Object.entries(K.POINTS).filter(([, v]) => !v.prop)));
      say('point fields: x z rot (radians, soldiers face (sin rot, cos rot)) y; model: model scale; door: open storey; stairs: storey (-1 = basement) width; crater: size; note: text label');
      say(`sizes: stairs ${JSON.stringify(K.STAIR)} door ${JSON.stringify(K.DOOR)} window ${JSON.stringify(K.WINDOW)}`);
    },
    props: () => row('built-in props (point kind; size m)', Object.fromEntries(Object.entries(K.POINTS).filter(([, v]) => v.prop)), v => ' ' + (Array.isArray(v.size) ? v.size.join('x') : v.size)),
    buildings: () => {
      row('building kinds (storeys x storeyH, roof, wall)', K.BUILDINGS, v => ` ${v.storeys}x${v.storeyH} ${v.roof} ${v.wall}${v.ruin ? ' ruin' + v.ruin : ''}${v.basements ? ' basement' : ''}`);
      say(`building settings: storeys storeyH thick wall(${Object.keys(K.WALL_MATS).join('|')}) roof(${K.ROOFS.join('|')}) roofMat(${Object.keys(K.ROOF_MATS).join('|')}) floor(${Object.keys(K.FLOORS).join('|')}) ruin(0-1) windows(m apart) lit(0-1) basements slits`);
    },
    enemy: () => say(`enemy fields: soldier(${TYPES.join('|')}) weapon(${K.WEAPONS.filter(Boolean).join('|')}) grenades skill(1-10) officer(true|false: false makes an officer type an ordinary soldier)`),
    level: () => say('level settings (set level key=value): name, ground (an area kind or ground material), sky (an imported model with cat=sky), bounds {x0,x1,z0,z1}'),
    models: q => {
      const ms = Object.values(MODELS()).filter(m => !q || m.cat === q || m.name.includes(q)), cats = {};
      for (const m of ms) (cats[m.cat || 'misc'] ||= []).push(`${m.name} ${(m.size || []).map(f1).join('x')}`);
      say(`imported models (kind <name>, or kind model + model <name>; size x*y*z m), ${ms.length}${q ? ` matching ${q}` : ''}:`);
      for (const [c, l] of Object.entries(cats).sort()) say(`  ${c}: ${l.join(', ')}`);
    },
  };
  if (want[0] === 'models') return S.models(want.slice(1).join(' '));
  for (const k of want.length ? want : Object.keys(S)) { if (!S[k]) bad(`kinds: sections are ${Object.keys(S).join(', ')}${like(k, Object.keys(S))}`); S[k](); }
}

// ---------------------------------------------------------------- the command line
const argv = process.argv.slice(2), DRY = argv.includes('--dry'), [a0, ...rest] = argv.filter(a => a !== '--dry');
let pending = false;   // a change was under way: a failure says nothing was saved
async function undo(id) {
  if (!ID.test(id)) bad(`level id: lower case letters, digits, - and _ (levels: ${levelIds().join(', ')})`);
  const vs = history(id);
  if (!vs.length) bad(`undo: no earlier version of ${id} kept (every save keeps one from now on)`);
  const f = path.join(HIST, id, vs.at(-1)), old = JSON.parse(fs.readFileSync(f, 'utf8'));
  let L; try { L = load(id); } catch { L = { shapes: [] }; }
  const d = changes(L, old), mtime = fs.existsSync(fileOf(id)) ? fs.statSync(fileOf(id)).mtimeMs : null;
  say(`undo: back to ${id} as it was before the save at ${new Date(Number(vs.at(-1).slice(0, -5))).toLocaleTimeString('en-GB')} (${d.length} changes):`);
  for (const x of d.slice(0, 40)) say('  ' + x);
  if (d.length > 40) say(`  ... and ${d.length - 40} more`);
  if (DRY) { say('(--dry: nothing saved)'); return; }
  pending = true; await save(id, old, { undo: true, mtime });
  fs.rmSync(f, { force: true });
  say(`(${vs.length - 1} older versions kept)`);
}
async function main() {
  if (!a0) bad('usage: node tools/layout.mjs kinds [section] | <level id> [command ...] [+ command ...] | new <id> [name] (see the file header)');
  if (a0 === 'kinds') return kinds(rest);
  if (a0 === 'new') {
    const id = rest[0] || '';
    if (!ID.test(id)) bad('new <id> [name]: lower case letters, digits, - and _');
    if (fs.existsSync(fileOf(id))) bad('already exists: ' + rel(fileOf(id)));
    say(`new level ${id}: a player start at (0, 0), bounds -60..60 each way`);
    if (DRY) { say('(--dry: nothing saved)'); return; }
    pending = true;
    return save(id, { version: 1, id, name: rest.slice(1).join(' ') || id, ground: 'grass', bounds: { x0: -60, x1: 60, z0: -60, z1: 60 }, shapes: [{ id: 'c1', type: 'point', kind: 'spawn', x: 0, z: 0, rot: 0 }] });
  }
  const id = a0, segs = [[]];
  for (const a of rest) if (a === '+') segs.push([]); else segs.at(-1).push(a);
  if (segs.some(s => s[0] === 'undo')) { if (segs.length > 1 || segs[0].length > 1) bad('undo goes on its own'); return undo(id); }
  if (FROM && !segs.every(s => s[0] === 'check')) bad('LAYOUT_FROM: only check reads a layout from another file');
  const L = load(id), mtime = fs.statSync(FROM || fileOf(id)).mtimeMs;
  DATA_OBJ = await dataObjectives(id); DATA_GATES = await dataGates(id); DATA_EVENTS = await dataEvents(id);
  if (segs.length === 1 && !segs[0].length) return overview(id, L);
  if (segs.some(s => !s.length)) bad('a lone + goes between two commands');
  const before = segs.some(s => EDITS.includes(s[0])) ? problems(L) : [];
  let changed = false, checked = false;
  for (const [cmd, ...a] of segs) {
    const flags = a.filter(x => x.startsWith('--')), args = a.filter(x => !x.startsWith('--'));
    const allowed = { list: ['--all'], move: ['--alone'], copy: ['--alone'], turn: ['--alone'], rm: ['--alone'] }[cmd] || [];
    for (const f of flags) if (!allowed.includes(f)) bad(`${cmd}: unknown flag ${f}${allowed.length ? ` (${allowed.join(' ')})` : ''}`);
    const alone = flags.includes('--alone'), edit = EDITS.includes(cmd);
    if (edit) { pending = changed = true; }
    switch (cmd) {
      case 'list': list(L, a); break;
      case 'show': if (!args.length) bad('show <shapeId ...>'); for (const s of shapesOf(L, args)) say(JSON.stringify(s)); break;
      case 'walls': walls(L, args); break;
      case 'add': add(L, args); break;
      case 'set': set(L, args); break;
      case 'move': case 'copy': moveOrCopy(L, cmd, args, alone); break;
      case 'turn': turnShapes(L, args, alone); break;
      case 'rm': rm(L, args, alone); break;
      case 'logic': showLogic(L); break;
      case 'obj': case 'rule': logicEdit(L, cmd, args); break;
      case 'diff': {
        let old;
        try { old = JSON.parse(execFileSync('git', ['show', `HEAD:src/levels/${id}/layout.json`], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 })); }
        catch { old = { ...Object.fromEntries(Object.entries(L).filter(([k]) => k !== 'shapes')), shapes: [] }; say('(not in the last commit: every shape is new)'); }
        const d = changes(old, L); for (const x of d.slice(0, 80)) say(x);
        say(d.length ? `(${d.length} changes since the last commit${d.length > 80 ? '; the first 80' : ''})` : 'no changes since the last commit');
        break;
      }
      case 'check': {
        const p = problems(L); for (const x of p) say(x);
        const todo = eventLines(L).filter(x => x.includes('TO BUILD')); if (todo.length) { say(`custom events not built yet (src/levels/${id}/events.js):`); for (const x of todo) say(x); }
        say(p.length ? `(${p.length} problems in ${id}, ${L.shapes.length} shapes; in the game \`await __g.check()\` checks the built level)` : `no problems found (${id}: ${L.shapes.length} shapes checked from the layout; in the game, \`await __g.check()\` checks the built level)`);
        if (p.length && segs.length === 1) process.exitCode = 2;
        checked = true; break;
      }
      default: bad(`unknown command ${cmd}${like(cmd, COMMANDS)} (tools/layout.mjs header)`);
    }
  }
  if (!changed) return;
  if (!checked) {   // what this change brought in (check lists everything)
    const was = new Set(before), now = problems(L), isNow = new Set(now), fresh = now.filter(p => !was.has(p));
    const fixed = before.filter(p => !isNow.has(p)).length, older = now.length - fresh.length;
    const tail = (fixed ? `, ${fixed} fixed` : '') + (older ? ` (${older} from before: check lists them)` : '');
    if (fresh.length) { say(`problems this brought in${tail}:`); for (const p of fresh) say('  ' + p); }
    else say('no new problems' + tail);
  }
  if (DRY) say('(--dry: nothing saved)');
  else await save(id, L, { mtime });
}
try { await main(); flush(); }
catch (e) {
  if (!(e instanceof Bad)) throw e;
  flush(); console.error(e.message); if (pending) console.error('(nothing saved)'); process.exit(1);
}
