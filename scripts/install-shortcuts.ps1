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
$Shell = New-Object -ComObject WScript.Shell
foreach ($Directory in @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('Programs'))) {
    $Link = Join-Path $Directory 'Mura.lnk'
    $Shortcut = $Shell.CreateShortcut($Link)
    $Shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $Shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $PSScriptRoot 'launch-desktop.ps1') + '"'
    $Shortcut.WorkingDirectory = $Repo
    $Shortcut.IconLocation = "$Icon,0"
    $Shortcut.Description = 'Mura - your current local game-development workspace'
    $Shortcut.WindowStyle = 7
    $Shortcut.Save()
    Write-Output "Created $Link"
}
