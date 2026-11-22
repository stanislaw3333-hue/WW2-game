// Tiny static server for testing the built game in a browser (file:// pages cannot run the game's scripts), plus the level editor.
// Usage: node tools/serve.js [folder=app] [port=8080]   then open http://localhost:8080/index.html?test
//   /editor/            the level editor (tools/editor/, docs/level-editor.md)
//   /src/world/layout/  the shape maths and kinds the editor shares with the game (read only); /src/levels/<id>/sketch.js and /src/enemies/uniforms.js likewise
//   GET  /api/levels         [{ id, layout, sketch, hand }] every level folder; layout / sketch: it has a layout.json / an old sketch.js;
//                            hand: it is built in code (the editor shows the built level under the layout)
//   GET  /api/layout/<id>    src/levels/<id>/layout.json
//   PUT  /api/layout/<id>    saves it (from this machine only), then rebuilds app/game.js (npm run build)
//   GET  /api/build          { n, busy, ok, ms, error }: n counts finished builds (the game's ?live flag reloads when it changes)
//   /texlib/                 the texture library page (tools/texlib/, docs/texture-library.md); /moh/<path> serves the MOH pictures
//   GET  /api/texlib/catalog [{ f, c, w, h }] every picture in the MOH folder (path, category, real size), from its index CSVs
//   GET  /api/texlib         src/render/texlib.json (slots, tags, stars)
//   PUT  /api/texlib         saves it (from this machine only), runs tools/texlib.mjs (copies slot pictures, writes render/texlib.js), rebuilds
//   GET  /api/props          [meta] every imported model (src/models/props/*.meta.json); /props/<name>_thumb.png its picture
//   POST /api/props/import   { src, name, opts: ['length=4', ...] } bakes a model from courtyard-assets (this machine only), then rebuilds
const http = require('http'), fs = require('fs'), path = require('path'), { exec } = require('child_process');
const root = path.resolve(process.argv[2] || 'app'), port = +process.argv[3] || 8080;
const repo = path.resolve(__dirname, '..'), levels = path.join(repo, 'src', 'levels'), editor = path.join(__dirname, 'editor');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css' };
const ID = /^[a-z][a-z0-9_-]{0,31}$/;
const texlibPage = path.join(__dirname, 'texlib'), libJson = path.join(repo, 'src', 'render', 'texlib.json');
const texlib = import('./texlib.mjs');   // generate(), pngSize(), MOH_DIR
const models = import('./import_model.mjs');   // importModel(), PROPS_DIR, NAME_RE
const ASSETS = path.resolve(process.env.ASSETS_DIR || path.join(repo, '..', 'courtyard-assets'));   // imports only from here
let catalog = null;
async function getCatalog() {
  if (catalog) return catalog;
  const { MOH_DIR, pngSize } = await texlib, out = [];
  for (const csv of fs.existsSync(MOH_DIR) ? fs.readdirSync(MOH_DIR).filter(n => /^index.*\.csv$/i.test(n)) : []) {
    for (const line of fs.readFileSync(path.join(MOH_DIR, csv), 'utf8').split(/\r?\n/).slice(1)) {
      const [file, cat] = line.split(','); if (!file || !cat) continue;
      const rel = cat + '/' + file, abs = path.join(MOH_DIR, rel);
      if (!fs.existsSync(abs)) continue;
      const [w, h] = pngSize(abs); out.push({ f: rel, c: cat, w, h });
    }
  }
  catalog = out; console.log(`texture catalogue: ${out.length} pictures from ${MOH_DIR}`);
  return out;
}
// layout.json as written: settings indented, then one shape per line (short, readable git diffs)
const format = ({ shapes, ...rest }) => JSON.stringify(rest, null, 2).slice(0, -2) + ',\n  "shapes": [\n' + shapes.map(s => '    ' + JSON.stringify(s)).join(',\n') + '\n  ]\n}\n';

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
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, format(doc));
      console.log('saved', path.relative(repo, f));
      rebuild();
      send(res, 200, JSON.stringify({ saved: path.relative(repo, f), build: build.n }));
    });
    return;
  }
  if (u === '/api/texlib/catalog') { getCatalog().then(c => send(res, 200, JSON.stringify(c)), e => send(res, 500, JSON.stringify({ error: e.message }))); return; }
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
  if (u.startsWith('/props/')) {   // read only: model thumbnails
    models.then(({ PROPS_DIR }) => { const f = path.join(PROPS_DIR, path.basename(u)); return /_thumb\.png$/.test(f) ? file(res, f) : send(res, 403, 'no', 'text/plain'); });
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
    const ok = path.extname(f) === '.js' && (inside(shared, f) || (inside(levels, f) && path.basename(f) === 'sketch.js') || f === path.join(repo, 'src', 'enemies', 'uniforms.js'));
    return ok ? file(res, f) : send(res, 403, 'no', 'text/plain');
  }
  const f = path.join(root, u === '/' ? 'index.html' : u);
  if (!inside(root, f)) return send(res, 403, 'no', 'text/plain');
  file(res, f);
}).listen(port, () => console.log(`serving ${root} on http://localhost:${port} (level editor: /editor/, texture library: /texlib/)`));
