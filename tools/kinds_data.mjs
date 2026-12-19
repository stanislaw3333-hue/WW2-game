// What the layouts need beyond their own text, read from src/world/layout/kinds.js (data only, no imports, so it is evaluated here as
// it stands on disk, without the module cache: a watch rebuild sees edits at once):
//   usedByLayouts() -> { pictures: Set of texture IDs, models: Set of imported model names } that forest styles, planted areas (meadow,
//   scrub, woods), line kinds with a picture (shrub wall) and wooden signs (their default wood) bring into a level, for the kinds and styles its layout.json uses.
// tools/texlib.mjs copies those pictures in; tools/import_model.mjs bundles those models.
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KINDS = path.join(repo, 'src', 'world', 'layout', 'kinds.js');

export function kindsData() {
  const text = fs.readFileSync(KINDS, 'utf8').replace(/^export\s+/gm, '');
  return vm.runInNewContext(text + '\n;({ AREAS, LINES, FOREST_STYLES, WOODS_STYLE, SIGN })', {}, { filename: KINDS });
}

export function usedByLayouts() {
  const K = kindsData(), pictures = new Set(), models = new Set(), dir = path.join(repo, 'src', 'levels');
  const addStyle = (st, woods) => {   // a forest edge: the style's pictures; woods: its tree models
    const S = K.FOREST_STYLES[st]; if (!S) return;
    if (woods) { for (const m of S.trees || []) models.add(m); return; }
    for (const k of ['under', 'crowns', 'back', 'cards', 'clump']) for (const p of S[k] || []) pictures.add(p);
  };
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, d.name, 'layout.json');
    if (!d.isDirectory() || !fs.existsSync(f)) continue;
    let doc; try { doc = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    for (const s of doc.shapes || []) {
      const woods = s.type === 'area' && s.kind === 'woods';
      if (woods) addStyle(s.style || K.WOODS_STYLE, true); else if (s.style) addStyle(s.style, false);
      const A = s.type === 'area' && K.AREAS[s.kind], L = s.type === 'line' && K.LINES[s.kind];
      if (A?.tufts) for (const p of A.tufts.pics) pictures.add(p);
      if (A?.models) for (const m of A.models) models.add(m);
      if (L?.pic) pictures.add(L.pic);
      if (s.type === 'point' && s.kind === 'signpost') pictures.add(K.SIGN.wood);   // a wooden sign's default wood
    }
  }
  return { pictures, models };
}
