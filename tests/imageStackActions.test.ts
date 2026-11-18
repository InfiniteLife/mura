import { expect, it, vi } from 'vitest'
import type { ExcalidrawElement, ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { addToImageStack, makeImageStack, setStackVersionNote, stackVersions, unstackImages, useStackVersion } from '../src/board/imageStackActions'

vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { IMMEDIATELY: 'immediate' },
  convertToExcalidrawElements: (shapes: object[]) => shapes.map(s => ({ id: crypto.randomUUID(), version: 1, ...s })),
  viewportCoordsToSceneCoords: ({ clientX, clientY }: { clientX: number; clientY: number }) => ({ x: clientX / 2, y: clientY / 2 }),
  newElementWith: (e: ExcalidrawElement, changes: object) => ({ ...e, ...changes, version: e.version + 1 }),
  updateBoundElements: vi.fn(),
}))
const image = (id: string, changes: object = {}) => ({ id, type: 'image', fileId: 'file-' + id, x: 50, y: 100, width: 120, height: 80,
  version: 1, groupIds: [], angle: 0, frameId: null, boundElements: null, isDeleted: false, status: 'saved', customData: { name: id }, ...changes }) as unknown as ExcalidrawImageElement
function board(initial: ExcalidrawElement[]) {
  let scene = initial
  const api = { getSceneElementsIncludingDeleted: () => scene, getSceneElements: () => scene.filter(e => !e.isDeleted),
    getAppState: () => ({ width: 1000, height: 600, offsetLeft: 40, offsetTop: 20 }),
    updateScene: vi.fn(({ elements, captureUpdate }) => { expect(captureUpdate).toBe('immediate'); scene = elements }),
  }
  return { api: api as unknown as ExcalidrawImperativeAPI, update: api.updateScene, live: api.getSceneElements }
}

it('creates a centered, selectable empty stack and deletes it on unstack', () => {
  const { api, live, update } = board([])
  const id = makeImageStack(api, [])
  const [card] = live()
  expect(card).toMatchObject({ id, type: 'rectangle', opacity: 0, fillStyle: 'solid', customData: { muraStack: { collectionId: expect.any(String), versions: [] } } })
  expect(card.backgroundColor).not.toBe('transparent')
  expect([card.x + card.width / 2, card.y + card.height / 2]).toEqual([270, 160])
  expect(stackVersions(card)).toEqual([])
  unstackImages(api, id)
  expect(live()).toHaveLength(0)
  expect(api.getSceneElementsIncludingDeleted()[0]).toMatchObject({ id, isDeleted: true })
  expect(update).toHaveBeenCalledTimes(2)
})

it('marks a single image without changing it and never nests that stack', () => {
  const original = image('a'), { api, live, update } = board([original, image('b')])
  expect(makeImageStack(api, ['a'])).toBe('a')
  expect(live()[0]).toMatchObject({ fileId: original.fileId, x: original.x, customData: { name: 'a', muraStack: { versions: [] } } })
  expect(() => makeImageStack(api, ['b', 'a'])).toThrow(/unstack/i)
  expect(() => makeImageStack(api, ['a'])).toThrow(/already|add to stack/i)
  const empty = makeImageStack(api, [])
  expect(() => addToImageStack(api, empty, ['a'])).toThrow(/unstack/i)
  unstackImages(api, 'a')
  expect(live()[0].customData).toEqual(original.customData)
  expect(update).toHaveBeenCalledTimes(3)
})

it('turns the first incoming image into the cover in one history edit, without changing its original or connections', () => {
  const incoming = image('b', { x: 400, width: 90, index: 'a0', boundElements: [{ type: 'arrow', id: 'arrow' }] })
  const arrow = { id: 'arrow', type: 'arrow', startBinding: { elementId: 'b' }, index: 'a1' } as ExcalidrawElement
  const last = image('c', { index: 'a2' })
  const { api, live, update } = board([incoming, arrow, last])
  const id = makeImageStack(api, []), card = live().find(e => e.id === id)!
  expect(addToImageStack(api, id, ['b', 'c'])).toBe('b')
  const cover = live().find(e => e.id === 'b')!
  expect(live()).toHaveLength(2)
  expect(cover).toMatchObject({ fileId: incoming.fileId, width: 90, boundElements: incoming.boundElements,
    customData: { muraStack: { collectionId: card.customData!.muraStack.collectionId, versions: [last] } } })
  expect([cover.x + cover.width / 2, cover.y + cover.height / 2]).toEqual([card.x + card.width / 2, card.y + card.height / 2])
  expect(api.getSceneElementsIncludingDeleted().find(e => e.id === id)?.isDeleted).toBe(true)
  expect(live().find(e => e.id === 'arrow')).toMatchObject({ startBinding: { elementId: 'b' } })
  expect(update).toHaveBeenCalledTimes(2)
  expect(update.mock.calls[1][0]).toMatchObject({ appState: { selectedElementIds: { b: true } } })
})

it('refuses to orphan a connection when replacing or removing an empty card', () => {
  const { api, live } = board([image('a')])
  const id = makeImageStack(api, []), scene = [...live(), { id: 'arrow', type: 'arrow', endBinding: { elementId: id } } as ExcalidrawElement]
  const connected = board(scene)
  expect(() => addToImageStack(connected.api, id, ['a'])).toThrow(/disconnect/i)
  expect(() => unstackImages(connected.api, id)).toThrow(/disconnect/i)
  expect(connected.update).not.toHaveBeenCalled()
})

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
