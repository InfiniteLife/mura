import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { hasImageStack, withoutImageStack } from '../shared/imageStack'
import { withResizedImageBindings } from './imageBindings'
import { stackVersions } from './imageStackVersions'

export { stackVersions }

function checkedImage(image: ExcalidrawElement | undefined) {
  if (image?.customData?.muraMesh) throw new Error('Mesh cards cannot be added to image stacks.')
  if (image?.type !== 'image' || image.isDeleted || !image.fileId || !Number.isFinite(image.width) || !Number.isFinite(image.height) || image.width <= 0 || image.height <= 0)
    throw new Error('Select images with available originals and a nonzero display size.')
  if (image.locked) throw new Error('Unlock the image before changing its stack.')
  return image
}
function checkedStackItem(element: ExcalidrawElement | undefined) {
  if (!element || element.isDeleted || !hasImageStack(element)) throw new Error('That item is no longer a stack.')
  if (element.locked) throw new Error('Unlock the stack before changing it.')
  return element.type === 'rectangle' ? element : checkedImage(element)
}
function requireStack(cover: ExcalidrawElement) {
  if (!hasImageStack(cover)) throw new Error('That item is no longer a stack.')
  return stackVersions(cover)
}
function withVersions(cover: ExcalidrawImageElement, versions: readonly ExcalidrawImageElement[], owner: ExcalidrawElement = cover) {
  return newElementWith(cover, { customData: { ...cover.customData, muraStack: {
    collectionId: owner.customData?.muraStack ? (owner.customData.muraStack.collectionId || owner.id) : crypto.randomUUID(), versions,
  } } })
}
function commit(api: ExcalidrawImperativeAPI, elements: readonly ExcalidrawElement[], selected: string[]) {
  api.updateScene({ elements, appState: { selectedElementIds: Object.fromEntries(selected.map(id => [id, true])), selectedGroupIds: {}, editingGroupId: null },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
function checkDetached(elements: readonly ExcalidrawElement[], items: readonly ExcalidrawElement[], message: string) {
  if (!items.length) return
  const ids = new Set(items.map(e => e.id))
  if (items.some(e => e.boundElements?.length) || elements.some(e => !e.isDeleted && (
    e.type === 'arrow' && (ids.has(e.startBinding?.elementId || '') || ids.has(e.endBinding?.elementId || '')) ||
    e.type === 'text' && e.containerId && ids.has(e.containerId)))) throw new Error(message)
}
const connectedCard = 'Disconnect the empty stack from other items first.'
function collect(api: ExcalidrawImperativeAPI, targetId: string, ids: readonly string[], create: boolean) {
  const elements = api.getSceneElementsIncludingDeleted(), byId = new Map(elements.map(e => [e.id, e]))
  const target = create ? checkedImage(byId.get(targetId)) : checkedStackItem(byId.get(targetId))
  const versions = create ? [] : requireStack(target)
  if (create && hasImageStack(target)) throw new Error('Use Add to stack to collect more images.')
  const members = [...new Set(ids.filter(id => id !== targetId))].map(id => {
    const item = byId.get(id)
    if (item && hasImageStack(item)) throw new Error('Unstack the other stack before collecting its versions.')
    return checkedImage(item)
  })
  if (!create && !members.length) throw new Error('Select at least one more image.')
  const cover = target.type === 'image' ? target : members.shift()!
  if (target !== cover) {
    checkDetached(elements, [target], connectedCard)
    // Native arrows can follow the same image ID. Bound text or an incomplete
    // binding cannot be repositioned reliably, so leave the board unchanged.
    if (cover.boundElements?.some(b => b.type !== 'arrow') || elements.some(e => !e.isDeleted && (
      e.type === 'text' && e.containerId === cover.id ||
      e.type === 'arrow' && (e.startBinding?.elementId === cover.id || e.endBinding?.elementId === cover.id) && !cover.boundElements?.some(b => b.id === e.id))))
      throw new Error('Disconnect the first image before moving it into the empty stack.')
  }
  checkDetached(elements, members, 'An image to be tucked away is connected to another item. Keep it as the cover or disconnect it first.')
  const memberIds = new Set(members.map(image => image.id))
  const taken = new Set(versions.map(v => v.id))
  const archived = members.map(image => {
    const snapshot = structuredClone(image)
    return taken.has(image.id) ? { ...snapshot, id: crypto.randomUUID() } : snapshot
  })
  const positioned = target === cover ? cover : newElementWith(cover, { x: target.x + (target.width - cover.width) / 2,
    y: target.y + (target.height - cover.height) / 2, angle: target.angle, groupIds: target.groupIds, frameId: target.frameId, index: target.index })
  const updated = withVersions(positioned, [...versions, ...archived], target)
  const scene = elements.map(e => e === target ? updated : e === cover ? newElementWith(target, { isDeleted: true, index: cover.index }) :
    memberIds.has(e.id) ? newElementWith(e, { isDeleted: true }) : e)
  commit(api, target !== cover && cover.boundElements?.length ? withResizedImageBindings(scene, [updated]) : scene, [cover.id])
  return cover.id
}
export function makeImageStack(api: ExcalidrawImperativeAPI, ids: readonly string[]) {
  if (ids.length) return collect(api, ids[0], ids.slice(1), true)
  const state = api.getAppState(), width = 240, height = 160
  const center = viewportCoordsToSceneCoords({ clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2 }, state)
  // The overlay paints the card; a filled native rectangle retains its hit area.
  const [card] = convertToExcalidrawElements([{ type: 'rectangle', x: center.x - width / 2, y: center.y - height / 2,
    width, height, opacity: 0, backgroundColor: '#27292d', fillStyle: 'solid', customData: { muraStack: { collectionId: crypto.randomUUID(), versions: [] } } }])
  commit(api, [...api.getSceneElementsIncludingDeleted(), card], [card.id])
  return card.id
}
export function addToImageStack(api: ExcalidrawImperativeAPI, coverId: string, ids: readonly string[]) {
  return collect(api, coverId, ids, false)
}

export function setStackVersionNote(api: ExcalidrawImperativeAPI, coverId: string, versionId: string, text: string) {
  const elements = api.getSceneElementsIncludingDeleted(), cover = checkedImage(elements.find(e => e.id === coverId)), versions = requireStack(cover)
  const version = versions.find(v => v.id === versionId)
  if (!version) throw new Error('That version is no longer in this stack.')
  const note = text.trim().slice(0, 300)
  if ((version.customData?.muraVersionNote || '') === note) return
  const customData = { ...version.customData }
  if (note) customData.muraVersionNote = note
  else delete customData.muraVersionNote
  const updated = withVersions(cover, versions.map(v => v === version ? newElementWith(v, { customData }) : v))
  commit(api, elements.map(e => e === cover ? updated : e), [coverId])
}

// The item on the board owns its identity and connections. The image it shows
// owns its media, crop, flip, dimensions, link, and generation provenance.
function contentInSlot(slot: ExcalidrawImageElement, content: ExcalidrawImageElement, customData = content.customData) {
  const changes = { ...content, id: slot.id, index: slot.index, x: slot.x + (slot.width - content.width) / 2,
    y: slot.y + (slot.height - content.height) / 2, angle: slot.angle, groupIds: slot.groupIds, frameId: slot.frameId,
    locked: slot.locked, boundElements: slot.boundElements, customData }
  return newElementWith(slot, changes)
}
export function useStackVersion(api: ExcalidrawImperativeAPI, coverId: string, versionId: string) {
  const elements = api.getSceneElementsIncludingDeleted(), cover = checkedImage(elements.find(e => e.id === coverId)), versions = requireStack(cover)
  if (versionId === coverId) return
  const next = versions.find(v => v.id === versionId)
  if (!next) throw new Error('That version is no longer in this stack.')
  const previous = contentInSlot(next, withoutImageStack(cover))
  const updated = contentInSlot(cover, next, { ...next.customData, muraStack: {
    ...cover.customData!.muraStack, versions: versions.map(v => v.id === next.id ? previous : v),
  } })
  const scene = elements.map(e => e.id === coverId ? updated : e)
  commit(api, updated.boundElements?.length ? withResizedImageBindings(scene, [updated]) : scene, [coverId])
}
export function unstackImages(api: ExcalidrawImperativeAPI, coverId: string) {
  const elements = api.getSceneElementsIncludingDeleted(), cover = checkedStackItem(elements.find(e => e.id === coverId)), versions = requireStack(cover)
  if (cover.type === 'rectangle') {
    checkDetached(elements, [cover], connectedCard)
    commit(api, elements.map(e => e === cover ? newElementWith(e, { isDeleted: true }) : e), [])
    return
  }
  const byId = new Map(elements.map(e => [e.id, e])), occupied = new Set(elements.map(e => e.index))
  const restored = versions.map(image => {
    const existing = byId.get(image.id), frame = image.frameId && byId.get(image.frameId)
    // Native duplicate/paste can copy an archive verbatim. Never overwrite its live sibling.
    const id = existing && !existing.isDeleted ? crypto.randomUUID() : image.id
    const index = existing?.isDeleted ? existing.index : !existing && image.index && !occupied.has(image.index) ? image.index : null
    if (index) occupied.add(index)
    return newElementWith({ ...image, id, version: Math.max(existing?.version || 0, image.version) }, {
      frameId: frame && !frame.isDeleted && (frame.type === 'frame' || frame.type === 'magicframe') ? frame.id : null,
      index,
    }, true)
  })
  const replacements = new Map(restored.map(e => [e.id, e]))
  const cleared = newElementWith(cover, { customData: withoutImageStack(cover).customData || {} })
  const scene: ExcalidrawElement[] = elements.map(e => e.id === coverId ? cleared : replacements.get(e.id) || e)
  const added = restored.filter(e => !byId.has(e.id))
  scene.push(...added)
  // A reopened scene has no deletion records. Recover original paint order
  // using the archived indices, letting the SDK assign fresh ones on conflict.
  if (added.some(e => e.index)) scene.sort((a, b) => a.index === b.index ? 0 : !a.index ? 1 : !b.index || a.index < b.index ? -1 : 1)
  commit(api, scene, [coverId, ...restored.map(e => e.id)])
}

export function appendGeneratedVersions(cover: ExcalidrawImageElement, images: readonly ExcalidrawImageElement[]) {
  // Converted outputs have never had a live position in the board's paint order.
  return withVersions(cover, [...requireStack(cover), ...images.map(e => ({ ...e, index: null }))])
}
