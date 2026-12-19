// Level editor: draws a level layout (src/levels/<id>/layout.json) as vector shapes: areas, lines and points. Served by tools/serve.js
// at /editor/; Save writes the file through the server, which rebuilds the game. The shape maths and the kinds come straight from the
// game's own src/world/layout/ files, so what is drawn here is what the game builds. Guide: docs/level-editor.md.
import { shapeLine, pointInPoly, nearestOnLine, lineLength } from '/src/world/layout/curve.js';
import { SOLDIER_TYPES as TYPE_DEFS } from '/src/enemies/uniforms.js';   // each type's AI rating (skill)
import { OFFICER_TYPES, AREAS, LINES, POINTS, SOLDIER_TYPES, WEAPONS, BUILDINGS, WALL_MATS, ROOF_MATS, FLOORS, ROOFS, STAIR, DOOR, WINDOW, HILL, TEXTURE_SLOTS, PICTURES, DOOR_PICTURES, MODEL_CAT_SCALE, MODEL_USE, laidSize, tippedSize, POSTER, SIGN, MAP, SOUND_FOCUS, FOREST_SIZES, FOREST_STYLES, WOODS_STYLE, SANDBAG_WALL } from '/src/world/layout/kinds.js';

import { logicPanel, pointLogic, shapeLinks, afterPanel, afterButton, startAfter, logicMarks, clearMarks, loadLevelData, renameRefs } from './logic.js';   // the level logic (docs/logic.md)

const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const CAT = { area: AREAS, line: LINES, point: POINTS, building: BUILDINGS };
const MIN = { area: 3, line: 2, building: 3 };
// the flak guns that can be set Firing (FLAK_GUN.guns in core/config/world.js: data only, loaded straight from src/)
const FLAK_GUNS = await import('/src/core/config/world.js').then(m => m.FLAK_GUN.guns, () => ({}));
const FACING = new Set(['spawn', 'enemy', 'stairs', 'model']);   // (a model's front is its +Z: the gun of a tank imported with turn=90)
// building materials: the built-in choices, plus texture library slots of the same group made on the /texlib/ page
let libSlots = {};
// imported models (tools/import_model.mjs): name -> meta { size: [x, y, z] m, tris, thumb, source }; the one new model points get
let models = {}, curModel = null;
// a model's meta with its size as the game draws it (MODEL_CAT_SCALE: furniture a little bigger; laidSize: weapons lying down)
// a placed model's size as it stands, tipped or rolled (its point's tip / roll)
const sizeOf = (p, m = models[p.model]) => tippedSize(m.size, p.tip || 0, p.roll || 0);
// a placed model's scale: its own, else the model's default size (meta scale, set with "Default for every"), else 1
const scaleOf = p => p.scale ?? models[p.model]?.scale ?? 1;
const catScaled = m => { const k = MODEL_CAT_SCALE[m.cat] || 1; return !m.size ? m : { ...m, size: laidSize(m.size, m.cat).map(v => v * k) }; };
async function loadModels() {
  try { models = Object.fromEntries((await (await fetch('/api/props')).json()).map(m => [m.name, catScaled(m)])); } catch { models = {}; }
  if (!models[curModel]) curModel = Object.keys(models)[0] || null;
}
const thumbs = {}, thumbVer = {};   // thumbVer: a model's thumbnail was redrawn (cache-buster for its picture)
const thumbUrl = name => '/props/' + name + '_thumb.png' + (thumbVer[name] ? '?v=' + thumbVer[name] : '');
const thumbOf = name => { if (!models[name]?.thumb && !thumbVer[name]) return null; if (!thumbs[name]) { thumbs[name] = new Image(); thumbs[name].src = thumbUrl(name); thumbs[name].onload = redraw; } return thumbs[name]; };

// Model pictures for the picker are drawn here with three.js from each model's own mesh and pictures (its default pictures, if set),
// cropped so the model fills the square, and saved over the import's Blender render (PUT /api/thumbs/model/<name>), which is often
// blank, tiny or magenta. A picture drawn here is THUMB_PX square, so each model is drawn once (again after a re-import or a change
// of its default pictures).
const THUMB_PX = 192;
async function fixThumbs() {
  const todo = [];
  for (const [n, m] of Object.entries(models)) if (m.cat !== 'sky' && (!m.thumb || (await thumbSize('/props/' + n + '_thumb.png')) !== THUMB_PX)) todo.push(n);
  await redrawThumbs(todo);
}
let three = null;
async function redrawThumbs(names) {
  if (!names.length) return;
  try { three ||= await import('/vendor/three/three.module.js'); } catch (err) { console.warn('model thumbnails: no three.js', err); return; }
  const THREE = three, R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  R.setSize(THUMB_PX, THUMB_PX); R.setClearColor(0x000000, 0); R.outputColorSpace = THREE.SRGBColorSpace;
  await loadCatalog();   // (default pictures that are texture IDs are drawn from the MOH folder)
  let k = 0;
  for (const n of names) {
    status(`Drawing model pictures for the picker: ${++k} of ${names.length} (${n})…`);
    try {
      const url = await drawModel(THREE, R, n), r = await fetch('/api/thumbs/model/' + n, { method: 'PUT', body: url });
      if (r.ok) { thumbVer[n] = Date.now(); delete thumbs[n]; models[n].thumb = true; }
    } catch (err) { console.warn('model thumbnail failed:', n, err); }
  }
  R.dispose();
  status(`Drew ${k} model picture(s) for the picker`, 'good'); kindsPanel(); redraw();
}
const thumbSize = src => new Promise(res => { const im = new Image(); im.onload = () => res(im.naturalWidth); im.onerror = () => res(0); im.src = src + '?s=' + Date.now(); });
// one imported model drawn from a three-quarter view in front (its front is +Z), lit plainly, on a clear background: a PNG data URL
async function drawModel(THREE, R, name) {
  const meta = models[name], data = await (await fetch('/props/' + name + '.json')).json();
  const arr = v => { if (Array.isArray(v)) return new Float32Array(v); const x = atob(v), a = new Uint8Array(x.length); for (let i = 0; i < x.length; i++) a[i] = x.charCodeAt(i); return new Float32Array(a.buffer); };
  const scene = new THREE.Scene(), group = new THREE.Group(), load = new THREE.TextureLoader(), texs = {};
  scene.add(new THREE.AmbientLight(0xffffff, 1.5)); const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(2, 3, 2.5); scene.add(sun);
  for (const m of data.meshes || []) {
    const g = new THREE.BufferGeometry(), M = meta.mats?.[m.mat];
    g.setAttribute('position', new THREE.BufferAttribute(arr(m.pos), 3));
    if (m.nrm) g.setAttribute('normal', new THREE.BufferAttribute(arr(m.nrm), 3)); else g.computeVertexNormals();
    if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(arr(m.uv), 2));
    let map = null;
    const over = meta.over?.[m.mat] && mohIds?.get(texBase(meta.over[m.mat])), src = over ? picUrl(over) : M?.file ? '/props/' + M.file : null;   // its default picture, else its own
    if (src) { map = texs[src] ||= await load.loadAsync(src).catch(() => null); if (map) { map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; } }
    group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : 0x9a8f80, side: THREE.DoubleSide, alphaTest: M?.alpha ? 0.5 : 0, transparent: false })));
  }
  scene.add(group);
  const box = new THREE.Box3().setFromObject(group), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 || 1;
  const cam = new THREE.PerspectiveCamera(30, 1, r / 100, r * 20);
  cam.position.copy(c).add(new THREE.Vector3(1, 0.75, 1.15).normalize().multiplyScalar(r / Math.sin(15 * Math.PI / 180) * 1.02)); cam.lookAt(c);
  R.render(scene, cam);
  // crop to the model: the square round what was drawn (a little margin), drawn again through that part of the view only
  const N = THUMB_PX, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g2 = cv.getContext('2d'); g2.drawImage(R.domElement, 0, 0); const px = g2.getImageData(0, 0, N, N).data;
  // (the outermost 0.3% of the drawn pixels on each side are left out, so a stray speck far off does not keep the model small)
  const cols = new Array(N).fill(0), rows = new Array(N).fill(0); let tot = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (px[(y * N + x) * 4 + 3] > 8) { cols[x]++; rows[y]++; tot++; }
  const edge = (h, from) => { let s = 0; for (let i = 0; i < N; i++) { const j = from ? i : N - 1 - i; s += h[j]; if (s > tot * 0.003) return j; } return -1; };
  const x0 = edge(cols, true), x1 = edge(cols, false), y0 = edge(rows, true), y1 = edge(rows, false);
  if (tot && x1 >= x0) {
    const side = Math.max(x1 - x0 + 1, y1 - y0 + 1) * 1.08, cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
    cam.setViewOffset(N, N, cx - side / 2, cy - side / 2, side, side); cam.updateProjectionMatrix();
    R.render(scene, cam);
  }
  const url = R.domElement.toDataURL('image/png');
  group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  for (const t of Object.values(texs)) t?.dispose();
  return url;
}
const withLib = (base, group) => [...Object.keys(base).map(k => [k, k]), ...Object.entries(libSlots).filter(([n, s]) => s.group === group && !base[n] && !Object.values(base).includes(n)).map(([n]) => [n, n + ' (library)'])];
// ground textures for an area's / ground line's Texture menu and the level's Ground: the built-in ground materials, plus library ground slots
const groundMats = () => [...Object.keys(TEXTURE_SLOTS).filter(k => TEXTURE_SLOTS[k].group === 'ground').map(k => [k, k]),
  ...Object.entries(libSlots).filter(([n, s]) => s.group === 'ground' && !TEXTURE_SLOTS[n]).map(([n]) => [n, n + ' (library)'])];
// every picture a wall, door, window or poster may take (its `mat`): picture materials, built-in slots and texture library slots by id
const allTex = () => [...new Set([...PICTURES, ...Object.keys(TEXTURE_SLOTS), ...Object.keys(libSlots)])].map(k => [k, libSlots[k] && !TEXTURE_SLOTS[k] ? k + ' (library)' : k]);
// a texture: a material name or a texture ID (a MOH picture's file name, "@3" = 3 m per repeat; the build bundles it, tools/texlib.mjs).
// Click its picture button (or the box's preview) to pick one from the MOH catalogue (pickTexture below); typing still works, with
// the known names suggested. hint: what it is for ('door', 'window', 'wall', 'floor', 'roof', 'ground', 'poster'): the picker opens
// on a fitting folder and leaves out metres per repeat where the picture fills the shape.
let mohIds = null;   // texture ID -> picture path in the MOH folder (/api/texlib/catalog), loaded once
let catalog = null, texTags = {}, texStars = [];   // the catalogue [{ f, c, w, h }] and the texture library's tags and stars
const picUrl = f => '/moh/' + f.split('/').map(encodeURIComponent).join('/');
const idOfPic = f => f.split('/').pop().replace(/\.png$/i, '');
let catalogP = null;
// the texture library's slots, tags and stars (/texlib/): at start, and again each time a picker opens (tags added there since show)
async function loadTexlib() {
  try { const L = await (await fetch('/api/texlib')).json(); libSlots = L.slots || {}; texTags = L.tags || {}; texStars = L.stars || []; } catch { /* no texture library yet */ }
}
const loadCatalog = () => catalogP ||= (async () => {
  try { catalog = await (await fetch('/api/texlib/catalog')).json(); } catch { catalog = []; }
  mohIds = new Map(catalog.map(p => [idOfPic(p.f), p.f]));
  return catalog;
})();
// tw (posters and signs): { s: the shape, fit(s, [w, h]) } - the picker shows its turn and mirror buttons, the thumbnails turned as the
// shape will show them; the picked turn / mirror go on the shape, and fit (a sign) sizes it to the picture's proportions
function texBox(value, opts, on, own, hint, tw = null) {
  opts = [...new Map(opts.map(o => [o[0], o])).values()];   // each one once, its first label (a wall list and every texture overlap)
  const w = document.createElement('div'); w.style.cssText = 'display:flex;gap:4px;align-items:center;min-width:0;flex:1';
  const i = document.createElement('input'); i.type = 'text'; i.value = value || ''; i.placeholder = own || 'texture ID or name'; i.spellcheck = false; i.style.cssText = 'min-width:0;flex:1';
  const dl = document.createElement('datalist'); dl.id = 'tx' + Math.random().toString(36).slice(2, 8);
  for (const [k, l] of opts) if (k) dl.appendChild(new Option(l, k));
  i.setAttribute('list', dl.id);
  const pv = document.createElement('img'); pv.style.cssText = 'width:22px;height:22px;object-fit:cover;image-rendering:pixelated;flex:none;display:none;cursor:pointer';
  const pick = document.createElement('button'); pick.textContent = '🖼'; pick.title = 'Pick a picture from the texture catalogue'; pick.style.cssText = 'flex:none;padding:1px 5px';
  const show = () => {
    const v = i.value.trim(), base = texBase(v), f = mohIds?.get(base), tn = texTurn(v);
    pv.style.display = f ? '' : 'none'; if (f) pv.src = picUrl(f);
    pv.style.transform = tw ? '' : turnCss(tn);   // (turned in its ID: shown so)
    const known = !v || opts.some(([k]) => k === v) || f;
    i.style.outline = known ? '' : '1px solid #e07a68'; i.title = known ? (f ? 'picture: ' + f : '') : 'not a known material or texture ID';
  };
  i.oninput = show;
  i.onchange = () => { commit(); on(i.value.trim()); panels(); redraw(); };
  pick.onclick = pv.onclick = async () => {
    const t = tw ? { turn: tw.s.turn || 0, flip: !!tw.s.flip, size: null, changed: false } : { ...texTurn(i.value.trim()), id: true, size: null, changed: false };
    const v = await pickTexture(i.value.trim(), opts, hint, t); if (v === null) return;
    commit();
    if (tw) {
      if (t.turn) tw.s.turn = t.turn; else delete tw.s.turn;
      if (t.flip) tw.s.flip = true; else delete tw.s.flip;
      const p = t.size ? null : (catalog || []).find(q => q.f === mohIds?.get(texBase(v)));   // (closed on the picture in use: its size)
      const size = t.size || (p ? [p.w, p.h] : null);
      if (size && tw.fit) tw.fit(tw.s, t.turn % 2 ? [size[1], size[0]] : size);
    }
    on(v); rememberTex(v); panels(); redraw();
  };
  if (!mohIds) loadCatalog().then(show);
  show(); w.append(i, dl, pv, pick); return w;
}
// custom floors and walls (kinds.js custom): metres per repeat of their picture (0 = the texture's own size, else 2.5)
const tileField = s => { const f = field('Tile m', num(s.tile ?? 0, v => { if (v > 0) s.tile = v; else delete s.tile; }, { step: 0.25, min: 0 })); f.title = "Metres per repeat of the picture (0: the texture's own size)"; return f; };
// a poster's or sign's picture turned in quarter turns and mirrored (turn, flip: picUV in world/layout/build.js), for a picture that lies sideways
const picTurn = (P, s, swap = false) => {
  P.appendChild(field('Picture turn', choice(String(s.turn || 0), [['0', 'Upright'], ['1', 'Turned 90°'], ['2', 'Upside down (180°)'], ['3', 'Turned 270°']], v => {
    if (swap && (+v % 2) !== ((s.turn || 0) % 2)) { const w = s.w ?? SIGN.w, h = s.h ?? SIGN.h; s.w = h; s.h = w; }   // (a sign keeps its picture's proportions)
    if (+v) s.turn = +v; else delete s.turn;
  })));
  P.appendChild(field('Mirror picture', check(s.flip, v => { if (v) s.flip = true; else delete s.flip; })));
};
// a texture ID's own turn (texlib.mjs): "<id>[@m]~r1m" = 1 quarter turn to the right, then mirrored (any surface; posters and signs use turn / flip)
const texBase = v => (v || '').split('~')[0].split('@')[0];
const texTurn = v => { const sp = (v || '').split('~')[1] || ''; return { turn: +(/r([0-3])/.exec(sp)?.[1] || 0), flip: sp.includes('m') }; };
const turnSuffix = t => t.turn || t.flip ? '~' + (t.turn ? 'r' + t.turn : '') + (t.flip ? 'm' : '') : '';
const withTurn = (v, t) => v && mohIds?.get(texBase(v)) ? v.split('~')[0] + turnSuffix(t) : v;   // (built-in materials cannot turn)
const turnCss = t => `${t.flip ? 'scaleX(-1) ' : ''}rotate(${t.turn * 90}deg)`;
const texField = (s, own, hint, fit) => field('Texture', texBox(s.mat, allTex(), v => { if (v) s.mat = v; else delete s.mat; }, own, hint,
  s.kind === 'poster' || s.kind === 'signpost' || s.kind === 'map' ? { s, fit } : null));   // (a poster's or sign's picture can be turned: picTurn)
// a sign's board sized to its picture's proportions [w, h] (as turned), the same area as before (rounded to 5 cm)
const fitSign = (s, [pw, ph]) => {
  if (!(pw > 0 && ph > 0)) return;
  const A = (s.w ?? SIGN.w) * (s.h ?? SIGN.h), r = ph / pw, q = v => Math.max(0.1, Math.round(v * 20) / 20);
  s.w = q(Math.sqrt(A / r)); s.h = q(Math.sqrt(A * r));
};

// a map's sheet sized to its picture's proportions [w, h] (as turned), the same area as before (rounded to 5 cm)
const fitMap = (s, [pw, ph]) => {
  if (!(pw > 0 && ph > 0)) return;
  const A = (s.w ?? MAP.w) * (s.d ?? MAP.d), r = ph / pw, q = v => Math.max(0.1, Math.round(v * 20) / 20);
  s.w = q(Math.sqrt(A / r)); s.d = q(Math.sqrt(A * r));
};

// ------------------------------------------------------------------ texture picker: the MOH catalogue in a dialog
// Search matches file names and the texture library's tags (/texlib/); folders, Starred and Recent (the last pictures picked here)
// narrow it. A click picks the picture (its texture ID; with "m per repeat" set, "<id>@<m>"). Built-in materials are listed above it.
const recentTex = () => { try { return JSON.parse(localStorage.getItem('editor.recentTex')) || []; } catch { return []; } };
const rememberTex = v => { if (!v) return; try { localStorage.setItem('editor.recentTex', JSON.stringify([v, ...recentTex().filter(x => x !== v)].slice(0, 40))); } catch { /* private window */ } };
const HINT_FOLDER = { door: 'Doors whole', window: 'Windows', poster: 'Posters' };
const FILLS = new Set(['door', 'window', 'poster', 'model']);   // the picture fills the shape (a model: its picture layout): no metres per repeat
const HINT_BUILTINS = { door: ['barnDoor', 'door'], window: ['winDark', 'winLit'], poster: PICTURES };
// t: { turn, flip } shown with buttons and on every thumbnail; changed here, and the picked picture's size [w, h] (px) put in t.size.
// Posters and signs keep it in their own fields (texBox); with t.id (every other surface) it goes in the picked texture ID ("~r1m")
function pickTexture(cur, opts, hint, t = null) {
  return new Promise(done => {
    const wrap = document.createElement('div'); wrap.id = 'modal';
    const box = document.createElement('div'); box.className = 'picker';
    const close = v => { wrap.remove(); removeEventListener('keydown', esc, true); done(v === null && t && t.changed ? (t.id ? withTurn(cur, t) : cur || '') : v); };   // (closed after a turn: the turn kept)
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(null); } };
    const [curId, curRep] = (cur || '').split('~')[0].split('@');
    let folderKey = 'editor.pickFolder.' + (hint || 'any'), folder;
    try { folder = localStorage.getItem(folderKey) || HINT_FOLDER[hint] || 'All'; } catch { folder = HINT_FOLDER[hint] || 'All'; }
    if (mohIds?.get(curId)) folder = mohIds.get(curId).split('/').slice(0, -1).join('/');   // open on the picture in use
    box.innerHTML = `<div class="pickbar"><b>Pick a texture</b><input class="q" placeholder="Search names and tags… (e.g. green door, brick)" spellcheck="false">
      <select class="folder"></select>${FILLS.has(hint) ? '' : '<label class="inline" title="How many metres of the world one copy of the picture covers (blank: 2.5)">m per repeat <input class="rep" type="number" step="0.1" min="0.2" style="width:60px"></label>'}
      ${t ? '<span class="inline" title="How the picture lies on the surface: every thumbnail shows it so">Picture <button class="tl" title="Turn a quarter turn to the left">⟲</button><button class="tr" title="Turn a quarter turn to the right">⟳</button><button class="tm" title="Mirror">⇋</button> <span class="tw"></span></span>' : ''}
      <span class="sp"></span><button class="lib" title="Open the texture library (tag and star pictures) in a new tab; tags and stars show here after reopening the picker">Texture library ↗</button><button class="x" title="Close (Esc)">✕</button></div>
      <div class="builtins"></div><div class="pgrid"></div><div class="pmore"></div>`;
    const $q = box.querySelector('.q'), $f = box.querySelector('.folder'), $rep = box.querySelector('.rep'), G = box.querySelector('.pgrid'), more = box.querySelector('.pmore');
    if ($rep && curRep) $rep.value = curRep;
    if (t) {   // the thumbnails turned and mirrored as the shape will show the picture (build.js picUV: turn = quarter turns to the right)
      const look = () => {
        G.style.setProperty('--pt', turnCss(t));
        box.querySelector('.tw').textContent = ['upright', 'turned right', 'upside down', 'turned left'][t.turn] + (t.flip ? ', mirrored' : '');
      };
      const turn = d => () => { t.turn = (t.turn + d + 4) % 4; t.changed = true; look(); };
      box.querySelector('.tl').onclick = turn(-1); box.querySelector('.tr').onclick = turn(1);
      box.querySelector('.tm').onclick = () => { t.flip = !t.flip; t.changed = true; look(); };
      look();
    }
    box.querySelector('.x').onclick = () => close(null);
    box.querySelector('.lib').onclick = () => open('/texlib/', 'texlib');
    const out = id => { const r = $rep && +$rep.value > 0 ? '@' + +$rep.value : ''; return id + r + (t?.id ? turnSuffix(t) : ''); };
    // built-in materials (and the "none" choice): chips
    const B = box.querySelector('.builtins');
    const chip = (v, label, title) => { const c = document.createElement('button'); c.className = 'chip' + (v === cur ? ' on' : ''); c.textContent = label; c.title = title || ''; c.onclick = () => close(v); B.appendChild(c); };
    chip('', '(default)', 'No picture of its own: the default for this surface');
    const only = HINT_BUILTINS[hint];   // doors and windows: only their own built-in pictures
    for (const [k, l] of opts) if (k && !mohIds?.get(texBase(k)) && (!only || only.includes(k))) chip(k, l, 'built-in material');
    let shown = 0, list = [];
    const fill = () => {
      const q = $q.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), rec = recentTex().map(texBase);
      const inFolder = p => folder === 'All' || (folder === 'Starred' ? texStars.includes(p.f) : folder === 'Recent' ? rec.includes(idOfPic(p.f)) : p.c === folder || p.f.startsWith(folder + '/'));
      list = (catalog || []).filter(p => inFolder(p) && words.every(w => p.f.toLowerCase().includes(w) || (texTags[p.f] || []).some(t => t.includes(w))));
      if (folder === 'Recent') list.sort((a, b) => rec.indexOf(idOfPic(a.f)) - rec.indexOf(idOfPic(b.f)));
      G.innerHTML = ''; shown = 0; page();
    };
    const page = () => {
      for (const p of list.slice(shown, shown + 160)) {
        const id = idOfPic(p.f), c = document.createElement('div'); c.className = 'pcell' + (id === curId ? ' on' : '');
        c.title = `${id}\n${p.f}\n${p.w}×${p.h}${(texTags[p.f] || []).length ? '\ntags: ' + texTags[p.f].join(', ') : ''}`;
        c.innerHTML = `<img loading="lazy" decoding="async" src="${picUrl(p.f)}"><span>${(texTags[p.f] || []).slice(0, 3).join(' ') || id.replace(/^tex1_/, '')}</span>`;
        c.onclick = () => { if (t) t.size = [p.w, p.h]; close(out(id)); };
        G.appendChild(c);
      }
      shown = Math.min(list.length, shown + 160);
      more.innerHTML = ''; const n = document.createElement('span'); n.textContent = `${shown} of ${list.length} pictures`; more.appendChild(n);
      if (shown < list.length) { const b = btn('Show more', page); more.appendChild(b); }
    };
    more.textContent = catalog ? '' : 'Loading the texture catalogue (the first time after the dev server starts takes a few seconds)…';
    Promise.all([loadCatalog(), loadTexlib()]).then(() => {
      const counts = {}; for (const p of catalog) counts[p.c] = (counts[p.c] || 0) + 1;
      for (const [v, l] of [['All', `All (${catalog.length})`], ['Recent', 'Recently picked'], ['Starred', `Starred (${texStars.length})`], ...Object.keys(counts).sort().map(c => [c, `${c} (${counts[c]})`])]) $f.add(new Option(l, v));
      if (![...$f.options].some(o => o.value === folder)) folder = 'All';
      $f.value = folder; fill();
      G.querySelector('.on')?.scrollIntoView({ block: 'center' });
    });
    $f.onchange = () => { folder = $f.value; try { localStorage.setItem(folderKey, folder); } catch { /* private window */ } fill(); };
    $q.oninput = fill;
    wrap.onmousedown = e => { if (e.target === wrap) close(null); };
    addEventListener('keydown', esc, true);
    wrap.appendChild(box); document.body.appendChild(wrap); $q.focus();
  });
}
const closedShape = s => s.type === 'area' || s.type === 'building' || !!s.closed;
// storeys: inner walls, doors and stairs belong to one (an inner wall may be on every storey); the Storey menu picks the one being edited
const curStorey = () => $('storey').value === 'all' ? null : +$('storey').value;
// props, models and crates inside a building stand on one of its storeys too (their `storey`, else worked out from their height y);
// the player start and notes are seen on every storey
const FREE_PT = new Set(['spawn', 'note']);
const houseAt = (x, z) => buildings().find(b => pointInPoly(x, z, b.pts)) || null;
const STOREY_KINDS = new Set(['inner', 'door', 'window', 'stairs', 'enemy']);   // the game puts these on their storey itself (no y)
const onStorey = s => STOREY_KINDS.has(s.kind)
  || (s.type === 'point' && !FREE_PT.has(s.kind) && (s.storey !== undefined || !!houseAt(s.x, s.z)));
function storeyOf(s) {
  if (s.storey !== undefined || s.type !== 'point' || !(s.y > 0)) return s.storey || 0;
  const b = houseAt(s.x, s.z); if (!b) return 0;
  return Math.max(0, Math.floor((s.kind === 'bulb' ? s.y - 1 : s.y + 0.3) / bset(b).storeyH));   // a bulb's y is its ceiling
}
// the floor height of storey st at (x, z): st x the storey height of the building there (0 outside one), as the game reads it (world/layout/data.js)
const floorAt = (x, z, st) => { const b = st ? houseAt(x, z) : null; return b ? r2(st * bset(b).storeyH) : 0; };
const isOpening = s => s.kind === 'door' || s.kind === 'window';   // snapped onto a building wall
const shown = s => !onStorey(s) || curStorey() === null || (s.kind === 'inner' && s.every) || storeyOf(s) === curStorey();
let rectMode = true;   // Building tool: three clicks for a turned rectangle (else click a polygon)
// a building's settings: its preset, overridden by what is set on it (as world/building.js reads them)
const bset = s => { const P = BUILDINGS[s.kind] || BUILDINGS.house, o = {}; for (const k in P) o[k] = s[k] ?? P[k]; return o; };
const buildings = () => doc.shapes.filter(s => s.type === 'building' && s.pts.length >= 3);
const stairLen = p => { const b = buildings().find(b => pointInPoly(p.x, p.z, b.pts)); return (b ? bset(b).storeyH : 3) / STAIR.slope; };
// a door point moved onto the nearest building wall (within 2 m), turned to lie along it
// (an inner wall on the door's storey within 1 m wins over an outer wall, as the game matches them: world/building.js)
function snapDoor(p) {
  let best = null;
  for (const b of buildings()) {
    const line = [...b.pts, b.pts[0]], h = nearestOnLine(p.x, p.z, line);
    if (h.d < 2 && (!best || h.d < best.d)) best = { d: h.d, a: line[h.seg], b: line[h.seg + 1] };
  }
  for (const w of doc.shapes) {
    if (p.kind === 'window' || w.kind !== 'inner' || w.pts.length < 2 || !(w.every || (w.storey || 0) === (p.storey || 0))) continue;   // windows: outer walls only
    const h = nearestOnLine(p.x, p.z, w.pts);
    if (h.d < 1 && (!best || h.d < best.d + 0.5)) best = { d: h.d, a: w.pts[h.seg], b: w.pts[h.seg + 1] };
  }
  for (const w of doc.shapes) {   // a free-standing wall line (stone wall, custom wall): a door makes a doorway in it
    if (p.kind === 'window' || w.type !== 'line' || (w.kind !== 'wall' && w.kind !== 'customWall') || w.pts.length < 2) continue;
    const line = shapeLine(w), h = nearestOnLine(p.x, p.z, line);
    if (h.d < 1 && (!best || h.d < best.d)) best = { d: h.d, a: line[h.seg], b: line[h.seg + 1] };
  }
  if (!best) return false;
  const { a, b } = best, dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / l2));
  p.x = r2(a[0] + dx * t); p.z = r2(a[1] + dz * t); p.rot = Math.round(Math.atan2(-dz, dx) * 1000) / 1000;
  return true;
}
// a door or window with no wall to sit on, or stairs outside every building: the game builds nothing for it. Why, or ''
const looseWhy = p => (isOpening(p) ? (snapDoor({ ...p }) ? '' : 'no building wall or wall line within 2 m, so it makes no opening') : p.kind === 'stairs' && !houseAt(p.x, p.z) ? 'not inside a building, so the game builds no flight' : '');
// the rectangle on edge p0-p1 reaching to the cursor's side (depth snapped to the grid step)
function rectFrom(p0, p1) {
  const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
  let d = (mouse.x - p0[0]) * nx + (mouse.z - p0[1]) * nz;
  if ($('snap').checked && !mouse.shift) d = Math.round(d / step()) * step();
  return [p0, p1, [r2(p1[0] + nx * d), r2(p1[1] + nz * d)], [r2(p0[0] + nx * d), r2(p0[1] + nz * d)]];
}   // points drawn with a facing arrow (rot: facing (sin, cos)); others turn their footprint

let levelId = null, doc = null, sel = null, tool = 'select';
// several shapes picked at once: sel is the main one (its panel), `more` the rest (Ctrl+click, or a box dragged over the map); they
// move, nudge, turn, copy and delete together
const more = new Set();
const picked = () => (doc && sel ? [sel, ...more].map(id => doc.shapes.find(s => s.id === id)).filter(Boolean) : []);
const isPicked = id => id === sel || more.has(id);
function pick(id, add) {   // pick id alone, or (add) toggle it in or out of the selection
  if (!add) { sel = id || null; more.clear(); return; }
  if (!id) return;
  if (id === sel) { sel = [...more][0] || null; more.delete(sel); }
  else if (more.has(id)) more.delete(id);
  else if (sel) more.add(id); else sel = id;
}
let hover = null;   // Select tool: the shape a click would pick, outlined
let lastClick = null;   // the last click that picked a shape ({ sx, sy, id }): a second click on that spot picks the next one under it
// the Logic tab's ◎: the next click on the map gives a shape of the kind asked for ({ accept(shape), on(shape), what }); Esc cancels
let mapPick = null;
const placeRot = {};   // Point tool: the turn of the next point of each kind (R / Shift+R turn it; kept from the last one placed)
const kind = { area: 'grass', line: 'road', point: 'crate', building: 'house' };
const SQUARE_CRATE = /^crate\d?$/;   // crate, crate2.. crate4: square crates of different faces (a size, stackable)
// what a point is as something to stack on, or stand on something with: [length, height, width] m (its own turn, scaled), or null.
// Models by their size; crates as world/props.js builds them (square: its size; long and ammo crates 2 x 0.9 high x 1)
const CRATE_BOX = { crateLong: [2, 0.9, 1], crateAmmo: [2, 0.9, 1] };
function stackBox(p) {
  if (p.type !== 'point') return null;
  if (p.kind === 'model') { const m = models[p.model]; if (!m) return null; const k = scaleOf(p); return sizeOf(p, m).map(v => v * k); }
  if (SQUARE_CRATE.test(p.kind)) { const z = p.size || 1; return [z, z, z]; }
  if (p.kind === 'map') return [p.w || MAP.w, 0.01, p.d || MAP.d];   // a map: dropped on a table it lies on top (and nothing much stacks on it)
  return CRATE_BOX[p.kind] || null;
}
const view = { cx: 0, cz: 0, zoom: 5 };   // zoom: screen px per metre
let drawing = null, drag = null, spaceDown = false, bg = null, dirty = false, need = false;
let hist = [], fut = [];
const mouse = { sx: 0, sy: 0, x: 0, z: 0, shift: false, ctrl: false };

// ------------------------------------------------------------------ coordinates and snapping
const W = () => cv.clientWidth, H = () => cv.clientHeight;
const toS = (x, z) => [(x - view.cx) * view.zoom + W() / 2, (z - view.cz) * view.zoom + H() / 2];
const toW = (sx, sy) => [(sx - W() / 2) / view.zoom + view.cx, (sy - H() / 2) / view.zoom + view.cz];
const r2 = v => Math.round(v * 100) / 100;
const step = () => +$('step').value;
const verts = s => s.type === 'point' ? [[s.x, s.z]] : s.pts;
const byId = id => doc.shapes.find(s => s.id === id);
const selected = () => sel && byId(sel);

// a point snapped to an existing corner within 8 px, else to the grid (Shift or Snap off: free); from `prev` with Ctrl: 15 degree steps
function snapPt(x, z, o = {}) {
  if (o.prev && mouse.ctrl) {
    const dx = x - o.prev[0], dz = z - o.prev[1], a = Math.round(Math.atan2(dz, dx) / (Math.PI / 12)) * Math.PI / 12;
    const l = Math.round(Math.hypot(dx, dz) / step()) * step();
    return [r2(o.prev[0] + Math.cos(a) * l), r2(o.prev[1] + Math.sin(a) * l)];
  }
  if (mouse.shift || !$('snap').checked) return [r2(x), r2(z)];
  let best = null, bd = 8 / view.zoom;
  for (const s of doc.shapes) {
    if (s.id === o.skip) continue;
    for (const p of verts(s)) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; best = p; } }
  }
  if (drawing) for (const p of drawing.pts) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; best = p; } }
  if (best) return [best[0], best[1]];
  // an inner wall's ends snap onto a building's walls or another inner wall within 8 px (the spot on the grid line nearest the cursor)
  const innerWork = (drawing && drawing.kind === 'inner') || (o.skip && byId(o.skip)?.kind === 'inner');
  if (innerWork) {
    let hit = null, hd = 8 / view.zoom;
    for (const s of doc.shapes) {
      if (s.id === o.skip || !(s.type === 'building' || (s.kind === 'inner' && shown(s)))) continue;
      const line = s.type === 'building' ? [...s.pts, s.pts[0]] : s.pts;
      for (let k = 0; k < line.length - 1; k++) {
        const a = line[k], b = line[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < hd) { hd = d; hit = [r2(px), r2(pz)]; }
      }
    }
    if (hit) return hit;
  }
  const st = step();
  return [r2(Math.round(x / st) * st), r2(Math.round(z / st) * st)];
}

// ------------------------------------------------------------------ history
function commit() { hist.push(JSON.stringify(doc)); if (hist.length > 300) hist.shift(); fut = []; setDirty(true); }
function undo() { if (!hist.length) return; fut.push(JSON.stringify(doc)); doc = JSON.parse(hist.pop()); afterChange(); }
function redo() { if (!fut.length) return; hist.push(JSON.stringify(doc)); doc = JSON.parse(fut.pop()); afterChange(); }
function afterChange() { for (const id of more) if (!byId(id)) more.delete(id); if (sel && !byId(sel)) pick([...more][0], false); setDirty(true); panels(); redraw(); }
function setDirty(v) { dirty = v; $('save').classList.toggle('dirty', v); $('save').textContent = v ? 'Save •' : 'Save'; }

// ------------------------------------------------------------------ shapes
function newId() { let n = 0; for (const s of doc.shapes) { const m = /^s(\d+)$/.exec(s.id); if (m) n = Math.max(n, +m[1]); } return 's' + (n + 1); }
function makeShape(type, k, pts) {
  const s = { id: newId(), type, kind: k };
  if (type === 'point') {
    Object.assign(s, { x: pts[0][0], z: pts[0][1], rot: 0 });
    if (k === 'enemy') s.soldier = 'infantry';
    if (k === 'note') Object.assign(s, { text: 'Note', label: true });
    if (k === 'crater') s.size = 3;
    if (STOREY_KINDS.has(k) && curStorey()) s.storey = curStorey();   // a soldier upstairs stands on that floor
    else if (curStorey() && onStorey(s)) {   // a prop in a building: on the picked storey's floor (a bulb: under its ceiling)
      s.storey = curStorey();
      const f = floorAt(s.x, s.z, s.storey), b = houseAt(s.x, s.z);
      if (k === 'bulb') s.y = r2(f + (b ? bset(b).storeyH : 3)); else if (f) s.y = f;
    }
    if (k === 'model') s.model = curModel;
    if (stackBox(s)) { const top = topAt(s.x, s.z, [], storeyOf(s)); if (top > (s.y || 0)) s.y = r2(top); }   // dropped on a model or crate: it sits on top
    if (k === 'model' && MODEL_USE[s.model]) s.use = MODEL_USE[s.model];   // documents: taken with F (Logic tab: Use)
    if (k === 'door') s.open = false;   // a shut door (Door menu: Ajar, or Doorway for a plain opening)
    if (isOpening(s)) snapDoor(s);
    return s;
  }
  if (type === 'building') { s.pts = pts; s.windows = 0; return s; }   // no doors or windows: add Door and Window points (or Windows on every wall); the rest comes from the preset until changed
  const K = CAT[type][k];
  s.smooth = k === 'patrol' || k === 'route' || k === 'inner' ? false : $('smoothNew').checked;
  if (k === 'inner' && curStorey()) s.storey = curStorey();
  if (type === 'line') { if (K.width) s.width = K.width; if (K.height) s.height = K.height; }
  s.pts = pts;
  return s;
}
// the height of the highest imported model under (x, z) (its footprint turned by its rot), 0 = none: a model placed there stands on it.
// skip: models to leave out (the one being moved and what rides on it); st: only models on that storey count
function topAt(x, z, skip = [], st = 0) {
  let top = 0;
  for (const p of doc.shapes) {
    const b = !skip.includes(p) && stackBox(p); if (!b || storeyOf(p) !== st) continue;   // (models and crates)
    const c = Math.cos(p.rot || 0), sn = Math.sin(p.rot || 0), dx = x - p.x, dz = z - p.z;
    const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    if (Math.abs(lx) <= b[0] / 2 && Math.abs(lz) <= b[2] / 2) top = Math.max(top, (p.y || 0) + b[1]);
  }
  if (!st) for (const p of doc.shapes) if (p.type === 'line' && p.kind === 'sandbags' && !skip.includes(p)) top = Math.max(top, sandbagTop(x, z, p));
  return top;
}
// the top of sandbag wall s at (x, z) (SANDBAG_WALL: three rows, each half a bag shorter at both ends than the one below), 0 = off it
function sandbagTop(x, z, s) {
  const line = shapeLine(s), W = SANDBAG_WALL, half = (s.width || LINES.sandbags.width) / 2 + 0.05;
  let best = Infinity, at = 0, run = 0;
  for (let k = 0; k < line.length - 1; k++) {
    const [ax, az] = line[k], [bx, bz] = line[k + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1e-6;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l))), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; at = run + t * l; }
    run += l;
  }
  if (best > half) return 0;
  for (let r = W.rows.length - 1; r >= 0; r--) if (at >= W.bag * r / 2 && at <= run - W.bag * r / 2) return W.rows[r] + W.h;
  return 0;
}
const emptyDoc = id => ({ version: 1, id, ground: 'grass', bounds: { x0: -50, x1: 50, z0: -50, z1: 50 }, shapes: [] });

// the footprint of a point: [long, across] for props with a box size, else a radius
function pointSize(p) {
  if (p.kind === 'model') { const m = models[p.model], k = scaleOf(p), sz = m && sizeOf(p, m); return m ? [Math.max(0.2, sz[0] * k), Math.max(0.2, sz[2] * k)] : [1, 1]; }
  if (p.kind === 'door') return [p.width || DOOR.width, 0.35];
  if (p.kind === 'window') return [p.width || WINDOW.w, 0.3];
  if (p.kind === 'poster') return [p.w || 0.8, 0.15];
  if (p.kind === 'signpost') return [p.w || SIGN.w, 0.2];
  if (p.kind === 'map') return [p.w || MAP.w, p.d || MAP.d];
  if (p.kind === 'stairs') return [stairLen(p), p.width || STAIR.width];   // [run, width]; drawn from its foot up the flight
  const s = POINTS[p.kind]?.size ?? 0.5; return p.size !== undefined && !Array.isArray(s) ? p.size : s;
}
const axisOf = p => FACING.has(p.kind) ? [Math.sin(p.rot || 0), Math.cos(p.rot || 0)] : [Math.cos(p.rot || 0), -Math.sin(p.rot || 0)];
function rotHandle(p) {
  const s = pointSize(p), [ax, az] = axisOf(p), r = p.kind === 'stairs' ? s[0] + 0.8 : p.kind === 'model' ? s[1] / 2 + 1.2 : (Array.isArray(s) ? s[0] / 2 : s / 2) + 1.2;
  return [p.x + ax * r, p.z + az * r];
}

// ------------------------------------------------------------------ drawing
function redraw() { if (!need) { need = true; requestAnimationFrame(render); } }
function alpha(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function pathOf(line, close) {
  ctx.beginPath();
  line.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  if (close) ctx.closePath();
}

function render() {
  need = false;
  const dpr = devicePixelRatio || 1, w = W(), h = H();
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#121416'; ctx.fillRect(0, 0, w, h);
  if (!doc) return;
  drawGrid();
  // ground under everything
  const B = doc.bounds;
  { const [x0, y0] = toS(B.x0, B.z0), [x1, y1] = toS(B.x1, B.z1); ctx.fillStyle = alpha(AREAS[doc.ground]?.color || '#4f7a3a', 0.18); ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
  if ($('mapOn').checked && map && map.id === levelId) drawBackground(map);
  if ($('bgOn').checked && bg) drawBackground(bg);
  for (const s of doc.shapes) if (s.type === 'area') drawArea(s);
  for (const s of doc.shapes) if (s.type === 'building') drawBuilding(s);
  // shapes on another storey than the one being edited are faded
  const fade = (s, fn) => { if (shown(s)) { fn(s); return; } ctx.save(); ctx.globalAlpha = 0.18; fn(s); ctx.restore(); };
  for (const s of doc.shapes) if (s.type === 'line') fade(s, drawLine);
  for (const s of doc.shapes) if (s.type === 'point') { if (s.hidden) { ctx.save(); ctx.globalAlpha = 0.4; fade(s, drawPoint); ctx.restore(); } else fade(s, drawPoint); }   // hidden: the level logic brings it in later
  drawLogicMarks();
  drawTestStart();
  { const [x0, y0] = toS(B.x0, B.z0), [x1, y1] = toS(B.x1, B.z1); ctx.setLineDash([8, 6]); ctx.strokeStyle = '#e0b050aa'; ctx.lineWidth = 1.5; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]); }
  if (mapPick) for (const c of doc.shapes) if (shown(c) && mapPick.accept(c)) outline(c, c.id === hover ? '#40e0ff' : '#40d0ff88', c.id === hover ? 3 : 1.5, c.id === hover ? [] : [4, 3]);
  const hv = !mapPick && hover && !isPicked(hover) && !drag && byId(hover);
  if (hv) outline(hv, '#ffffffaa', 2, []);
  for (const id of more) { const o = byId(id); if (o) outline(o, '#ffe9a8', 2, [4, 3]); }
  const s = selected();
  if (s) { if (more.size) outline(s, '#ffe9a8', 2.5, [4, 3]); else drawSelection(s); }
  if (drag?.mode === 'box' && drag.end) {   // the box being dragged
    const [x0, y0] = toS(drag.start[0], drag.start[1]), [x1, y1] = toS(drag.end[0], drag.end[1]);
    ctx.fillStyle = '#e0b05018'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.strokeStyle = '#e0b050'; ctx.lineWidth = 1; ctx.setLineDash([5, 3]); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
  }
  if (tool === 'point' && !mouse.out && !drag && !spaceDown) drawGhost();
  if (drawing) drawInProgress();
}
// a shape outlined (hovered, or one of several picked): a ring round a point, its outline for the rest
function outline(s, col, w, dash) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash);
  if (s.type === 'point') { const [x, y] = toS(s.x, s.z); ctx.beginPath(); ctx.arc(x, y, Math.max(9, pointRadius(s) * view.zoom + 4), 0, 7); ctx.stroke(); }
  else { pathOf(s.type === 'area' ? shapeLine(s) : s.pts, closedShape(s)); ctx.stroke(); }
  ctx.setLineDash([]); ctx.lineWidth = 1;
}
// Point tool: the point a click would place, faint, where and how it would go (a door or window on the wall it snaps to)
function drawGhost() {
  const p = makeShape('point', kind.point, [snapPt(mouse.x, mouse.z)]); p.id = '_';   // (drawPoint leaves its red ring to the outline below)
  if (placeRot[kind.point] && !isOpening(p)) p.rot = placeRot[kind.point];
  ctx.save(); ctx.globalAlpha = 0.5; drawPoint(p); ctx.restore();
  outline(p, looseWhy(p) ? '#e07a68' : '#ffffff66', looseWhy(p) ? 2 : 1, [3, 3]);   // red: a door or window off every wall, stairs outside
}

function drawGrid() {
  const [wx0, wz0] = toW(0, 0), [wx1, wz1] = toW(W(), H());
  const minor = view.zoom >= 9 ? 1 : view.zoom >= 3 ? 5 : 10, major = view.zoom >= 1.2 ? 10 : 50;
  ctx.lineWidth = 1;
  for (const [g, col] of [[minor, '#ffffff0d'], [major, '#ffffff22']]) {
    ctx.strokeStyle = col; ctx.beginPath();
    for (let x = Math.ceil(wx0 / g) * g; x <= wx1; x += g) { const sx = Math.round(toS(x, 0)[0]) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, H()); }
    for (let z = Math.ceil(wz0 / g) * g; z <= wz1; z += g) { const sy = Math.round(toS(0, z)[1]) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(W(), sy); }
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff55'; ctx.font = '10px system-ui';
  for (let x = Math.ceil(wx0 / major) * major; x <= wx1; x += major) ctx.fillText(x, toS(x, 0)[0] + 3, 11);
  for (let z = Math.ceil(wz0 / major) * major; z <= wz1; z += major) ctx.fillText(z, 3, toS(0, z)[1] - 3);
  const [ox, oz] = toS(0, 0); ctx.strokeStyle = '#ffffff44'; ctx.beginPath(); ctx.moveTo(ox - 6, oz); ctx.lineTo(ox + 6, oz); ctx.moveTo(ox, oz - 6); ctx.lineTo(ox, oz + 6); ctx.stroke();
  ctx.fillText('N ↑ (-z)', W() - 58, 14);
}

function drawBackground(b) {   // a picture of the level: { img, x0, z0, ppm (pixels per metre, default 1) }
  const k = view.zoom / (b.ppm || 1);
  ctx.save(); ctx.globalAlpha = b === map ? Math.min(1, +$('bgAlpha').value + 0.4) : +$('bgAlpha').value; ctx.imageSmoothingEnabled = false;
  const [x, y] = toS(b.x0, b.z0); ctx.drawImage(b.img, x, y, b.img.width * k, b.img.height * k);
  ctx.restore();
}

// the built level seen from above: the game is loaded in a hidden frame and draws itself with __g.topdown (debug/topdown.js)
let map = null;
const maps = {};
function builtMap(id) {
  return maps[id] ||= new Promise((res, rej) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-3000px;top:0;width:320px;height:200px;border:0;visibility:hidden';
    f.src = `/index.html?test&level=${encodeURIComponent(id)}`;
    const fail = e => { clearInterval(t); f.remove(); delete maps[id]; rej(e); };
    let n = 0;
    const t = setInterval(() => {
      if (++n > 240) return fail(new Error('the game did not load in 60 s'));
      let g; try { g = f.contentWindow.__g; } catch { return; }
      if (!g || !g.topdown || f.contentDocument.readyState !== 'complete') return;
      clearInterval(t);
      setTimeout(() => {   // a moment for the textures to finish decoding
        let m; try { m = g.topdown({ ppm: 4, pad: 6, bare: true }); } catch (e) { return fail(e); } finally { f.remove(); }
        const img = new Image();
        img.onload = () => res({ id, img, x0: m.bounds.x0, z0: m.bounds.z0, ppm: m.ppm, bounds: m.bounds });
        img.onerror = () => fail(new Error('bad map picture'));
        img.src = m.aerial;
      }, 1500);
    }, 250);
    document.body.appendChild(f);
  });
}

function drawArea(s) {
  if (s.pts.length < 2) return;
  const K = AREAS[s.kind] || { color: '#ff00ff' }, line = shapeLine(s);
  pathOf(line, true);
  ctx.fillStyle = alpha(K.color, s.kind === 'forest' ? 0.95 : K.logic ? 0.12 : 0.6); ctx.fill();   // a logic zone: faint, dashed, its name
  ctx.strokeStyle = alpha(K.color, 1); ctx.lineWidth = 1.5; if (K.logic) ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
  if (K.logic) {
    const [x, y] = toS(line.reduce((t, p) => t + p[0], 0) / line.length, line.reduce((t, p) => t + p[1], 0) / line.length);
    ctx.fillStyle = K.color; ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText((s.kind === 'soundFocus' ? 'sound focus ' : 'zone ') + (s.name || s.id), x, y); ctx.textAlign = 'left';
  }
  if (s.kind === 'forest') {   // tree marks along the edge, inside
    ctx.fillStyle = '#5a9a4a';
    for (let k = 0; k < line.length - 1; k += 3) { const [x, y] = toS(line[k][0], line[k][1]); ctx.beginPath(); ctx.arc(x, y, Math.max(2, 1.2 * view.zoom), 0, 7); ctx.fill(); }
  }
}

function drawLine(s) {
  if (s.pts.length < 2) return;
  const K = LINES[s.kind] || { color: '#ff00ff', width: 1 }, line = shapeLine(s), w = s.width || K.width || 0.3, px = Math.max(2, w * view.zoom);
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  if (s.kind === 'inner') {   // a room wall: light, outlined, its storey written at its middle
    pathOf(s.pts); ctx.lineJoin = 'miter'; ctx.lineCap = 'square';
    ctx.strokeStyle = '#202020'; ctx.lineWidth = Math.max(3, w * view.zoom) + 2; ctx.stroke();
    ctx.strokeStyle = K.color; ctx.lineWidth = Math.max(3, w * view.zoom); ctx.stroke(); ctx.lineCap = 'butt';
    if (view.zoom > 5) {
      const a = s.pts[0], b = s.pts[1], [x, y] = toS((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ctx.fillStyle = '#000'; ctx.font = 'bold 9px system-ui'; ctx.fillText(s.every ? 'all' : (s.storey || 0) + 'F', x + 4, y - 4);
    }
    return;
  }
  if (K.ground) {
    pathOf(line); ctx.strokeStyle = alpha(K.color, 0.95); ctx.lineWidth = px; ctx.stroke();
    ctx.setLineDash([6, 6]); ctx.strokeStyle = '#ffffff40'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === 'fence') {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = 2; ctx.setLineDash([7, 3]); ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === 'wire') {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = Math.max(2, px * 0.6); ctx.setLineDash([2, 3]); ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === 'patrol' || s.kind === 'route') {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
    for (let k = 0; k < s.pts.length - 1; k++) arrow(s.pts[k], s.pts[k + 1], K.color);
    if (s.kind === 'route') { const [x, y] = toS(s.pts[0][0], s.pts[0][1]); ctx.fillStyle = K.color; ctx.font = '11px sans-serif'; ctx.fillText('route ' + (s.name || s.id), x + 6, y - 6); }
  } else {
    pathOf(line); ctx.strokeStyle = K.color; ctx.lineWidth = px; ctx.stroke();
    if (s.kind === 'treeline') {   // ticks on the forest side
      const sg = s.flip ? -1 : 1; ctx.strokeStyle = K.color; ctx.lineWidth = 2;
      for (let k = 0; k < line.length - 1; k++) {
        const [ax, az] = line[k], [bx, bz] = line[k + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l * sg, nz = (bx - ax) / l * sg;
        const [x, y] = toS((ax + bx) / 2, (az + bz) / 2); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * Math.max(6, 2 * view.zoom), y + nz * Math.max(6, 2 * view.zoom)); ctx.stroke();
      }
    }
  }
}
function arrow(a, b, col) {
  const [ax, ay] = toS(a[0], a[1]), [bx, by] = toS(b[0], b[1]), mx = (ax + bx) / 2, my = (ay + by) / 2, ang = Math.atan2(by - ay, bx - ax);
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(mx + Math.cos(ang) * 7, my + Math.sin(ang) * 7);
  ctx.lineTo(mx + Math.cos(ang + 2.5) * 7, my + Math.sin(ang + 2.5) * 7); ctx.lineTo(mx + Math.cos(ang - 2.5) * 7, my + Math.sin(ang - 2.5) * 7); ctx.fill();
}

// a building: its footprint in the preset's colour, walls as thick as set, the roof's ridge dashed, storeys and ruin written on it
function drawBuilding(s) {
  if (s.pts.length < 2) return;
  const K = BUILDINGS[s.kind] || BUILDINGS.house, o = bset(s);
  pathOf(s.pts, true); ctx.fillStyle = alpha(K.color, 0.85); ctx.fill();
  ctx.lineJoin = 'miter'; ctx.strokeStyle = '#202020'; ctx.lineWidth = Math.max(2, o.thick * view.zoom); ctx.stroke();
  if (o.ruin > 0) { ctx.setLineDash([4, 4]); ctx.strokeStyle = '#e8d8b0'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
  const n = s.pts.length, cx = s.pts.reduce((t, p) => t + p[0], 0) / n, cz = s.pts.reduce((t, p) => t + p[1], 0) / n;
  if (n === 4 && (o.roof === 'gable' || o.roof === 'hip') && o.ruin < 0.35) {
    const e0 = [s.pts[1][0] - s.pts[0][0], s.pts[1][1] - s.pts[0][1]], e1 = [s.pts[2][0] - s.pts[1][0], s.pts[2][1] - s.pts[1][1]];
    const [al, ac] = Math.hypot(...e0) >= Math.hypot(...e1) ? [e0, e1] : [e1, e0], A = Math.hypot(...al) / 2, Cw = Math.hypot(...ac) / 2;
    const ua = [al[0] / (2 * A), al[1] / (2 * A)], ra = o.roof === 'hip' ? Math.max(0, A - Cw) : A;
    const r0 = [cx - ua[0] * ra, cz - ua[1] * ra], r1 = [cx + ua[0] * ra, cz + ua[1] * ra];
    ctx.strokeStyle = '#00000088'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); pathOf([r0, r1]); ctx.stroke();
    if (o.roof === 'hip') for (const p of s.pts) { const r = ((p[0] - cx) * ua[0] + (p[1] - cz) * ua[1]) < 0 ? r0 : r1; pathOf([r, p]); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  const [x, y] = toS(cx, cz);
  ctx.fillStyle = '#000000cc'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(`${o.storeys}F${o.basements > 0 ? ' +' + o.basements + 'B' : ''}${o.ruin > 0 ? ' · ruin' : ''}`, x, y + 4); ctx.textAlign = 'start';
}

function drawPoint(p) {
  const K = POINTS[p.kind] || { color: '#ff00ff' }, size = pointSize(p), [x, y] = toS(p.x, p.z);
  if ((isOpening(p) || p.kind === 'stairs') && p.id !== '_' && looseWhy(p)) {   // off every wall / outside every building: a red ring
    ctx.strokeStyle = '#e07a68'; ctx.lineWidth = 2; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.arc(x, y, Math.max(8, 0.8 * view.zoom), 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.lineWidth = 1.5;
  if (p.kind === 'stairs') {   // the flight from its foot: treads every 0.3 m and an arrow up
    const [ax, az] = axisOf(p), cx = -az, cz = ax, [len, w] = size, h = w / 2;
    pathOf([[p.x + cx * h, p.z + cz * h], [p.x + cx * h + ax * len, p.z + cz * h + az * len], [p.x - cx * h + ax * len, p.z - cz * h + az * len], [p.x - cx * h, p.z - cz * h]], true);
    ctx.fillStyle = alpha(K.color, 0.9); ctx.fill(); ctx.strokeStyle = '#000a'; ctx.stroke();
    ctx.strokeStyle = '#00000055'; ctx.lineWidth = 1;
    for (let d = 0.3; d < len; d += 0.3) { pathOf([[p.x + cx * h + ax * d, p.z + cz * h + az * d], [p.x - cx * h + ax * d, p.z - cz * h + az * d]]); ctx.stroke(); }
    arrow([p.x, p.z], [p.x + ax * len * 0.9, p.z + az * len * 0.9], '#000');
    return;
  }
  if (p.kind === 'model') {   // its footprint to scale (its own X across, Z to the front), a line to the front, its picture when zoomed in, its name
    const r = p.rot || 0, X = [Math.cos(r), -Math.sin(r)], Z = [Math.sin(r), Math.cos(r)], hx = size[0] / 2, hz = size[1] / 2;
    const at = (a, b) => [p.x + X[0] * a + Z[0] * b, p.z + X[1] * a + Z[1] * b];
    pathOf([at(-hx, -hz), at(hx, -hz), at(hx, hz), at(-hx, hz)], true);
    ctx.fillStyle = alpha(models[p.model] ? K.color : '#ff0000', 0.55); ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke();
    { const [fx, fy] = toS(...at(0, hz)); ctx.strokeStyle = '#ffffffaa'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(fx, fy); ctx.stroke(); }
    const im = thumbOf(p.model), px = Math.max(size[0], size[1]) * view.zoom;
    if (im && im.complete && px > 28) ctx.drawImage(im, x - px / 2, y - px / 2, px, px);
    if (view.zoom > 4) { ctx.fillStyle = '#fff'; ctx.font = '10px system-ui'; ctx.fillText(p.model || '(no model)', x - px / 2, y + px / 2 + 11); }
    return;
  }
  if (isOpening(p)) {
    const [ax, az] = axisOf(p), cx = -az, cz = ax, l = size[0] / 2, w = size[1] / 2;
    pathOf([[p.x + ax * l + cx * w, p.z + az * l + cz * w], [p.x - ax * l + cx * w, p.z - az * l + cz * w], [p.x - ax * l - cx * w, p.z - az * l - cz * w], [p.x + ax * l - cx * w, p.z + az * l - cz * w]], true);
    ctx.fillStyle = p.kind === 'window' ? (p.open ? '#e8f4ff' : p.lit ? '#ffe070' : K.color) : p.ajar ? '#c09060' : p.open === false ? '#7a5030' : K.color; ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke();
    if (p.ajar) {   // the panel, hinged at one end, swung most of the way open into the building
      const hx = p.x - ax * l, hz = p.z - az * l, b = buildingAt(p), c = b ? [b.pts.reduce((t, q) => t + q[0], 0) / b.pts.length, b.pts.reduce((t, q) => t + q[1], 0) / b.pts.length] : [p.x + cx, p.z + cz];
      const sg = (c[0] - p.x) * cx + (c[1] - p.z) * cz >= 0 ? 1 : -1, an = 0.8 * 88 * Math.PI / 180, L2 = l * 2;
      const ex = hx + (ax * Math.cos(an) + cx * sg * Math.sin(an)) * L2, ez = hz + (az * Math.cos(an) + cz * sg * Math.sin(an)) * L2;
      ctx.strokeStyle = '#7a5030'; ctx.lineWidth = 3; pathOf([[hx, hz], [ex, ez]]); ctx.stroke(); ctx.lineWidth = 1.5;
    } else if (p.kind === 'door' && p.open === false) {   // a shut door: the way it swings open (swing: in, the default, or out), a dashed quarter circle from its hinge
      const hx = p.x - ax * l, hz = p.z - az * l, b = buildingAt(p), c = b ? [b.pts.reduce((t, q) => t + q[0], 0) / b.pts.length, b.pts.reduce((t, q) => t + q[1], 0) / b.pts.length] : [p.x + cx, p.z + cz];
      const sg = ((c[0] - p.x) * cx + (c[1] - p.z) * cz >= 0 ? 1 : -1) * (p.swing === 'out' ? -1 : 1), L2 = l * 2, arc = [];
      for (let i = 0; i <= 12; i++) { const an = i / 12 * Math.PI / 2; arc.push([hx + (ax * Math.cos(an) + cx * sg * Math.sin(an)) * L2, hz + (az * Math.cos(an) + cz * sg * Math.sin(an)) * L2]); }
      ctx.strokeStyle = p.swing === 'out' ? '#ffb040' : '#c09060'; ctx.setLineDash([4, 3]); pathOf(arc); ctx.stroke(); ctx.setLineDash([]);
      ctx.lineWidth = 2.5; pathOf([[hx, hz], arc[12]]); ctx.stroke(); ctx.lineWidth = 1.5;
    }
    if (p.storey) { ctx.fillStyle = '#000'; ctx.font = 'bold 9px system-ui'; ctx.fillText(p.storey + 'F', x - 5, y + 3); }
    return;
  }
  if (p.kind === 'note') {
    ctx.fillStyle = '#fff'; ctx.font = p.label ? 'bold 13px system-ui' : 'italic 12px system-ui';
    ctx.fillText(p.text || '', x + 5, y + 4); ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); return;
  }
  if (Array.isArray(size)) {
    const [ax, az] = axisOf(p), cx = -az, cz = ax, l = size[0] / 2, w = size[1] / 2;
    pathOf([[p.x + ax * l + cx * w, p.z + az * l + cz * w], [p.x - ax * l + cx * w, p.z - az * l + cz * w], [p.x - ax * l - cx * w, p.z - az * l - cz * w], [p.x + ax * l - cx * w, p.z + az * l - cz * w]], true);
    ctx.fillStyle = alpha(K.color, 0.9); ctx.fill(); ctx.strokeStyle = '#000a'; ctx.stroke();
    const [fx, fy] = toS(p.x + ax * l, p.z + az * l); ctx.strokeStyle = '#ffffffaa'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(fx, fy); ctx.stroke();   // the model's front
  } else {
    const r = Math.max(4, size / 2 * view.zoom);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = alpha(K.color, p.kind === 'crater' ? 0.8 : 0.95); ctx.fill(); ctx.strokeStyle = '#000a'; ctx.stroke();
    if (SQUARE_CRATE.test(p.kind)) { ctx.save(); ctx.translate(x, y); ctx.rotate(-(p.rot || 0)); const h = Math.max(4, size / 2 * view.zoom); ctx.fillStyle = K.color; ctx.fillRect(-h, -h, h * 2, h * 2); ctx.strokeStyle = '#000a'; ctx.strokeRect(-h, -h, h * 2, h * 2); ctx.restore(); }
  }
  if (FACING.has(p.kind)) {
    const [ax, az] = axisOf(p), len = Math.max(14, 1.6 * view.zoom);
    ctx.strokeStyle = K.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ax * len, y + az * len); ctx.stroke();
    if (p.kind === 'enemy' && (p.officer ?? OFFICER_TYPES.includes(p.soldier))) { ctx.strokeStyle = '#ffd040'; ctx.beginPath(); ctx.arc(x, y, Math.max(6, 0.45 * view.zoom), 0, 7); ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui'; ctx.fillText(p.kind === 'spawn' ? 'P' : 'E', x - 3, y + 3.5);
    if (p.kind === 'enemy' && p.storey) { ctx.fillStyle = '#000'; ctx.font = 'bold 9px system-ui'; ctx.fillText(p.storey + 'F', x + 7, y - 5); }   // upstairs (or a basement)
  }
}

// the Logic tab's picked row: the shapes it tests outlined green, the ones it acts on orange
function drawLogicMarks() {
  const M = logicMarks();
  for (const [set, col] of [[M.cond, '#60e070'], [M.act, '#ff9040']]) for (const id of set) {
    const s = byId(id); if (!s) continue;
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    if (s.type === 'point') { const [x, y] = toS(s.x, s.z); ctx.beginPath(); ctx.arc(x, y, Math.max(10, pointRadius(s) * view.zoom + 5), 0, 7); ctx.stroke(); }
    else { pathOf(s.pts, closedShape(s)); ctx.stroke(); }
  }
  ctx.lineWidth = 1;
}
const pointRadius = p => { const z = pointSize(p); return Array.isArray(z) ? Math.max(...z) / 2 : z / 2; };
function drawSelection(s) {
  if (s.type === 'point' && s.kind === 'enemy' && s.route) {   // his logic route, from him: thick, with its arrows
    const r = doc.shapes.find(o => o.kind === 'route' && (o.name === s.route || o.id === s.route));
    if (r) {
      ctx.strokeStyle = '#ff9040'; ctx.lineWidth = 3; ctx.setLineDash([]); pathOf([[s.x, s.z], ...r.pts]); ctx.stroke(); ctx.lineWidth = 1;
      for (let k = 0; k < r.pts.length - 1; k++) arrow(r.pts[k], r.pts[k + 1], '#ffd0a0');
    }
  }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  if (s.type === 'point') { const [x, y] = toS(s.x, s.z); ctx.beginPath(); ctx.arc(x, y, 12, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    if (s.kind !== 'note') { const [hx, hy] = toS(...rotHandle(s)); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(hx, hy); ctx.stroke(); ctx.fillStyle = '#e0b050'; ctx.beginPath(); ctx.arc(hx, hy, 5, 0, 7); ctx.fill(); }
    return; }
  pathOf(s.pts, closedShape(s)); ctx.stroke(); ctx.setLineDash([]);
  const n = s.pts.length, segs = closedShape(s) ? n : n - 1;
  if ((s.type === 'building' || s.kind === 'inner' || s.kind === 'wall' || s.kind === 'customWall') && view.zoom > 3) {   // each wall's length, outside it
    const cx = s.pts.reduce((t, p) => t + p[0], 0) / n, cz = s.pts.reduce((t, p) => t + p[1], 0) / n;
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
    for (let k = 0; k < segs; k++) {
      const a = s.pts[k], b = s.pts[(k + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; if (s.type === 'building' && (mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
      const [x, y] = toS(mx + nx * 0.9, mz + nz * 0.9), t = l.toFixed(1) + ' m', w = ctx.measureText(t).width + 6;
      ctx.fillStyle = '#000c'; ctx.fillRect(x - w / 2, y - 7, w, 13); ctx.fillStyle = '#ffe9a8'; ctx.fillText(t, x, y + 3.5);
    }
    ctx.textAlign = 'start';
  }
  for (let k = 0; k < segs; k++) {   // midpoint handles: drag to add a point
    const a = s.pts[k], b = s.pts[(k + 1) % n], [x, y] = toS((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    ctx.fillStyle = '#ffffff66'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
  }
  s.pts.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); ctx.fillStyle = i === 0 ? '#e0b050' : '#fff'; ctx.strokeStyle = '#000'; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeRect(x - 4, y - 4, 8, 8); });
}

function drawInProgress() {
  const cur = snapPt(mouse.x, mouse.z, { prev: drawing.pts[drawing.pts.length - 1] });
  const pts = drawing.rect && drawing.pts.length === 2 ? rectFrom(...drawing.pts) : [...drawing.pts, cur];
  const tmp = makeShape(drawing.type, drawing.kind, pts);
  tmp.id = '_';
  if (drawing.type === 'area') drawArea(tmp); else if (drawing.type === 'building') drawBuilding(tmp); else drawLine(tmp);
  ctx.strokeStyle = '#fff'; ctx.setLineDash([3, 3]); pathOf(pts, drawing.type !== 'line'); ctx.stroke(); ctx.setLineDash([]);
  for (const p of drawing.pts) { const [x, y] = toS(p[0], p[1]); ctx.fillStyle = '#fff'; ctx.fillRect(x - 3, y - 3, 6, 6); }
}

// ------------------------------------------------------------------ hit testing
function hitHandle(s, x, z) {
  const tol = 7 / view.zoom;
  if (s.type === 'point') { const [hx, hz] = rotHandle(s); return s.kind !== 'note' && Math.hypot(hx - x, hz - z) < tol ? { rot: true } : null; }
  for (let i = s.pts.length - 1; i >= 0; i--) if (Math.hypot(s.pts[i][0] - x, s.pts[i][1] - z) < tol) return { vertex: i };
  const n = s.pts.length, segs = closedShape(s) ? n : n - 1;
  for (let k = 0; k < segs; k++) { const a = s.pts[k], b = s.pts[(k + 1) % n]; if (Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z) < tol) return { insert: k + 1 }; }
  return null;
}
// the handle of the one picked shape under (x, z): a corner, the dot to add one, the turning dot. A point on the add-a-corner dot
// (a door on the middle of a wall) wins over it
function handleAt(x, z) {
  const cur = selected(); if (!cur || more.size) return null;
  const h = hitHandle(cur, x, z);
  return h && h.insert !== undefined && hitAll(x, z).some(s => s.type === 'point') ? null : h;
}
// every shape under (x, z), the one a click picks first: points, then lines, buildings, areas (each kind top-drawn first)
function hitAll(x, z) {
  const sh = doc.shapes, tol = 6 / view.zoom, out = [];
  for (let i = sh.length - 1; i >= 0; i--) {
    const s = sh[i]; if (s.type !== 'point' || !shown(s)) continue;
    const sz = pointSize(s), [ax, az] = axisOf(s), c = s.kind === 'stairs' ? [s.x + ax * sz[0] / 2, s.z + az * sz[0] / 2] : [s.x, s.z];   // stairs: from the middle of the flight
    const r = isOpening(s) ? 0.6 : Array.isArray(sz) ? Math.max(...sz) / 2 : sz / 2;
    if (Math.hypot(c[0] - x, c[1] - z) < Math.max(r, tol)) out.push(s);
  }
  for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s.type !== 'line' || s.pts.length < 2 || !shown(s)) continue; const w = s.width || LINES[s.kind]?.width || 0.3; if (nearestOnLine(x, z, shapeLine(s)).d < Math.max(w / 2, tol)) out.push(s); }
  for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s.type === 'building' && s.pts.length >= 3 && pointInPoly(x, z, s.pts)) out.push(s); }
  for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s.type === 'area' && s.pts.length >= 3 && pointInPoly(x, z, shapeLine(s))) out.push(s); }
  return out;
}
// several shapes under a click: the status line names them, the one picked marked, and how to get to the next
function underHint(hits, id) {
  if (!hits || hits.length < 2) return;
  const names = hits.map(q => (q.id === id ? '▶ ' : '') + (q.name || q.id) + ' ' + (q.kind === 'model' ? q.model : q.kind)).join(' · ');
  status(`${hits.length} shapes here: ${names} — click the same spot again for the next`, '');
}
// what a click at (x, z) takes: the picked shape if it is under the cursor (so it can be dragged out from under others), else the top one
function clickTarget(x, z) {
  const hits = hitAll(x, z), cur = hits.find(s => isPicked(s.id));
  return { hits, s: cur || hits[0] || null };
}
// the shapes wholly inside a box (points: their middle), on the storey shown
const inBox = (b) => doc.shapes.filter(s => shown(s) && verts(s).length && verts(s).every(([x, z]) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1));

// ------------------------------------------------------------------ mouse
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('mousedown', e => {
  readMouse(e);
  if (e.button === 1 || e.button === 2 || spaceDown) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, cx: view.cx, cz: view.cz }; return; }
  if (e.button !== 0 || !doc) return;
  const { x, z } = mouse;
  if (mapPick) {   // the Logic tab's ◎ is waiting for a shape
    const s = hitAll(x, z).find(mapPick.accept);
    if (!s) { status(`That is not ${aWord(mapPick.what)}: click one of those outlined in cyan (Esc cancels)`, 'bad'); return; }
    const m = mapPick; mapPick = null; hover = null; m.on(s); status(`Picked ${s.name || s.id}`, 'good'); panels(); redraw(); return;   // (on commits)
  }
  if (tool === 'building' && rectMode) {   // three clicks: one wall's two ends, then how deep
    if (!drawing) { drawing = { type: 'building', kind: kind.building, pts: [snapPt(x, z)], rect: true }; redraw(); return; }
    if (drawing.pts.length === 1) { const p = snapPt(x, z, { prev: drawing.pts[0] }); if (p[0] !== drawing.pts[0][0] || p[1] !== drawing.pts[0][1]) drawing.pts.push(p); redraw(); return; }
    const pts = rectFrom(...drawing.pts);
    if (Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]) >= 1) { drawing.pts = pts; finishDrawing(); }
    return;
  }
  if (tool === 'area' || tool === 'line' || tool === 'building') {
    const p = snapPt(x, z, { prev: drawing?.pts[drawing.pts.length - 1] });
    if (!drawing) drawing = { type: tool, kind: kind[tool], pts: [], preset: savedOf(tool, savedPick[tool])?.f };   // (a saved kind: its settings too)
    const last = drawing.pts[drawing.pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) drawing.pts.push(p);
    redraw(); return;
  }
  if (tool === 'point') {   // turned as the preview shows (R), except doors and windows, which lie along their wall
    commit(); const s = makeShape('point', kind.point, [snapPt(x, z)]);
    if (placeRot[kind.point] && !isOpening(s)) s.rot = placeRot[kind.point];
    doc.shapes.push(s); pick(s.id);
    const what = s.kind === 'model' ? s.model || 'model' : CAT.point[s.kind]?.label || s.kind, why = looseWhy(s);
    status(why ? `Placed ${what} ${s.id}, but ${why}: move it (or Ctrl+Z)` : `Placed ${what} ${s.id}: click again for another, Esc or V to stop`, why ? 'bad' : 'good'); panels(); redraw(); return;
  }
  // select tool: the handles of the one picked shape first
  const cur = selected(), h = !e.ctrlKey && handleAt(x, z);
  if (h && h.vertex !== undefined && e.altKey) {
    if (cur.pts.length > MIN[cur.type]) { commit(); cur.pts.splice(h.vertex, 1); panels(); redraw(); }
    return;
  }
  if (h && h.vertex !== undefined) { drag = { mode: 'vertex', id: cur.id, i: h.vertex, fresh: true }; return; }
  if (h && h.insert !== undefined) { commit(); cur.pts.splice(h.insert, 0, snapPt(x, z)); drag = { mode: 'vertex', id: cur.id, i: h.insert, fresh: false }; panels(); redraw(); return; }
  if (h && h.rot) { drag = { mode: 'rot', id: cur.id, fresh: true }; return; }
  const { hits, s } = clickTarget(x, z);
  if (e.ctrlKey && s && s.type !== 'area') { pick(s.id, true); panels(); redraw(); return; }   // Ctrl+click: in or out of the selection
  // empty ground, or an area not picked (areas lie under everything): drag a box to pick what it covers; a click picks the area
  if (!s || (s.type === 'area' && !isPicked(s.id))) { drag = { mode: 'box', start: [x, z], sx: mouse.sx, sy: mouse.sy, add: e.ctrlKey, area: s?.id, hits }; return; }
  const was = isPicked(s.id);
  if (!was) pick(s.id);
  drag = { mode: 'move', id: s.id, start: [x, z], sx: mouse.sx, sy: mouse.sy, orig: JSON.parse(JSON.stringify(verts(s))), fresh: true, hits, was };
  // its parts move with it (riders): a building's doors, windows, stairs, inner walls and what stands in it; models standing on a model.
  // The other picked shapes and their parts move too
  const riders = groupOf(s).slice(1), others = new Set(picked().filter(p => p !== s).flatMap(groupOf));
  for (const r of riders) others.delete(r); others.delete(s);
  drag.attached = [...riders.map(p => ({ p, rider: true })), ...[...others].map(p => ({ p }))].map(a => ({ ...a, orig: JSON.parse(JSON.stringify(verts(a.p))) }));
  // a model standing on the floor or on another model keeps standing on whatever is under it as it moves
  // (on its storey's floor: upstairs that floor's height, which follows it into another building)
  if (s.type === 'point') Object.assign(drag, { st: storeyOf(s), y0: s.y || 0, f0: floorAt(s.x, s.z, storeyOf(s)) });
  if (stackBox(s)) drag.rest = Math.abs((s.y || 0) - Math.max(drag.f0, topAt(s.x, s.z, drag.attached.map(a => a.p).concat(s), drag.st))) < 0.05;
  panels(); redraw();
});
addEventListener('mousemove', e => {
  readMouse(e);
  if (drag) {
    if (drag.mode === 'pan') { view.cx = drag.cx - (e.clientX - drag.sx) / view.zoom; view.cz = drag.cz - (e.clientY - drag.sy) / view.zoom; redraw(); return; }
    if (drag.mode === 'box') { drag.end = [mouse.x, mouse.z]; redraw(); return; }
    const s = byId(drag.id); if (!s) return;
    if (drag.fresh) { commit(); drag.fresh = false; }
    if (drag.mode === 'vertex') s.pts[drag.i] = snapPt(mouse.x, mouse.z, { skip: s.id });
    else if (drag.mode === 'rot') {
      const dx = mouse.x - s.x, dz = mouse.z - s.z;
      let r = FACING.has(s.kind) ? Math.atan2(dx, dz) : Math.atan2(-dz, dx);
      if (!mouse.shift) r = Math.round(r / (Math.PI / 12)) * Math.PI / 12;
      s.rot = r2(r * 1000) / 1000;
    } else if (drag.mode === 'move') {
      let dx = mouse.x - drag.start[0], dz = mouse.z - drag.start[1];
      if ($('snap').checked && !mouse.shift) { dx = Math.round(dx / step()) * step(); dz = Math.round(dz / step()) * step(); }
      if (s.type === 'point') { s.x = r2(drag.orig[0][0] + dx); s.z = r2(drag.orig[0][1] + dz); if (isOpening(s)) snapDoor(s); }
      else s.pts = drag.orig.map(p => [r2(p[0] + dx), r2(p[1] + dz)]);
      for (const a of drag.attached || []) { if (a.p.type === 'point') { a.p.x = r2(a.orig[0][0] + dx); a.p.z = r2(a.orig[0][1] + dz); } else a.p.pts = a.orig.map(p => [r2(p[0] + dx), r2(p[1] + dz)]); }
      if (drag.rest) {   // onto what is under it now (its riders go up or down with it)
        const was = s.y || 0, top = Math.max(floorAt(s.x, s.z, drag.st), topAt(s.x, s.z, drag.attached.map(a => a.p).concat(s), drag.st));
        s.y = top > 0 ? r2(top) : undefined;
        for (const a of drag.attached) if (a.rider && stackBox(a.p)) a.p.y = r2((a.p.y || 0) + (s.y || 0) - was) || undefined;
      } else if (s.type === 'point' && drag.st && onStorey(s) && !STOREY_KINDS.has(s.kind)) s.y = r2(drag.y0 - drag.f0 + floorAt(s.x, s.z, drag.st)) || undefined;   // a prop upstairs keeps to its floor
      const n = 1 + (drag.attached || []).length;
      $('measure').textContent = `Moved ${r2(dx)}, ${r2(dz)} m (${Math.hypot(dx, dz).toFixed(2)} m)${n > 1 ? ` · ${n} shapes` : ''}`;
    }
    panels(true); redraw(); return;
  }
  // the Select tool shows what a click would take: outlined, and the cursor says what dragging does
  if (mapPick && doc) { const t = e.target === cv && hitAll(mouse.x, mouse.z).find(mapPick.accept); const id = t ? t.id : null; if (id !== hover) { hover = id; redraw(); } cv.style.cursor = id ? 'pointer' : 'not-allowed'; return; }
  if (tool === 'select' && doc && !drawing) {
    const over = e.target === cv, h = over && handleAt(mouse.x, mouse.z), t = over ? clickTarget(mouse.x, mouse.z).s : null;
    const id = t && !(t.type === 'area' && !isPicked(t.id)) ? t.id : null;
    if (id !== hover) { hover = id; redraw(); }
    if (!spaceDown) cv.style.cursor = h ? (h.insert !== undefined ? 'copy' : 'grab') : id && isPicked(id) ? 'move' : id ? 'pointer' : '';
  }
  if (drawing || tool !== 'select') redraw();
});
addEventListener('mouseup', () => {
  const d = drag; drag = null;
  if (!d) return;
  if (d.mode === 'box') {   // a box: what it covers (Ctrl: added); a click: the area under it, or nothing
    const small = !d.end || Math.hypot(mouse.sx - d.sx, mouse.sy - d.sy) < 4;
    // (an area: a click on the same spot again picks the next shape under it, each in turn)
    if (small) { if (d.area) { pick(d.area, d.add); lastClick = { sx: d.sx, sy: d.sy, id: d.area }; underHint(d.hits, d.area); } else if (!d.add) pick(null); }
    else {
      const got = inBox({ x0: Math.min(d.start[0], d.end[0]), x1: Math.max(d.start[0], d.end[0]), z0: Math.min(d.start[1], d.end[1]), z1: Math.max(d.start[1], d.end[1]) });
      if (!d.add) pick(null);
      for (const s of got) if (!isPicked(s.id)) pick(s.id, true);
      status(got.length ? `Picked ${got.length} shape(s): drag one to move them all, arrows nudge, Del deletes, Ctrl+D duplicates` : 'Nothing wholly inside the box', got.length ? 'good' : '');
    }
    panels(); redraw(); return;
  }
  if (d.mode === 'move' && d.fresh) {   // a click without moving: of several picked, just this one; clicked again on the same spot, the next one under it
    const again = lastClick && lastClick.id === d.id && Math.hypot(lastClick.sx - d.sx, lastClick.sy - d.sy) < 5;
    if (more.size) pick(d.id);
    else if (d.was && again && d.hits.length > 1) { const i = d.hits.findIndex(s => s.id === d.id); pick(d.hits[(i + 1) % d.hits.length].id); hover = sel; underHint(d.hits, sel); }
    else underHint(d.hits, d.id);
    lastClick = { sx: d.sx, sy: d.sy, id: sel };
    panels(); redraw(); return;
  }
  lastClick = null;
  if (!d.fresh && d.mode === 'move') {
    const s = byId(d.id), why = s && looseWhy(s); if (why) status(`${s.id}: ${why}`, 'bad');
    // areas moved go on top of the others (drawn last: over them in the editor and in the game), so one can be laid on another
    const moved = [s, ...(d.attached || []).map(a => a.p)].filter(q => q && q.type === 'area');
    if (moved.length) { doc.shapes = [...doc.shapes.filter(q => !moved.includes(q)), ...doc.shapes.filter(q => moved.includes(q))]; redraw(); }
  }
  if (!d.fresh && d.mode !== 'pan') panels();
});
cv.addEventListener('mouseleave', () => { if (hover) { hover = null; redraw(); } mouse.out = true; redraw(); });
cv.addEventListener('mouseenter', () => { mouse.out = false; });
cv.addEventListener('dblclick', () => { if (drawing && !drawing.rect) finishDrawing(); });
cv.addEventListener('wheel', e => {
  e.preventDefault(); readMouse(e);
  const f = Math.exp(-e.deltaY * 0.0015), z0 = view.zoom; view.zoom = Math.max(0.3, Math.min(80, view.zoom * f));
  const [x, z] = [mouse.x, mouse.z]; view.cx = x - (x - view.cx) * z0 / view.zoom; view.cz = z - (z - view.cz) * z0 / view.zoom;
  redraw(); footer();
}, { passive: false });
function readMouse(e) {
  const r = cv.getBoundingClientRect(); mouse.sx = e.clientX - r.left; mouse.sy = e.clientY - r.top; mouse.shift = e.shiftKey; mouse.ctrl = e.ctrlKey;
  [mouse.x, mouse.z] = toW(mouse.sx, mouse.sy); footer();
}

function finishDrawing() {
  const d = drawing; drawing = null;
  if (!d) return;
  const pts = d.pts.filter((p, i) => !i || p[0] !== d.pts[i - 1][0] || p[1] !== d.pts[i - 1][1]);
  const old = d.replace && byId(d.replace);   // extending a soldier's patrol (soldier panel): the route gets the new points
  if (pts.length >= MIN[d.type] && old) { commit(); old.pts = pts; pick(d.back || old.id); }
  else if (pts.length >= MIN[d.type]) {
    commit(); const s = makeShape(d.type, d.kind, pts); if (d.preset) Object.assign(s, JSON.parse(JSON.stringify(d.preset))); doc.shapes.push(s); pick(d.back || s.id); if (d.done) d.done(s);
    status(`Drew ${CAT[d.type][d.kind]?.label || d.kind} ${s.id}` + (d.back ? '' : `: draw another, or Esc / V for Select`), 'good');
  }
  else status(`Not drawn: a ${d.type} needs ${MIN[d.type]} points or more`, 'bad');
  if (d.back || d.ret) setTool('select');
  panels(); redraw();
}

// ------------------------------------------------------------------ keys
addEventListener('keydown', e => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'range';
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 's') { e.preventDefault(); save(); return; }
  if (typing) return;
  mouse.shift = e.shiftKey; mouse.ctrl = e.ctrlKey;
  if (e.ctrlKey && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (e.ctrlKey && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey && k === 'd') { e.preventDefault(); duplicate(); return; }
  if (e.ctrlKey && k === 'c') { e.preventDefault(); e.shiftKey ? copyStyle() : copyShapes(); return; }
  if (e.ctrlKey && k === 'v') { e.preventDefault(); e.shiftKey ? pasteStyle(false) : pasteShapes(); return; }
  if (e.ctrlKey) return;
  if (k === 't') { setTestStart(e.shiftKey); return; }
  if (k === ' ') { spaceDown = true; cv.style.cursor = 'grab'; e.preventDefault(); return; }
  // Esc: drop the shape being drawn, else back to the Select tool, else let go of the selection
  if (k === 'escape' && mapPick) { mapPick = null; hover = null; cv.style.cursor = ''; status('Picking on the map cancelled'); redraw(); return; }
  if (k === 'escape') { if (drawing) drawing = null; else if (tool !== 'select') setTool('select'); else pick(null); panels(); redraw(); return; }
  if (k === 'enter') { if (!drawing?.rect) finishDrawing(); return; }
  if (k === 'backspace' && drawing) { drawing.pts.pop(); if (!drawing.pts.length) drawing = null; redraw(); return; }
  if ((k === 'delete' || k === 'backspace') && sel) { removeSelected(); return; }
  if (k.startsWith('arrow') && sel) {   // nudge the picked shapes (and their parts) one grid step; Shift: 0.1 m
    e.preventDefault();
    const d = e.shiftKey ? 0.1 : step(), dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, dz = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0;
    if (!nudgeT) commit(); clearTimeout(nudgeT); nudgeT = setTimeout(() => { nudgeT = 0; }, 600);   // a run of presses is one undo
    const list = [...new Set(picked().flatMap(groupOf))];
    for (const s of list) { if (s.type === 'point') { s.x = r2(s.x + dx); s.z = r2(s.z + dz); } else s.pts = s.pts.map(p => [r2(p[0] + dx), r2(p[1] + dz)]); }
    for (const s of picked()) if (isOpening(s)) snapDoor(s);
    status(`Nudged ${list.length} shape(s) ${d} m`); panels(true); redraw(); return;
  }
  if (k === 'v') setTool('select'); else if (k === 'a') setTool('area'); else if (k === 'l') setTool('line'); else if (k === 'p') setTool('point'); else if (k === 'b') setTool('building');
  else if (k === 'f') { if (e.shiftKey || !sel) fit(); else frame(picked()); }
  else if (k === 'r') {   // turn 15° (Shift: back): the picked points, or with the Point tool the next point placed
    const turn = r => r2(((r || 0) + (e.shiftKey ? -1 : 1) * Math.PI / 12) * 1000) / 1000;
    if (tool === 'point') { placeRot[kind.point] = turn(placeRot[kind.point]); status(`Next ${CAT.point[kind.point]?.label || kind.point}: turned ${deg(placeRot[kind.point])}°`); redraw(); return; }
    const pts = picked().filter(s => s.type === 'point' && !isOpening(s)); if (!pts.length) return;
    commit(); for (const s of pts) s.rot = turn(s.rot); panels(); redraw();
  }
  else if (k === '[' || k === ']') reorder(k === ']' ? 1 : -1);
});
addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; cv.style.cursor = ''; } mouse.shift = e.shiftKey; mouse.ctrl = e.ctrlKey; });

let nudgeT = 0;
// Delete: the picked shapes; a building takes its doors, windows, stairs and inner walls (the props in it stay)
function removeSelected() {
  const list = picked(); if (!list.length) return;
  const gone = new Set(list.map(s => s.id));
  for (const b of list) if (b.type === 'building') for (const p of partsOf(b)) if (isOpening(p) || p.kind === 'stairs' || p.kind === 'inner') gone.add(p.id);
  commit(); doc.shapes = doc.shapes.filter(s => !gone.has(s.id)); pick(null);
  status(`Deleted ${gone.size} shape(s)` + (gone.size > list.length ? ` (with ${gone.size - list.length} door(s), window(s), stairs and inner walls)` : '') + ' · Ctrl+Z brings them back');
  panels(); redraw();
}
// the view moved and zoomed to show these shapes
function frame(list) {
  if (!list.length) return;
  const B = bboxOf(list), w = Math.max(4, B.x1 - B.x0), h = Math.max(4, B.z1 - B.z0);
  view.cx = (B.x0 + B.x1) / 2; view.cz = (B.z0 + B.z1) / 2; view.zoom = Math.max(0.3, Math.min(40, W() / (w * 1.6), H() / (h * 1.6)));
  redraw(); footer();
}

// a building's parts: the doors and windows on its walls, and its stairs, inner walls and the points standing in it (not the player
// start). They move, duplicate and copy with it.
function partsOf(b) {
  if (b.type !== 'building' || b.pts.length < 3) return [];
  const line = [...b.pts, b.pts[0]], inOrOn = (x, z) => pointInPoly(x, z, b.pts) || nearestOnLine(x, z, line).d < 0.3;
  return doc.shapes.filter(p => p !== b && p.kind !== 'spawn' && (p.type === 'point' ? inOrOn(p.x, p.z) : p.kind === 'inner' && p.pts.every(q => inOrOn(q[0], q[1]))));
}
// the building a point is on or in (doors and windows: the one whose wall it sits on)
const buildingAt = p => buildings().find(b => pointInPoly(p.x, p.z, b.pts) || nearestOnLine(p.x, p.z, [...b.pts, b.pts[0]]).d < 0.3);
// models and crates standing on model or crate m (their middle over its footprint, their foot at its top), which ride along when it moves
function restingOn(m) {
  const b = stackBox(m); if (!b) return [];
  const top = (m.y || 0) + b[1], c = Math.cos(m.rot || 0), sn = Math.sin(m.rot || 0);
  return doc.shapes.filter(p => p !== m && stackBox(p) && Math.abs((p.y || 0) - top) < 0.05 && (() => {
    const dx = p.x - m.x, dz = p.z - m.z, lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    return Math.abs(lx) <= b[0] / 2 && Math.abs(lz) <= b[2] / 2;
  })());
}
// shapes copied with their parts, shifted dx dz, with new ids (pushed in order, so each new id follows the last)
function cloneShapes(list, dx, dz) {
  const out = [];
  for (const s of list) {
    const c = JSON.parse(JSON.stringify(s)); c.id = newId();
    if (c.type === 'point') { c.x = r2(c.x + dx); c.z = r2(c.z + dz); } else c.pts = c.pts.map(p => [r2(p[0] + dx), r2(p[1] + dz)]);
    doc.shapes.push(c); out.push(c);
  }
  return out;
}
const groupOf = s => [s, ...partsOf(s), ...restingOn(s)];   // (models and crates: what stands on it)
const bboxOf = list => { const v = list.flatMap(verts); return { x0: Math.min(...v.map(p => p[0])), x1: Math.max(...v.map(p => p[0])), z0: Math.min(...v.map(p => p[1])), z1: Math.max(...v.map(p => p[1])) }; };
// Ctrl+D: a copy beside it (a building with its doors, windows, stairs, inner walls and what stands in it, one width and 2 m to the east)
// the picked shapes and their parts, each once, the picked ones first
// a soldier's patrol: the patrol line starting within 2 m of him (as world/layout/data.js reads it; not with a route of his own).
// It is copied with him, so the copy walks the same pattern from his own spot; a route (where he goes) is a name and stays as it is
const patrolOf = s => (s.type === 'point' && s.kind === 'enemy' && !s.route
  ? doc.shapes.filter(p => p.type === 'line' && p.kind === 'patrol' && p.pts.length >= 2 && Math.hypot(p.pts[0][0] - s.x, p.pts[0][1] - s.z) < 2).slice(0, 1) : []);
const pickedGroups = () => [...new Set([...picked(), ...picked().flatMap(s => [...groupOf(s), ...patrolOf(s)])])];
// copies of soldiers keep their part in the mission logic (only in their own level): one with a name shares it with the copy, so
// killed / spawn / goto / show that name cover the copy too. One the logic calls by its id gets a name, shared with the copy, and the
// logic follows from the id to the name. src: the copied shapes as they were (ids of the originals), made: their copies, in order.
// What was shared, for the status line
function shareLogic(src, made) {
  const out = [];
  src.forEach((o, i) => {
    const c = made[i], orig = byId(o.id);
    if (!c || !orig || orig.type !== 'point' || orig.kind !== 'enemy') return;
    if (!orig.name) {
      const base = (orig.soldier || 'soldier').replace(/[^\w-]/g, '') || 'soldier', used = n => doc.shapes.some(s => s.name === n || s.id === n);
      let n = 1; while (used(base + n)) n++;
      if (!renameRefs(doc, orig.id, base + n, 'shape')) { delete c.name; return; }   // no logic uses him: nothing to share
      orig.name = base + n;
    }
    c.name = orig.name; out.push(orig.name);
  });
  const names = [...new Set(out)];
  return names.length ? `; shares the name ${names.join(', ')} with the original, so the logic that uses ${names.length > 1 ? 'them' : 'it'} covers the copy too` : '';
}
// the copies are picked afterwards (the ones made of picked shapes, not their parts)
function pickMade(made, n) { pick(made[0].id); for (const c of made.slice(1, n)) pick(c.id, true); }
function duplicate() {
  const tops = picked(); if (!tops.length) return;
  commit();
  const list = pickedGroups(), B = bboxOf(tops), st = step(), wide = tops.length > 1 || tops[0].type === 'building';
  const dx = wide ? Math.ceil((B.x1 - B.x0 + 2) / st) * st : 2, dz = wide ? 0 : 2;
  const src = JSON.parse(JSON.stringify(list)), made = cloneShapes(list, dx, dz), shared = shareLogic(src, made);
  pickMade(made, tops.length);
  status(`Duplicated ${tops.length > 1 ? tops.length + ' shapes' : tops[0].id + ' as ' + made[0].id}` + (made.length > tops.length ? ` with ${made.length - tops.length} part(s)` : '') + shared, 'good'); panels(); redraw();
}
// Ctrl+C / Ctrl+V: the picked shapes and their parts, kept in this browser (so they can be pasted into another level), pasted with
// their middle at the cursor
function copyShapes() {
  const tops = picked(); if (!tops.length) return;
  const list = pickedGroups(), B = bboxOf(tops);
  try { localStorage.setItem('editor.clip', JSON.stringify({ shapes: list, st: list.map(storeyOf), fl: list.map(s => s.type === 'point' ? floorAt(s.x, s.z, storeyOf(s)) : 0), n: tops.length, level: levelId, cx: (B.x0 + B.x1) / 2, cz: (B.z0 + B.z1) / 2 })); } catch { /* private window */ }
  status(`Copied ${tops.length > 1 ? tops.length + ' shapes' : tops[0].id}` + (list.length > tops.length ? ` with ${list.length - tops.length} part(s)` : '') + ': Ctrl+V pastes at the cursor (in any level)', 'good');
}
function pasteShapes() {
  let clip; try { clip = JSON.parse(localStorage.getItem('editor.clip')); } catch { clip = null; }
  if (!clip?.shapes?.length) { status('Nothing copied yet: select a shape and press Ctrl+C', 'bad'); return; }
  const [x, z] = snapPt(mouse.x, mouse.z);
  const same = clip.level === levelId;
  commit(); const made = cloneShapes(clip.shapes, x - clip.cx, z - clip.cz), shared = same ? shareLogic(clip.shapes, made) : '';
  const up = toStorey(clip, made, same);
  pickMade(made, clip.n || 1); status(`Pasted ${made.length} shape(s)` + (up ? ` on ${storeyName(curStorey())}` : '') + shared, 'good'); panels(); redraw();
}
const storeyName = st => st === 0 ? 'the ground floor' : st < 0 ? 'basement ' + -st : 'storey ' + st;
// pasted with a storey picked at the top (not All storeys): what lands inside a building goes onto that storey's floor (shapes
// copied from several storeys keep their spacing; something that stood on a model or crate keeps its height over its floor, and
// one that stood on the floor sits on a model or crate it is pasted onto). A pasted building brings its own parts as they were.
// clip: what was copied (its shapes, their storeys st and floor heights fl), made: their copies, in order; same: copied in this
// level (an older clip has no st / fl). Returns how many moved
function toStorey(clip, made, same) {
  const cur = curStorey(); if (cur === null || made.some(c => c.type === 'building')) return 0;
  const moves = c => c.type === 'point' ? !FREE_PT.has(c.kind) && (isOpening(c) || !!houseAt(c.x, c.z)) : c.kind === 'inner' && !c.every;
  const pairs = clip.shapes.map((s, i) => [s, made[i], i]).filter(([, c]) => moves(c));
  if (!pairs.length) return 0;
  const was = (s, i) => clip.st?.[i] ?? (same ? storeyOf(s) : s.storey || 0), base = Math.min(...pairs.map(([s, , i]) => was(s, i)));
  for (const [s, c, i] of pairs) {
    const st = cur + was(s, i) - base;
    if (st) c.storey = st; else delete c.storey;
    if (c.type !== 'point' || STOREY_KINDS.has(c.kind)) continue;   // the game puts these on their storey itself
    const b = houseAt(c.x, c.z), H = b ? bset(b).storeyH : 3;
    const rel = (s.y || 0) - (clip.fl?.[i] ?? (same ? floorAt(s.x, s.z, was(s, i)) : was(s, i) * H));   // its height over the floor it stood on
    let y = r2(floorAt(c.x, c.z, st) + rel);
    if (rel < 0.05 && stackBox(c)) y = Math.max(y, r2(topAt(c.x, c.z, made, st)));
    if (y) c.y = y; else delete c.y;
  }
  return pairs.length;
}
// Copy style / Paste style (Ctrl+Shift+C / V): every setting of a shape except where it is (points, corners, turn, height, storey)
// and its text, laid on another shape of the same type (a point: of the same kind), or on all shapes of the target's kind
const STYLE_SKIP = new Set(['id', 'type', 'pts', 'x', 'z', 'rot', 'y', 'storey', 'every', 'text', 'label', 'closed']);
let styleClip = null;
function copyStyle() {
  const s = selected(); if (!s) return;
  styleClip = { type: s.type, kind: s.kind, f: Object.fromEntries(Object.entries(s).filter(([k]) => !STYLE_SKIP.has(k))) };
  status(`Copied the style of ${s.id} (${Object.keys(styleClip.f).filter(k => k !== 'kind').join(', ') || 'its kind'}): Paste style onto another ${s.type === 'point' ? s.kind : s.type}`, 'good'); panels();
}
const styleFits = s => styleClip && s.type === styleClip.type && (s.type !== 'point' || s.kind === styleClip.kind);
function pasteStyle(all) {
  const s = selected(); if (!s || !styleFits(s)) { status(styleClip ? `That style is for a ${styleClip.type === 'point' ? styleClip.kind : styleClip.type}` : 'Copy a style first', 'bad'); return; }
  commit();
  const targets = all ? doc.shapes.filter(t => t.type === s.type && t.kind === s.kind) : [s];
  for (const t of targets) { for (const k of Object.keys(t)) if (!STYLE_SKIP.has(k)) delete t[k]; Object.assign(t, JSON.parse(JSON.stringify(styleClip.f))); }
  status(`Style pasted on ${targets.length} shape(s)`, 'good'); panels(); redraw();
}
// ------------------------------------------------------------------ saved kinds (Save kind…): an area's or a line's kind, settings and
// textures kept under a name in a category of your own (tools/editor/kinds.json, /api/kinds), listed under the kinds to draw more like it.
// The game only sees the shapes drawn with one (their kind and settings). savedKinds[type][category] = [{ name, f: the fields }]
let savedKinds = { area: {}, line: {} };
const savedPick = { area: null, line: null };   // the saved kind being drawn ({ cat, name }), or null: the built-in kind
async function loadKinds() { try { const j = await (await fetch('/api/kinds')).json(); savedKinds = { area: j.area || {}, line: j.line || {} }; } catch { /* an older server: none */ } }
async function storeKinds() {
  try { const r = await fetch('/api/kinds', { method: 'PUT', body: JSON.stringify(savedKinds) }); if (!r.ok) throw new Error((await r.json()).error || r.status); return true; }
  catch (err) { status('Could not save the kinds list: ' + err.message, 'bad'); return false; }
}
const savedOf = (type, p) => (p && savedKinds[type] && (savedKinds[type][p.cat] || []).find(k => k.name === p.name)) || null;
async function saveKind(s) {
  const cats = Object.keys(savedKinds[s.type]);
  const r = await dialog(`Save ${s.type} kind`, [{ key: 'name', label: 'Name', value: '', placeholder: 'e.g. Muddy meadow' }, { key: 'cat', label: 'Category', value: cats[0] || '', placeholder: 'a new name makes a new category' }],
    { text: 'Its kind, settings and textures (not where it is, nor its logic name) go in the kinds list under this category. ' + (cats.length ? 'Categories so far: ' + cats.join(', ') + '.' : 'No categories yet.') });
  if (!r) return;
  const name = (r.name || '').trim(), cat = (r.cat || '').trim();
  if (!name || !cat) { status('A saved kind needs a name and a category', 'bad'); return; }
  const f = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => !STYLE_SKIP.has(k) && k !== 'name' && k !== 'hidden'))));
  const list = savedKinds[s.type][cat] ||= [], i = list.findIndex(k => k.name === name);
  if (i >= 0) list[i] = { name, f }; else list.push({ name, f });
  if (await storeKinds()) status(`Saved ${s.type} kind "${name}" in ${cat}${i >= 0 ? ' (in place of the one of that name)' : ''}: it is under ${s.type === 'area' ? 'Area' : 'Line'} kinds`, 'good');
  kindsPanel(); panels();
}
// under the kinds (area and line tools): the saved ones by category, each with ✕ to delete it, a category's ✕ deleting it and its kinds
function savedKindsList(box) {
  const S = savedKinds[tool], cats = Object.keys(S);
  const head = document.createElement('div'); head.style.cssText = 'margin:12px 0 4px;font-weight:bold'; head.textContent = 'Saved kinds'; box.appendChild(head);
  if (!cats.length) { const n = document.createElement('div'); n.className = 'note'; n.textContent = `None yet: pick ${tool === 'area' ? 'an area' : 'a line'} and press Save kind… on the right.`; box.appendChild(n); return; }
  const x = (title, on) => { const b = btn('✕', e => { e.stopPropagation(); on(); }, title); b.style.cssText = 'padding:0 6px;margin-left:auto'; return b; };
  for (const cat of cats) {
    const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:8px 0 2px;opacity:.85;font-size:.95em';
    const t = document.createElement('span'); t.textContent = '▸ ' + cat;
    row.append(t, x(`Delete the category ${cat} and its kinds`, async () => {
      if (!(await dialog(`Delete the category ${cat}?`, [], { text: `Its ${S[cat].length} saved kind(s) go with it. Shapes already drawn with them stay as they are.`, ok: 'Delete' }))) return;
      delete S[cat]; if (savedPick[tool]?.cat === cat) savedPick[tool] = null;
      if (await storeKinds()) status(`Deleted the category ${cat}`, 'good'); kindsPanel();
    }));
    box.appendChild(row);
    for (const k of S[cat]) {
      const base = CAT[tool][k.f.kind] || {}, on = savedPick[tool]?.cat === cat && savedPick[tool]?.name === k.name;
      const d = document.createElement('div'); d.className = 'kind' + (on ? ' on' : ''); d.style.display = 'flex'; d.style.alignItems = 'center';
      d.innerHTML = `<span class="sw" style="background:${base.color || '#f0f'}"></span><span>${esc(k.name)} <small style="opacity:.6">${esc((base.label || k.f.kind || '').replace(/ \(.*\)$/, ''))}</small></span>`;
      d.onclick = () => { if (!CAT[tool][k.f.kind]) { status(`${k.name}: its kind ${k.f.kind} is gone`, 'bad'); return; } savedPick[tool] = { cat, name: k.name }; kind[tool] = k.f.kind; kindsPanel(); };
      d.appendChild(x(`Delete the saved kind ${k.name}`, async () => {
        S[cat] = S[cat].filter(q => q !== k); if (!S[cat].length) delete S[cat]; if (on) savedPick[tool] = null;
        if (await storeKinds()) status(`Deleted the saved kind ${k.name}`, 'good'); kindsPanel();
      }));
      box.appendChild(d);
    }
  }
}
// Window points every `gap` m along each wall of building b on every storey, skipping doors and windows already there
async function windowsOnWalls(b) {
  const o = bset(b);
  const r = await dialog('Windows on every wall', [
    { key: 'gap', label: 'One window every … m', type: 'number', step: 0.1, value: 3 },
    { key: 'storeys', label: `Storeys (0 = ground floor; e.g. 0,1; blank = all ${o.storeys})`, value: '' },
    { key: 'lit', label: 'Light on', options: ['no', 'yes'], value: 'no' },
  ], { ok: 'Add windows', text: 'Each becomes its own Window point, so you can move, resize or delete it afterwards.' });
  if (!r) return;
  const gap = Math.max(1, +r.gap || 3), sts = r.storeys ? r.storeys.split(/[ ,]+/).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < o.storeys) : [...Array(o.storeys).keys()];
  const n = b.pts.length, have = doc.shapes.filter(p => isOpening(p)), add = [];
  for (let k = 0; k < n; k++) {
    const a = b.pts[k], c = b.pts[(k + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < WINDOW.w + 1.4) continue;
    const m = Math.max(1, Math.round(L / gap));
    for (let i = 0; i < m; i++) {
      const s = L * (i + 0.5) / m, x = a[0] + (c[0] - a[0]) * s / L, z = a[1] + (c[1] - a[1]) * s / L;
      if (s < 0.7 + WINDOW.w / 2 || s > L - 0.7 - WINDOW.w / 2) continue;
      for (const st of sts) {
        if (have.some(p => (p.storey || 0) === st && Math.hypot(p.x - x, p.z - z) < ((p.width || (p.kind === 'door' ? DOOR.width : WINDOW.w)) + WINDOW.w) / 2 + 0.3)) continue;
        const w = { id: '', type: 'point', kind: 'window', x: r2(x), z: r2(z), rot: 0 };
        if (st) w.storey = st;
        if (r.lit === 'yes') w.lit = true;
        add.push(w);
      }
    }
  }
  if (!add.length) { status('No room for more windows on its walls', 'bad'); return; }
  commit();
  for (const w of add) { w.id = newId(); snapDoor(w); doc.shapes.push(w); }
  status(`Added ${add.length} windows`, 'good'); panels(); redraw();
}
function reorder(d) {
  const i = doc.shapes.findIndex(s => s.id === sel), j = d === 'top' ? doc.shapes.length - 1 : d === 'bottom' ? 0 : i + d;
  if (i < 0 || j < 0 || j >= doc.shapes.length || i === j) return;
  commit(); const [s] = doc.shapes.splice(i, 1); doc.shapes.splice(j, 0, s); panels(); redraw();
}

// ------------------------------------------------------------------ panels
function setTool(t) {
  if (drawing && t !== tool) finishDrawing();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  kindsPanel(); redraw();
}
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));

function kindsPanel() {
  const box = $('kinds'); box.innerHTML = '';
  if (tool === 'select') {
    $('kindsTitle').textContent = 'Select';
    $('kindNote').innerHTML = 'Click a shape to pick it (the outline shows what a click takes). Click again on the same spot for the one under it. Drag it to move (a building takes its doors, windows, stairs, inner walls and what stands in it; a model what stands on it, and it stands on whatever is under it); drag a white square to move a point; drag a small dot between points to add one; Alt+click a square to remove it. Drag the gold dot to turn a prop or soldier.'
      + '<br><br><b>Several at once:</b> drag a box on open ground (or over an area not picked), <kbd>Ctrl</kbd>+click to add or drop one, or filter the shape list and Pick all. Drag one to move them all.'
      + '<br><br><kbd>←↑→↓</kbd> nudge a grid step (<kbd>Shift</kbd> 0.1 m) · <kbd>R</kbd> turn 15° · <kbd>F</kbd> zoom to the picked (<kbd>Shift+F</kbd> the level) · <kbd>Esc</kbd> let go. Hold <kbd>Shift</kbd> to move off the grid; <kbd>Ctrl</kbd> while drawing keeps 15° angles.'
      + '<br><br><kbd>Ctrl+D</kbd> duplicate beside it · <kbd>Ctrl+C</kbd> / <kbd>Ctrl+V</kbd> copy, paste at the cursor (any level) · <kbd>Ctrl+Shift+C</kbd> / <kbd>V</kbd> copy, paste style · <kbd>T</kbd> test start at the cursor, <kbd>Shift+T</kbd> turn it · ▶ Play here.';
    return;
  }
  $('kindsTitle').textContent = { area: 'Area kinds', line: 'Line kinds', point: 'Point kinds', building: 'Building presets' }[tool];
  if (tool === 'building') {   // how to draw: a turned rectangle in three clicks, or any shape point by point
    const m = document.createElement('div'); m.className = 'btns'; m.style.margin = '0 0 8px';
    for (const [v, l] of [[true, 'Rectangle'], [false, 'Polygon']]) { const b = btn(l, () => { rectMode = v; drawing = null; kindsPanel(); redraw(); }); b.classList.toggle('on', rectMode === v); m.appendChild(b); }
    box.appendChild(m);
  }
  const inPicker = tool === 'point' && (kind.point === 'model' || POINTS[kind.point]?.prop);   // a built-in prop or an imported model is picked below
  for (const [k, K] of Object.entries(CAT[tool])) {
    if (K.prop) continue;   // built-in props: in the "Models & props" picker
    const d = document.createElement('div'); d.className = 'kind' + ((kind[tool] === k && !savedPick[tool]) || (k === 'model' && inPicker) ? ' on' : '');
    d.innerHTML = `<span class="sw" style="background:${K.color}"></span>${tool === 'point' ? `<img src="/editor/thumbs/${k}.png" alt="" style="width:28px;height:28px;object-fit:contain;margin:-4px 0" onerror="this.remove()">` : ''}${K.label}`;
    d.onclick = () => { kind[tool] = k; savedPick[tool] = null; kindsPanel(); };
    box.appendChild(d);
  }
  if (tool === 'area' || tool === 'line') savedKindsList(box);
  const K = CAT[tool][kind[tool]];
  if (tool === 'building') {
    $('kindNote').textContent = (rectMode ? 'Click one corner, then the next corner along a wall, then click how deep. ' : 'Click the corners; double-click or Enter to finish. ')
      + 'Gable and hip roofs need four corners (other shapes get a flat roof). It starts with no doors or windows: add Door, Window and Stairs points (Point tool) or Windows on every wall, and set storeys, roof, textures and ruin on the right.';
    return;
  }
  if (inPicker) modelPicker(box);
  $('kindNote').textContent = (K.note ? K.note + '. ' : '') + (tool === 'point' ? 'Click to place (the faint one shows where); each click places another. R / Shift+R turn the next one 15°. Doors and windows snap onto the nearest wall. Esc or V: back to Select.' : 'Click to add points; double-click or Enter to finish; Backspace removes the last; Esc cancels (Esc again: back to Select).');
}

function field(label, input) { const r = document.createElement('div'); r.className = 'row'; const s = document.createElement('span'); s.textContent = label; r.append(s, input); return r; }
function num(v, on, o = {}) { const i = document.createElement('input'); i.type = 'number'; i.step = o.step || 0.1; i.value = v ?? ''; if (o.min !== undefined) i.min = o.min; i.onchange = () => { if (i.value === '') return; commit(); on(+i.value); panels(); redraw(); }; return i; }
function check(v, on) { const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!v; i.onchange = () => { commit(); on(i.checked); panels(); redraw(); }; return i; }
function choice(v, opts, on) { const i = document.createElement('select'); for (const [k, l] of opts) { const o = document.createElement('option'); o.value = k; o.textContent = l; i.appendChild(o); } i.value = v; i.onchange = () => { commit(); on(i.value); panels(); redraw(); }; return i; }
function text(v, on) { const i = document.createElement('input'); i.type = 'text'; i.value = v || ''; i.onchange = () => { commit(); on(i.value); panels(); redraw(); }; return i; }
// a range slider: on(value) while dragging (one undo step for the whole drag); shows its value beside it
function slider(v, min, max, step, on, title) {
  const w = document.createElement('span'); w.style.cssText = 'display:flex;gap:6px;align-items:center;flex:1';
  const i = document.createElement('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = v; i.title = title || ''; i.style.flex = '1';
  const o = document.createElement('span'); o.textContent = (+v).toFixed(2); o.style.cssText = 'min-width:32px;text-align:right';
  let dragging = false;
  i.oninput = () => { if (!dragging) { commit(); dragging = true; } on(+i.value); o.textContent = (+i.value).toFixed(2); redraw(); };
  i.onchange = () => { dragging = false; panels(); redraw(); };
  w.append(i, o); return w;
}
function btn(label, on, title) { const b = document.createElement('button'); b.textContent = label; b.title = title || ''; b.onclick = on; return b; }

// in-page dialog: the app's browser pane has no prompt() / confirm() / alert().
// fields: [{ key, label, value, placeholder }] → Promise of { key: text } on OK, null on Cancel / Esc.
// opts: { text, pre (monospace log), ok (OK button label), cancel (false: no Cancel button), onInput(inputs, changed input) }
function dialog(title, fields = [], opts = {}) {
  return new Promise(done => {
    const wrap = document.createElement('div'); wrap.id = 'modal';
    const f = document.createElement('form'), h = document.createElement('h3'); h.textContent = title; f.appendChild(h);
    if (opts.text) { const p = document.createElement('p'); p.className = 'note'; p.style.margin = '0'; p.textContent = opts.text; f.appendChild(p); }
    if (opts.pre) { const p = document.createElement('pre'); p.textContent = opts.pre; f.appendChild(p); }
    const ins = {};
    for (const d of fields) {
      const l = document.createElement('label'), i = document.createElement(d.options ? 'select' : 'input');
      if (d.options) { for (const o of d.options) i.add(new Option(o, o)); i.value = d.value || d.options[0]; } else { i.type = d.type || 'text'; i.value = d.value ?? ''; i.placeholder = d.placeholder || ''; i.spellcheck = false; if (d.step) i.step = d.step; }
      if (d.list) {   // suggestions while typing: [value, label]
        const dl = document.createElement('datalist'); dl.id = 'dl_' + d.key; for (const [v, t] of d.list) dl.appendChild(new Option(t || v, v)); f.appendChild(dl); i.setAttribute('list', dl.id);
      }
      l.append(d.label, i); f.appendChild(l); ins[d.key] = i;
    }
    if (opts.onInput) f.oninput = e => opts.onInput(ins, e.target);
    const bs = document.createElement('div'); bs.className = 'btns';
    const close = v => { wrap.remove(); removeEventListener('keydown', esc, true); done(v); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(null); } };
    if (opts.cancel !== false) { const c = btn('Cancel', () => close(null)); c.type = 'button'; bs.appendChild(c); }
    const ok = document.createElement('button'); ok.type = 'submit'; ok.textContent = opts.ok || 'OK'; bs.appendChild(ok); f.appendChild(bs);
    f.onsubmit = e => { e.preventDefault(); close(Object.fromEntries(Object.entries(ins).map(([k, i]) => [k, i.value.trim()]))); };
    wrap.onmousedown = e => { if (e.target === wrap) close(null); };
    addEventListener('keydown', esc, true);
    wrap.appendChild(f); document.body.appendChild(wrap);
    (Object.values(ins)[0] || ok).focus();
  });
}
const notice = (title, text, pre) => dialog(title, [], { text, pre, cancel: false });
const ask = async (title, text, ok = 'OK') => !!(await dialog(title, [], { text, ok }));
const deg = r => Math.round((r || 0) * 180 / Math.PI * 10) / 10;

// the right panel's tab: 'shape' (the level or the picked shape, and the shape list) or 'logic' (objectives and rules: ./logic.js)
let rightTab = 'shape';
function setTab(t) { rightTab = t; $('app').classList.toggle('wide', t === 'logic'); $('tabShape').classList.toggle('on', t === 'shape'); $('tabLogic').classList.toggle('on', t === 'logic'); if (t !== 'logic') clearMarks(); panels(); redraw(); }
$('tabShape').onclick = () => setTab('shape'); $('tabLogic').onclick = () => setTab('logic');
const aWord = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;   // "a soldier", "an objective"
const noteP = (P, t) => { const n = document.createElement('p'); n.className = 'note'; n.textContent = t; P.appendChild(n); };
// what ./logic.js may use of the editor
const E = {
  doc: () => doc, levelId: () => levelId, commit: () => commit(), panels: () => panels(), redraw: () => redraw(), models: () => models, tab: t => setTab(t),
  select: id => { const s = byId(id); if (!s) return; pick(id); centre(s); redraw(); },
  selected: () => (more.size ? null : selected()),
  pickOnMap: (accept, on, what) => {
    const n = doc.shapes.filter(s => accept(s) && shown(s)).length;
    mapPick = { accept, on, what }; hover = null;
    status(`Click ${aWord(what)} on the map (${n} outlined in cyan) · Esc cancels`, 'good'); redraw();
  },
  status: (t, c) => status(t, c),
  // a new shape (gets a fresh id), picked: the MG point's Add gunner
  add: s => { commit(); s.id = newId(); doc.shapes.push(s); pick(s.id); redraw(); panels(); return s; },
  field: (l, i) => field(l, i), num: (v, on, o) => num(v, on, o), check: (v, on) => check(v, on), choice: (v, o, on) => choice(v, o, on), text: (v, on) => text(v, on), btn: (l, on, t) => btn(l, on, t), note: noteP,
  // draw a line of this kind from pts (the soldier panel's Draw route); done(shape) once it is made
  startLine: (k, pts, done) => { const back = sel; setTool('line'); kind.line = k; drawing = { type: 'line', kind: k, pts, back, done }; kindsPanel(); redraw(); },
  // an area of kind k drawn now (the Logic tab's Draw beside a zone): click its corners, double-click or Enter; done(the new area), then Select again
  startArea: (k, done) => { setTool('area'); kind.area = k; drawing = { type: 'area', kind: k, pts: [], ret: true, done }; kindsPanel(); redraw(); status('Click the corners of the zone; double-click or Enter to finish, Esc cancels'); },
};
// the right panel rebuilt; it goes back to the top when another shape (or the level, or the Logic tab) is picked and keeps its place otherwise
let panelKey = null;
function panels(light) {
  const R = $('right'), t = R.scrollTop;
  const key = rightTab === 'logic' ? 'logic' : (sel || '') + '|' + [...more].join(',');
  panelsBody(light);
  afterButton(E);   // objectives / rules may have come or gone (Logic tab)
  R.scrollTop = key === panelKey ? t : 0;
  panelKey = key;
}
function panelsBody(light) {
  const P = $('props');
  if (light && document.activeElement && P.contains(document.activeElement)) return;
  P.innerHTML = '';
  $('listBox').style.display = rightTab === 'logic' ? 'none' : '';
  if (rightTab === 'logic') { logicPanel(P, E); return; }
  const s = selected();
  const h = t => { const e = document.createElement('h3'); e.textContent = t; P.appendChild(e); };
  if (s && more.size) { groupPanel(P, h); listPanel(); return; }
  if (!s) {
    h('Level');
    if (!doc) return;
    const kinds = Object.entries(AREAS).filter(([k, K]) => !['forest', 'water', 'field', 'hill'].includes(k) && !K.logic).map(([k, K]) => [k, K.label]);   // a ground the whole level can be
    P.appendChild(field('Ground', choice(doc.ground, [...kinds, ...groundMats().filter(([k]) => !kinds.some(([a]) => AREAS[a].mat === k))], v => { doc.ground = v; })));
    const skies = Object.entries(models).filter(([, m]) => m.cat === 'sky').map(([n]) => [n, n]);   // imported models of category sky
    P.appendChild(field('Sky', choice(doc.sky || '', [['', 'Night sky (default)'], ...skies, ...(doc.sky && !models[doc.sky] ? [[doc.sky, doc.sky + ' (missing)']] : [])], v => { if (v) doc.sky = v; else delete doc.sky; })));
    for (const k of ['x0', 'x1', 'z0', 'z1']) P.appendChild(field('Bounds ' + k, num(doc.bounds[k], v => { doc.bounds[k] = v; }, { step: 1 })));
    const n = document.createElement('p'); n.className = 'note';
    n.textContent = 'Bounds: how far the player may go (dashed gold box). Close the edges with forest areas, walls or water. Needs one Player start point.';
    P.appendChild(n);
    // the test start: kept in this browser, not in the level; ▶ Play here starts the game there
    h('Test start');
    const T = testStart();
    if (T) {
      const upd = (k, v) => { const t = testStart(); t[k] = v; saveTestStart(t); redraw(); };
      P.appendChild(field('x', numNoUndo(T.x, v => upd('x', v))));
      P.appendChild(field('z', numNoUndo(T.z, v => upd('z', v))));
      P.appendChild(field('Facing °', numNoUndo(deg(T.rot), v => upd('rot', Math.round(v * Math.PI / 180 * 1000) / 1000), 15)));
      P.appendChild(field('Height y', numNoUndo(T.y || 0, v => upd('y', v), 0.1)));
    }
    const tn = document.createElement('p'); tn.className = 'note';
    tn.textContent = (T ? '' : 'None yet. ') + 'Press T to put it at the cursor (on the storey picked at the top, if inside a building), Shift+T to turn it to face the cursor. ▶ Play here saves and starts the game there (paused: click to play); dying starts you there again. Only in this browser, not saved in the level.';
    P.appendChild(tn);
    const tb = document.createElement('div'); tb.className = 'btns';
    tb.appendChild(btn('▶ Play here', playHere));
    if (T) tb.appendChild(btn('Clear', () => { saveTestStart(null); panels(); redraw(); }));
    P.appendChild(tb);
    afterPanel(P, E);
  } else {
    const K = CAT[s.type][s.kind] || {};
    h(`${s.type} · ${s.id}`);
    P.appendChild(field('Kind', choice(s.kind, Object.entries(CAT[s.type]).map(([k, KK]) => [k, KK.label]), v => { s.kind = v; if (s.type === 'line' && LINES[v].width) s.width = LINES[v].width; })));
    {   // its name for the level logic (several shapes, one name: a group); the names used so far in a list
      const nm = text(s.name, v => {
        v = v.trim(); const was = s.name;
        if (v && !/^[A-Za-z][\w-]{0,31}$/.test(v)) { status(`Not a name: "${v}". A name is letters, digits, _ or -, starting with a letter (no spaces)`, 'bad'); return; }
        if (v && doc.shapes.some(o => o !== s && o.id === v)) { status(`Not a name: ${v} is the id of another shape (ids are each one thing only)`, 'bad'); panels(); return; }
        if (v) s.name = v; else delete s.name;
        // the last shape with the old name: the mission logic that used it follows (to its id when the name is cleared)
        if (was && was !== v && !doc.shapes.some(o => o.name === was)) { const to = v || s.id, n = renameRefs(doc, was, to, 'shape'); if (n) status(`Renamed ${was} to ${to} in ${n} place(s) of the mission logic`, 'good'); }
      }), dl = document.createElement('datalist');
      dl.id = 'names'; for (const n of [...new Set(doc.shapes.map(o => o.name).filter(Boolean))]) { const o = document.createElement('option'); o.value = n; dl.appendChild(o); }
      nm.setAttribute('list', 'names'); nm.placeholder = '(none: the logic uses ' + s.id + ')';
      const f = field('Name', nm); f.title = 'What the level logic calls it (Logic tab): letters, digits, _ or -. Shapes with one name are a group'; f.appendChild(dl); P.appendChild(f);
    }
    if (s.type === 'building') {
      const o = bset(s), set = k => v => { s[k] = v; };
      P.appendChild(field('Storeys', num(o.storeys, v => { s.storeys = Math.max(1, Math.round(v)); }, { step: 1, min: 1 })));
      P.appendChild(field('Basements', num(o.basements, v => { s.basements = Math.max(0, Math.round(v)); }, { step: 1, min: 0 })));
      {   // storeys built without a floor: the storey below runs up through them (a hangar or hall); the roof stays over the top storey
        const nf = text((s.noFloor || []).join(', '), v => {
          const l = [...new Set(v.split(/[ ,]+/).filter(Boolean).map(Number).filter(n => Number.isInteger(n) && n >= -o.basements && n < o.storeys))].sort((a, b) => a - b);
          if (l.length) s.noFloor = l; else delete s.noFloor;
        });
        nf.placeholder = 'e.g. 1, 2';
        const f = field('No floor on', nf); f.title = 'Storeys left without a floor, e.g. 1, 2: the storeys below run up through them into one tall room (a hangar). 0 = bare ground inside. The roof stays on top of the last storey'; P.appendChild(f);
      }
      P.appendChild(field('Storey m', num(o.storeyH, set('storeyH'), { step: 0.1, min: 2.2 })));
      // textures: 🖼 picks a picture; blank = the default (inside walls: plaster for plaster, brick and facade houses, else the outside
      // wall; ceiling: the inside walls; doors: the plain shut door; windows: the dark pane)
      const walls = [...withLib(WALL_MATS, 'wall'), ...allTex()];
      P.appendChild(field('Outside walls', texBox(o.wall, walls, v => { s.wall = v || undefined; }, '', 'wall')));
      const pick = (k, own, hint, opts = walls) => texBox(s[k], opts, v => { s[k] = v || undefined; }, own, hint);
      P.appendChild(field('Inside walls', pick('innerMat', '(default)', 'wall')));
      P.appendChild(field('Ceiling', pick('ceilMat', '(default)', 'wall')));
      P.appendChild(field('Floor', texBox(o.floor, [...withLib(FLOORS, 'floor'), ...allTex()], v => { s.floor = v || undefined; }, '', 'floor')));
      P.appendChild(field('Roof cover', texBox(o.roofMat, [...withLib(ROOF_MATS, 'roof'), ...allTex()], v => { s.roofMat = v || undefined; }, '', 'roof')));
      P.appendChild(field('Doors', pick('doorMat', `${DOOR_PICTURES.barnDoor} (default)`, 'door', allTex())));
      P.appendChild(field('Windows', pick('winMat', 'winDark (default)', 'window', allTex())));
      P.appendChild(field('Wall thick m', num(o.thick, set('thick'), { step: 0.05, min: 0.15 })));
      P.appendChild(field('Roof', choice(o.roof, ROOFS.map(r => [r, r]), set('roof'))));
      P.appendChild(field('Ruin 0–1', num(o.ruin, v => { s.ruin = Math.max(0, Math.min(1, v)); }, { step: 0.05, min: 0 })));
      P.appendChild(field('Auto windows m', num(o.windows, set('windows'), { step: 0.1, min: 0 })));
      if (o.windows > 0) {
        P.appendChild(field('Gun slits', check(o.slits, v => { s.slits = v; })));
        P.appendChild(field('Lit windows', num(o.lit, v => { s.lit = Math.max(0, Math.min(1, v)); }, { step: 0.05, min: 0 })));
      }
      const info = document.createElement('p'); info.className = 'note';
      info.textContent = `${s.pts.length} corners · ${Math.round(Math.abs(areaOf([...s.pts, s.pts[0]])))} m² · ${(o.storeys * o.storeyH).toFixed(1)} m to the eaves. A new building has no doors or windows: put Door and Window points on its walls (Point tool), or use Windows on every wall. Doors and Windows above set the picture of all of them (one of their own wins). Auto windows: a window every so many metres, built in (0 = none). Ruin 0.35+ loses the roof.`
        + (s.pts.length !== 4 && (o.roof === 'gable' || o.roof === 'hip') ? ' This shape has more than four corners: it gets a flat roof.' : '');
      P.appendChild(info);
      const r = document.createElement('div'); r.className = 'btns';
      r.appendChild(btn('Windows on every wall…', () => windowsOnWalls(s), 'Put a Window point every so many metres along each wall, on every storey (skipping doors and windows already there)'));
      r.appendChild(btn('Reset to preset', () => { commit(); for (const k of Object.keys(BUILDINGS[s.kind] || {})) if (!['label', 'color'].includes(k)) delete s[k]; s.windows = 0; panels(); redraw(); }, 'Back to the preset (still no auto windows); textures set here stay'));
      P.appendChild(r);
    } else if (s.kind === 'inner') {
      P.appendChild(field('Storey', num(s.storey || 0, v => { if (Math.round(v)) s.storey = Math.round(v); else delete s.storey; }, { step: 1, min: -3 })));
      P.appendChild(field('Every storey', check(s.every, v => { if (v) s.every = true; else delete s.every; })));
      P.appendChild(field('Thick m', num(s.width ?? K.width, v => { s.width = v; }, { step: 0.05, min: 0.08 })));
      const info = document.createElement('p'); info.className = 'note';
      info.textContent = `${s.pts.length} points · ${lineLength(s.pts).toFixed(1)} m. Reaches from its storey's floor to the ceiling. Put Door points on it for doorways (a door belongs to the storey set on it).`;
      P.appendChild(info);
    } else if (s.type !== 'point') {
      P.appendChild(field('Smooth', check(s.smooth, v => { s.smooth = v; })));
      if (s.kind === 'hill') P.appendChild(field('Height m', num(s.height ?? HILL.height, v => { s.height = v; }, { step: 0.1, min: 0.2 })));
      if (s.kind === 'forest' || s.kind === 'treeline' || s.kind === 'woods') {   // how tall its trees grow (kinds.js FOREST_SIZES), and their style (FOREST_STYLES)
        const f = field('Trees', choice(s.trees || 'medium', Object.keys(FOREST_SIZES).map(k => [k, k[0].toUpperCase() + k.slice(1) + ' forest']), v => { if (v && v !== 'medium') s.trees = v; else delete s.trees; }));
        f.title = 'How tall the trees of its edge grow: tall, medium (as before) or short (young trees)'; P.appendChild(f);
        const none = s.kind === 'woods' ? `${FOREST_STYLES[WOODS_STYLE].label} (default)` : 'Dark forest (built-in)';
        const g = field('Style', choice(s.style || '', [['', none], ...Object.entries(FOREST_STYLES).map(([k, v]) => [k, v.label])], v => { if (v) s.style = v; else delete s.style; }));
        g.title = 'Its trees and colour: the pictures of its edge and the tree models standing in it (kinds.js FOREST_STYLES)'; P.appendChild(g);
        if (s.kind === 'woods') P.appendChild(field('Spacing m', num(s.spacing ?? AREAS.woods.every, v => { if (v && v !== AREAS.woods.every) s.spacing = v; else delete s.spacing; }, { step: 0.5, min: 3 })));
      }
      if (s.kind === 'soundFocus') {   // where the background sounds are loudest (SOUND_FOCUS; world/update.js)
        const fd = field('Fade m', num(s.fade ?? SOUND_FOCUS.fade, v => { if (v > 0 && v !== SOUND_FOCUS.fade) s.fade = v; else delete s.fade; }, { step: 1, min: 1 }));
        fd.title = 'How far outside its edge the background sounds take to fall to the far level'; P.appendChild(fd);
        const q = field('Far level %', num(Math.round((s.quiet ?? SOUND_FOCUS.quiet) * 100), v => { const k = Math.max(0, Math.min(100, v)) / 100; if (k !== SOUND_FOCUS.quiet) s.quiet = k; else delete s.quiet; }, { step: 5, min: 0, max: 100 }));
        q.title = 'The background sounds\' level beyond the fade, as a share of their full level here'; P.appendChild(q);
        for (const [k, label] of Object.entries(SOUND_FOCUS.sounds)) {
          const f = field(label + ' dB', num(s.db?.[k] ?? 0, v => { s.db = { ...(s.db || {}) }; if (v) s.db[k] = v; else delete s.db[k]; if (!Object.keys(s.db).length) delete s.db; }, { step: 1 }));
          f.title = '0: as it is; -6: half as loud; +6: twice'; P.appendChild(f);
        }
      }
      if ((s.type === 'area' && s.kind !== 'water' && !K.logic) || K.ground) {   // its own texture instead of its kind's (texture library ground slots too; not the invisible zones)
        P.appendChild(field('Texture', texBox(s.mat, [...groundMats(), ...allTex()], v => { if (v) s.mat = v; else delete s.mat; }, `${K.mat} (kind's own)`, K.custom ? 'floor' : 'ground')));
      }
      if (K.custom && s.type === 'area') P.appendChild(tileField(s));
      if (s.type === 'line') {
        P.appendChild(field('Closed loop', check(s.closed, v => { s.closed = v; })));
        if (K.width && s.kind !== 'patrol' && s.kind !== 'fence') P.appendChild(field('Width m', num(s.width ?? K.width, v => { s.width = v; }, { min: 0.1 })));
        if (K.height) P.appendChild(field('Height m', num(s.height ?? K.height, v => { s.height = v; }, { min: 0.2 })));
        if (s.kind === 'wall') P.appendChild(texField(s, 'stone (own)', 'wall'));
        if (s.kind === 'customWall') { P.appendChild(texField(s, `${K.mat} (default)`, 'wall')); P.appendChild(tileField(s)); }
        if (s.kind === 'plantWall') { P.appendChild(texField(s, `${K.mat} (default)`, 'plant')); P.appendChild(tileField(s)); }
        if (s.kind === 'treeline') P.appendChild(field('Flip side', check(s.flip, v => { s.flip = v; })));
      }
      const line = shapeLine(s);
      const info = document.createElement('p'); info.className = 'note';
      info.textContent = s.type === 'area' ? `${s.pts.length} points · ${Math.round(Math.abs(areaOf(line)))} m²` : `${s.pts.length} points · ${lineLength(line).toFixed(1)} m long`;
      P.appendChild(info);
    } else {
      P.appendChild(field('x', num(s.x, v => { s.x = v; })));
      P.appendChild(field('z', num(s.z, v => { s.z = v; })));
      if (s.kind !== 'note') P.appendChild(field('Turn °', num(deg(s.rot), v => { s.rot = Math.round(v * Math.PI / 180 * 1000) / 1000; }, { step: 15 })));
      if (onStorey(s) && !STOREY_KINDS.has(s.kind)) P.appendChild(field('Storey', num(storeyOf(s), v => {   // a prop in a building: up or down by the floors between
        const st = Math.round(v), y = (s.kind === 'bulb' ? s.y ?? 3 : s.y || 0) + floorAt(s.x, s.z, st) - floorAt(s.x, s.z, storeyOf(s));
        s.y = r2(y) || undefined; if (st) s.storey = st; else delete s.storey;
      }, { step: 1, min: -3 })));
      if (s.kind === 'model') {
        P.appendChild(field('Model', choice(s.model || '', Object.keys(models).map(n => [n, n]).concat(models[s.model] ? [] : [[s.model || '', (s.model || '—') + ' (missing)']]), v => { s.model = v; })));
        // Scale: the number, a slider beside it (dragged live on the map), and buttons to make it the model's default size or go back to it
        const dflt = models[s.model]?.scale ?? 1, setScale = v => { if (v > 0 && Math.abs(v - dflt) > 1e-6) s.scale = v; else delete s.scale; };
        const scN = num(scaleOf(s), setScale, { step: 0.05, min: 0.05 });
        P.appendChild(field('Scale', scN));
        P.appendChild(field('', slider(scaleOf(s), 0.1, 4, 0.05, v => { setScale(v); scN.value = v; redraw(); }, 'Drag to size it; the number above takes any size')));
        if (models[s.model]) {
          const sb = document.createElement('div'); sb.className = 'btns';
          if (s.scale !== undefined) sb.appendChild(btn(`Default for every ${s.model}`, async () => { const v = s.scale; commit(); delete s.scale; await setModelMeta(s.model, { scale: v }); },
            'Make this size the model\'s own default: new placements, and every placement without its own Scale, in every level (rebuilds the game)'));
          if (s.scale !== undefined) sb.appendChild(btn('Back to default', () => { commit(); delete s.scale; panels(); redraw(); }, `Its default size (${dflt})`));
          if (dflt !== 1) sb.appendChild(btn('Clear model default', () => setModelMeta(s.model, { scale: 1 }), `The model's default size is ${dflt}: back to 1 (placements with their own Scale keep it)`));
          if (sb.children.length) P.appendChild(sb);
        }
        P.appendChild(field('Height y', num(s.y || 0, v => { s.y = v || undefined; }, { step: 0.1 })));
        const tipF = (key, label, tip) => { const f = field(label, num(deg(s[key]), v => { const r = Math.round(v * Math.PI / 180 * 1000) / 1000; if (r) s[key] = r; else delete s[key]; }, { step: 15 })); f.title = tip; return f; };
        P.appendChild(tipF('tip', 'Over side °', 'Turn it over about its long side (its own X): 90 lays it on its front or back face, e.g. a hay bale on its side. It stays on the ground'));
        P.appendChild(tipF('roll', 'Up on end °', 'Stand it up on one end (about its own front-to-back axis, Z): 90 stands it on its end. It stays on the ground'));
        const m = models[s.model], info = document.createElement('p'); info.className = 'note';
        info.textContent = m ? `${m.size.map(v => (v * scaleOf(s)).toFixed(2)).join(' × ')} m${s.scale === undefined && m.scale ? ` (its default size ${m.scale})` : ''} · ${m.tris} triangles · from ${m.source}` : 'This model is not imported (yet).';
        P.appendChild(info);
        if (m) {
          P.appendChild(field('Category', catChoice(s.model)));
          if (FLAK_GUNS[s.model]) {   // a flak gun that fires into the sky, a pilot on its seat (FLAK_GUN in core/config/world.js, world/flakgun.js)
            const fi = field('Firing', check(s.fire, v => { if (v) s.fire = true; else delete s.fire; }));
            fi.title = 'Barrel up (FLAK_GUN.elev), firing into the sky while a pilot sits on its right-hand seat; alerted, he hops off and fights with his Luger (the logic finds him as <this id>_crew)';
            P.appendChild(fi);
            if (s.fire) {
              const st = field('Crew stays for shoot-down', check(s.stay, v => { if (v) s.stay = true; else delete s.stay; }));
              st.title = 'Its pilot never leaves the seat, alerted or not, until the gun has fired at a plane the level logic sends at it (api.shootdown in the level\'s events.js): only killing him stops it';
              P.appendChild(st);
            }
          }
          // Mud and Darkness: this placement's own, else the model's default (meta mud / dark, set with the button below them)
          const mudD = !!m.mud, darkD = m.dark || 0;
          const mud = field('Mud', check(s.mud ?? mudD, v => { if (v === mudD) delete s.mud; else s.mud = v; }));
          mud.title = 'Specks of mud over the lower side of the model (MODEL_MUD in core/config/world.js), in the game'; P.appendChild(mud);
          const dk = field('Darkness', slider(s.dark ?? darkD, 0, 0.9, 0.05, v => { if (Math.abs(v - darkD) < 1e-6) delete s.dark; else s.dark = v; }, 'Draws its pictures darker in the game: 0 as they are, 0.9 nearly black'));
          dk.title = 'Makes the model\'s textures darker in the game'; P.appendChild(dk);
          const mb = document.createElement('div'); mb.className = 'btns';
          if (s.mud !== undefined || s.dark !== undefined) {
            mb.appendChild(btn(`Mud & darkness for every ${s.model}`, async () => {
              const v = { mud: s.mud ?? mudD, dark: s.dark ?? darkD }; commit(); delete s.mud; delete s.dark; await setModelMeta(s.model, v);
            }, 'Make this Mud and Darkness the model\'s own default: new placements, and every placement without its own, in every level (rebuilds the game)'));
            mb.appendChild(btn('Back to default', () => { commit(); delete s.mud; delete s.dark; panels(); redraw(); }, `The model's default: Mud ${mudD ? 'on' : 'off'}, Darkness ${darkD}`));
          }
          if (mudD || darkD) mb.appendChild(btn('Clear model mud & darkness', () => setModelMeta(s.model, { mud: false, dark: 0 }), `The model's default is Mud ${mudD ? 'on' : 'off'}, Darkness ${darkD}: back to none (placements with their own keep it)`));
          if (mb.children.length) P.appendChild(mb);
          // its pictures, one per material: its own (the small picture), or one picked here for this placement (mats), or the model's
          // default (over: set with "Use for every", for every placement in every level)
          const th = document.createElement('h3'); th.textContent = 'Textures'; P.appendChild(th);
          for (const [k, mt] of Object.entries(m.mats || {})) {
            const row = field(k, texBox(s.mats?.[k], allTex(), v => { if (v) (s.mats ||= {})[k] = v; else if (s.mats) { delete s.mats[k]; if (!Object.keys(s.mats).length) delete s.mats; } },
              m.over?.[k] ? m.over[k] + ' (model default)' : 'its own picture', 'model'));
            const im = document.createElement('img'); im.src = '/props/' + mt.file; im.title = 'its own picture (' + mt.file + ')';
            im.style.cssText = 'width:22px;height:22px;object-fit:cover;image-rendering:pixelated;flex:none;border:1px solid #000';
            row.insertBefore(im, row.children[1]); P.appendChild(row);
          }
          const tb = document.createElement('div'); tb.className = 'btns';
          if (s.mats) tb.appendChild(btn(`Use for every ${s.model}`, async () => { const over = { ...m.over, ...s.mats }; commit(); delete s.mats; await setModelMeta(s.model, { over }); }, 'Make these pictures the model\'s own: every placement of it, in every level (rebuilds the game)'));
          if (m.over) tb.appendChild(btn('Back to its own pictures', () => setModelMeta(s.model, { over: {} }), 'Drop the model\'s default pictures (placements with their own keep them)'));
          if (tb.children.length) P.appendChild(tb);
          const tn = document.createElement('p'); tn.className = 'note';
          tn.textContent = 'A picture here changes this one only. The picture is laid over the model\'s own picture layout, so tiling pictures (wood, metal, plaster) suit best.';
          P.appendChild(tn);
        }
      }
      if (SQUARE_CRATE.test(s.kind) || ['crateLong', 'crateAmmo'].includes(s.kind)) P.appendChild(field('Height y', num(s.y || 0, v => { s.y = v || undefined; }, { step: 0.1, min: 0 })));
      if (SQUARE_CRATE.test(s.kind) || s.kind === 'crater') P.appendChild(field('Size m', num(s.size ?? pointSize(s), v => { s.size = v; }, { min: 0.3 })));
      if (SQUARE_CRATE.test(s.kind)) P.appendChild(texField(s, 'its own crate face', 'model'));
      if (s.kind === 'enemy') {
        P.appendChild(field('Soldier', choice(s.soldier || 'infantry', SOLDIER_TYPES.map(t => [t, t]), v => { s.soldier = v; delete s.officer; })));
        // officer (leads the soldiers near him, ENEMY_OFFICER): ticked by default for the officer types; kept only where it differs from his type's
        const typeOff = OFFICER_TYPES.includes(s.soldier || 'infantry');
        P.appendChild(field('Officer', check(s.officer ?? typeOff, v => { if (v === typeOff) delete s.officer; else s.officer = v; })));
        // his type's base weapon (the first of its weapons) shows picked when he has none of his own; picking one sets it
        const baseW = TYPE_DEFS[s.soldier || 'infantry']?.weapons?.[0] || 'k98';
        P.appendChild(field('Weapon', choice(s.weapon || baseW, WEAPONS.filter(Boolean).map(w => [w, w]), v => { s.weapon = v; })));
        P.appendChild(field('Storey', num(s.storey || 0, v => { if (Math.round(v)) s.storey = Math.round(v); else delete s.storey; }, { step: 1, min: -3 })));   // the floor of the building he stands on (his patrol too, unless it has its own)
        P.appendChild(field('Grenades', num(s.grenades || 0, v => { if (v) s.grenades = v; else delete s.grenades; }, { step: 1, min: 0 })));
        // AI rating 1-10 (ENEMY_SKILL in core/config/enemy.js); 0 = his type's
        // patrol: a Patrol route line whose first point is within 2 m of him (world/layout/data.js); drawn from here point by point
        const route = doc.shapes.find(r => r.type === 'line' && r.kind === 'patrol' && r.pts.length && Math.hypot(r.pts[0][0] - s.x, r.pts[0][1] - s.z) < 2);
        const pinfo = document.createElement('p'); pinfo.className = 'note';
        pinfo.textContent = route ? `Patrol: ${route.pts.length} points, ${lineLength(route.pts).toFixed(1)} m (${route.id}). He walks it from his spot.` : 'No patrol: he stands guard. Draw patrol: click each point of his route, then double-click or Enter.';
        P.appendChild(pinfo);
        const pb = document.createElement('div'); pb.className = 'btns';
        const startRoute = pts => { const back = s.id; setTool('line'); kind.line = 'patrol'; drawing = { type: 'line', kind: 'patrol', pts, replace: route?.id, back }; kindsPanel(); redraw(); };
        pb.appendChild(btn(route ? 'Add points' : 'Draw patrol', () => startRoute(route ? route.pts.map(p => [...p]) : [[s.x, s.z]]), 'Click the next points of his route; double-click or Enter to finish, Backspace takes the last one back'));
        if (route) pb.appendChild(btn('Remove patrol', () => { commit(); doc.shapes = doc.shapes.filter(r => r !== route); panels(); redraw(); }));
        P.appendChild(pb);
        P.appendChild(field(`AI rating (0 = type's ${TYPE_DEFS[s.soldier || 'infantry']?.skill ?? 3})`, num(s.skill || 0, v => { v = Math.max(0, Math.min(10, Math.round(v))); if (v) s.skill = v; else delete s.skill; }, { step: 1, min: 0 })));
      }
      if (s.kind === 'note') {
        P.appendChild(field('Text', text(s.text, v => { s.text = v; })));
        P.appendChild(field('Map label', check(s.label, v => { s.label = v; })));
      }
      if (s.kind === 'door' || s.kind === 'stairs') {
        P.appendChild(field('Width m', num(s.width ?? (s.kind === 'door' ? DOOR.width : STAIR.width), v => { s.width = v; if (s.kind === 'door') snapDoor(s); }, { step: 0.1, min: 0.6 })));
        P.appendChild(field('Storey', num(s.storey || 0, v => { if (Math.round(v)) s.storey = Math.round(v); else delete s.storey; }, { step: 1, min: -3 })));
        if (s.kind === 'stairs') P.appendChild(texField(s, 'planks (default)', 'floor'));
      }
      if (s.kind === 'window') {
        P.appendChild(field('Width m', num(s.width ?? WINDOW.w, v => { s.width = v; snapDoor(s); }, { step: 0.1, min: 0.3 })));
        P.appendChild(field('Height m', num(s.height ?? WINDOW.h, v => { s.height = v; }, { step: 0.1, min: 0.3 })));
        P.appendChild(field('Sill m', num(s.sill ?? WINDOW.sill, v => { s.sill = v; }, { step: 0.1, min: 0 })));
        P.appendChild(field('Storey', num(s.storey || 0, v => { if (Math.round(v)) s.storey = Math.round(v); else delete s.storey; }, { step: 1, min: -3 })));
        P.appendChild(field('Open hole', check(s.open, v => { if (v) s.open = true; else delete s.open; })));
        P.appendChild(field('Light on', check(s.lit, v => { if (v) s.lit = true; else delete s.lit; })));
        const b = buildingAt(s);
        P.appendChild(texField(s, s.lit ? 'winLit (light on)' : (b?.winMat || 'winDark') + ' (building)', 'window'));
      }
      if (s.kind === 'bulb') {
        P.appendChild(field('Ceiling y', num(s.y ?? 3, v => { s.y = v; }, { step: 0.1, min: 0.5 })));
        P.appendChild(field('Cord m', num(s.cord ?? 0.7, v => { s.cord = v; }, { step: 0.05, min: 0 })));
        P.appendChild(field('Off', check(s.off, v => { if (v) s.off = true; else delete s.off; })));
      }
      if (s.kind === 'tree') {
        P.appendChild(field('Height m', num(s.h ?? 8, v => { s.h = v; }, { step: 0.5, min: 2 })));
        P.appendChild(field('Dirt bed', check(s.bed, v => { if (v) s.bed = true; else delete s.bed; })));
      }
      if (s.kind === 'poster') {
        P.appendChild(field('Height y', num(s.y ?? (s.both ? 0 : POSTER.y), v => { s.y = v; }, { step: 0.1 })));   // its bottom edge (hung posters: POSTER.y unless set)
        P.appendChild(field('Width m', num(s.w ?? 0.8, v => { s.w = v; }, { step: 0.1, min: 0.1 })));
        P.appendChild(field('Height m', num(s.h ?? 1.1, v => { s.h = v; }, { step: 0.1, min: 0.1 })));
        P.appendChild(field('Both sides', check(s.both, v => { if (v) s.both = true; else delete s.both; })));
        P.appendChild(texField(s, 'poster (own)', 'poster'));
        picTurn(P, s);
      }
      if (s.kind === 'map') {   // a sheet lying flat (MAP in kinds.js); its Height y is set by dropping it on a table or crate
        P.appendChild(field('Height y', num(s.y ?? 0, v => { s.y = v; }, { step: 0.05 })));
        P.appendChild(field('Width m', num(s.w ?? MAP.w, v => { s.w = v; }, { step: 0.05, min: 0.1 })));
        P.appendChild(field('Depth m', num(s.d ?? MAP.d, v => { s.d = v; }, { step: 0.05, min: 0.1 })));
        P.appendChild(texField(s, MAP.mat + ' (default)', 'poster', fitMap));   // (the sheet takes the picture's proportions)
        picTurn(P, s);
      }
      if (s.kind === 'signpost') {   // a wooden sign on a post (SIGN in kinds.js)
        P.appendChild(field('Width m', num(s.w ?? SIGN.w, v => { s.w = v; }, { step: 0.1, min: 0.2 })));
        P.appendChild(field('Height m', num(s.h ?? SIGN.h, v => { s.h = v; }, { step: 0.05, min: 0.1 })));
        P.appendChild(field('Board y', num(s.lift ?? SIGN.lift, v => { s.lift = v; }, { step: 0.1, min: 0 })));   // its bottom edge over the ground
        P.appendChild(field('Posts', choice(String(s.posts ?? SIGN.posts), [['1', 'One (behind its middle)'], ['2', 'Two (behind its ends)']], v => { s.posts = +v; })));
        P.appendChild(field('Both sides', check(s.both, v => { if (v) s.both = true; else delete s.both; })));
        P.appendChild(texField(s, SIGN.mat + ' (default)', 'poster', fitSign));   // (its board takes the picture's proportions)
        picTurn(P, s, true);
        P.appendChild(field('Wood', texBox(s.woodMat, allTex(), v => { if (v) s.woodMat = v; else delete s.woodMat; }, 'MOH planks (default)', 'model')));
      }
      if (s.kind === 'door') {
        P.appendChild(field('Height m', num(s.height ?? DOOR.height, v => { s.height = v; }, { step: 0.1, min: 1.6 })));
        const how = s.ajar ? 'ajar' : s.open === false ? 'shut' : 'way';
        P.appendChild(field('Door', choice(how, [['shut', 'Shut (E opens it)'], ['ajar', 'Ajar (stands open)'], ['way', 'Doorway (no door)']], v => {
          delete s.ajar; if (v === 'way') { delete s.open; delete s.locked; } else s.open = false;
          if (v === 'ajar') { s.ajar = true; delete s.locked; }
        })));
        if (how !== 'way') P.appendChild(field('Style', choice(s.barn ? 'barn' : 'plain', [['plain', 'Door (a picture)'], ['barn', 'Barn door (planks, cross boards)']], v => {
          if (v === 'barn') s.barn = true; else delete s.barn;
        })));
        if (how !== 'way') P.appendChild(texField(s, s.barn ? 'gateWood (barn planks)' : (buildingAt(s)?.doorMat || DOOR_PICTURES.barnDoor) + ' (building)', 'door'));
        if (how === 'shut') P.appendChild(field('Opens', choice(s.swing === 'out' ? 'out' : 'in', [['in', 'Into the building'], ['out', 'Out of the building']], v => {
          if (v === 'out') s.swing = 'out'; else delete s.swing;
        })));   // one way only; the map shows it as a dashed quarter circle from the hinge
        if (how === 'shut') P.appendChild(field('Locked', check(s.locked, v => { if (v) s.locked = true; else delete s.locked; })));
        const idn = document.createElement('p'); idn.className = 'note';
        idn.textContent = how === 'shut' ? `Opens with E (with the door sound). A locked one stays shut until a rule unlocks it (unlock ${s.name || s.id}: Make a rule below, or the Logic tab).`
          : how === 'ajar' ? 'Stands most of the way open, swung into the building: it can be walked through and not shut or used.' : 'A plain opening: no door.';
        P.appendChild(idn);
      }
    }
    if (s.type === 'point' && !['spawn', 'note'].includes(s.kind)) pointLogic(P, s, E);
    shapeLinks(P, s, E);   // the objectives and rules that use it; make an objective of it
    if (K.note) { const n = document.createElement('p'); n.className = 'note'; n.textContent = K.note; P.appendChild(n); }
    const b = document.createElement('div'); b.className = 'btns';
    b.append(btn('To bottom', () => reorder('bottom')), btn('Back [', () => reorder(-1)), btn('Fwd ]', () => reorder(1)), btn('To top', () => reorder('top')),
      btn('Duplicate', duplicate, 'A copy beside it (Ctrl+D); a building brings its doors, windows, stairs, inner walls and what stands in it'),
      btn('Copy', copyShapes, 'Copy it (and its parts) to paste with Ctrl+V at the cursor, in this level or another (Ctrl+C)'), btn('Delete', removeSelected));
    P.appendChild(b);
    const st = document.createElement('div'); st.className = 'btns';
    st.appendChild(btn('Copy style', copyStyle, 'Remember its settings and textures, not where it is (Ctrl+Shift+C)'));
    if (s.type === 'area' || s.type === 'line') st.appendChild(btn('Save kind…', () => saveKind(s), 'Keep its kind, settings and textures under a name in a category of the kinds list, to draw more like it'));
    if (styleFits(s)) {
      const lbl = (CAT[s.type][s.kind]?.label || s.kind).replace(/ \(.*\)$/, '');
      st.append(btn('Paste style', () => pasteStyle(false), 'Give this one the copied settings and textures (Ctrl+Shift+V)'),
        btn(`Paste on every ${lbl}`, () => pasteStyle(true), `Give every ${lbl} in the level the copied settings and textures`));
    }
    P.appendChild(st);
  }
  listPanel();
}
// several shapes picked: what they are, one Name for all (a group for the level logic), hidden at start, and what can be done to all
function groupPanel(P, h) {
  const list = picked(), label = s => (s.kind === 'model' ? 'Model ' + (s.model || '') : CAT[s.type][s.kind]?.label || s.kind);
  h(`${list.length} shapes picked`);
  const counts = new Map(); for (const s of list) counts.set(label(s), (counts.get(label(s)) || 0) + 1);
  noteP(P, [...counts].map(([l, n]) => (n > 1 ? n + ' × ' : '') + l).join(', '));
  const names = [...new Set(list.map(s => s.name || ''))];
  const nm = text(names.length === 1 ? names[0] : '', v => { v = v.trim(); if (v && !/^[A-Za-z][\w-]{0,31}$/.test(v)) { status('A name is letters, digits, _ or -, starting with a letter', 'bad'); return; } for (const s of list) { if (v) s.name = v; else delete s.name; }
    let n = 0; if (v) for (const was of names) if (was && was !== v && !doc.shapes.some(o => o.name === was)) n += renameRefs(doc, was, v, 'shape');   // a whole group renamed: its logic follows
    if (n) status(`Renamed in ${n} place(s) of the mission logic`, 'good');
  });
  nm.placeholder = names.length > 1 ? '(different names)' : '(none)';
  const f = field('Name all', nm); f.title = 'One name on all of them makes a group the level logic can use: killed guards, show convoy, destroyed flak (blank: no name)'; P.appendChild(f);
  const pts = list.filter(s => s.type === 'point' && !['spawn', 'note'].includes(s.kind));
  if (pts.length === list.length) {
    const hid = check(pts.every(s => s.hidden), v => { for (const s of pts) { if (v) s.hidden = true; else delete s.hidden; } });
    const hf = field('Hidden at start', hid); hf.title = 'Not in the world until a rule brings them in (show, or spawn for soldiers)'; P.appendChild(hf);
  }
  const b = document.createElement('div'); b.className = 'btns';
  b.append(btn('Duplicate', duplicate, 'Copies beside them, with their parts (Ctrl+D)'), btn('Copy', copyShapes, 'Copy them to paste at the cursor with Ctrl+V, in this level or another (Ctrl+C)'),
    btn('Zoom to them', () => frame(list), 'F'), btn('Let go', () => { pick(null); panels(); redraw(); }, 'Esc'), btn('Delete', removeSelected, 'Del'));
  if (styleClip) { const fits = list.filter(styleFits); if (fits.length) b.appendChild(btn(`Paste style on ${fits.length}`, () => { commit(); for (const t of fits) { for (const k of Object.keys(t)) if (!STYLE_SKIP.has(k)) delete t[k]; Object.assign(t, JSON.parse(JSON.stringify(styleClip.f))); } status(`Style pasted on ${fits.length} shape(s)`, 'good'); panels(); redraw(); }, 'Give the ones of the copied kind its settings and textures')); }
  P.appendChild(b);
  noteP(P, 'Drag any of them to move them all (with their parts); arrows nudge one grid step (Shift: 0.1 m); R / Shift+R turn the points; Ctrl+click on the map or in the list adds or drops one; a click on one picks just it.');
  const l = document.createElement('div'); l.className = 'plist';
  for (const s of list) {
    const r = document.createElement('div'); r.innerHTML = `<span class="sw" style="background:${CAT[s.type][s.kind]?.color || '#f0f'}"></span><span class="lk">${esc(label(s))}</span>${s.name ? `<span class="ln">${esc(s.name)}</span>` : ''}<span class="li">${s.id}</span>`;
    r.title = 'Click: just this one'; r.onclick = () => { pick(s.id); centre(s); panels(); redraw(); };
    const x = document.createElement('button'); x.textContent = '×'; x.title = 'Drop it from the picked shapes'; x.onclick = e => { e.stopPropagation(); pick(s.id, true); panels(); redraw(); };
    r.appendChild(x); l.appendChild(r);
  }
  P.appendChild(l);
}
function numNoUndo(v, on, st = 0.5) { const i = document.createElement('input'); i.type = 'number'; i.step = st; i.value = v ?? ''; i.onchange = () => { if (i.value !== '') on(+i.value); }; return i; }

// ------------------------------------------------------------------ test start and Play here
// { x, z, rot (facing (sin rot, cos rot), like a Player start), y } per level, in this browser only (localStorage)
const testKey = () => 'editor.testStart.' + levelId;
function testStart() { try { return JSON.parse(localStorage.getItem(testKey())); } catch { return null; } }
function saveTestStart(t) { try { if (t) localStorage.setItem(testKey(), JSON.stringify(t)); else localStorage.removeItem(testKey()); } catch { /* private window */ } }
function setTestStart(turn) {
  if (!doc) return;
  const t = testStart() || { x: 0, z: 0, rot: 0 };
  if (turn && testStart()) t.rot = Math.round(Math.atan2(mouse.x - t.x, mouse.z - t.z) / (Math.PI / 12)) * (Math.PI / 12);   // 15 degree steps
  else {
    [t.x, t.z] = snapPt(mouse.x, mouse.z);
    const b = buildings().find(b => pointInPoly(t.x, t.z, b.pts)), st = curStorey() || 0;
    t.y = b && st > 0 ? r2(st * bset(b).storeyH + 0.05) : 0;
  }
  saveTestStart(t); status(`Test start at ${t.x}, ${t.z}${t.y ? ', ' + t.y + ' m up' : ''}, facing ${deg(t.rot)}°: ▶ Play here starts there`, 'good');
  if (!sel) panels(); redraw();
}
async function playHere() {
  if (!doc) return;
  if (dirty) await save();
  const t = testStart(), at = t ? `&at=${t.x},${t.z},${Math.round(((t.rot || 0) + Math.PI) * 1000) / 1000},${t.y || 0}` : '';
  const after = startAfter(levelId).length ? '&after=' + startAfter(levelId).map(encodeURIComponent).join(',') : '';   // Start after (./logic.js)
  window.open(`/index.html?test&edit&live&level=${encodeURIComponent(levelId)}${at}${after}${$('god').checked ? '&god' : ''}${$('raygun').checked ? '&raygun' : ''}${$('passive').checked ? '&passive' : ''}&aihud${$('aihud').checked ? '' : '=off'}`, 'courtyardGame');
}
$('playHere').onclick = playHere;
try { $('god').checked = localStorage.getItem('editor.god') === '1'; } catch { /* private window */ }
$('god').onchange = () => { try { localStorage.setItem('editor.god', $('god').checked ? '1' : '0'); } catch { /* private window */ } };
try { $('aihud').checked = localStorage.getItem('editor.aihud') !== '0'; } catch { $('aihud').checked = true; }   // AI info: on unless unticked
$('aihud').onchange = () => { try { localStorage.setItem('editor.aihud', $('aihud').checked ? '1' : '0'); } catch { /* private window */ } };
for (const id of ['passive', 'raygun']) {   // remembered like God
  try { $(id).checked = localStorage.getItem('editor.' + id) === '1'; } catch { /* private window */ }
  $(id).onchange = () => { try { localStorage.setItem('editor.' + id, $(id).checked ? '1' : '0'); } catch { /* private window */ } };
}
// Check: the layout's problems as it is now, unsaved changes too (tools/layout.mjs check through the dev server)
$('check').onclick = async () => {
  if (!doc) return;
  status('Checking…');
  let t; try { t = await (await fetch('/api/check/' + levelId, { method: 'POST', body: JSON.stringify(doc) })).text(); } catch (err) { t = 'Could not run the check: ' + err.message; }
  status(dirty ? 'Checked (with the unsaved changes)' : 'Checked');
  await notice('Check: ' + levelId, dirty ? 'The layout as it is now, with the unsaved changes.' : 'The saved layout.', t.trim() || 'No problems found.');
};
function drawTestStart() {
  const t = testStart(); if (!t) return;
  const [x, y] = toS(t.x, t.z), ax = Math.sin(t.rot || 0), az = Math.cos(t.rot || 0), len = Math.max(16, 1.8 * view.zoom);
  ctx.strokeStyle = '#40d0ff'; ctx.fillStyle = '#40d0ff33'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x + 9, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 9, y); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ax * len, y + az * len); ctx.stroke();
  ctx.fillStyle = '#40d0ff'; ctx.font = 'bold 10px system-ui'; ctx.fillText('T' + (t.y ? ' ' + t.y + 'm' : ''), x + 10, y - 6);
}
function areaOf(l) { let a = 0; for (let k = 0; k < l.length - 1; k++) a += l[k][0] * l[k + 1][1] - l[k + 1][0] * l[k][1]; return a / 2; }

// the view moved to a shape's middle
function centre(s) { const v = verts(s); view.cx = v.reduce((t, p) => t + p[0], 0) / v.length; view.cz = v.reduce((t, p) => t + p[1], 0) / v.length; }
// the shape list, filtered by the words in the box above it (kind, id, name, model, soldier type, use, note text: every word must match)
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const listWords = s => { const K = CAT[s.type][s.kind]; return [s.type, s.kind, K?.label, s.id, s.name, s.model, s.soldier, s.weapon, s.use, s.text, s.hidden && 'hidden'].filter(Boolean).join(' ').toLowerCase(); };
const listShown = () => { const q = $('listQ').value.trim().toLowerCase().split(/\s+/).filter(Boolean); return doc.shapes.filter(s => q.every(w => listWords(s).includes(w))); };
function listPanel() {
  const L = $('list'); L.innerHTML = '';
  if (!doc) return;
  const list = listShown();
  $('listTitle').textContent = `Shapes (${list.length === doc.shapes.length ? list.length : list.length + ' of ' + doc.shapes.length}; bottom = drawn on top)`;
  for (const s of list) {
    const K = CAT[s.type][s.kind] || { color: '#f0f', label: s.kind };
    const d = document.createElement('div'); d.className = isPicked(s.id) ? 'on' : '';
    const what = s.kind === 'model' ? s.model || '(no model)' : s.kind === 'note' ? s.text || '' : s.kind === 'enemy' ? s.soldier || 'infantry' : '';
    d.innerHTML = `<span class="sw" style="background:${K.color}"></span><span class="lk">${esc(s.kind === 'model' ? 'Model' : K.label)}${what ? ': ' + esc(what) : ''}</span>`
      + (s.name ? `<span class="ln">${esc(s.name)}</span>` : '') + (s.hidden ? '<span class="lh" title="Hidden at start">◌</span>' : '') + `<span class="li">${s.id}</span>`;
    d.title = 'Click: pick it and show it · Ctrl+click: add to the picked shapes · double-click: zoom to it';
    d.onclick = e => { pick(s.id, e.ctrlKey); if (!e.ctrlKey) centre(s); panels(); redraw(); };
    d.ondblclick = () => { pick(s.id); frame([s]); panels(); };
    L.appendChild(d);
  }
  if (!list.length) L.innerHTML = `<p class="note" style="padding:0 6px">${doc.shapes.length ? 'Nothing matches.' : 'No shapes yet: pick a tool on the left (A area, L line, P point, B building) and draw on the map.'}</p>`;
  // the picked row brought into view inside the list only (scrollIntoView would scroll the whole right panel too)
  const on = L.querySelector('.on');
  if (on) { const r = on.getBoundingClientRect(), lr = L.getBoundingClientRect(); if (r.top < lr.top) L.scrollTop += r.top - lr.top; else if (r.bottom > lr.bottom) L.scrollTop += r.bottom - lr.bottom; }
}
$('listQ').oninput = () => listPanel();
$('listQ').onkeydown = e => { if (e.key === 'Escape') { $('listQ').value = ''; listPanel(); $('listQ').blur(); } };
$('listAll').onclick = () => { const l = listShown(); if (!l.length) return; pick(l[0].id); for (const s of l.slice(1)) pick(s.id, true); frame(l); panels(); };

function footer() {
  $('cur').textContent = `x ${mouse.x.toFixed(1)}  z ${mouse.z.toFixed(1)}`;
  $('zoom').textContent = `${view.zoom.toFixed(1)} px/m`;
  let m = '';
  if (drawing) { const pts = [...drawing.pts, snapPt(mouse.x, mouse.z, { prev: drawing.pts[drawing.pts.length - 1] })], a = pts[pts.length - 2], b = pts[pts.length - 1]; m = `Segment ${Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(1)} m · total ${lineLength(pts).toFixed(1)} m`; }
  $('measure').textContent = m;
}

// ------------------------------------------------------------------ files
const status = (t, c = '') => { const s = $('status'); s.textContent = t; s.className = c; };
let levelInfo = {};
async function listLevels() {
  const list = await (await fetch('/api/levels')).json(), S = $('level');
  levelInfo = Object.fromEntries(list.map(l => [l.id, l]));
  S.innerHTML = '';
  for (const l of list) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.id + (l.layout ? '' : ' (no layout)'); S.appendChild(o); }
  return list;
}
async function load(id) {
  const r = await fetch('/api/layout/' + id);
  doc = r.ok ? await r.json() : emptyDoc(id);
  doc.shapes = doc.shapes || []; doc.bounds = doc.bounds || emptyDoc(id).bounds; doc.ground = doc.ground || 'grass';
  const hand = !!levelInfo[id]?.hand;   // built in code (the courtyard): show it under the layout, which is added to it
  levelId = id; pick(null); drawing = null; hist = []; fut = []; setDirty(!r.ok && !hand);
  clearMarks(); await loadLevelData(id);   // a hand-built level's gates and objectives (./logic.js)
  afterButton(E);   // the top bar's Done button: how many count as done in this level
  $('level').value = id; $('play').href = `/index.html?test&edit&live&level=${id}`;
  history.replaceState(null, '', '?level=' + id);
  status(r.ok ? `Loaded src/levels/${id}/layout.json` : hand ? `${id} is built in code: what you draw is added to it` : `New layout for ${id} (not saved yet)`);
  bg = null; $('bgOn').disabled = true;
  if (levelInfo[id]?.sketch) try { const m = await import(`/src/levels/${id}/sketch.js`); bg = sketchImage(m.grid && m.grid[0]); $('bgOn').disabled = !bg; } catch { /* no old sketch */ }
  $('mapOn').disabled = !hand; $('mapOn').checked = hand;
  fit(); panels(); kindsPanel();
  if (hand) showMap(id, !r.ok);
}
async function showMap(id, newDoc) {
  if (!(map && map.id === id)) status(`Drawing the built ${id} level…`);
  try {
    const m = await builtMap(id);
    if (levelId !== id) return;
    map = m;
    if (newDoc && !doc.shapes.length) { doc.bounds = { ...m.bounds }; fit(); panels(); }   // a new layout covers the built level
    else redraw();
    status(newDoc ? `${id} is built in code: what you draw is added to it` : `Loaded src/levels/${id}/layout.json over the built level`);
  } catch (e) { if (levelId === id) status('Could not draw the built level: ' + e.message, 'bad'); }
}
async function save() {
  if (!doc) return;
  status('Saving…');
  const r = await fetch('/api/layout/' + levelId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) });
  if (!r.ok) { status('Save failed: ' + (await r.text()), 'bad'); return; }
  const { saved, build } = await r.json();
  setDirty(false); status(`Saved ${saved} · rebuilding the game…`);
  delete maps[levelId];   // the built level changed: draw it again next time it is opened
  for (let i = 0; i < 240; i++) {
    await new Promise(res => setTimeout(res, 500));
    const b = await (await fetch('/api/build')).json();
    if (b.n > build && !b.busy) { status(b.ok ? `Saved · game rebuilt (${(b.ms / 1000).toFixed(1)} s)` : 'Saved, but the game build failed (see the server log)', b.ok ? 'good' : 'bad'); return; }
  }
}
$('save').onclick = save; $('undo').onclick = undo; $('redo').onclick = redo; $('fit').onclick = fit;
$('level').onchange = async () => {
  const id = $('level').value; $('level').value = levelId;
  if (dirty && !(await ask('Switch level?', 'Unsaved changes will be lost.', 'Switch'))) return;
  $('level').value = id; load(id);
};
$('newLevel').onclick = async () => {
  const r = await dialog('New level', [{ key: 'id', label: 'Level id (lower case letters, digits, - or _)' }], { ok: 'Create' });
  const id = r?.id; if (!id) return;
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(id)) { await notice('Bad level id', 'Use lower case letters, digits, - or _, starting with a letter.'); return; }
  const o = document.createElement('option'); o.value = id; o.textContent = id; $('level').appendChild(o);
  load(id);
};
for (const id of ['bgOn', 'mapOn', 'bgAlpha', 'snap']) $(id).oninput = redraw;
$('storey').onchange = () => { for (const p of picked()) if (!shown(p)) pick(p.id, true); panels(); redraw(); $('storey').blur(); };
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('resize', redraw);

function fit() {
  if (!doc) return;
  const B = doc.bounds; view.cx = (B.x0 + B.x1) / 2; view.cz = (B.z0 + B.z1) / 2;
  view.zoom = Math.max(0.3, Math.min(W() / (B.x1 - B.x0 + 20), H() / (B.z1 - B.z0 + 20)));
  redraw(); footer();
}

// the old square sketch (sketch.js grid rows) as a picture, 1 px per metre
const SKETCH_COL = { c: '#8d8d86', d: '#8a6a40', g: '#4f7a3a', h: '#1f3d1c', a: '#2f5f8a', f: '#c9a36a', w: '#c8c3b5', W: '#c8c3b5', m: '#b8a24a', s: '#3a2a20',
  t: '#a39a86', k: '#8a6a45', b: '#9a9080', x: '#9a8070', v: '#c2b080', p: '#ff5050', e: '#ff3030', o: '#e0e0e0', n: '#80b0d0', z: '#80b0d0', u: '#d0d0d0', y: '#d0d0d0', q: '#7a5a3a', j: '#556b2f' };
function sketchImage(g) {
  if (!g || !g.rows || !g.rows.length) return null;
  const w = g.rows[0].length, h = g.rows.length, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  g.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') { x.fillStyle = SKETCH_COL[r[i]] || '#888'; x.fillRect(i, j, 1, 1); } });
  return { img: c, x0: g.x0, z0: g.z0 };
}

// ------------------------------------------------------------------ start
(async () => {
  setTool('select');
  try {
    await loadTexlib();
    await loadKinds();
    loadCatalog();   // ready by the time a picker opens
    await loadModels();
    setTimeout(fixThumbs, 1500);   // blank model thumbnails: drawn again in the background
    const list = await listLevels(), want = new URLSearchParams(location.search).get('level');
    await load(list.find(l => l.id === want)?.id || list.find(l => l.layout)?.id || list[0]?.id || 'testbed');
  } catch (err) { status('Cannot reach the dev server API: ' + err.message, 'bad'); }
})();

// ------------------------------------------------------------------ imported models: the picker and the import form
// the categories the picker groups models into (meta.cat, the import's cat= option), in this order; anything else goes under Other
const MODEL_CATS = [['vehicles', 'Vehicles'], ['army', 'Army: guns, boxes, defences'], ['weapons', 'Weapons (to lay about)'], ['structures', 'Prefab buildings'],
  ['furniture_house', 'Furniture: house'], ['furniture_mansion', 'Furniture: mansion'], ['furniture_barracks', 'Furniture: barracks'],
  ['furniture_ruins', 'Furniture: ruins'], ['street', 'Street'], ['farm', 'Farm'], ['ramelle', 'Ramelle set (bridge scene pieces)'], ['misc', 'Other']];
const catOpen = new Set(JSON.parse(localStorage.getItem('editor.modelCats') || '["vehicles", "army"]'));
let modelFilter = '';
function modelPicker(box) {
  const h = document.createElement('h3'); h.textContent = 'Imported models'; box.appendChild(h);
  const f = document.createElement('input'); f.placeholder = 'Filter by name…'; f.value = modelFilter; f.style.cssText = 'width:100%;margin-bottom:4px';
  f.oninput = () => { modelFilter = f.value.toLowerCase(); fill(); };
  box.appendChild(f);
  const list = document.createElement('div'); box.appendChild(list);
  const builtIn = Object.entries(POINTS).filter(([, K]) => K.prop);
  const known = new Set(MODEL_CATS.map(c => c[0]));   // any other category shows under its own name, before Other
  const cats = [...MODEL_CATS.slice(0, -1), ...[...new Set(Object.values(models).map(m => m.cat || 'misc'))].filter(c => !known.has(c)).sort().map(c => [c, c.replace(/_/g, ' ')]), MODEL_CATS.at(-1)];
  const fill = () => {
    list.innerHTML = '';
    const hit = s => !modelFilter || s.toLowerCase().includes(modelFilter);
    for (const [cat, label] of cats) {
      // the built-in props of this category first (world/props.js, vehicles.js: point kinds of their own, POINTS[k].cat), then imported models
      const props = builtIn.filter(([k, K]) => (known.has(K.cat) ? K.cat : 'misc') === cat && (hit(K.label) || hit(k)));
      const items = Object.entries(models).filter(([n, m]) => (m.cat || 'misc') === cat && m.cat !== 'sky' && m.cat !== 'parts' && hit(n));   // (parts: pieces another model is built from, e.g. the searchlight's)
      if (!items.length && !props.length) continue;
      const d = document.createElement('details'); d.open = !!modelFilter || catOpen.has(cat);
      d.ontoggle = () => { if (modelFilter) return; d.open ? catOpen.add(cat) : catOpen.delete(cat); localStorage.setItem('editor.modelCats', JSON.stringify([...catOpen])); };
      const s = document.createElement('summary'); s.textContent = `${label} (${items.length + props.length})`; s.style.cssText = 'cursor:pointer;font-size:12px;margin:4px 0'; d.appendChild(s);
      const g = document.createElement('div'); g.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:4px';
      for (const [k, K] of props) {
        const c = document.createElement('div'); c.className = 'kind' + (kind.point === k ? ' on' : ''); c.style.cssText = 'flex-direction:column;gap:2px;padding:4px';
        c.title = `${K.label}: built-in${K.note ? ' (' + K.note + ')' : ''}`;
        c.innerHTML = `<div style="width:64px;height:64px;display:flex;align-items:center;justify-content:center;position:relative"><span style="width:34px;height:34px;border-radius:4px;border:1px solid #000;background:${K.color}"></span><img loading="lazy" src="/editor/thumbs/${k}.png" alt="" style="position:absolute;inset:0;width:64px;height:64px;object-fit:contain" onerror="this.remove()"></div><span style="font-size:11px">${K.label}</span><span style="font-size:10px;opacity:.6">built-in</span>`;
        c.onclick = () => { kind.point = k; kindsPanel(); };
        g.appendChild(c);
      }
      for (const [n, m] of items) {
        const c = document.createElement('div'); c.className = 'kind' + (kind.point === 'model' && curModel === n ? ' on' : ''); c.style.cssText = 'flex-direction:column;gap:2px;padding:4px';
        c.title = `${n}: ${m.size.join(' × ')} m, ${m.tris} triangles (${m.source})`;
        c.innerHTML = (m.thumb || thumbVer[n] ? `<img loading="lazy" src="${thumbUrl(n)}" style="width:64px;height:64px;object-fit:contain">` : '<div style="width:64px;height:64px"></div>') + `<span style="font-size:11px">${n}</span><span style="font-size:10px;opacity:.6">${Math.max(m.size[0], m.size[2]).toFixed(1)} m</span>`;
        c.onclick = () => { curModel = n; kind.point = 'model'; kindsPanel(); };
        c.draggable = true; c.ondragstart = e => { e.dataTransfer.setData('text/model', n); e.dataTransfer.effectAllowed = 'move'; };   // drag onto another category to move it
        g.appendChild(c);
      }
      // drop a model card here to move it to this category
      d.ondragover = e => { if (e.dataTransfer.types.includes('text/model')) { e.preventDefault(); s.style.color = 'var(--acc)'; } };
      d.ondragleave = () => { s.style.color = ''; };
      d.ondrop = e => { e.preventDefault(); s.style.color = ''; const n = e.dataTransfer.getData('text/model'); if (n && models[n] && (models[n].cat || 'misc') !== cat) setModelMeta(n, { cat }); };
      d.appendChild(g); list.appendChild(d);
    }
  };
  fill();
  if (!Object.keys(models).length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'None yet.'; box.appendChild(p); }
  const b = btn('Import model…', importModel, 'Bake a model from courtyard-assets into the game'); b.style.marginTop = '6px'; box.appendChild(b);
  if (kind.point === 'model' && models[curModel]) {   // the picked imported model can be deleted from the library
    const x = btn('Delete ' + curModel + '…', () => deleteModel(curModel), 'Remove this model from the library (not while a level or the menu desk places it)');
    x.style.cssText = 'margin-top:6px;margin-left:6px;color:#e07a68'; box.appendChild(x);
    const cr = field('Category', catChoice(curModel)); cr.title = 'Move ' + curModel + ' to another category (or drag its card onto one)'; box.appendChild(cr);
  }
}
// a model's editor category: the menu of every category (MODEL_CATS and any other in use), plus a new one
function catChoice(name) {
  const cats = [...new Set([...MODEL_CATS.map(c => c[0]), ...Object.values(models).map(m => m.cat || 'misc')])];
  const label = c => MODEL_CATS.find(x => x[0] === c)?.[1] || c.replace(/_/g, ' ');
  const i = document.createElement('select');
  for (const c of cats) i.add(new Option(label(c), c));
  i.add(new Option('New category…', '__new'));
  i.value = models[name]?.cat || 'misc';
  i.onchange = async () => {
    let c = i.value;
    if (c === '__new') { const r = await dialog('New category', [{ key: 'c', label: 'Name (lower case letters, digits, _)' }], { ok: 'Move' }); c = r?.c?.toLowerCase().replace(/[^a-z0-9_]+/g, '_'); if (!c || !/^[a-z]/.test(c)) { panels(); return; } }
    setModelMeta(name, { cat: c });
  };
  return i;
}
// move a model to another category / set its default pictures (PUT /api/props/<name>/meta: its meta.json, the prop list, a rebuild)
async function setModelMeta(name, body) {
  let j; try { j = await (await fetch(`/api/props/${name}/meta`, { method: 'PUT', body: JSON.stringify(body) })).json(); } catch (err) { j = { ok: false, log: err.message }; }
  if (!j.ok) { status('Not changed: ' + (j.log || name), 'bad'); return; }
  models[name] = catScaled(j.meta);
  if (body.cat) { catOpen.add(body.cat); try { localStorage.setItem('editor.modelCats', JSON.stringify([...catOpen])); } catch { /* private window */ } }
  status(body.cat ? `${name} moved to ${body.cat} · rebuilding the game…` : body.scale !== undefined ? `${name}: default size ${j.meta.scale || 1} · rebuilding the game…`
    : body.mud !== undefined || body.dark !== undefined ? `${name}: default Mud ${j.meta.mud ? 'on' : 'off'}, Darkness ${j.meta.dark || 0} · rebuilding the game…`
    : `${name}: default pictures ${j.meta.over ? 'set' : 'cleared'} · rebuilding the game…`, 'good');
  kindsPanel(); panels(); redraw();
  if (body.over) redrawThumbs([name]);
}
const modelName = src => src.split(/[\\/]/).pop().replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
// remove an imported model from the library (the server refuses while a level or the menu desk places it)
async function deleteModel(name) {
  if (!await ask('Delete model', `Delete ${name} from the model library? Its baked files go (the original in courtyard-assets stays, so it can be imported again).`, 'Delete')) return;
  let j;
  try { j = await (await fetch('/api/props/' + name, { method: 'DELETE' })).json(); } catch (err) { j = { ok: false, log: err.message }; }
  if (!j.ok) { status('Not deleted: ' + name, 'bad'); await notice('Not deleted: ' + name, j.log || '(no reason given)'); return; }
  await loadModels(); curModel = Object.keys(models)[0] || ''; kindsPanel(); redraw();
  status(`Deleted ${name} · rebuilding the game…`, 'good');
}
async function importModel() {
  let named = false;   // the name follows the file until it is typed in
  let files = [];   // model files in courtyard-assets/models (the server lists them), each with the models already made from it
  try { files = await (await fetch('/api/assets/models')).json(); } catch { /* older server: type the path */ }
  const r = await dialog('Import model', [
    { key: 'src', label: `Model file: type to search ${files.length ? files.length + ' files in' : ''} courtyard-assets/models`, placeholder: 'models/Vehicles/some-model.zip', list: files.map(x => [x.f, x.made.length ? 'already imported as ' + x.made.join(', ') : '']) },
    { key: 'name', label: 'Name in the game (lower case, digits, _)' },
    { key: 'cat', label: 'Category', options: MODEL_CATS.map(c => c[0]), value: 'misc' },
    { key: 'by', label: 'Size by', options: ['height', 'length', 'scale'], value: 'height' },
    { key: 'size', label: 'Height / length in m (or the scale)', type: 'number', step: 0.1, value: 1 },
    { key: 'opts', label: 'More options (optional): turn=90 ratio=0.5 tris=8000 tex=1024 collide=circles|walls|none keep=part,part* drop=part inner=path/in/zip', value: '' },
  ], { ok: 'Import', text: 'Pick the file, check the name and category, and give its real height (or length). The model is baked with Blender and appears in its category.', onInput: (i, t) => { if (t === i.name) named = true; else if (t === i.src && !named) i.name.value = modelName(i.src.value); } });
  if (!r || !r.src) return;
  if (+r.size > 0 && !/(height|length|scale)=/.test(r.opts)) r.opts = `${r.by}=${+r.size} ${r.opts}`;
  const name = r.name || modelName(r.src); if (!name) return;
  status('Importing ' + name + ' (Blender, up to a minute)…');
  let j;
  try {
    const res = await fetch('/api/props/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src: r.src, name, opts: [...r.opts.split(/\s+/).filter(Boolean), ...(r.cat?.trim() ? ['cat=' + r.cat.trim()] : [])] }) });
    j = await res.json();
  } catch (err) { j = { ok: false, log: err.message }; }
  if (!j.ok) { status('Import failed: ' + name, 'bad'); await notice('Import failed: ' + name, '', j.log || j.error || '(no log)'); return; }
  await loadModels(); curModel = name; kindsPanel(); redraw();
  status(`Imported ${name}: ${j.meta.size.join(' × ')} m, ${j.meta.tris} triangles · rebuilding the game…`, 'good');
}
