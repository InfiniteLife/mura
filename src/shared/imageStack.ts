import type { SceneElement } from './project'

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const hasStack = (data: unknown): data is Record<string, unknown> =>
  record(data) && Object.hasOwn(data, 'muraStack')
export const hasImageStack = (element: SceneElement) => hasStack(element.customData)

export function stackVersions(cover: SceneElement): readonly SceneElement[] {
  if (!hasStack(cover.customData)) return []
  const stack = cover.customData.muraStack
  if (!record(stack) || !Array.isArray(stack.versions)) throw new Error('Invalid image stack on ' + cover.id)
  const { collectionId, versions } = stack
  // Original multi-image stacks predate collectionId. Zero-archive markers never did.
  if ((collectionId !== undefined || versions.length === 0) &&
    (typeof collectionId !== 'string' || !collectionId || collectionId.length > 256)) {
    throw new Error('Invalid image stack collection on ' + cover.id)
  }
  if (cover.type !== 'image' && !(cover.type === 'rectangle' && versions.length === 0 && cover.fileId == null)) {
    throw new Error('Invalid image stack on ' + cover.id)
  }
  if (!versions.length) return versions
  const ids = new Set([cover.id])
  for (const image of versions) {
    if (!record(image) || image.type !== 'image' || typeof image.id !== 'string' || !image.id || ids.has(image.id) ||
      typeof image.fileId !== 'string' || !image.fileId || image.isDeleted ||
      typeof image.width !== 'number' || !(image.width > 0) || typeof image.height !== 'number' || !(image.height > 0) ||
      (image.customData != null && !record(image.customData)) || hasStack(image.customData)) {
      throw new Error('Invalid archived image on ' + cover.id)
    }
    ids.add(image.id)
  }
  return versions
}

// The SDK scene contains only covers. Persistence and media ownership also include their versions.
export function* allBoardImages(elements: readonly SceneElement[]): Iterable<SceneElement> {
  for (const element of elements) {
    if (element.isDeleted) continue
    if (element.type === 'image') yield element
    if (hasImageStack(element)) yield* stackVersions(element)
  }
}

export function boardImageFiles<T>(elements: readonly SceneElement[], resident: Record<string, T>): Record<string, T> {
  const files: Record<string, T> = Object.create(null)
  for (const image of allBoardImages(elements)) {
    const id = image.fileId as string
    if (!Object.hasOwn(resident, id)) throw new Error(`Missing board image: ${id}. Reopen the board before saving.`)
    files[id] = resident[id]
  }
  return files
}

// An empty rectangle needs its marker to remain a stack. Images transfer only their visible cover.
export function withoutImageStack<T extends SceneElement>(element: T): T {
  if (element.type !== 'image' || !hasStack(element.customData)) return element
  const { muraStack: _, ...customData } = element.customData
  return { ...element, customData }
}
