import { spawn } from 'node:child_process'
import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const url = 'http://127.0.0.1:8190'
async function available() {
  try {
    const response = await fetch(`${url}/system_stats`, { signal: AbortSignal.timeout(1000), redirect: 'error' })
    if (!response.ok) return false
    const value = await response.json() as { system?: { comfyui_version?: string } }
    return typeof value.system?.comfyui_version === 'string'
  } catch { return false }
}
export async function startPreparedComfy(appRoot: string): Promise<{ url: string; message: string }> {
  if (await available()) return { url, message: 'ComfyUI is already available. No new process was started.' }
  const directory = join(appRoot, '.cache', 'comfyui'), python = join(directory, '.venv', 'Scripts', 'python.exe')
  try { await stat(python); await stat(join(directory, 'main.py')) }
  catch { throw new Error('No prepared local ComfyUI installation was found. Start your own ComfyUI and enter its address, or follow docs/generation.md to prepare the optional local installation.') }
  const logPath = join(directory, 'mura-server.log'), log = await open(logPath, 'a')
  let failure = '', exited = false
  try {
    const child = spawn(python, ['main.py', '--listen', '127.0.0.1', '--port', '8190', '--disable-auto-launch', '--disable-all-custom-nodes', '--offline'], {
      cwd: directory, windowsHide: true, detached: true, stdio: ['ignore', log.fd, log.fd],
    })
    child.on('error', error => { failure = error.message })
    child.on('exit', code => { exited = true; failure ||= `Server exited with code ${code}.` })
    child.unref()
    const deadline = Date.now() + 60000
    while (!failure && !exited && Date.now() < deadline) {
      if (await available()) return { url, message: 'Local ComfyUI started. It stays available after Mura closes so loaded models can be reused.' }
      await delay(500)
    }
    if (!exited) child.kill()
    throw new Error(`ComfyUI did not start: ${failure || 'startup exceeded 60 seconds'}. See ${logPath}. Existing servers were not stopped.`)
  } finally { await log.close() }
}
