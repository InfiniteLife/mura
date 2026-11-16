import { afterEach, expect, test } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

test.runIf(process.platform === 'win32').each([
  { show: true, visible: true, code: 0 }, { show: true, visible: true, code: 7 },
  { show: false, visible: false, code: 0 }, { show: true, visible: false, code: 0, delay: 0 },
])('desktop preparation reports progress and preserves its result: %j', ({ show, visible, code, delay = 2200 }) => {
  const root = mkdtempSync(join(tmpdir(), 'Mura progress ')); roots.push(root)
  mkdirSync(join(root, 'scripts'))
  writeFileSync(join(root, 'scripts/desktop-build.mjs'), `
    console.log('Preparing fixture')
    console.error('Fixture diagnostic')
    setTimeout(() => process.exit(${code}), ${delay})
  `)
  // Use a separate empty folder, never the user's app or boards. Observe the
  // native window while preparation is running, then require it to exit.
  const check = spawnSync('powershell.exe', ['-NoProfile', '-Command', `
    $ErrorActionPreference = 'Stop'
    $Command = '$ErrorActionPreference = "Stop"; $Result = & $env:MURA_PROGRESS_SCRIPT -Repo $env:MURA_PROGRESS_ROOT ${show ? '-ShowProgress' : ''}; exit $Result'
    $Encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Command))
    $Child = Start-Process powershell.exe -ArgumentList @('-NoProfile', '-EncodedCommand', $Encoded) -WindowStyle Hidden -PassThru
    $null = $Child.Handle
    $Visible = $false
    $Deadline = (Get-Date).AddSeconds(15)
    try {
      while (-not $Child.WaitForExit(100)) {
        $Child.Refresh()
        if ($Child.MainWindowTitle -eq 'Preparing Mura') { $Visible = $true }
        if ((Get-Date) -gt $Deadline) { throw 'Preparation did not finish' }
      }
      $Child.WaitForExit()
      @{ visible = $Visible; code = $Child.ExitCode } | ConvertTo-Json -Compress
    } finally {
      if (-not $Child.HasExited) { Stop-Process -Id $Child.Id }
      $Child.Dispose()
    }
  `], {
    env: { ...process.env, MURA_PROGRESS_ROOT: root,
      MURA_PROGRESS_SCRIPT: fileURLToPath(new URL('../scripts/desktop-build-progress.ps1', import.meta.url)) },
    windowsHide: true, encoding: 'utf8', timeout: 25000,
  })
  expect(check.status, check.stderr).toBe(0)
  expect(JSON.parse(check.stdout)).toEqual({ visible, code })
  const log = readFileSync(join(root, '.cache/desktop-launch.log'), 'utf8')
  expect(log).toContain('Preparing fixture')
  expect(log).toContain('Fixture diagnostic')
}, 30000)
