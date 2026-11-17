import { expect, test } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { GenerationActivity } from '../src/board/GenerationActivity'
import type { GenerationJob } from '../src/shared/generation'
import { generationActivity, generationTargets } from '../src/board/generationAvailability'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'

const job: GenerationJob = { id: 'run', projectId: 'project', boardId: 'board', generatorId: 'node', provider: 'comfyui', prompt: '', sourceIds: [], createdAt: 1, status: 'running', message: 'Sampling', outputs: [] }
const render = (value: GenerationJob) => renderToStaticMarkup(createElement(GenerationActivity, { job: value, boardName: 'Characters', busy: false, canReturn: true, visit: () => {}, back: () => {} }))
test('progress ring uses provider percentages and leaves unknown progress indeterminate', () => {
  expect(render({ ...job, progress: .42 })).toContain('aria-valuenow="42"')
  expect(render(job)).not.toContain('aria-valuenow')
  expect(render(job)).toContain('Alt+J')
  expect(render(job)).toContain('Alt+Left')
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
  expect(generationActivity([imported], ['board'], targets)).toEqual({ job: imported, outputCount: 1 })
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
