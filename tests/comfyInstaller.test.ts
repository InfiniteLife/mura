import { afterEach, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { ComfyInstaller } from '../src/main/generation/comfyInstaller'
import { detectComfyFolder } from '../src/main/generation/installations'

const fault = vi.hoisted(() => ({ publish: false, moves: 0, registration: false }))
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, rename: async (from: string, to: string) => {
    if (fault.registration && to.endsWith('comfy-installations.json') || fault.publish && to.includes('MuraComfyUI') && (to.endsWith('ComfyUI_windows_portable') || ++fault.moves === 2)) {
      throw Object.assign(new Error('Fixture write denied'), { code: 'EACCES' })
    }
    return fs.rename(from, to)
  } }
})

// Mura installs ComfyUI's Windows package with the tar program that ships with Windows.
const onWindows = test.runIf(process.platform === 'win32')
const roots: string[] = []
afterEach(async () => { fault.publish = false; fault.registration = false; fault.moves = 0; for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'mura-install-flow-')); roots.push(root)
  const source = join(root, 'source'), portable = join(source, 'ComfyUI_windows_portable'), parent = join(root, 'chosen')
  await mkdir(join(portable, 'ComfyUI/comfy'), { recursive: true }); await mkdir(join(portable, 'python_embeded')); await mkdir(parent)
  await writeFile(join(portable, 'ComfyUI/main.py'), '# fixture'); await writeFile(join(portable, 'ComfyUI/comfy/cli_args.py'), '# --models-directory')
  await writeFile(join(portable, 'python_embeded/python.exe'), 'never executed')
  const archive = join(root, 'portable.7z')
  execFileSync(join(process.env.SystemRoot!, 'System32/tar.exe'), ['-a', '-cf', archive, '-C', source, 'ComfyUI_windows_portable'], { windowsHide: true })
  const files = [await readFile(archive), Buffer.from('model one'), Buffer.from('model two')], requests: string[] = []
  let slow = false
  const server = createServer((request, response) => {
    requests.push(request.url!); const data = files[Number(request.url!.slice(1))]
    if (!slow) { response.end(data); return }
    response.write(data.subarray(0, 1))
    const timer = setTimeout(() => response.end(data.subarray(1)), 2000)
    response.on('close', () => clearTimeout(timer))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const artifacts = files.map((data, index) => ({ name: `Fixture ${index}`, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/${index}`, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }))
  const locations = { appRoot: join(root, 'app'), appData: join(root, 'appData'), userData: join(root, 'profile') }
  await mkdir(locations.userData)
  const options = { package: artifacts[0], models: artifacts.slice(1).map((artifact, index) => ({ ...artifact, relativePath: `diffusion_models/test${index}.safetensors` })), unpackedBytes: 1024,
    hardware: async () => ({ supported: true, message: 'Fixture GPU' }), freeSpace: async () => 1024 ** 4 }
  const stop = async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
  return { root, parent, locations, options, files, requests, stop, slow: () => { slow = true } }
}

onWindows('review requires explicit confirmation; install reuses existing models and registers only a complete folder', async () => {
  const f = await fixture(), changes: string[] = [], service = new ComfyInstaller(f.locations, state => changes.push(state.phase), f.options)
  try {
    const existing = join(f.locations.appRoot, '.cache/comfyui')
    await mkdir(join(existing, '.venv/Scripts'), { recursive: true }); await mkdir(join(existing, 'models/diffusion_models'), { recursive: true })
    await writeFile(join(existing, 'main.py'), '# existing'); await writeFile(join(existing, '.venv/Scripts/python.exe'), '')
    await writeFile(join(existing, 'models/diffusion_models/test0.safetensors'), f.files[1])
    const review = await service.prepare(f.parent)
    expect(review.phase).toBe('review'); expect(f.requests).toEqual([])
    expect(review.plan!.items.map(item => item.action)).toEqual(['download', 'reuse', 'download'])
    await expect(service.install('not-the-approved-plan')).rejects.toThrow(/plan/i)
    expect(f.requests).toEqual([])
    const result = await service.install(review.plan!.id)
    expect(result.phase, result.message).toBe('completed'); expect(f.requests).toEqual(['/0', '/2'])
    expect(result.installation).toMatchObject({ name: 'Mura ComfyUI', suggestedUrl: 'http://127.0.0.1:8190' })
    expect(await readFile(join(result.installation!.directory, 'models/diffusion_models/test1.safetensors'))).toEqual(f.files[2])
    const shared = JSON.parse(await readFile(join(result.installation!.directory, 'extra_model_paths.yaml'), 'utf8'))
    expect(shared.mura_shared_0.diffusion_models).toBe(join(existing, 'models/diffusion_models'))
    expect(await readFile(join(existing, 'models/diffusion_models/test0.safetensors'))).toEqual(f.files[1])
    expect(JSON.parse(await readFile(join(f.locations.userData, 'comfy-installations.json'), 'utf8'))).toContain(result.installation!.directory)
    expect(changes).toContain('extracting'); expect(changes.at(-1)).toBe('completed')
  } finally { await f.stop() }
})

onWindows('existing destinations and insufficient disk space prevent installation without touching files', async () => {
  const f = await fixture()
  try {
    await mkdir(join(f.parent, 'MuraComfyUI')); await writeFile(join(f.parent, 'MuraComfyUI/keep.txt'), 'keep')
    const service = new ComfyInstaller(f.locations, () => {}, f.options)
    expect((await service.prepare(f.parent)).phase).toBe('failed')
    expect(await readFile(join(f.parent, 'MuraComfyUI/keep.txt'), 'utf8')).toBe('keep')
    const other = join(f.root, 'other'); await mkdir(other)
    const small = new ComfyInstaller(f.locations, () => {}, { ...f.options, freeSpace: async () => 1 })
    const review = await small.prepare(other)
    expect(review.phase).toBe('review'); expect(review.plan!.canInstall).toBe(false)
    await expect(small.install(review.plan!.id)).rejects.toThrow(/space/i)
    expect(f.requests).toEqual([])
  } finally { await f.stop() }
})

onWindows('failed downloads leave no registered or half-installed destination and can be reviewed again', async () => {
  const f = await fixture()
  try {
    const service = new ComfyInstaller(f.locations, () => {}, { ...f.options, package: { ...f.options.package, sha256: '0'.repeat(64) } })
    const review = await service.prepare(f.parent), result = await service.install(review.plan!.id)
    expect(result.phase).toBe('failed'); expect(result.message).toMatch(/checksum/i)
    const failure = JSON.parse(await readFile(join(f.locations.userData, 'comfy-setup-last.json'), 'utf8'))
    expect(failure.phase).toBe('downloading'); expect(failure.error).toMatch(/checksum/i)
    expect(await readdir(f.parent)).not.toContain('MuraComfyUI')
    await expect(readFile(join(f.locations.userData, 'comfy-installations.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await service.prepare(f.parent)).phase).toBe('review')
  } finally { await f.stop() }
})

onWindows('a filesystem without required hard links is rejected before any download', async () => {
  const f = await fixture()
  try {
    const service = new ComfyInstaller(f.locations, () => {}, { ...f.options, filesystem: async () => { throw new Error('Choose an NTFS location with write access') } })
    const review = await service.prepare(f.parent)
    expect(review.phase).toBe('review'); expect(review.plan!.canInstall).toBe(false)
    await expect(service.install(review.plan!.id)).rejects.toThrow(/NTFS/)
    expect(f.requests).toEqual([])
  } finally { await f.stop() }
})

onWindows('a failed publish leaves no broken destination and permits reviewing the cached download again', async () => {
  const f = await fixture()
  try {
    const service = new ComfyInstaller(f.locations, () => {}, f.options), review = await service.prepare(f.parent)
    fault.publish = true
    expect((await service.install(review.plan!.id)).phase).toBe('failed')
    fault.publish = false
    expect(await readdir(f.parent)).not.toContain('MuraComfyUI')
    expect((await service.prepare(f.parent)).phase).toBe('review')
  } finally { await f.stop() }
})

onWindows('registration failure retains an intact installation with manual connection guidance', async () => {
  const f = await fixture()
  try {
    const service = new ComfyInstaller(f.locations, () => {}, f.options), review = await service.prepare(f.parent)
    fault.registration = true
    const result = await service.install(review.plan!.id)
    expect(result.phase).toBe('failed'); expect(result.message).toMatch(/installed.*Choose another installation/i)
    expect((await detectComfyFolder(review.plan!.destination)).python).toMatch(/python.exe$/)
  } finally { await f.stop() }
})

onWindows('cancelling the installer settles its download, preserves no half-installation and allows retry', async () => {
  const f = await fixture()
  try {
    f.slow()
    const service = new ComfyInstaller(f.locations, () => {}, f.options), review = await service.prepare(f.parent)
    const pending = service.install(review.plan!.id), deadline = Date.now() + 3000
    while (!f.requests.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
    expect(f.requests).toEqual(['/0'])
    await expect(service.prepare(f.parent)).rejects.toThrow(/in progress/)
    expect((await service.cancel()).phase).toBe('cancelled')
    expect((await pending).phase).toBe('cancelled')
    expect(await readdir(f.parent)).not.toContain('MuraComfyUI')
    expect(await readdir(join(f.parent, '.mura-comfy-downloads'))).toEqual([])
    expect((await service.prepare(f.parent)).phase).toBe('review')
  } finally { await f.stop() }
})

onWindows('a pre-existing extraction directory is never treated as installer-owned cleanup', async () => {
  const f = await fixture()
  try {
    const service = new ComfyInstaller(f.locations, () => {}, f.options), review = await service.prepare(f.parent)
    const stage = join(f.parent, `.mura-comfy-stage-${review.plan!.id}`)
    await mkdir(stage); await writeFile(join(stage, 'keep.txt'), 'user file')
    expect((await service.install(review.plan!.id)).phase).toBe('failed')
    expect(await readFile(join(stage, 'keep.txt'), 'utf8')).toBe('user file')
  } finally { await f.stop() }
})
