// Batch model import: bakes every entry of a list file, a few Blender runs at a time.
//   node tools/import_batch.mjs <list.txt> [parallel=3]
//   node tools/import_batch.mjs --pieces <file in courtyard-assets> [opts]     only lists the pieces "split" would make
// list.txt: one model per line, "<file in courtyard-assets> | <name> | <options>" (# starts a comment), e.g.
//   models/Vehicles/pzkpfw-iv.zip | panzer_4 | cat=vehicles length=7.0 tris=12000
// The option "split" bakes every piece of a pack or scene as its own model, named <name>_<piece>, all at the pack's one scale
// (length=/height= size the whole pack); mintris= leaves out pieces under that many triangles (default 12).
// A name already imported is skipped unless the line ends in "!". Each model's log goes to <temp>/courtyard-import/<name>.log.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { listPieces, pieceJobs, writeList, dedupeTextures } from './import_model.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.resolve(repo, '..', 'courtyard-assets');
const [list, parArg = '3', ...more] = process.argv.slice(2);
const par = list === '--pieces' ? parArg : (parseInt(String(parArg).replace(/^parallel=/, ''), 10) || 3);   // "3" or "parallel=3" (as docs/models.md writes it)
if (!list) { console.error('usage: node tools/import_batch.mjs <list.txt> [parallel] | --pieces <file> [opts]'); process.exit(1); }
const has = n => fs.existsSync(path.join(repo, 'src', 'models', 'props', n + '.meta.json'));
const dims = (lo, hi) => lo.map((v, i) => (hi[i] - v).toFixed(2)).join(' x ');

if (list === '--pieces') {
  const r = listPieces(path.resolve(ASSETS, par), more);
  if (!r.ok) { console.error(r.log); process.exit(1); }
  console.log(r.log); console.log('pack', dims(r.lo, r.hi), '(file units, x y z-up)');
  for (const g of r.groups) console.log(`  ${g.name.padEnd(36)} ${String(g.tris).padStart(7)} tris  ${dims(g.lo, g.hi)}${g.copies > 1 ? '  x' + g.copies : ''}  ${g.parts.length} part(s)`);
  console.log(pieceJobs(r, 'p', more).length, 'pieces would be made');
  process.exit(0);
}

const jobs = [];
for (const l of fs.readFileSync(list, 'utf8').split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean)) {
  const force = l.endsWith('!'), [src, name, o = ''] = l.replace(/!$/, '').split('|').map(s => s.trim()), opts = o.split(/\s+/).filter(Boolean);
  if (!opts.includes('split')) { if (force || !has(name)) jobs.push({ src: path.resolve(ASSETS, src), name, opts }); continue; }
  const r = listPieces(path.resolve(ASSETS, src), opts.filter(x => /^(drop|keep|inner)=/.test(x)));
  if (!r.ok) { console.log('FAILED listing ' + name + ': ' + r.log.slice(-300)); continue; }
  const pj = pieceJobs(r, name, opts);
  console.log(`${name}: ${pj.length} pieces`);
  for (const j of pj) if (force || !has(j.name)) jobs.push({ src: path.resolve(ASSETS, src), name: j.name, opts: j.opts });
}

const logs = path.join(os.tmpdir(), 'courtyard-import'); fs.mkdirSync(logs, { recursive: true });
const t0 = Date.now(), done = [];
const run = j => new Promise(res => {
  const p = spawn(process.execPath, [path.join(repo, 'tools', 'import_model.mjs'), j.src, j.name, ...j.opts], { cwd: repo, windowsHide: true, env: { ...process.env, IMPORT_BATCH: '1' } });   // (shared pictures and the list: once, below)
  let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => {
    fs.writeFileSync(path.join(logs, j.name + '.log'), out);
    const line = (out.match(/^imported .*$/m) || [])[0];
    const r = code === 0 ? line : 'FAILED ' + j.name + ': ' + (out.match(/IMPORT ERROR.*|Error.*/) || ['see ' + path.join(logs, j.name + '.log')])[0];
    done.push(r); console.log(`[${done.length}/${jobs.length} ${Math.round((Date.now() - t0) / 1000)}s] ${r}`); res();
  });
});
const queue = [...jobs];
await Promise.all(Array.from({ length: Math.max(1, +par) }, async () => { while (queue.length) await run(queue.shift()); }));
dedupeTextures(); writeList();
console.log(`batch done: ${done.filter(d => !d.startsWith('FAILED')).length} imported, ${done.filter(d => d.startsWith('FAILED')).length} failed`);
