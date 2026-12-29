import { expect, test } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { GenerationActivity } from '../src/board/GenerationActivity'
import { keyNames } from '../src/board/platform'
import type { GenerationJob } from '../src/shared/generation'
import { generationActivity, generationTargets, visibleGenerationResult } from '../src/board/generationAvailability'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'

const job: GenerationJob = { id: 'run', projectId: 'project', boardId: 'board', generatorId: 'node', provider: 'comfyui', prompt: '', sourceIds: [], createdAt: 1, status: 'running', message: 'Sampling', outputs: [] }
const render = (value: GenerationJob) => renderToStaticMarkup(createElement(GenerationActivity, { job: value, boardName: 'Characters', busy: false, canReturn: true, visit: () => {}, back: () => {} }))
test('progress ring uses provider percentages and leaves unknown progress indeterminate', () => {
  expect(render({ ...job, progress: .42 })).toContain('aria-valuenow="42"')
  expect(render(job)).not.toContain('aria-valuenow')
  expect(render(job)).toContain(keyNames('Alt+J'))
  expect(render(job)).toContain(keyNames('Alt+Left'))
})
test('completed jobs show their count; finished failures leave only Back available', () => {
  expect(render({ ...job, status: 'completed', outputs: Array.from({ length: 4 }, (_, i) => ({ id: String(i), name: '', mimeType: 'image/png', bytes: 1 })) })).toContain('4 images ready')
  const failed = render({ ...job, status: 'failed', error: 'Out of memory' })
  expect(failed).not.toContain('Needs attention')
  expect(failed).not.toContain('Go to generation')
  expect(failed).toContain('Return to previous view')
})

test('imported history advertises only real remaining images, not missing or unvisited targets', () => {
  const imported = { ...job, status: 'imported' as const, outputs: [{ id: 'output', name: '', mimeType: 'image/png', bytes: 1 }] }
  const image = { id: 'image', type: 'image', customData: { muraGenerationResult: { runId: job.id } } } as unknown as ExcalidrawElement
  const targets = new Map([['board', generationTargets([image, { ...image, id: 'deleted', isDeleted: true }, { ...image, id: 'not-image', type: 'rectangle' } as ExcalidrawElement])]])
  expect(generationActivity([imported], ['board'], targets)).toEqual({ job: imported, visitJob: imported, outputCount: 1 })
  expect(generationActivity([imported], [], targets).job).toBeUndefined()
  expect(generationActivity([imported], ['board'], new Map()).job).toBeUndefined()
  targets.set('board', generationTargets([]))
  expect(generationActivity([imported], ['board'], targets).job).toBeUndefined()
  expect(generationActivity([{ ...imported, status: 'completed' }], ['board'], targets).outputCount).toBe(1)
  expect(generationActivity([job], ['board'], targets).job).toEqual(job)
  targets.set('board', { generators: [job.generatorId], results: {} })
  for (const status of ['failed', 'interrupted', 'cancelled'] as const) {
    expect(generationActivity([{ ...job, status }], ['board'], targets).job).toBeUndefined()
  }
})

test('viewed completions leave the activity indicator but remain reachable by shortcut', () => {
  const completed = { ...job, status: 'completed' as const, outputs: [{ id: 'output', name: '', mimeType: 'image/png', bytes: 1 }] }
  const unseen = { ...completed, id: 'unseen' }
  const targets = new Map([['board', { generators: ['node'], results: { run: 1 } }]])
  const viewed = new Set(['run'])
  for (const status of ['completed', 'imported'] as const) {
    const seen = { ...completed, status }
    const activity = generationActivity([seen], ['board'], targets, viewed)
    expect(activity.job).toBeUndefined()
    expect(activity.outputCount).toBe(0)
    expect(activity.visitJob).toEqual(seen)
    expect(generationActivity([seen, unseen], ['board'], targets, viewed).job).toBeUndefined()
    expect(generationActivity([unseen, seen], ['board'], targets, viewed).job).toEqual(unseen)
  }
  expect(generationActivity([job, unseen], ['board'], targets, viewed).job).toEqual(job)
  const back = renderToStaticMarkup(createElement(GenerationActivity, { busy: false, canReturn: true, visit: () => {}, back: () => {} }))
  expect(back).toContain('Return to previous view')
  expect(back).not.toContain('images ready')
})

test('passive viewing requires a substantial on-screen image, not an edge sliver or distant thumbnail', () => {
  const view = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 1000, height: 700 }
  expect(visibleGenerationResult([100, 100, 300, 300], view)).toEqual([100, 100, 300, 300])
  expect(visibleGenerationResult([2000, 100, 2200, 300], view)).toBeUndefined()
  expect(visibleGenerationResult([-180, 100, 30, 300], view)).toBeUndefined()
  expect(visibleGenerationResult([100, 100, 300, 300], { ...view, zoom: { value: .01 } })).toBeUndefined()
  expect(visibleGenerationResult([100, 100, 300, 300], { ...view, scrollX: -1000 })).toBeUndefined()
  expect(visibleGenerationResult([100, 100, 300, 300], { ...view, width: 120 })).toBeUndefined()
  expect(visibleGenerationResult([-1000, -1000, 2000, 2000], view)).toEqual([16, 64, 984, 652])
  expect(visibleGenerationResult([100, 100, 300, 300], view, [100, 100, 150, 300])).toBeUndefined()
  expect(visibleGenerationResult([100, 100, 300, 300], view, [400, 400, 600, 600])).toBeUndefined()
})
