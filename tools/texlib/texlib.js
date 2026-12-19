// Texture library page: browse the MOH texture folder, tag and star pictures (the level editor's texture picker searches the tags), copy
// a picture's texture ID. Served by tools/serve.js at /texlib/; Save writes src/render/texlib.json (tags, stars, and the slots made before
// slots were dropped: listed on the right, removable), then the server runs tools/texlib.mjs and rebuilds the game. Guide: docs/texture-library.md.

const $ = id => document.getElementById(id);
const PAGE = 120;
let cat = [], lib = { slots: {}, tags: {}, stars: [] }, view = 'All', page = 0, list = [], sel = null, dirty = false;
const pic = f => '/moh/' + f.split('/').map(encodeURIComponent).join('/');
const tagsOf = f => lib.tags[f] || [];
// a picture's texture ID: its file name without .png. Pasted into any Texture field in the level editor it is used as it is (the build
// copies the picture in; tools/texlib.mjs): no slot, no Save. "<id>@3" there = 3 m per repeat.
const idOf = f => f.split('/').pop().replace(/.png$/i, '');
async function copyId(f) {
  const id = idOf(f);
  try { await navigator.clipboard.writeText(id); }
  catch { const t = document.createElement('textarea'); t.value = id; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
  status('Copied texture ID ' + id + ' (in the level editor the 🖼 button picks pictures without it)', 'good');
}
const starred = f => lib.stars.includes(f);
const slotsUsing = f => Object.entries(lib.slots).filter(([, s]) => s.file === f).map(([n]) => n);
const setDirty = v => { dirty = v; $('save').classList.toggle('dirty', v); $('save').textContent = v ? 'Save •' : 'Save'; };
const status = (t, c = '') => { $('status').textContent = t; $('status').className = c; };

// ------------------------------------------------------------------ left: what to show
function leftPanel() {
  const counts = {};
  for (const p of cat) counts[p.c] = (counts[p.c] || 0) + 1;
  const special = [['All', cat.length], ['Starred', lib.stars.length], ['Tagged', Object.keys(lib.tags).length]];
  const row = ([name, n], box) => { const d = document.createElement('div'); d.className = 'cat' + (view === name ? ' on' : ''); d.innerHTML = `<span>${name}</span><span>${n}</span>`; d.onclick = () => { view = name; page = 0; refresh(); }; box.appendChild(d); };
  $('special').innerHTML = ''; special.forEach(r => row(r, $('special')));
  $('cats').innerHTML = ''; Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0])).forEach(r => row(r, $('cats')));
}

// ------------------------------------------------------------------ middle: the grid
function filtered() {
  const q = $('search').value.trim().toLowerCase(), min = +$('minSize').value;
  return cat.filter(p => {
    if (view === 'Starred' && !starred(p.f)) return false;
    if (view === 'Tagged' && !tagsOf(p.f).length) return false;
    if (!['All', 'Starred', 'Tagged'].includes(view) && p.c !== view) return false;
    if (min && Math.max(p.w, p.h) < min) return false;
    if (q && !q.split(/\s+/).every(w => p.f.toLowerCase().includes(w) || tagsOf(p.f).some(t => t.includes(w)))) return false;
    return true;
  });
}
function grid() {
  list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / PAGE)); page = Math.min(page, pages - 1);
  for (const id of ['pager', 'pager2']) {
    const P = $(id); P.innerHTML = '';
    const b = (t, p, on) => { const e = document.createElement('button'); e.textContent = t; e.disabled = p < 0 || p >= pages; e.classList.toggle('on', !!on); e.onclick = () => { page = p; grid(); $('grid').parentElement.scrollTop = 0; }; P.appendChild(e); };
    const info = document.createElement('span'); info.textContent = `${view} · ${list.length} pictures · page ${page + 1} of ${pages}`;
    b('‹', page - 1); P.appendChild(info); b('›', page + 1);
  }
  const G = $('grid'); G.innerHTML = '';
  list.slice(page * PAGE, page * PAGE + PAGE).forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'cell' + (sel === p ? ' on' : ''); d.title = `${p.f}\n${p.w}×${p.h}${tagsOf(p.f).length ? '\ntags: ' + tagsOf(p.f).join(', ') : ''}`;
    const used = slotsUsing(p.f);
    d.innerHTML = `<img loading="lazy" decoding="async" src="${pic(p.f)}"><span class="num">${page * PAGE + i + 1}</span>${starred(p.f) ? '<span class="star">★</span>' : ''}${used.length ? `<span class="badge">${used.join(', ')}</span>` : tagsOf(p.f).length ? `<span class="badge" style="color:#ccc">${tagsOf(p.f).join(', ')}</span>` : ''}`;
    const cp = document.createElement('button'); cp.className = 'copyid'; cp.textContent = 'ID'; cp.title = 'Copy this texture ID (' + idOf(p.f) + ') to paste into a Texture field in the level editor';
    cp.onclick = e => { e.stopPropagation(); copyId(p.f); };
    d.appendChild(cp);
    d.onclick = () => select(p);
    G.appendChild(d);
  });
}

// ------------------------------------------------------------------ right: the picked picture
function select(p) {
  sel = p;
  document.querySelectorAll('.cell.on').forEach(e => e.classList.remove('on'));
  const i = list.indexOf(p) - page * PAGE; if (i >= 0) $('grid').children[i]?.classList.add('on');
  detail();
}
function detail() {
  const D = $('detail'), p = sel;
  if (!p) return;
  const used = slotsUsing(p.f);
  const tagList = [...new Set(Object.values(lib.tags).flat())].sort();
  D.innerHTML = `<h3>Picture</h3>
    <div id="preview"><img id="big" src="${pic(p.f)}"><canvas id="tiled" width="150" height="150" title="Laid 3 × 3: seams show where the picture does not repeat cleanly"></canvas></div>
    <p class="note">${p.f}<br>${p.w} × ${p.h} px · <span id="seam">checking seams…</span>${used.length ? '<br>In slots: <b style="color:var(--acc)">' + used.join(', ') + '</b>' : ''}</p>
    <div class="row"><span>Texture ID</span><code id="texId" style="user-select:all;overflow-wrap:anywhere">${idOf(p.f)}</code></div>
    <div class="btns"><button id="copyId" title="Paste it into any Texture field in the level editor: no slot or Save needed">Copy ID</button><button id="star">${starred(p.f) ? '★ Starred' : '☆ Star'} <kbd>S</kbd></button></div>
    <h3>Tags</h3>
    <div class="chips" id="tags"></div>
    <div class="row"><input id="tagIn" placeholder="add tags: concrete, wall, dirty (Enter)"></div>
    <div class="chips" id="sugg"></div>`;
  const chips = () => {
    $('tags').innerHTML = tagsOf(p.f).map(t => `<span class="chip" title="remove">${t} ×</span>`).join('') || '<span class="note">no tags yet</span>';
    $('tags').querySelectorAll('.chip').forEach((c, i) => c.onclick = () => { const t = tagsOf(p.f).slice(); t.splice(i, 1); setTags(p.f, t); chips(); });
    const mine = new Set(tagsOf(p.f));
    $('sugg').innerHTML = tagList.filter(t => !mine.has(t)).slice(0, 30).map(t => `<span class="chip sugg" title="add">+ ${t}</span>`).join('');
    $('sugg').querySelectorAll('.chip').forEach(c => c.onclick = () => { setTags(p.f, [...tagsOf(p.f), c.textContent.slice(2)]); chips(); });
  };
  chips();
  $('tagIn').onkeydown = e => { if (e.key === 'Enter') { const add = e.target.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean); setTags(p.f, [...new Set([...tagsOf(p.f), ...add])]); e.target.value = ''; chips(); } };
  $('star').onclick = () => toggleStar(p.f);
  $('copyId').onclick = () => copyId(p.f);
  // tiled preview and a seam check: compare the picture's opposite edges with its neighbouring columns / rows
  const img = new Image(); img.src = pic(p.f);
  img.onload = () => {
    const T = $('tiled'); if (!T) return;
    const c = T.getContext('2d'); c.imageSmoothingEnabled = false;
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) c.drawImage(img, x * 50, y * 50, 50, 50);
    const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'); g.drawImage(img, 0, 0, S, S);
    const d = g.getImageData(0, 0, S, S).data, px = (x, y) => (y * S + x) * 4;
    const diff = (a, b) => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]);
    let edgeX = 0, edgeY = 0, inner = 0, n = 0;
    for (let i = 0; i < S; i++) { edgeX += diff(px(0, i), px(S - 1, i)); edgeY += diff(px(i, 0), px(i, S - 1)); }
    for (let i = 0; i < S; i++) for (let j = 1; j < S; j += 4) { inner += diff(px(j, i), px(j - 1, i)) + diff(px(i, j), px(i, j - 1)); n += 2; }
    const r = Math.max(edgeX, edgeY) / S / Math.max(1, inner / n);
    const el = $('seam'); if (el) el.innerHTML = r < 1.6 ? '<span style="color:var(--good)">repeats cleanly</span>' : r < 3 ? '<span style="color:var(--acc)">faint seam</span>' : '<span style="color:var(--bad)">visible seam (not tileable)</span>';
  };
}
function setTags(f, t) { if (t.length) lib.tags[f] = t; else delete lib.tags[f]; setDirty(true); leftPanel(); }
function toggleStar(f) { lib.stars = starred(f) ? lib.stars.filter(s => s !== f) : [...lib.stars, f]; setDirty(true); leftPanel(); grid(); detail(); }

// ------------------------------------------------------------------ right: slots made before (a slot gave a game material its picture
// everywhere; new ones are no longer made: pictures are picked per surface in the level editor). × drops one (Save to apply).
function slotsPanel() {
  const S = $('slots'); S.innerHTML = '';
  const names = Object.keys(lib.slots); if (!names.length) return;
  const h = document.createElement('h3'); h.textContent = 'Older slots still in use'; S.appendChild(h);
  for (const n of names) {
    const sl = lib.slots[n], d = document.createElement('div'); d.className = 'slot';
    d.innerHTML = `<img src="${pic(sl.file)}"><div><div class="name">${n}</div><div class="desc">every ${n} surface in the game uses this picture</div></div><div><button title="drop it: ${n} goes back to its built-in picture">×</button></div>`;
    d.querySelector('button').onclick = () => { delete lib.slots[n]; setDirty(true); slotsPanel(); grid(); };
    d.querySelector('img').onclick = () => { const p = cat.find(q => q.f === sl.file); if (p) { view = p.c; $('search').value = ''; list = filtered(); page = Math.floor(list.indexOf(p) / PAGE); refresh(); select(p); } };
    S.appendChild(d);
  }
}

// ------------------------------------------------------------------ saving, keys, start
async function save() {
  status('Saving…');
  const r = await fetch('/api/texlib', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lib) });
  if (!r.ok) { status('Save failed: ' + await r.text(), 'bad'); return; }
  const { warn, build } = await r.json();
  setDirty(false); status('Saved · rebuilding the game…' + (warn.length ? ' · ' + warn.join('; ') : ''), warn.length ? 'bad' : '');
  for (let i = 0; i < 240; i++) {
    await new Promise(res => setTimeout(res, 500));
    const b = await (await fetch('/api/build')).json();
    if (b.n > build && !b.busy) { status(b.ok ? `Saved · game rebuilt (${(b.ms / 1000).toFixed(1)} s)` : 'Saved, but the game build failed (see the server log)', b.ok ? 'good' : 'bad'); return; }
  }
}
$('save').onclick = save;
function refresh() { leftPanel(); grid(); }
$('search').oninput = () => { page = 0; grid(); };
$('minSize').onchange = () => { page = 0; grid(); };
addEventListener('keydown', e => {
  if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (/INPUT|SELECT/.test(document.activeElement?.tagName)) return;
  if (!sel) return;
  const i = list.indexOf(sel);
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const j = Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
    if (Math.floor(j / PAGE) !== page) { page = Math.floor(j / PAGE); grid(); }
    select(list[j]); $('grid').children[j - page * PAGE]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key.toLowerCase() === 's') toggleStar(sel.f);
});
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

(async () => {
  status('Loading the catalogue…');
  try {
    [cat, lib] = await Promise.all([fetch('/api/texlib/catalog').then(r => r.json()), fetch('/api/texlib').then(r => r.json())]);
    lib.slots = lib.slots || {}; lib.tags = lib.tags || {}; lib.stars = lib.stars || [];
    status(cat.length ? `${cat.length} pictures` : 'No pictures found: set MOH_DIR or put the MOH folder at ../courtyard-assets/MOH sorted', cat.length ? '' : 'bad');
    refresh(); slotsPanel();
  } catch (err) { status('Cannot reach the dev server API: ' + err.message, 'bad'); }
})();
