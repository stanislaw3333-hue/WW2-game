// Cuts the enemy callouts out of "German enemy shouting.mp3" into src/audio/clips/voice_lines.mp3 + voice_lines.json:
// every line is its own small mp3, concatenated into one file; the json lists [byte offset, byte length] per line
// (audio.js decodes a few random lines at a time, so ~1000 lines cost no memory).
//   node tools/cut_shouts.mjs [path to German enemy shouting.mp3]
// Time ranges (seconds into the file): SHOUT ranges become the combat shout pool, DEATH ranges are added to the
// death sound pool. Lines are found by energy dips (no transcription), every line is trimmed, gain-matched to one
// loudness (per pool) and soft-limited, so all voice lines play at about the same default volume. The game applies
// distance on top (audio.js). Tune the numbers below, rerun, `npm run build`.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] || path.join(ROOT, '..', 'courtyard-assets', 'audio', 'Enemy', 'German enemy shouting.mp3');
const OUT = path.join(ROOT, 'src', 'audio', 'clips');

const mmss = (m, s) => m * 60 + s;
const SHOUT_RANGES = [[mmss(0, 0), mmss(11, 9)], [mmss(18, 0), mmss(37, 20)]];
const DEATH_RANGES = [[mmss(37, 20), mmss(39, 33)]];
const TARGET = { shout: -18, death: -10 };    // dB mean level of every line (old shout clips sat at about -18, old death clips at about -9)
const SR = 22050, FPS = 50, HOP = SR / FPS;   // 20 ms frames
const THRESH_OFF = -8;      // dB under the range's median level: below this a frame counts as a gap
const GAP_FRAMES = 10;      // gap length (20 ms frames) that ends a line
const MIN_LEN = 0.4, MAX_LEN = 3.2;   // s; longer runs are split at their deepest dip
const MIN_PEAK = 6;         // dB a line's loudest frame must stand over the gap threshold (drops mumble and noise)
const PAD = 0.08, FADE = 0.01;   // s padding around a line, fade in/out
const BITRATE = '32k';

const dec = spawnSync('ffmpeg', ['-v', 'error', '-i', SRC, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
if (dec.status !== 0) { console.error('ffmpeg failed:', String(dec.stderr)); process.exit(1); }
const pcm = new Float32Array(dec.stdout.buffer, dec.stdout.byteOffset, Math.floor(dec.stdout.length / 4));

const nF = Math.floor(pcm.length / HOP);
const env = new Float32Array(nF);
for (let i = 0; i < nF; i++) { let s = 0; for (let k = 0; k < HOP; k++) { const v = pcm[i * HOP + k]; s += v * v; } env[i] = 10 * Math.log10(s / HOP + 1e-10); }
const sm = env.map((_, i) => { let s = 0, c = 0; for (let j = -1; j <= 1; j++) { const v = env[i + j]; if (v !== undefined) { s += v; c++; } } return s / c; });
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];

// [startFrame, endFrame) of one line, split recursively at the deepest dip while too long
function splitLong(s, e, out) {
  if ((e - s) / FPS <= MAX_LEN) { out.push([s, e]); return; }
  const lo = s + Math.round(0.8 * FPS), hi = e - Math.round(0.8 * FPS);
  let best = -1, bv = 1e9;
  for (let i = lo; i < hi; i++) if (sm[i] < bv) { bv = sm[i]; best = i; }
  splitLong(s, best, out); splitLong(best, e, out);
}

function cut(ranges, pool) {
  const clips = [];
  for (const [a, z] of ranges) {
    const f0 = Math.floor(a * FPS), f1 = Math.min(nF, Math.floor(z * FPS));
    const thr = median(sm.slice(f0, f1)) + THRESH_OFF;
    const lines = []; let st = -1, low = 0;
    for (let i = f0; i < f1; i++) {
      if (sm[i] > thr) { if (st < 0) st = i; low = 0; }
      else if (st >= 0 && ++low >= GAP_FRAMES) { lines.push([st, i - low + 1]); st = -1; }
    }
    if (st >= 0) lines.push([st, f1]);
    const split = []; for (const [s, e] of lines) splitLong(s, e, split);
    for (const [s, e] of split) {
      if ((e - s) / FPS < MIN_LEN) continue;
      let pk = -99; for (let i = s; i < e; i++) pk = Math.max(pk, sm[i]);
      if (pk < thr + MIN_PEAK) continue;
      const i0 = Math.max(0, Math.round(s * HOP - PAD * SR)), i1 = Math.min(pcm.length, Math.round(e * HOP + PAD * SR));
      clips.push(shape(pcm.slice(i0, i1), TARGET[pool]));
    }
  }
  return clips;
}

// gain to the target mean level, soft limit above 0.6 so a loud line is squashed rather than quieter than the rest
function shape(x, targetDb) {
  let ms = 0; for (const v of x) ms += v * v; ms /= x.length;
  const g = 10 ** ((targetDb - 10 * Math.log10(ms + 1e-12)) / 20);
  const fade = Math.round(FADE * SR);
  for (let i = 0; i < x.length; i++) {
    let v = x[i] * g; const a = Math.abs(v);
    if (a > 0.6) v = Math.sign(v) * (0.6 + 0.39 * Math.tanh((a - 0.6) / 0.39));
    const w = Math.min(1, i / fade, (x.length - 1 - i) / fade);
    x[i] = v * w;
  }
  return x;
}

const encode = x => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', BITRATE, '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'], { input: Buffer.from(x.buffer, x.byteOffset, x.byteLength), maxBuffer: 1 << 26 });
  if (r.status !== 0) { console.error('encode failed:', String(r.stderr)); process.exit(1); }
  return r.stdout;
};
const parts = [], index = { shouts: [], deaths: [] };
let pos = 0;
for (const [pool, clips] of [['shouts', cut(SHOUT_RANGES, 'shout')], ['deaths', cut(DEATH_RANGES, 'death')]]) {
  for (const c of clips) { const b = encode(c); index[pool].push([pos, b.length]); parts.push(b); pos += b.length; }
}
fs.writeFileSync(path.join(OUT, 'voice_lines.mp3'), Buffer.concat(parts));
fs.writeFileSync(path.join(OUT, 'voice_lines.json'), JSON.stringify(index));
console.log(`shouts ${index.shouts.length} lines, deaths ${index.deaths.length} lines, ${(pos / 1e6).toFixed(1)} MB`);
