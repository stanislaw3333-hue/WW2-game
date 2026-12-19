# Soldier pictures: cleans the uniform sheets that enemies/uniforms.js maps onto the rigged soldier, paints the SS armband
# sheet, and builds the helmet emblem atlas. Reads src/pack, writes src/pack (git-ignored, like the pack itself).
# Re-run after changing a source picture: powershell -ExecutionPolicy Bypass -File tools/bake_soldiers.ps1
#
# Sources in src/pack (MOH texture pack, 4x upscaled; courtyard-assets/MOH sorted):
#   soldier_sheet.png (tex1_256x256_ce1e2eb5faa0f5c0_14) and the other soldier_*.png sheets (packtex.js names each one)
#   decal_heer_eagle.png  Emblems/tex1_32x32_5a90a2c123a98830_14          army eagle on a black shield (his left)
#   decal_heer_flag.png   Emblems/tex1_32x32_74cb2cf444c9f069_14          black-white-red shield (his right)
#   decal_ss_party.png    Army symbols/tex1_32x32_2b9fd0ee6a2186b7_14     red shield, swastika (SS, his left)
#   decal_ss_runes.png    Materials/Other/tex1_32x32_dd3b8275ff513b14_14  SS runes shield (his right)
#   decal_lw_eagle.png    Army symbols/tex1_32x32_3472f06b127f43e3_14     Luftwaffe eagle
#   armband_ss.png        Flags/tex1_128x128_fe0d1d589c16c4cf_14          the red armband (top right quarter)
#
# Writes: soldier_*_clean.png (one per sheet: warped strips filled with plain cloth, stray objects painted out, black boots
# where the sheet had none or the wrong picture; the layouts in uniforms.js point at these), soldier_ss_officer_armband.png
# (the clean SS sheet with the armband on the left upper sleeve), soldier_helmet_clean.png (the helmet picture without its
# own blurred decal), soldier_decals.png (4 x 2 cells of 128 px: the emblems cut out of the helmet paint round them).
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

// a picture as BGRA bytes, with the few operations the bake needs
public class Px {
  public int W, H;
  public byte[] D;
  public Px(int w, int h) { W = w; H = h; D = new byte[w * h * 4]; }
  public static Px FromBitmap(Bitmap src) {
    Bitmap b = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb);
    using (Graphics g = Graphics.FromImage(b)) { g.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy; g.DrawImage(src, 0, 0, src.Width, src.Height); }
    Px p = new Px(b.Width, b.Height);
    BitmapData bd = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    for (int y = 0; y < b.Height; y++) Marshal.Copy(new IntPtr(bd.Scan0.ToInt64() + (long)y * bd.Stride), p.D, y * b.Width * 4, b.Width * 4);
    b.UnlockBits(bd); b.Dispose();
    return p;
  }
  public static Px Load(string f) { using (Bitmap b = new Bitmap(f)) return FromBitmap(b); }
  public void Save(string f) {
    using (Bitmap b = new Bitmap(W, H, PixelFormat.Format32bppArgb)) {
      BitmapData bd = b.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
      for (int y = 0; y < H; y++) Marshal.Copy(D, y * W * 4, new IntPtr(bd.Scan0.ToInt64() + (long)y * bd.Stride), W * 4);
      b.UnlockBits(bd);
      b.Save(f, ImageFormat.Png);
    }
  }
  public Px Copy() { Px p = new Px(W, H); Array.Copy(D, p.D, D.Length); return p; }
  public Px Crop(int x, int y, int w, int h) { Px p = new Px(w, h); for (int j = 0; j < h; j++) Array.Copy(D, ((y + j) * W + x) * 4, p.D, j * w * 4, w * 4); return p; }
  // bilinear sample of channel c at (x, y) in pixels (pixel centres at +0.5), clamped to the picture
  public double At(double x, double y, int c) {
    x -= 0.5; y -= 0.5;
    int x0 = (int)Math.Floor(x), y0 = (int)Math.Floor(y); double fx = x - x0, fy = y - y0;
    int xa = Math.Max(0, Math.Min(W - 1, x0)), xb = Math.Max(0, Math.Min(W - 1, x0 + 1)), ya = Math.Max(0, Math.Min(H - 1, y0)), yb = Math.Max(0, Math.Min(H - 1, y0 + 1));
    double a = D[(ya * W + xa) * 4 + c], b = D[(ya * W + xb) * 4 + c], cc = D[(yb * W + xa) * 4 + c], d = D[(yb * W + xb) * 4 + c];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
  }
  static double Pick(char m, double a, double b) { return m == 'a' ? a : m == 'A' ? 1 - a : m == 'b' ? b : 1 - b; }
  // the rect (sx, sy, sw, sh) of s drawn into the rect (dx, dy, dw, dh) of this picture, resampled. map: which way the
  // destination's axes run over the source: "ab" as is, "Ab" mirrored left to right, "aB" upside down, "ba" turned (down the
  // destination = across the source), "bA", "Ba", "BA". feather: within that many pixels of the rect's edge it blends into what
  // is there. alpha: blend by the source's alpha (else opaque). Colour only: this picture's alpha is kept.
  public void Draw(Px s, double sx, double sy, double sw, double sh, int dx, int dy, int dw, int dh, string map, double feather, bool alpha) {
    for (int j = 0; j < dh; j++) for (int i = 0; i < dw; i++) {
      int X = dx + i, Y = dy + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      double a = (i + 0.5) / dw, b = (j + 0.5) / dh;
      double u = Pick(map[0], a, b), v = Pick(map[1], a, b), fx = sx + u * sw, fy = sy + v * sh;
      double w = 1;
      if (feather > 0) { double e = Math.Min(Math.Min(i + 0.5, dw - i - 0.5), Math.Min(j + 0.5, dh - j - 0.5)); w = Math.Min(1, e / feather); w = w * w * (3 - 2 * w); }
      if (alpha) w *= s.At(fx, fy, 3) / 255.0;
      int o = (Y * W + X) * 4;
      for (int c = 0; c < 3; c++) D[o + c] = (byte)Math.Max(0, Math.Min(255, Math.Round(D[o + c] * (1 - w) + s.At(fx, fy, c) * w)));
    }
  }
  // colour times k, saturation moved to sat (0 grey, 1 as is)
  public void Tone(int x, int y, int w, int h, double k, double sat) {
    for (int j = y; j < y + h; j++) for (int i = x; i < x + w; i++) {
      int o = (j * W + i) * 4; double L = 0.114 * D[o] + 0.587 * D[o + 1] + 0.299 * D[o + 2];
      for (int c = 0; c < 3; c++) D[o + c] = (byte)Math.Max(0, Math.Min(255, Math.Round((L + (D[o + c] - L) * sat) * k)));
    }
  }
  // a limb strip's shading round the limb: darker towards both edges of the "around" direction (rows when rows, else columns)
  public void Shade(int x, int y, int w, int h, bool rows, double edge) {
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
      double u = rows ? (j + 0.5) / h : (i + 0.5) / w, f = 1 - edge * (1 - Math.Sin(Math.PI * u));
      int o = ((y + j) * W + x + i) * 4;
      for (int c = 0; c < 3; c++) D[o + c] = (byte)Math.Round(D[o + c] * f);
    }
  }
  // pixels in the rect whose red stands more than d over green and blue (piping, rust) are filled in from the cloth round them
  public int InpaintRed(int x, int y, int w, int h, int d) {
    bool[] m = new bool[w * h]; int n = 0;
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
      int o = ((y + j) * W + x + i) * 4;
      if (D[o + 2] - Math.Max(D[o], D[o + 1]) > d) m[j * w + i] = true;
    }
    bool[] g = new bool[w * h];   // grown by 2 px: the soft edges of the stripes go too
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
      bool any = false;
      for (int b = -2; b <= 2 && !any; b++) for (int a = -2; a <= 2 && !any; a++) { int I = i + a, J = j + b; if (I >= 0 && J >= 0 && I < w && J < h && m[J * w + I]) any = true; }
      g[j * w + i] = any; if (any) n++;
    }
    for (int it = 0; it < 400; it++)
      for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
        if (!g[j * w + i]) continue;
        int o = ((y + j) * W + x + i) * 4;
        for (int c = 0; c < 3; c++) {
          double s = 0; int k = 0;
          if (i > 0) { s += D[o - 4 + c]; k++; } if (i < w - 1) { s += D[o + 4 + c]; k++; }
          if (j > 0) { s += D[o - W * 4 + c]; k++; } if (j < h - 1) { s += D[o + W * 4 + c]; k++; }
          D[o + c] = (byte)Math.Round(s / k);
        }
      }
    return n;
  }
  // the rect blended k of the way towards a box blur of radius r (calms streaky folds; the colour stays)
  public void Soften(int x, int y, int w, int h, int r, double k) {
    double[] a = new double[w * h * 3], b = new double[w * h * 3];
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) for (int c = 0; c < 3; c++) a[(j * w + i) * 3 + c] = D[((y + j) * W + x + i) * 4 + c];
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) for (int c = 0; c < 3; c++) {
      double t = 0; int n = 0; for (int d = -r; d <= r; d++) { int I = i + d; if (I >= 0 && I < w) { t += a[(j * w + I) * 3 + c]; n++; } } b[(j * w + i) * 3 + c] = t / n; }
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) for (int c = 0; c < 3; c++) {
      double t = 0; int n = 0; for (int d = -r; d <= r; d++) { int J = j + d; if (J >= 0 && J < h) { t += b[(J * w + i) * 3 + c]; n++; } }
      int o = ((y + j) * W + x + i) * 4 + c; D[o] = (byte)Math.Round(D[o] * (1 - k) + t / n * k); }
  }
  // alpha from a mask picture's brightness (white = kept)
  public void AlphaFrom(Px m) { for (int i = 0; i < W * H; i++) D[i * 4 + 3] = m.D[i * 4 + 2]; }
  // alpha from this picture's own brightness: 0 below lo, 255 above hi; rows outside y0..y1 cleared
  public void AlphaLuma(double lo, double hi, int y0, int y1) {
    for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) {
      int o = (j * W + i) * 4; double L = 0.114 * D[o] + 0.587 * D[o + 1] + 0.299 * D[o + 2];
      double t = Math.Max(0, Math.Min(1, (L - lo) / (hi - lo)));
      D[o + 3] = (byte)((j < y0 || j > y1) ? 0 : Math.Round(255 * t * t * (3 - 2 * t)));
    }
  }
  // copies s (with its alpha) to (dx, dy)
  public void Put(Px s, int dx, int dy) { for (int j = 0; j < s.H; j++) Array.Copy(s.D, j * s.W * 4, D, ((dy + j) * W + dx) * 4, s.W * 4); }
  // mean colour (B, G, R) of the pixels where mask m's red channel lies in (lo, hi), or of a rect
  public double[] MeanWhere(Px m, int lo, int hi) {
    double[] t = new double[3]; long n = 0;
    for (int i = 0; i < W * H; i++) { int v = m.D[i * 4 + 2]; if (v <= lo || v >= hi) continue; for (int c = 0; c < 3; c++) t[c] += D[i * 4 + c]; n++; }
    for (int c = 0; c < 3; c++) t[c] /= Math.Max(1, n);
    return t;
  }
  public double[] Mean(int x, int y, int w, int h) {
    double[] t = new double[3];
    for (int j = y; j < y + h; j++) for (int i = x; i < x + w; i++) for (int c = 0; c < 3; c++) t[c] += D[(j * W + i) * 4 + c];
    for (int c = 0; c < 3; c++) t[c] /= (double)w * h;
    return t;
  }
  // every pixel's colour times k (per channel B, G, R)
  public void Gain(double[] k) { for (int i = 0; i < W * H; i++) for (int c = 0; c < 3; c++) D[i * 4 + c] = (byte)Math.Max(0, Math.Min(255, Math.Round(D[i * 4 + c] * k[c]))); }
  double Lum(int i) { return 0.114 * D[i * 4] + 0.587 * D[i * 4 + 1] + 0.299 * D[i * 4 + 2]; }
  // mean colour (B, G, R) of the pixels from row y0 down where mask m's red channel lies in (lo, hi), leaving out the darkest
  // pLo and the brightest 1 - pHi of them (collar corners, black straps and white piping next to an outline)
  public double[] RobustMean(Px m, int lo, int hi, int y0, double pLo, double pHi) {
    var list = new System.Collections.Generic.List<int>();
    for (int y = Math.Max(0, y0); y < H; y++) for (int x = 0; x < W; x++) { int i = y * W + x, v = m.D[i * 4 + 2]; if (v > lo && v < hi) list.Add(i); }
    list.Sort((a, b) => Lum(a).CompareTo(Lum(b)));
    int n0 = (int)(list.Count * pLo), n1 = Math.Min(list.Count, Math.Max(n0 + 1, (int)(list.Count * pHi)));
    double[] t = new double[3];
    for (int k = n0; k < n1; k++) for (int c = 0; c < 3; c++) t[c] += D[list[k] * 4 + c];
    for (int c = 0; c < 3; c++) t[c] /= Math.Max(1, n1 - n0);
    return t;
  }
  // in the rect: only the cloth's fine detail (the colour minus a box blur of radius r, times k), laid on the colour mean;
  // the fill source's folds, seams and shading go, its weave stays
  public void DetailOn(int x, int y, int w, int h, int r, double k, double[] mean) {
    double[] a = new double[w * h * 3], b = new double[w * h * 3];
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) for (int c = 0; c < 3; c++) a[(j * w + i) * 3 + c] = D[((y + j) * W + x + i) * 4 + c];
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) for (int c = 0; c < 3; c++) {
      double t = 0; int n = 0; for (int d = -r; d <= r; d++) { int I = i + d; if (I >= 0 && I < w) { t += a[(j * w + I) * 3 + c]; n++; } } b[(j * w + i) * 3 + c] = t / n; }
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) for (int c = 0; c < 3; c++) {
      double t = 0; int n = 0; for (int d = -r; d <= r; d++) { int J = j + d; if (J >= 0 && J < h) { t += b[(J * w + i) * 3 + c]; n++; } }
      int o = ((y + j) * W + x + i) * 4 + c; D[o] = (byte)Math.Max(0, Math.Min(255, Math.Round(mean[c] + (a[(j * w + i) * 3 + c] - t / n) * k))); }
  }
  // a picture of the same size laid over this one by its alpha
  public void Composite(Px l) {
    for (int i = 0; i < W * H; i++) {
      double a = l.D[i * 4 + 3] / 255.0; if (a <= 0) continue;
      for (int c = 0; c < 3; c++) D[i * 4 + c] = (byte)Math.Round(D[i * 4 + c] * (1 - a) + l.D[i * 4 + c] * a);
    }
  }
}
"@

$pack = Join-Path $PSScriptRoot "..\src\pack"
function Load($name) { [Px]::Load((Join-Path $pack $name)) }
function Save($px, $name) { $px.Save((Join-Path $pack $name)); "wrote $name" }

# a white-on-black polygon mask of w x h pixels (points: x0, y0, x1, y1, ...), anti-aliased edges
function Mask($w, $h, $pts) {
  $b = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::Black)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $p = New-Object 'System.Drawing.PointF[]' ($pts.Count / 2)
  for ($i = 0; $i -lt $pts.Count; $i += 2) { $p[$i / 2] = New-Object System.Drawing.PointF ([single]$pts[$i]), ([single]$pts[$i + 1]) }
  $g.FillPolygon([System.Drawing.Brushes]::White, $p)
  $g.Dispose(); $m = [Px]::FromBitmap($b); $b.Dispose(); $m
}

# ---- smaller collars. The pack sheets paint the collar (patches, top button, open collar with shirt and tie) about twice the
# size of the chest below it, so on the body the collar ran far down the chest (enemies/rig.js maps the tunic front at the
# chest's own scale). The picture inside the polygon pts (sheet pixels x0, y0, x1, y1, ...) is drawn sx x sy times its size
# about (ax, ay) (the front block's centre column at its top row), the rest of the polygon is filled with cloth: the weave of
# the rect fill (x, y, w, h of the same sheet) on the colour of the cloth beside and below the polygon; edges feathered over f pixels.
function ShrinkCollar($px, $pts, $ax, $ay, $sx, $sy, $fill, $f = 8) {
  $W = $px.W; $H = $px.H; $src = $px.Copy()
  $xs = for ($i = 0; $i -lt $pts.Count; $i += 2) { $pts[$i] }; $ys = for ($i = 1; $i -lt $pts.Count; $i += 2) { $pts[$i] }
  $x0 = [math]::Max(0, [int][math]::Floor(($xs | Measure-Object -Minimum).Minimum) - 2 * $f); $x1 = [math]::Min($W, [int][math]::Ceiling(($xs | Measure-Object -Maximum).Maximum) + 2 * $f)
  $y0 = [math]::Max(0, [int][math]::Floor(($ys | Measure-Object -Minimum).Minimum) - 2 * $f); $y1 = [math]::Min($H, [int][math]::Ceiling(($ys | Measure-Object -Maximum).Maximum) + 2 * $f)
  # cloth over the polygon, matched to the colour just outside it
  $m = Mask $W $H $pts; $m.Soften($x0, $y0, $x1 - $x0, $y1 - $y0, $f, 1)
  $cloth = New-Object Px $W, $H
  $cloth.Draw($src, $fill[0], $fill[1], $fill[2], $fill[3], $x0, $y0, $x1 - $x0, $y1 - $y0, "ab", 0, $false)
  # the colour just outside the outline, from 40 % of the way down it (above that: the collar's own corners, the block's top edge)
  $ref = $src.RobustMean($m, 4, 128, [int]($ay + (($ys | Measure-Object -Maximum).Maximum - $ay) * 0.4), 0.3, 0.9)
  $cloth.DetailOn($x0, $y0, $x1 - $x0, $y1 - $y0, 10, 0.9, $ref)
  $cloth.AlphaFrom($m)
  # the collar, smaller
  $small = New-Object Px $W, $H
  $dx = $ax + ($x0 - $ax) * $sx; $dy = $ay + ($y0 - $ay) * $sy
  $small.Draw($src, $x0, $y0, $x1 - $x0, $y1 - $y0, [int][math]::Round($dx), [int][math]::Round($dy), [int][math]::Round(($x1 - $x0) * $sx), [int][math]::Round(($y1 - $y0) * $sy), "ab", 0, $false)
  $sp = for ($i = 0; $i -lt $pts.Count; $i += 2) { $ax + ($pts[$i] - $ax) * $sx; $ay + ($pts[$i + 1] - $ay) * $sy }
  $ms = Mask $W $H $sp; $ms.Soften($x0, $y0, $x1 - $x0, $y1 - $y0, [math]::Max(2, [int]($f * 0.6)), 1)
  $small.AlphaFrom($ms)
  $px.Composite($cloth); $px.Composite($small)
}

# ---- black leather boots: the infantry's jackboots (soldier_sheet.png, knee -> sole left to right, round the leg top to
# bottom), darkened and greyed so they read as black leather under any tint. Only the part below where the leg narrows (x 269
# on: the boot top, enemies/rig.js BOOT_TOP; above it the trousers run on). Pasted where a sheet's shin strip points.
$inf = Load "soldier_sheet.png"
$boot = $inf.Crop(269, 708, 361, 150); $boot.Tone(0, 0, 361, 150, 0.5, 0.25)
function Boots($px, $x, $y, $w, $h, $map) { $px.Draw($boot, 0, 0, 361, 150, $x, $y, $w, $h, $map, 0, $false) }

# ---- Infantry (and the infantry officers): soldier_sheet.png
$s = $inf.Copy()
$s.Tone(20, 708, 610, 150, 0.5, 0.25)                                    # the jackboots, black (were grey-green below the knee)
$s.Draw($inf, 0, 300, 120, 180, 0, 0, 120, 292, "ab", 8, $false)         # a brown helmet-atlas blob on his right chest side -> cloth from below it# both sleeves: the sheet's are smeared folds and chevron-like streaks; plain field-grey from the back panel instead (the
# lighting shades it round the arm), a darker turned-back cuff at the wrist end. The left sleeve's shoulder end (x 470-590)
# is also the tunic front's left side at chest height, which had the same streaks.
$s.Draw($inf, 620, 480, 380, 240, 470, 165, 375, 140, "ab", 0, $false); $s.Tone(815, 165, 30, 140, 0.8, 1)
$s.Draw($inf, 620, 480, 380, 240, 700, 8, 315, 150, "Ab", 0, $false);   $s.Tone(700, 8, 28, 150, 0.8, 1)
Save $s "soldier_sheet_clean.png"

# ---- SS officer and SS (helmet): soldier_ss_officer.png
$src = Load "soldier_ss_officer.png"; $s = $src.Copy()
Boots $s 705 810 310 202 "ab"                                            # the shins pointed at the back panel (grey bands): boots bottom right
$s.Draw($src, 440, 875, 68, 127, 508, 875, 74, 127, "ab", 5, $false)     # a white squiggle round the left forearm
$s.Draw($src, 850, 440, 75, 360, 925, 440, 75, 360, "ab", 8, $false)     # the standing boot inside the back panel's right edge (his right side)
# the black collar, its patches and the top button (painted about 11 cm tall), drawn 0.8 x 0.6; grey cloth from the back panel round it
ShrinkCollar $s @(150,0, 152,20, 170,34, 166,100, 182,176, 245,178, 285,168, 330,166, 362,168, 398,158, 401,110, 404,44, 420,26, 424,0) 283 0 0.8 0.6 @(600, 430, 280, 150)
Save $s "soldier_ss_officer_clean.png"
# every other SS soldier: the red armband round the left upper sleeve (sleeve L strip: along x 235 -> 700 = shoulder -> wrist,
# round y 872 -> 1005 = underside, front, outside, back). The band picture (armband_ss.png x 256-512, y 30-216: just the red
# field and the disc) runs round the arm from his front to his back, its disc a little behind the outside of the T-pose arm
# (round 0.6: with the arm down and forward to the gun it then faces out to his side); underneath, its plain red ends
# stretched. Band 0.153-0.335 of the way from shoulder to wrist (x 306-391).
$flag = Load "armband_ss.png"
$a = $s.Copy()
$a.Draw($flag, 256, 30, 256, 186, 306, 906, 85, 91, "ba", 0, $false)
$a.Draw($flag, 256, 30, 8, 186, 306, 872, 85, 34, "ba", 0, $false)
$a.Draw($flag, 504, 30, 8, 186, 306, 997, 85, 8, "ba", 0, $false)
Save $a "soldier_ss_officer_armband.png"

# ---- Luftwaffe officer: soldier_luftwaffe_officer.png (the SS officer's layout)
$src = Load "soldier_luftwaffe_officer.png"; $s = $src.Copy()
Boots $s 705 810 310 202 "ab"
$s.Draw($src, 850, 440, 75, 360, 925, 440, 75, 360, "ab", 8, $false)
# the open collar (shirt collar, tie, collar tabs, lapels down to the first button), drawn 0.8 x 0.65; the eagle and wings stay
ShrinkCollar $s @(145,0, 145,160, 212,178, 222,240, 298,300, 366,240, 368,178, 428,155, 428,0) 283 0 0.8 0.65 @(600, 450, 280, 150)
Save $s "soldier_luftwaffe_officer_clean.png"

# ---- Colonel: soldier_colonel.png
$src = Load "soldier_colonel.png"; $s = $src.Copy()
$s.Draw($src, 230, 322, 150, 48, 230, 370, 150, 48, "ab", 6, $false)    # a brown disc at the knees (bottom of the breeches strips) -> breeches
Boots $s 238 418 136 196 "ba"                                            # between the gloves (the shins pointed at the gloves): boots, knee at the top
$s.Draw($src, 760, 262, 56, 50, 690, 212, 56, 50, "ab", 6, $false)      # black corner at the left sleeve's shoulder end
# the red collar patches, the black collar round them and the top button, drawn 0.8 x 0.6
ShrinkCollar $s @(630,448, 640,520, 680,572, 735,602, 775,602, 835,572, 866,520, 876,448) 755 445 0.8 0.6 @(120, 690, 280, 150)
Save $s "soldier_colonel_clean.png"

# ---- Knight's Cross holder: soldier_knights_cross.png
$src = Load "soldier_knights_cross.png"; $s = $src.Copy()
$n = $s.InpaintRed(505, 15, 510, 290, 12); "  red piping on the breeches: $n px filled"
$s.Tone(505, 15, 510, 290, 1, 0.2)                                       # and the brown left round it: the breeches are black
$s.Draw($src, 650, 420, 172, 60, 840, 345, 172, 60, "ab", 6, $false)    # a brown leather pad at the back collar
$s.Draw($src, 790, 565, 105, 50, 900, 565, 105, 50, "ab", 6, $false)    # a white strap end on the back's right
$s.Tone(527, 600, 481, 56, 0.55, 0.8)                                    # the back's belt, black leather like the front's
Boots $s 665 765 350 247 "ab"
# the open black collar with its patches, the white shirt and the Knight's Cross, drawn 0.8 x 0.6
ShrinkCollar $s @(138,0, 150,60, 170,130, 178,178, 235,182, 275,200, 335,190, 440,178, 440,0) 275 0 0.8 0.6 @(560, 380, 300, 150)
Save $s "soldier_knights_cross_clean.png"

# ---- Pilot: soldier_pilot.png
$src = Load "soldier_pilot.png"; $s = $src.Copy()
$s.Draw($src, 0, 608, 122, 150, 0, 395, 122, 213, "ab", 8, $false)      # a wrist watch / holster picture on his right chest side (and the old shins)
Boots $s 610 640 405 372 "ab"                                            # flying boots: the right half below the sleeves (a holster and belt on the sheet)
$s.Soften(10, 10, 480, 380, 14, 0.55)                                    # the jacket back and left trouser leg: calmer folds (bright streaks across the back)
# the big dark collar of the flying jacket and the zip below it, drawn 0.8 x 0.6
ShrinkCollar $s @(160,410, 160,480, 215,560, 290,612, 345,616, 410,566, 422,480, 422,410) 310 410 0.8 0.6 @(60, 60, 300, 150)
Save $s "soldier_pilot_clean.png"

# ---- Panzergrenadier: soldier_panzergrenadier.png (baggy smock sleeves kept)
$src = Load "soldier_panzergrenadier.png"; $s = $src.Copy()
Boots $s 160 402 150 172 "ba"                                            # between the hands (two scraps of black with white scratches before)
# the wide grey collar with its runes, drawn 0.72 x 0.6 (at the chest's scale it spread over his shoulders); smock pattern round it
ShrinkCollar $s @(582,476, 868,476, 868,505, 790,582, 740,594, 690,584, 582,505) 730 482 0.72 0.6 @(600, 610, 260, 150)
Save $s "soldier_panzergrenadier_clean.png"

# ---- Camo infantry 1 and 2: soldier_camo.png, soldier_camo2.png (+ the infantry's jackboots at the trouser strips' ends: hip -> sole
# runs x 15 -> 410, the boot top at x 283)
foreach ($pair in @(@("soldier_camo.png", "soldier_camo_clean.png"), @("soldier_camo2.png", "soldier_camo2_clean.png"))) {
  $src = Load $pair[0]; $s = $src.Copy()
  Boots $s 283 470 127 265 "ab"; Boots $s 283 745 127 260 "ab"
  $s.Draw($src, 160, 478, 52, 48, 210, 478, 52, 48, "ab", 6, $false)   # a white buckle hook on the left trouser leg below the knee (was under the old boots)
  $s.Draw($src, 340, 330, 85, 115, 215, 235, 85, 115, "ab", 8, $false)   # a dark patterned scrap at the left sleeve's shoulder end
  $s.Draw($src, 450, 250, 45, 205, 497, 250, 45, 205, "ab", 5, $false)   # a black seam ring round the left forearm
  # the dark collar with the white collar patches, drawn 0.85 x 0.65; camouflage from the smock skirt round it
  ShrinkCollar $s @(590,488, 598,560, 650,607, 700,617, 730,620, 770,614, 832,590, 838,520, 836,488) 715 478 0.85 0.65 @(660, 20, 300, 120)
  Save $s $pair[1]
}

# ---- the steel helmet picture without its own little decal (texels x 40-76, y 113-128 hold a blurred shield): grey from above it
$src = Load "soldier_helmet.png"; $s = $src.Copy()
$s.Draw($src, 40, 97, 36, 15, 40, 113, 36, 15, "ab", 2, $false)
Save $s "soldier_helmet_clean.png"

# ---- helmet emblems: 4 x 2 cells of 128 px (uniforms.js DECALS.cells); each emblem cut out of the dark helmet paint round it
# (outline traced on the 128 px picture), the Luftwaffe eagle by its brightness (below the vent rivet)
$atlas = New-Object Px 512, 256
function Emblem($name, $pts) { $e = Load $name; if ($pts) { $e.AlphaFrom((Mask 128 128 $pts)) } else { $e.AlphaLuma(62, 96, 50, 127) }; $e }
$atlas.Put((Emblem "decal_heer_eagle.png" @(33, 41.5, 97.5, 42, 100.5, 60, 101.5, 93.5, 82.5, 99.5, 63.75, 101.5, 44.5, 98.25, 34.5, 92.5)), 0, 0)
$atlas.Put((Emblem "decal_heer_flag.png" @(40, 50, 63.75, 44.5, 95.5, 43.75, 95.5, 75, 92.5, 97, 56.5, 106.5, 33.5, 94.5, 37, 75)), 128, 0)
$atlas.Put((Emblem "decal_ss_party.png" @(26, 43, 94.5, 48.25, 98, 51.25, 102, 99.5, 94.5, 101.75, 75, 106.75, 51.5, 110.25, 38, 104.25, 28, 82.5)), 256, 0)
$atlas.Put((Emblem "decal_ss_runes.png" @(31, 50.75, 98.25, 45.75, 99.25, 75, 95.5, 89.5, 83.25, 104.25, 62.5, 115.25, 45.5, 110.5, 27, 95.75, 26.5, 75)), 384, 0)
$atlas.Put((Emblem "decal_lw_eagle.png" $null), 0, 128)
Save $atlas "soldier_decals.png"
