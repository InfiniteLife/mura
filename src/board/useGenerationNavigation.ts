import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import type { useProject } from './useProject'
import type { useGeneration } from './useGeneration'

interface Bookmark { root: string; boardId: string; scrollX: number; scrollY: number; zoom: AppState['zoom'] }
interface Visit { root: string; boardId: string; job?: GenerationJob; view?: Bookmark; from?: Bookmark }

export function useGenerationNavigation(api: ExcalidrawImperativeAPI | null, workspace: ReturnType<typeof useProject>, generation: ReturnType<typeof useGeneration>, importing: MutableRefObject<boolean>, editorReady: () => boolean) {
  const [request, setRequest] = useState<Visit | null>(null), [previous, setPrevious] = useState<Bookmark | null>(null)
  const active = useRef<Visit | null>(null), processing = useRef(false)
  const { project, revision } = workspace
  const job = generation.jobs.find(job => job.status === 'running') || generation.jobs[0]
  useEffect(() => { active.current = null; setRequest(null); setPrevious(null) }, [project?.root])
  function capture(): Bookmark | undefined {
    if (!api || !project || workspace.closed || !editorReady()) return
    const { scrollX, scrollY, zoom } = api.getAppState()
    return { root: project.root, boardId: project.boardId, scrollX, scrollY, zoom: { ...zoom } }
  }
  async function navigate(target: Visit) {
    if (!project || active.current || workspace.busy || generation.pending || importing.current) return
    if (!project.project.boards.some(board => board.id === target.boardId)) { workspace.setError('That board no longer exists. Your current view was kept.'); return }
    active.current = target; setRequest(target)
    if (workspace.closed || project.boardId !== target.boardId) {
      const success = await workspace.switchBoard(target.boardId)
      if (!success && active.current === target) { active.current = null; setRequest(null) }
    }
  }
  const visit = () => { if (job && project) void navigate({ root: project.root, boardId: job.boardId, job, from: capture() }) }
  const back = () => { if (previous) void navigate({ ...previous, view: previous }) }
  useEffect(() => {
    if (!request || active.current !== request || processing.current || !api || !project || request.root !== project.root || request.boardId !== project.boardId || workspace.busy || generation.pending || importing.current || !workspace.isCurrent(revision) || !editorReady()) return
    processing.current = true
    void (async () => {
      try {
        if (request.from) setPrevious(request.from)
        if (request.view) {
          api.updateScene({ appState: { scrollX: request.view.scrollX, scrollY: request.view.scrollY, zoom: request.view.zoom }, captureUpdate: CaptureUpdateAction.NEVER })
          setPrevious(null)
        } else if (request.job) {
          const current = generation.jobs.find(job => job.id === request.job!.id) || request.job
          if (current.status === 'completed' && !await generation.importResult(current)) return
          if (active.current !== request || !workspace.isCurrent(revision)) return
          const elements = api.getSceneElements(), results = elements.filter(e => e.customData?.muraGenerationResult?.runId === current.id)
          const target = results.length ? results : elements.filter(e => e.id === current.generatorId)
          if (!target.length) throw new Error('The generation node and its images are no longer on this board. Use Back to return.')
          api.scrollToContent(target, { fitToViewport: true, viewportZoomFactor: .8, maxZoom: 1, animate: false })
        }
      } catch (error) { workspace.setError(String(error)) }
      finally { processing.current = false; if (active.current === request) { active.current = null; setRequest(null) } }
    })()
  }, [request, api, project, revision, workspace.busy, generation.pending, generation.jobs])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') || element?.isContentEditable || element?.closest('input, textarea, select, [role="textbox"]')) return
      if (event.code !== 'KeyJ' && event.code !== 'ArrowLeft') return
      if (event.code === 'KeyJ' ? !job : !previous) return
      event.preventDefault(); event.stopImmediatePropagation()
      if (event.code === 'KeyJ') visit(); else back()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  return { job, visit, back, busy: !!request, canReturn: !!previous }
}
