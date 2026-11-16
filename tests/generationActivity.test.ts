import { expect, test } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { GenerationActivity } from '../src/board/GenerationActivity'
import type { GenerationJob } from '../src/shared/generation'

const job: GenerationJob = { id: 'run', projectId: 'project', boardId: 'board', generatorId: 'node', provider: 'comfyui', prompt: '', sourceIds: [], createdAt: 1, status: 'running', message: 'Sampling', outputs: [] }
const render = (value: GenerationJob) => renderToStaticMarkup(createElement(GenerationActivity, { job: value, boardName: 'Characters', busy: false, canReturn: true, visit: () => {}, back: () => {} }))
test('progress ring uses provider percentages and leaves unknown progress indeterminate', () => {
  expect(render({ ...job, progress: .42 })).toContain('aria-valuenow="42"')
  expect(render(job)).not.toContain('aria-valuenow')
  expect(render(job)).toContain('Alt+J')
  expect(render(job)).toContain('Alt+Left')
})
test('completed and failed jobs remain visible with their real state, not fake progress', () => {
  expect(render({ ...job, status: 'completed', outputs: Array.from({ length: 4 }, (_, i) => ({ id: String(i), name: '', mimeType: 'image/png', bytes: 1 })) })).toContain('4 images ready')
  expect(render({ ...job, status: 'failed', error: 'Out of memory' })).toContain('Needs attention')
})
