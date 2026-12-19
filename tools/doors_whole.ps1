# Whole door pictures from the MOH door textures (courtyard-assets/MOH sorted/Doors), written to "MOH sorted/Doors whole/door_NN.png"
# plus "MOH sorted/index_doors.csv" (so the texture catalogue, the editor's texture picker and texture IDs find them).
# The MOH dump keeps doors in pieces: wide pictures are a whole door lying on its side (turned 90 degrees: the arch / top is on the
# right), and some square pictures are the top or bottom half of one door (the handle sits near the top of the lower half). Recipes:
#   "a/b"  a above b (two halves)      "a|b"  a beside b (the two leaves of a double door)
#   "a<"   a turned upright (90 degrees anticlockwise)      "a"  a square whole door, stretched to door shape
# Indexes are the place of the file in the Doors folder sorted by name. Every result is 1:2 (width : height). Usage (PowerShell):
#   powershell -File tools/doors_whole.ps1 [-moh "<MOH sorted folder>"]
param([string]$moh = (Join-Path $PSScriptRoot '..\..\courtyard-assets\MOH sorted'))
Add-Type -AssemblyName System.Drawing
$src = Join-Path $moh 'Doors'; $dst = Join-Path $moh 'Doors whole'
$files = @(Get-ChildItem -Path $src -Filter *.png | Sort-Object Name)
if ($files.Count -ne 122) { Write-Warning "expected 122 door pictures, found $($files.Count): the indexes below may be off" }
$recipes = @(
  '49/30', '47/20', '45/51', '48/46', '21/10', '32/28', '43/13', '121/105', '117/118', '115/103', '109/104',
  '35|39',
  '52<', '53<', '54<', '55<', '56<', '57<', '58<', '59<', '60<', '61<', '62<', '64<', '65<', '66<', '67<', '68<', '69<',
  '71<', '72<', '73<', '74<', '75<', '76<', '77<', '78<', '79<', '80<', '81<', '83<', '84<', '85<', '86<', '87<', '88<',
  '89<', '90<', '91<', '92<', '93<', '4<', '24<',
  '0', '1', '2', '5', '8', '9', '11', '12', '15', '17', '19', '22', '23', '25', '26', '27', '29', '31', '33', '34', '36', '37',
  '40', '41', '42', '44', '50', '102', '107', '111', '112', '113'
)
New-Item -ItemType Directory -Force $dst | Out-Null
$img = { param($i) [System.Drawing.Bitmap]::FromFile($files[[int]$i].FullName) }
function Out-Door($w, $h, [scriptblock]$draw, $name) {
  $b = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'NearestNeighbor'; $g.PixelOffsetMode = 'Half'
  & $draw $g
  $b.Save((Join-Path $dst "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose()
  # the average colour as a word, for the picture's tags
  $r = 0; $gr = 0; $bl = 0; $n = 0
  for ($y = 0; $y -lt $h; $y += 8) { for ($x = 0; $x -lt $w; $x += 8) { $c = $b.GetPixel($x, $y); $r += $c.R; $gr += $c.G; $bl += $c.B; $n++ } }
  $b.Dispose(); $r /= $n; $gr /= $n; $bl /= $n
  $mx = [math]::Max($r, [math]::Max($gr, $bl)); $mn = [math]::Min($r, [math]::Min($gr, $bl))
  if ($mx -lt 50) { 'black' } elseif ($mx - $mn -lt 0.16 * $mx + 4) { if ($mx -gt 170) { 'white' } else { 'grey' } }
  elseif ($bl -ge $r -and $bl -ge $gr) { 'blue' } elseif ($gr -ge $r) { 'green' } elseif ($r -gt 1.6 * $gr) { 'red' } else { 'brown' }
}
$rows = @('file,category,source_pack'); $tags = @(); $k = 0
foreach ($rc in $recipes) {
  $k++; $name = 'door_{0:D2}' -f $k; $kind = ''
  if ($rc -match '^(\d+)/(\d+)$') {
    $a = & $img $matches[1]; $c = & $img $matches[2]; $w = $a.Width
    $col = Out-Door $w ($w * 2) { param($g) $g.DrawImage($a, 0, 0, $w, $w); $g.DrawImage($c, 0, $w, $w, $w) } $name
    $a.Dispose(); $c.Dispose()
  } elseif ($rc -match '^(\d+)\|(\d+)$') {
    $a = & $img $matches[1]; $c = & $img $matches[2]; $w = $a.Width; $kind = 'double'
    $col = Out-Door $w ($w * 2) { param($g) $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($a, 0, 0, [int]($w / 2), $w * 2); $g.DrawImage($c, [int]($w / 2), 0, [int]($w / 2), $w * 2) } $name
    $a.Dispose(); $c.Dispose()
  } elseif ($rc -match '^(\d+)<$') {
    $a = & $img $matches[1]; $a.RotateFlip('Rotate270FlipNone'); $w = $a.Width
    $col = Out-Door $w ($w * 2) { param($g) $g.DrawImage($a, 0, 0, $w, $w * 2) } $name
    $a.Dispose()
  } else {
    $a = & $img $rc; $w = $a.Width
    $col = Out-Door $w ($w * 2) { param($g) $g.DrawImage($a, 0, 0, $w, $w * 2) } $name
    $a.Dispose()
  }
  $from = (([regex]::Matches($rc, '\d+')) | ForEach-Object { $files[[int]$_.Value].BaseName }) -join ' + '
  $rows += "$name.png,Doors whole,$rc of $from"
  $tags += "$name`t$col`t$kind`t$rc"
}
Set-Content -Path (Join-Path $moh 'index_doors.csv') -Value $rows -Encoding utf8
$tags
