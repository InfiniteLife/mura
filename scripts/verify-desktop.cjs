const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { mkdtemp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { spawnSync } = require('node:child_process')
async function run() {
  const repo = join(__dirname, '..'), root = await mkdtemp(join(tmpdir(), 'Mura launch test ')), profile = join(root, 'current profile')
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  const { windowsLaunch } = await import('./windows-launch.mjs')
  const probe = location => spawnSync(require('electron'), [join(__dirname, 'focus-desktop.cjs'), `--user-data-dir=${location}`], { env, windowsHide: true, timeout: 15000 })
  assert.equal(probe(profile).status, 10, 'No app in this profile should request a fresh launch')
  const app = await _electron.launch({ executablePath: require('electron'), args: [repo, `--user-data-dir=${profile}`], env })
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    await page.getByRole('navigation', { name: 'Project boards' }).waitFor()
    const handle = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readBigUInt64LE().toString())
    const metadata = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, 'read-taskbar-properties.ps1'), '-WindowHandle', handle], { env, windowsHide: true, timeout: 15000 })
    assert.equal(metadata.status, 0, metadata.stderr?.toString())
    const properties = JSON.parse(metadata.stdout.toString()), expected = windowsLaunch(repo, process.env.SystemRoot, profile)
    assert.equal(properties.appId, expected.appDetails.appId); assert.equal(properties.name, 'Mura')
    assert.equal(properties.command, expected.appDetails.relaunchCommand)
    assert.ok(properties.icon.includes('mura.ico'))
    const link = join(root, 'Mura.lnk')
    const install = spawnSync(require('electron'), [join(__dirname, 'write-shortcuts.cjs'), link], { env, windowsHide: true, timeout: 15000 })
    assert.equal(install.status, 0, install.stderr?.toString())
    const shortcut = await app.evaluate(({ shell }, path) => shell.readShortcutLink(path), link)
    assert.equal(shortcut.appUserModelId, properties.appId)
    assert.equal(shortcut.target.toLowerCase(), expected.shortcut.target.toLowerCase())
    assert.equal(shortcut.args, windowsLaunch(repo, process.env.SystemRoot).shortcut.args)
    console.log('PASS Windows window and shortcut properties identify Mura and relaunch its updating launcher, not bare Electron')
    await app.evaluate(({ app }) => { globalThis.focusedByProbe = false; app.once('second-instance', () => { globalThis.focusedByProbe = true }) })
    assert.equal(probe(join(root, 'unrelated profile')).status, 10, 'Other profiles must not intercept launch')
    assert.equal(await app.evaluate(() => globalThis.focusedByProbe), false)
    assert.equal(probe(profile).status, 0, 'Matching existing profile should be focused')
    assert.equal(await app.evaluate(() => globalThis.focusedByProbe), true)
    assert.equal(app.windows().length, 1)
    await app.evaluate(({ app }) => { globalThis.focusedByProbe = false; app.once('second-instance', () => { globalThis.focusedByProbe = true }) })
    const launch = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, 'launch-desktop.ps1'), '-UserDataDir', profile], {
      env: { ...env, ELECTRON_RUN_AS_NODE: '1', ELECTRON_RENDERER_URL: 'http://invalid.localhost' }, windowsHide: true, timeout: 15000,
    })
    assert.equal(launch.status, 0, launch.stderr?.toString())
    assert.equal(await app.evaluate(() => globalThis.focusedByProbe), true)
    console.log('PASS Focuses only the matching Mura profile without creating another window; paths with spaces work')
    console.log('PASS Hidden PowerShell launch clears inherited development settings and focuses the correct profile')
  } finally { await app.evaluate(({ app }) => app.exit()) }
  const fresh = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `
    $ErrorActionPreference = 'Stop'
    & (Join-Path $env:MURA_CHECK_REPO 'scripts/launch-desktop.ps1') -UserDataDir $env:MURA_CHECK_PROFILE
    $Deadline = (Get-Date).AddSeconds(10)
    $Main = $null
    try {
      do {
        $Main = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Where-Object { $_.CommandLine.Contains($env:MURA_CHECK_PROFILE) -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
        if ($Main -and (Get-Process -Id $Main.ProcessId).MainWindowHandle -ne 0) { break }
        Start-Sleep -Milliseconds 250
      } while ((Get-Date) -lt $Deadline)
      if (-not $Main -or (Get-Process -Id $Main.ProcessId).MainWindowHandle -eq 0) { throw 'Fresh shortcut launch did not show its app window' }
    } finally {
      # Visibility precedes editor readiness. Do not request a normal close here:
      # that correctly opens the save-safety warning during startup. Normal close
      # is covered by check:project after the editor is ready. This empty,
      # isolated fixture has no user data and is terminated only for cleanup.
      if ($Main) { Stop-Process -Id $Main.ProcessId -ErrorAction SilentlyContinue }
    }
  `], { env: { ...env, MURA_CHECK_REPO: repo, MURA_CHECK_PROFILE: join(root, 'fresh window') }, windowsHide: true, timeout: 120000 })
  assert.equal(fresh.status, 0, fresh.stderr?.toString())
  console.log('PASS Fresh hidden-launcher startup shows the app window')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
