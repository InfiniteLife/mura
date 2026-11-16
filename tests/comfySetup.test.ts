import { afterEach, expect, test } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateGenerationSettings } from '../src/shared/generation'
import { detectComfyFolder, discoverComfyInstallations } from '../src/main/generation/installations'
import { ComfyService } from '../src/main/generation/localComfy'
import { createServer } from 'node:net'
import { createServer as httpServer } from 'node:http'
import { once } from 'node:events'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture() { const root = await mkdtemp(join(tmpdir(), 'Mura comfy setup ')); roots.push(root); return root }
async function file(root: string, path: string) {
  const full = join(root, path); await mkdir(join(full, '..'), { recursive: true }); await writeFile(full, '')
}

test('old preferences keep their server and do not opt into startup', () => {
  expect(validateGenerationSettings({ codexPath: '', comfyUrl: 'http://localhost:8188' })).toEqual({
    codexPath: '', comfyUrl: 'http://localhost:8188', comfyInstallationId: '', comfyAutoStart: false,
  })
  expect(() => validateGenerationSettings({ codexPath: '', comfyUrl: 'http://localhost:8188', comfyAutoStart: 'false' })).toThrow(/startup/i)
})

test('finds 3D Gen Studio code, environment and separate model store without modifying them', async () => {
  const root = await fixture(), studio = join(root, 'appData', '3DGenStudio')
  await file(studio, 'comfyui/main.py'); await file(studio, 'comfy-venv/Scripts/python.exe')
  await mkdir(join(studio, 'comfy-data/models'), { recursive: true })
  const values = await discoverComfyInstallations({ appRoot: join(root, 'app'), appData: join(root, 'appData'), userData: join(root, 'profile') })
  expect(values).toHaveLength(1)
  expect(values[0]).toMatchObject({ name: '3D Gen Studio', directory: join(studio, 'comfyui'),
    python: join(studio, 'comfy-venv/Scripts/python.exe'), modelDirectory: join(studio, 'comfy-data/models') })
})

test('folder selection supports venv and portable layouts but rejects a missing interpreter', async () => {
  const root = await fixture()
  await file(root, 'venv/main.py')
  await expect(detectComfyFolder(join(root, 'venv'))).rejects.toThrow(/Python|environment/i)
  await file(root, 'venv/.venv/Scripts/python.exe')
  expect((await detectComfyFolder(join(root, 'venv'))).python).toBe(join(root, 'venv/.venv/Scripts/python.exe'))
  await file(root, 'portable/ComfyUI/main.py'); await file(root, 'portable/python_embeded/python.exe')
  expect((await detectComfyFolder(join(root, 'portable'))).python).toBe(join(root, 'portable/python_embeded/python.exe'))
})

test('startup stays opt-in; concurrent starts reuse one owned process and keep model paths external', async () => {
  const root = await fixture(), portProbe = createServer().listen(0, '127.0.0.1')
  await once(portProbe, 'listening')
  const port = (portProbe.address() as { port: number }).port
  await new Promise<void>(resolve => portProbe.close(() => resolve()))
  await file(root, 'comfy/cli_args.py'); await writeFile(join(root, 'comfy/cli_args.py'), '# --models-directory')
  await mkdir(join(root, 'models'))
  await writeFile(join(root, 'main.py'), `
    const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
    fs.appendFileSync(path.join(__dirname, 'starts.txt'), 'started\\n');
    http.createServer((req, res) => { res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ system: { comfyui_version: 'test', argv: process.argv.slice(1), pid: process.pid } }));
    }).listen(Number(process.argv[process.argv.indexOf('--port') + 1]), '127.0.0.1');
  `)
  const entry = { id: 'test', name: 'Fixture', directory: root, python: process.execPath, modelDirectory: join(root, 'models'), suggestedUrl: '' }
  const service = new ComfyService(join(root, 'profile'), async () => entry, () => {})
  const settings = { codexPath: '', comfyUrl: `http://127.0.0.1:${port}`, comfyInstallationId: 'test', comfyAutoStart: false }
  await service.autoStart(settings)
  await expect(readFile(join(root, 'starts.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
  let pid = 0
  try {
    const [first, second] = await Promise.all([service.start(settings), service.start(settings)])
    expect(first.state).toBe('ready'); expect(second).toEqual(first)
    const stats = await (await fetch(settings.comfyUrl + '/system_stats')).json(); pid = stats.system.pid
    expect(stats.system.argv).toContain(join(root, 'models'))
    expect(stats.system.argv).toContain(join(root, 'profile/comfy/test/user'))
    await service.start(settings)
    expect(await readFile(join(root, 'starts.txt'), 'utf8')).toBe('started\n')
  } finally { if (pid) { process.kill(pid); await new Promise(resolve => setTimeout(resolve, 300)) } }
}, 15000)

test('automatic startup failures are visible without rejecting app startup', async () => {
  const root = await fixture()
  const service = new ComfyService(root, async () => { throw new Error('Selected installation was moved') }, () => {})
  await service.autoStart({ codexPath: '', comfyUrl: 'http://127.0.0.1:8190', comfyInstallationId: 'missing', comfyAutoStart: true })
  expect(service.status).toMatchObject({ state: 'failed', message: expect.stringContaining('moved') })
})

test('a different running server is not mistaken for the selected installation or stopped', async () => {
  const root = await fixture(), server = httpServer((_req, response) => response.end(JSON.stringify({ system: { comfyui_version: 'test', argv: ['main.py'] } }))).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const settings = { codexPath: '', comfyUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, comfyInstallationId: 'selected' }
  const service = new ComfyService(root, async () => ({ id: 'selected', name: 'Selected', directory: root, python: '', modelDirectory: '', suggestedUrl: '' }), () => {})
  try {
    await expect(service.start(settings)).rejects.toThrow(/Running server/)
    expect((await service.check(settings)).state).toBe('failed')
    expect((await fetch(settings.comfyUrl)).ok).toBe(true)
    expect((await service.start({ ...settings, comfyInstallationId: '' })).state).toBe('ready')
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
})
