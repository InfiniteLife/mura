import { afterEach, expect, test, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateGenerationSettings } from '../src/shared/generation'
import { detectComfyFolder, discoverComfyInstallations } from '../src/main/generation/installations'
import { ComfyService } from '../src/main/generation/localComfy'
import { createServer, Server } from 'node:net'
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
  await file(root, 'mac/main.py'); await file(root, 'mac/venv/bin/python')
  expect((await detectComfyFolder(join(root, 'mac'))).python).toBe(join(root, 'mac/venv/bin/python'))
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

test('a reserved local port gives actionable feedback before starting Python or writing server files', async () => {
  const root = await fixture(), selected = { id: 'test', name: 'Fixture', directory: root, python: '', modelDirectory: '', suggestedUrl: '' }
  const service = new ComfyService(root, async () => selected, () => {})
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new Error('Connection refused'), { cause: { code: 'ECONNREFUSED' } }))
  const listen = vi.spyOn(Server.prototype, 'listen').mockImplementation(function (this: Server) {
    process.nextTick(() => this.emit('error', Object.assign(new Error('Permission denied'), { code: 'EACCES' })))
    return this
  })
  try {
    await expect(service.start({ codexPath: '', comfyUrl: 'http://127.0.0.1:8188', comfyInstallationId: selected.id })).rejects.toThrow(/port 8188.*AI connections.*Connection address/i)
    expect(service.status.state).toBe('failed')
    await expect(readFile(join(root, 'comfy/test/server.log'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { listen.mockRestore(); fetch.mockRestore() }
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

test('an occupied web endpoint gives connection guidance rather than a JSON parser error', async () => {
  const root = await fixture(), server = httpServer((_request, response) => response.end('<html>Other local app</html>')).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const settings = { codexPath: '', comfyUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
  const service = new ComfyService(root, async () => { throw new Error('Unused') }, () => {})
  try {
    await expect(service.start(settings)).rejects.toThrow(/not a ComfyUI server.*address/i)
    expect((await fetch(settings.comfyUrl)).ok).toBe(true)
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
})

test('an older health check cannot overwrite a newer startup status', async () => {
  const root = await fixture(), responses: import('node:http').ServerResponse[] = []
  const server = httpServer((_request, response) => { responses.push(response) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const service = new ComfyService(root, async () => { throw new Error('No installation needed') }, () => {})
  const settings = { codexPath: '', comfyUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
  const reply = (index: number) => responses[index].end(JSON.stringify({ system: { comfyui_version: 'test' } }))
  let starting: Promise<unknown> | undefined
  try {
    const checking = service.check(settings)
    while (responses.length < 1) await new Promise(resolve => setTimeout(resolve, 10))
    starting = service.start(settings)
    while (responses.length < 2) await new Promise(resolve => setTimeout(resolve, 10))
    const opening = service.browserUrl(settings)
    expect(await Promise.race([opening, new Promise(resolve => setTimeout(() => resolve('waiting'), 0))])).toBe('waiting')
    reply(0); await checking
    expect(service.status.state).toBe('starting')
    reply(1); await starting
    expect(service.status.state).toBe('ready')
    expect(await opening).toBe(settings.comfyUrl)
    expect(responses).toHaveLength(2)
  } finally {
    for (const response of responses) if (!response.writableEnded) response.end(JSON.stringify({ system: { comfyui_version: 'test' } }))
    await starting?.catch(() => {})
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('cancelling a generation stops waiting immediately without cancelling shared startup', async () => {
  const root = await fixture(), responses: import('node:http').ServerResponse[] = []
  const server = httpServer((_request, response) => { responses.push(response) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const service = new ComfyService(root, async () => { throw new Error('No installation needed') }, () => {})
  const settings = { codexPath: '', comfyUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
  const controller = new AbortController(), reason = new DOMException('Cancelled', 'AbortError')
  const waiting = service.start(settings, controller.signal).catch(error => error)
  try {
    while (!responses.length) await new Promise(resolve => setTimeout(resolve, 10))
    const shared = service.start(settings)
    controller.abort(reason)
    expect(await Promise.race([waiting, new Promise(resolve => setTimeout(() => resolve('still waiting'), 100))])).toBe(reason)
    expect(service.status.state).toBe('starting')
    responses[0].end(JSON.stringify({ system: { comfyui_version: 'test' } }))
    expect((await shared).state).toBe('ready')
    expect(responses).toHaveLength(1)
  } finally {
    for (const response of responses) if (!response.writableEnded) response.end(JSON.stringify({ system: { comfyui_version: 'test' } }))
    await waiting
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('failed owned startup stops its child process tree, not just the launcher', async () => {
  const root = await fixture(), portProbe = createServer().listen(0, '127.0.0.1')
  await once(portProbe, 'listening')
  const port = (portProbe.address() as { port: number }).port
  await new Promise<void>(resolve => portProbe.close(() => resolve()))
  await file(root, 'comfy/cli_args.py'); await writeFile(join(root, 'comfy/cli_args.py'), '# --models-directory')
  const worker = `require('node:http').createServer((_req, res) => res.end(JSON.stringify({ system: { comfyui_version: 'test', argv: ['unexpected.py'] } }))).listen(${port}, '127.0.0.1')`
  await writeFile(join(root, 'main.py'), `
    const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(worker)}], { stdio: 'ignore' });
    require('node:fs').writeFileSync(${JSON.stringify(join(root, 'child.pid'))}, String(child.pid));
    setInterval(() => {}, 1000);
  `)
  const service = new ComfyService(join(root, 'profile'), async () => ({ id: 'tree-test', name: 'Tree fixture', directory: root, python: process.execPath, modelDirectory: join(root, 'models'), suggestedUrl: '' }), () => {})
  let pid = 0
  try {
    await expect(service.start({ codexPath: '', comfyUrl: `http://127.0.0.1:${port}`, comfyInstallationId: 'tree-test' })).rejects.toThrow(/different ComfyUI/)
    pid = Number(await readFile(join(root, 'child.pid'), 'utf8'))
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(() => process.kill(pid, 0)).toThrow()
  } finally {
    if (pid) { try { process.kill(pid) } catch { /* Already stopped by the service. */ } }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
}, 15000)

test('a live cold startup can become ready after the old ninety-second cutoff without being restarted', async () => {
  const root = await fixture(), portProbe = createServer().listen(0, '127.0.0.1')
  await once(portProbe, 'listening')
  const port = (portProbe.address() as { port: number }).port
  await new Promise<void>(resolve => portProbe.close(() => resolve()))
  await file(root, 'comfy/cli_args.py'); await writeFile(join(root, 'comfy/cli_args.py'), '# --models-directory')
  await writeFile(join(root, 'main.py'), `
    const fs = require('node:fs'), path = require('node:path');
    fs.writeFileSync(path.join(__dirname, 'pid'), String(process.pid));
    const timer = setInterval(() => {
      if (!fs.existsSync(path.join(__dirname, 'ready'))) return;
      clearInterval(timer);
      require('node:http').createServer((_req, res) => res.end(JSON.stringify({ system: { comfyui_version: 'test', argv: process.argv.slice(1) } }))).listen(${port}, '127.0.0.1');
    }, 10);
  `)
  const service = new ComfyService(join(root, 'profile'), async () => ({ id: 'cold', name: 'Cold fixture', directory: root, python: process.execPath, modelDirectory: join(root, 'models'), suggestedUrl: '' }), () => {})
  const starting = service.start({ codexPath: '', comfyUrl: `http://127.0.0.1:${port}`, comfyInstallationId: 'cold' })
  let pid = 0, clock: ReturnType<typeof vi.spyOn> | undefined
  try {
    const deadline = Date.now() + 4000
    while (!pid && Date.now() < deadline) {
      try { pid = Number(await readFile(join(root, 'pid'), 'utf8')) } catch { await new Promise(resolve => setTimeout(resolve, 10)) }
    }
    expect(pid).toBeGreaterThan(0)
    const later = Date.now() + 100000
    clock = vi.spyOn(Date, 'now').mockReturnValue(later)
    await writeFile(join(root, 'ready'), '')
    expect((await starting).state).toBe('ready')
    expect(Number(await readFile(join(root, 'pid'), 'utf8'))).toBe(pid)
  } finally {
    clock?.mockRestore(); await starting.catch(() => {})
    if (pid) { try { process.kill(pid) } catch { /* Already stopped on failure. */ } }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
}, 15000)
