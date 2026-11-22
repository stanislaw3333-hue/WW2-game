// Texture library page: browse the MOH texture folder, tag and star pictures, and give game material slots a picture.
// Served by tools/serve.js at /texlib/; Save writes src/render/texlib.json, then the server runs tools/texlib.mjs (copies the slot
// pictures into src/pack/lib/, writes src/render/texlib.js) and rebuilds the game. Guide: docs/texture-library.md.
import { TEXTURE_SLOTS } from '/src/world/layout/kinds.js';

const $ = id => document.getElementById(id);
const PAGE = 120, GROUPS = ['wall', 'floor', 'roof', 'ground', 'other'];
let cat = [], lib = { slots: {}, tags: {}, stars: [] }, view = 'All', page = 0, list = [], sel = null, slotSel = null, dirty = false;
const pic = f => '/moh/' + f.split('/').map(encodeURIComponent).join('/');
const tagsOf = f => lib.tags[f] || [];
const starred = f => lib.stars.includes(f);
const slotsUsing = f => Object.entries(lib.slots).filter(([, s]) => s.file === f).map(([n]) => n);
const setDirty = v => { dirty = v; $('save').classList.toggle('dirty', v); $('save').textContent = v ? 'Save •' : 'Save'; };
const status = (t, c = '') => { $('status').textContent = t; $('status').className = c; };
const allSlots = () => { const o = {}; for (const [k, v] of Object.entries(TEXTURE_SLOTS)) o[k] = { group: v.group, note: v.note, builtin: true }; for (const [k, v] of Object.entries(lib.slots)) o[k] = { ...(o[k] || {}), group: v.group || o[k]?.group || 'other' }; return o; };

// ------------------------------------------------------------------ left: what to show
function leftPanel() {
  const counts = {};
  for (const p of cat) counts[p.c] = (counts[p.c] || 0) + 1;
  const special = [['All', cat.length], ['Starred', lib.stars.length], ['Tagged', Object.keys(lib.tags).length], ['In slots', new Set(Object.values(lib.slots).map(s => s.file)).size]];
  const row = ([name, n], box) => { const d = document.createElement('div'); d.className = 'cat' + (view === name ? ' on' : ''); d.innerHTML = `<span>${name}</span><span>${n}</span>`; d.onclick = () => { view = name; page = 0; refresh(); }; box.appendChild(d); };
  $('special').innerHTML = ''; special.forEach(r => row(r, $('special')));
  $('cats').innerHTML = ''; Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0])).forEach(r => row(r, $('cats')));
}

// ------------------------------------------------------------------ middle: the grid
function filtered() {
  const q = $('search').value.trim().toLowerCase(), min = +$('minSize').value;
  const inSlots = new Set(Object.values(lib.slots).map(s => s.file));
  return cat.filter(p => {
    if (view === 'Starred' && !starred(p.f)) return false;
    if (view === 'Tagged' && !tagsOf(p.f).length) return false;
    if (view === 'In slots' && !inSlots.has(p.f)) return false;
    if (!['All', 'Starred', 'Tagged', 'In slots'].includes(view) && p.c !== view) return false;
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
  const slots = allSlots(), used = slotsUsing(p.f), groupOf = n => slots[n]?.group || 'other';
  const tagList = [...new Set(Object.values(lib.tags).flat())].sort();
  D.innerHTML = `<h3>Picture</h3>
    <div id="preview"><img id="big" src="${pic(p.f)}"><canvas id="tiled" width="150" height="150" title="Laid 3 × 3: seams show where the picture does not repeat cleanly"></canvas></div>
    <p class="note">${p.f}<br>${p.w} × ${p.h} px · <span id="seam">checking seams…</span>${used.length ? '<br>In slots: <b style="color:var(--acc)">' + used.join(', ') + '</b>' : ''}</p>
    <div class="btns"><button id="star">${starred(p.f) ? '★ Starred' : '☆ Star'} <kbd>S</kbd></button></div>
    <h3>Tags</h3>
    <div class="chips" id="tags"></div>
    <div class="row"><input id="tagIn" placeholder="add tags: concrete, wall, dirty (Enter)"></div>
    <div class="chips" id="sugg"></div>
    <h3>Use in the game</h3>
    <div class="row"><span>Slot</span><select id="slotPick">${GROUPS.map(g => `<optgroup label="${g}">${Object.entries(slots).filter(([n]) => groupOf(n) === g).map(([n]) => `<option value="${n}"${(slotSel || used[0]) === n ? ' selected' : ''}>${n}${lib.slots[n] ? ' ✓' : ''}</option>`).join('')}</optgroup>`).join('')}</select></div>
    <div class="row"><span>Metres per repeat</span><input id="tileIn" type="number" step="0.1" min="0.2" value="${lib.slots[slotSel || used[0]]?.tile ?? 2.5}"></div>
    <div class="btns"><button id="assign">Use for this slot</button></div>
    <p class="note" id="slotNote"></p>`;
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
  const note = () => { const n = $('slotPick').value; $('slotNote').textContent = (slots[n]?.note || 'your own slot') + (lib.slots[n] && lib.slots[n].file !== p.f ? ' · now uses another picture' : ''); };
  $('slotPick').onchange = () => { slotSel = $('slotPick').value; $('tileIn').value = lib.slots[slotSel]?.tile ?? 2.5; note(); };
  note();
  $('assign').onclick = () => {
    const n = $('slotPick').value; slotSel = n;
    lib.slots[n] = { file: p.f, tile: +$('tileIn').value || 2.5, group: slots[n]?.group || 'other' };
    setDirty(true); leftPanel(); slotsPanel(); grid(); detail();
  };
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

// ------------------------------------------------------------------ right: the slots
function slotsPanel() {
  const S = $('slots'), slots = allSlots(); S.innerHTML = '';
  for (const g of GROUPS) {
    const names = Object.keys(slots).filter(n => (slots[n].group || 'other') === g);
    if (!names.length) continue;
    const h = document.createElement('h3'); h.textContent = g; S.appendChild(h);
    for (const n of names) {
      const s = lib.slots[n], d = document.createElement('div'); d.className = 'slot' + (slotSel === n ? ' on' : '');
      d.innerHTML = `${s ? `<img src="${pic(s.file)}">` : '<span class="none">built-in</span>'}<div><div class="name">${n}${slots[n].builtin ? '' : ' <span style="color:var(--dim)">(new)</span>'}</div><div class="desc">${slots[n].note || 'your own slot'}</div></div>`
        + `<div>${s ? `<input type="number" step="0.1" min="0.2" value="${s.tile}" title="metres per repeat"> <button title="back to the built-in picture">×</button>` : ''}</div>`;
      d.onclick = e => {
        if (e.target.tagName === 'INPUT') return;
        if (e.target.tagName === 'BUTTON') { delete lib.slots[n]; setDirty(true); slotsPanel(); grid(); detail(); return; }
        slotSel = n;
        if (s) { const p = cat.find(q => q.f === s.file); if (p) { view = p.c; $('search').value = ''; list = filtered(); page = Math.floor(list.indexOf(p) / PAGE); refresh(); select(p); } }
        else { slotsPanel(); detail(); }
      };
      const inp = d.querySelector('input'); if (inp) inp.onchange = () => { s.tile = +inp.value || 2.5; setDirty(true); };
      S.appendChild(d);
    }
  }
}
$('newSlot').onclick = () => {
  const n = prompt('New slot name (letters and digits, e.g. wallpaperRed):');
  if (!n) return;
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(n)) { alert('Letters, digits and _ only, starting with a letter.'); return; }
  const g = prompt('Group: wall, floor, roof, ground or other', 'wall');
  if (!GROUPS.includes(g)) { alert('Use one of: ' + GROUPS.join(', ')); return; }
  if (!sel) { alert('Pick the picture for it first.'); return; }
  lib.slots[n] = { file: sel.f, tile: 2.5, group: g }; slotSel = n; setDirty(true); slotsPanel(); grid(); detail();
};

// ------------------------------------------------------------------ saving, keys, start
async function save() {
  status('Saving…');
  const r = await fetch('/api/texlib', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lib) });
  if (!r.ok) { status('Save failed: ' + await r.text(), 'bad'); return; }
  const { slots, warn, build } = await r.json();
  setDirty(false); status(`Saved · ${slots} slot(s) copied · rebuilding the game…` + (warn.length ? ' · ' + warn.join('; ') : ''), warn.length ? 'bad' : '');
  for (let i = 0; i < 240; i++) {
    await new Promise(res => setTimeout(res, 500));
    const b = await (await fetch('/api/build')).json();
    if (b.n > build && !b.busy) { status(b.ok ? `Saved · ${slots} slot(s) · game rebuilt (${(b.ms / 1000).toFixed(1)} s)` : 'Saved, but the game build failed (see the server log)', b.ok ? 'good' : 'bad'); return; }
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
