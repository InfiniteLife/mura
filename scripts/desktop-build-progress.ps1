param([Parameter(Mandatory = $true)][string]$Repo, [switch]$ShowProgress)
$ErrorActionPreference = 'Stop'
$Cache = Join-Path $Repo '.cache'
$Log = Join-Path $Cache 'desktop-launch.log'
$ErrorLog = Join-Path $Cache 'desktop-launch-error.log'
New-Item -ItemType Directory -Path $Cache -Force | Out-Null
$Node = (Get-Command node.exe -ErrorAction Stop).Source
$Window = $null
$Build = $null
try {
    if ($ShowProgress) {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class MuraProgressWindow {
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr window, int command);
}
'@
        [Windows.Forms.Application]::EnableVisualStyles()
        $Window = New-Object Windows.Forms.Form
        $Window.Text = 'Preparing Mura'
        $Window.ClientSize = New-Object Drawing.Size(440, 150)
        $Window.StartPosition = 'CenterScreen'
        $Window.FormBorderStyle = 'FixedDialog'
        $Window.ControlBox = $false
        $Window.BackColor = [Drawing.ColorTranslator]::FromHtml('#202226')
        $Window.ForeColor = [Drawing.ColorTranslator]::FromHtml('#e4dfd5')
        $Window.Font = New-Object Drawing.Font('Segoe UI', 10)
        $Icon = Join-Path $Repo 'resources/brand/mura.ico'
        if (Test-Path -LiteralPath $Icon) { $Window.Icon = New-Object Drawing.Icon($Icon) }
        $Message = New-Object Windows.Forms.Label
        $Message.Text = "Preparing your latest changes.`nMura will open automatically when ready."
        $Message.SetBounds(24, 22, 392, 56)
        $Progress = New-Object Windows.Forms.ProgressBar
        $Progress.Style = 'Marquee'
        $Progress.MarqueeAnimationSpeed = 30
        $Progress.SetBounds(24, 100, 392, 16)
        $Window.Controls.Add($Message)
        $Window.Controls.Add($Progress)
    }
    # Keep the UI responsive and both output streams draining during a build.
    $Arguments = @('"' + (Join-Path $Repo 'scripts/desktop-build.mjs') + '"')
    $Build = Start-Process -FilePath $Node -ArgumentList $Arguments -WorkingDirectory $Repo -WindowStyle Hidden -RedirectStandardOutput $Log -RedirectStandardError $ErrorLog -PassThru
    $null = $Build.Handle
    $Elapsed = [Diagnostics.Stopwatch]::StartNew()
    while (-not $Build.WaitForExit(100)) {
        if ($Window) {
            # Cached starts need no flashing splash screen.
            if (-not $Window.Visible -and $Elapsed.ElapsedMilliseconds -ge 750) {
                $Window.Show()
                # Windows applies the launcher's hidden startup state to its first
                # ShowWindow call. Explicitly show only this status window after it.
                $null = [MuraProgressWindow]::ShowWindow($Window.Handle, 5)
            }
            [Windows.Forms.Application]::DoEvents()
        }
    }
    $Build.WaitForExit()
    return $Build.ExitCode
} finally {
    if ($Window) { $Window.Dispose() }
    if ($Build) {
        $Build.WaitForExit()
        $Build.Dispose()
        $Errors = Get-Content -LiteralPath $ErrorLog -Raw
        if ($Errors) { Add-Content -LiteralPath $Log -Value $Errors }
    }
}
