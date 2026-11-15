param([string]$UserDataDir, [switch]$PrepareOnly)
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$Cache = Join-Path $Repo '.cache'
$Log = Join-Path $Cache 'desktop-launch.log'
$Electron = Join-Path $Repo 'node_modules\electron\dist\electron.exe'
New-Item -ItemType Directory -Path $Cache -Force | Out-Null
# Serialize icon double-clicks so a second launch cannot overwrite an in-progress build.
$Key = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Repo)).Replace('\', '_').Replace('/', '_')
$Mutex = New-Object Threading.Mutex($false, "Local\Mura-Launch-$Key")
$Owned = $false
try {
    try { $Owned = $Mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $Owned = $true }
    if (-not $Owned) { exit 0 }
    if (-not (Test-Path -LiteralPath $Electron)) { throw 'Electron is missing. Run npm ci and npm run setup:electron in the Mura folder.' }
    # Parent tooling may set these; a desktop shortcut must always launch the built app.
    Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
    Remove-Item Env:ELECTRON_RENDERER_URL -ErrorAction SilentlyContinue
    $ProfileArgument = if ($UserDataDir) { '"--user-data-dir=' + $UserDataDir + '"' } else { $null }
    # Do not rebuild beneath an open app or restart it with unsaved work.
    if (-not $PrepareOnly) {
        $ProbeArguments = @('"' + (Join-Path $PSScriptRoot 'focus-desktop.cjs') + '"')
        if ($ProfileArgument) { $ProbeArguments += $ProfileArgument }
        $Probe = Start-Process -FilePath $Electron -ArgumentList $ProbeArguments -WorkingDirectory $Repo -WindowStyle Hidden -Wait -PassThru
        if ($Probe.ExitCode -eq 0) { exit 0 }
        if ($Probe.ExitCode -ne 10) { throw "Could not check whether Mura is open (exit $($Probe.ExitCode))." }
    }
    $Node = (Get-Command node.exe -ErrorAction Stop).Source
    & $Node (Join-Path $PSScriptRoot 'desktop-build.mjs') *> $Log
    if ($LASTEXITCODE -ne 0) { throw "Mura could not build the latest version. No older version was started.`nSee $Log" }
    if (-not $PrepareOnly) {
        $Arguments = @('"' + $Repo + '"')
        if ($ProfileArgument) { $Arguments += $ProfileArgument }
        # This is the requested interactive app, not a background helper.
        Start-Process -FilePath $Electron -ArgumentList $Arguments -WorkingDirectory $Repo -WindowStyle Normal | Out-Null
    }
} catch {
    $Message = "$_`n`nMura folder: $Repo`nLaunch log: $Log"
    $Message | Add-Content -LiteralPath $Log
    if (-not $PrepareOnly) {
        Add-Type -AssemblyName System.Windows.Forms
        [Windows.Forms.MessageBox]::Show($Message, 'Mura could not start', 'OK', 'Error') | Out-Null
    }
    Write-Error $Message
    exit 1
} finally {
    if ($Owned) { $Mutex.ReleaseMutex() }
    $Mutex.Dispose()
}
