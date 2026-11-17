import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import type { useProject } from './useProject'
import type { useGeneration } from './useGeneration'
import { boardShortcutBlocked } from './boardShortcuts'
import { generationActivity, generationTargets, type GenerationTargets } from './generationAvailability'

interface Bookmark { root: string; boardId: string; scrollX: number; scrollY: number; zoom: AppState['zoom'] }
interface Visit { root: string; boardId: string; job?: GenerationJob; generatorId?: string; view?: Bookmark; from?: Bookmark }
const viewedPreference = 'mura-viewed-generations'

export function useGenerationNavigation(api: ExcalidrawImperativeAPI | null, workspace: ReturnType<typeof useProject>, generation: ReturnType<typeof useGeneration>, importing: MutableRefObject<boolean>, editorReady: () => boolean) {
  const [request, setRequest] = useState<Visit | null>(null), [previous, setPrevious] = useState<Bookmark | null>(null)
  const active = useRef<Visit | null>(null), processing = useRef(false)
  const [viewed, setViewed] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(viewedPreference) || '[]')
      if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) throw new Error('Invalid viewed-generation preference')
      setViewed(new Set(ids))
    } catch (error) { workspace.setError(`Could not restore viewed generation notifications: ${String(error)}`) }
  }, [])
  const { project, revision } = workspace
  const [known, setKnown] = useState<{ root?: string; boards: Map<string, GenerationTargets> }>({ boards: new Map() })
  // Keep only small target summaries for visited boards, never their images. Old imported
  // history is not a new notification until its images have actually been seen this session.
  useEffect(() => {
    if (!api || !project) return
    let lastElements: readonly unknown[] | undefined
    const update = () => {
      if (!workspace.isCurrent(revision) || !editorReady()) return
      const elements = api.getSceneElements()
      if (elements === lastElements) return
      lastElements = elements
      const targets = generationTargets(elements)
      setKnown(previous => {
        const sameProject = previous.root === project.root
        if (sameProject && JSON.stringify(previous.boards.get(project.boardId)) === JSON.stringify(targets)) return previous
        const boards = new Map(sameProject ? previous.boards : [])
        boards.set(project.boardId, targets)
        return { root: project.root, boards }
      })
    }
    update(); return api.onChange(update)
  }, [api, project?.root, project?.boardId, revision, workspace.closed])
  const { job, outputCount, visitJob } = generationActivity(generation.jobs, project?.project.boards.map(board => board.id) || [], known.root === project?.root ? known.boards : new Map(), viewed)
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
  const visit = () => { if (visitJob && project) void navigate({ root: project.root, boardId: visitJob.boardId, job: visitJob, from: capture() }) }
  const visitGenerator = (result: { generatorId: string; runId: string }) => {
    if (!project || !api) return
    const local = api.getSceneElements().some(e => e.id === result.generatorId && e.customData?.muraGenerator)
    const origin = generation.jobs.find(job => job.id === result.runId && job.generatorId === result.generatorId)
    if (!local && !origin) { workspace.setError('The producing generator is unavailable in this project. Your current view was kept.'); return }
    void navigate({ root: project.root, boardId: local ? project.boardId : origin!.boardId, generatorId: result.generatorId, from: capture() })
  }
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
        } else if (request.generatorId) {
          const target = api.getSceneElements().find(e => e.id === request.generatorId && e.customData?.muraGenerator)
          if (!target) { workspace.setMessage('The producing generator was removed. Use Back to return.'); return }
          api.scrollToContent([target], { fitToViewport: true, viewportZoomFactor: .8, maxZoom: 1, animate: false })
        } else if (request.job) {
          const current = generation.jobs.find(job => job.id === request.job!.id) || request.job
          if (current.status === 'completed' && !await generation.importResult(current)) return
          if (active.current !== request || !workspace.isCurrent(revision)) return
          const elements = api.getSceneElements(), results = elements.filter(e => e.type === 'image' && e.customData?.muraGenerationResult?.runId === current.id)
          const target = results.length ? results : elements.filter(e => e.id === current.generatorId)
          if (!target.length) { workspace.setMessage('These generation items were removed. Use Back to return.'); return }
          api.scrollToContent(target, { fitToViewport: true, viewportZoomFactor: .8, maxZoom: 1, animate: false })
          if (results.length && (current.status === 'completed' || current.status === 'imported') && !viewed.has(current.id)) {
            const next = new Set(viewed).add(current.id)
            setViewed(next)
            try { localStorage.setItem(viewedPreference, JSON.stringify([...next])) }
            catch (error) { workspace.setError(`Could not remember viewed generation notifications: ${String(error)}`) }
          }
        }
      } catch (error) { workspace.setError(String(error)) }
      finally { processing.current = false; if (active.current === request) { active.current = null; setRequest(null) } }
    })()
  }, [request, api, project, revision, workspace.busy, generation.pending, generation.jobs])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!api || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || boardShortcutBlocked(api, event.target)) return
      if (event.code !== 'KeyJ' && event.code !== 'ArrowLeft') return
      if (event.code === 'KeyJ' ? !visitJob : !previous) return
      event.preventDefault(); event.stopImmediatePropagation()
      if (event.code === 'KeyJ') visit(); else back()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  return { job, outputCount, visit, visitGenerator, back, busy: !!request, canReturn: !!previous }
}
