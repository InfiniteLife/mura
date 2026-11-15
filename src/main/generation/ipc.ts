import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { basename } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import type { ProjectSession } from '../projectStore'
import { resolveGeneration } from '../../board/generationGraph'
import { validateComfyWorkflow, type ComfyWorkflow } from '../../shared/generation'
import { GenerationJobs } from './jobs'
import { runCodex } from './codex'
import { inspectWorkflow, runComfy } from './comfyui'
import { readGenerationSettings, writeGenerationSettings } from './settings'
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
  handle('set-generation-settings', (value: unknown) => writeGenerationSettings(userData, value))
  let startingComfy: ReturnType<typeof startPreparedComfy> | undefined
  handle('start-local-comfy', () => {
    startingComfy ??= startPreparedComfy(app.getAppPath()).finally(() => { startingComfy = undefined })
    return startingComfy
  })
  handle('start-generation', async (token: string, generatorId: string) => {
    const session = active(token)
    if (typeof generatorId !== 'string') throw new Error('Select a generation node first.')
    await session.settle(); active(token)
    const { elements, files } = session.document().snapshot
    // Resolve the saved scene, not renderer-supplied paths, prompts, or original files.
    const request = resolveGeneration(elements, files, generatorId)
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
