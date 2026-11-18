import { updateBoundElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawImageElement, SceneElementsMap } from '@excalidraw/excalidraw/element/types'

export function withResizedImageBindings(elements: readonly ExcalidrawElement[], changed: readonly ExcalidrawImageElement[]) {
  // The SDK mutates arrows and their labels. Detach them so geometry and
  // connections can be captured together without modifying the undo baseline.
  const map = new Map(elements.map(element => [element.id, element])) as SceneElementsMap
  const dependents = new Set(changed.flatMap(image => image.boundElements?.map(bound => bound.id) || []))
  for (const id of [...dependents]) for (const bound of map.get(id)?.boundElements || []) if (bound.type === 'text') dependents.add(bound.id)
  for (const id of dependents) { const element = map.get(id); if (element) map.set(id, structuredClone(element)) }
  for (const image of changed) updateBoundElements({ ...image, isDeleted: false }, map, { newSize: image })
  return [...map.values()]
}
