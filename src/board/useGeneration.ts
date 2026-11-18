import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import { addGenerationResults } from './generationElements'
import type { useProject } from './useProject'
import type { Snapshot } from './snapshot'
import { submitGeneration } from './generationGraph'
import { rememberEditingConfig } from './generationEditing'
import { importedGenerationOutputs } from '../shared/generationOutputs'

export function useGeneration(api: ExcalidrawImperativeAPI | null, workspace: ReturnType<typeof useProject>, importing: MutableRefObject<boolean>) {
  const [jobs, setJobs] = useState<GenerationJob[]>([]), [pending, setPending] = useState(false)
  const attempted = useRef(new Set<string>()), { project, revision } = workspace
  const jobProject = useRef<string | undefined>(undefined)
  const sessionStarted = useRef(Date.now()), notified = useRef(new Set<string>())
  useEffect(() => {
    for (const job of jobs) {
      if (job.createdAt < sessionStarted.current || notified.current.has(job.id) || !(job.error || job.status === 'failed' || job.status === 'interrupted')) continue
      notified.current.add(job.id)
      const board = project?.project.boards.find(board => board.id === job.boardId)?.name || 'Original board'
      workspace.setError(`${job.provider === 'comfyui' ? 'ComfyUI' : 'Codex'} generation on "${board}": ${job.error || job.message}`)
    }
  }, [jobs])
  useEffect(() => {
    let alive = true
    if (jobProject.current !== project?.root) setJobs([])
    jobProject.current = project?.root; attempted.current.clear()
    async function refresh() {
      if (!project) return
      try { const next = await window.desktop.listGenerations(project.token); if (alive) setJobs(next) }
      catch (error) { if (alive) workspace.setError(String(error)) }
    }
    void refresh()
    const unsubscribe = window.desktop.onGenerationChanged(() => { void refresh() })
    return () => { alive = false; unsubscribe() }
  }, [project?.token])
  const snapshot = (): Snapshot => {
    const { scrollX, scrollY, zoom, theme, viewBackgroundColor } = api!.getAppState()
    return { elements: api!.getSceneElements(), files: api!.getFiles(), appState: { scrollX, scrollY, zoom, theme, viewBackgroundColor } }
  }
  async function locked(action: () => Promise<void>) {
    if (!api || !project) { workspace.setError('Save this board to a project folder before generating.'); return false }
    if (importing.current || workspace.busy || !workspace.isCurrent(revision)) return false
    importing.current = true; setPending(true); workspace.setError('')
    try { await action(); return true } catch (error) { workspace.setError(String(error)); return false }
    finally { importing.current = false; setPending(false) }
  }
  async function run(generatorId: string) {
    await locked(async () => {
      await submitGeneration(api!.getSceneElements(), api!.getFiles(), generatorId,
        () => workspace.flush(revision, snapshot()), async request => {
          let warning = ''
          try { if (request.references.length) rememberEditingConfig(request.config) }
          catch (error) { warning = `Could not remember these editing settings: ${String(error)}` }
          const job = await window.desktop.startGeneration(project!.token, request)
          if (warning) workspace.setError(warning)
          return job
        })
      setJobs(await window.desktop.listGenerations(project!.token))
    })
  }
  async function cancel(job: GenerationJob) {
    if (!project) return
    try { await window.desktop.cancelGeneration(project.token, job.id) }
    catch (error) { workspace.setError(String(error)) }
  }
  async function importResult(job: GenerationJob) {
    return locked(async () => {
      if (job.boardId !== project!.boardId) throw new Error('Open the originating board to add this result.')
      attempted.current.add(job.id)
      const present = importedGenerationOutputs(api!.getSceneElements(), job.id)
      const files = []
      for (const output of job.outputs) if (!present.has(output.id)) files.push(await window.desktop.readGenerationOutput(project!.token, job.id, output.id))
      if (!workspace.isCurrent(revision)) throw new Error('Board changed before importing; generated results are still waiting.')
      const placed = await addGenerationResults(api!, job, files, () => workspace.isCurrent(revision))
      await workspace.flush(revision, snapshot())
      await window.desktop.acknowledgeGeneration(project!.token, job.id)
      setJobs(await window.desktop.listGenerations(project!.token))
      workspace.setMessage(placed === 'stack' ? 'New versions added to the stack and saved' : placed === 'unavailable-stack'
        ? 'The original stack is unavailable. Generated images were saved separately on the board.' : 'Generated images added and saved')
    })
  }
  useEffect(() => {
    if (!api || !project || workspace.busy || pending || importing.current || !workspace.isCurrent(revision)) return
    const next = jobs.find(job => job.status === 'completed' && job.boardId === project.boardId && !attempted.current.has(job.id) && api.getSceneElements().some(e => e.id === job.generatorId))
    if (next) void importResult(next)
  }, [jobs, api, project?.token, workspace.busy, workspace.closed, revision, pending])
  return { jobs, pending, run, cancel, importResult }
}
