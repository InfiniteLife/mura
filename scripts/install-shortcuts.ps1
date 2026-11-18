$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$Cache = Join-Path $Repo '.cache'
New-Item -ItemType Directory -Path $Cache -Force | Out-Null
# Existing taskbar pins may still reference the original icon location.
$PreviousIcon = Join-Path $Cache 'mura.ico'
if (Test-Path -LiteralPath $PreviousIcon) { Copy-Item -LiteralPath (Join-Path $Repo 'resources/brand/mura.ico') -Destination $PreviousIcon -Force }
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
