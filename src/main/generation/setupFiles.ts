import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, mkdir, open, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { execFile } from 'node:child_process'

export interface SetupArtifact { name: string; url: string; bytes: number; sha256: string }
export interface SetupHardware { supported: boolean; message: string; vramMiB?: number }

export async function verifySetupFilesystem(parent: string) {
  const source = join(parent, `.mura-link-check-${randomUUID()}`), target = `${source}.link`
  let sourceOwned = false, targetOwned = false
  try {
    const file = await open(source, 'wx'); sourceOwned = true; await file.close()
    await link(source, target); targetOwned = true
  } catch (error) {
    throw new Error(`This location cannot create the file links required by setup. Choose a writable folder on an NTFS drive (such as your Windows drive). ${String(error)}`)
  } finally {
    if (targetOwned) await unlink(target)
    if (sourceOwned) await unlink(source)
  }
}

export async function hashMatches(path: string, artifact: SetupArtifact, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted()
  let info
  try { info = await stat(path) } catch (error: any) { if (error.code === 'ENOENT') return false; throw error }
  if (!info.isFile() || info.size !== artifact.bytes) return false
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path, { signal, highWaterMark: 1024 * 1024 })) hash.update(chunk)
  return hash.digest('hex') === artifact.sha256
}

export async function downloadVerified(artifact: SetupArtifact, path: string, signal: AbortSignal, progress: (bytes: number) => void) {
  signal.throwIfAborted()
  try {
    await stat(path)
    if (!await hashMatches(path, artifact, signal)) throw new Error(`Existing download failed verification: ${path}. It was not overwritten.`)
    progress(artifact.bytes); return
  } catch (error: any) { if (error.code !== 'ENOENT') throw error }
  await mkdir(dirname(path), { recursive: true })
  const partial = `${path}.partial-${randomUUID()}`, output = await open(partial, 'wx')
  try {
    const response = await fetch(artifact.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(4 * 60 * 60 * 1000)]) })
    if (!response.ok || !response.body) throw new Error(`${artifact.name} download failed (${response.status}). No installation was changed.`)
    const reader = response.body.getReader(), hash = createHash('sha256')
    let bytes = 0, lastUpdate = 0
    try {
      while (true) {
        signal.throwIfAborted()
        const next = await reader.read()
        if (next.done) break
        bytes += next.value.byteLength
        if (bytes > artifact.bytes) throw new Error(`${artifact.name} download is larger than its pinned size.`)
        hash.update(next.value)
        await output.writeFile(next.value)
        if (Date.now() - lastUpdate > 250) { progress(bytes); lastUpdate = Date.now() }
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
    if (bytes !== artifact.bytes || hash.digest('hex') !== artifact.sha256) throw new Error(`${artifact.name} checksum verification failed. The incomplete download was discarded.`)
    signal.throwIfAborted()
    await output.close()
    // An exclusive hard link publishes complete bytes without replacing any existing file.
    await link(partial, path)
    progress(bytes)
  } finally { await output.close(); await unlink(partial).catch(error => { if (error.code !== 'ENOENT') throw error }) }
}

async function command(executable: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    let failure: Error | null = null, result = ''
    const child = execFile(executable, args, { windowsHide: true, signal, timeout: 10 * 60 * 1000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      failure = error; result = stdout
    })
    child.on('error', error => { failure = error })
    // Cancellation must wait for the extractor to release its files before cleanup.
    child.on('close', () => failure ? reject(failure) : resolve(result))
  })
}
export async function extractPortable(archive: string, destination: string, signal: AbortSignal, created = () => {}) {
  signal.throwIfAborted()
  const tar = join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe')
  const listing = await command(tar, ['-tf', archive], signal)
  const names = listing.split(/\r?\n/).filter(Boolean).map(name => name.replaceAll('\\', '/').replace(/\/$/, ''))
  if (!names.length || names.some(name => !/^ComfyUI_windows_portable(?:\/|$)/.test(name) || name.split('/').includes('..') || name.includes(':'))) {
    throw new Error('The portable archive has an unexpected layout. It was not extracted.')
  }
  await mkdir(destination)
  created()
  await command(tar, ['-xf', archive, '-C', destination], signal)
}

export function compatibleHardware(platform: string, arch: string, nvidia: string): SetupHardware {
  if (platform !== 'win32' || arch !== 'x64') return { supported: false, message: 'Guided installation currently supports Windows x64 with an NVIDIA RTX GPU. You can still connect an existing ComfyUI server.' }
  const rows = nvidia.trim().split(/\r?\n/).map(line => line.split(',').map(value => value.trim()))
  const gpu = rows.find(([name, driver, memory]) => /\bRTX\b/.test(name) && /^\d+\.\d+$/.test(driver) && Number(memory) > 0)
  if (!gpu) return { supported: false, message: 'No NVIDIA RTX GPU could be confirmed. Choose an existing ComfyUI installation instead; no alternate GPU package will be installed silently.' }
  if (Number(gpu[1].split('.')[0]) < 580) return { supported: false, message: `NVIDIA driver ${gpu[1]} is too old for this CUDA 13 package. Update the NVIDIA driver (580 series or newer), then check again.` }
  return { supported: true, message: `${gpu[0]} / driver ${gpu[1]} / ${(Number(gpu[2]) / 1024).toFixed(1)} GiB VRAM. Model memory use depends on image size; availability is not a performance guarantee.`, vramMiB: Number(gpu[2]) }
}
export async function detectSetupHardware(): Promise<SetupHardware> {
  if (process.platform !== 'win32' || process.arch !== 'x64') return compatibleHardware(process.platform, process.arch, '')
  try {
    const output = await command(join(process.env.SystemRoot || 'C:/Windows', 'System32/nvidia-smi.exe'), ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader,nounits'], AbortSignal.timeout(5000))
    return compatibleHardware(process.platform, process.arch, output)
  } catch { return compatibleHardware(process.platform, process.arch, '') }
}
