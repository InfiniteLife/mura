import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import { CaptureUpdateAction, getCommonBounds } from '@excalidraw/excalidraw'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../shared/generation'
import type { useProject } from './useProject'
import type { useGeneration } from './useGeneration'
import { boardShortcutBlocked } from './boardShortcuts'
import { generationActivity, generationTargets, visibleGenerationResult, type GenerationTargets } from './generationAvailability'
import { itemAtPoint } from './generationEditing'
import { stackVersions } from './imageStackActions'

interface Bookmark { root: string; boardId: string; scrollX: number; scrollY: number; zoom: AppState['zoom'] }
interface Visit { root: string; boardId: string; job?: GenerationJob; generatorId?: string; view?: Bookmark; from?: Bookmark }
const viewedPreference = 'mura-viewed-generations'

export function useGenerationNavigation(api: ExcalidrawImperativeAPI | null, workspace: ReturnType<typeof useProject>, generation: ReturnType<typeof useGeneration>, importing: MutableRefObject<boolean>, editorReady: () => boolean, expandStacks: (coverIds: string[]) => void, generationEnabled: boolean) {
  const [request, setRequest] = useState<Visit | null>(null), [previous, setPrevious] = useState<Bookmark | null>(null)
  const active = useRef<Visit | null>(null), processing = useRef<Visit | null>(null)
  const [viewed, setViewed] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (!generationEnabled) return
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(viewedPreference) || '[]')
      if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) throw new Error('Invalid viewed-generation preference')
      setViewed(new Set(ids))
    } catch (error) { workspace.setError(`Could not restore viewed generation notifications: ${String(error)}`) }
  }, [generationEnabled])
  const { project, revision } = workspace
  const [known, setKnown] = useState<{ root?: string; boards: Map<string, GenerationTargets> }>({ boards: new Map() })
  // Keep only small target summaries for visited boards, never their images. Old imported
  // history is not a new notification until its images have actually been seen this session.
  useEffect(() => {
    if (!generationEnabled || !api || !project) return
    let lastElements: readonly unknown[] | undefined
    const update = () => {
      if (!generation.isActive() || !workspace.isCurrent(revision) || !editorReady()) return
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
  }, [generationEnabled, api, project?.root, project?.boardId, project?.token, revision, workspace.closed])
  const { job, outputCount, visitJob } = generationEnabled
    ? generationActivity(generation.jobs, project?.project.boards.map(board => board.id) || [], known.root === project?.root ? known.boards : new Map(), viewed)
    : { job: undefined, outputCount: 0, visitJob: undefined }
  const rememberViewed = useEffectEvent((id: string) => {
    if (!generation.isActive() || viewed.has(id)) return
    const next = new Set(viewed).add(id)
    setViewed(next)
    try { localStorage.setItem(viewedPreference, JSON.stringify([...next])) }
    catch (error) { workspace.setError(`Could not remember viewed generation notifications: ${String(error)}`) }
  })
  const canAutoRead = useEffectEvent(() => generation.isActive() && !!api && !workspace.closed && !workspace.busy && !generation.pending && !importing.current && !active.current &&
    workspace.isCurrent(revision) && editorReady() && document.visibilityState === 'visible' && document.hasFocus() &&
    api.getAppState().cursorButton !== 'down' && !api.getAppState().selectedElementsAreBeingDragged && !boardShortcutBlocked(api, null))
  useEffect(() => {
    if (!generationEnabled || !api || job?.status !== 'imported' || job.boardId !== project?.boardId || workspace.closed) return
    let since: number | undefined, lastElements: readonly unknown[] | undefined
    let bounds: ReturnType<typeof getCommonBounds>[] = [], available = false
    let images: ReturnType<ExcalidrawImperativeAPI['getSceneElements']> = [], candidates = images
    let frames = new Map<string, ReturnType<typeof getCommonBounds>>()
    let dirty = true, rects: ReturnType<typeof visibleGenerationResult>[] = []
    const reset = () => { since = undefined }
    const check = () => {
      if (!canAutoRead()) { reset(); return }
      const elements = api.getSceneElements()
      // Camera updates reuse these small result bounds; never rescan images per frame.
      if (elements !== lastElements) {
        lastElements = elements
        images = elements.filter(e => e.type === 'image' && e.customData?.muraGenerationResult?.runId === job.id)
        bounds = images.map(image => getCommonBounds([image]))
        candidates = elements.filter(e => e.opacity > 0 && e.type !== 'frame' && e.type !== 'magicframe')
        frames = new Map(elements.filter(e => e.type === 'frame' || e.type === 'magicframe').map(e => [e.id, [e.x, e.y, e.x + e.width, e.y + e.height]]))
        available = images.length > 0 && images.every(image => image.type === 'image' && image.opacity > 0 && image.status === 'saved') &&
          !elements.some(e => e.type === 'image' && stackVersions(e).some(v => v.customData?.muraGenerationResult?.runId === job.id))
        dirty = true
      }
      const state = api.getAppState()
      if (dirty) {
        dirty = false
        rects = bounds.map((bound, index) => {
          const image = images[index], frameId = state.frameRendering.enabled && state.frameRendering.clip && image.frameId
          if (frameId && !frames.has(frameId)) return undefined
          const rect = visibleGenerationResult(bound, state, frameId ? frames.get(frameId) : undefined)
          if (!rect) return undefined
          const point = { x: (rect[0] + rect[2]) / (2 * state.zoom.value) - state.scrollX, y: (rect[1] + rect[3]) / (2 * state.zoom.value) - state.scrollY }
          return itemAtPoint(candidates, point)?.id === image.id ? rect : undefined
        })
      }
      const visible = available && rects.every(rect => {
        if (!rect) return false
        // A floating Details panel or editor sidebar must not count as seeing the image.
        return document.elementFromPoint(state.offsetLeft + (rect[0] + rect[2]) / 2, state.offsetTop + (rect[1] + rect[3]) / 2) instanceof HTMLCanvasElement
      })
      if (!visible) { reset(); return }
      const now = performance.now()
      if (since === undefined) since = now
      else if (now - since >= 1000) rememberViewed(job.id)
    }
    // Keep DOM hit tests off the pan/zoom hot path; movement restarts the dwell.
    let previousView = api.getAppState()
    const unsubscribe = api.onChange((_elements, state) => {
      if (api.getSceneElements() !== lastElements || state.cursorButton === 'down' || state.scrollX !== previousView.scrollX || state.scrollY !== previousView.scrollY ||
        state.zoom.value !== previousView.zoom.value || state.width !== previousView.width || state.height !== previousView.height ||
        state.frameRendering.enabled !== previousView.frameRendering.enabled || state.frameRendering.clip !== previousView.frameRendering.clip) { reset(); dirty = true }
      previousView = state
    })
    // Poll only while this board has an unread completion, including focus/modal changes.
    const timer = setInterval(check, 200)
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', reset)
    check()
    return () => {
      clearInterval(timer); unsubscribe()
      window.removeEventListener('blur', reset)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [generationEnabled, api, job?.id, job?.status, project?.root, project?.boardId, revision, workspace.closed])
  useLayoutEffect(() => {
    setRequest(null)
    setPrevious(bookmark => bookmark?.root === project?.root ? bookmark : null)
    // Boards can be edited while the scene listener is off; verify availability again on visit.
    if (!generationEnabled) setKnown(previous => previous.root ? { boards: new Map() } : previous)
    return () => { active.current = null; processing.current = null }
  }, [generationEnabled, project?.root])
  function capture(): Bookmark | undefined {
    if (!api || !project || workspace.closed || !editorReady()) return
    const { scrollX, scrollY, zoom } = api.getAppState()
    return { root: project.root, boardId: project.boardId, scrollX, scrollY, zoom: { ...zoom } }
  }
  async function navigate(target: Visit) {
    if (!generation.isActive() || !project || active.current || workspace.busy || generation.pending || importing.current) return
    if (!project.project.boards.some(board => board.id === target.boardId)) { workspace.setError('That board no longer exists. Your current view was kept.'); return }
    active.current = target; setRequest(target)
    if (workspace.closed || project.boardId !== target.boardId) {
      const success = await workspace.switchBoard(target.boardId)
      if (!success && active.current === target) { active.current = null; setRequest(null) }
    }
  }
  const visit = () => { if (visitJob && project) void navigate({ root: project.root, boardId: visitJob.boardId, job: visitJob, from: capture() }) }
  const visitGenerator = (result: { generatorId: string; runId: string }) => {
    if (!generation.isActive() || !project || !api) return
    const local = api.getSceneElements().some(e => e.id === result.generatorId && e.customData?.muraGenerator)
    const origin = generation.jobs.find(job => job.id === result.runId && job.generatorId === result.generatorId)
    if (!local && !origin) { workspace.setError('The producing generator is unavailable in this project. Your current view was kept.'); return }
    void navigate({ root: project.root, boardId: local ? project.boardId : origin!.boardId, generatorId: result.generatorId, from: capture() })
  }
  const back = () => { if (previous) void navigate({ ...previous, view: previous }) }
  useEffect(() => {
    if (!generation.isActive() || !request || active.current !== request || processing.current || !api || !project || request.root !== project.root || request.boardId !== project.boardId || workspace.busy || generation.pending || importing.current || !workspace.isCurrent(revision) || !editorReady()) return
    processing.current = request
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
          if (!generation.isActive() || active.current !== request || !workspace.isCurrent(revision)) return
          const elements = api.getSceneElements()
          const covers = new Set(elements.filter(e => e.type === 'image' && stackVersions(e).some(v => v.customData?.muraGenerationResult?.runId === current.id)).map(e => e.id))
          const results = elements.filter(e => e.type === 'image' && (covers.has(e.id) || e.customData?.muraGenerationResult?.runId === current.id))
          const target = results.length ? results : elements.filter(e => e.id === current.generatorId)
          if (!target.length) { workspace.setMessage('These generation items were removed. Use Back to return.'); return }
          api.scrollToContent(target, { fitToViewport: true, viewportZoomFactor: .8, maxZoom: 1, animate: false })
          if (covers.size) {
            api.updateScene({ appState: { selectedElementIds: Object.fromEntries([...covers].map(id => [id, true])), selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.NEVER })
            expandStacks([...covers])
          }
          if (results.length && (current.status === 'completed' || current.status === 'imported')) rememberViewed(current.id)
        }
      } catch (error) { if (generation.isActive() && active.current === request) workspace.setError(String(error)) }
      finally {
        if (processing.current === request) processing.current = null
        if (active.current === request) { active.current = null; setRequest(null) }
      }
    })()
  }, [generationEnabled, request, api, project, revision, workspace.busy, generation.pending, generation.jobs])
  useEffect(() => {
    if (!generationEnabled) return
    const shortcut = (event: KeyboardEvent) => {
      if (!generation.isActive() || !api || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || boardShortcutBlocked(api, event.target)) return
      if (event.code !== 'KeyJ' && event.code !== 'ArrowLeft') return
      if (event.code === 'KeyJ' ? !visitJob : !previous) return
      event.preventDefault(); event.stopImmediatePropagation()
      if (event.code === 'KeyJ') visit(); else back()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  return { job, outputCount, visit, visitGenerator, back, busy: generationEnabled && !!request, canReturn: generationEnabled && !!previous }
}
