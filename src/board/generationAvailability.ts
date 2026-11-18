import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { GenerationJob } from '../shared/generation'
import { stackVersions } from './imageStackVersions'

type Bounds = readonly [number, number, number, number]
export function visibleGenerationResult([x1, y1, x2, y2]: Bounds, view: { scrollX: number; scrollY: number; zoom: { value: number }; width: number; height: number }, clip?: Bounds): Bounds | undefined {
  const zoom = view.zoom.value, width = (x2 - x1) * zoom, height = (y2 - y1) * zoom
  if (clip) { x1 = Math.max(x1, clip[0]); y1 = Math.max(y1, clip[1]); x2 = Math.min(x2, clip[2]); y2 = Math.min(y2, clip[3]) }
  // Keep the editor toolbar and bottom controls outside the viewing region.
  const left = Math.max(16, (x1 + view.scrollX) * zoom), top = Math.max(64, (y1 + view.scrollY) * zoom)
  const right = Math.min(view.width - 16, (x2 + view.scrollX) * zoom), bottom = Math.min(view.height - 48, (y2 + view.scrollY) * zoom)
  const visibleWidth = right - left, visibleHeight = bottom - top
  const inspectableArea = Math.min(width, view.width - 32) * Math.min(height, view.height - 112)
  if (visibleWidth < 32 || visibleHeight < 32 || visibleWidth * visibleHeight < inspectableArea * .5) return
  return [left, top, right, bottom]
}

export interface GenerationTargets { generators: string[]; results: Record<string, number> }
export function generationTargets(elements: readonly ExcalidrawElement[]): GenerationTargets {
  const generators: string[] = [], results: Record<string, number> = Object.create(null)
  for (const element of elements) {
    if (element.isDeleted) continue
    if (element.customData?.muraGenerator) generators.push(element.id)
    if (element.type === 'image') {
      const count = (run: unknown) => { if (typeof run === 'string') results[run] = (results[run] || 0) + 1 }
      count(element.customData?.muraGenerationResult?.runId)
      for (const version of stackVersions(element)) count(version.customData?.muraGenerationResult?.runId)
    }
  }
  return { generators, results }
}

export function generationActivity(jobs: GenerationJob[], boards: string[], targets: ReadonlyMap<string, GenerationTargets>, viewed: ReadonlySet<string> = new Set()) {
  const available = jobs.filter(job => boards.includes(job.boardId))
  const ready = (job: GenerationJob) => {
    if (job.status === 'completed') return job.outputs.length > 0
    if (job.status === 'imported') return (targets.get(job.boardId)?.results[job.id] || 0) > 0
    return false // Finished failures are notifications, not ongoing activity.
  }
  const visitJob = available.find(job => job.status === 'running') || available.find(ready)
  // Keep the existing latest-job policy; dismissal must not replay older history.
  const job = visitJob && (visitJob.status === 'running' || !viewed.has(visitJob.id)) ? visitJob : undefined
  return { job, visitJob, outputCount: job?.status === 'imported' ? targets.get(job.boardId)!.results[job.id] : job?.outputs.length || 0 }
}
