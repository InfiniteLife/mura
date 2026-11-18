import { expect, it, vi } from 'vitest'
import type { ExcalidrawElement, ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { addToImageStack, makeImageStack, setStackVersionNote, stackVersions, unstackImages, useStackVersion } from '../src/board/imageStackActions'

vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { IMMEDIATELY: 'immediate' },
  newElementWith: (e: ExcalidrawElement, changes: object) => ({ ...e, ...changes, version: e.version + 1 }),
  updateBoundElements: vi.fn(),
}))
const image = (id: string, changes: object = {}) => ({ id, type: 'image', fileId: 'file-' + id, x: 50, y: 100, width: 120, height: 80,
  version: 1, groupIds: [], angle: 0, frameId: null, boundElements: null, isDeleted: false, status: 'saved', customData: { name: id }, ...changes }) as unknown as ExcalidrawImageElement
function board(initial: ExcalidrawElement[]) {
  let scene = initial
  const api = { getSceneElementsIncludingDeleted: () => scene, getSceneElements: () => scene.filter(e => !e.isDeleted),
    updateScene: vi.fn(({ elements, captureUpdate }) => { expect(captureUpdate).toBe('immediate'); scene = elements }),
  }
  return { api: api as unknown as ExcalidrawImperativeAPI, update: api.updateScene, live: api.getSceneElements }
}

it('collects loose images, switches content without losing the cover connection and restores separate originals', () => {
  const cover = image('a', { x: 30, groupIds: ['cover-group'], boundElements: [{ type: 'arrow', id: 'arrow' }] })
  const version = image('b', { x: 300, width: 80, height: 150, scale: [-1, 1], crop: { x: 1, y: 2 }, groupIds: ['result-group'],
    customData: { name: 'b', muraGenerationResult: { runId: 'run', outputId: 'output' } } })
  const arrow = { id: 'arrow', type: 'arrow', startBinding: { elementId: 'a' } } as ExcalidrawElement
  const { api, live, update } = board([version, cover, arrow, image('c')])
  makeImageStack(api, ['a', 'b'])
  expect(live().map(e => e.id)).toEqual(['a', 'arrow', 'c'])
  expect(stackVersions(live()[0])).toEqual([version])
  setStackVersionNote(api, 'a', 'b', '  Brighter sky  ')
  setStackVersionNote(api, 'a', 'b', 'Brighter sky')
  addToImageStack(api, 'a', ['c'])
  useStackVersion(api, 'a', 'b')
  expect(live()[0]).toMatchObject({ id: 'a', fileId: 'file-b', x: 50, width: 80, height: 150, scale: [-1, 1], crop: version.crop,
    groupIds: ['cover-group'], boundElements: cover.boundElements, customData: { muraGenerationResult: { runId: 'run' }, muraVersionNote: 'Brighter sky' } })
  expect(stackVersions(live()[0]).map(v => v.fileId)).toEqual(['file-a', 'file-c'])
  unstackImages(api, 'a')
  expect(live().filter(e => e.type === 'image').map(e => e.fileId).sort()).toEqual(['file-a', 'file-b', 'file-c'])
  expect(live().filter(e => e.id !== 'a').some(e => e.boundElements?.length)).toBe(false)
  expect(update).toHaveBeenCalledTimes(5)
})

it('rejects locked, missing, stacked, or connected members without partially modifying the scene', () => {
  const { api, live, update } = board([image('a'), image('b'), image('locked', { locked: true }),
    image('stack', { customData: { muraStack: { versions: [image('member')] } } }),
    { id: 'arrow', type: 'arrow', startBinding: { elementId: 'b' } } as ExcalidrawElement])
  for (const id of ['locked', 'missing', 'stack', 'b']) expect(() => makeImageStack(api, ['a', id])).toThrow()
  expect(update).not.toHaveBeenCalled()
  expect(stackVersions(live()[0])).toEqual([])
})

it('restores paint order after reopen and detaches a frame that no longer exists', () => {
  const member = image('back', { index: 'a0', frameId: 'removed' })
  const cover = image('cover', { index: 'a1', customData: { muraStack: { versions: [member] } } })
  const { api, live } = board([cover, image('front', { index: 'a2' })])
  unstackImages(api, 'cover')
  expect(live().map(e => e.id)).toEqual(['back', 'cover', 'front'])
  expect(live()[0].frameId).toBeNull()
})

it('unpacks a native duplicated stack even if another copy already restored its archived ID', () => {
  const member = image('b'), cover = image('copy', { customData: { muraStack: { versions: [member] } } })
  const { api, live } = board([cover, member])
  unstackImages(api, 'copy')
  expect(live()).toHaveLength(3)
  expect(new Set(live().map(e => e.id)).size).toBe(3)
  expect(live().filter(e => e.type === 'image' && e.fileId === member.fileId)).toHaveLength(2)
})
