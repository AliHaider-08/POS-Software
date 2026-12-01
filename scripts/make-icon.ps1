$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$assetDirectory = Join-Path $PSScriptRoot '..\assets'
$logoPath = Join-Path $PSScriptRoot '..\src\Images\LogoSaleem.png'
[System.IO.Directory]::CreateDirectory($assetDirectory) | Out-Null
$logo = [System.Drawing.Image]::FromFile($logoPath)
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
            # Fit the complete store logo without stretching or cropping its lettering.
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
