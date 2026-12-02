import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import { addGenerationResults } from './generationElements'
import type { useProject } from './useProject'
import type { Snapshot } from './snapshot'
import { submitGeneration } from './generationGraph'
import { rememberEditingConfig } from './generationEditing'
import { importedGenerationOutputs } from '../shared/generationOutputs'

const noJobs: GenerationJob[] = []

export function useGeneration(api: ExcalidrawImperativeAPI | null, workspace: ReturnType<typeof useProject>, importing: MutableRefObject<boolean>, generationEnabled: boolean) {
  const { project, revision } = workspace
  // A result from before disabling (even if already re-enabled) cannot act on the board.
  const session = useMemo(() => ({ active: false, attempted: new Set<string>(), listing: 0 }), [generationEnabled, project?.token])
  useLayoutEffect(() => {
    session.active = generationEnabled
    return () => { session.active = false }
  }, [session, generationEnabled])
  const [listed, setListed] = useState<{ session: typeof session; jobs: GenerationJob[] }>(), [pending, setPending] = useState(false)
  const jobs = listed?.session === session ? listed.jobs : noJobs
  const sessionStarted = useRef(Date.now()), notified = useRef(new Set<string>())
  useEffect(() => {
    if (!session.active) return
    for (const job of jobs) {
      if (job.createdAt < sessionStarted.current || notified.current.has(job.id) || !(job.error || job.status === 'failed' || job.status === 'interrupted')) continue
      notified.current.add(job.id)
      const board = project?.project.boards.find(board => board.id === job.boardId)?.name || 'Original board'
      workspace.setError(`${job.provider === 'comfyui' ? 'ComfyUI' : 'Codex'} generation on "${board}": ${job.error || job.message}`)
    }
  }, [session, jobs])
  async function refresh() {
    if (!session.active || !project) return
    const listing = ++session.listing
    const next = await window.desktop.listGenerations(project.token)
    if (session.active && listing === session.listing) setListed({ session, jobs: next })
  }
  useEffect(() => {
    if (!session.active || !project) return
    const reload = () => { void refresh().catch(error => { if (session.active) workspace.setError(String(error)) }) }
    reload(); return window.desktop.onGenerationChanged(reload)
  }, [session])
  const snapshot = (): Snapshot => {
    const { scrollX, scrollY, zoom, theme, viewBackgroundColor } = api!.getAppState()
    return { elements: api!.getSceneElements(), files: api!.getFiles(), appState: { scrollX, scrollY, zoom, theme, viewBackgroundColor } }
  }
  async function locked(action: () => Promise<void>) {
    if (!session.active) return false
    if (!api || !project) { workspace.setError('Save this board to a project folder before generating.'); return false }
    if (importing.current || workspace.busy || !workspace.isCurrent(revision)) return false
    importing.current = true; setPending(true); workspace.setError('')
    try { await action(); return session.active } catch (error) { if (session.active) workspace.setError(String(error)); return false }
    finally { importing.current = false; setPending(false) }
  }
  async function run(generatorId: string) {
    await locked(async () => {
      await submitGeneration(api!.getSceneElements(), api!.getFiles(), generatorId,
        () => workspace.flush(revision, snapshot()), async request => {
          if (!session.active) return
          let warning = ''
          try { if (request.references.length) rememberEditingConfig(request.config) }
          catch (error) { warning = `Could not remember these editing settings: ${String(error)}` }
          const job = await window.desktop.startGeneration(project!.token, request)
          if (session.active && warning) workspace.setError(warning)
          return job
        })
      await refresh()
    })
  }
  async function cancel(job: GenerationJob) {
    if (!session.active || !project) return
    try { await window.desktop.cancelGeneration(project.token, job.id) }
    catch (error) { if (session.active) workspace.setError(String(error)) }
  }
  async function importResult(job: GenerationJob) {
    return locked(async () => {
      if (job.boardId !== project!.boardId) throw new Error('Open the originating board to add this result.')
      session.attempted.add(job.id)
      const present = importedGenerationOutputs(api!.getSceneElements(), job.id)
      const files = []
      for (const output of job.outputs) {
        if (!session.active) return
        if (!present.has(output.id)) files.push(await window.desktop.readGenerationOutput(project!.token, job.id, output.id))
      }
      if (!session.active) return
      if (!workspace.isCurrent(revision)) throw new Error('Board changed before importing; generated results are still waiting.')
      const placed = await addGenerationResults(api!, job, files, () => session.active && workspace.isCurrent(revision))
      if (!session.active) return
      await workspace.flush(revision, snapshot())
      if (!session.active) return
      await window.desktop.acknowledgeGeneration(project!.token, job.id)
      await refresh()
      if (session.active) workspace.setMessage(placed === 'stack' ? 'New versions added to the stack and saved' : placed === 'unavailable-stack'
        ? 'The original stack is unavailable. Generated images were saved separately on the board.' : 'Generated images added and saved')
    })
  }
  useEffect(() => {
    if (!session.active || !api || !project || workspace.busy || pending || importing.current || !workspace.isCurrent(revision)) return
    const next = jobs.find(job => job.status === 'completed' && job.boardId === project.boardId && !session.attempted.has(job.id) && api.getSceneElements().some(e => e.id === job.generatorId))
    if (next) void importResult(next)
  }, [session, jobs, api, workspace.busy, workspace.closed, revision, pending])
  return { jobs, pending, run, cancel, importResult, isActive: () => session.active }
}
