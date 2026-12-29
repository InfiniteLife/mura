import { afterEach, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { downloadVerified, hashMatches, extractPortable, compatibleHardware } from '../src/main/generation/setupFiles'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture() { const root = await mkdtemp(join(tmpdir(), 'mura-installer-')); roots.push(root); return root }
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')

test('downloads exact bytes, verifies the hash, reports progress and reuses verified files', async () => {
  const root = await fixture(), data = Buffer.from('verified package fixture'), progress: number[] = []
  let requests = 0
  const server = createServer((_request, response) => { requests++; response.end(data) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const artifact = { name: 'Fixture', url: `http://127.0.0.1:${(server.address() as { port: number }).port}/artifact`, bytes: data.length, sha256: digest(data) }
  const path = join(root, 'package.7z')
  try {
    await downloadVerified(artifact, path, new AbortController().signal, bytes => progress.push(bytes))
    expect(await readFile(path)).toEqual(data)
    expect(await hashMatches(path, artifact, new AbortController().signal)).toBe(true)
    expect(progress.at(-1)).toBe(data.length)
    await downloadVerified(artifact, path, new AbortController().signal, () => {})
    expect(requests).toBe(1)
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
})

test('bad or cancelled downloads never become complete files and existing files are preserved', async () => {
  const root = await fixture(), data = Buffer.from('wrong'), expected = Buffer.from('right')
  const server = createServer((_request, response) => response.end(data)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const artifact = { name: 'Fixture', url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bytes: data.length, sha256: digest(expected) }
  const path = join(root, 'model'), controller = new AbortController()
  try {
    await expect(downloadVerified(artifact, path, controller.signal, () => {})).rejects.toThrow(/checksum/i)
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
    await writeFile(path, 'previous user data')
    await expect(downloadVerified(artifact, path, controller.signal, () => {})).rejects.toThrow(/existing/i)
    expect(await readFile(path, 'utf8')).toBe('previous user data')
    controller.abort()
    await expect(downloadVerified(artifact, join(root, 'cancelled'), controller.signal, () => {})).rejects.toMatchObject({ name: 'AbortError' })
    await expect(stat(join(root, 'cancelled'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
})

test.runIf(process.platform === 'win32')('system tar extracts a real 7z portable layout into a fresh destination', async () => {
  const root = await fixture(), source = join(root, 'source'), output = join(root, 'unpacked'), archive = join(root, 'portable.7z')
  const tar = join(process.env.SystemRoot!, 'System32/tar.exe')
  await mkdir(join(source, 'ComfyUI_windows_portable/ComfyUI'), { recursive: true })
  await mkdir(join(source, 'ComfyUI_windows_portable/python_embeded'))
  await writeFile(join(source, 'ComfyUI_windows_portable/ComfyUI/main.py'), '# fixture')
  await writeFile(join(source, 'ComfyUI_windows_portable/python_embeded/python.exe'), 'not executed')
  execFileSync(tar, ['-a', '-cf', archive, '-C', source, 'ComfyUI_windows_portable'], { windowsHide: true })
  await extractPortable(archive, output, new AbortController().signal)
  expect(await readFile(join(output, 'ComfyUI_windows_portable/ComfyUI/main.py'), 'utf8')).toBe('# fixture')
  await expect(extractPortable(archive, output, new AbortController().signal)).rejects.toThrow(/exist/i)
})

test('cancelling an active download releases its file and removes only its partial bytes', async () => {
  const root = await fixture(), data = Buffer.alloc(65536, 1), controller = new AbortController()
  const server = createServer((_request, response) => {
    response.write(data.subarray(0, 1024))
    const timer = setTimeout(() => response.end(data.subarray(1024)), 2000)
    response.on('close', () => clearTimeout(timer))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const artifact = { name: 'Cancelled download', url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bytes: data.length, sha256: digest(data) }
    await expect(downloadVerified(artifact, join(root, 'package'), controller.signal, () => controller.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(await readdir(root)).toEqual([])
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
})

test('guided package compatibility is explicit, not a silent backend fallback', () => {
  expect(compatibleHardware('win32', 'x64', 'NVIDIA GeForce RTX 3080 Ti Laptop GPU, 617.42, 16384').supported).toBe(true)
  expect(compatibleHardware('win32', 'x64', 'NVIDIA GeForce RTX 2060, 550.12, 6144')).toMatchObject({ supported: false, message: expect.stringMatching(/driver/i) })
  expect(compatibleHardware('win32', 'x64', 'NVIDIA GeForce GTX 1080, 617.42, 8192').supported).toBe(false)
  expect(compatibleHardware('darwin', 'arm64', '').supported).toBe(false)
  expect(compatibleHardware('win32', 'x64', '').supported).toBe(false)
})
