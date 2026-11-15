$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$Cache = Join-Path $Repo '.cache'
New-Item -ItemType Directory -Path $Cache -Force | Out-Null
$Icon = Join-Path $Cache 'mura.ico'
# Generate a small, original Mura monogram; no downloaded branding or assets.
Add-Type -AssemblyName System.Drawing
$Bitmap = New-Object Drawing.Bitmap(256, 256)
$Graphics = [Drawing.Graphics]::FromImage($Bitmap)
$Font = New-Object Drawing.Font('Georgia', 192, ([Drawing.FontStyle]::Italic), ([Drawing.GraphicsUnit]::Pixel))
$Brush = New-Object Drawing.SolidBrush([Drawing.ColorTranslator]::FromHtml('#202226'))
$Memory = New-Object IO.MemoryStream
try {
    $Graphics.SmoothingMode = 'AntiAlias'
    $Graphics.TextRenderingHint = 'AntiAliasGridFit'
    $Graphics.Clear([Drawing.ColorTranslator]::FromHtml('#d4b586'))
    $Graphics.DrawString('m', $Font, $Brush, 13, -3)
    $Bitmap.Save($Memory, [Drawing.Imaging.ImageFormat]::Png)
    $Png = $Memory.ToArray()
    $Stream = [IO.File]::Create($Icon)
    $Writer = New-Object IO.BinaryWriter($Stream)
    try {
        $Writer.Write([uint16]0); $Writer.Write([uint16]1); $Writer.Write([uint16]1)
        $Writer.Write([byte]0); $Writer.Write([byte]0); $Writer.Write([byte]0); $Writer.Write([byte]0)
        $Writer.Write([uint16]1); $Writer.Write([uint16]32); $Writer.Write([uint32]$Png.Length); $Writer.Write([uint32]22)
        $Writer.Write($Png)
    } finally { $Writer.Dispose() }
} finally { $Memory.Dispose(); $Brush.Dispose(); $Font.Dispose(); $Graphics.Dispose(); $Bitmap.Dispose() }
$Electron = Join-Path $Repo 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path -LiteralPath $Electron)) { throw 'Run npm ci and npm run setup:electron first.' }
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$Links = @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('Programs')) | ForEach-Object { Join-Path $_ 'Mura.lnk' }
$Arguments = @('"' + (Join-Path $PSScriptRoot 'write-shortcuts.cjs') + '"') + @($Links | ForEach-Object { '"' + $_ + '"' })
$Setup = Start-Process -FilePath $Electron -ArgumentList $Arguments -WorkingDirectory $Repo -WindowStyle Hidden -Wait -PassThru
if ($Setup.ExitCode -ne 0) { throw "Could not install Mura shortcuts (exit $($Setup.ExitCode))." }
$Shell = New-Object -ComObject WScript.Shell
foreach ($Link in $Links) {
    $Shortcut = $Shell.CreateShortcut($Link); $Shortcut.WindowStyle = 7; $Shortcut.Save()
    Write-Output "Created $Link"
}
