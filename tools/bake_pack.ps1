# Bakes the pack pictures that packtex.js used to rotate/crop/thin in the browser into plain PNG files,
# so every texture loads straight from a file (the same path that works in the exe).
# Re-run after changing a source picture: powershell -ExecutionPolicy Bypass -File tools/bake_pack.ps1
Add-Type -AssemblyName System.Drawing
$pack = Join-Path $PSScriptRoot "..\src\pack"

function Save-Png($bmp, $name) {
  $bmp.Save((Join-Path $pack $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  "wrote $name"
}

# brick and facade pictures run vertically in the file: turn them a quarter clockwise so the courses lie level
foreach ($pair in @(@("brick_wall_rough.png", "brick_wall_rough_level.png"), @("facade_brick_neat.png", "facade_brick_level.png"))) {
  $src = [System.Drawing.Bitmap]::FromFile((Join-Path $pack $pair[0]))
  $src.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone)
  Save-Png $src $pair[1]
}

# flagstone: cut the grey plaster strip off the left edge, stretch the rest to 1024x512 (power-of-two)
$src = [System.Drawing.Bitmap]::FromFile((Join-Path $pack "ground_flagstone.png"))
$sx = [int][math]::Round($src.Width * 0.135)
$bmp = New-Object System.Drawing.Bitmap 1024, 512
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, 1024, 512), (New-Object System.Drawing.Rectangle $sx, 0, ($src.Width - $sx), $src.Height), [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose(); $src.Dispose()
Save-Png $bmp "ground_flagstone_crop.png"

# ivy: thin the leaves out toward the top of the picture (same rule as the old sparseIvy)
$src = [System.Drawing.Bitmap]::FromFile((Join-Path $pack "ivy_wall.png"))
$W = $src.Width; $H = $src.Height
$seed = [double]7
for ($y = 0; $y -lt $H; $y++) {
  $keep = 0.4 * [math]::Pow(1 - $y / $H, 2)
  for ($x = 0; $x -lt $W; $x++) {
    $p = $src.GetPixel($x, $y)
    if ($p.A -gt 128) {
      $seed = ($seed * 16807) % 2147483647
      if (($seed / 2147483647) -gt $keep) { $src.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, $p.R, $p.G, $p.B)) }
    }
  }
}
Save-Png $src "ivy_wall_sparse.png"

# camo infantry sheets: paint the regular infantry's black jackboots (soldier_sheet.png shin strip, x 20-630 knee -> sole,
# y 708-858 round the leg) over the lower half of each trouser strip (the camo layout's shin strips in enemies/uniforms.js),
# darkened to 0.55 so they read as black leather under the work lights
foreach ($pair in @(@("soldier_camo.png", "soldier_camo_boots.png"), @("soldier_camo2.png", "soldier_camo2_boots.png"))) {
  $src = [System.Drawing.Bitmap]::FromFile((Join-Path $pack $pair[0]))
  $inf = [System.Drawing.Bitmap]::FromFile((Join-Path $pack "soldier_sheet.png"))
  $bmp = New-Object System.Drawing.Bitmap $src.Width, $src.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
  $g.DrawImage($src, 0, 0, $src.Width, $src.Height)
  $boot = New-Object System.Drawing.Rectangle 20, 708, 610, 150
  $dark = New-Object System.Drawing.Imaging.ColorMatrix
  $dark.Matrix00 = 0.55; $dark.Matrix11 = 0.55; $dark.Matrix22 = 0.55
  $ia = New-Object System.Drawing.Imaging.ImageAttributes
  $ia.SetColorMatrix($dark)
  foreach ($y in @(@(470, 265), @(745, 260))) {
    $g.DrawImage($inf, (New-Object System.Drawing.Rectangle 215, $y[0], 195, $y[1]), $boot.X, $boot.Y, $boot.Width, $boot.Height, [System.Drawing.GraphicsUnit]::Pixel, $ia)
  }
  $g.Dispose(); $src.Dispose(); $inf.Dispose()
  Save-Png $bmp $pair[1]
}
