import { app, dialog, type BrowserWindow } from 'electron'
import { basename, dirname } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import type { ProjectSession } from '../projectStore'
import type { ToolPreferences } from '../toolSettings'
import { validateComfyWorkflow, validateGenerationSettings, type ComfyWorkflow, type GenerationRequest, type SavedWorkflow } from '../../shared/generation'
import { GenerationJobs } from './jobs'
import { runCodex } from './codex'
import { comfyCatalog, inspectWorkflow, runComfy, unloadComfyModels } from './comfyui'
import { authorizeCodexPath, readGenerationSettings, writeGenerationSettings } from './settings'
import { ComfyService } from './localComfy'
import { ComfyEditor } from './comfyEditor'
import { discoverComfyInstallations, rememberComfyFolder, resolveComfyInstallation } from './installations'
import { WorkflowLibrary, workflowReadiness } from './workflowLibrary'
import { registerComfySetupIpc } from './setupIpc'
import type { RegisterGenerationHandler } from './types'
import { prompt } from '../fileDialog'

export function registerGenerationIpc(window: BrowserWindow, userData: string, active: (token: string) => ProjectSession, register: RegisterGenerationHandler, tools: ToolPreferences) {
  const handle: RegisterGenerationHandler = (name, action) => register(name, (...args) => tools.useGeneration(() => action(...args)))
  const locations = { appRoot: app.getAppPath(), appData: app.getPath('appData'), userData }
  const library = new WorkflowLibrary(locations.appRoot, userData)
  const setup = registerComfySetupIpc(window, locations, handle)
  let editor: ComfyEditor | undefined
  const workflowEditor = () => editor ??= new ComfyEditor(window)
  const comfy = new ComfyService(userData, id => resolveComfyInstallation(locations, id), () => {
    if (tools.generationEnabled && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('mura:comfy-status', comfy.status)
  })
  let jobs: GenerationJobs | undefined
  const jobStore = () => jobs ??= new GenerationJobs(userData, { codex: runCodex, comfyui: async input => {
    if (input.settings.comfyInstallationId) { input.progress('Starting ComfyUI...'); await comfy.start(input.settings, input.signal) }
    input.signal.throwIfAborted()
    return runComfy(input)
  } }, () => {
    if (tools.generationEnabled && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('mura:generation-changed')
  })
  const origin = (session: ProjectSession) => ({ root: session.root, projectId: session.project.id, boardId: session.boardId })
  const preferences = async () => {
    const result = await readGenerationSettings(userData)
    if (result.warning) throw new Error(result.warning)
    return result.settings
  }
  handle('get-generation-settings', () => readGenerationSettings(userData))
  handle('list-comfy-installations', async () => (await discoverComfyInstallations(locations)).map(({ python: _python, ...entry }) => entry))
  handle('choose-comfy-installation', async () => {
    const choice = await dialog.showOpenDialog(window, { ...prompt('Choose a ComfyUI installation folder'), properties: ['openDirectory'] })
    if (choice.canceled || !choice.filePaths[0]) return null
    const { python: _python, ...entry } = await rememberComfyFolder(locations, choice.filePaths[0])
    return entry
  })
  handle('get-comfy-status', async () => comfy.check(await preferences()))
  handle('open-comfy-ui', async () => {
    const url = await comfy.browserUrl(await preferences())
    if (!window.isDestroyed()) await workflowEditor().open(url)
  })
  handle('show-comfy-editor', (top: number | null) => workflowEditor().showBelow(top))
  handle('close-comfy-editor', () => editor?.close())
  handle('capture-comfy-workflow', async () => workflowEditor().captureWorkflow((await preferences()).comfyUrl))
  handle('unload-comfy-models', async () => {
    const settings = await preferences(), status = await comfy.check(settings, { preserveFailure: false })
    if (status.state === 'stopped') return 'not-running'
    if (status.state !== 'ready') throw new Error(status.message)
    await unloadComfyModels(settings.comfyUrl)
    return 'requested'
  })
  handle('list-generation-workflows', async () => {
    const entries = await library.entries()
    let catalog: Record<string, any> | undefined, warning = ''
    try { catalog = await comfyCatalog((await preferences()).comfyUrl) }
    catch { warning = 'Start ComfyUI to check workflow availability. You can still choose a workflow now.' }
    return { entries: entries.map(({ workflow, ...entry }) => ({ ...entry, readiness: catalog ? workflowReadiness(workflow.graph, catalog) : { state: 'unchecked' as const, message: warning } })), warning }
  })
  handle('load-generation-workflow', (id: string) => {
    if (typeof id !== 'string' || id.length > 100) throw new Error('Invalid workflow selection.')
    return library.load(id)
  })
  handle('save-generation-workflow', async (name: string, workflow: SavedWorkflow, id?: string) => {
    const { workflow: _workflow, ...entry } = await library.save(name, workflow, id)
    return { ...entry, readiness: { state: 'unchecked' as const, message: 'Saved to your workflow library.' } }
  })
  let chosenExecutable: string | undefined
  handle('choose-codex-executable', async () => {
    const result = await dialog.showOpenDialog(window, { ...prompt('Choose your installed Codex executable'), properties: ['openFile'],
      ...(process.platform === 'win32' && { filters: [{ name: 'Codex executable', extensions: ['exe'] }] }) })
    if (result.canceled || !result.filePaths[0]) return null
    chosenExecutable = result.filePaths[0]; return chosenExecutable
  })
  handle('set-generation-settings', async (value: unknown) => {
    const next = validateGenerationSettings(value), current = await readGenerationSettings(userData)
    if (next.comfyInstallationId) await resolveComfyInstallation(locations, next.comfyInstallationId)
    if (comfy.status.state === 'starting' && (next.comfyInstallationId !== current.settings.comfyInstallationId || next.comfyUrl !== current.settings.comfyUrl)) throw new Error('Wait for ComfyUI startup to finish before changing its installation or address.')
    authorizeCodexPath(next.codexPath, current.settings.codexPath, chosenExecutable)
    const saved = await writeGenerationSettings(userData, next); chosenExecutable = undefined
    // Saving is local; a slow status check should not hold the settings dialog open.
    void tools.useGeneration(() => comfy.check(saved)).catch(error => console.error('ComfyUI status check failed:', error))
    return saved
  })
  handle('start-local-comfy', async () => comfy.start(await preferences()))
  if (tools.generationEnabled) void tools.useGeneration(async () => {
    const settings = await preferences()
    if (settings.comfyAutoStart) await comfy.autoStart(settings)
    else await comfy.check(settings)
  }).catch(error => console.error('ComfyUI preferences could not be loaded:', error))
  handle('start-generation', async (token: string, request: GenerationRequest) => {
    const session = active(token)
    await session.settle(); active(token)
    // The click snapshot contains only selected input bytes, never native file paths.
    // Jobs validate it independently; origin always comes from the active native session.
    return jobStore().start(origin(session), request, await preferences())
  })
  handle('list-generations', (token: string) => jobStore().list(origin(active(token))))
  handle('cancel-generation', (token: string, id: string) => jobStore().cancel(origin(active(token)), id))
  handle('read-generation-output', (token: string, id: string, output: string) => jobStore().readOutput(origin(active(token)), id, output))
  handle('acknowledge-generation', async (token: string, id: string) => {
    const session = active(token); await session.settle(); active(token)
    return jobStore().acknowledge(origin(session), id, session.savedElements)
  })
  handle('inspect-generation-workflow', async (graph: ComfyWorkflow, name: string) => {
    if (typeof name !== 'string' || name.length > 256) throw new Error('Invalid workflow name.')
    return inspectWorkflow((await preferences()).comfyUrl, validateComfyWorkflow(graph), name)
  })
  handle('choose-generation-workflow', async () => {
    const choice = await dialog.showOpenDialog(window, { ...prompt('Import a custom ComfyUI workflow'), defaultPath: await library.importDirectory(), filters: [{ name: 'ComfyUI API workflow', extensions: ['json'] }], properties: ['openFile'] })
    const path = choice.filePaths[0]
    if (choice.canceled || !path) return null
    await library.rememberDirectory(dirname(path))
    if ((await stat(path)).size > 4 * 1024 * 1024) throw new Error('Workflow is too large (maximum 4 MiB).')
    let graph: unknown
    try { graph = JSON.parse(await readFile(path, 'utf8')) } catch { throw new Error('The selected file is not readable workflow JSON.') }
    return inspectWorkflow((await preferences()).comfyUrl, validateComfyWorkflow(graph), basename(path))
  })
  return {
    assertIdle() {
      if (editor?.isOpen) throw new Error('Close the ComfyUI editor tab before turning off image generation. Its workflow has been kept open.')
      if (jobs?.isRunning) throw new Error('Finish or cancel the running generation before turning off image generation.')
      if (comfy.starting) throw new Error('Wait for ComfyUI startup to finish before turning off image generation.')
    },
    async shutdown() { if (tools.generationEnabled) { await setup.cancel(); await jobs?.shutdown() } },
  }
}
