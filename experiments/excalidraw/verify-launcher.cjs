// Windows visibility smoke using the actual launcher, not Playwright's launcher.
// Requires the trial dev server on port 3002; never closes that server/user app.
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { mkdtemp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { promisify } = require('node:util')
const { once } = require('node:events')
const { startDesktop } = require('./launch.cjs')

async function run() {
  assert.equal(process.platform, 'win32', 'This smoke checks Windows native visibility')
  const response = await fetch('http://127.0.0.1:3002/', { signal: AbortSignal.timeout(5000) })
  assert.ok(response.ok, 'Start the trial dev server first')
  const child = startDesktop(true, await mkdtemp(join(tmpdir(), 'mura-launcher-smoke-')))
  try {
    await once(child, 'spawn')
    const deadline = Date.now() + 10000
    while (Date.now() < deadline && child.exitCode === null) {
      const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `(Get-Process -Id ${child.pid} -ErrorAction Stop).MainWindowHandle.ToInt64()`], { windowsHide: true })
      if (BigInt(stdout.trim()) !== 0n) {
        console.log('PASS actual Electron launcher exposes a visible native window')
        return
      }
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    assert.fail('Electron started but no visible native window appeared within 10 seconds')
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'); child.kill(); await exited
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
