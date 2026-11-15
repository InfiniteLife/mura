import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { basename } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import type { ProjectSession } from '../projectStore'
import { validateComfyWorkflow, validateGenerationSettings, type ComfyWorkflow, type GenerationRequest } from '../../shared/generation'
import { GenerationJobs } from './jobs'
import { runCodex } from './codex'
import { inspectWorkflow, runComfy } from './comfyui'
import { authorizeCodexPath, readGenerationSettings, writeGenerationSettings } from './settings'
import { startPreparedComfy } from './localComfy'

export function registerGenerationIpc(window: BrowserWindow, userData: string, active: (token: string) => ProjectSession, assertTrusted: (event: IpcMainInvokeEvent) => void) {
  const jobs = new GenerationJobs(userData, { codex: runCodex, comfyui: runComfy }, () => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('mura:generation-changed')
  })
  const handle = (name: string, action: (...args: any[]) => unknown) => ipcMain.handle(`mura:${name}`, (event, ...args) => { assertTrusted(event); return action(...args) })
  const origin = (session: ProjectSession) => ({ root: session.root, projectId: session.project.id, boardId: session.boardId })
  const preferences = async () => {
    const result = await readGenerationSettings(userData)
    if (result.warning) throw new Error(result.warning)
    return result.settings
  }
  handle('get-generation-settings', () => readGenerationSettings(userData))
  let chosenExecutable: string | undefined
  handle('choose-codex-executable', async () => {
    const result = await dialog.showOpenDialog(window, { title: 'Choose your installed Codex executable', properties: ['openFile'], filters: [{ name: 'Codex executable', extensions: ['exe'] }] })
    if (result.canceled || !result.filePaths[0]) return null
    chosenExecutable = result.filePaths[0]; return chosenExecutable
  })
  handle('set-generation-settings', async (value: unknown) => {
    const next = validateGenerationSettings(value), current = await readGenerationSettings(userData)
    authorizeCodexPath(next.codexPath, current.settings.codexPath, chosenExecutable)
    const saved = await writeGenerationSettings(userData, next); chosenExecutable = undefined; return saved
  })
  let startingComfy: ReturnType<typeof startPreparedComfy> | undefined
  handle('start-local-comfy', () => {
    startingComfy ??= startPreparedComfy(app.getAppPath()).finally(() => { startingComfy = undefined })
    return startingComfy
  })
  handle('start-generation', async (token: string, request: GenerationRequest) => {
    const session = active(token)
    await session.settle(); active(token)
    // The click snapshot contains only selected input bytes, never native file paths.
    // Jobs validate it independently; origin always comes from the active native session.
    return jobs.start(origin(session), request, await preferences())
  })
  handle('list-generations', (token: string) => jobs.list(origin(active(token))))
  handle('cancel-generation', (token: string, id: string) => jobs.cancel(origin(active(token)), id))
  handle('read-generation-output', (token: string, id: string, output: string) => jobs.readOutput(origin(active(token)), id, output))
  handle('acknowledge-generation', async (token: string, id: string) => {
    const session = active(token); await session.settle(); active(token)
    return jobs.acknowledge(origin(session), id, session.savedElements)
  })
  handle('inspect-generation-workflow', async (graph: ComfyWorkflow, name: string) => {
    if (typeof name !== 'string' || name.length > 256) throw new Error('Invalid workflow name.')
    return inspectWorkflow((await preferences()).comfyUrl, validateComfyWorkflow(graph), name)
  })
  handle('choose-generation-workflow', async () => {
    const choice = await dialog.showOpenDialog(window, { title: 'Choose a ComfyUI API-format workflow', filters: [{ name: 'ComfyUI API workflow', extensions: ['json'] }], properties: ['openFile'] })
    const path = choice.filePaths[0]
    if (choice.canceled || !path) return null
    if ((await stat(path)).size > 4 * 1024 * 1024) throw new Error('Workflow is too large (maximum 4 MiB).')
    let graph: unknown
    try { graph = JSON.parse(await readFile(path, 'utf8')) } catch { throw new Error('The selected file is not readable workflow JSON.') }
    return inspectWorkflow((await preferences()).comfyUrl, validateComfyWorkflow(graph), basename(path))
  })
  return jobs
}
