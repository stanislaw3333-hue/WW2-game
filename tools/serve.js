// Tiny static server for testing the built game in a browser (file:// pages cannot run the game's scripts), plus the level editor.
// Usage: node tools/serve.js [folder=app] [port=8080]   then open http://localhost:8080/index.html?test
//   /editor/            the level editor (tools/editor/, docs/level-editor.md)
//   /src/world/layout/  the shape maths and kinds the editor shares with the game (read only); /src/levels/<id>/sketch.js and data.js,
//                       /src/enemies/uniforms.js, /src/logic/parse.js, check.js, describe.js and /src/core/config/logic.js, world.js likewise
//   GET  /api/levels         [{ id, layout, sketch, hand }] every level folder; layout / sketch: it has a layout.json / an old sketch.js;
//                            hand: it is built in code (the editor shows the built level under the layout)
//   GET  /api/layout/<id>    src/levels/<id>/layout.json
//   PUT  /api/layout/<id>    saves it (from this machine only), then rebuilds app/game.js (npm run build). The version it replaces is
//                            kept for `node tools/layout.mjs <id> undo` (node_modules/.cache/courtyard/layout-history/<id>/, the newest
//                            30), unless ?kept=1 (the layout tool keeps its own)
//   GET  /api/build          { n, busy, ok, ms, error }: n counts finished builds (the game's ?live flag reloads when it changes)
//   GET  /api/check/<id>     text: the saved layout's problems (node tools/layout.mjs <id> check); POST with a layout: that one's (the
//                            editor's Check button, unsaved changes included: LAYOUT_FROM)
//   /texlib/                 the texture library page (tools/texlib/, docs/texture-library.md); /moh/<path> serves the MOH pictures
//   GET  /api/texlib/catalog [{ f, c, w, h }] every picture in the MOH folder (path, category, real size), from its index CSVs
//   GET  /api/kinds          tools/editor/kinds.json: the level editor's saved area and line kinds { area: { <category>: [{ name, f }] }, line };
//   PUT  /api/kinds          saves it (from this machine only)
//   GET  /api/texlib         src/render/texlib.json (slots, tags, stars)
//   PUT  /api/texlib         saves it (from this machine only), runs tools/texlib.mjs (copies slot pictures, writes render/texlib.js), rebuilds
//   GET  /api/props          [meta] every imported model (src/models/props/*.meta.json); /props/<name>_thumb.png its picture, /props/<name>.json
//                            its mesh, /props/<file>.png and /props/tex/<file>.png its pictures; /vendor/three/<file> three.js (node_modules)
//   PUT  /api/thumbs/model/<name>  a PNG data URL: the model's thumbnail, redrawn by the level editor when the import's is blank
//   PUT  /api/thumbs/<kind> a PNG data URL: saved as tools/editor/thumbs/<kind>.png (this machine only; the game's __g.thumbs() makes them)
//   PUT  /api/props/<name>/meta  { cat, over, scale, mud, dark }: the model's editor category (kept on re-import), default pictures ({ m0: texture ID }),
//                                default size (scale; 1 clears it), Mud (true / false) and Darkness (0..0.9; 0 clears it), then rebuilds
//   DELETE /api/props/<name> deletes an imported model (this machine only; refused while a layout or the desk places it), then rebuilds
//   GET  /api/assets/models  [{ f, made }] model files under courtyard-assets/models (path) and the imported models made from each
//   POST /api/props/import   { src, name, opts: ['length=4', ...] } bakes a model from courtyard-assets (this machine only), then rebuilds
const http = require('http'), fs = require('fs'), path = require('path'), { exec } = require('child_process');
const root = path.resolve(process.argv[2] || 'app'), port = +process.argv[3] || 8080;
const repo = path.resolve(__dirname, '..'), levels = path.join(repo, 'src', 'levels'), editor = path.join(__dirname, 'editor');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.bin': 'application/octet-stream' };
const ID = /^[a-z][a-z0-9_-]{0,31}$/;
const texlibPage = path.join(__dirname, 'texlib'), libJson = path.join(repo, 'src', 'render', 'texlib.json');
const kindsJson = path.join(editor, 'kinds.json');   // the level editor's saved area and line kinds (/api/kinds)
const texlib = import('./texlib.mjs');   // generate(), pngSize(), MOH_DIR
const models = import('./import_model.mjs');   // importModel(), PROPS_DIR, NAME_RE
const ASSETS = path.resolve(process.env.ASSETS_DIR || path.join(repo, '..', 'courtyard-assets'));   // imports only from here
let catalog = null;
const getCatalog = () => catalog ||= buildCatalog().catch(e => { catalog = null; throw e; });   // one build, shared by every caller
async function buildCatalog() {
  const { MOH_DIR, pngSize } = await texlib, out = [];
  for (const csv of fs.existsSync(MOH_DIR) ? fs.readdirSync(MOH_DIR).filter(n => /^index.*\.csv$/i.test(n)) : []) {
    for (const line of fs.readFileSync(path.join(MOH_DIR, csv), 'utf8').split(/\r?\n/).slice(1)) {
      const [file, cat] = line.split(','); if (!file || !cat) continue;
      const rel = cat + '/' + file, abs = path.join(MOH_DIR, rel);
      if (!fs.existsSync(abs)) continue;
      const [w, h] = pngSize(abs); out.push({ f: rel, c: cat, w, h });
    }
  }
  console.log(`texture catalogue: ${out.length} pictures from ${MOH_DIR}`);
  return out;
}
setTimeout(() => getCatalog().catch(() => {}), 500);   // built once at start (reading every picture's size takes a few seconds), so pickers open at once
// layout.json as written: settings indented, then one shape per line (short, readable git diffs)
const format = ({ shapes, ...rest }) => JSON.stringify(rest, null, 2).slice(0, -2) + ',\n  "shapes": [\n' + shapes.map(s => '    ' + JSON.stringify(s)).join(',\n') + '\n  ]\n}\n';
// the layout a save replaces, kept for the layout tool's undo (same folder and count as tools/layout.mjs)
const HIST = path.join(repo, 'node_modules', '.cache', 'courtyard', 'layout-history'), KEEP_HIST = 30;
function keepOld(id, f) {
  if (!fs.existsSync(f)) return;
  const dir = path.join(HIST, id); fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(f, path.join(dir, Date.now() + '.json'));
  for (const n of fs.readdirSync(dir).filter(n => /^\d+\.json$/.test(n)).sort().slice(0, -KEEP_HIST)) fs.rmSync(path.join(dir, n), { force: true });
}

const build = { n: 0, busy: false, again: false, ok: true, ms: 0, error: '' };
function rebuild() {
  if (build.busy) { build.again = true; return; }
  build.busy = true; const t0 = Date.now();
  exec('npm run build', { cwd: repo, windowsHide: true }, (err, out, errOut) => {
    Object.assign(build, { busy: false, ok: !err, ms: Date.now() - t0, error: err ? String(errOut || err.message).slice(-2000) : '' });
    build.n++;
    console.log(err ? 'build failed' : `rebuilt in ${build.ms} ms`);
    if (build.again) { build.again = false; rebuild(); }
  });
}

const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
const file = (res, f) => fs.readFile(f, (err, data) => err ? send(res, 404, 'not found', 'text/plain') : send(res, 200, data, types[path.extname(f)] || 'application/octet-stream'));
const inside = (dir, f) => f === dir || f.startsWith(dir + path.sep);
const local = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/api/build') return send(res, 200, JSON.stringify(build));
  if (u === '/api/levels') {
    const list = fs.readdirSync(levels, { withFileTypes: true }).filter(d => d.isDirectory() && ID.test(d.name))
      .map(d => {
        const b = path.join(levels, d.name, 'build.js');   // hand: built in code (its build.js doesn't just build the layout)
        return { id: d.name, layout: fs.existsSync(path.join(levels, d.name, 'layout.json')), sketch: fs.existsSync(path.join(levels, d.name, 'sketch.js')),
          hand: fs.existsSync(b) && !fs.readFileSync(b, 'utf8').includes('buildLayout') };
      });
    return send(res, 200, JSON.stringify(list));
  }
  const ck = u.match(/^\/api\/check\/([^/]+)$/);
  if (ck) {
    if (!ID.test(ck[1])) return send(res, 400, 'bad id', 'text/plain');
    const run = from => exec(`node tools/layout.mjs ${ck[1]} check`, { cwd: repo, windowsHide: true, env: { ...process.env, LAYOUT_SERVER: 'off', ...(from ? { LAYOUT_FROM: from } : {}) } },
      (err, out, errOut) => { if (from) fs.rmSync(from, { force: true }); send(res, 200, String(out || '') + String(errOut || ''), 'text/plain'); });
    if (req.method !== 'POST') return run(null);
    // POST: the editor's layout as it is now (not saved): checked from a scratch copy
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20e6) req.destroy(); });
    req.on('end', () => {
      let doc; try { doc = JSON.parse(body); } catch { return send(res, 400, 'not JSON', 'text/plain'); }
      if (!doc || !Array.isArray(doc.shapes)) return send(res, 400, 'no shapes', 'text/plain');
      const f = path.join(HIST, '..', `check-${ck[1]}-${Date.now()}.json`);
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(doc)); run(f);
    });
    return;
  }
  const m = u.match(/^\/api\/layout\/([^/]+)$/);
  if (m) {
    if (!ID.test(m[1])) return send(res, 400, '{"error":"bad id"}');
    const f = path.join(levels, m[1], 'layout.json');
    if (req.method === 'GET') return file(res, f);
    if (req.method !== 'PUT') return send(res, 405, '{"error":"GET or PUT"}');
    if (!local(req)) return send(res, 403, '{"error":"saving is only allowed from this machine"}');
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20e6) req.destroy(); });
    req.on('end', () => {
      let doc;
      try { doc = JSON.parse(body); } catch { return send(res, 400, '{"error":"not JSON"}'); }
      if (!doc || !Array.isArray(doc.shapes)) return send(res, 400, '{"error":"no shapes"}');
      if (!/[?&]kept=1(&|$)/.test(req.url)) keepOld(m[1], f);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, format(doc));
      console.log('saved', path.relative(repo, f));
      rebuild();
      send(res, 200, JSON.stringify({ saved: path.relative(repo, f), build: build.n }));
    });
    return;
  }
  if (u === '/api/texlib/catalog') { getCatalog().then(c => send(res, 200, JSON.stringify(c)), e => send(res, 500, JSON.stringify({ error: e.message }))); return; }
  if (u === '/api/kinds') {   // the level editor's saved area and line kinds, by category (the editor only: no rebuild)
    if (req.method === 'GET') return fs.existsSync(kindsJson) ? file(res, kindsJson) : send(res, 200, '{"area":{},"line":{}}');
    if (req.method !== 'PUT') return send(res, 405, '{"error":"GET or PUT"}');
    if (!local(req)) return send(res, 403, '{"error":"saving is only allowed from this machine"}');
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2e6) req.destroy(); });
    req.on('end', () => {
      let doc;
      try { doc = JSON.parse(body); } catch { return send(res, 400, '{"error":"not JSON"}'); }
      if (!doc || typeof doc.area !== 'object' || typeof doc.line !== 'object') return send(res, 400, '{"error":"needs area and line"}');
      fs.writeFileSync(kindsJson, JSON.stringify({ area: doc.area, line: doc.line }, null, 1) + '\n');
      send(res, 200, '{"ok":true}');
    });
    return;
  }
  if (u === '/api/texlib') {
    if (req.method === 'GET') return fs.existsSync(libJson) ? file(res, libJson) : send(res, 200, '{"slots":{},"tags":{},"stars":[]}');
    if (req.method !== 'PUT') return send(res, 405, '{"error":"GET or PUT"}');
    if (!local(req)) return send(res, 403, '{"error":"saving is only allowed from this machine"}');
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20e6) req.destroy(); });
    req.on('end', async () => {
      let doc;
      try { doc = JSON.parse(body); } catch { return send(res, 400, '{"error":"not JSON"}'); }
      if (!doc || typeof doc.slots !== 'object') return send(res, 400, '{"error":"no slots"}');
      const clean = { slots: doc.slots, tags: doc.tags || {}, stars: doc.stars || [] };
      fs.writeFileSync(libJson, JSON.stringify(clean, null, 1) + '\n');
      const r = (await texlib).generate();
      console.log(`texture library saved: ${r.slots} slot(s)`, r.warn.join('; '));
      rebuild();
      send(res, 200, JSON.stringify({ slots: r.slots, warn: r.warn, build: build.n }));
    });
    return;
  }
  if (u === '/api/props') {
    models.then(({ PROPS_DIR }) => {
      const list = fs.existsSync(PROPS_DIR) ? fs.readdirSync(PROPS_DIR).filter(n => n.endsWith('.meta.json')).map(n => JSON.parse(fs.readFileSync(path.join(PROPS_DIR, n), 'utf8'))) : [];
      send(res, 200, JSON.stringify(list));
    });
    return;
  }
  if (u === '/api/assets/models') {   // model files in courtyard-assets/models an import can start from (editor's Import model)
    models.then(({ assetModels }) => send(res, 200, JSON.stringify(assetModels(ASSETS))));
    return;
  }
  const del = u.match(/^\/api\/props\/([a-z][a-z0-9_]*)$/);
  if (del && req.method === 'DELETE') {   // delete an imported model (refused while a layout or the desk places it), then rebuild
    if (!local(req)) return send(res, 403, JSON.stringify({ ok: false, log: 'only from this machine' }));
    models.then(({ removeModel }) => {
      const r = removeModel(del[1]);
      console.log(r.ok ? 'removed model ' + del[1] : 'model not removed: ' + r.log);
      if (r.ok) rebuild();
      send(res, r.ok ? 200 : 400, JSON.stringify(r));
    });
    return;
  }
  const pm = u.match(/^\/api\/props\/([a-z][a-z0-9_]*)\/meta$/);
  if (pm && req.method === 'PUT') {   // { cat, over }: move a model to another editor category / set its default pictures, then rebuild
    if (!local(req)) return send(res, 403, JSON.stringify({ ok: false, log: 'only from this machine' }));
    let body = ''; req.on('data', d => { body += d; if (body.length > 1e5) req.destroy(); });
    req.on('end', () => models.then(({ PROPS_DIR, writeList }) => {
      const f = path.join(PROPS_DIR, pm[1] + '.meta.json');
      let q, meta;
      try { q = JSON.parse(body); meta = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return send(res, 400, JSON.stringify({ ok: false, log: 'no such model, or not JSON' })); }
      if (typeof q.cat === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(q.cat)) { meta.cat = q.cat; meta.catBy = 'editor'; }
      if (q.over && typeof q.over === 'object') {
        const o = Object.fromEntries(Object.entries(q.over).filter(([k, v]) => meta.mats?.[k] && typeof v === 'string' && v));
        if (Object.keys(o).length) meta.over = o; else delete meta.over;
      }
      if (typeof q.scale === 'number' && q.scale >= 0.05 && q.scale <= 20) { if (Math.abs(q.scale - 1) < 1e-6) delete meta.scale; else meta.scale = Math.round(q.scale * 1000) / 1000; }
      if (typeof q.mud === 'boolean') { if (q.mud) meta.mud = true; else delete meta.mud; }
      if (typeof q.dark === 'number' && q.dark >= 0 && q.dark <= 0.95) { if (q.dark > 0) meta.dark = Math.round(q.dark * 100) / 100; else delete meta.dark; }
      fs.writeFileSync(f, JSON.stringify(meta, null, 1) + '\n');
      writeList(); rebuild();
      console.log('model', pm[1], 'now', meta.cat, meta.over ? JSON.stringify(meta.over) : '');
      send(res, 200, JSON.stringify({ ok: true, meta, build: build.n }));
    }));
    return;
  }
  if (u.startsWith('/props/')) {   // read only: model thumbnails, and each model's mesh and pictures (the editor redraws blank thumbnails)
    models.then(({ PROPS_DIR }) => {
      const shared = u.startsWith('/props/tex/'), f = path.join(PROPS_DIR, shared ? 'tex' : '', path.basename(u));
      return /\.(png|json)$/.test(f) && !/\.meta\.json$/.test(f) ? file(res, f) : send(res, 403, 'no', 'text/plain');
    });
    return;
  }
  if (u.startsWith('/vendor/three/')) return file(res, path.join(repo, 'node_modules', 'three', 'build', path.basename(u)));   // three.js for the editor's thumbnail drawing
  const tm = u.match(/^\/api\/thumbs\/model\/([a-z0-9_]+)$/);
  if (tm && req.method === 'PUT') {   // an imported model's thumbnail, drawn by the level editor (src/models/props/<name>_thumb.png)
    if (!local(req)) return send(res, 403, JSON.stringify({ error: 'only from this machine' }));
    let body = ''; req.on('data', d => { body += d; });
    req.on('end', () => models.then(({ PROPS_DIR }) => {
      const m = /^data:image\/png;base64,(.+)$/.exec(body);
      if (!m || !fs.existsSync(path.join(PROPS_DIR, tm[1] + '.meta.json'))) return send(res, 400, JSON.stringify({ error: 'expected a PNG data URL for an imported model' }));
      fs.writeFile(path.join(PROPS_DIR, tm[1] + '_thumb.png'), Buffer.from(m[1], 'base64'), err => send(res, err ? 500 : 200, JSON.stringify({ ok: !err })));
    }));
    return;
  }
  const th = u.match(/^\/api\/thumbs\/([a-zA-Z0-9_]+)$/);
  if (th && req.method === 'PUT') {   // a built-in prop's picture for the editor (debug/thumbs.js)
    if (!local(req)) return send(res, 403, JSON.stringify({ error: 'only from this machine' }));
    let body = ''; req.on('data', d => { body += d; });
    req.on('end', () => {
      const m = /^data:image\/png;base64,(.+)$/.exec(body);
      if (!m) return send(res, 400, JSON.stringify({ error: 'expected a PNG data URL' }));
      fs.mkdirSync(path.join(editor, 'thumbs'), { recursive: true });
      fs.writeFile(path.join(editor, 'thumbs', th[1] + '.png'), Buffer.from(m[1], 'base64'), err => send(res, err ? 500 : 200, JSON.stringify({ ok: !err })));
    });
    return;
  }
  if (u === '/api/props/import') {
    if (req.method !== 'POST') return send(res, 405, '{"error":"POST"}');
    if (!local(req)) return send(res, 403, '{"error":"importing is only allowed from this machine"}');
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on('end', async () => {
      let q;
      try { q = JSON.parse(body); } catch { return send(res, 400, '{"error":"not JSON"}'); }
      const src = path.resolve(ASSETS, String(q.src || ''));
      if (!inside(ASSETS, src)) return send(res, 403, JSON.stringify({ ok: false, log: 'the model must be inside ' + ASSETS }));
      const opts = (Array.isArray(q.opts) ? q.opts : []).map(String).filter(o => /^(length|height|scale|turn|ratio|tris|tex|collide|inner|paint|drop|keep|cat)=[^\s]{1,200}$/.test(o));
      const { importModel } = await models, r = importModel(src, String(q.name || ''), opts);
      console.log(r.ok ? 'imported model ' + q.name : 'model import failed: ' + q.name);
      if (r.ok) rebuild();
      send(res, r.ok ? 200 : 400, JSON.stringify({ ...r, build: build.n }));
    });
    return;
  }
  if (u.startsWith('/moh/')) {   // read only: the MOH texture pictures (cached by the browser for an hour)
    texlib.then(({ MOH_DIR }) => {
      const f = path.join(MOH_DIR, u.slice(5));
      if (!inside(MOH_DIR, f) || path.extname(f).toLowerCase() !== '.png') return send(res, 403, 'no', 'text/plain');
      fs.readFile(f, (err, data) => { if (err) return send(res, 404, 'not found', 'text/plain'); res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' }); res.end(data); });
    });
    return;
  }
  if (u === '/texlib' || u.startsWith('/texlib/')) {
    const f = path.join(texlibPage, u === '/texlib' || u === '/texlib/' ? 'index.html' : u.slice(8));
    return inside(texlibPage, f) ? file(res, f) : send(res, 403, 'no', 'text/plain');
  }
  if (u === '/editor' || u.startsWith('/editor/')) {
    const f = path.join(editor, u === '/editor' || u === '/editor/' ? 'index.html' : u.slice(8));
    return inside(editor, f) ? file(res, f) : send(res, 403, 'no', 'text/plain');
  }
  if (u.startsWith('/src/')) {   // read only: the shared layout modules, level sketches, and the soldier types (each type's AI rating)
    const f = path.join(repo, u), shared = path.join(repo, 'src', 'world', 'layout');
    const ok = path.extname(f) === '.js' && (inside(shared, f) || (inside(levels, f) && ['sketch.js', 'data.js', 'events.js'].includes(path.basename(f))) || f === path.join(repo, 'src', 'enemies', 'uniforms.js')
      || ['parse.js', 'check.js', 'describe.js'].some(n => f === path.join(repo, 'src', 'logic', n))   // (data.js: a level's gates and objectives; the level logic's reader, checks and wording: import only each other)
      || ['logic.js', 'world.js'].some(n => f === path.join(repo, 'src', 'core', 'config', n)));   // (data only: the logic's sound names LOGIC_SOUNDS; the guns that can fire, FLAK_GUN)
    return ok ? file(res, f) : send(res, 403, 'no', 'text/plain');
  }
  const f = path.join(root, u === '/' ? 'index.html' : u);
  if (!inside(root, f)) return send(res, 403, 'no', 'text/plain');
  file(res, f);
}).listen(port, () => console.log(`serving ${root} on http://localhost:${port} (level editor: /editor/, texture library: /texlib/)`));
