// Cuts three compilation recordings into one-sound clips, packed in src/audio/clips/sfx_pack.mp3 + sfx_pack.json
// (every clip its own small mp3, concatenated; the json lists [byte offset, byte length] per clip, per pool; audio.js decodes them all):
//   typewriter  audio/background/freesound_community-typewriter-machine-64191.mp3   one key stroke per clip (the title typewriter, ui/typewriter.js)
//   flyby       audio/Effects/Bullets Fly By Sound Effect.mp3                      a round whizzing past the player (enemies/combat.js nearMiss)
//   ricochet    audio/Effects/Bullet Ricochet Sound Effects [High Quality].mp3     a round whining off a surface; used with the fly-bys
//   node tools/cut_sfx.mjs [--list]   (--list prints the found sounds and writes nothing). Tune POOLS below, rerun, `npm run build`.
// Sounds are found by energy: a run above `thr` dB under the file's loudest frame, ended by `gap` s under it; each is trimmed,
// padded, faded and levelled to `level` dB (mean), then soft-limited.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO = path.join(ROOT, '..', 'courtyard-assets', 'audio');
const OUT = path.join(ROOT, 'src', 'audio', 'clips');
const SR = 44100, FRAME = 0.005;   // 5 ms envelope frames
const POOLS = {
  typewriter: { file: 'background/freesound_community-typewriter-machine-64191.mp3', thr: 25, gap: 0.02, min: 0.03, max: 0.5, pre: 0.01, post: 0.04, level: -16, br: '64k' },
  flyby:      { file: 'Effects/Bullets Fly By Sound Effect.mp3',                    thr: 30, gap: 0.12, min: 0.12, max: 2.0, pre: 0.05, post: 0.1,  level: -16, br: '64k' },
  ricochet:   { file: 'Effects/Bullet Ricochet Sound Effects [High Quality].mp3',    thr: 30, gap: 0.2,  min: 0.15, max: 3.0, pre: 0.05, post: 0.1,  level: -16, br: '64k' },
};
const LIST = process.argv.includes('--list');

function decode(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(AUDIO, file), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) { console.error('ffmpeg failed:', String(r.stderr)); process.exit(1); }
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 4));
}
function encode(x, br) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', br, '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'], { input: Buffer.from(x.buffer, x.byteOffset, x.byteLength), maxBuffer: 1 << 26 });
  if (r.status !== 0) { console.error('encode failed:', String(r.stderr)); process.exit(1); }
  return r.stdout;
}
// [start, end) sample ranges of the sounds
function find(pcm, P) {
  const hop = Math.round(FRAME * SR), nF = Math.floor(pcm.length / hop), env = new Float32Array(nF);
  for (let i = 0; i < nF; i++) { let s = 0; for (let k = 0; k < hop; k++) { const v = pcm[i * hop + k]; s += v * v; } env[i] = 10 * Math.log10(s / hop + 1e-12); }
  let top = -99; for (const v of env) top = Math.max(top, v);
  const thr = top - P.thr, gapF = Math.round(P.gap / FRAME), out = [];
  let st = -1, low = 0;
  for (let i = 0; i < nF; i++) {
    if (env[i] > thr) { if (st < 0) st = i; low = 0; }
    else if (st >= 0 && ++low >= gapF) { out.push([st, i - low + 1]); st = -1; }
  }
  if (st >= 0) out.push([st, nF]);
  return out.map(([s, e]) => [s * hop, e * hop]).filter(([s, e]) => (e - s) / SR >= P.min && (e - s) / SR <= P.max);
}
function shape(x, P) {
  let ms = 0; for (const v of x) ms += v * v; ms /= x.length;
  const g = 10 ** ((P.level - 10 * Math.log10(ms + 1e-12)) / 20), fade = Math.round(0.006 * SR), fout = Math.round(0.03 * SR);
  for (let i = 0; i < x.length; i++) {
    let v = x[i] * g; const a = Math.abs(v);
    if (a > 0.6) v = Math.sign(v) * (0.6 + 0.39 * Math.tanh((a - 0.6) / 0.39));
    x[i] = v * Math.min(1, i / fade, (x.length - 1 - i) / fout);
  }
  return x;
}
const parts = [], index = {};
let pos = 0;
for (const [name, P] of Object.entries(POOLS)) {
  const pcm = decode(P.file), found = find(pcm, P);
  index[name] = [];
  console.log(`${name}: ${(pcm.length / SR).toFixed(1)} s, ${found.length} sounds` + (LIST ? ': ' + found.map(([s, e]) => `${(s / SR).toFixed(2)}+${((e - s) / SR).toFixed(2)}`).join(' ') : ''));
  if (LIST) continue;
  for (const [s, e] of found) {
    const i0 = Math.max(0, s - Math.round(P.pre * SR)), i1 = Math.min(pcm.length, e + Math.round(P.post * SR));
    const b = encode(shape(pcm.slice(i0, i1), P), P.br);
    index[name].push([pos, b.length]); parts.push(b); pos += b.length;
  }
}
if (!LIST) {
  fs.writeFileSync(path.join(OUT, 'sfx_pack.mp3'), Buffer.concat(parts));
  fs.writeFileSync(path.join(OUT, 'sfx_pack.json'), JSON.stringify(index));
  console.log(`${(pos / 1e6).toFixed(2)} MB`);
}
