import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const execute = promisify(execFile)
export async function findBlender() {
  const dir = join(process.env.ProgramFiles || 'C:/Program Files', 'Blender Foundation')
  const names = (await readdir(dir).catch(() => [] as string[])).filter(n => /^Blender [0-9.]+$/.test(n))
  for (const n of names.sort((a,b) => b.localeCompare(a, undefined, { numeric: true }))) {
    const exe = join(dir, n, 'blender.exe')
    if (await access(exe).then(() => true, () => false)) return exe
  }
  throw new Error('Blender was not found under Program Files/Blender Foundation. Install Blender there or import a self-contained GLB.')
}
export async function convertBlend(script: string, source: string, dest: string, signal?: AbortSignal) {
  const exe = await findBlender()
  try {
    await execute(exe, ['--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--python-exit-code', '1', '--python', script, '--', source, dest],
      { windowsHide: true, signal, timeout: 240_000, maxBuffer: 4 * 1024 * 1024 })
  } catch (error) {
    const e = error as Error & { stdout?: string; stderr?: string }
    const detail = [e.stderr, e.stdout].join('\n').split(/\r?\n/).reverse().find(s => /(?:RuntimeError|Error:|FileNotFoundError):? /.test(s))
    throw new Error('Blender preview failed: ' + (detail || e.message).slice(0, 1000))
  }
}
