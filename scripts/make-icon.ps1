$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$assetDirectory = Join-Path $PSScriptRoot '..\assets'
[System.IO.Directory]::CreateDirectory($assetDirectory) | Out-Null
$logo = [System.Drawing.Bitmap]::new(256, 256)
$drawing = [System.Drawing.Graphics]::FromImage($logo)
$ink = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#702638'))
$paper = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
try {
    # Neutral storefront icon for the software, independent of client branding.
    $drawing.Clear([System.Drawing.Color]::White)
    $drawing.FillRectangle($ink, 38, 82, 180, 132)
    $drawing.FillRectangle($ink, 28, 48, 200, 44)
    foreach ($x in @(48, 100, 152, 204)) { $drawing.FillRectangle($paper, $x, 52, 12, 32) }
    $drawing.FillRectangle($paper, 56, 110, 70, 58)
    $drawing.FillRectangle($paper, 146, 110, 52, 104)
} finally { $drawing.Dispose(); $ink.Dispose(); $paper.Dispose() }
$sizes = @(16, 20, 24, 32, 40, 48, 64, 128, 256)
$frames = [System.Collections.Generic.List[byte[]]]::new()

try {
    foreach ($size in $sizes) {
        $bitmap = [System.Drawing.Bitmap]::new($size, $size)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        $memory = [System.IO.MemoryStream]::new()
        try {
            $graphics.Clear([System.Drawing.Color]::White)
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            # Fit the application icon at every Windows icon size.
            $padding = [Math]::Max(1, [Math]::Round($size / 64))
            $scale = ($size - 2 * $padding) / [Math]::Max($logo.Width, $logo.Height)
            $width = [int][Math]::Round($logo.Width * $scale)
            $height = [int][Math]::Round($logo.Height * $scale)
            $x = [int][Math]::Floor(($size - $width) / 2)
            $y = [int][Math]::Floor(($size - $height) / 2)
            $graphics.DrawImage($logo, $x, $y, $width, $height)
            $bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
            $png = $memory.ToArray()
            $frames.Add($png)
            if ($size -eq 256) {
                [System.IO.File]::WriteAllBytes((Join-Path $assetDirectory 'icon.png'), $png)
            }
        }
        finally {
            $memory.Dispose()
            $graphics.Dispose()
            $bitmap.Dispose()
        }
    }

    $output = [System.IO.File]::Create((Join-Path $assetDirectory 'icon.ico'))
    $writer = [System.IO.BinaryWriter]::new($output)
    try {
        $writer.Write([UInt16]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]$sizes.Count)
        $offset = 6 + 16 * $sizes.Count
        for ($index = 0; $index -lt $sizes.Count; $index++) {
            $dimension = if ($sizes[$index] -eq 256) { 0 } else { $sizes[$index] }
            $writer.Write([Byte]$dimension)
            $writer.Write([Byte]$dimension)
            $writer.Write([Byte]0)
            $writer.Write([Byte]0)
            $writer.Write([UInt16]1)
            $writer.Write([UInt16]32)
            $writer.Write([UInt32]$frames[$index].Length)
            $writer.Write([UInt32]$offset)
            $offset += $frames[$index].Length
        }
        foreach ($frame in $frames) { $writer.Write([byte[]]$frame) }
    }
    finally { $writer.Dispose() }
}
finally { $logo.Dispose() }
