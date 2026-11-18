import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { withoutImageStack } from '../shared/imageStack'
import { withResizedImageBindings } from './imageBindings'
import { stackVersions } from './imageStackVersions'

export { stackVersions }

function checkedImage(image: ExcalidrawElement | undefined) {
  if (image?.type !== 'image' || image.isDeleted || !image.fileId || !Number.isFinite(image.width) || !Number.isFinite(image.height) || image.width <= 0 || image.height <= 0)
    throw new Error('Select images with available originals and a nonzero display size.')
  if (image.locked) throw new Error('Unlock the image before changing its stack.')
  return image
}
function requireStack(cover: ExcalidrawImageElement) {
  const versions = stackVersions(cover)
  if (!versions.length) throw new Error('That image is no longer a stack.')
  return versions
}
function withVersions(cover: ExcalidrawImageElement, versions: readonly ExcalidrawImageElement[]) {
  return newElementWith(cover, { customData: { ...cover.customData, muraStack: {
    collectionId: cover.customData?.muraStack ? (cover.customData.muraStack.collectionId || cover.id) : crypto.randomUUID(), versions,
  } } })
}
function commit(api: ExcalidrawImperativeAPI, elements: readonly ExcalidrawElement[], selected: string[]) {
  api.updateScene({ elements, appState: { selectedElementIds: Object.fromEntries(selected.map(id => [id, true])), selectedGroupIds: {}, editingGroupId: null },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}
function collect(api: ExcalidrawImperativeAPI, coverId: string, ids: readonly string[], create: boolean) {
  const elements = api.getSceneElementsIncludingDeleted(), byId = new Map(elements.map(e => [e.id, e])), cover = checkedImage(byId.get(coverId))
  const versions = create ? stackVersions(cover) : requireStack(cover)
  if (create && versions.length) throw new Error('Use Add to stack to collect more images.')
  const memberIds = new Set(ids.filter(id => id !== coverId))
  if (!memberIds.size) throw new Error('Select at least one more image.')
  const members = [...memberIds].map(id => checkedImage(byId.get(id)))
  if (members.some(image => stackVersions(image).length)) throw new Error('Unstack the other stack before collecting its versions.')
  const connected = members.some(image => image.boundElements?.length) || elements.some(e => !e.isDeleted && (
    e.type === 'arrow' && (memberIds.has(e.startBinding?.elementId || '') || memberIds.has(e.endBinding?.elementId || '')) ||
    e.type === 'text' && e.containerId && memberIds.has(e.containerId)))
  if (connected) throw new Error('An image to be tucked away is connected to another item. Keep it as the cover or disconnect it first.')
  const taken = new Set(versions.map(v => v.id))
  const archived = members.map(image => {
    const snapshot = structuredClone(image)
    return taken.has(image.id) ? { ...snapshot, id: crypto.randomUUID() } : snapshot
  })
  const updated = withVersions(cover, [...versions, ...archived])
  commit(api, elements.map(e => e.id === coverId ? updated : memberIds.has(e.id) ? newElementWith(e, { isDeleted: true }) : e), [coverId])
  return coverId
}
export function makeImageStack(api: ExcalidrawImperativeAPI, ids: readonly string[]) {
  return collect(api, ids[0], ids.slice(1), true)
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
  const elements = api.getSceneElementsIncludingDeleted(), cover = checkedImage(elements.find(e => e.id === coverId)), versions = requireStack(cover)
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
