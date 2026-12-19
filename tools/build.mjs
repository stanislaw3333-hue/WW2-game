// The one build script (package.json build / watch / check, build-exe.sh): bundles src/boot.js -> app/game.js with esbuild.
//   node tools/build.mjs           minified build to app/ (game.js + assets/), prints the size report
//   node tools/build.mjs --watch   rebuild on save (source maps)
//   node tools/build.mjs --check   bundle check only (npm test): no assets written, pictures and sounds stubbed
// Assets are separate files in app/assets/ (hashed names), not base64 in the bundle:
//   - pictures, sounds: esbuild's file loader. A picture over MAX_TEX px on a side is scaled down first (cached, see capTexture).
//   - baked models (src/models/**/*.json): each mesh's base64 Float32 positions / normals / uvs become one indexed binary file
//     (render/bins.js loads them all before the game starts; app/assets/models.json lists them). Skinned meshes stay as they are.
// The source files are never changed; converted pictures and models are cached in node_modules/.cache/courtyard/.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const WATCH = args.has('--watch'), CHECK = args.has('--check');
const OUT = path.join(repo, CHECK ? '.check' : 'app'), ASSETS = path.join(OUT, 'assets');
const CACHE = path.join(repo, 'node_modules', '.cache', 'courtyard');
const MAX_TEX = 1024;                  // px; larger pictures are scaled down (docs/models.md: 1024 px is the asset quality level)
const KEEP_TEX = new Set(['stg44_tex.png', 'mg42_tex.png', 'sky_night_moon.png']);   // allowed larger: the StG 44's 2x2 atlas of 1024 px sets, the MG 42's 2 x 1 (steel / wood and drum), the whole-sky picture
const BUDGET_JS = 40e6;                // bytes; the report warns when game.js is larger (it is code + level data + model headers)

await import('./levels.mjs');          // src/levels/layouts.js and the imported-model list (only placed models are bundled)

const sha = b => crypto.createHash('sha1').update(b).digest('hex').slice(0, 12);
const pngSize = b => [b.readUInt32BE(16), b.readUInt32BE(20)];

// ---- pictures over MAX_TEX: scaled down (high-quality bicubic, PowerShell System.Drawing on Windows), cached by content hash
function capTexture(file, buf) {
  const [w, h] = pngSize(buf);
  if ((w <= MAX_TEX && h <= MAX_TEX) || KEEP_TEX.has(path.basename(file))) return buf;
  const k = MAX_TEX / Math.max(w, h), nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
  const out = path.join(CACHE, 'tex', `${sha(buf)}_${nw}x${nh}.png`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const ps = `Add-Type -AssemblyName System.Drawing; $s=[System.Drawing.Image]::FromFile('${file}'); $b=New-Object System.Drawing.Bitmap(${nw},${nh},[System.Drawing.Imaging.PixelFormat]::Format32bppArgb); ` +
      `$g=[System.Drawing.Graphics]::FromImage($b); $g.InterpolationMode='HighQualityBicubic'; $g.PixelOffsetMode='HighQuality'; $g.CompositingMode='SourceCopy'; ` +
      `$a=New-Object System.Drawing.Imaging.ImageAttributes; $a.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY); ` +
      `$g.DrawImage($s,(New-Object System.Drawing.Rectangle(0,0,${nw},${nh})),0,0,$s.Width,$s.Height,[System.Drawing.GraphicsUnit]::Pixel,$a); $b.Save('${out}',[System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $b.Dispose(); $s.Dispose()`;
    try { execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'pipe' }); }
    catch (e) { console.warn(`texture cap: could not scale ${path.relative(repo, file)} (${w}x${h}), kept as is: ${String(e.message).split('\n')[0]}`); return buf; }
    console.log(`texture cap: ${path.relative(repo, file)} ${w}x${h} -> ${nw}x${nh}`);
  }
  return fs.readFileSync(out);
}

// ---- baked models: base64 Float32 arrays -> one indexed .bin per model file (positions f32, normals i8 normalised, uvs f32,
// indices u16/u32). Meshes with skin weights (the soldier rig, caps) are left in the JSON for enemies/rig.js.
const bins = new Set();              // asset paths ("assets/x.bin") written by this build: the manifest and the clean-up use it
const f32 = s => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const MODEL_FORMAT = 3;            // bump when the conversion changes, so cached binaries are made again (2: zero normals mended, 3: MODEL_DROP)
// pieces of baked models that come out of their source broken, dropped here: model file -> mesh key -> rule. A rule drops every
// connected piece (triangles joined by shared corners) of at most `tris` triangles wholly inside box [x0, x1, y0, y1, z0, z1] for
// which bad(its bounds) is true. Metres, in the model's own frame
const MODEL_DROP = {
  // the Ferguson TE20 (tools/bake_prop.py): 20 of the grille's slats come out of the source bent up to 0.5 m above the grille frame
  // (0.42-1.19 m) and leaning 0.1-0.23 m out of the nose: the spikes at its front. The frame, the slats in place and the nose stay
  'tractor.json': { frame1: { tris: 4, box: [-1.6, -1.34, 0.6, 1.7, -0.27, 0.26], bad: b => b.x0 < -1.46 || b.y1 > 1.19 } },
  // the farm trailer beside it (an imported model): a 4-triangle sliver stretched 1.9 m from the ground (y 0) up to the bed and
  // across its whole width: the spikes under it. Every other piece of the trailer stays
  'tractor_trailer_farm_trailer_21_.json': { m2: { tris: 4, box: [-1, 1.2, -0.01, 0.8, -0.6, 0.6], bad: b => b.y0 < 0.05 && b.x1 - b.x0 > 1.5 && b.z1 - b.z0 > 1 } },
};
function dropPieces(file, m, P, N, U) {
  const rule = MODEL_DROP[path.basename(file)]?.[m.mat]; if (!rule) return [P, N, U];
  const n = P.length / 9, par = Array.from({ length: n }, (_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const at = new Map();
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const v = (t * 3 + k) * 3, q = `${P[v]},${P[v + 1]},${P[v + 2]}`; if (at.has(q)) { const a = find(at.get(q)), b = find(t); if (a !== b) par[a] = b; } else at.set(q, t); }
  const pieces = new Map();
  for (let t = 0; t < n; t++) {
    const r = find(t); let p = pieces.get(r); if (!p) pieces.set(r, p = { tris: 0, b: [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity] });
    p.tris++; for (let k = 0; k < 9; k++) { const a = k % 3, v = P[t * 9 + k]; p.b[a * 2] = Math.min(p.b[a * 2], v); p.b[a * 2 + 1] = Math.max(p.b[a * 2 + 1], v); }
  }
  const B = rule.box, gone = new Set();
  for (const [r, p] of pieces) {
    const b = p.b, inside = [0, 1, 2].every(a => b[a * 2] >= B[a * 2] && b[a * 2 + 1] <= B[a * 2 + 1]);
    if (p.tris <= rule.tris && inside && rule.bad({ x0: b[0], x1: b[1], y0: b[2], y1: b[3], z0: b[4], z1: b[5] })) gone.add(r);
  }
  if (!gone.size) { console.warn(`model fix: ${path.basename(file)} ${m.mat}: nothing matched MODEL_DROP (the model changed?)`); return [P, N, U]; }
  const keep = []; for (let t = 0; t < n; t++) if (!gone.has(find(t))) keep.push(t);
  const pick = (A, w) => { const o = new Float32Array(keep.length * 3 * w); keep.forEach((t, j) => o.set(A.subarray(t * 3 * w, (t + 1) * 3 * w), j * 3 * w)); return o; };
  console.log(`model fix: ${path.basename(file)} ${m.mat}: dropped ${gone.size} broken piece${gone.size > 1 ? "s" : ""} (${n - keep.length} triangles)`);
  return [pick(P, 3), pick(N, 3), pick(U, 2)];
}
function convertModel(file, text) {
  const drop = MODEL_DROP[path.basename(file)], key = sha(MODEL_FORMAT + text + (drop ? JSON.stringify(drop, (k, v) => (typeof v === 'function' ? String(v) : v)) : ''));   // a changed MODEL_DROP rule converts it again
  const metaFile = path.join(CACHE, 'models', key + '.json'), binFile = path.join(CACHE, 'models', key + '.bin');
  let meta;
  if (fs.existsSync(metaFile) && fs.existsSync(binFile)) meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  else {
    const data = JSON.parse(text), parts = []; let off = 0;
    const push = arr => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), at = off; parts.push(b); off += b.length; const pad = (4 - off % 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; } return at; };
    for (const m of data.meshes || []) {
      if (typeof m.pos !== 'string' || typeof m.nrm !== 'string' || typeof m.uv !== 'string' || m.skin !== undefined) continue;
      const [P, N, U] = dropPieces(file, m, f32(m.pos), f32(m.nrm), f32(m.uv)), n = P.length / 3;
      // a zero normal (some imported meshes have them) makes the shader's normalize() NaN: lighting goes wrong in glitchy shards.
      // It takes its triangle's face normal instead (straight up if the triangle has no area)
      for (let i = 0; i < n; i++) {
        if (Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) > 0.5) continue;
        const t = i - i % 3, a = t * 3, b = a + 3, c = a + 6;
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
        let fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx; const l = Math.hypot(fx, fy, fz);
        if (l > 1e-12) { fx /= l; fy /= l; fz /= l; } else { fx = 0; fy = 1; fz = 0; }
        N[i * 3] = fx; N[i * 3 + 1] = fy; N[i * 3 + 2] = fz;
      }
      const map = new Map(), pos = [], nrm = [], uv = [], idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) {
        const nx = Math.round(N[i * 3] * 127), ny = Math.round(N[i * 3 + 1] * 127), nz = Math.round(N[i * 3 + 2] * 127);
        const k = `${P[i * 3]},${P[i * 3 + 1]},${P[i * 3 + 2]},${nx},${ny},${nz},${U[i * 2]},${U[i * 2 + 1]}`;
        let j = map.get(k);
        if (j === undefined) { j = map.size; map.set(k, j); pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nrm.push(nx, ny, nz); uv.push(U[i * 2], U[i * 2 + 1]); }
        idx[i] = j;
      }
      const vc = map.size, big = vc > 65535;
      m.bin = { vc, ic: n, big, p: push(new Float32Array(pos)), n: push(new Int8Array(nrm)), u: push(new Float32Array(uv)), i: push(big ? idx : Uint16Array.from(idx)) };
      delete m.pos; delete m.nrm; delete m.uv;
    }
    fs.mkdirSync(path.dirname(binFile), { recursive: true });
    fs.writeFileSync(binFile, Buffer.concat(parts));
    fs.writeFileSync(metaFile, JSON.stringify(data));
    meta = data;
  }
  if (!(meta.meshes || []).some(m => m.bin)) return text;   // nothing converted (e.g. the rig): bundled as before
  const name = `assets/${path.basename(file, '.json')}-${key}.bin`;
  if (!CHECK) { fs.mkdirSync(ASSETS, { recursive: true }); fs.copyFileSync(binFile, path.join(OUT, name)); }
  bins.add(name);
  for (const m of meta.meshes) if (m.bin) m.bin.url = name;
  return JSON.stringify(meta);
}

const assetsPlugin = {
  name: 'courtyard-assets',
  setup(b) {
    // byte-identical pictures under different names resolve to the first one seen: one file in app/assets, one image in the game
    const firstByHash = new Map(), hashOf = new Map();
    b.onResolve({ filter: /\.png$/ }, a => {
      const p = path.resolve(a.resolveDir, a.path);
      if (!fs.existsSync(p)) return undefined;
      const st = fs.statSync(p), k = p + '|' + st.mtimeMs + '|' + st.size;
      let h = hashOf.get(k); if (!h) hashOf.set(k, h = sha(fs.readFileSync(p)));
      if (!firstByHash.has(h)) firstByHash.set(h, p);
      return { path: firstByHash.get(h) };
    });
    b.onLoad({ filter: /\.png$/ }, a => CHECK ? { contents: '', loader: 'empty' } : { contents: capTexture(a.path, fs.readFileSync(a.path)), loader: 'file' });
    b.onLoad({ filter: /[\\/]src[\\/]models[\\/].*\.json$/ }, a => ({ contents: convertModel(a.path, fs.readFileSync(a.path, 'utf8')), loader: 'json' }));
  },
};

const report = {
  name: 'courtyard-report',
  setup(b) {
    b.onStart(() => { bins.clear(); });
    b.onEnd(r => {
      if (r.errors.length) return;
      if (CHECK) { console.log('check ok'); return; }
      // the model list render/bins.js loads before the game starts
      fs.mkdirSync(ASSETS, { recursive: true });
      fs.writeFileSync(path.join(ASSETS, 'models.json'), JSON.stringify([...bins].sort()));
      // drop assets left over from earlier builds (hashed names change with the content)
      const keep = new Set(['models.json', ...[...bins].map(n => path.basename(n)), ...Object.keys(r.metafile.outputs).map(o => path.basename(o))]);
      for (const n of fs.readdirSync(ASSETS)) if (!keep.has(n)) fs.rmSync(path.join(ASSETS, n), { force: true });
      const js = fs.statSync(path.join(OUT, 'game.js')).size;
      let assets = 0; for (const n of fs.readdirSync(ASSETS)) assets += fs.statSync(path.join(ASSETS, n)).size;
      const mb = x => (x / 1e6).toFixed(1) + ' MB';
      console.log(`built app/game.js ${mb(js)} + app/assets ${mb(assets)} (${fs.readdirSync(ASSETS).length} files, ${bins.size} model files)`);
      if (js > BUDGET_JS) console.warn(`size budget: game.js is over ${mb(BUDGET_JS)}: something large is bundled as code (tools/build.mjs)`);
    });
  },
};

const opts = {
  entryPoints: [path.join(repo, 'src', 'boot.js')], bundle: true, outfile: path.join(OUT, 'game.js'),
  minify: !WATCH && !CHECK, sourcemap: WATCH, metafile: true, logLevel: 'warning',
  loader: { '.mp3': CHECK ? 'empty' : 'file', '.wav': CHECK ? 'empty' : 'file', '.jpg': CHECK ? 'empty' : 'file' },   // (.jpg: full-screen pictures such as briefings, not capped)
  assetNames: 'assets/[name]-[hash]', publicPath: './',
  plugins: [assetsPlugin, report],
};
if (WATCH) { const ctx = await esbuild.context(opts); await ctx.watch(); console.log('watching src/ ...'); }
else {
  try { await esbuild.build(opts); }
  catch { process.exit(1); }
}
