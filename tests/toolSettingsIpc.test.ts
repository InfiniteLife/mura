import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { registerProjectIpc } from '../src/main/projectIpc'
import { ComfyService } from '../src/main/generation/localComfy'
import * as installations from '../src/main/generation/installations'
import { defaultGenerationSettings } from '../src/shared/generation'
import * as projectStore from '../src/main/projectStore'

const native = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => unknown>(), choose: vi.fn(), external: vi.fn(), codex: vi.fn(), closeEditor: vi.fn(),
}))
vi.mock('../src/main/generation/codex', () => ({ runCodex: native.codex }))
vi.mock('electron', () => ({
  app: { getAppPath: () => '', getPath: () => '' },
  ipcMain: { handle: (name: string, handler: (...args: any[]) => unknown) => native.handlers.set(name, handler) },
  dialog: { showOpenDialog: native.choose }, shell: { openExternal: native.external },
  session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }) },
  WebContentsView: class {
    webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, loadURL: async () => {}, isDestroyed: () => false, close: native.closeEditor })
    setBackgroundColor() {}
    setVisible() {}
  },
}))
const off = { showAll: false, imageGeneration: false }, on = { showAll: false, imageGeneration: true }
const providerPrefs = { ...defaultGenerationSettings, comfyInstallationId: 'local-fixture', comfyAutoStart: true }
const stopped = { state: 'stopped' as const, url: defaultGenerationSettings.comfyUrl, message: 'Stopped' }
let profile: string
beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'mura-optional-generation-'))
  vi.spyOn(ComfyService.prototype, 'check').mockResolvedValue(stopped)
  vi.spyOn(ComfyService.prototype, 'autoStart').mockResolvedValue(undefined)
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected provider call') }))
})
afterEach(async () => {
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks()
  await rm(profile, { recursive: true, force: true })
})
async function launch() {
  native.handlers.clear()
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, webContents: Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false }),
    contentView: { addChildView() {}, removeChildView() {} },
  })
  await registerProjectIpc(window as unknown as BrowserWindow, profile, event => {
    if (event !== trusted) throw new Error('Untrusted desktop request')
  })
}
const trusted = {}
async function invoke(name: string, ...args: unknown[]) {
  const handler = native.handlers.get('mura:' + name)
  if (!handler) throw new Error('Missing IPC handler: ' + name)
  return handler(trusted, ...args)
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }

it('keeps a fresh profile off across project creation and restart, regardless of Chromium files', async () => {
  await mkdir(join(profile, 'Local Storage'))
  await writeFile(join(profile, 'Preferences'), '{}')
  await launch()
  expect(await invoke('get-tool-settings')).toEqual({ settings: off })
  expect(await readdir(profile)).not.toContain('generation-jobs')
  native.choose.mockResolvedValueOnce({ canceled: false, filePaths: [join(profile, 'project')] })
  await invoke('create-project', { elements: [], files: {}, appState: {} })
  await launch()
  expect(await invoke('get-tool-settings')).toEqual({ settings: off })
  expect(ComfyService.prototype.check).not.toHaveBeenCalled()
  expect(ComfyService.prototype.autoStart).not.toHaveBeenCalled()
  expect(await readdir(profile)).not.toContain('generation-jobs')
})

it.each(['generation-jobs', 'last-project.json'])('retains the previous tools for an existing Mura profile with %s', async marker => {
  if (marker === 'generation-jobs') await mkdir(join(profile, marker))
  else await writeFile(join(profile, marker), '{}')
  await launch()
  expect(await invoke('get-tool-settings')).toEqual({ settings: on })
  expect(await invoke('get-generation-settings')).toHaveProperty('settings')
})

it('blocks every generation IPC before touching providers, setup, history or native pickers while off', async () => {
  await writeFile(join(profile, 'tool-settings.json'), JSON.stringify(off))
  const previous = JSON.stringify(providerPrefs)
  await writeFile(join(profile, 'generation-settings.json'), previous)
  await launch()
  for (const method of ['get-generation-settings', 'set-generation-settings', 'list-comfy-installations', 'choose-comfy-installation',
    'get-comfy-status', 'open-comfy-ui', 'show-comfy-editor', 'close-comfy-editor', 'capture-comfy-workflow', 'unload-comfy-models',
    'list-generation-workflows', 'load-generation-workflow', 'save-generation-workflow', 'choose-codex-executable', 'start-local-comfy',
    'start-generation', 'list-generations', 'cancel-generation', 'read-generation-output', 'acknowledge-generation',
    'inspect-generation-workflow', 'choose-generation-workflow', 'get-comfy-setup', 'choose-comfy-setup', 'install-comfy-setup',
    'cancel-comfy-setup', 'open-comfy-setup-source']) {
    await expect(invoke(method), method).rejects.toThrow(/Image generation.*(off|disabled)/i)
  }
  expect(native.choose).not.toHaveBeenCalled(); expect(native.external).not.toHaveBeenCalled()
  expect(ComfyService.prototype.autoStart).not.toHaveBeenCalled(); expect(ComfyService.prototype.check).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled(); expect(native.codex).not.toHaveBeenCalled()
  expect(await readFile(join(profile, 'generation-settings.json'), 'utf8')).toBe(previous)
  expect(await readdir(profile)).not.toContain('generation-jobs')
  expect(() => native.handlers.get('mura:set-tool-settings')!({}, on)).toThrow(/Untrusted/)
})

it('persists show-all separately, without treating a runtime enable as a launch or installation', async () => {
  await writeFile(join(profile, 'tool-settings.json'), JSON.stringify(off))
  await writeFile(join(profile, 'generation-settings.json'), JSON.stringify(providerPrefs))
  const all = { showAll: true, imageGeneration: false }
  await launch()
  expect(await invoke('set-tool-settings', all)).toEqual(all)
  expect(await invoke('get-generation-settings')).toEqual({ settings: providerPrefs })
  expect(ComfyService.prototype.autoStart).not.toHaveBeenCalled(); expect(ComfyService.prototype.check).not.toHaveBeenCalled()
  expect(native.choose).not.toHaveBeenCalled(); expect(await readdir(profile)).not.toContain('generation-jobs')
  await launch()
  expect(await invoke('get-tool-settings')).toEqual({ settings: all })
  await vi.waitFor(() => expect(ComfyService.prototype.autoStart).toHaveBeenCalledExactlyOnceWith(providerPrefs))
  expect(await invoke('set-tool-settings', off)).toEqual(off)
  await expect(invoke('get-generation-settings')).rejects.toThrow(/Image generation.*(off|disabled)/i)
  await launch()
  expect(await invoke('get-tool-settings')).toEqual({ settings: off })
  expect(ComfyService.prototype.autoStart).toHaveBeenCalledTimes(1)
})

it.each(['{damaged', '{"showAll":false,"imageGeneration":"yes"}'])('fails closed and preserves unreadable settings until explicit valid save: %s', async contents => {
  const path = join(profile, 'tool-settings.json')
  await writeFile(path, contents); await writeFile(join(profile, 'generation-settings.json'), JSON.stringify(providerPrefs))
  await launch()
  expect(await invoke('get-tool-settings')).toMatchObject({ settings: off, warning: expect.stringMatching(/could not|unreadable/i) })
  await expect(invoke('get-generation-settings')).rejects.toThrow(/Image generation.*(off|disabled)/i)
  for (const invalid of [null, [], {}, { showAll: 1, imageGeneration: true }, { showAll: true }]) {
    await expect(invoke('set-tool-settings', invalid)).rejects.toThrow(/settings/i)
  }
  expect(await readFile(path, 'utf8')).toBe(contents)
  expect(await invoke('set-tool-settings', on)).toEqual(on)
  expect(await invoke('get-tool-settings')).toEqual({ settings: on })
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(on)
  expect(ComfyService.prototype.autoStart).not.toHaveBeenCalled()
})

it('keeps a non-file settings path intact and surfaces both the read and save failure', async () => {
  const path = join(profile, 'tool-settings.json')
  await mkdir(path); await writeFile(join(path, 'untouched'), 'kept')
  await launch()
  expect(await invoke('get-tool-settings')).toMatchObject({ settings: off, warning: expect.any(String) })
  await expect(invoke('set-tool-settings', on)).rejects.toThrow()
  await expect(invoke('open-comfy-ui')).rejects.toThrow(/Image generation.*off/i)
  expect(await readFile(join(path, 'untouched'), 'utf8')).toBe('kept')
})

it('rejects disable during a native picker, and blocks new operations while committing a disable', async () => {
  await launch(); await invoke('set-tool-settings', on)
  const choice = deferred<{ canceled: boolean; filePaths: string[] }>()
  native.choose.mockReturnValueOnce(choice.promise)
  const choosing = invoke('choose-comfy-setup')
  await expect(invoke('set-tool-settings', off)).rejects.toThrow(/wait|finish|close/i)
  expect(await invoke('get-tool-settings')).toEqual({ settings: on })
  choice.resolve({ canceled: true, filePaths: [] }); expect(await choosing).toBeNull()
  const started = deferred<void>(), resume = deferred<void>(), originalWrite = projectStore.atomicWrite
  vi.spyOn(projectStore, 'atomicWrite').mockImplementation(async (path, data) => {
    if (path === join(profile, 'tool-settings.json')) { started.resolve(); await resume.promise }
    return originalWrite(path, data)
  })
  const disabling = invoke('set-tool-settings', off); await started.promise
  try {
    await expect(invoke('start-local-comfy')).rejects.toThrow(/off|disabled|changing/i)
    await expect(invoke('set-tool-settings', on)).rejects.toThrow(/wait|saving|chang/i)
    expect(ComfyService.prototype.check).not.toHaveBeenCalled()
  } finally { resume.resolve(); await disabling }
  expect(await invoke('get-tool-settings')).toEqual({ settings: off })
})

it('saves a connection without waiting for its status probe and keeps that probe inside the tool boundary', async () => {
  await launch(); await invoke('set-tool-settings', on)
  const started = deferred<void>(), reply = deferred<typeof stopped>()
  vi.mocked(ComfyService.prototype.check).mockImplementationOnce(() => { started.resolve(); return reply.promise })
  const saved = invoke('set-generation-settings', defaultGenerationSettings)
  await started.promise
  try {
    expect(await Promise.race([saved, new Promise(resolve => setImmediate(() => resolve('still waiting for the provider')))])).toEqual(defaultGenerationSettings)
    await expect(invoke('set-tool-settings', off)).rejects.toThrow(/wait|finish/i)
  } finally { reply.resolve(stopped); await saved }
  expect(await invoke('set-tool-settings', off)).toEqual(off)
})

it('keeps a background generation accessible until finished or explicitly cancelled', async () => {
  await launch(); await invoke('set-tool-settings', on)
  native.choose.mockResolvedValueOnce({ canceled: false, filePaths: [join(profile, 'project')] })
  const { token } = await invoke('create-project', { elements: [], files: {}, appState: {} }) as { token: string }
  native.codex.mockImplementationOnce(({ signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  const job = await invoke('start-generation', token, { generatorId: 'gen', config: { version: 1, provider: 'codex', prompt: '' },
    prompt: 'test', sourceIds: [], references: [] }) as { id: string }
  await expect(invoke('set-tool-settings', off)).rejects.toThrow(/finish|cancel/i)
  await invoke('cancel-generation', token, job.id)
  expect(await invoke('set-tool-settings', off)).toEqual(off)
  await invoke('set-tool-settings', on)
  expect(await invoke('list-generations', token)).toMatchObject([{ id: job.id, status: 'cancelled' }])
})

it('does not silently close a live workflow editor, including a tab hidden behind the board', async () => {
  await launch(); await invoke('set-tool-settings', on)
  vi.mocked(ComfyService.prototype.check).mockResolvedValue({ ...stopped, state: 'ready' })
  await invoke('open-comfy-ui'); await invoke('show-comfy-editor', null)
  await expect(invoke('set-tool-settings', off)).rejects.toThrow(/close.*ComfyUI.*tab/i)
  expect(native.closeEditor).not.toHaveBeenCalled()
  await invoke('close-comfy-editor')
  expect(await invoke('set-tool-settings', off)).toEqual(off)
})

it('waits for shared ComfyUI startup even after the job that requested it was cancelled', async () => {
  await writeFile(join(profile, 'tool-settings.json'), JSON.stringify(off))
  await writeFile(join(profile, 'generation-settings.json'), JSON.stringify(providerPrefs))
  await launch(); await invoke('set-tool-settings', on)
  native.choose.mockResolvedValueOnce({ canceled: false, filePaths: [join(profile, 'project')] })
  const { token } = await invoke('create-project', { elements: [], files: {}, appState: {} }) as { token: string }
  const directory = join(profile, 'comfy-fixture'), probe = deferred<Response>()
  vi.spyOn(installations, 'resolveComfyInstallation').mockResolvedValue({ id: 'local-fixture', name: 'Fixture', directory,
    modelDirectory: directory, python: '', suggestedUrl: providerPrefs.comfyUrl })
  const transport = vi.fn(() => probe.promise); vi.stubGlobal('fetch', transport)
  const job = await invoke('start-generation', token, { generatorId: 'gen', config: { version: 1, provider: 'comfyui', prompt: '' },
    prompt: 'test', sourceIds: [], references: [] }) as { id: string }
  await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1))
  await invoke('cancel-generation', token, job.id)
  await expect(invoke('set-tool-settings', off)).rejects.toThrow(/ComfyUI startup/i)
  probe.resolve(Response.json({ system: { comfyui_version: 'fixture', argv: [join(directory, 'main.py')] } }))
  await vi.waitFor(async () => expect(await invoke('set-tool-settings', off)).toEqual(off))
  expect(transport).toHaveBeenCalledTimes(1)
})
