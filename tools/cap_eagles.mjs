// Paints the Reichsadler on both officer caps (needs ffmpeg), over the emblem each cap's picture already had, same place, same size:
//   peaked cap (src/models/soldier_cap_tex.png, 1024 px, from tools/bake_cap.py): the painted eagle on the crown front -> a WHITE eagle
//   old-style cap (src/pack/soldier_cap2.png, 256 px):                             the small dark mark on the crown front -> a BLACK eagle
// Source picture: courtyard-assets/models/Enemy/Reichsadler_der_Deutsches_Reich_(1935–1945)_-_01.jpg (black on white). Its brightness
// becomes the eagle's shape; the old emblem is painted out with the cloth colour first, so running this again changes nothing more.
// Run it again after re-baking a cap picture (bake_cap.py rewrites the peaked cap's picture without it).
//   node tools/cap_eagles.mjs
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EAGLE = path.join(ROOT, '..', 'courtyard-assets', 'models', 'Enemy', 'Reichsadler_der_Deutsches_Reich_(1935–1945)_-_01.jpg');
const CAPS = [
  // file, eagle colour, old emblem box `clear` [x, y, w, h] (texture px, y from the top) painted out with the colour sampled at `from` (or see patch), new eagle box
  { file: 'src/models/soldier_cap_tex.png', colour: 'white', clear: [368, 150, 108, 76], from: [480, 170, 24, 24], eagle: [380, 161, 82, 52] },
  { file: 'src/pack/soldier_cap2.png', colour: 'black', clear: [60, 98, 18, 14], patch: [82, 99], dark: 52, eagle: [60, 99, 16, 16], fit: [13, 9], turn: true, boost: 1.3, k: 4 },
  // patch + dark: instead of a flat fill, only the old mark's own pixels (darker than `dark` on the 0-255 grey, grown a little) are replaced by the grain of the same-sized
  // box of the picture at `patch` [x, y], so the cloth around the eagle stays the original texture.
  // k: the picture is scaled up k times first (nearest neighbour, 256 -> 1024 px) so the small eagle is drawn in k times the detail; the boxes above are in the original 256 px units.
  // boost: the tiny eagle's edge pixels are made firmer; turn: this part of the picture lies mirrored and turned on the cap (the crown front), so the eagle
  // (drawn in a box eagle[2] x eagle[3], its picture fit[0] x fit[1] px) is mirrored and turned 45 degrees to stand upright there
];
const SHAPE = "format=gray,lut=y='clip((170-val)*4,0,255)'";   // the black eagle on the white picture -> 255 where the eagle is

function ff(args, input) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 1 << 26 });
  if (r.status !== 0) { console.error('ffmpeg failed:', String(r.stderr)); process.exit(1); }
  return r.stdout;
}
// the mean colour of a box of a picture, as 0xrrggbb
function mean(file, [x, y, w, h]) {
  const b = ff(['-i', file, '-vf', `crop=${w}:${h}:${x}:${y},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], undefined);
  return '0x' + [...b.subarray(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('');
}
const times = (a, k) => a.map(v => Math.round(v * k));
const widthOf = file => fs.readFileSync(file).readUInt32BE(16);   // from the PNG header
for (const c of CAPS) {
  const k = c.k || 1, file = path.join(ROOT, c.file), tmp = file + '.tmp.png';
  if (k > 1 && widthOf(file) < 256 * k) { ff(['-i', file, '-vf', `scale=iw*${k}:ih*${k}:flags=neighbor`, '-frames:v', '1', tmp]); fs.renameSync(tmp, file); }   // (the boxes are in 256 px units)
  const [cx, cy, cw, ch] = times(c.clear, k), [ex, ey, ew, eh] = times(c.eagle, k);
  const [fw, fh] = c.fit ? times(c.fit, k) : [ew, eh], cloth = c.from ? mean(file, times(c.from, k)) : 'patched', ink = c.colour === 'white' ? 'white' : '0x0c0c0c';
  ff(['-i', file, '-i', EAGLE, '-filter_complex',
    `[1:v]${SHAPE},scale=${fw}:${fh}:flags=area${c.turn ? `,hflip,rotate=0.785398:ow=${ew}:oh=${eh}:c=black` : ''}${c.boost ? `,lut=y='clip(val*${c.boost},0,255)'` : ''}[m];color=c=${ink}:s=${ew}x${eh},format=rgba[w];[w][m]alphamerge[e];` +
    (c.patch
      ? `[0:v]split=3[p0][p1][p2];[p1]crop=${cw}:${ch}:${times(c.patch, k)[0]}:${times(c.patch, k)[1]},format=rgba[pt];[p2]crop=${cw}:${ch}:${cx}:${cy},format=gray,lut=y='if(lt(val,${c.dark}),255,0)'${',dilation'.repeat(k + 1)}[pm];[pt][pm]alphamerge[pa];[p0][pa]overlay=${cx}:${cy}:format=auto[b];`
      : `[0:v]drawbox=x=${cx}:y=${cy}:w=${cw}:h=${ch}:color=${cloth}:t=fill[b];`) + `[b][e]overlay=${ex}:${ey}:format=auto`, '-frames:v', '1', tmp]);
  fs.renameSync(tmp, file);
  console.log(`${c.file}: ${c.colour} eagle ${ew}x${eh} at ${ex},${ey} (cloth ${cloth})`);
}
