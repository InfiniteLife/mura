import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
async function registeredCodexDesktop(): Promise<string | undefined> {
  const windows = process.env.SystemRoot
  if (!windows || !isAbsolute(windows)) return
  const powershell = join(windows, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  // Store updates change the versioned directory. Ask Windows for this user's registered package.
  const query = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-AppxPackage -Name OpenAI.Codex | Where-Object PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' | Select-Object -First 1 -ExpandProperty InstallLocation"
  try {
    const { stdout } = await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', query],
      { windowsHide: true, timeout: 8000, maxBuffer: 16384 })
    const root = stdout.trim()
    if (isAbsolute(root)) return root
  } catch { /* Package discovery may be unavailable; still try the standalone installation. */ }
}
async function isFile(path: string) {
  return isAbsolute(path) && (await stat(path).catch(() => null))?.isFile()
}

export async function findCodex(configured: string, desktopInstall = registeredCodexDesktop): Promise<string> {
  if (configured) {
    if (await isFile(configured)) return configured
    throw new Error('The selected Codex executable was not found. In AI connections > Codex connection, choose its new location or select Use automatic location.')
  }
  if (process.platform === 'win32') {
    const { APPDATA, LOCALAPPDATA } = process.env
    const triple = process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : undefined
    if (APPDATA && triple) {
      const npm = join(APPDATA, 'npm/node_modules/@openai/codex')
      const native = join('vendor', triple + '-pc-windows-msvc', 'bin/codex.exe')
      for (const root of [join(npm, 'node_modules/@openai/codex-win32-' + process.arch), npm]) {
        const exe = join(root, native)
        if (await isFile(exe)) return exe
      }
    }
    const desktop = await desktopInstall()
    if (desktop) {
      const exe = join(desktop, 'app/resources/codex.exe')
      if (await isFile(exe)) return exe
    }
    if (LOCALAPPDATA) {
      const exe = join(LOCALAPPDATA, 'OpenAI/Codex/bin/codex.exe')
      if (await isFile(exe)) return exe
    }
  }
  throw new Error('Codex was not found. Install Codex or open AI connections > Codex connection > Choose Codex executable.')
}
