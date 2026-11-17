import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { GenerationJob } from '../shared/generation'

export interface GenerationTargets { generators: string[]; results: Record<string, number> }
export function generationTargets(elements: readonly ExcalidrawElement[]): GenerationTargets {
  const generators: string[] = [], results: Record<string, number> = Object.create(null)
  for (const element of elements) {
    if (element.isDeleted) continue
    if (element.customData?.muraGenerator) generators.push(element.id)
    const run = element.customData?.muraGenerationResult?.runId
    if (element.type === 'image' && typeof run === 'string') results[run] = (results[run] || 0) + 1
  }
  return { generators, results }
}

export function generationActivity(jobs: GenerationJob[], boards: string[], targets: ReadonlyMap<string, GenerationTargets>) {
  const available = jobs.filter(job => boards.includes(job.boardId))
  const job = available.find(job => job.status === 'running') || available.find(job => {
    if (job.status === 'completed') return job.outputs.length > 0
    if (job.status === 'imported') return (targets.get(job.boardId)?.results[job.id] || 0) > 0
    return false // Finished failures are notifications, not ongoing activity.
  })
  return { job, outputCount: job?.status === 'imported' ? targets.get(job.boardId)!.results[job.id] : job?.outputs.length || 0 }
}
