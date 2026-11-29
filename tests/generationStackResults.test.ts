import { afterEach, expect, it, vi } from 'vitest'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { GenerationJob } from '../src/shared/generation'
import { addGenerationResults, addGenerator } from '../src/board/generationElements'
import { stackVersions } from '../src/board/imageStackActions'
import { placeTripoResults } from '../src/board/tripo/elements'
import type { TripoRun } from '../src/shared/tripo'

vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { IMMEDIATELY: 'immediate' },
  newElementWith: (e: ExcalidrawElement, changes: object) => ({ ...e, ...changes, version: e.version + 1 }),
  convertToExcalidrawElements: (shapes: object[]) => shapes.map(s => ({ id: crypto.randomUUID(), version: 1, isDeleted: false, ...s })),
  viewportCoordsToSceneCoords: () => ({ x: 0, y: 0 }),
}))
afterEach(() => vi.unstubAllGlobals())
const target = { coverId: 'cover', collectionId: 'original-stack' }
const job: GenerationJob = { id: 'run', boardId: 'board', projectId: 'project', generatorId: 'node', status: 'completed', createdAt: 3,
  provider: 'comfyui', sourceIds: ['cover'], prompt: 'Keep the sky', message: '', stackTarget: target,
  outputs: [{ id: 'out', name: 'Edited.png', mimeType: 'image/png', bytes: 3 }] }
const files = [{ id: 'out', mimeType: 'image/png', dataURL: 'data:image/png;base64,AQID', created: 3 }]
function setup(single = false) {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 200, height: 440, close: vi.fn() }))
  const image = { id: 'old', type: 'image', fileId: 'older', x: 40, y: 20, width: 120, height: 120, isDeleted: false }
  let scene = [{ ...image, id: 'cover', fileId: 'original', customData: { muraStack: { collectionId: target.collectionId, versions: single ? [] : [image] } } }] as unknown as ExcalidrawElement[]
  const api = { getSceneElements: () => scene, getSceneElementsIncludingDeleted: () => scene, getAppState: () => ({}), addFiles: vi.fn(),
    updateScene: vi.fn(({ elements }) => { scene = elements }) }
  return { api: api as unknown as ExcalidrawImperativeAPI, updates: api.updateScene, live: api.getSceneElements }
}
it('explicitly editing a one-image stack targets it and appends the first generated version', async () => {
  const { api, live } = setup(true)
  const generatorId = addGenerator(api, undefined, ['cover'], 'cover')
  expect(live().find(e => e.id === generatorId)?.customData?.muraEditStack).toEqual(target)
  expect(await addGenerationResults(api, { ...job, generatorId }, files)).toBe('stack')
  const [cover] = live()
  expect(cover).toMatchObject({ fileId: 'original' })
  expect(stackVersions(cover).map(v => v.fileId)).toEqual(['out'])
})
it('collects the generated original and its provenance without replacing the cover, also on an import retry', async () => {
  const { api, updates, live } = setup()
  expect(await addGenerationResults(api, job, files)).toBe('stack')
  expect(live()).toHaveLength(1)
  expect(live()[0]).toMatchObject({ fileId: 'original' })
  const versions = stackVersions(live()[0])
  expect(versions).toHaveLength(2)
  expect(versions[1]).toMatchObject({ fileId: 'out', customData: { name: 'Edited.png', sourceHeight: 440,
    muraGenerationResult: { runId: 'run', outputId: 'out', generatorId: 'node', prompt: job.prompt } } })
  await addGenerationResults(api, job, [])
  expect(updates).toHaveBeenCalledTimes(1)
})
it('uses the board for ordinary generations and a removed/replaced stack, and never inserts after a board switch', async () => {
  for (const stackTarget of [undefined, { ...target, collectionId: 'other' }]) {
    const { api, live } = setup()
    await addGenerationResults(api, { ...job, stackTarget }, files)
    expect(live()).toHaveLength(2)
    expect(stackVersions(live()[0])).toHaveLength(1)
  }
  const { api, updates } = setup()
  await expect(addGenerationResults(api, job, files, () => false)).rejects.toThrow(/board changed/i)
  expect(updates).not.toHaveBeenCalled()
})

it('keeps Tripo image edits in the same stack with original provenance and no duplicates on re-import', async () => {
  const { api, live, updates } = setup()
  vi.stubGlobal('window', { desktop: { tripo: { image: vi.fn(async () => files[0]) } } })
  const run: TripoRun = { id: 'tripo-run', boardId: 'board', generatorId: 'node', created: 1, status: 'done', message: '',
    config: { operation: 'image-to-image', settings: {} }, prompt: 'Edit', inputs: [], attempts: [], stackTarget: target,
    outputs: [{ id: 'out', taskId: 'task', taskType: 'image_to_image', role: 'image', name: 'Edited.png', kind: 'image', extension: 'png', hash: 'hash', attempt: 0 }] }
  expect((await placeTripoResults(api, 'token', run, new AbortController().signal, () => true)).count).toBe(1)
  expect(live()).toHaveLength(1)
  expect(live()[0]).toMatchObject({ fileId: 'original' })
  expect(stackVersions(live()[0])[1]).toMatchObject({ fileId: 'out', customData: { muraTripoOutput: { runId: run.id, outputId: 'out' } } })
  expect((await placeTripoResults(api, 'token', run, new AbortController().signal, () => true)).count).toBe(0)
  expect(updates).toHaveBeenCalledTimes(1)
})

it('still deduplicates non-image Tripo outputs and preview fallback labels', async () => {
  const { api, live, updates } = setup()
  const run: TripoRun = { id: 'report-run', boardId: 'board', generatorId: 'node', created: 1, status: 'done', message: '',
    config: { operation: 'rig-check', settings: {} }, prompt: '', inputs: [], attempts: [],
    outputs: [{ id: 'report', taskId: 'task', taskType: 'animate_prerigcheck', role: 'report', name: 'Report', kind: 'report', extension: 'json', hash: 'hash', attempt: 0, report: 'Ready' }] }
  await placeTripoResults(api, 'token', run, new AbortController().signal, () => true)
  expect(live()).toHaveLength(2)
  expect((await placeTripoResults(api, 'token', run, new AbortController().signal, () => true)).count).toBe(0)
  expect(updates).toHaveBeenCalledTimes(1)
})
