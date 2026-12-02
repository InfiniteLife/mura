import type { ExcalidrawElement, ExcalidrawImageElement, ExcalidrawRectangleElement } from '@excalidraw/excalidraw/element/types'
import { hasImageStack, stackVersions as validateVersions } from '../shared/imageStack'

export type StackCard = ExcalidrawImageElement | ExcalidrawRectangleElement
export const isStackCard = (item: ExcalidrawElement): item is StackCard =>
  (item.type === 'image' || item.type === 'rectangle') && hasImageStack(item)

const none: readonly ExcalidrawImageElement[] = []
const cache = new WeakMap<object, { coverId: string; versions: readonly ExcalidrawImageElement[] }>()
export function stackVersions(element: ExcalidrawElement): readonly ExcalidrawImageElement[] {
  if (!element.customData || !Object.hasOwn(element.customData, 'muraStack')) return none
  // Stack edits replace this metadata object. Moving a cover or panning does not.
  const stack = element.customData.muraStack, cached = cache.get(stack)
  if (cached?.coverId === element.id) return cached.versions
  const versions = validateVersions(element) as readonly ExcalidrawImageElement[]
  cache.set(stack, { coverId: element.id, versions })
  return versions
}
