// Model import: bakes any downloaded model into a game prop, then rebuilds the prop list the game imports.
//   node tools/import_model.mjs <model file or .zip> <name> [length=4.2 | height=2 | scale=1] [turn=90] [ratio=0.5 | tris=6000] [tex=1024] [collide=circles|walls|none] [cat=vehicles] [keep=part,part*] [paint=0] [drop=part,part*] [inner=path/in/zip]
//   node tools/import_model.mjs --list      rebuild src/models/props/index.js only (after deleting a prop's files)
//   node tools/import_model.mjs --remove <name>   delete an imported model (refused while a layout or the desk places it)
//   node tools/import_model.mjs --dedupe    keep byte-identical pictures once (src/models/props/tex/), then --list
// Runs Blender (tools/import_model.py; $BLENDER or the default install) and writes src/models/props/<name>.json, <name>_m*.png,
// <name>.meta.json and <name>_thumb.png. In the game: placeModel(name, ...) in world/models.js, or an "Imported model" point in a layout.
// Guide: docs/models.md.
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { usedByLayouts } from './kinds_data.mjs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import vm from 'vm';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PROPS_DIR = path.join(repo, 'src', 'models', 'props');
const BLENDER = process.env.BLENDER || 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
export const NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

// SPOTLIGHT / FLAK_GUN of core/config/world.js (data only, as below)
function worldCfg(name) {
  const f = path.join(repo, 'src', 'core', 'config', 'world.js');
  return vm.runInNewContext(fs.readFileSync(f, 'utf8').replace(/^export\s+/gm, '') + '\n;' + name, {}, { filename: f });
}
const spotlight = () => worldCfg('SPOTLIGHT');
// MG.guns of core/config/weapons.js (data only: evaluated as it stands on disk, as tools/kinds_data.mjs does kinds.js)
function mgGuns() {
  const f = path.join(repo, 'src', 'core', 'config', 'weapons.js');
  return vm.runInNewContext(fs.readFileSync(f, 'utf8').replace(/^export\s+/gm, '') + '\n;MG.guns', {}, { filename: f });
}

// models some level's layout uses ("model": "<name>" points, "sky": "<name>" the level's sky dome, "wreck": "<name>" what a thing
// blown up turns into, "bomb": "<name>" the time bomb put on it (docs/logic.md), in src/levels/*/layout.json), and the main menu desk's
function usedModels() {
  const dir = path.join(repo, 'src', 'levels'), used = new Set();
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, d.name, 'layout.json');
    if (d.isDirectory() && fs.existsSync(f)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/"(?:model|sky|wreck|bomb)"\s*:\s*"([a-z][a-z0-9_]*)"/g)) used.add(m[1]);
  }
  // the default time bomb (core/config/logic.js ITEMS.bombModel: put on a thing with use explosive and no bomb of its own), when a layout has one
  const cfg = fs.readFileSync(path.join(repo, 'src', 'core', 'config', 'logic.js'), 'utf8').match(/bombModel:\s*'([a-z][a-z0-9_]*)'/);
  if (cfg && [...fs.readdirSync(dir)].some(d => { const f = path.join(dir, d, 'layout.json'); return fs.existsSync(f) && /"use"\s*:\s*"explosive"/.test(fs.readFileSync(f, 'utf8')); })) used.add(cfg[1]);
  // the trees of the forest styles and the bushes of the planted areas the layouts use (tools/kinds_data.mjs)
  for (const m of usedByLayouts().models) used.add(m);
  // and the models the main menu's desk places (src/ui/desk.js: deskModel('<name>', ...))
  const desk = path.join(repo, 'src', 'ui', 'desk.js');
  if (fs.existsSync(desk)) for (const m of fs.readFileSync(desk, 'utf8').matchAll(/deskModel\('([a-z][a-z0-9_]*)'/g)) used.add(m[1]);
  // not the machine guns (MG.guns in core/config/weapons.js): a layout places them by these names, but the game builds them from the
  // gun's own bake (world/mg.js), so the imported prop's meshes and pictures are only for the editor's picker
  for (const m of Object.keys(mgGuns())) used.delete(m);
  // the searchlight (SPOTLIGHT in core/config/world.js): placed by its own name, built from its stand and head pieces (world/spotlight.js)
  const sp = spotlight();
  if (used.has(sp.model)) { used.delete(sp.model); used.add(sp.stand); used.add(sp.head); }
  // a firing flak gun (FLAK_GUN.guns, a point with `fire`): built from its mount and barrel pieces (world/flakgun.js); the whole model
  // only where one is placed without Firing
  const FG = worldCfg('FLAK_GUN').guns, still = new Set();
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, d.name, 'layout.json'); if (!d.isDirectory() || !fs.existsSync(f)) continue;
    let doc; try { doc = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    for (const q of doc.shapes || []) if (q.type === 'point' && q.kind === 'model' && FG[q.model]) { if (q.fire) { used.add(FG[q.model].mount); used.add(FG[q.model].barrel); } else still.add(q.model); }
  }
  for (const m of Object.keys(FG)) if (!still.has(m)) used.delete(m);
  // the aircraft the sky flies (SKY_CRAFT in core/config/world.js: the Spitfire; effects/aircraft.js), placed by no layout
  for (const [k, m] of Object.entries(worldCfg('SKY_CRAFT'))) if (k !== 'tint' && typeof m === 'string') used.add(m);
  return used;
}

// src/models/props/index.js: every baked prop's size, category and collision; the meshes and pictures only of the models a layout
// places, so the game bundle carries only what the levels use (the rest cost nothing until placed: the editor's save rebuilds).
// Runs on every import and before every build (tools/levels.mjs); rewrites the file only when it changes.
export function writeList() {
  fs.mkdirSync(PROPS_DIR, { recursive: true });
  const metas = fs.readdirSync(PROPS_DIR).filter(f => f.endsWith('.meta.json')).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(PROPS_DIR, f), 'utf8')))
    .filter(m => NAME_RE.test(m.name) && fs.existsSync(path.join(PROPS_DIR, m.name + '.json')));
  const used = usedModels(), L = [
    '// GENERATED by tools/import_model.mjs from src/models/props/*.meta.json and the layouts. Do not edit by hand: re-import or run --list.',
    '// PROPS[name] = { size [x, y, z] m, cat (editor category), collide, model (baked meshes; null when no layout places it), tex: { matKey: picture }, alpha: { matKey: true },',
    '//   over: { matKey: texture ID or material } (the editor\'s default pictures for it), scale (the editor\'s default size for it), mud / dark (its default Mud and Darkness) }; placed by world/models.js.'];
  for (const m of metas) {
    if (!used.has(m.name)) continue;
    L.push(`import ${m.name}Model from './${m.name}.json';`);
    for (const k of Object.keys(m.mats)) L.push(`import ${m.name}_${k} from './${m.mats[k].file}';`);
  }
  L.push('', 'export const PROPS = {');
  for (const m of metas) {
    const u = used.has(m.name), tex = u ? Object.keys(m.mats).map(k => `${k}: ${m.name}_${k}`).join(', ') : '';
    const alpha = Object.entries(m.mats).filter(([, v]) => v.alpha).map(([k]) => `${k}: true`).join(', ');
    const over = m.over && Object.keys(m.over).length ? `, over: ${JSON.stringify(m.over)}` : '', sc = (m.scale && m.scale !== 1 ? `, scale: ${m.scale}` : '') + (m.mud ? ', mud: true' : '') + (m.dark ? `, dark: ${m.dark}` : '');
    L.push(`  ${m.name}: { size: [${m.size.join(', ')}], cat: '${m.cat || 'misc'}', collide: '${m.collide || 'circles'}', model: ${u ? m.name + 'Model' : 'null'}, tex: { ${tex} }, alpha: { ${alpha} }${over}${sc} },`);
  }
  L.push('};', '');
  const js = L.join('\n');
  const out = path.join(PROPS_DIR, 'index.js');
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== js) fs.writeFileSync(out, js);
  return metas.map(m => m.name + (used.has(m.name) ? '*' : ''));
}

// byte-identical pictures (e.g. a model pack whose parts share one texture) are kept once, in src/models/props/tex/<hash>.png, and the
// models' meta files point there; shared pictures no model uses any more are removed. Runs after every import; `--dedupe` runs it alone.
export function dedupeTextures() {
  const TEX = path.join(PROPS_DIR, 'tex');
  const metaFiles = fs.readdirSync(PROPS_DIR).filter(f => f.endsWith('.meta.json'));
  const metas = metaFiles.map(f => [f, JSON.parse(fs.readFileSync(path.join(PROPS_DIR, f), 'utf8'))]);
  const groups = new Map();   // hash -> [[meta, matKey], ...]
  for (const [, m] of metas) for (const [k, v] of Object.entries(m.mats || {})) {
    const f = path.join(PROPS_DIR, v.file); if (!fs.existsSync(f)) continue;
    const h = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push([m, k]);
  }
  let moved = 0, saved = 0;
  for (const [h, list] of groups) {
    if (list.length < 2 && !list[0][0].mats[list[0][1]].file.startsWith('tex/')) continue;
    const shared = 'tex/' + h + '.png', dst = path.join(PROPS_DIR, shared);
    fs.mkdirSync(TEX, { recursive: true });
    for (const [m, k] of list) {
      const cur = m.mats[k].file; if (cur === shared) continue;
      const f = path.join(PROPS_DIR, cur);
      if (!fs.existsSync(dst)) fs.renameSync(f, dst); else { saved += fs.statSync(f).size; fs.unlinkSync(f); }
      m.mats[k].file = shared; moved++;
    }
  }
  for (const [f, m] of metas) {
    const text = JSON.stringify(m, null, 1) + '\n';
    if (fs.readFileSync(path.join(PROPS_DIR, f), 'utf8') !== text && Object.values(m.mats || {}).some(v => v.file.startsWith('tex/'))) fs.writeFileSync(path.join(PROPS_DIR, f), text);
  }
  const usedTex = new Set(metas.flatMap(([, m]) => Object.values(m.mats || {}).map(v => v.file)));
  if (fs.existsSync(TEX)) for (const n of fs.readdirSync(TEX)) if (!usedTex.has('tex/' + n)) fs.unlinkSync(path.join(TEX, n));
  return { moved, saved };
}

// where a model is placed: level ids whose layout uses it (model point, sky or wreck), and 'main menu desk'
export function placesOf(name) {
  const dir = path.join(repo, 'src', 'levels'), out = [], re = new RegExp(`"(?:model|sky|wreck|bomb)"\\s*:\\s*"${name}"`);
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, d.name, 'layout.json');
    if (d.isDirectory() && fs.existsSync(f) && re.test(fs.readFileSync(f, 'utf8'))) out.push(d.name);
  }
  const desk = path.join(repo, 'src', 'ui', 'desk.js');
  if (fs.existsSync(desk) && fs.readFileSync(desk, 'utf8').includes(`deskModel('${name}'`)) out.push('main menu desk');
  return out;
}

// delete an imported model: its mesh, meta, thumbnail and pictures; shared pictures (tex/) no other model uses go too; the list is
// rewritten. Refused while it is placed somewhere. Returns { ok, log }
export function removeModel(name) {
  if (!NAME_RE.test(name) || !fs.existsSync(path.join(PROPS_DIR, name + '.meta.json'))) return { ok: false, log: 'no imported model called ' + name };
  const used = placesOf(name);
  if (used.length) return { ok: false, log: `${name} is still placed in: ${used.join(', ')}. Delete those first.` };
  const gone = fs.readdirSync(PROPS_DIR).filter(f => f === name + '.json' || f === name + '.meta.json' || f === name + '_thumb.png' || new RegExp(`^${name}_m\\d+\\.png$`).test(f));
  for (const f of gone) fs.unlinkSync(path.join(PROPS_DIR, f));
  dedupeTextures(); writeList();   // (also drops shared pictures nobody uses now)
  return { ok: true, log: 'removed ' + gone.join(', ') };
}

// model files in the assets folder (relative paths) an import can start from, with the imported models made from each
const MODEL_EXT = /\.(zip|fbx|obj|glb|gltf|dae|blend|3ds)$/i;
export function assetModels(assets) {
  const out = [], walk = (d, depth) => {
    if (depth > 6 || !fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'archive') continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (!/_x$/.test(e.name)) walk(f, depth + 1); }   // (*_x: unpacked copies of zips)
      else if (MODEL_EXT.test(e.name)) out.push(path.relative(assets, f).split(path.sep).join('/'));
    }
  };
  walk(path.join(assets, 'models'), 0);
  const metas = fs.existsSync(PROPS_DIR) ? fs.readdirSync(PROPS_DIR).filter(f => f.endsWith('.meta.json')).map(f => JSON.parse(fs.readFileSync(path.join(PROPS_DIR, f), 'utf8'))) : [];
  return out.sort().map(f => ({ f, made: metas.filter(m => String(m.source || '').split(' : ')[0] === path.basename(f)).map(m => m.name) }));
}

// bake one model; returns { ok, log, meta }
export function importModel(src, name, opts = []) {
  if (!NAME_RE.test(name)) return { ok: false, log: 'name: lower case letters, digits and _, starting with a letter' };
  if (!fs.existsSync(src)) return { ok: false, log: 'not found: ' + src };
  if (!fs.existsSync(BLENDER)) return { ok: false, log: 'Blender not found at ' + BLENDER + ' (set BLENDER)' };
  fs.mkdirSync(PROPS_DIR, { recursive: true });
  // a re-import replaces the model: clear its old pictures (it may have fewer materials now); what the editor set on it (its default
  // pictures `over`, a category moved there: catBy 'editor', its default size `scale`, Mud `mud` and Darkness `dark`) carries over to the new meta
  const metaFile = path.join(PROPS_DIR, name + '.meta.json');
  let old = null; try { old = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { /* a new model */ }
  for (const f of fs.readdirSync(PROPS_DIR)) if (new RegExp(`^${name}_m\\d+\\.png$`).test(f)) fs.unlinkSync(path.join(PROPS_DIR, f));
  let log = '';
  try {
    log = execFileSync(BLENDER, ['-b', '--factory-startup', '-P', path.join(repo, 'tools', 'import_model.py'), '--', path.resolve(src), name, PROPS_DIR, ...opts],
      { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true });
  } catch (e) { return { ok: false, log: String(e.stdout || '') + String(e.stderr || e.message) }; }
  const keep = log.split(/\r?\n/).filter(l => /^(IMPORTED|MODELS IN ZIP|PARTS|SIMPLIFY|THUMB|TEX|PROP|WALLS|BLAST|RELINK|AUTOTEX|OPACITY|PIC|UNPACK|IMPORT ERROR|BURNT)/.test(l)).join('\n');
  if (!fs.existsSync(metaFile) || /IMPORT ERROR/.test(log)) return { ok: false, log: keep || log.slice(-3000) };
  if (old && (old.over || old.catBy === 'editor' || old.scale || old.mud || old.dark)) {
    const m = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    if (old.over) m.over = old.over;
    if (old.scale) m.scale = old.scale;
    if (old.mud) m.mud = true;
    if (old.dark) m.dark = old.dark;
    if (old.catBy === 'editor') { m.cat = old.cat; m.catBy = 'editor'; }
    fs.writeFileSync(metaFile, JSON.stringify(m, null, 1) + '\n');
  }
  if (!process.env.IMPORT_BATCH) { dedupeTextures(); writeList(); }   // (a batch runs them once at its end: imports running side by side must not)
  return { ok: true, log: keep, meta: JSON.parse(fs.readFileSync(metaFile, 'utf8')) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [src, name, ...opts] = process.argv.slice(2);
  if (src === '--dedupe') { const r = dedupeTextures(); console.log(`pictures: ${r.moved} moved to src/models/props/tex/, ${(r.saved / 1e6).toFixed(1)} MB of copies removed`); writeList(); process.exit(0); }
  if (src === '--remove') { const r = removeModel(name || ''); console.log(r.log); process.exit(r.ok ? 0 : 1); }
  if (src === '--list') { console.log('props (* = placed in a layout, in the bundle):', writeList().join(', ') || '(none)'); process.exit(0); }
  if (!src || !name) { console.error('usage: node tools/import_model.mjs <model file or .zip> <name> [length=… height=… scale=… turn=… ratio=… tris=… tex=… collide=… inner=…]'); process.exit(1); }
  const r = importModel(src, name, opts);
  console.log(r.log);
  if (!r.ok) { console.error('import failed'); process.exit(1); }
  console.log(`imported ${name}: ${r.meta.size.join(' x ')} m, ${r.meta.tris} triangles; rebuild the game (npm run build) to use it`);
}

// split mode, phase 1: the pieces of a pack or scene (grouped by its object tree; parts named after a piece and touching it join it;
// repeated copies count once). Returns { ok, log, groups: [{ name, parts, tris, lo, hi, copies }], lo, hi } in the file's own units (Blender z up).
export function listPieces(src, opts = []) {
  if (!fs.existsSync(src)) return { ok: false, log: 'not found: ' + src };
  const out = path.join(os.tmpdir(), `pieces_${process.pid}_${Date.now()}.json`);
  let log = '';
  try {
    log = execFileSync(BLENDER, ['-b', '--factory-startup', '-P', path.join(repo, 'tools', 'import_model.py'), '--', path.resolve(src), 'pieces', os.tmpdir(), ...opts, 'list=' + out],
      { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true });
  } catch (e) { return { ok: false, log: String(e.stdout || '') + String(e.stderr || e.message) }; }
  if (!fs.existsSync(out)) return { ok: false, log: log.slice(-3000) };
  const r = JSON.parse(fs.readFileSync(out, 'utf8')); fs.unlinkSync(out);
  return { ok: true, log: log.split(/\r?\n/).filter(l => /^(MODELS IN ZIP|GROUPS|IMPORT ERROR)/.test(l)).join('\n'), ...r };
}

// split mode, phase 2: one import job per piece, all at the pack's one scale (length=/height= size the whole pack; default scale=1),
// named <prefix>_<piece>, each remembering where it stood in the pack (at=x,y,z game metres) so a scene can be put back together.
// Pieces under mintris= triangles (default 12) are left out. Returns [{ name, opts, keep, piece }].
export function pieceJobs(list, prefix, opts = []) {
  const o = Object.fromEntries(opts.filter(s => s.includes('=')).map(s => s.split(/=(.*)/s).slice(0, 2)));
  const [lo, hi] = [list.lo, list.hi], dx = hi[0] - lo[0], dy = hi[1] - lo[1], dz = hi[2] - lo[2];
  const s = o.length ? +o.length / Math.max(1e-6, dx, dy) : o.height ? +o.height / Math.max(1e-6, dz) : +(o.scale || 1);
  const rest = opts.filter(x => !/^(length|height|scale|mintris|split)=/.test(x) && x !== 'split'), min = +(o.mintris || 12), used = new Set(), jobs = [];
  for (const g of list.groups) {
    if (g.tris < min) continue;
    let n = (prefix + '_' + g.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')).slice(0, 32).replace(/_+$/, '');
    for (let k = 2; used.has(n); k++) n = n.slice(0, 29) + '_' + k;
    used.add(n);
    const c = [(g.lo[0] + g.hi[0]) / 2, g.lo[2], -(g.lo[1] + g.hi[1]) / 2].map(v => (v * s).toFixed(3));   // Blender (x, y, z up) -> game (x, z, -y)
    const keep = path.join(os.tmpdir(), `keep_${n}.json`); fs.writeFileSync(keep, JSON.stringify(g.parts));
    // no collide= given: building-sized pieces (over 2.5 m high and 3 m across both ways) get wall lines, the rest pillars
    const [w, d, h] = [0, 1, 2].map(i => (g.hi[i] - g.lo[i]) * s), col = o.collide ? [] : ['collide=' + (h > 2.5 && Math.min(w, d) > 3 ? 'walls' : 'circles')];
    jobs.push({ name: n, keep, piece: g, opts: [...rest, ...col, 'scale=' + s.toFixed(6), 'keepfile=' + keep, 'at=' + c.join(',')] });
  }
  return jobs;
}
